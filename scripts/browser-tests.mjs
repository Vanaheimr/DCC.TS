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

import process from 'node:process';
import { URL } from 'node:url';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { DCCAuditPackage as Package, DCCAuditReport as Audit, DCCMetrologyAudit as Metrology, DCCTrustProfile as Trust } from '../dist/index.js';
import { DCCKey as Key } from '../dist/crypto.js';

// Serve the published COSE entry with its transitive Noble imports resolved.
// Keep the shared codec external so both libraries see one module instance.
const cose = buildSync({
    entryPoints: ['@vanaheimr/cose'], platform: 'browser', target: 'es2023', format: 'esm',
    bundle: true, external: ['@vanaheimr/metrological-cbor'], write: false,
}).outputFiles[0].text;

const engines = { chromium, firefox, webkit };
const files = new Map([
    ['/index.js', 'dist/index.js'],
    ['/crypto.js', 'dist/crypto.js'],
    ['/mcbor.js', 'node_modules/@vanaheimr/metrological-cbor/dist/index.js'],
]);
const xml = readFileSync('tests/assets/minimal_v3.4.0.xml', 'utf8').replace('>1.0.0<', '>v1.0.0<');

for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(engines)) {
    if (!Object.hasOwn(engines, name)) throw new Error('Unknown browser: ' + name);
    const browser = await engines[name].launch();
    try {
        const page = await browser.newPage({ serviceWorkers: 'block' });
        // Serve only the packaged ESM entry points and their installed dependencies.
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== 'https://dcc.test') return route.abort();
            if (url.pathname === '/') return route.fulfill({
                contentType: 'text/html',
                body: '<script type="importmap">{"imports":{"@vanaheimr/cose":"/cose.js","@vanaheimr/metrological-cbor":"/mcbor.js"}}</script>',
            });
            if (url.pathname === '/cose.js') return route.fulfill({ contentType: 'text/javascript', body: cose });
            const path = files.get(url.pathname);
            return path ? route.fulfill({ path, contentType: 'text/javascript' }) : route.abort();
        });
        await page.goto('https://dcc.test/');
        const fixtures = await page.evaluate(async ({ source, leaf }) => {
            function assert(value, label) {
                if (!value) throw new Error(label);
            }
            const {
                DigitalCalibrationCertificate, DCCXmlSignature, DCCMcborSignature, DCCSchema,
                DCCAuditPackage, DCCAuditPolicy, DCCAuditReport, DCCMetrologyAudit, DCCTrustProfile,
                kilowattHours, toDSIReal, encodeDSIRealToMcbor, decodeDSIRealFromMcbor, formatDSIDecimal,
            } = await import('/index.js');
            const { DCCKey } = await import('/crypto.js');
            assert(globalThis.isSecureContext && globalThis.crypto.subtle, 'WebCrypto unavailable');
            const dtd = source.replace('<dcc:digitalCalibrationCertificate', '<!DOCTYPE dcc><dcc:digitalCalibrationCertificate');
            assert(DCCSchema.validate(dtd).findings[0]?.code === 'ERR_XML_DTD_PROHIBITED', 'DTD handling');
            const value = '12345678901234567890.1200';
            const encoded = encodeDSIRealToMcbor(toDSIReal(kilowattHours(value)));
            assert(formatDSIDecimal(decodeDSIRealFromMcbor(encoded).value) === value, 'D-SI decimal scale');
            const cert = DigitalCalibrationCertificate.parseValidated(source, { schematron: true });
            const lab = await DCCKey.importRawPrivateKey('ed25519', new Uint8Array(32).fill(42), 'noble');
            try {
                const certificateDer = Uint8Array.from(globalThis.atob(leaf), c => c.charCodeAt(0));
                for (const certificateBinding of ['x5chain', 'x5t']) {
                    const document = await cert.signToMcborBytes({ signingKey: lab, certificateDer, certificateBinding });
                    const result = await DCCMcborSignature.verify(document, {
                        trustedKeys: [lab], requireProtectedCertificate: true,
                    });
                    assert(result.authenticated && result.allValid, 'X.509 binding ' + certificateBinding);
                }
            } finally {
                lab.destroy();
            }
            const ec = await DCCKey.generateKey('p384', 'webcrypto');
            const pq = await DCCKey.generateKey('ml-dsa-44', 'noble');
            const reviewer = await DCCKey.generateKey('p384', 'webcrypto');
            try {
                const signed = await cert.signHybridDualToXmlString(ec, pq);
                const bytes = await cert.signHybridDualToMcborBytes(ec, pq);
                const options = { trustedKeys: [ec, pq], policy: 'RequireHybrid', validateSchematron: true };
                const trust = await DCCTrustProfile.create({ id: 'lab', revision: '1', policy: 'RequireHybrid',
                    keys: [{ id: 'pq', key: pq }, { id: 'ec', key: ec }] });
                const calculations = [DCCMetrologyAudit.typeA('voltage', '\\volt', ['1.00', '1.02'], 2)];
                const signers = [{ id: 'alice', key: reviewer }];
                const reviewers = await DCCTrustProfile.create({ id: 'audit', revision: '1', keys: signers });
                const policy = await DCCAuditPolicy.create({
                    version: 1, id: 'browser', revision: '1', formats: ['DCC-XML', 'mCBOR-DCC'],
                    schemas: await DCCAuditPolicy.bundledSchemas(), trustSha256: trust.sha256, reviewersSha256: null,
                    algorithms: ['p384', 'ml-dsa-44'], minimumSigners: 2, validateSchematron: true,
                    rejectWarnings: false, evidence: 'digests', decisions: [],
                });
                const approval = await DCCAuditPolicy.create(policy.toCbor(), policy.sha256);
                const reports = [];
                for (const [verifier, data] of [[DCCXmlSignature, signed], [DCCMcborSignature, bytes]]) {
                    const auditOptions = { trust, calculations, validateSchematron: true };
                    const audit = typeof data === 'string'
                        ? await DCCAuditReport.verifyXml(data, auditOptions)
                        : await DCCAuditReport.verifyMcbor(data, auditOptions);
                    assert(audit.data.result.authenticated && audit.data.signers.map(s => s.keyId).join() === 'ec,pq' &&
                        audit.data.calculations[0].outputs.mean === '1.01', 'Audit failed');
                    const input = typeof data === 'string' ? new globalThis.TextEncoder().encode(data) : data;
                    const checked = typeof data === 'string' ? await approval.verifyXml(input, trust)
                        : await approval.verifyMcbor(input, trust);
                    assert(checked.decision.accepted, 'Hybrid policy decision failed');
                    const packet = await DCCAuditPackage.create(audit, input, { reviewers, signers });
                    const replay = await DCCAuditPackage.verify(packet, { trust, reviewers }, { calculations, validateSchematron: true });
                    assert(replay.review.authenticated && replay.report.data.result.authenticated, 'Package replay failed');
                    reports.push({ json: audit.toJsonText(), cbor: Array.from(audit.toCbor()), packet: Array.from(packet) });
                    const result = await verifier.verify(data, options);
                    assert(result.allValid && result.authenticated && result.isHybridProtected &&
                        result.schema === 'valid' && result.schematron === 'valid' && result.signers.length === 2,
                        'Hybrid verification failed: ' + JSON.stringify(result.errors));
                    const embedded = await verifier.verify(data, { importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo });
                    assert(embedded.integrity === 'valid' && !embedded.authenticated, 'Embedded key trust');
                    const limited = await verifier.verify(data, { ...options, maxSignatures: 1 });
                    assert(limited.errorCodes.includes('ERR_SIGNATURE_LIMIT_EXCEEDED'), 'Signature limit ignored');
                }
                const changed = signed.replace('>Software<', '>Modified<');
                assert((await DCCXmlSignature.verify(changed, options)).integrity === 'invalid', 'XML tampering');
                const original = Array.from(bytes);
                bytes[bytes.length - 1] ^= 1;
                assert((await DCCMcborSignature.verify(bytes, options)).integrity === 'invalid', 'COSE tampering');
                return { signed, original, reports, reviewer: Array.from(reviewer.exportSubjectPublicKeyInfo()),
                    ec: Array.from(ec.exportSubjectPublicKeyInfo()),
                    pq: Array.from(pq.exportSubjectPublicKeyInfo()) };
            } finally {
                ec.destroy();
                pq.destroy();
                reviewer.destroy();
            }
        }, { source: xml, leaf: JSON.parse(readFileSync('tests/assets/cose-x509.json', 'utf8')).leaf });
        // Compare both encodings from the same signed fixtures using Node's independent runtime.
        const trust = await Trust.create({ id: 'lab', revision: '1', policy: 'RequireHybrid', keys: [
            { id: 'ec', key: await Key.importSubjectPublicKeyInfo('p384', new Uint8Array(fixtures.ec)) },
            { id: 'pq', key: await Key.importSubjectPublicKeyInfo('ml-dsa-44', new Uint8Array(fixtures.pq)) },
        ] });
        const reviewers = await Trust.create({ id: 'audit', revision: '1', keys: [
            { id: 'alice', key: await Key.importSubjectPublicKeyInfo('p384', new Uint8Array(fixtures.reviewer)) },
        ] });
        const calculations = [Metrology.typeA('voltage', '\\volt', ['1.00', '1.02'], 2)];
        const options = { trust, calculations, validateSchematron: true };
        const reports = [await Audit.verifyXml(fixtures.signed, options),
            await Audit.verifyMcbor(new Uint8Array(fixtures.original), options)];
        for (const [i, report] of reports.entries()) {
            const expected = fixtures.reports[i];
            const replay = await Package.verify(new Uint8Array(expected.packet), { trust, reviewers },
                { calculations, validateSchematron: true });
            if (!replay.review.authenticated || !replay.report.matches(expected.json))
                throw new Error('Node/browser audit package mismatch');
            if (!report.data.result.allValid || !report.matches(expected.json) || !report.matches(new Uint8Array(expected.cbor)))
                throw new Error('Node/browser audit mismatch for ' + report.data.format);
        }
        console.log(name, browser.version(), 'passed including Node audit replay');
    } finally {
        await browser.close();
    }
}
