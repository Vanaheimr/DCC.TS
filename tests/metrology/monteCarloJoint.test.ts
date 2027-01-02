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
import { DCCMetrologyError, DCCMonteCarlo as mc } from '../../src/index.js';

describe('JCGM 102 joint propagation', () => {
    it('snapshots one vector per trial and retains the signed cross terms', () => {
        let i = 0;
        const buffer = [0, 0];
        const result = mc.propagateMany(() => {
            buffer[0] = i;
            buffer[1] = i * i;
            i++;
            return buffer;
        }, { trials: 5, seed: 1n });
        expect(i).toBe(5);
        expect(result.estimates.map(fmt)).toEqual(['2', '6']);
        expect(result.covariance.map(row => row.map(fmt))).toEqual([['2.5', '10'], ['10', '43.5']]);
        expect(result.rank).toBe(2);
        const units = ['\\volt', '\\milli\\ampere'];
        const region = mc.toDSIRealList(result, units).multivariateUncertainty;
        expect(region?.covarianceMatrix.columns[0]?.[1]?.unit.text).toBe('\\volt\\milli\\ampere');
        expect(mc.toDSIRealListXmlList(result, units).multivariateUncertainty).toEqual(region);
    });

    it('includes all boundary ties without clamping small factors for D-SI', () => {
        const rows = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
        const ellipsoid = mc.summarizeMany(rows, { probability: '.5' });
        const rectangle = mc.summarizeMany(rows, { probability: '.5', region: 'rectangular' });
        expect([ellipsoid.coveredTrials, rectangle.coveredTrials]).toEqual([4, 4]);
        expect(fmt(ellipsoid.coverageFactor)).toBe('1.2247448713915890490986420374');
        expect(fmt(rectangle.coverageFactor)).toBe('0.8660254037844386467637231708');
        expect(() => mc.toDSIRealList(rectangle, ['\\one', '\\one'])).toThrow(DCCMetrologyError);
    });

    it('keeps constant axes and perfect negative correlation distinct', () => {
        const result = mc.summarizeMany([[7, 0, 0], [7, 1, -2], [7, 2, -4]]);
        expect(result.rank).toBe(1);
        expect(result.correlation[0]?.[1]).toBeUndefined();
        expect(result.correlation[1]?.[2]).toEqual(result.correlation[2]?.[1]);
        expect(result.correlation[1]?.map(x => x && fmt(x))).toEqual([undefined, '1', '-1']);
        expect(fmt(result.coverageFactor)).toBe('1');
    });

    it('waits for eleven batches', () => {
        let i = 0;
        const result = mc.adaptiveMany(() => [i % 2, (i++ >> 1) % 2], { maxBatches: 11, seed: 0n });
        expect(result.trials).toBe(110000);
        expect(result.converged).toBe(true);
        expect(fmt(result.eigenvalueTolerance)).toBe('0.05');
        expect(() => mc.adaptiveMany(() => [1, 2], { maxBatches: 10, seed: 0n })).toThrow(DCCMetrologyError);
    });

    it('selects dense cells and rejects dimension changes', () => {
        const grid = mc.smallestRegion([[0, 0], [2, 2], [2, 2], [1, 1]], 2, '.75');
        expect(grid.cells).toEqual([{ indices: [1, 1], count: 3 }]);
        expect(() => mc.summarizeMany([[1, 2], [3]])).toThrow(DCCMetrologyError);
        expect(() => mc.summarizeMany([[1, 2]])).toThrow(DCCMetrologyError);
    });
});
