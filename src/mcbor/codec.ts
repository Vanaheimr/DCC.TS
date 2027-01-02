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


import {
    cbor,
    encode,
    mcborToJson,
    mcborToJsonText,
    transform,
    type CborValue,
    type JsonValue,
    type ToJsonOptions,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
import { parseStandaloneSignatureBlock } from '../signatures/block.js';
import { COSE_SIGN_TAG as signTag } from '@vanaheimr/cose';
import { MCBOR_DCC_MEDIA_TYPE as mediaType, readEnvelope } from './cose.js';
import { signatureLimit } from '../signatures/verification.js';
import { checkInput, decodeBounded, type DCCMcborLimits } from './limits.js';
export type { DCCMcborLimits } from './limits.js';
import { DigitalCalibrationCertificate, type DCCParseOptions } from '../dcc/certificate.js';
import { formatDSIDecimal } from '../dsi/number.js';
import type { DSIReal } from '../dsi/real.js';
import { decodeDSIReal, encodeDSIReal } from './dsi.js';
import { DCCError, DCCMcborError, DCCXmlError } from '../errors.js';
import {
    decodeDCCAdministrativeData,
    encodeDCCAdministrativeData,
} from './administrativeData.js';
import {
    decodeDCCByteData,
    decodeDCCText,
    encodeDCCByteData,
    encodeDCCText,
} from './common.js';
import {
    DECIMAL_FRACTION_TAG,
    decodeDsiDecimal,
    decodeXmlAstNode,
    encodeXmlAstNode,
    expectArray,
    expectMap,
    expectText,
    invalidMcbor,
    optArray,
    optText,
    pushOptArray,
    pushOptText,
    reqField,
    reqText,
    type CborEntry,
} from './helpers.js';
import {
    decodeDCCMeasurementResultList,
    encodeDCCMeasurementResultList,
} from './measurementResults.js';

/** IANA media type for binary mCBOR-DCC documents (`MCBOR-DCC.md` §2). */
export const MCBOR_DCC_MEDIA_TYPE = mediaType;

/** Format discriminator string in `DccRootMap` (`MCBOR-DCC.md` §4.1). */
export const MCBOR_DCC_FORMAT = 'mCBOR-DCC';

/** Format version integer in `DccRootMap` (`MCBOR-DCC.md` §4.1). */
export const MCBOR_DCC_FORMAT_VERSION = 1;

/** IANA Self-Described CBOR Tag (`0xd9d9f7`). */
export const SELF_DESCRIBED_CBOR_TAG = 55799;

/** RFC 9052 `COSE_Sign` CBOR Tag (`0xd862`). */
export const COSE_SIGN_TAG = signTag;

/** Encode a single lossless mCBOR-DCC reading as Tag 44252 or DsiRealMap. */
export function encodeDccReading(real: DSIReal): Uint8Array {
    const bytes = encode(encodeDSIReal(real), { floats: 'shortest', mapKeys: 'sorted' });
    checkInput(bytes);
    return bytes;
}

/** Decode one canonical mCBOR-DCC reading, including negative zero. */
export function decodeDccReading(bytes: Uint8Array, limits?: DCCMcborLimits): DSIReal {
    const real = decodeDSIReal(decodeBounded(bytes, limits));
    const canonical = encodeDccReading(real);
    if (bytes.length !== canonical.length || !bytes.every((b, i) => b === canonical[i])) {
        throw invalidMcbor('Noncanonical mCBOR-DCC reading.');
    }
    return real;
}


/**
 * Options for encoding a {@link DigitalCalibrationCertificate} into deterministic mCBOR-DCC bytes.
 */
export interface EncodeMcborOptions {
    /**
     * When `true`, silently drops non-canonical `<ds:Signature>` XML blocks instead of throwing
     * `DCCXmlError('ERR_NON_CANONICAL_SIGNED_XML')` (`MCBOR-DCC.md` §5.2).
     */
    readonly stripNonCanonicalXmlSignatures?: boolean | undefined;
    /** Optional unit registry passed when checking CBOR Tag 44252 bijectivity. */
    readonly registry?:                       UnitRegistry | undefined;
}

/**
 * Options for decoding a {@link DigitalCalibrationCertificate} from deterministic mCBOR-DCC bytes.
 */
export interface DecodeMcborOptions extends DCCMcborLimits {
    /** Optional unit registry used to resolve CBOR Tag 44252 units. */
    readonly registry?: UnitRegistry | undefined;
}

/** Projection options. Set binary input and envelope limits alongside the CBOR decoder limits. */
export type DCCMcborJsonOptions = ToJsonOptions & EncodeMcborOptions & {
    readonly cbor?: (ToJsonOptions['cbor'] & DCCMcborLimits) | undefined;
};

/**
 * Options for {@link DigitalCalibrationCertificate.parseAuto}.
 */
export interface ParseAutoOptions extends DecodeMcborOptions {
    /** Optional XML parser options when the input is detected as DCC-XML. */
    readonly xml?: DCCParseOptions | undefined;
}

// ---------------------------------------------------------------------------
// §4.1 & §5 Root Certificate Codec & Public Entry Points
// ---------------------------------------------------------------------------

/**
 * Builds the deterministic CBOR AST (`#6.55799(DccRootMap)`) for a {@link DigitalCalibrationCertificate}.
 */
export function certificateToMcborAst(
    certificate: DigitalCalibrationCertificate,
    options?: EncodeMcborOptions,
): CborValue {
    const registry = options?.registry;
    let xmlSignaturesToEmit = certificate.xmlSignatures;
    signatureLimit(xmlSignaturesToEmit?.length ?? 0);

    if (xmlSignaturesToEmit !== undefined && xmlSignaturesToEmit.length > 0 && !certificate.isSignedXmlCanonical()) {
        if (options?.stripNonCanonicalXmlSignatures === true) {
            xmlSignaturesToEmit = undefined;
        } else {
            throw new DCCXmlError(
                'ERR_NON_CANONICAL_SIGNED_XML',
                'Signed DCC-XML is not in the Canonical DCC-XML Profile (e.g. contains inter-element indentation or non-canonical xs:all element order), so transporting XMLDSig signatures without payload duplication would break their digest. Canonicalize before signing or pass { stripNonCanonicalXmlSignatures: true }.',
            );
        }
    }

    const entries: CborEntry[] = [
        [cbor.text('format'), cbor.text(MCBOR_DCC_FORMAT)],
        [cbor.text('formatVersion'), cbor.int(MCBOR_DCC_FORMAT_VERSION)],
        [cbor.text('schemaVersion'), cbor.text(certificate.schemaVersion)],
        [cbor.text('administrativeData'), encodeDCCAdministrativeData(certificate.administrativeData, registry)],
        [cbor.text('measurementResults'), encodeDCCMeasurementResultList(certificate.measurementResults, registry)],
    ];
    pushOptText(entries, 'schemaLocation', certificate.schemaLocation);
    if (certificate.reportTitle !== undefined) {
        entries.push([cbor.text('reportTitle'), encodeDCCText(certificate.reportTitle)]);
    }
    if (certificate.comment !== undefined) {
        entries.push([cbor.text('comment'), cbor.array(certificate.comment.map(encodeXmlAstNode))]);
    }
    if (certificate.document !== undefined) {
        entries.push([cbor.text('document'), encodeDCCByteData(certificate.document, registry)]);
    }
    pushOptArray(entries, 'xmlSignatures', xmlSignaturesToEmit, cbor.text);

    return cbor.tag(SELF_DESCRIBED_CBOR_TAG, cbor.map(entries));
}

/**
 * Encodes a {@link DigitalCalibrationCertificate} into deterministic RFC 8949 mCBOR-DCC bytes (`#6.55799(DccRootMap)`).
 */
export function encodeCertificateToMcbor(
    certificate: DigitalCalibrationCertificate,
    options?: EncodeMcborOptions,
): Uint8Array {
    const ast = certificateToMcborAst(certificate, options);
    const bytes = encode(ast, { floats: 'shortest', mapKeys: 'sorted' });
    checkInput(bytes);
    return bytes;
}

function decodeDccRootMap(rootMapVal: CborValue, options?: DecodeMcborOptions): DigitalCalibrationCertificate {
    const registry = options?.registry;
    const map    = expectMap(rootMapVal, 'DccRootMap');
    const format = reqText(map, 'format', 'DccRootMap');
    if (format !== MCBOR_DCC_FORMAT) {
        throw invalidMcbor(`Unsupported mCBOR format '${format}' (expected '${MCBOR_DCC_FORMAT}').`);
    }
    const versionItem = reqField(map, 'formatVersion', 'DccRootMap');
    if (versionItem.type !== 'int' || versionItem.value !== BigInt(MCBOR_DCC_FORMAT_VERSION)) {
        throw new DCCMcborError(
            'ERR_MCBOR_UNSUPPORTED_VERSION',
            `Unsupported mCBOR-DCC formatVersion '${versionItem.type === 'int' ? versionItem.value.toString() : versionItem.type}' (expected ${MCBOR_DCC_FORMAT_VERSION}).`,
        );
    }

    const titleV   = map.get('reportTitle');
    const commentV = map.get('comment');
    const docV     = map.get('document');
    const xmlSigs  = optArray(map, 'xmlSignatures', 'DccRootMap', i => expectText(i, 'xmlSignatures[]'));

    signatureLimit(xmlSigs?.length ?? 0, options?.maxSignatures);
    return new DigitalCalibrationCertificate({
        signatures:         xmlSigs?.map(raw => parseStandaloneSignatureBlock(raw, options?.xmlLimits)),
        schemaVersion:      reqText(map, 'schemaVersion', 'DccRootMap'),
        schemaLocation:     optText(map, 'schemaLocation', 'DccRootMap'),
        reportTitle:        titleV !== undefined ? decodeDCCText(titleV) : undefined,
        administrativeData: decodeDCCAdministrativeData(reqField(map, 'administrativeData', 'DccRootMap'), registry),
        measurementResults: decodeDCCMeasurementResultList(reqField(map, 'measurementResults', 'DccRootMap'), registry),
        comment:            commentV !== undefined
            ? expectArray(commentV, 'DccRootMap.comment', true).map(i => decodeXmlAstNode(i))
            : undefined,
        document:           docV !== undefined ? decodeDCCByteData(docV, registry) : undefined,
        xmlSignatures:      xmlSigs,
    });
}

/**
 * Decodes deterministic mCBOR-DCC bytes (`#6.55799(DccRootMap)`) strictly into a {@link DigitalCalibrationCertificate}.
 *
 * Rejects non-deterministic CBOR encodings, duplicate keys, indefinite-length items, and trailing bytes.
 */
export function decodeCertificateFromMcbor(
    bytes: Uint8Array,
    options?: DecodeMcborOptions,
): DigitalCalibrationCertificate {
    try {
        const top = decodeBounded(bytes, options);
        if (!cbor.isTagged(top, SELF_DESCRIBED_CBOR_TAG)) {
            throw invalidMcbor(`Expected outer Self-Described CBOR Tag ${SELF_DESCRIBED_CBOR_TAG} (0xd9d9f7) on UnsignedMcborDcc.`);
        }
        return decodeDccRootMap(top.value, options);
    } catch (err) {
        if (err instanceof DCCError) {
            throw err;
        }
        throw invalidMcbor(err instanceof Error ? err.message : 'Failed to decode mCBOR-DCC.', err);
    }
}

function looksLikeXmlBytes(bytes: Uint8Array): boolean {
    let i = 0;
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
        i = 3;
    }
    while (i < bytes.length) {
        const b = bytes[i];
        if (b === 0x20 || b === 0x09 || b === 0x0A || b === 0x0D) {
            i += 1;
            continue;
        }
        return b === 0x3C;
    }
    return false;
}

/**
 * Auto-detects DCC-XML vs unsigned/signed binary mCBOR-DCC (`MCBOR-DCC.md` §2) and parses into a
 * {@link DigitalCalibrationCertificate}.
 *
 * Note: when `input` is a Tag `98` `COSE_Sign` envelope, `parseAutoCertificate` unwraps and decodes its
 * inner `UnsignedMcborDcc` payload without authenticating signatures — call `DCCMcborSignature.verify`
 * to authenticate signers!
 */
export function parseAutoCertificate(
    input: string | Uint8Array,
    options?: ParseAutoOptions,
): DigitalCalibrationCertificate {
    function parseXmlInput(text: string): DigitalCalibrationCertificate {
        return DigitalCalibrationCertificate.parse(text, {
            ...options?.xml, limits: { ...options?.xmlLimits, ...options?.xml?.limits },
            maxSignatures: options?.maxSignatures ?? options?.xml?.maxSignatures,
        });
    }
    if (typeof input === 'string') return parseXmlInput(input);

    checkInput(input, options?.maxInputBytes);
    if (input.length === 0) {
        throw invalidMcbor('Cannot parse empty byte buffer as DCC-XML or mCBOR-DCC.');
    }

    if (looksLikeXmlBytes(input)) {
        let xmlTextDecoded: string;
        try {
            xmlTextDecoded = new TextDecoder('utf-8', { fatal: true }).decode(input);
        } catch (err) {
            throw new DCCXmlError('ERR_XML_SYNTAX', 'Invalid UTF-8 byte sequence in DCC-XML input.', { cause: err });
        }
        return parseXmlInput(xmlTextDecoded);
    }

    try {
        const top = decodeBounded(input, options);
        if (top.type === 'tag' && top.tag === BigInt(COSE_SIGN_TAG)) {
            const payload = readEnvelope(top, options, 'inspect').payload;
            return decodeCertificateFromMcbor(payload, options);
        }
        if (top.type === 'tag' && top.tag === BigInt(SELF_DESCRIBED_CBOR_TAG)) {
            const inner = top.value;
            if (inner.type === 'tag' && inner.tag === BigInt(COSE_SIGN_TAG)) {
                const payload = readEnvelope(inner, options, 'inspect').payload;
                return decodeCertificateFromMcbor(payload, options);
            }
            return decodeDccRootMap(inner, options);
        }
        throw invalidMcbor('Unrecognized binary DCC input: expected CBOR Tag 55799, CBOR Tag 98, or UTF-8 XML.');
    } catch (err) {
        if (err instanceof DCCError) {
            throw err;
        }
        throw invalidMcbor(err instanceof Error ? err.message : 'Failed to parse binary mCBOR-DCC input.', err);
    }
}

function normalizeNonFiniteFloatsForJson(ast: CborValue): CborValue {
    return transform(ast, item => {
        if (item.type === 'float') {
            if (Number.isNaN(item.value)) {
                return cbor.text('NaN');
            }
            if (item.value === Number.POSITIVE_INFINITY) {
                return cbor.text('INF');
            }
            if (item.value === Number.NEGATIVE_INFINITY) {
                return cbor.text('-INF');
            }
        }
        return item;
    });
}

// Apply the same nested budgets even when a caller supplies a custom JSON tag handler.
function projectionInput(input: DigitalCalibrationCertificate | Uint8Array, options?: DCCMcborJsonOptions): CborValue {
    if (!(input instanceof Uint8Array)) return certificateToMcborAst(input, options);
    const limits = options?.cbor;
    const top = decodeBounded(input, limits, limits?.strict);
    let node = cbor.isTagged(top, SELF_DESCRIBED_CBOR_TAG) ? top.value : top;
    if (cbor.isTagged(node, COSE_SIGN_TAG)) {
        const payload = readEnvelope(node, limits, 'inspect').payload;
        const inner = decodeBounded(payload, limits);
        if (!cbor.isTagged(inner, SELF_DESCRIBED_CBOR_TAG) || inner.value.type !== 'map')
            throw invalidMcbor('Expected a single unsigned mCBOR-DCC payload.');
        node = inner.value;
    }
    if (node.type === 'map') {
        const signatures = optArray(expectMap(node, 'DccRootMap'), 'xmlSignatures', 'DccRootMap',
            i => expectText(i, 'xmlSignatures[]'));
        signatureLimit(signatures?.length ?? 0, limits?.maxSignatures);
        for (const xml of signatures ?? []) parseStandaloneSignatureBlock(xml, limits?.xmlLimits);
    }
    return top;
}

/**
 * Converts a {@link DigitalCalibrationCertificate} or deterministic mCBOR-DCC `Uint8Array` into a human-readable
 * `mJSON-DCC` value tree via `@vanaheimr/metrological-cbor`'s `mcborToJson`, formatting CBOR Tag `44252` readings
 * as canonical metrological strings and preserving exact decimal scale & arbitrary-precision integers without
 * IEEE-754 rounding.
 */
export function certificateToMcborJson(
    input: DigitalCalibrationCertificate | Uint8Array,
    options?: DCCMcborJsonOptions,
): JsonValue {
    const rawAst = projectionInput(input, options);

    const safeAst = normalizeNonFiniteFloatsForJson(rawAst);

    const resolvedOptions: ToJsonOptions = {
        ...options,
        bigIntegers: options?.bigIntegers ?? 'string',
        onUnknownTag: options?.onUnknownTag ?? ((tagNum, taggedValue, path): JsonValue => {
            if (tagNum === BigInt(SELF_DESCRIBED_CBOR_TAG)) {
                return mcborToJson(taggedValue, resolvedOptions);
            }
            if (tagNum === BigInt(COSE_SIGN_TAG)) {
                if (path.length) throw invalidMcbor('Nested COSE_Sign in mJSON-DCC.');
                const payload = readEnvelope(cbor.tag(COSE_SIGN_TAG, taggedValue), options?.cbor, 'inspect').payload;
                const inner = decodeBounded(payload, options?.cbor);
                if (!cbor.isTagged(inner, SELF_DESCRIBED_CBOR_TAG) || inner.value.type !== 'map') {
                    throw invalidMcbor('Expected a single unsigned mCBOR-DCC payload.');
                }
                return mcborToJson(normalizeNonFiniteFloatsForJson(inner.value), resolvedOptions);
            }
            if (tagNum === BigInt(DECIMAL_FRACTION_TAG)) {
                const dec = decodeDsiDecimal(cbor.tag(DECIMAL_FRACTION_TAG, taggedValue), `JSON${path.length > 0 ? `/${path.join('/')}` : ''}`);
                return formatDSIDecimal(dec);
            }
            throw invalidMcbor(`Unsupported CBOR Tag ${tagNum.toString()} during mJSON-DCC conversion.`);
        }),
    };

    return mcborToJson(safeAst, resolvedOptions);
}

/**
 * Converts a {@link DigitalCalibrationCertificate} or deterministic mCBOR-DCC `Uint8Array` into exact JSON text
 * via `@vanaheimr/metrological-cbor`'s `mcborToJsonText`.
 */
export function certificateToMcborJsonText(
    input: DigitalCalibrationCertificate | Uint8Array,
    options?: DCCMcborJsonOptions,
): string {
    const rawAst = projectionInput(input, options);
    const safeAst = normalizeNonFiniteFloatsForJson(rawAst);
    return mcborToJsonText(safeAst, options);
}
