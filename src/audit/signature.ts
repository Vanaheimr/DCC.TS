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

import { COSE_SIGN_TAG, CoseSign, CoseSignature, HeaderLabel } from '@vanaheimr/cose';
import { cbor } from '@vanaheimr/metrological-cbor';
import { DCCAuditError } from '../errors.js';
import { encodeDeterministic, signerHeader } from '../mcbor/cose.js';
import type { DCCSigningKey } from '../signatures/profiles.js';
import type { DCCSignatureResult } from '../signatures/result.js';
import { Verification } from '../signatures/verification.js';
import type { DCCAuditReport } from './report.js';
import type { DCCTrustProfile } from './trust.js';
import { bound, bytesOf, envelope, equal, invalid, PROOF_LIMIT, REPORT_LIMIT, tuple } from './wire.js';

/** The reviewer profile lists exactly the required signers, independently of certificate trust. */
export interface DCCAuditSigningOptions {
    readonly reviewers: DCCTrustProfile;
    readonly signers: readonly { readonly id: string; readonly key: DCCSigningKey }[];
}

type Purpose = 'report' | 'manifest';

function failure(message: string): never {
    throw new DCCAuditError('ERR_AUDIT_SIGNATURE', message);
}

function headers(purpose: Purpose, reviewers: DCCTrustProfile): { body: Uint8Array; protectedKeys: Uint8Array[] } {
    const { keys } = reviewers.configuration;
    bound(keys.length, 32);
    if (!keys.length) failure('An audit requires at least one reviewer.');
    const body = encodeDeterministic(cbor.map([
        [cbor.int(HeaderLabel.contentType), cbor.text('application/vnd.vanaheimr.dcc-audit-' + purpose + '-v1+cbor')],
        [cbor.text('reviewers-sha256'), cbor.text(reviewers.sha256)],
    ]));
    const protectedKeys = keys.map(pin => signerHeader(pin.algorithm, pin.id));
    return { body, protectedKeys };
}

// Reconstruct the entire protected header from the local profile. Neither
// algorithm selection nor a verification key comes from the incoming proof.
export async function verifyProof(purpose: Purpose, payload: Uint8Array, proof: Uint8Array,
                                  reviewers: DCCTrustProfile): Promise<DCCSignatureResult> {
    bound(payload.length, REPORT_LIMIT);
    const { body, protectedKeys } = headers(purpose, reviewers);
    const top = envelope(proof, PROOF_LIMIT);
    // Pin the opaque byte strings before COSE parses any nested CBOR from the proof.
    if (!cbor.isTagged(top, COSE_SIGN_TAG)) invalid('Expected COSE_Sign.');
    const [protectedBody, , , signatures] = tuple(top.value, 4);
    if (!equal(bytesOf(protectedBody), body)) failure('Unexpected audit purpose or reviewer profile.');
    const slots = tuple(signatures, protectedKeys.length);
    for (const [i, header] of protectedKeys.entries()) {
        if (!equal(bytesOf(tuple(slots[i], 3)[0]), header)) failure('Unexpected reviewer or algorithm.');
    }
    let message: CoseSign;
    try {
        message = CoseSign.parse(top, { maxSignatures: 32, maxMessageBytes: PROOF_LIMIT });
    } catch (cause) {
        throw new DCCAuditError('ERR_AUDIT_INVALID', 'Malformed reviewer COSE_Sign.', { cause });
    }
    if (!message.unprotectedHeader.isEmpty) invalid('Unexpected audit headers.');
    if (!message.isDetached) failure('Expected a detached proof.');
    const checks = new Verification({ trustedKeys: reviewers.trustedKeys, policy: reviewers.configuration.policy });
    checks.begin(message.signatures.length);
    for (const [i, header] of protectedKeys.entries()) {
        const slot = message.signatures[i];
        const key = reviewers.trustedKeys[i];
        if (!slot || !key || !slot.unprotectedHeader.isEmpty)
            failure('Unexpected reviewer or algorithm.');
        const signature = slot.signature;
        if (!signature.length) failure('Empty reviewer signature.');
        const input = CoseSign.toBeSigned(body, header, payload);
        await checks.signer(check => checks.match(check, [key], input, signature));
    }
    const result = checks.finish(false);
    if (!result.allValid || !result.authenticated) failure('Reviewer signature or policy failed.');
    return result;
}

export async function signProof(purpose: Purpose, payload: Uint8Array, options: DCCAuditSigningOptions): Promise<Uint8Array> {
    bound(payload.length, REPORT_LIMIT);
    const { reviewers, signers } = options;
    const { body, protectedKeys } = headers(purpose, reviewers);
    if (signers.length !== protectedKeys.length) failure('Expected one signer per reviewer.');
    const byId = new Map(signers.map(({ id, key }) => [id, key]));
    const signatures: CoseSignature[] = [];
    let total = 0;
    for (const [i, pin] of reviewers.configuration.keys.entries()) {
        const key = byId.get(pin.id);
        const header = protectedKeys[i];
        const expected = reviewers.trustedKeys[i];
        if (!key || !header || !expected || key.algorithm !== pin.algorithm) failure('Reviewer key mismatch.');
        let signature: Uint8Array;
        try {
            if (!equal(key.exportSubjectPublicKeyInfo(), expected.exportSubjectPublicKeyInfo())) failure('Reviewer key mismatch.');
            const input = CoseSign.toBeSigned(body, header, payload);
            signature = new Uint8Array(await key.sign(input));
        } catch (cause) {
            throw new DCCAuditError('ERR_AUDIT_SIGNATURE', 'Reviewer could not sign.', { cause });
        }
        total += signature.length;
        bound(total, PROOF_LIMIT);
        signatures.push(new CoseSignature(header, null, signature));
    }
    const proof = encodeDeterministic(new CoseSign(body, null, null, signatures).toCbor());
    await verifyProof(purpose, payload, proof, reviewers);
    return proof;
}

/** Detached COSE_Sign over the unmodified deterministic CBOR audit report. */
export const DCCAuditSignature = Object.freeze({
    /** Sign with every key named in the independent reviewer profile. */
    sign(report: DCCAuditReport, options: DCCAuditSigningOptions): Promise<Uint8Array> {
        return signProof('report', report.toCbor(), options);
    },
    /** Reject malformed, untrusted or policy-incomplete proofs. Success authenticates only the report. */
    verify(report: DCCAuditReport, proof: Uint8Array, reviewers: DCCTrustProfile): Promise<DCCSignatureResult> {
        return verifyProof('report', report.toCbor(), proof, reviewers);
    },
});
