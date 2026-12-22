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

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
    DCCConformity, DCCGum, DCCMcborSignature, DCCMonteCarlo, DCCSchema, DCCSchematron, DCCXmlSignature,
    DigitalCalibrationCertificate as Certificate, certificateToMcborJson, parseXml,
} from '../src/index.js';
import { DCCKey } from '../src/crypto.js';

const xml = readFileSync('tests/assets/minimal_v3.4.0.xml', 'utf8');
const cert = Certificate.parseValidated(xml);
const mcbor = cert.toMcborBytes();
const xmlLimit = { code: 'ERR_XML_LIMIT_EXCEEDED' };
const binaryLimit = { code: 'ERR_MCBOR_LIMIT_EXCEEDED' };
const signatureLimit = { code: 'ERR_SIGNATURE_LIMIT_EXCEEDED' };
const metrologyLimit = { code: 'ERR_METROLOGY_LIMIT_EXCEEDED' };

describe('document budgets', () => {
    it('applies XML limits to both input types, signing and verification', async () => {
        expect(() => parseXml(xml, { limits: { maxDepth: NaN } })).toThrow(expect.objectContaining(xmlLimit));
        const signingKey = await DCCKey.generateKey('ed25519');
        const signed = await cert.signToXmlString({ signingKey });
        const xmlLimits = { maxInputLength: signed.length - 1 };
        expect(() => Certificate.parseValidated(signed, { maxSignatures: 0 })).toThrow(expect.objectContaining(signatureLimit));
        for (const data of [signed, new TextEncoder().encode(signed)]) {
            expect(() => Certificate.parseAuto(data, { xmlLimits })).toThrow(expect.objectContaining(xmlLimit));
            expect(() => Certificate.parseAuto(data, { maxSignatures: 0 })).toThrow(expect.objectContaining(signatureLimit));
        }
        await expect(cert.signToXmlString({ signingKey, xmlLimits })).rejects.toMatchObject(xmlLimit);
        expect(await DCCXmlSignature.verify(signed, { xmlLimits, trustedKeys: [signingKey] })).toMatchObject({
            allValid: false, errorCodes: [xmlLimit.code], integrity: 'notChecked',
        });
        expect((await DCCXmlSignature.verify(signed, {
            trustedKeys: [signingKey], xmlLimits: { maxInputLength: signed.length },
        })).authenticated).toBe(true);
    });

    it('limits the raw byte buffer and nested payload during parsing, signing and verification', async () => {
        const signingKey = await DCCKey.generateKey('ed25519');
        const bytes = await cert.signToMcborBytes({ signingKey });
        expect(Certificate.fromMcborBytes(mcbor, { maxInputBytes: mcbor.length }).schemaVersion).toBe(cert.schemaVersion);
        const limits = { maxMapPairs: 2 };
        for (const options of [{ maxInputBytes: bytes.length - 1 }, { limits }, { limits: { maxMapPairs: NaN } }]) {
            expect(() => Certificate.parseAuto(bytes, options)).toThrow(expect.objectContaining(binaryLimit));
            await expect(DCCMcborSignature.sign(bytes, { ...options, signingKey, allowCoSigning: true })).rejects.toMatchObject(binaryLimit);
            expect(await DCCMcborSignature.verify(bytes, { ...options, trustedKeys: [signingKey] })).toMatchObject({
                allValid: false, errorCodes: [binaryLimit.code], signers: [],
            });
        }
        expect(() => certificateToMcborJson(bytes, { cbor: { maxInputBytes: 1 } })).toThrow(expect.objectContaining(binaryLimit));
        expect(() => certificateToMcborJson(bytes, { cbor: { maxSignatures: 0 } })).toThrow(expect.objectContaining(signatureLimit));
        expect(() => certificateToMcborJson(bytes, { cbor: { limits } })).toThrow(expect.objectContaining(binaryLimit));
        await expect(cert.signToMcborBytes({ signingKey, maxInputBytes: 1 })).rejects.toMatchObject(binaryLimit);
        await expect(DCCMcborSignature.sign(mcbor, { signingKey, maxInputBytes: 1 })).rejects.toMatchObject(binaryLimit);
        await expect(DCCMcborSignature.sign(bytes, { signingKey, maxSignatures: 1, allowCoSigning: true })).rejects.toMatchObject(signatureLimit);
    });

    it('bounds embedded XML signature blocks inside CBOR', async () => {
        const signingKey = await DCCKey.generateKey('ed25519');
        const doc = Certificate.parseValidated(await cert.signToXmlString({ signingKey }));
        const bytes = doc.toMcborBytes();
        expect(() => Certificate.fromMcborBytes(bytes, { xmlLimits: { maxDepth: 1 } })).toThrow(expect.objectContaining(xmlLimit));
        expect(() => Certificate.fromMcborBytes(bytes, { maxSignatures: 0 })).toThrow(expect.objectContaining(signatureLimit));
        const signed = await doc.signToMcborBytes({ signingKey });
        expect((await DCCMcborSignature.verify(signed, { xmlLimits: { maxDepth: 1 } })).errorCodes).toEqual([xmlLimit.code]);
    });
});

describe('metrology budgets', () => {
    it('reserves fixed and adaptive trials before model execution', () => {
        const model = vi.fn(() => 1);
        const seed = 42n;
        for (const maxTrials of [99, -1, Infinity, NaN, 99.5]) {
            expect(() => DCCMonteCarlo.propagate(model, { seed, trials: 100, limits: { maxTrials } }))
                .toThrow(expect.objectContaining(metrologyLimit));
        }
        expect(() => DCCMonteCarlo.adaptive(model, { seed, maxBatches: 2, limits: { maxTrials: 19999 } }))
            .toThrow(expect.objectContaining(metrologyLimit));
        expect(model).not.toHaveBeenCalled();
        expect(DCCMonteCarlo.propagate(model, { seed, trials: 100, limits: { maxTrials: 100 } }).trials).toBe(100);
    });

    it('bounds vector width, total scalar count and streaming conformity samples', () => {
        const draw = vi.fn(() => [1, 2, 3]);
        expect(() => DCCMonteCarlo.propagateMany(draw, { seed: 1n, trials: 100, limits: { maxValues: 299 } }))
            .toThrow(expect.objectContaining(metrologyLimit));
        expect(draw).toHaveBeenCalledTimes(1);
        expect(() => DCCGum.fromCorrelations(Array<number>(65).fill(1), [])).toThrow(expect.objectContaining(metrologyLimit));
        const rule = new DCCConformity({ upper: 1 });
        expect(() => rule.assessSamples(0, [0, 1, 2].values(), { maxTrials: 2 })).toThrow(expect.objectContaining(metrologyLimit));
        expect(() => rule.globalSamples([[0, 1], [1, 2]], { maxValues: 3 })).toThrow(expect.objectContaining(metrologyLimit));
    });

    it('stops expensive Schematron calculations with a typed diagnostic', () => {
        const oversized = xml.replace('2026-01-01', '1'.repeat(4097) + '-01-01');
        expect(() => DCCSchematron.validate(oversized)).toThrow(expect.objectContaining(metrologyLimit));
        expect(DCCSchema.validate(oversized, { schematron: true }).findings).toContainEqual(
            expect.objectContaining({ source: 'Schematron', ...metrologyLimit }),
        );
    });
});
