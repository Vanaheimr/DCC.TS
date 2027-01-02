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

import { checkXmlTree } from '../xml/parser.js';
import type { JsonValue, ToJsonOptions } from '@vanaheimr/metrological-cbor';
import { DCCMcborError, DCCModelError, DCCSignatureError } from '../errors.js';
import {
    certificateToMcborJson,
    certificateToMcborJsonText,
    decodeCertificateFromMcbor,
    encodeCertificateToMcbor,
    parseAutoCertificate,
    type DecodeMcborOptions,
    type EncodeMcborOptions,
    type ParseAutoOptions,
} from '../mcbor/codec.js';
import { signatureLimit } from '../signatures/verification.js';
import { DCCMcborSignature, type DCCMcborSignOptions, type DCCMcborMultiSignOptions } from '../mcbor/signatures.js';
import { DCCSchema, type DCCValidateOptions } from '../schemas/dccSchema.js';
import { DCCValidationError, type DCCValidationResult } from '../schemas/validationResult.js';
import { DCCSchematron, type DCCSchematronResult } from '../schemas/schematron.js';
import { parseStandaloneSignatureBlock } from '../signatures/block.js';
import { canonical } from '../signatures/canonical.js';
import { family, type DCCSigningKey } from '../signatures/profiles.js';
import { DCCXmlSignature, type DCCSignOptions } from '../signatures/xml.js';
import {
    attributeValue,
    childElement,
    childElements,
    createXmlDocument,
    createXmlElement,
    qname,
    xmlAttribute,
    type XmlAttribute,
    type XmlDocument,
    type XmlElement,
    type XmlNamespaceDeclaration,
} from '../xml/ast.js';
import { parseXml, type XmlParseOptions } from '../xml/parser.js';
import { serializeXml, serializeXmlElement, type XmlWriteOptions } from '../xml/writer.js';
import {
    DCCAdministrativeData,
    type DCCAdministrativeDataOptions,
    type DCCRespPerson,
} from './administrativeData.js';
import {
    DCCByteData,
    DCCText,
    type DCCByteDataOptions,
    type DCCTextInput,
} from './common.js';
import {
    DCCMeasurementResultList,
    type DCCMeasurementResult,
    type DCCMeasurementResultListOptions,
    type DCCQuantity,
} from './measurementResults.js';

const DCC = DCCSchema.NAMESPACE_URI;
const SI  = DCCSchema.SI_NAMESPACE_URI;
const DS  = DCCSchema.XMLDSIG_NAMESPACE_URI;
const XSI = DCCSchema.XSI_NAMESPACE_URI;

let pendingSourceUnsignedCanonicalXml: string | undefined;

function signatureNeedsRootDsPrefix(element: XmlElement): boolean {
    if (element.namespaceDeclarations.some(d => d.prefix === 'ds' && d.namespaceUri === DS)) {
        return false;
    }
    if ((element.name.prefix === 'ds' && element.name.namespaceUri === DS) ||
        element.attributes.some(a => a.name.prefix === 'ds' && a.name.namespaceUri === DS)) {
        return true;
    }
    for (const child of childElements(element)) {
        if (signatureNeedsRootDsPrefix(child)) {
            return true;
        }
    }
    return false;
}

function extractRawSignatureBlocks(xmlSource: string, sigElements: readonly XmlElement[]): string[] {
    const strippedBom = xmlSource.startsWith('\uFEFF') ? xmlSource.slice(1) : xmlSource;
    const normalized  = strippedBom.replace(/\r\n?/g, '\n');

    const lineStarts: number[] = [0];
    for (let i = 0; i < normalized.length; i++) {
        if (normalized[i] === '\n') {
            lineStarts.push(i + 1);
        }
    }

    return sigElements.map(sigEl => {
        const loc = sigEl.location;
        if (loc === undefined) {
            return serializeXmlElement(sigEl, { pretty: false });
        }
        const lineStart = lineStarts[loc.line - 1];
        if (lineStart === undefined) {
            return serializeXmlElement(sigEl, { pretty: false });
        }
        const startOffset = lineStart + (loc.column - 1);
        if (normalized[startOffset] !== '<') {
            return serializeXmlElement(sigEl, { pretty: false });
        }

        let pos   = startOffset;
        let depth = 0;
        while (pos < normalized.length) {
            if (normalized[pos] !== '<') {
                const nextLt = normalized.indexOf('<', pos);
                if (nextLt < 0) {
                    break;
                }
                pos = nextLt;
                continue;
            }
            if (normalized.startsWith('<!--', pos)) {
                const endComment = normalized.indexOf('-->', pos + 4);
                if (endComment < 0) {
                    break;
                }
                pos = endComment + 3;
                continue;
            }
            if (normalized.startsWith('<![CDATA[', pos)) {
                const endCdata = normalized.indexOf(']]>', pos + 9);
                if (endCdata < 0) {
                    break;
                }
                pos = endCdata + 3;
                continue;
            }
            if (normalized.startsWith('<?', pos)) {
                const endPi = normalized.indexOf('?>', pos + 2);
                if (endPi < 0) {
                    break;
                }
                pos = endPi + 2;
                continue;
            }
            if (normalized.startsWith('</', pos)) {
                const endClose = normalized.indexOf('>', pos + 2);
                if (endClose < 0) {
                    break;
                }
                pos    = endClose + 1;
                depth -= 1;
                if (depth === 0) {
                    return normalized.slice(startOffset, pos);
                }
                continue;
            }

            pos += 1;
            let selfClosing = false;
            while (pos < normalized.length) {
                const ch = normalized[pos];
                if (ch === '"' || ch === '\'') {
                    const closeQuote = normalized.indexOf(ch, pos + 1);
                    if (closeQuote < 0) {
                        pos = normalized.length;
                        break;
                    }
                    pos = closeQuote + 1;
                    continue;
                }
                if (normalized.startsWith('/>', pos)) {
                    selfClosing = true;
                    pos += 2;
                    break;
                }
                if (ch === '>') {
                    pos += 1;
                    break;
                }
                pos += 1;
            }
            if (selfClosing) {
                if (depth === 0) {
                    return normalized.slice(startOffset, pos);
                }
            } else {
                depth += 1;
            }
        }
        return serializeXmlElement(sigEl, { pretty: false });
    });
}

function unsignedCanonicalPayload(root: XmlElement): string {
    const blocks = childElements(root, DS, 'Signature');
    return canonical({
        ...root,
        children: root.children.filter(c => c.kind !== 'element' || !blocks.includes(c)),
    });
}

/** XML parsing options for the certificate model. */
export interface DCCParseOptions extends XmlParseOptions {
    /** Maximum XML signature count before validation and model construction. Defaults to 32. */
    readonly maxSignatures?: number | undefined;
    /** Validate the source tree before model conversion. Pass options to also request Schematron. */
    readonly strict?: boolean | Omit<DCCValidateOptions, 'xmlLimits'> | undefined;
}

export interface DigitalCalibrationCertificateOptions {
    /**
     * DCC schema version attribute (`@schemaVersion`).
     * Defaults to {@link DCCSchema.SCHEMA_VERSION} (`"3.4.0-rc.4"`).
     */
    readonly schemaVersion?:      string | undefined;
    /**
     * Optional `@xsi:schemaLocation` attribute preserved on `<dcc:digitalCalibrationCertificate>`
     * (e.g. `"https://ptb.de/dcc https://ptb.de/dcc/v3.4.0-rc.4/dcc.xsd"`).
     */
    readonly schemaLocation?:     string | undefined;
    /** Optional ISO/IEC 17025 report title (`<dcc:reportTitle>`, introduced in DCC v3.4.0). */
    readonly reportTitle?:        DCCTextInput | undefined;
    readonly administrativeData:  DCCAdministrativeData | DCCAdministrativeDataOptions;
    readonly measurementResults:  DCCMeasurementResultList | DCCMeasurementResultListOptions | readonly DCCMeasurementResult[];
    /** Optional unregulated `<dcc:comment>` XML child elements (`xs:any`). */
    readonly comment?:            readonly XmlElement[] | undefined;
    /** Optional embedded human-readable document (`<dcc:document>`, e.g. PDF or HTML). */
    readonly document?:           DCCByteData | DCCByteDataOptions | undefined;
    /** Optional W3C XMLDSig `<ds:Signature>` envelopes. */
    readonly signatures?:         readonly XmlElement[] | undefined;
    /** Optional verbatim `<Signature>` XML blocks preserved for Canonical DCC-XML / mCBOR-DCC transport. */
    readonly xmlSignatures?:      readonly string[] | undefined;
}

/**
 * Strongly-typed PTB Digital Calibration Certificate v3.4.0 root domain object
 * (`<dcc:digitalCalibrationCertificate>`).
 */
export class DigitalCalibrationCertificate {

    static readonly XML_NAME = qname(DCC, 'digitalCalibrationCertificate', 'dcc');

    readonly schemaVersion:      string;
    readonly schemaLocation:     string | undefined;
    readonly reportTitle:        DCCText | undefined;
    readonly administrativeData: DCCAdministrativeData;
    readonly measurementResults: DCCMeasurementResultList;
    readonly comment:            readonly XmlElement[] | undefined;
    readonly document:           DCCByteData | undefined;
    readonly signatures:         readonly XmlElement[] | undefined;
    readonly xmlSignatures:      readonly string[] | undefined;

    readonly #sourceUnsignedCanonicalXml: string | undefined;

    constructor(options: DigitalCalibrationCertificateOptions) {
        const capturedSourceC14n = pendingSourceUnsignedCanonicalXml;
        pendingSourceUnsignedCanonicalXml = undefined;

        const version = options.schemaVersion ?? DCCSchema.SCHEMA_VERSION;
        if (version.trim().length === 0) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'DigitalCalibrationCertificate schemaVersion must not be empty.');
        }
        if (options.schemaLocation?.trim().length === 0) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'DigitalCalibrationCertificate schemaLocation must not be empty when specified.');
        }

        let resolvedSignatures: readonly XmlElement[] | undefined;
        let resolvedRawSignatures: readonly string[] | undefined;

        if (options.xmlSignatures !== undefined && options.xmlSignatures.length > 0) {
            const parsedSigs = options.signatures?.length === options.xmlSignatures.length
                ? [...options.signatures]
                : options.xmlSignatures.map(raw => parseStandaloneSignatureBlock(raw));
            for (const sig of parsedSigs) {
                if (sig.name.namespaceUri !== DS || sig.name.localName !== 'Signature') {
                    throw new DCCModelError(
                        'ERR_DCC_INVALID_ELEMENT',
                        `Expected W3C XMLDSig <ds:Signature> element, got '<${sig.name.localName}>' (${sig.name.namespaceUri}).`,
                    );
                }
            }
            resolvedSignatures    = Object.freeze(parsedSigs);
            resolvedRawSignatures = Object.freeze([...options.xmlSignatures]);
        } else if (options.signatures !== undefined && options.signatures.length > 0) {
            for (const sig of options.signatures) {
                if (sig.name.namespaceUri !== DS || sig.name.localName !== 'Signature') {
                    throw new DCCModelError(
                        'ERR_DCC_INVALID_ELEMENT',
                        `Expected W3C XMLDSig <ds:Signature> element, got '<${sig.name.localName}>' (${sig.name.namespaceUri}).`,
                    );
                }
            }
            resolvedSignatures    = Object.freeze([...options.signatures]);
            resolvedRawSignatures = Object.freeze(options.signatures.map(s => serializeXmlElement(s, { pretty: false })));
        }

        this.schemaVersion               = version;
        this.schemaLocation              = options.schemaLocation;
        this.reportTitle                 = options.reportTitle !== undefined ? DCCText.of(options.reportTitle) : undefined;
        this.administrativeData          = options.administrativeData instanceof DCCAdministrativeData
            ? options.administrativeData
            : new DCCAdministrativeData(options.administrativeData);
        this.measurementResults          = options.measurementResults instanceof DCCMeasurementResultList
            ? options.measurementResults
            : new DCCMeasurementResultList(options.measurementResults);
        this.comment                     = options.comment !== undefined ? Object.freeze([...options.comment]) : undefined;
        this.document                    = options.document === undefined
            ? undefined
            : (options.document instanceof DCCByteData ? options.document : new DCCByteData(options.document));
        this.signatures                  = resolvedSignatures;
        this.xmlSignatures               = resolvedRawSignatures;
        this.#sourceUnsignedCanonicalXml = capturedSourceC14n;
        Object.freeze(this);
    }

    /** Returns the responsible person marked with `<dcc:mainSigner>true</dcc:mainSigner>`, if any. */
    get mainSigner(): DCCRespPerson | undefined {
        return this.administrativeData.respPersons.find(p => p.mainSigner === true);
    }

    /** Collects all {@link DCCQuantity} entries across all measurement results in this certificate. */
    allQuantities(): readonly DCCQuantity[] {
        return this.measurementResults.allQuantities();
    }

    /** Returns all {@link DCCQuantity} entries whose `@refType` list contains `refType`. */
    findQuantitiesByRefType(refType: string): readonly DCCQuantity[] {
        return Object.freeze(this.allQuantities().filter(q => q.refType?.includes(refType) === true));
    }

    #buildUnsignedRootElement(includeDsNamespace: boolean): XmlElement {
        const namespaces: XmlNamespaceDeclaration[] = [
            { prefix: 'dcc', namespaceUri: DCC },
            { prefix: 'si',  namespaceUri: SI  },
        ];
        const attributes: XmlAttribute[] = [];
        if (this.schemaLocation !== undefined) {
            namespaces.push({ prefix: 'xsi', namespaceUri: XSI });
            attributes.push(xmlAttribute('schemaLocation', this.schemaLocation, XSI, 'xsi'));
        }
        if (includeDsNamespace) {
            namespaces.push({ prefix: 'ds', namespaceUri: DS });
        }
        attributes.push(xmlAttribute('schemaVersion', this.schemaVersion));

        const children: XmlElement[] = [];
        if (this.reportTitle !== undefined) {
            children.push(this.reportTitle.toXml('reportTitle'));
        }
        children.push(this.administrativeData.toXml('administrativeData'));
        children.push(this.measurementResults.toXml('measurementResults'));

        if (this.comment !== undefined) {
            children.push(
                createXmlElement(qname(DCC, 'comment', 'dcc'), {
                    children: this.comment,
                }),
            );
        }
        if (this.document !== undefined) {
            children.push(this.document.toXml('document'));
        }

        return createXmlElement(DigitalCalibrationCertificate.XML_NAME, {
            namespaceDeclarations: namespaces,
            attributes,
            children,
        });
    }

    /** Serializes this certificate to a root `<dcc:digitalCalibrationCertificate>` AST element. */
    toXml(): XmlElement {
        const sigs         = this.signatures;
        const hasSigs      = sigs !== undefined && sigs.length > 0;
        const unsignedRoot = this.#buildUnsignedRootElement(hasSigs);
        if (!hasSigs) {
            return unsignedRoot;
        }
        return createXmlElement(DigitalCalibrationCertificate.XML_NAME, {
            namespaceDeclarations: unsignedRoot.namespaceDeclarations,
            attributes:            unsignedRoot.attributes,
            children:              [...unsignedRoot.children, ...sigs],
        });
    }

    /** Wraps {@link toXml} inside a complete UTF-8 {@link XmlDocument}. */
    toXmlDocument(): XmlDocument {
        return createXmlDocument(this.toXml());
    }

    /** Serializes this certificate deterministically to an XML 1.0 string. */
    toXmlString(options?: XmlWriteOptions): string {
        return serializeXml(this.toXmlDocument(), options);
    }

    /**
     * Serializes this certificate strictly according to the **Canonical DCC-XML Profile** (`MCBOR-DCC.md` §5.1):
     * compact single-line UTF-8 XML without inter-element whitespace, canonical PTB `administrativeData` element order,
     * preserved `@xsi:schemaLocation` when present, and verbatim `<Signature>` XML blocks spliced immediately before
     * `</dcc:digitalCalibrationCertificate>`.
     */
    toCanonicalXmlString(): string {
        const needsRootDs  = this.signatures?.some(signatureNeedsRootDsPrefix) === true;
        const unsignedRoot = this.#buildUnsignedRootElement(needsRootDs);
        const unsignedXml  = serializeXml(createXmlDocument(unsignedRoot), {
            includeDeclaration: true,
            pretty:             false,
        });

        if (this.xmlSignatures === undefined || this.xmlSignatures.length === 0) {
            return unsignedXml;
        }

        const closeTag = '</dcc:digitalCalibrationCertificate>';
        const closePos = unsignedXml.lastIndexOf(closeTag);
        return unsignedXml.slice(0, closePos) + this.xmlSignatures.join('') + unsignedXml.slice(closePos);
    }

    /**
     * Checks whether any XMLDSig signatures attached to this certificate were computed over an unsigned XML payload
     * whose Exclusive-C14N bytes match {@link toCanonicalXmlString}.
     */
    isSignedXmlCanonical(): boolean {
        if (this.signatures === undefined || this.signatures.length === 0 || this.#sourceUnsignedCanonicalXml === undefined) {
            return true;
        }
        const canonicalRoot = parseXml(this.toCanonicalXmlString(), { preserveWhitespace: true }).root;
        return this.#sourceUnsignedCanonicalXml === unsignedCanonicalPayload(canonicalRoot);
    }

    /** Signs a new DCC in the Canonical DCC-XML Profile. Co-sign existing documents directly with `DCCXmlSignature.sign`. */
    async signToXmlString(options: DCCSignOptions): Promise<string> {
        if (this.signatures?.length) {
            throw new DCCSignatureError('ERR_SIGNATURE_INVALID', 'Co-sign the original XML to preserve existing signatures');
        }
        return DCCXmlSignature.sign(this.toCanonicalXmlString(), options);
    }

    /** Creates two independent root XMLDSig signatures (classical + post-quantum) bound to the same Canonical DCC-XML payload. */
    async signHybridDualToXmlString(classical: DCCSigningKey, pq: DCCSigningKey,
                                    options: Pick<DCCSignOptions, 'xmlLimits' | 'maxSignatures'> = {}): Promise<string> {
        if (family(classical.algorithm) !== 'classical' || family(pq.algorithm) !== 'pq') {
            throw new DCCSignatureError('ERR_SIGNATURE_ALGORITHM', 'Expected a classical and a post-quantum key');
        }
        signatureLimit(2, options.maxSignatures);
        const first = await this.signToXmlString({ ...options, signingKey: classical, allowCoSigning: true });
        return DCCXmlSignature.sign(first, { ...options, signingKey: pq, allowCoSigning: true });
    }

    /** Encodes this certificate into deterministic RFC 8949 mCBOR-DCC bytes (`#6.55799(DccRootMap)`). */
    toMcborBytes(options?: EncodeMcborOptions): Uint8Array {
        return encodeCertificateToMcbor(this, options);
    }

    /** Projects this certificate's lossless mCBOR-DCC representation into a human-readable `mJSON-DCC` value tree. */
    toMcborJson(options?: ToJsonOptions & EncodeMcborOptions): JsonValue {
        return certificateToMcborJson(this, options);
    }

    /** Projects this certificate's lossless mCBOR-DCC representation into exact `mJSON-DCC` text. */
    toMcborJsonText(options?: ToJsonOptions & EncodeMcborOptions): string {
        return certificateToMcborJsonText(this, options);
    }

    /** Signs this certificate into a deterministic RFC 9052 `COSE_Sign` (CBOR Tag `98`) binary mCBOR-DCC envelope. */
    async signToMcborBytes(options: DCCMcborSignOptions): Promise<Uint8Array> {
        return DCCMcborSignature.sign(this, options);
    }

    /** Creates two independent COSE signatures (classical + post-quantum) in a single `COSE_Sign` (CBOR Tag `98`) mCBOR-DCC envelope. */
    async signHybridDualToMcborBytes(classical: DCCSigningKey, pq: DCCSigningKey,
                                     options?: DCCMcborMultiSignOptions): Promise<Uint8Array> {
        if (family(classical.algorithm) !== 'classical' || family(pq.algorithm) !== 'pq') {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Expected a classical and a post-quantum key');
        }
        return DCCMcborSignature.signMulti(this, [classical, pq], options);
    }

    /** Decodes deterministic mCBOR-DCC bytes (`#6.55799(DccRootMap)`) strictly into a {@link DigitalCalibrationCertificate}. */
    static fromMcborBytes(bytes: Uint8Array, options?: DecodeMcborOptions): DigitalCalibrationCertificate {
        return decodeCertificateFromMcbor(bytes, options);
    }

    /**
     * Auto-detects DCC-XML (string or UTF-8 bytes) vs unsigned/signed binary mCBOR-DCC (CBOR Tag `55799` or Tag `98`)
     * and parses into a {@link DigitalCalibrationCertificate}.
     */
    static parseAuto(input: string | Uint8Array, options?: ParseAutoOptions): DigitalCalibrationCertificate {
        return parseAutoCertificate(input, options);
    }

    /** Validates the current model's XML representation. Use {@link parseValidated} to check the original XML. */
    validate(options?: DCCValidateOptions): DCCValidationResult {
        return DCCSchema.validate(this.toXmlDocument(), options);
    }

    /** Evaluates the Vanaheimr Schematron profile on this certificate's XML representation. */
    validateSchematron(): DCCSchematronResult {
        return DCCSchematron.validate(this.toXmlDocument());
    }

    /**
     * Validates the original XML against XSD before converting it to the model.
     * Set `schematron: true` to require the rc.4 profile as well.
     * Throws {@link DCCValidationError} for validation errors. Malformed XML and
     * parsing limits retain their XML errors. Signatures require separate verification.
     */
    static parseValidated(
        input: string | XmlDocument | XmlElement,
        options?: DCCValidateOptions & Pick<DCCParseOptions, 'maxSignatures'>,
    ): DigitalCalibrationCertificate {
        return DigitalCalibrationCertificate.parse(input, {
            strict: options ?? true, limits: options?.xmlLimits, maxSignatures: options?.maxSignatures,
        });
    }

    /**
     * Parses a `<dcc:digitalCalibrationCertificate>` from an XML string, {@link XmlDocument}, or root {@link XmlElement}.
     */
    static parse(
        input: string | XmlDocument | XmlElement,
        parseOptions?: DCCParseOptions,
    ): DigitalCalibrationCertificate {
        const strict = parseOptions?.strict;
        const validation = typeof strict === 'object' ? strict : undefined;
        const root = typeof input === 'string'
            ? parseXml(input, parseOptions).root
            : ('root' in input ? input.root : input);

        if (typeof input !== 'string') checkXmlTree(root, parseOptions?.limits);
        const sigEls = childElements(root, DS, 'Signature');
        signatureLimit(sigEls.length, parseOptions?.maxSignatures);

        if (strict) {
            const result = DCCSchema.validate(createXmlDocument(root), {
                ...validation, xmlLimits: parseOptions.limits,
            });
            if (!result.isValid) throw new DCCValidationError(result);
        }

        if (root.name.namespaceUri !== DCC || root.name.localName !== 'digitalCalibrationCertificate') {
            throw new DCCModelError(
                'ERR_DCC_INVALID_ELEMENT',
                `Expected <dcc:digitalCalibrationCertificate> root element in namespace '${DCC}', got '<${root.name.localName}>' in '${root.name.namespaceUri}'.`,
                root.location,
            );
        }

        const schemaVersion = attributeValue(root, 'schemaVersion');
        if (schemaVersion === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'Missing required @schemaVersion on <dcc:digitalCalibrationCertificate>.', root.location);
        }
        const schemaLocation = attributeValue(root, 'schemaLocation', XSI);

        const titleEl   = childElement(root, DCC, 'reportTitle');
        const adminEl   = childElement(root, DCC, 'administrativeData');
        const resultsEl = childElement(root, DCC, 'measurementResults');
        const commentEl = childElement(root, DCC, 'comment');
        const docEl     = childElement(root, DCC, 'document');

        if (adminEl === undefined || resultsEl === undefined) {
            throw new DCCModelError(
                'ERR_DCC_MISSING_REQUIRED',
                '<dcc:digitalCalibrationCertificate> requires <dcc:administrativeData> and <dcc:measurementResults>.',
                root.location,
            );
        }

        let rawSigBlocks: readonly string[] | undefined;
        let sourceUnsignedC14n: string | undefined;

        if (sigEls.length > 0) {
            if (typeof input === 'string') {
                const wsRoot = parseXml(input, { ...parseOptions, preserveWhitespace: true }).root;
                const wsSigs = childElements(wsRoot, DS, 'Signature');
                sourceUnsignedC14n = unsignedCanonicalPayload(wsRoot);
                rawSigBlocks       = extractRawSignatureBlocks(input, wsSigs);
            } else {
                sourceUnsignedC14n = unsignedCanonicalPayload(root);
            }
        }

        pendingSourceUnsignedCanonicalXml = sourceUnsignedC14n;
        try {
            return new DigitalCalibrationCertificate({
                schemaVersion,
                schemaLocation,
                reportTitle:        titleEl !== undefined ? DCCText.parse(titleEl)            : undefined,
                administrativeData: DCCAdministrativeData.parse(adminEl),
                measurementResults: DCCMeasurementResultList.parse(resultsEl),
                comment:            commentEl !== undefined ? childElements(commentEl)        : undefined,
                document:           docEl !== undefined     ? DCCByteData.parse(docEl)        : undefined,
                signatures:         sigEls.length > 0       ? sigEls                          : undefined,
                xmlSignatures:      rawSigBlocks,
            });
        } finally {
            pendingSourceUnsignedCanonicalXml = undefined;
        }
    }

    /**
     * Non-throwing variant of {@link parse}. Returns `undefined` if parsing fails.
     */
    static tryParse(
        input: string | XmlDocument | XmlElement,
        parseOptions?: DCCParseOptions,
    ): DigitalCalibrationCertificate | undefined {
        try {
            return DigitalCalibrationCertificate.parse(input, parseOptions);
        } catch {
            return undefined;
        }
    }

}
