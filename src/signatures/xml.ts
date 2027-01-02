/*
 * Copyright (c) 2026-2027 GraphDefined GmbH <achim.friedland@graphdefined.com>
 * This file is part of Digital Calibration Certificate (DCC) <https://github.com/Vanaheimr/DCC.TS>
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { DCCSignatureError } from '../errors.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import { base64ToBytes, bytesToBase64 } from '../base64.js';
import { attributeValue, childElements, elementText, formatQName, type XmlElement } from '../xml/ast.js';
import { parseXml, type XmlParseLimits } from '../xml/parser.js';
import { canonical } from './canonical.js';
import { DCCSignatureAlgorithm, type DCCSignaturePolicy, digest, signatureUri,
    type DCCSigningKey, type DCCVerificationKey } from './profiles.js';

import { Verification, signatureLimit } from './verification.js';
import type { DCCSignatureResult } from './result.js';
export type { DCCCheckStatus, DCCSignerResult, DCCSignatureResult } from './result.js';

const ds = DCCSchema.XMLDSIG_NAMESPACE_URI;
const ds11 = 'http://www.w3.org/2009/xmldsig11#';
const exclusive = 'http://www.w3.org/2001/10/xml-exc-c14n#';
const filter = 'http://www.w3.org/2002/06/xmldsig-filter2';

export interface DCCSignOptions {
    readonly xmlLimits?: XmlParseLimits;
    readonly maxSignatures?: number;
    readonly signingKey: DCCSigningKey;
    readonly allowCoSigning?: boolean;
}

export interface DCCVerifyOptions {
    readonly trustedKeys?: readonly DCCVerificationKey[];
    /** Explicit opt-in for integrity checks without signer authentication. */
    readonly importEmbeddedKey?: (algorithm: DCCSignatureAlgorithm, spki: Uint8Array) => Promise<DCCVerificationKey>;
    readonly validateSchema?: boolean;
    /** Require the bundled semantic profile after XSD validation. */
    readonly validateSchematron?: boolean;
    readonly xmlLimits?: XmlParseLimits;
    /** Maximum signatures on one document (default 32). */
    readonly maxSignatures?: number;
    /** Maximum key verification calls across the document (default 256). */
    readonly maxKeyAttempts?: number;
    readonly policy?: DCCSignaturePolicy;
}

function invalidSig(message: string): DCCSignatureError {
    return new DCCSignatureError('ERR_SIGNATURE_INVALID', message);
}

function single(parent: XmlElement, name: string, ns: string = ds): XmlElement {
    const matches = childElements(parent, ns, name);
    const first = matches[0];
    if (!first || matches.length !== 1) throw invalidSig('Expected exactly one ' + name);
    return first;
}

function read(xml: string, limits?: XmlParseLimits, maxSignatures?: number): { doc: ReturnType<typeof parseXml>; root: XmlElement; blocks: XmlElement[]; payload: string } {
    const doc = parseXml(xml, { preserveWhitespace: true, limits });
    // The DCC AST discards processing instructions, so exclude them from this profile.
    if (xml.replace(/^\uFEFF?<\?xml\s[^?]*\?>/, '').includes('<?')) throw invalidSig('Unsupported processing instruction');
    const root = doc.root;
    if (root.name.namespaceUri !== DCCSchema.NAMESPACE_URI || root.name.localName !== 'digitalCalibrationCertificate')
        throw invalidSig('Expected a dcc:digitalCalibrationCertificate root element');
    const version = attributeValue(root, 'schemaVersion');
    if (version !== DCCSchema.SCHEMA_VERSION)
        throw invalidSig(`XML signatures require schemaVersion '${DCCSchema.SCHEMA_VERSION}', found ${version === undefined ? 'none' : `'${version}'`}`);
    const blocks = childElements(root, ds, 'Signature');
    signatureLimit(blocks.length, maxSignatures);
    function visit(node: XmlElement): void {
        for (const child of childElements(node)) {
            if (node !== root && child.name.namespaceUri === ds && child.name.localName === 'Signature')
                throw invalidSig('Nested signature');
            visit(child);
        }
    }
    visit(root);
    const payload = canonical({...root, children:root.children.filter(c => c.kind !== 'element' || !blocks.includes(c))});
    return {doc, root, blocks, payload};
}

async function signedInfo(id: DCCSignatureAlgorithm, multi: boolean, payload: string): Promise<XmlElement> {
    const hash = digest(id);
    const uri = hash === 'SHA-384' ? 'http://www.w3.org/2001/04/xmldsig-more#sha384'
        : 'http://www.w3.org/2001/04/xmlenc#' + hash.toLowerCase().replace('-', '');
    const value = await globalThis.crypto.subtle.digest(hash, new TextEncoder().encode(payload));
    const transform = multi
        ? '<Transform Algorithm="' + filter + '"><dsig-xpath:XPath xmlns:dsig-xpath="' + filter +
          '" xmlns:ds="' + ds + '" Filter="subtract">/*/ds:Signature</dsig-xpath:XPath></Transform>'
        : '<Transform Algorithm="' + ds + 'enveloped-signature"/>';
    return parseXml('<SignedInfo xmlns="' + ds + '"><CanonicalizationMethod Algorithm="' + exclusive +
        '"/><SignatureMethod Algorithm="' + signatureUri(id) + '"/><Reference URI=""><Transforms>' +
        transform + '<Transform Algorithm="' + exclusive + '"/></Transforms><DigestMethod Algorithm="' + uri +
        '"/><DigestValue>' + bytesToBase64(new Uint8Array(value)) + '</DigestValue></Reference></SignedInfo>').root;
}

function multiple(info: XmlElement): boolean {
    const transforms = single(single(info, 'Reference'),'Transforms');
    const first = childElements(transforms, ds, 'Transform')[0];
    if (!first || attributeValue(first, 'Algorithm') !== filter) return false;
    if (single(first, 'XPath', filter).inScopeNamespaces['ds'] !== ds) throw invalidSig('Invalid XPath namespace');
    return true;
}

/** DCC.NET whole-document XMLDSig profile. No general XPath, URI dereferencing or network access. */
export const DCCXmlSignature = {
    async sign(xml: string, options: DCCSignOptions): Promise<string> {
        const {doc, root, blocks, payload} = read(xml, options.xmlLimits, options.maxSignatures);
        signatureLimit(blocks.length + 1, options.maxSignatures);
        if (!DCCSchema.validate(doc).isValid) throw invalidSig('DCC schema validation failed');
        const {signingKey:key, allowCoSigning:multi = false} = options;
        if (blocks.length && (!multi || !blocks.every(b => multiple(single(b,'SignedInfo')))))
            throw invalidSig('Existing signatures require the co-signing transform');
        const info = await signedInfo(key.algorithm, multi, payload);
        const encoded = canonical(info);
        const signature = await key.sign(new TextEncoder().encode(encoded));
        // Exclusive canonicalization omits the prefix used only in the XPath text.
        const markup = multi ? encoded.replace('<dsig-xpath:XPath ', '<dsig-xpath:XPath xmlns:ds="' + ds + '" ') : encoded;
        const block = '<Signature xmlns="' + ds + '">' + markup + '<SignatureValue>' + bytesToBase64(signature) +
            '</SignatureValue><KeyInfo><dsig11:DEREncodedKeyValue xmlns:dsig11="' + ds11 + '">' +
            bytesToBase64(key.exportSubjectPublicKeyInfo()) + '</dsig11:DEREncodedKeyValue></KeyInfo></Signature>';
        const pos = xml.lastIndexOf('</' + formatQName(root.name));
        if (pos < 0) throw invalidSig('Missing DCC closing tag');
        const output = xml.slice(0,pos) + block + xml.slice(pos);
        const signed = read(output, options.xmlLimits, options.maxSignatures);
        if (!DCCSchema.validate(signed.doc).isValid) throw invalidSig('DCC schema validation failed');
        if (signed.blocks.length !== blocks.length + 1 || signed.payload !== payload) throw invalidSig('Invalid signed XML');
        return output;
    },

    async verify(xml: string, options: DCCVerifyOptions = {}): Promise<DCCSignatureResult> {
        const report = new Verification(options);
        const profile = options.validateSchematron === true;
        try {
            const {doc, blocks, payload} = read(xml, options.xmlLimits, options.maxSignatures);
            report.begin(blocks.length, options.maxSignatures);
            if (profile || (options.validateSchema ?? true)) report.validation = DCCSchema.validate(doc, { schematron: profile, xmlLimits: options.xmlLimits });
            if (report.audit) report.audit.payload = await report.audit.bytes(new TextEncoder().encode(payload));
            if (!blocks.length) throw invalidSig('Unsigned DCC');
            for (const block of blocks) await report.signer(async check => {
                const info = single(block,'SignedInfo');
                const method = attributeValue(single(info,'SignatureMethod'),'Algorithm');
                const id = Object.values(DCCSignatureAlgorithm).find(a => signatureUri(a) === method);
                if (!id) throw new DCCSignatureError('ERR_SIGNATURE_ALGORITHM', 'Unsupported signature algorithm');
                check.algorithm = id;
                const multi = multiple(info);
                if (!multi && blocks.length !== 1) throw invalidSig('Unexpected additional signature');
                // Accept only the exact transforms, reference, digest and method of this profile.
                const encoded = canonical(info);
                const expected = await signedInfo(id, multi, payload);
                const matches = encoded === canonical(expected);
                if (!matches && !report.audit) throw invalidSig('Invalid reference or digest');
                const input = new TextEncoder().encode(encoded);
                const value = base64ToBytes(elementText(single(block,'SignatureValue')));
                if (report.audit) {
                    const reference = (node: XmlElement): string => elementText(single(single(node, 'Reference'), 'DigestValue'));
                    const computedBase64 = reference(expected);
                    const declared = reference(info);
                    const declaredBase64 = declared.length === computedBase64.length && /^[A-Za-z0-9+/]+={0,2}$/.test(declared)
                        ? declared : null;
                    await report.audit.signed(input, value, { xmlReference: {
                        digestAlgorithm: digest(id), declaredBase64, computedBase64, signedInfoMatches: matches,
                        canonicalization: exclusive, transform: multi ? filter : ds + 'enveloped-signature',
                    } });
                }
                if (!matches) throw invalidSig('Invalid reference or digest');
                let keys = report.keys;
                if (report.importer) {
                    check.unavailable = true;
                    const embedded = single(single(block,'KeyInfo'),'DEREncodedKeyValue',ds11);
                    keys = [await report.importer(id,base64ToBytes(elementText(embedded)))];
                }
                return report.match(check, (keys ?? []).filter(k => k.algorithm === id), input, value);
            });
            return report.finish(profile);
        } catch (error) {
            return report.finish(profile, error);
        }
    }
};
