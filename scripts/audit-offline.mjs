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

// Run from the repository root after building both public entry points.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import {
    DCCAuditPolicy, DCCAuditReport, DCCConformity, DCCDecisionRule, DCCMetrologyAudit,
    DCCTrustProfile, DigitalCalibrationCertificate, DSIReal,
} from '@vanaheimr/dcc';
import { DCCKey } from '@vanaheimr/dcc/crypto';

const [mode, directory] = process.argv.slice(2);
if (mode !== undefined && (!['--write', '--check'].includes(mode) || !directory || process.argv.length !== 4)) {
    throw new Error('Usage: npm run audit:offline -- [--write NEW_DIRECTORY | --check DIRECTORY]');
}

const fixture = name => readFileSync(join('tests/assets/audit', name));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const spki = fixture('lab.spki');
// Test pin supplied separately from either certificate and from all saved reports.
const pin = 'e2da7c657a060eb5e0692bde1504e30be3f9a0d02f1c0df6bb61b2170683670a';
assert.equal(sha256(spki), pin);
const key = await DCCKey.importSubjectPublicKeyInfo('ed25519', spki, 'noble');
const trust = await DCCTrustProfile.create({ id: 'audit-demo', revision: '1', keys: [{ id: 'lab', key }] });
const reviewerSpki = fixture('reviewer.spki');
assert.equal(sha256(reviewerSpki), 'bc8500e5849941d2acaa49fe3ae453a61cce73d3b577ec91c981ad5fb649a9f9');
const reviewer = await DCCKey.importSubjectPublicKeyInfo('ed25519', reviewerSpki, 'noble');
const reviewers = await DCCTrustProfile.create({
    id: 'independent-review', revision: '1', keys: [{ id: 'reviewer', key: reviewer }],
});
const publicKey = createPublicKey({ key: spki, type: 'spki', format: 'der' });
const options = { trust, validateSchema: true, validateSchematron: true, evidence: 'full' };

function unpack(evidence) {
    const bytes = Buffer.from(evidence.base64, 'base64');
    assert.equal(bytes.length, evidence.length);
    assert.equal(sha256(bytes), evidence.sha256);
    return bytes;
}

function checkEvidence(data, bytes) {
    assert.equal(data.source.sha256, sha256(bytes));
    assert.equal(data.result.allValid, true);
    assert.equal(data.result.authenticated, true);
    assert.equal(data.result.schema, 'valid');
    assert.equal(data.result.schematron, 'valid');
    assert.equal(data.signers.length, 1);
    const [signer] = data.signers;
    assert.equal(signer.spkiSha256, pin);
    assert.equal(verify(null, unpack(signer.signedInput), publicKey, unpack(signer.signature)), true);
    const payload = unpack(data.payload);
    if (data.format === 'DCC-XML') {
        const digest = createHash('sha256').update(payload).digest('base64');
        assert.equal(signer.xmlReference.declaredBase64, digest);
        assert.equal(signer.xmlReference.computedBase64, digest);
    }
}

function decide(certificate) {
    const quantities = certificate.allQuantities();
    assert.equal(quantities.length, 1);
    assert.equal(quantities[0].value.kind, 'dsi');
    const reading = quantities[0].value.quantity;
    assert.ok(reading instanceof DSIReal);
    const rule = new DCCDecisionRule(new DCCConformity({ upper: '1.000' }), '\\volt', 'nonBinary', '0.5');
    const trace = DCCMetrologyAudit.decision('voltage', rule, reading);
    assert.equal(trace.inputs.value, '0.900');
    assert.equal(trace.inputs.expandedUncertainty, '0.20');
    assert.equal(trace.outputs.status, 'conditionalPass');
    return trace;
}

const policy = await DCCAuditPolicy.create(fixture('voltage.policy.json').toString('utf8'),
    '46f9a2d76c4f6ab4973a0141f2a10e4cb068c4ef798f1e50253c86c7f618a430');
const files = new Map();
for (const extension of ['xml', 'cbor']) {
    const bytes = fixture('voltage.' + extension);
    const xml = extension === 'xml';
    const replay = settings => xml ? DCCAuditReport.verifyXml(bytes, settings) : DCCAuditReport.verifyMcbor(bytes, settings);
    const first = await replay(options);
    checkEvidence(first.data, bytes);
    // Interpret the same authenticated input, never a measurement taken from the saved report.
    const certificate = xml ? DigitalCalibrationCertificate.parseValidated(bytes.toString('utf8'))
        : DigitalCalibrationCertificate.parseAuto(bytes);
    const trace = decide(certificate);
    const report = await replay({ ...options, calculations: [trace] });
    checkEvidence(report.data, bytes);
    const packet = fixture('voltage.' + extension + '.audit.cbor');
    const replayed = await policy.verifyPackage(packet, { trust, reviewers });
    assert.equal(replayed.decision.accepted, true);
    assert.equal(replayed.decision.sourceSha256, sha256(bytes));
    assert.ok(report.matches(replayed.report.toCbor()));
    process.stdout.write(JSON.stringify(replayed.decision) + '\n');
    process.stdout.write(report.data.format + ' reviewer signatures and package replay verified\n');
    for (const [encoding, contents] of [['json', report.toJsonText()], ['cbor', report.toCbor()]]) {
        const name = extension + '.report.' + encoding;
        if (mode === '--check') {
            assert.deepEqual(readFileSync(join(directory, name)), Buffer.from(contents), 'Report mismatch: ' + name);
        }
        files.set(name, contents);
        process.stdout.write(name + ' SHA-256 ' + sha256(contents) + '\n');
    }
    process.stdout.write(report.data.format + ' authenticated, XSD and Schematron valid, ' + trace.outputs.status + '\n');
}

if (mode === '--write') {
    mkdirSync(directory);
    for (const [name, contents] of files) writeFileSync(join(directory, name), contents, { flag: 'wx' });
}
