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

import { describe, expect, it } from 'vitest';
import { formatDecimal as fmt } from '@vanaheimr/metrological-cbor';
import { DCCGum, type DCCGumResult, DCCMetrologyError, DCCMonteCarlo, DSICoverageIntervalMU, DSIExpandedMU, DSIReal } from '../../src/index.js';

const prediction = (u = 1): DCCGumResult => DCCGum.fromCorrelations([u], [[1]]).propagate([1], 1);
const gum = new DSIReal({ value: 0, unit: '\\volt', uncertainty: new DSIExpandedMU({
    valueExpandedMU: '3.92', coverageFactor: '1.96', coverageProbability: '.95',
}) });

function empirical(intervalMin: string, intervalMax: string, coverageProbability = '.95', unit = '\\volt'): DSIReal {
    return new DSIReal({ value: 0, unit, uncertainty: new DSICoverageIntervalMU({
        valueStandardMU: 2, intervalMin, intervalMax, coverageProbability,
    }) });
}

describe('JCGM 101 section 8 validation', () => {
    it('replays table 2 and includes equality at both endpoints', () => {
        const c = DCCGum.compareIntervals(gum, empirical('-3.92', '3.93'));
        expect(fmt(c.numericalTolerance)).toBe('0.05');
        expect(fmt(c.lowerEndpointDifference)).toMatch(/^0(?:\.0+)?$/);
        expect(fmt(c.upperEndpointDifference)).toBe('0.01');
        expect(c.intervalsAgree).toBe(true);
        expect(DCCGum.compareIntervals(gum, empirical('-3.97', '3.87')).intervalsAgree).toBe(true);
        expect(DCCGum.compareIntervals(gum, empirical('-3.97', '3.8699999999999999999999999999')).intervalsAgree).toBe(false);
    });

    it('requires ordered bounds, the same coordinate unit and the same probability', () => {
        for (const other of [gum, empirical('1', '-1'), empirical('-1', '1', '.9'),
            empirical('-1', '1', 'NaN'), empirical('-1', '1', '.95', '\\milli\\volt')]) {
            expect(() => DCCGum.compareIntervals(gum, other)).toThrow(DCCMetrologyError);
        }
    });

    it('requires stricter convergence despite endpoint agreement', () => {
        let i = 0;
        const model = (): string => {
            const shifted = i >= 10000;
            return i++ % 2 ? (shifted ? '1.02' : '1') : (shifted ? '-.98' : '-1');
        };
        const options = { model, estimate: 0, gumResult: prediction(), seed: 42n, maxBatches: 2, probability: '.95' };
        expect(DCCMonteCarlo.adaptive(model, options).converged).toBe(true);
        i = 0;
        const v = DCCGum.validateWithMonteCarlo(options);
        expect(v.comparison.intervalsAgree).toBe(true);
        expect(fmt(v.comparison.numericalTolerance)).toBe('0.05');
        expect(fmt(v.monteCarloResult.tolerance)).toBe('0.01');
        expect(v.status).toBe('inconclusive');
        expect(v.isValidated).toBe(false);
        expect(i).toBe(20000);
    });

    it('distinguishes stable agreement from disagreement', () => {
        const options = { gumResult: prediction(0), seed: 42n, maxBatches: 2, probability: '.95' };
        const constant = DCCGum.validateWithMonteCarlo({ ...options, model: () => 7, estimate: 7 });
        expect(constant.isValidated).toBe(true);
        expect(fmt(constant.comparison.numericalTolerance)).toBe('0');
        let i = 0;
        const failed = DCCGum.validateWithMonteCarlo({ ...options, model: () => i++ % 2, estimate: 0, interval: 'shortest' });
        expect(failed.status).toBe('notValidated');
        expect(failed.monteCarloResult.interval).toBe('shortest');
        expect(fmt(failed.comparison.numericalTolerance)).toBe('0.005');
    });
});
