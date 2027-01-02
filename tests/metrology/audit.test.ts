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

import { readFileSync } from 'node:fs';
import { decode, mcborToJson, parseMetrologicalValue as read } from '@vanaheimr/metrological-cbor';
import { describe, expect, it, vi } from 'vitest';
import {
    DCCAuditReport, DCCCalibrationCurve, DCCConformity, DCCDecisionRule, DCCMetrologyAudit as audit,
    DCCMonteCarlo, DSIExpandedMU, DSIReal, DigitalCalibrationCertificate, formatDSIDecimal,
} from '../../src/index.js';
import { DCCKey } from '../../src/crypto.js';

const unit = '\\volt';
const xml = readFileSync('tests/assets/minimal_v3.4.0.xml', 'utf8');
const reading = new DSIReal({ value: '0.900', unit, uncertainty:
    new DSIExpandedMU({ valueExpandedMU: '0.20', coverageFactor: 2, distribution: 'normal' }) });

describe('reproducible calculation records', () => {
    it('preserves significant zeros, signed ties and the exact Bessel denominator', () => {
        const samples = ['-1.00', '-1.01'];
        const result = audit.typeA('mean', unit, samples, 2);
        samples[0] = '0';
        expect(result).toMatchObject({
            inputs: { samples: ['-1.00', '-1.01'] },
            intermediates: { gridExponent: -2, sum: '-201', count: 2, degreesOfFreedom: 1,
                squaredResidualNumerator: '2', varianceDenominator: '40000', varianceOfMeanDenominator: '80000' },
            rounding: { mode: 'half-up', decimalPlaces: 2 },
            outputs: { mean: '-1.01', sampleStdDev: '0.01', stdErrorOfMean: '0.01' },
        });
        expect(Object.isFrozen(result.inputs['samples'])).toBe(true);
        expect(() => audit.typeA('mean', unit, samples, 2, { maxTrials: 1 })).toThrow(expect.objectContaining({
            code: 'ERR_METROLOGY_LIMIT_EXCEEDED',
        }));
    });

    it('records the correlated covariance, signed sensitivities and the two square roots', () => {
        const trace = audit.gum('gum', unit, [2, 1], [[1, '0.5'], ['0.5', 1]], [1, -1], 2);
        expect(trace).toMatchObject({
            inputs: { standardUncertainties: ['2', '1'], sensitivities: ['1', '-1'] },
            intermediates: { covariance: [['4', '1.0'], ['1.0', '1']] },
            rounding: { mode: 'half-even' },
        });
        expect(trace.intermediates['variance']).toMatch(/^3(\.0+)?$/);
        expect(trace.outputs['standardUncertainty']).toMatch(/^1\.7320508075688772935/);
        expect(trace.outputs['expandedUncertainty']).toMatch(/^3\.4641016151377545870/);
    });

    it('retains the uint64 seed, grid moments and interval without drawing a model twice', () => {
        const options = { seed: 18446744073709551615n, trials: 100, interval: 'shortest' } as const;
        const model = vi.fn(() => '800.00');
        const result = audit.monteCarlo('mc', unit, 'constant/800.00/v1', model, options);
        expect(model).toHaveBeenCalledTimes(100);
        expect(result).toMatchObject({
            inputs: { seed: '18446744073709551615', interval: 'shortest', trials: 100 },
            intermediates: { gridPlaces: 2, sum: '8000000', sumOfSquares: '640000000000' },
            outputs: { lower: '800.00', upper: '800.00', standardUncertainty: '0' },
        });
        const random = audit.monteCarlo('mc', unit, 'uniform/v1', rng => rng.uniform(), options);
        const replay = DCCMonteCarlo.propagate(rng => rng.uniform(), options);
        expect(random.outputs['estimate']).toBe(formatDSIDecimal(replay.estimate));
    });

    it('uses the evaluated calibration segment and the guarded MPE in the live prefix', () => {
        const curve = DCCCalibrationCurve.fromMetrologicalVectors(
            [read('100.00 V'), read('300.00 V'), read('500.00 V')],
            [read('100.10 V'), read('300.30 V'), read('500.10 V')]);
        const live = read('0.40020 kV');
        const options = { relativeMpePercent: '0.05', includeExpandedUncertainty: true };
        const trace = audit.calibrationMpe('curve', curve, live, options);
        expect(trace).toMatchObject({ inputs: { live: '0.40020', curvePrefix: 0, livePrefix: 3 },
            intermediates: { segmentIndex: 1, corrected: '0.40000', correction: '-0.00020' },
            outputs: { isCompliant: true } });
        expect(trace.intermediates['guardBandedLimit']).toBe(formatDSIDecimal(curve.checkConformityAtReading(live, options).guardBandedLimit));
        expect(audit.calibrationMpe('lower', curve, live, { relativeMpePercent: '0.0499' }).outputs['isCompliant']).toBe(false);
    });

    it('separates decision rules at an inclusive boundary and binds the trace to the report comparison', async () => {
        const limits = new DCCConformity({ upper: 1 });
        const binary = audit.decision('voltage', new DCCDecisionRule(limits, unit, 'binary', '0.5'), reading);
        const conditional = audit.decision('voltage', new DCCDecisionRule(limits, unit, 'nonBinary', '0.5'), reading);
        expect(binary.outputs['status']).toBe('pass');
        expect(conditional).toMatchObject({ inputs: { value: '0.900', expandedUncertainty: '0.20' },
            outputs: { status: 'conditionalPass' } });
        expect(conditional.intermediates['acceptance']).toMatchObject({ lower: null, upper: '0.900' });
        const signingKey = await DCCKey.generateKey('ed25519');
        const bytes = await DigitalCalibrationCertificate.parseValidated(xml).signToMcborBytes({ signingKey });
        const options = { importEmbeddedKey: DCCKey.importSubjectPublicKeyInfo };
        const a = await DCCAuditReport.verifyMcbor(bytes, { ...options, calculations: [binary] });
        const b = await DCCAuditReport.verifyMcbor(bytes, { ...options, calculations: [conditional] });
        expect(a.data.result).toEqual(b.data.result);
        expect(a.data.result.authenticated).toBe(false);
        expect(a.matches(b.toCbor())).toBe(false);
        expect(mcborToJson(decode(a.toCbor(), { strict: true }))).toEqual(JSON.parse(a.toJsonText()));
        await expect(DCCAuditReport.verifyMcbor(bytes, { calculations: [binary, conditional] }))
            .rejects.toMatchObject({ code: 'ERR_AUDIT_INVALID' });
    });
});
