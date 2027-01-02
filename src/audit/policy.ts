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

import { DCCAuditError } from '../errors.js';
import { deterministicCbor, sha256, snapshot, utf8 } from './encoding.js';
import { DCCAuditPackage, type DCCAuditPackageOptions } from './package.js';
import { invalidPolicy, readPolicy, type DCCAuditPolicyConfiguration } from './policyConfiguration.js';
import { evaluate, type DCCAuditPolicyReason } from './policyEvaluation.js';
import { schemaIdentity, type DCCAuditData, type DCCAuditReport } from './report.js';
import type { DCCTrustProfile } from './trust.js';
import { bound, equal, PACKAGE_LIMIT, REPORT_LIMIT } from './wire.js';

/** Local verdict, bound to the policy and evidence. It is not part of the signed v1 report. */
export interface DCCAuditPolicyDecision {
    readonly version: 1;
    readonly policy: { readonly id: string; readonly revision: string; readonly sha256: string };
    readonly sourceSha256: string;
    readonly reportSha256: string;
    readonly packageSha256: string | null;
    readonly accepted: boolean;
    readonly reasons: readonly DCCAuditPolicyReason[];
}

export interface DCCAuditPolicyEvaluation {
    readonly report: DCCAuditReport;
    readonly decision: DCCAuditPolicyDecision;
}

/** An independently supplied v1 policy. No options or calculations are imported from the evidence. */
export class DCCAuditPolicy {
    private constructor(readonly configuration: DCCAuditPolicyConfiguration, readonly sha256: string) {
        Object.freeze(this);
    }

    /** Pin the audited local library's schema set when authoring a policy. */
    static bundledSchemas(): Promise<DCCAuditData['schemas']> { return schemaIdentity(); }

    /** Validate and freeze a configuration, JSON text or deterministic CBOR. Optionally require an approved digest. */
    static async create(input: DCCAuditPolicyConfiguration | string | Uint8Array, expectedSha256?: string): Promise<DCCAuditPolicy> {
        const configuration = readPolicy(input);
        const digest = await sha256(utf8(JSON.stringify(configuration)));
        if (expectedSha256 !== undefined && expectedSha256 !== digest) invalidPolicy('Audit policy fingerprint mismatch.');
        return new DCCAuditPolicy(configuration, digest);
    }

    toJSON(): DCCAuditPolicyConfiguration { return this.configuration; }
    toJsonText(): string { return JSON.stringify(this.configuration); }
    toCbor(): Uint8Array { return deterministicCbor(this.configuration); }

    /** A policy requiring reviewers returns REVIEW_REQUIRED for a bare certificate. */
    verifyXml(source: Uint8Array, trust: DCCTrustProfile): Promise<DCCAuditPolicyEvaluation> {
        return this.check('DCC-XML', source, trust, new Uint8Array());
    }

    /** Supply the expected transaction AAD independently. Defaults to empty. */
    verifyMcbor(source: Uint8Array, trust: DCCTrustProfile, externalAad: Uint8Array = new Uint8Array()):
        Promise<DCCAuditPolicyEvaluation> {
        return this.check('mCBOR-DCC', source, trust, externalAad);
    }

    /** Check the reviewers, manifest and AAD, then recompute the full report under local policy. */
    async verifyPackage(input: Uint8Array, profiles: DCCAuditPackageOptions, externalAad: Uint8Array = new Uint8Array()):
        Promise<DCCAuditPolicyEvaluation> {
        const { trust, reviewers } = profiles;
        if (this.configuration.reviewersSha256 !== reviewers.sha256 || this.configuration.trustSha256 !== trust.sha256)
            throw new DCCAuditError('ERR_TRUST_PROFILE_INVALID', 'Policy requires different trust profiles.');
        const labKeys = new Set(trust.configuration.keys.map(key => key.spkiSha256));
        if (reviewers.configuration.keys.some(key => labKeys.has(key.spkiSha256)))
            throw new DCCAuditError('ERR_TRUST_PROFILE_INVALID', 'Laboratory and reviewer keys must be distinct.');
        bound(input.length, profiles.maxPackageBytes ?? PACKAGE_LIMIT);
        bound(input.length, PACKAGE_LIMIT);
        bound(externalAad.length, REPORT_LIMIT);
        const packet = new Uint8Array(input);
        const expected = new Uint8Array(externalAad);
        const evidence = await DCCAuditPackage.open(packet, profiles);
        if (!equal(evidence.externalAad, expected))
            throw new DCCAuditError('ERR_AUDIT_REPLAY_MISMATCH', 'Unexpected external AAD.');
        return this.check(evidence.manifest.format, evidence.source, trust, expected,
            { bytes: packet, reportBytes: evidence.reportBytes });
    }

    private async check(format: DCCAuditData['format'], input: Uint8Array, trust: DCCTrustProfile, aad: Uint8Array,
                        packet?: { bytes: Uint8Array; reportBytes: Uint8Array }): Promise<DCCAuditPolicyEvaluation> {
        const { id, revision, trustSha256, reviewersSha256 } = this.configuration;
        if (trust.sha256 !== trustSha256)
            throw new DCCAuditError('ERR_TRUST_PROFILE_INVALID', 'Certificate profile differs from policy.');
        bound(input.length, REPORT_LIMIT);
        bound(aad.length, REPORT_LIMIT);
        const { report, reasons } = await evaluate(this.configuration, format, new Uint8Array(input), trust, new Uint8Array(aad));
        const reportBytes = report.toCbor();
        if (packet && !equal(reportBytes, packet.reportBytes))
            throw new DCCAuditError('ERR_AUDIT_REPLAY_MISMATCH', 'Policy replay differs from reviewer evidence.');
        if (reviewersSha256 !== null && !packet) reasons.push({ code: 'REVIEW_REQUIRED' });
        const decision = snapshot<DCCAuditPolicyDecision>({
            version: 1, policy: { id, revision, sha256: this.sha256 },
            sourceSha256: report.data.source.sha256, reportSha256: await sha256(reportBytes),
            packageSha256: packet ? await sha256(packet.bytes) : null, accepted: reasons.length === 0, reasons,
        });
        return { decision, report };
    }
}
