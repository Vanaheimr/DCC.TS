/*
 * Copyright (c) 2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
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
import { parseXml } from '../xml/parser.js';
import { canonical } from './canonical.js';
import { DCCSignatureAlgorithm, DCCSignaturePolicy, digest, family, signatureUri,
    type DCCSigningKey, type DCCVerificationKey } from './profiles.js';

const ds = DCCSchema.XMLDSIG_NAMESPACE_URI;
const ds11 = 'http://www.w3.org/2009/xmldsig11#';
const exclusive = 'http://www.w3.org/2001/10/xml-exc-c14n#';
const filter = 'http://www.w3.org/2002/06/xmldsig-filter2';

export interface DCCSignOptions {
    readonly signingKey: DCCSigningKey;
    readonly allowCoSigning?: boolean;
}

export interface DCCVerifyOptions {
    readonly trustedKeys?: readonly DCCVerificationKey[];
    /** Explicit opt-in for integrity checks without signer authentication. */
    readonly importEmbeddedKey?: (algorithm: DCCSignatureAlgorithm, spki: Uint8Array) => Promise<DCCVerificationKey>;
    readonly validateSchema?: boolean;
    readonly policy?: DCCSignaturePolicy;
}

export interface DCCSignatureResult {
    readonly allValid: boolean;
    readonly isHybridProtected: boolean;
    readonly isQuantumResistant: boolean;
    readonly signatures: readonly DCCSignatureAlgorithm[];
    readonly errors: readonly string[];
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

function read(xml: string, validate: boolean): { root: XmlElement; blocks: XmlElement[]; payload: string } {
    // The DCC AST discards processing instructions, so exclude them from this profile.
    if (xml.replace(/^\uFEFF?<\?xml\s[^?]*\?>/, '').includes('<?')) throw invalidSig('Unsupported processing instruction');
    const doc = parseXml(xml, {preserveWhitespace:true});
    const root = doc.root;
    if (root.name.namespaceUri !== DCCSchema.NAMESPACE_URI || root.name.localName !== 'digitalCalibrationCertificate' ||
        attributeValue(root,'schemaVersion') !== DCCSchema.SCHEMA_VERSION) throw invalidSig('Expected DCC 3.4.0');
    if (validate && !DCCSchema.validate(xml).isValid) throw invalidSig('DCC schema validation failed');
    const blocks = childElements(root, ds, 'Signature');
    function visit(node: XmlElement): void {
        for (const child of childElements(node)) {
            if (node !== root && child.name.namespaceUri === ds && child.name.localName === 'Signature')
                throw invalidSig('Nested signature');
            visit(child);
        }
    }
    visit(root);
    const payload = canonical({...root, children:root.children.filter(c => c.kind !== 'element' || !blocks.includes(c))});
    return {root, blocks, payload};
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
        const {root, blocks, payload} = read(xml, true);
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
        const signed = read(output,true);
        if (signed.blocks.length !== blocks.length + 1 || signed.payload !== payload) throw invalidSig('Invalid signed XML');
        return output;
    },

    async verify(xml: string, options: DCCVerifyOptions = {}): Promise<DCCSignatureResult> {
        const signatures: DCCSignatureAlgorithm[] = [];
        try {
            const {blocks,payload} = read(xml, options.validateSchema ?? true);
            if (!blocks.length) throw invalidSig('Unsigned DCC');
            const policy = options.policy ?? DCCSignaturePolicy.RequireAllPresentValid;
            if (!Object.values(DCCSignaturePolicy).includes(policy)) throw invalidSig('Unknown signature policy');
            for (const block of blocks) {
                const info = single(block,'SignedInfo');
                const method = attributeValue(single(info,'SignatureMethod'),'Algorithm');
                const id = Object.values(DCCSignatureAlgorithm).find(a => signatureUri(a) === method);
                if (!id) throw new DCCSignatureError('ERR_SIGNATURE_ALGORITHM', 'Unsupported signature algorithm');
                const multi = multiple(info);
                if (!multi && blocks.length !== 1) throw invalidSig('Unexpected additional signature');
                // Accept only the exact transforms, reference, digest and method of this profile.
                const encoded = canonical(info);
                if (encoded !== canonical(await signedInfo(id,multi,payload))) throw invalidSig('Invalid reference or digest');
                const value = base64ToBytes(elementText(single(block,'SignatureValue')));
                const input = new TextEncoder().encode(encoded);
                let keys = options.trustedKeys;
                if (keys === undefined && options.importEmbeddedKey) {
                    const embedded = single(single(block,'KeyInfo'),'DEREncodedKeyValue',ds11);
                    keys = [await options.importEmbeddedKey(id,base64ToBytes(elementText(embedded)))];
                }
                let valid = false;
                for (const key of keys ?? []) {
                    if (key.algorithm === id && await key.verify(input,value)) {
                        valid = true;
                        break;
                    }
                }
                if (!valid) throw invalidSig('No matching verification key or invalid signature');
                signatures.push(id);
            }
            const pq = signatures.some(id => family(id) !== 'classical');
            const hybrid = signatures.some(id => family(id) === 'composite') ||
                (pq && signatures.some(id => family(id) === 'classical'));
            if ((policy === 'RequireHybrid' && !hybrid) || (policy === 'RequirePostQuantum' && !pq))
                throw invalidSig('Signature policy not satisfied');
            return {allValid:true, isHybridProtected:hybrid, isQuantumResistant:pq, signatures, errors:[]};
        } catch (error) {
            return {allValid:false, isHybridProtected:false, isQuantumResistant:false, signatures,
                errors:[error instanceof Error ? error.message : 'Verification failed']};
        }
    }
};
