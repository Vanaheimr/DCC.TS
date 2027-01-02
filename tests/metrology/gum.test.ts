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
import { compareDecimal, integer, formatDecimal, parseMetrologicalValue as read } from '@vanaheimr/metrological-cbor';
import { DCCCalibrationCurve, DCCGum, DCCMetrologyError, DSICovarianceMatrix } from '../../src/index.js';

describe('First-order GUM', () => {
    it('agrees for correlation and covariance and retains the signed cross-covariance', () => {
        const matrix = new DSICovarianceMatrix([[4, 3], [3, 9]].map(row => row.map(value => ({ value, unit: '\\one' }))));
        for (const model of [DCCGum.fromCovariance(matrix), DCCGum.fromCorrelations([2, 3], [[1, '.5'], ['.5', 1]])]) {
            const joint = model.propagateMany([[1, 1], [1, -1]]);
            expect(joint.covariance.map((row, i) => row.map((x, j) =>
                compareDecimal(x, integer(i !== j ? -5n : i === 0 ? 19n : 7n))))).toEqual([[0, 0], [0, 0]]);
            expect(model.propagate([1, -1])).toEqual(joint.outputs[1]);
        }
    });

    it('does not lose tiny residuals after large cancellation', () => {
        const model = DCCGum.fromCorrelations(['1e20', '1e20', '1e-28'], [[1, 1, 0], [1, 1, 0], [0, 0, 1]]);
        expect(formatDecimal(model.propagate([1, -1, 1], 3).expandedUncertainty)).toBe('0.0000000000000000000000000003');
    });

    it('rejects invalid models even for a zero uncertainty', () => {
        expect(() => DCCGum.fromCorrelations([0, 1, 1], [[1, 1, 1], [1, 1, -1], [1, -1, 1]])).toThrow(DCCMetrologyError);
        expect(() => DCCGum.fromCorrelations([-1], [[1]])).toThrow(DCCMetrologyError);
        expect(() => DCCGum.fromCorrelations([1], [[0]])).toThrow(DCCMetrologyError);
        const model = DCCGum.fromCorrelations([1], [[1]]);
        expect(() => model.propagate(new Array<string>(1))).toThrow(DCCMetrologyError);
        expect(() => model.propagate([], 1)).toThrow(DCCMetrologyError);
        expect(() => model.propagate([1], 0)).toThrow(DCCMetrologyError);
        expect(() => model.propagateMany([])).toThrow(DCCMetrologyError);
    });

    it('propagates the slope and live correlation without inferring a distribution', () => {
        const curve = DCCCalibrationCurve.fromMetrologicalVectors(
            [read('(0 ±1) A'), read('(6 ±2) A')], [read('0 A'), read('3 A')]);
        const out = curve.evaluateCorrelated(read('(1000 ±100) mA'), [[1, -1, 0], [-1, 1, 0], [0, 0, 1]]);
        expect(formatDecimal(out.correctedValue.value)).toBe('2000');
        expect(formatDecimal(out.interpolatedExpandedUncertainty)).toBe('0');
        expect(formatDecimal(out.combinedExpandedUncertainty)).toBe('400');
        expect(out.correctedValue.uncertainty?.distribution).toBeUndefined();
        expect(out.correctedValue.uncertainty?.coverageProbability).toBeUndefined();
    });
});
