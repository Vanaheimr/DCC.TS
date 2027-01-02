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

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    DCCAuditPolicy, DCCAuditPackage, DCCAuditReport, DCCTrustProfile,
    DCCMcborSignature, DCCXmlSignature, DigitalCalibrationCertificate,
    type DCCAuditDecisionRule, type DCCAuditPolicyConfiguration,
} from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

const file = (name: string): Buffer => readFileSync('tests/assets/audit/' + name);
const json = file('voltage.policy.json').toString('utf8');
const config = JSON.parse(json) as DCCAuditPolicyConfiguration;
const pin = '46f9a2d76c4f6ab4973a0141f2a10e4cb068c4ef798f1e50253c86c7f618a430';
const xml = file('voltage.xml');
const unsigned = xml.toString().replace(/<Signature xmlns=.*?<\/Signature>/, '');
const hash = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');
const change = (patch: Partial<DCCAuditDecisionRule>): DCCAuditDecisionRule[] =>
    config.decisions.map(rule => ({ ...rule, ...patch }));
const direct = (options: Partial<DCCAuditPolicyConfiguration> = {}): Promise<DCCAuditPolicy> =>
    DCCAuditPolicy.create({ ...config, reviewersSha256: null, ...options });

async function profiles(): Promise<{ trust: DCCTrustProfile; reviewers: DCCTrustProfile }> {
    const load = (name: string): Promise<DCCKey> => DCCKey.importSubjectPublicKeyInfo('ed25519', file(name + '.spki'), 'noble');
    const trust = await DCCTrustProfile.create({ id: 'audit-demo', revision: '1', keys: [{ id: 'lab', key: await load('lab') }] });
    const reviewers = await DCCTrustProfile.create({ id: 'independent-review', revision: '1',
        keys: [{ id: 'reviewer', key: await load('reviewer') }] });
    return { trust, reviewers };
}

describe('independent audit policy v1', () => {
    it('pins normalized JSON, deterministic CBOR and immutable configuration across encodings', async () => {
        const input = { ...config, formats: [...config.formats].reverse() };
        const pending = DCCAuditPolicy.create(input, pin);
        input.formats.pop();
        const policy = await pending;
        expect(Object.isFrozen(policy.configuration.decisions[0])).toBe(true);
        expect(hash(policy.toJsonText())).toBe(pin);
        expect(JSON.stringify(policy)).toBe(policy.toJsonText());
        expect((await DCCAuditPolicy.create(json)).configuration).toEqual(policy.configuration);
        expect((await DCCAuditPolicy.create(policy.toCbor(), pin)).toJsonText()).toBe(policy.toJsonText());
        expect(await DCCAuditPolicy.bundledSchemas()).toEqual(config.schemas);
        await expect(DCCAuditPolicy.create({ ...config, revision: '2' }, pin)).rejects.toMatchObject({ code: 'ERR_AUDIT_POLICY_INVALID' });
    });

    it('rejects duplicate or unknown fields, malformed rules, unsupported versions and resource excess', async () => {
        const invalid = [
            json.replace('"version": 1', '"version": 2, "version": 1'),
            json.replace('"mode":', '"extra": false, "mode":'),
            ...[{ version: 2 }, { version: undefined }, { validateSchematron: 'true' }, { minimumSigners: 0 },
                { minimumSigners: 33 }, { algorithms: [] }, { algorithms: ['other'] }, { formats: ['DCC-XML', 'DCC-XML'] },
                { trustSha256: 'not a digest' }, { reviewersSha256: config.trustSha256 },
                { decisions: [...config.decisions, ...config.decisions] }, { decisions: change({ mode: 'binary' }) },
                { decisions: change({ lower: '2.0' }) }, { decisions: change({ expandedMultiplier: '-1' }) },
                { decisions: change({ upper: '1e50000' }) },
            ].map(patch => JSON.stringify({ ...config, ...patch })),
            json.replace('"1.000"', '1.000'), ' '.repeat(65537), new Uint8Array([0xff]),
            new Uint8Array([...(await DCCAuditPolicy.create(config)).toCbor(), 0]),
        ];
        for (const value of invalid) await expect(DCCAuditPolicy.create(value)).rejects.toMatchObject({ code: 'ERR_AUDIT_POLICY_INVALID' });
    });

    it('changes acceptance at the guard boundary without changing either signed report', async () => {
        const profilesForTest = await profiles();
        const approved = await DCCAuditPolicy.create(json, pin);
        const strict = await DCCAuditPolicy.create({ ...config, revision: '2', decisions: change({ acceptConditionalPass: false }) });
        for (const ext of ['xml', 'cbor']) {
            const packet = file('voltage.' + ext + '.audit.cbor');
            const { decision, report } = await approved.verifyPackage(packet, profilesForTest);
            const other = await strict.verifyPackage(packet, profilesForTest);
            expect(report.result).toMatchObject({ accepted: true, domainValidity: 'valid', authenticated: true });
            expect(other.report.result).toEqual(report.result);
            expect(decision).toMatchObject({ accepted: true, reasons: [], policy: { sha256: pin },
                sourceSha256: hash(file('voltage.' + ext)), packageSha256: hash(packet), reportSha256: hash(report.toCbor()) });
            expect(report.data.calculations[0]).toMatchObject({ inputs: { value: '0.900' }, outputs: { status: 'conditionalPass' } });
            expect(other.decision).toMatchObject({ accepted: false, reasons: [{ code: 'DECISION_DENIED', ruleId: 'voltage' }] });
            expect(other.decision.policy.sha256).not.toBe(pin);
            expect(other.report.matches(report.toCbor())).toBe(true);
            expect(Object.isFrozen(other.decision.reasons)).toBe(true);
        }
    });

    it('requires independent trust, a complete package and exact replay when reviewers are pinned', async () => {
        const policy = await DCCAuditPolicy.create(config);
        const { trust, reviewers } = await profiles();
        const packet = file('voltage.xml.audit.cbor');
        for (const result of [await policy.verifyXml(xml, trust), await policy.verifyMcbor(file('voltage.cbor'), trust)]) {
            expect(result.report.result.accepted).toBe(true);
            expect(result.decision).toMatchObject({ accepted: false, reasons: [{ code: 'REVIEW_REQUIRED' }] });
        }
        await expect(policy.verifyXml(xml, reviewers)).rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
        await expect(policy.verifyPackage(packet, { trust, reviewers: trust })).rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
        await expect(policy.verifyPackage(packet, { trust, reviewers, maxPackageBytes: 1 }))
            .rejects.toMatchObject({ code: 'ERR_AUDIT_LIMIT_EXCEEDED' });
        const alias = await DCCTrustProfile.create({ id: 'renamed', revision: '2', keys: trust.trustedKeys.map(key => ({ id: 'r', key })) });
        const overlapping = await DCCAuditPolicy.create({ ...config, reviewersSha256: alias.sha256 });
        await expect(overlapping.verifyPackage(packet, { trust, reviewers: alias })).rejects.toMatchObject({ code: 'ERR_TRUST_PROFILE_INVALID' });
        const changed = await DCCAuditPolicy.create({ ...config, decisions: change({ upper: '1.00' }) });
        await expect(changed.verifyPackage(packet, { trust, reviewers })).rejects.toMatchObject({ code: 'ERR_AUDIT_REPLAY_MISMATCH' });
    });

    it('checks formats, algorithms, distinct pins, schema digests and failed signatures independently', async () => {
        const { trust } = await profiles();
        const policy = await direct({ algorithms: ['p384'], formats: ['mCBOR-DCC'], minimumSigners: 2,
            schemas: { ...config.schemas, dccSha256: '0'.repeat(64) } });
        const { decision, report } = await policy.verifyXml(xml, trust);
        expect(report.data.result.authenticated).toBe(true);
        expect(decision.accepted).toBe(false);
        expect(decision.reasons.map(reason => reason.code)).toEqual([
            'FORMAT_DENIED', 'SCHEMA_SET_MISMATCH', 'ALGORITHM_DENIED', 'SIGNER_QUORUM',
        ]);
        const wrong = Buffer.from(xml.toString().replace('>0.900<', '>0.899<'));
        const invalid = await (await direct()).verifyXml(wrong, trust);
        expect(invalid.decision.accepted).toBe(false);
        expect(invalid.decision.reasons).toContainEqual({ code: 'NOT_AUTHENTICATED' });
        expect(invalid.report.data.calculations).toHaveLength(0);
    });

    it('selects only unique real quantities and handles warnings, units and missing uncertainty', async () => {
        const key = await DCCKey.generateKey('ed25519');
        const trust = await DCCTrustProfile.create({ id: 'test', revision: '1', keys: [{ id: 'a', key }] });
        const local = { trustSha256: trust.sha256 };
        const run = async (data: string, patch: Partial<DCCAuditPolicyConfiguration> = {}): Promise<string[]> => {
            const policy = await direct({ ...local, ...patch });
            const signed = await DCCXmlSignature.sign(data, { signingKey: key });
            return (await policy.verifyXml(Buffer.from(signed), trust)).decision.reasons.map(r => r.code);
        };
        expect(await run(unsigned)).toEqual([]);
        expect(await run(unsigned, { decisions: change({ quantityId: 'missing' }) })).toContain('QUANTITY_MISSING');
        expect(await run(unsigned, { decisions: change({ unit: '\\metre' }) })).toContain('UNIT_MISMATCH');
        const two = unsigned.replace(/<dcc:result>.*?<\/dcc:result>/, part => part.replace('<dcc:quantity>', '<dcc:quantity id="v">') + part);
        expect(await run(two, { rejectWarnings: false })).toContain('QUANTITY_AMBIGUOUS');
        expect(await run(two, { rejectWarnings: false, decisions: change({ quantityId: 'v' }) })).toEqual([]);
        expect(await run(unsigned.replace(/<si:measurementUncertaintyUnivariate>.*?<\/si:measurementUncertaintyUnivariate>/, '')))
            .toContain('DECISION_UNAVAILABLE');
        const warning = unsigned.replace(/<dcc:usedSoftware>.*?<\/dcc:usedSoftware>/, '');
        expect(await run(warning)).toEqual(['WARNING']);
        expect(await run(warning, { rejectWarnings: false })).toEqual([]);
        const failed = unsigned.replace('>v1.0.0<', '>1.0.0<');
        expect(await run(failed)).toContain('SCHEMATRON_FAILED');
        expect(await run(failed, { validateSchematron: false })).toEqual([]);
    });

    it('retains the original evidence and never accepts a caller-edited trace in a package', async () => {
        const { trust } = await profiles();
        const original = await DCCAuditReport.verifyXml(xml, { trust, validateSchematron: true, evidence: 'full' });
        const { report } = await (await direct()).verifyXml(xml, trust);
        const records = [...report.data.calculations];
        const copy = original.withCalculations(records);
        expect(copy.data.signers).toBe(original.data.signers);
        expect(original.data.calculations).toHaveLength(0);
        expect(copy.matches(report.toJsonText())).toBe(true);
        expect(() => original.withCalculations([...records, ...records])).toThrow(expect.objectContaining({ code: 'ERR_AUDIT_INVALID' }));
        records.length = 0;
        expect(copy.data.calculations).toHaveLength(1);
        const forged = copy.withCalculations(copy.data.calculations.map(record => ({ ...record, outputs: { status: 'pass' } })));
        const signers = [{ id: 'alice', key: await DCCKey.generateKey('ed25519') }];
        const reviewers = await DCCTrustProfile.create({ id: 'review', revision: '1', keys: signers });
        const packet = await DCCAuditPackage.create(forged, xml, { reviewers, signers });
        const policy = await DCCAuditPolicy.create({ ...config, reviewersSha256: reviewers.sha256 });
        await expect(policy.verifyPackage(packet, { trust, reviewers })).rejects.toMatchObject({ code: 'ERR_AUDIT_REPLAY_MISMATCH' });
    });

    it('checks independent transaction AAD and snapshots mutable input before verification', async () => {
        const key = await DCCKey.generateKey('ed25519');
        const trust = await DCCTrustProfile.create({ id: 'lab', revision: '1', keys: [{ id: 'meter', key }] });
        const signers = [{ id: 'review', key: await DCCKey.generateKey('ed25519') }];
        const reviewers = await DCCTrustProfile.create({ id: 'audit', revision: '1', keys: signers });
        const policy = await DCCAuditPolicy.create({ ...config, trustSha256: trust.sha256, reviewersSha256: reviewers.sha256, decisions: [] });
        const externalAad = Buffer.from('transaction-17');
        const source = await DCCMcborSignature.sign(DigitalCalibrationCertificate.parseValidated(unsigned), { signingKey: key, externalAad });
        const report = await DCCAuditReport.verifyMcbor(source, { trust, externalAad, validateSchematron: true, evidence: 'full' });
        const packet = await DCCAuditPackage.create(report, source, { reviewers, signers, externalAad });
        await expect(policy.verifyPackage(packet, { trust, reviewers })).rejects.toMatchObject({ code: 'ERR_AUDIT_REPLAY_MISMATCH' });
        const pending = policy.verifyPackage(packet, { trust, reviewers }, externalAad);
        externalAad.fill(0);
        packet.fill(0);
        expect((await pending).decision.accepted).toBe(true);
    });
});
