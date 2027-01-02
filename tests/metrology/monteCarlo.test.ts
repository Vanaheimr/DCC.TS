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
import {
    DCCMetrologyError, DCCMonteCarlo as mc, DCCMonteCarloSampler, DSICovarianceMatrix, DSIReal, subtractDecimal,
} from '../../src/index.js';

describe('JCGM 101 Monte Carlo propagation', () => {
    it('uses the one-based symmetric ranks and shortest sliding window from 7.7.2', () => {
        const values = [20, 1, 0, 5, 6, 8, 4, 7, 9, 3];
        const symmetric = mc.summarize(values, { probability: '.6' });
        const shortest = mc.summarize(values, { probability: '.6', interval: 'shortest' });
        expect([fmt(symmetric.lower), fmt(symmetric.upper)]).toEqual(['1', '8']);
        expect([fmt(shortest.lower), fmt(shortest.upper)]).toEqual(['3', '9']);
        expect(values[0]).toBe(20);
    });

    it('keeps small residuals at a large offset', () => {
        const x = 10n ** 20n;
        const result = mc.summarize([x - 1n, x, x + 1n], { probability: '.5' });
        expect(fmt(result.estimate)).toBe(String(x));
        expect(fmt(result.standardUncertainty)).toBe('1');
    });

    it('replays the uniform and polar pair in the same order as .NET', () => {
        const random = new DCCMonteCarloSampler(0n);
        expect(fmt(random.uniform())).toBe('0.883310808213642685370698');
        expect(fmt(random.normal())).toBe('-0.060014176421655922049153');
        expect(fmt(random.normal())).toBe('-0.415070188601246495219055');
    });

    it('preserves a singular joint Gaussian', () => {
        const matrix = new DSICovarianceMatrix([[1, 1], [1, 1]].map(row => row.map(value => ({ value, unit: '\\one' }))));
        const draw = mc.multivariateNormal([5, 3], matrix);
        const result = mc.propagate(random => {
            const [a, b] = draw(random);
            if (!a || !b) throw Error('Missing draw');
            return subtractDecimal(a, b);
        }, { trials: 100, seed: 42n });
        expect(fmt(result.estimate)).toBe('2');
        expect(fmt(result.standardUncertainty)).toBe('0');
    });

    it('reports an exhausted budget and pools all batches', () => {
        let i = 0;
        const result = mc.adaptive(() => i++ < 10000 ? 0 : 1, { maxBatches: 2, seed: 0n });
        expect(result.converged).toBe(false);
        expect(result.trials).toBe(20000);
        expect(fmt(result.estimate)).toBe('0.5');
        expect(mc.adaptive(() => 5, { maxBatches: 4, seed: 0n }).batches).toBe(2);
    });

    it('requires stable interval limits even when batch means and variances agree', () => {
        let i = 0;
        const result = mc.adaptive(() => {
            const first = i < 10000;
            const low = i++ % 10000 < 2000;
            return first ? (low ? -2 : '.5') : (low ? 2 : '-.5');
        }, { maxBatches: 2, seed: 0n });
        expect(result.converged).toBe(false);
        expect([fmt(result.estimate), fmt(result.lower), fmt(result.upper)]).toEqual(['0', '-2', '2']);
    });

    it('exports asymmetric coverage without assuming normality', () => {
        const result = mc.summarize([0, 0, 0, 1, 2, 3, 5, 6, 8, 10], { probability: '.6', interval: 'shortest' });
        const real = DSIReal.parse(mc.toDSIReal(result, '\\volt').toXml());
        expect(fmt(real.value)).toBe('3.5');
        const mu = real.uncertainty;
        if (mu?.kind !== 'coverageIntervalMU') throw Error('Missing interval');
        expect([fmt(mu.intervalMin), fmt(mu.intervalMax)]).toEqual(['0', '5']);
        expect(mu.distribution).toBeUndefined();
    });

    it('rejects invalid requests and preserves model failures', () => {
        expect(() => mc.propagate(() => 1, { trials: 4, seed: 0n })).toThrow(DCCMetrologyError);
        expect(() => mc.adaptive(() => 1, { maxBatches: 1, seed: 0n })).toThrow(DCCMetrologyError);
        expect(() => new DCCMonteCarloSampler(0n).normal(0, -1)).toThrow(DCCMetrologyError);
        expect(() => mc.propagate(() => { throw Error('model'); }, { trials: 100, seed: 0n })).toThrow('model');
    });
});
