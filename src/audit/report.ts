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

import { cbor, type DecodeLimits } from '@vanaheimr/metrological-cbor';
import { DCCAuditError, DCCXmlError } from '../errors.js';
import type { DCCMcborLimits } from '../mcbor/limits.js';
import { DCCMcborSignature } from '../mcbor/signatures.js';
import type { DCCCalculation } from '../metrology/audit.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import type { DCCValidationFinding } from '../schemas/validationResult.js';
import { EMBEDDED_DCC_XSD, EMBEDDED_SI_FORMAT_XSD, EMBEDDED_XMLDSIG_XSD, EMBEDDED_SCHEMATRON } from '../schemas/v3.4.0.generated.js';
import { DCCSignaturePolicy } from '../signatures/profiles.js';
import { verdict } from '../signatures/result.js';
import { DCCXmlSignature, type DCCVerifyOptions, type DCCSignatureResult, type DCCSignerResult } from '../signatures/xml.js';
import { DEFAULT_XML_LIMITS, type ResolvedXmlParseLimits } from '../xml/parser.js';
import { deterministicCbor, sha256, snapshot, utf8 } from './encoding.js';
import { AuditCapture, capture } from './capture.js';
import type { DCCByteEvidence, DCCSignerEvidence } from './evidence.js';
import type { DCCTrustConfiguration, DCCTrustProfile } from './trust.js';

/** Audit uses explicit trust or embedded-key integrity only. No key is trusted by default. */
export interface DCCAuditOptions extends DCCMcborLimits {
    readonly trust?: DCCTrustProfile;
    readonly importEmbeddedKey?: DCCVerifyOptions['importEmbeddedKey'];
    readonly policy?: DCCSignaturePolicy;
    readonly validateSchema?: boolean;
    readonly validateSchematron?: boolean;
    readonly maxKeyAttempts?: number;
    /** Full mode includes sensitive signed bytes and external AAD in Base64. */
    readonly evidence?: 'digests' | 'full';
    /** Aggregate raw bytes retained in full mode. Default 16 MiB. */
    readonly maxEvidenceBytes?: number;
    /** Application calculations, not assertions covered by the certificate signature. */
    readonly calculations?: readonly DCCCalculation[];
}

export interface DCCAuditedSigner extends Omit<DCCSignerResult, 'error'>, DCCSignerEvidence {
    readonly keyId?: string | undefined;
    readonly spkiSha256?: string | undefined;
}

export interface DCCAuditData {
    readonly version: 1;
    readonly format: 'DCC-XML' | 'mCBOR-DCC';
    readonly source: DCCByteEvidence;
    readonly evidence: 'digests' | 'full';
    /** Canonical unsigned XML or the original COSE payload. */
    readonly payload?: DCCByteEvidence | undefined;
    readonly bodyProtected?: DCCByteEvidence | undefined;
    readonly externalAad?: DCCByteEvidence | undefined;
    readonly trust?: { readonly configuration: DCCTrustConfiguration; readonly sha256: string } | undefined;
    readonly checks: {
        readonly policy: DCCSignaturePolicy;
        readonly keySource: 'trustedKeys' | 'embedded' | 'none';
        readonly validateSchema: boolean;
        readonly validateSchematron: boolean;
        readonly maxSignatures: number;
        readonly maxKeyAttempts: number;
        readonly maxInputBytes: number;
        readonly maxEvidenceBytes: number;
        readonly xmlLimits: ResolvedXmlParseLimits;
        readonly cborLimits?: DecodeLimits | undefined;
    };
    readonly schemas: {
        readonly dccVersion: string;
        readonly siVersion: string;
        readonly dccSha256: string;
        readonly siSha256: string;
        readonly xmlDsigSha256: string;
        readonly schematronSha256: string;
    };
    readonly result: Omit<DCCSignatureResult, 'validation' | 'errors' | 'signers' | 'domainValidity' | 'accepted'>;
    readonly findings: readonly Omit<DCCValidationFinding, 'message' | 'actual' | 'expected'>[];
    readonly signers: readonly DCCAuditedSigner[];
    readonly calculations: readonly DCCCalculation[];
}

let bundledSchemas: DCCAuditData['schemas'] | undefined;

export async function schemaIdentity(): Promise<DCCAuditData['schemas']> {
    if (bundledSchemas) return bundledSchemas;
    bundledSchemas = Object.freeze({
        dccVersion: DCCSchema.SCHEMA_VERSION, siVersion: DCCSchema.SI_SCHEMA_VERSION,
        dccSha256: await sha256(utf8(EMBEDDED_DCC_XSD)), siSha256: await sha256(utf8(EMBEDDED_SI_FORMAT_XSD)),
        xmlDsigSha256: await sha256(utf8(EMBEDDED_XMLDSIG_XSD)), schematronSha256: await sha256(utf8(EMBEDDED_SCHEMATRON)),
    });
    return bundledSchemas;
}

function settings(options: DCCAuditOptions, xml: boolean): DCCAuditData['checks'] {
    const { trust, importEmbeddedKey, policy = trust?.configuration.policy ?? DCCSignaturePolicy.RequireAllPresentValid } = options;
    if (trust && (importEmbeddedKey || trust.configuration.policy !== policy))
        throw new DCCAuditError('ERR_TRUST_PROFILE_INVALID', 'Cannot override the trust profile policy or import embedded keys.');
    if (!Object.values(DCCSignaturePolicy).includes(policy))
        throw new DCCAuditError('ERR_AUDIT_INVALID', 'Unknown signature policy.');
    const { maxSignatures = 32, maxKeyAttempts = 256, maxInputBytes = 32 * 1024 * 1024,
        maxEvidenceBytes = 16 * 1024 * 1024 } = options;
    const { maxDepth, maxInputLength, maxElements, maxAttributesPerElement } = DEFAULT_XML_LIMITS;
    const xmlLimits = {
        maxDepth: options.xmlLimits?.maxDepth ?? maxDepth,
        maxInputLength: options.xmlLimits?.maxInputLength ?? maxInputLength,
        maxElements: options.xmlLimits?.maxElements ?? maxElements,
        maxAttributesPerElement: options.xmlLimits?.maxAttributesPerElement ?? maxAttributesPerElement,
    };
    if (![maxSignatures, maxKeyAttempts, maxInputBytes, maxEvidenceBytes, ...Object.values(xmlLimits)]
        .every(n => Number.isSafeInteger(n) && n >= 0))
        throw new DCCAuditError('ERR_AUDIT_INVALID', 'Invalid audit limits.');
    let cborLimits: DecodeLimits | undefined;
    try {
        if (!xml) cborLimits = cbor.resolveLimits(options.limits);
    } catch (cause) {
        throw new DCCAuditError('ERR_AUDIT_INVALID', 'Invalid CBOR limits.', { cause });
    }
    const validateSchematron = options.validateSchematron === true;
    return {
        policy, validateSchematron, validateSchema: validateSchematron || (options.validateSchema ?? xml),
        keySource: trust ? 'trustedKeys' : importEmbeddedKey ? 'embedded' : 'none',
        maxSignatures, maxKeyAttempts, maxInputBytes, maxEvidenceBytes, xmlLimits, cborLimits,
    };
}

function calculationRecords(records: readonly DCCCalculation[]): readonly DCCCalculation[] {
    const calculations = snapshot(records);
    if (new Set(calculations.map(c => c.id)).size !== calculations.length)
        throw new DCCAuditError('ERR_AUDIT_INVALID', 'Duplicate calculation ID.');
    return calculations;
}

/** A deterministic snapshot. Re-run verification with independent trust to check a stored report. */
export class DCCAuditReport {
    private constructor(readonly data: DCCAuditData) {
        Object.freeze(this);
    }

    /** Full verification summary including the verdict derived from the unchanged v1 evidence. */
    get result(): Omit<DCCSignatureResult, 'validation' | 'errors' | 'signers'> {
        return Object.freeze({ ...this.data.result, ...verdict(this.data.result) });
    }

    toJSON(): DCCAuditData { return this.data; }
    toJsonText(): string { return JSON.stringify(this.data); }
    toCbor(): Uint8Array { return deterministicCbor(this.data); }

    /** Return a new report with local calculation records. Verification evidence stays unchanged.
     * Detached reviewer signatures must be checked against the exact resulting report. */
    withCalculations(records: readonly DCCCalculation[]): DCCAuditReport {
        return new DCCAuditReport(Object.freeze({ ...this.data, calculations: calculationRecords(records) }));
    }

    /** Compare a freshly computed report with an exact stored JSON text or deterministic CBOR byte sequence. */
    matches(stored: string | Uint8Array): boolean {
        if (typeof stored === 'string') return this.toJsonText() === stored;
        const expected = this.toCbor();
        return stored.length === expected.length && expected.every((b, i) => b === stored[i]);
    }

    /** Supply original UTF-8 bytes for file-level identity. A string is hashed as its UTF-8 encoding. */
    static verifyXml(input: string | Uint8Array, options: DCCAuditOptions = {}): Promise<DCCAuditReport> {
        return this.verify(input, 'DCC-XML', options);
    }

    /** Audit the outer COSE envelope. Embedded XML signatures require a separate XML verification. */
    static verifyMcbor(input: Uint8Array, options: DCCAuditOptions & { readonly externalAad?: Uint8Array } = {}): Promise<DCCAuditReport> {
        return this.verify(input, 'mCBOR-DCC', options, options.externalAad);
    }

    private static async verify(input: string | Uint8Array, format: DCCAuditData['format'], options: DCCAuditOptions,
                                aad?: Uint8Array): Promise<DCCAuditReport> {
        const xml = format === 'DCC-XML';
        const checks = settings(options, xml);
        const { trust, importEmbeddedKey, evidence = 'digests' } = options;
        if (!['digests', 'full'].includes(evidence)) throw new DCCAuditError('ERR_AUDIT_INVALID', 'Invalid evidence mode.');
        if (input.length > checks.maxInputBytes || (aad?.length ?? 0) > checks.maxInputBytes ||
            (typeof input === 'string' && input.length > checks.xmlLimits.maxInputLength))
            throw new DCCAuditError('ERR_AUDIT_LIMIT_EXCEEDED', 'Audit input limit exceeded.');
        // Own both buffers before yielding, including when a Node Buffer was passed as a Uint8Array.
        const bytes = typeof input === 'string' ? utf8(input) : new Uint8Array(input);
        if (bytes.length > checks.maxInputBytes) throw new DCCAuditError('ERR_AUDIT_LIMIT_EXCEEDED', 'Audit byte limit exceeded.');
        const externalAad = aad ? new Uint8Array(aad) : new Uint8Array();
        const calculations = calculationRecords(options.calculations ?? []);
        const trace = new AuditCapture(evidence === 'full', checks.maxEvidenceBytes);
        const verifyOptions = {
            ...checks, [capture]: trace, externalAad, limits: checks.cborLimits,
            ...(trust ? { trustedKeys: trust.trustedKeys } : importEmbeddedKey ? { importEmbeddedKey } : {}),
        };
        let outcome: DCCSignatureResult;
        if (xml) {
            let text: string;
            try {
                text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
            } catch (cause) {
                throw new DCCXmlError('ERR_XML_SYNTAX', 'Invalid UTF-8 input.', { cause });
            }
            outcome = await DCCXmlSignature.verify(text, verifyOptions);
        } else {
            outcome = await DCCMcborSignature.verify(bytes, verifyOptions);
        }
        // Select fields explicitly. Never serialize the COSE certificate, exception messages or provider objects.
        const { allValid, integrity, authenticated, keyTrust, policyStatus, schema, schematron,
            isHybridProtected, isQuantumResistant, signatures, errorCodes } = outcome;
        const signers = outcome.signers.map(({ index, algorithm, integrity, keySource, trustedKeyIndex, errorCode }) => {
            const details = trace.signers[index];
            if (!details) throw new DCCAuditError('ERR_AUDIT_INVALID', 'Missing signer evidence.');
            const pin = trustedKeyIndex === undefined ? undefined : trust?.configuration.keys[trustedKeyIndex];
            const spkiSha256 = integrity === 'valid' ? details.attempts.find(a => a.outcome === 'valid')?.spkiSha256 : undefined;
            if (pin && pin.spkiSha256 !== spkiSha256) throw new DCCAuditError('ERR_TRUST_PROFILE_INVALID', 'Key binding changed.');
            return { index, algorithm, integrity, keySource, trustedKeyIndex, errorCode, keyId: pin?.id, spkiSha256, ...details };
        });
        return new DCCAuditReport(snapshot<DCCAuditData>({
            version: 1, format, checks, evidence, source: { length: bytes.length, sha256: await sha256(bytes) },
            trust: trust ? { configuration: trust.configuration, sha256: trust.sha256 } : undefined,
            schemas: await schemaIdentity(), payload: trace.payload, bodyProtected: trace.bodyProtected, externalAad: trace.externalAad,
            result: { allValid, integrity, authenticated, keyTrust, policyStatus, schema, schematron,
                isHybridProtected, isQuantumResistant, signatures, errorCodes },
            findings: (outcome.validation?.findings ?? []).map(({ source, code, severity, line, column, path }) =>
                ({ source, code, severity, line, column, path })),
            signers, calculations,
        }));
    }
}
