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

import { capture, type AuditCapture } from '../audit/capture.js';
import { DCCAuditError, DCCError, DCCSignatureError, type DCCErrorCode } from '../errors.js';
import type { DCCValidationResult } from '../schemas/validationResult.js';
import { DCCSignaturePolicy, family, type DCCSignatureAlgorithm, type DCCVerificationKey } from './profiles.js';
import type { DCCVerifyOptions } from './xml.js';
import { verdict, type DCCSignerResult, type DCCSignatureResult } from './result.js';

export function signatureLimit(count: number, max = 32): void {
    if (!Number.isSafeInteger(max) || max < 0 || count > max)
        throw new DCCSignatureError('ERR_SIGNATURE_LIMIT_EXCEEDED', 'Signature count exceeds the configured limit.');
}

interface SignerCheck {
    algorithm?: DCCSignatureAlgorithm | undefined;
    unavailable: boolean;
}

/** Shared XMLDSig and COSE accounting. Never promote an imported key into the trust set. */
export class Verification {
    readonly keys: readonly DCCVerificationKey[] | undefined;
    readonly importer: DCCVerifyOptions['importEmbeddedKey'];
    readonly policy: DCCSignaturePolicy;
    readonly signers: DCCSignerResult[] = [];
    readonly signatures: DCCSignatureAlgorithm[] = [];
    readonly errors: string[] = [];
    readonly codes: DCCErrorCode[] = [];
    validation?: DCCValidationResult;
    readonly audit: AuditCapture | undefined;
    private count?: number;
    private remaining: number;

    constructor(options: DCCVerifyOptions & { [capture]?: AuditCapture }) {
        this.audit = options[capture];
        this.keys = options.trustedKeys?.slice();
        this.importer = this.keys === undefined ? options.importEmbeddedKey : undefined;
        this.policy = options.policy ?? DCCSignaturePolicy.RequireAllPresentValid;
        this.remaining = options.maxKeyAttempts ?? 256;
    }

    begin(count: number, maxSignatures?: number): void {
        this.count = count;
        signatureLimit(count, maxSignatures);
        if (!Number.isSafeInteger(this.remaining) || this.remaining < 0)
            throw new DCCSignatureError('ERR_SIGNATURE_LIMIT_EXCEEDED', 'Invalid verification key budget.');
        if (!Object.values(DCCSignaturePolicy).includes(this.policy))
            throw new DCCSignatureError('ERR_SIGNATURE_INVALID', 'Unknown signature policy.');
    }

    async match(check: SignerCheck, candidates: readonly DCCVerificationKey[], input: Uint8Array,
                signature: Uint8Array): Promise<DCCVerificationKey> {
        check.unavailable = candidates.length === 0;
        let responded = false;
        for (const key of candidates) {
            if (this.remaining-- <= 0)
                throw new DCCSignatureError('ERR_SIGNATURE_LIMIT_EXCEEDED', 'Verification key budget exhausted.');
            let valid: boolean;
            try {
                valid = await key.verify(input, signature);
            } catch (cause) {
                if (cause instanceof DCCAuditError) throw cause;
                if (this.audit) await this.audit.attempt(key, 'unavailable');
                continue;
            }
            if (this.audit) await this.audit.attempt(key, valid ? 'valid' : 'invalid');
            if (valid) return key;
            responded = true;
        }
        if (candidates.length && !responded) {
            check.unavailable = true;
            throw new DCCSignatureError('ERR_SIGNATURE_INVALID', 'No verification provider completed the check.');
        }
        throw new DCCSignatureError('ERR_SIGNATURE_INVALID', 'No matching verification key or invalid signature.');
    }

    async signer(run: (check: SignerCheck) => Promise<DCCVerificationKey>): Promise<void> {
        const check: SignerCheck = { unavailable: false };
        this.audit?.beginSigner();
        const index = this.signers.length;
        const keySource = this.keys ? 'trustedKeys' : this.importer ? 'embedded' : 'none';
        try {
            const key = await run(check);
            this.signatures.push(key.algorithm);
            this.signers.push(Object.freeze({ index, algorithm: key.algorithm, integrity: 'valid', keySource,
                trustedKeyIndex: this.keys?.indexOf(key) }));
        } catch (error) {
            if (error instanceof DCCAuditError) throw error;
            const limited = error instanceof DCCError && error.code.endsWith('_LIMIT_EXCEEDED');
            const diagnostic = limited ? { error: error.message, errorCode: error.code } : this.failure(error);
            const skipped = limited || check.unavailable;
            this.signers.push(Object.freeze({ index, algorithm: check.algorithm, keySource,
                integrity: skipped ? 'notChecked' : 'invalid', ...diagnostic }));
            if (limited) throw error;
        }
    }

    private failure(cause: unknown): { error: string; errorCode: DCCErrorCode } {
        const error = cause instanceof Error ? cause.message : 'Verification failed';
        const errorCode = cause instanceof DCCError ? cause.code : 'ERR_SIGNATURE_INVALID';
        this.errors.push(error);
        this.codes.push(errorCode);
        return { error, errorCode };
    }

    finish(profile: boolean, failure?: unknown): DCCSignatureResult {
        if (failure instanceof DCCAuditError) throw failure;
        if (failure !== undefined) this.failure(failure);
        const verified = this.count !== undefined && this.count > 0 && this.signatures.length === this.count;
        const integrity = verified ? 'valid' : this.count === 0 ? 'unsigned' :
            this.signers.some(s => s.integrity === 'invalid') ? 'invalid' : 'notChecked';
        const authenticated = verified && this.keys !== undefined;
        const pq = this.signatures.some(id => family(id) !== 'classical');
        const hybrid = this.signatures.some(id => family(id) === 'composite') ||
            (pq && this.signatures.some(id => family(id) === 'classical'));
        const policyOk = this.policy === 'RequireAllPresentValid' ||
            (this.policy === 'RequireHybrid' && hybrid) || (this.policy === 'RequirePostQuantum' && pq);
        if (verified && !policyOk) this.failure(new DCCSignatureError('ERR_SIGNATURE_INVALID', 'Signature policy not satisfied.'));
        const schema = !this.validation ? 'notChecked' :
            this.validation.findings.some(f => f.source !== 'Schematron' && f.severity === 'error') ? 'invalid' : 'valid';
        const limited = this.validation?.findings.some(f => f.code === 'ERR_METROLOGY_LIMIT_EXCEEDED');
        const schematron = !profile || schema !== 'valid' || limited ? 'notChecked' : this.validation?.isValid ? 'valid' : 'invalid';
        if (this.validation && !this.validation.isValid) {
            for (const finding of this.validation.findings) {
                if (finding.severity !== 'error') continue;
                this.errors.push(finding.message);
                this.codes.push(finding.code === 'ERR_METROLOGY_LIMIT_EXCEEDED' ? finding.code : 'ERR_SCHEMA_VALIDATION');
            }
        }
        const allValid = verified && policyOk && this.errors.length === 0;
        return Object.freeze({
            ...verdict({ schema, schematron, allValid, authenticated }),
            allValid, authenticated, integrity, keyTrust: authenticated ? 'trusted' : verified ? 'untrusted' : 'notEstablished',
            policyStatus: verified ? policyOk ? 'valid' : 'invalid' : 'notChecked',
            schema, schematron, validation: this.validation, signers: Object.freeze(this.signers),
            isHybridProtected: allValid && hybrid, isQuantumResistant: allValid && pq,
            signatures: Object.freeze(this.signatures), errors: Object.freeze(this.errors), errorCodes: Object.freeze(this.codes),
        });
    }
}
