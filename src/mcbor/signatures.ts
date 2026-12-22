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

import { CoseHeaders, CoseSign, CoseSignature, HeaderLabel, bytesEqual } from '@vanaheimr/cose';
import { cbor } from '@vanaheimr/metrological-cbor';
import type { DigitalCalibrationCertificate } from '../dcc/certificate.js';
import { DCCMcborError } from '../errors.js';
import { certificateSpki } from '../signatures/derReader.js';
import type { DCCSignatureAlgorithm, DCCSigningKey, DCCVerificationKey } from '../signatures/profiles.js';
import { Verification, signatureLimit } from '../signatures/verification.js';
import type { DCCSignatureResult, DCCVerifyOptions } from '../signatures/xml.js';
import {
    COSE_SIGN_TAG, MCBOR_DCC_MEDIA_TYPE, SELF_DESCRIBED_CBOR_TAG,
    decodeCertificateFromMcbor, encodeCertificateToMcbor, type EncodeMcborOptions, type DecodeMcborOptions,
} from './codec.js';
import { encodeDeterministic, readEnvelope, readSigner, signerHeader } from './cose.js';
import { decodeBounded } from './limits.js';

const x5chain = cbor.int(HeaderLabel.x5Chain);
const spki = cbor.text('spki');

/**
 * Options for signing an mCBOR-DCC document via {@link DCCMcborSignature}.sign.
 */
export interface DCCMcborSignOptions extends EncodeMcborOptions, DecodeMcborOptions {
    /** Private signing key (`DCCKey` or custom {@link DCCSigningKey}). */
    readonly signingKey:      DCCSigningKey;
    /** Must be `true` when appending a co-signature to an already-signed `COSE_Sign` envelope. */
    readonly allowCoSigning?: boolean | undefined;
    /** Optional COSE key identifier (`4: kid`, UTF-8 string or raw bytes) placed in the signer protected header. */
    readonly kid?:            Uint8Array | string | undefined;
    /** Optional DER X.509 certificate or certificate chain (`33: x5chain`) placed in the signer unprotected header. */
    readonly certificateDer?: Uint8Array | readonly Uint8Array[] | undefined;
    /** Optional external additional authenticated data (`external_aad`, defaults to `h''`). */
    readonly externalAad?:    Uint8Array | undefined;
    /** Whether to embed `"spki": signingKey.exportSubjectPublicKeyInfo()` in the unprotected header (default: `true`). */
    readonly includeSpki?:    boolean | undefined;
}

/**
 * Options for {@link DCCMcborSignature}.signMulti.
 */
export type DCCMcborMultiSignOptions = Omit<DCCMcborSignOptions, 'signingKey' | 'kid' | 'certificateDer'> & {
    readonly allowCoSigning?: boolean | undefined;
};

/**
 * Options for verifying a signed mCBOR-DCC `COSE_Sign` document via {@link DCCMcborSignature}.verify.
 */
export interface DCCMcborVerifyOptions extends DCCVerifyOptions, DecodeMcborOptions {
    /** Optional external additional authenticated data (`external_aad`, defaults to `h''`). */
    readonly externalAad?: Uint8Array | undefined;
}

/**
 * Result of verifying a signed mCBOR-DCC document, extending {@link DCCSignatureResult}
 * with the decoded {@link DigitalCalibrationCertificate} when the payload was well-formed.
 */
export interface DCCMcborSignatureResult extends DCCSignatureResult {
    readonly certificate?: DigitalCalibrationCertificate | undefined;
}

function allowCertificates(algorithm: DCCSignatureAlgorithm | undefined): void {
    if (algorithm?.startsWith('hash-ml-dsa-'))
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'HashML-DSA is excluded from X.509 / PKIX x5chain per RFC 9881 §8.3.');
}

async function createSignature(
    body: Uint8Array, payload: Uint8Array, options: DCCMcborSignOptions,
): Promise<CoseSignature> {
    const { signingKey: key, certificateDer, kid, externalAad, includeSpki = true } = options;
    const header = signerHeader(key.algorithm, kid);
    const entries: cbor.CborEntry[] = [];
    if (includeSpki) entries.push([spki, cbor.bytes(key.exportSubjectPublicKeyInfo())]);
    if (certificateDer !== undefined) {
        allowCertificates(key.algorithm);
        const chain = certificateDer instanceof Uint8Array ? [certificateDer] : certificateDer;
        const leaf = chain[0];
        if (!leaf) throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'certificateDer x5chain array must not be empty.');
        entries.push([x5chain, chain.length === 1 ? cbor.bytes(leaf) : cbor.array(chain.map(cert => cbor.bytes(cert)))]);
    }
    const extra = new CoseHeaders(entries);
    const input = CoseSign.toBeSigned(body, header, payload, externalAad);
    return new CoseSignature(header, extra, await key.sign(input));
}

function extractEmbeddedSpki(headers: CoseHeaders): Uint8Array | undefined {
    const embedded = headers.get(spki);
    if (embedded && (embedded.type !== 'bytes' || !embedded.value.length))
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected "spki" header must be a non-empty byte string.');
    const chain = headers.get(x5chain);
    if (!chain) return embedded?.value;
    const certificates = chain.type === 'array' ? chain.items : [chain];
    const leaf = certificates[0];
    if (leaf?.type !== 'bytes' || certificates.some(cert => cert.type !== 'bytes' || !cert.value.length))
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected x5chain (33) must contain non-empty byte strings.');
    let subject: Uint8Array;
    try {
        subject = certificateSpki(leaf.value, 3).slice();
    } catch (cause) {
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Invalid DER certificate in COSE x5chain.', { cause });
    }
    if (embedded && !bytesEqual(embedded.value, subject))
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected "x5chain" (33) leaf public key does not match unprotected "spki" header.');
    return subject;
}

function narrowCandidatesForSignature(
    candidates: readonly DCCSignatureAlgorithm[],
    signatureBytes: Uint8Array,
    embeddedSpki: Uint8Array | undefined,
): readonly DCCSignatureAlgorithm[] {
    if (candidates.length === 2 && candidates[0] === 'ed25519' && candidates[1] === 'ed448') {
        if (signatureBytes.length === 64) {
            if (embeddedSpki !== undefined && embeddedSpki.length !== 44) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'EdDSA SPKI length does not match 64-byte Ed25519 signature.');
            }
            return ['ed25519'];
        }
        if (signatureBytes.length === 114) {
            if (embeddedSpki !== undefined && embeddedSpki.length !== 69) {
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'EdDSA SPKI length does not match 114-byte Ed448 signature.');
            }
            return ['ed448'];
        }
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', `Invalid EdDSA signature length (${signatureBytes.length}); expected 64 (Ed25519) or 114 (Ed448).`);
    }
    return candidates;
}

interface PreparedSignTarget {
    readonly outerTag: boolean;
    readonly body: Uint8Array;
    readonly unprotected: CoseHeaders;
    readonly payload: Uint8Array;
    readonly signatures: CoseSignature[];
}

function prepareSignTarget(
    input: DigitalCalibrationCertificate | Uint8Array,
    additional: number,
    options: DCCMcborMultiSignOptions,
): PreparedSignTarget {
    signatureLimit(additional, options.maxSignatures);
    const initial = {
        outerTag: false,
        body: encodeDeterministic(cbor.map([[cbor.int(HeaderLabel.contentType), cbor.text(MCBOR_DCC_MEDIA_TYPE)]])),
        unprotected: CoseHeaders.empty,
        signatures: [],
    };
    if (!(input instanceof Uint8Array)) {
        signatureLimit(input.xmlSignatures?.length ?? 0, options.maxSignatures);
        const payload = encodeCertificateToMcbor(input, options);
        if (options.limits || options.xmlLimits || options.maxInputBytes !== undefined)
            decodeCertificateFromMcbor(payload, options);
        return { ...initial, payload };
    }
    const top = decodeBounded(input, options);
    const outerTag = cbor.isTagged(top, SELF_DESCRIBED_CBOR_TAG);
    const node = outerTag ? top.value : top;
    if (!cbor.isTagged(node, COSE_SIGN_TAG)) {
        if (!outerTag) throw new DCCMcborError('ERR_MCBOR_INVALID', 'Expected unsigned mCBOR-DCC or COSE_Sign.');
        decodeCertificateFromMcbor(input, options);
        return { ...initial, payload: new Uint8Array(input) };
    }
    if (!options.allowCoSigning)
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Input is already signed. Pass { allowCoSigning: true } to append a co-signature.');

    let target: PreparedSignTarget;
    try {
        const { body, payload, unprotected, slots } = readEnvelope(node, options);
        if (!slots.length) throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Existing COSE_Sign signatures array must not be empty.');
        signatureLimit(slots.length + additional, options.maxSignatures);
        const signatures = slots.map(slot => readSigner(slot, options).signature);
        target = { outerTag, body, payload, unprotected, signatures };
    } catch (cause) {
        if (!(cause instanceof DCCMcborError) || cause.code !== 'ERR_MCBOR_INVALID') throw cause;
        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', cause.message, { cause });
    }
    decodeCertificateFromMcbor(target.payload, options);
    return target;
}

function encodeTarget(target: PreparedSignTarget): Uint8Array {
    const message = new CoseSign(target.body, target.unprotected, target.payload, target.signatures).toCbor();
    return encodeDeterministic(target.outerTag ? cbor.tag(SELF_DESCRIBED_CBOR_TAG, message) : message);
}

/**
 * RFC 9052 `COSE_Sign` (CBOR Tag `98`) native multi-signature profile for binary `mCBOR-DCC` certificates
 * (`MCBOR-DCC.md` §6), supporting classical, post-quantum (ML-DSA, SLH-DSA), dual-hybrid co-signatures,
 * and atomic RFC 10073 composite ML-DSA signatures.
 */
export const DCCMcborSignature = Object.freeze({

    /**
     * Signs a {@link DigitalCalibrationCertificate}, unsigned mCBOR-DCC `Uint8Array` (Tag `55799`),
     * or existing `COSE_Sign` `Uint8Array` (Tag `98`, when `options.allowCoSigning === true`).
     */
    async sign(
        input: DigitalCalibrationCertificate | Uint8Array,
        options: DCCMcborSignOptions,
    ): Promise<Uint8Array> {
        const target = prepareSignTarget(input, 1, options);
        target.signatures.push(await createSignature(target.body, target.payload, options));
        return encodeTarget(target);
    },

    /**
     * Signs an mCBOR-DCC payload with `1..N` keys in a single `COSE_Sign` (Tag `98`) envelope.
     */
    async signMulti(
        input: DigitalCalibrationCertificate | Uint8Array,
        keys: readonly DCCSigningKey[],
        options?: DCCMcborMultiSignOptions,
    ): Promise<Uint8Array> {
        if (keys.length === 0) {
            throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'DCCMcborSignature.signMulti requires at least one signing key.');
        }

        signatureLimit(keys.length, options?.maxSignatures);
        const signingKeys = [...keys];
        const target = prepareSignTarget(input, signingKeys.length, options ?? {});
        const externalAad = options?.externalAad ? new Uint8Array(options.externalAad) : undefined;
        for (const signingKey of signingKeys) {
            target.signatures.push(await createSignature(target.body, target.payload, {
                signingKey, externalAad, includeSpki: options?.includeSpki,
            }));
        }
        return encodeTarget(target);
    },

    /**
     * Strictly decodes and verifies all `1..N` signatures on a `COSE_Sign` (CBOR Tag `98`) mCBOR-DCC document,
     * enforcing RFC 8949 deterministic CBOR, protected algorithm headers, and the requested signature policy.
     */
    async verify(
        mcborBytes: Uint8Array,
        options: DCCMcborVerifyOptions = {},
    ): Promise<DCCMcborSignatureResult> {
        const report = new Verification(options);
        const profile = options.validateSchematron === true;
        let certificate: DigitalCalibrationCertificate | undefined;

        try {
            const top      = decodeBounded(mcborBytes, options);
            const coseNode = top.type === 'tag' && top.tag === BigInt(SELF_DESCRIBED_CBOR_TAG) ? top.value : top;
            if (coseNode.type !== 'tag' || coseNode.tag !== BigInt(COSE_SIGN_TAG)) {
                if (top.type === 'tag' && top.tag === BigInt(SELF_DESCRIBED_CBOR_TAG) && coseNode.type === 'map') {
                    const unsigned = decodeCertificateFromMcbor(mcborBytes, options);
                    report.begin(0, options.maxSignatures);
                    if (profile || options.validateSchema) report.validation = unsigned.validate({ schematron: profile });
                }
                throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Unsigned or non-COSE_Sign mCBOR-DCC (expected CBOR Tag 98).');
            }
            const { body, payload, slots } = readEnvelope(coseNode, options);
            report.begin(slots.length, options.maxSignatures);
            if (!slots.length) throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE_Sign contains zero signatures.');

            certificate = decodeCertificateFromMcbor(payload, options);
            if (profile || options.validateSchema) report.validation = certificate.validate({ schematron: profile });

            const externalAad = options.externalAad ? new Uint8Array(options.externalAad) : new Uint8Array();
            if (report.audit) {
                report.audit.payload = await report.audit.bytes(payload);
                report.audit.bodyProtected = await report.audit.bytes(body);
                report.audit.externalAad = await report.audit.bytes(externalAad);
            }

            for (const slot of slots) await report.signer(async check => {
                const { signature, algorithms } = readSigner(slot, options);
                const { protectedHeaderBytes, unprotectedHeader, signature: bytes } = signature;
                const hasX5Chain = unprotectedHeader.has(x5chain);
                if (hasX5Chain) allowCertificates(algorithms[0]);
                const embeddedSpki = extractEmbeddedSpki(unprotectedHeader);
                const candidates = narrowCandidatesForSignature(algorithms, bytes, embeddedSpki);
                check.algorithm = candidates[0];
                const input = CoseSign.toBeSigned(body, protectedHeaderBytes, payload, externalAad);
                if (report.audit) await report.audit.signed(input, bytes, {
                    signerProtected: await report.audit.bytes(protectedHeaderBytes),
                });
                let candidateKeys: readonly DCCVerificationKey[] | undefined = report.keys;
                if (candidateKeys === undefined && report.importer !== undefined) {
                    const resolvedAlg = candidates[0];
                    if (embeddedSpki === undefined || resolvedAlg === undefined) {
                        check.unavailable = true;
                        throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Missing embedded SPKI/x5chain key material in COSE_Signature unprotected header.');
                    }
                    candidateKeys = [await report.importer(resolvedAlg, embeddedSpki)];
                }

                const matchingAlgKeys = (candidateKeys ?? []).filter(k => candidates.includes(k.algorithm));
                // Prefer keys matching embedded SPKI first to avoid unnecessary PQ verifications when co-signing
                const orderedKeys = embeddedSpki !== undefined
                    ? [
                          ...matchingAlgKeys.filter(k => bytesEqual(k.exportSubjectPublicKeyInfo(), embeddedSpki)),
                          ...matchingAlgKeys.filter(k => !bytesEqual(k.exportSubjectPublicKeyInfo(), embeddedSpki)),
                      ]
                    : matchingAlgKeys;

                const matchedKey = await report.match(check, orderedKeys, input, bytes);
                if (hasX5Chain && embeddedSpki !== undefined && !bytesEqual(matchedKey.exportSubjectPublicKeyInfo(), embeddedSpki)) {
                    throw new DCCMcborError('ERR_MCBOR_SIGNATURE', 'COSE unprotected "x5chain" (33) leaf public key does not match the verified signing key.');
                }
                return matchedKey;
            });
            return Object.freeze({ ...report.finish(profile), certificate });
        } catch (error) {
            return Object.freeze({ ...report.finish(profile, error), ...(certificate ? { certificate } : {}) });
        }
    },

});
