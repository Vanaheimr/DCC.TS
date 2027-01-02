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
import { formatDecimal as format } from '@vanaheimr/metrological-cbor';
import { DCCGum, DCCMetrologyError } from '../../src/index.js';

const model = (r = '0'): DCCGum => DCCGum.fromCorrelations([1, 2], [[1, r], [r, 1]]);

describe('GUM budgets and coverage', () => {
    it('uses the exact Welch denominator with signed coefficients', () => {
        const budget = model().budgetForProbability([1, -1], [10, 20]);
        const df = budget.coverage?.effectiveDegreesOfFreedom;
        const table = budget.coverage?.tableDegreesOfFreedom;
        expect(df && df !== 'INF' && format(df)).toBe('27.7777777777777777777777777778');
        expect(table && table !== 'INF' && format(table)).toBe('27');
        expect(format(budget.result.coverageFactor)).toBe('2.0518305164802856');
        expect(budget.inputs.map(x => format(x.signedContribution))).toEqual(['1', '-2']);
        expect(budget.inputs.map(x => x.fraction && format(x.fraction))).toEqual(['0.2', '0.8']);
        expect(budget.pairs).toEqual([]);
    });

    it('splits signed cross terms without hiding negative shares or cancellation', () => {
        const gum = model('.75');
        const budget = gum.budget([1, -1]);
        expect(budget.coverage).toBeUndefined();
        expect(budget.pairs.map(x => format(x.correlation))).toEqual(['0.75']);
        expect(budget.pairs.map(x => format(x.crossTerm))).toEqual(['-3.00']);
        expect(budget.inputs.map(x => format(x.allocatedVariance))).toEqual(['-0.50', '2.50']);
        expect(budget.inputs.map(x => x.fraction && format(x.fraction))).toEqual(['-0.25', '1.25']);
        expect(format(budget.result.variance)).toBe('2.00');
        expect(model('1').budget([2, -1]).inputs.every(x => x.fraction === undefined)).toBe(true);
        expect(() => gum.budgetForProbability([1, -1], [10, 'INF'])).toThrow(DCCMetrologyError);
        const known = gum.budgetForProbability([1, -1], ['INF', 'INF']);
        expect(known.coverage?.effectiveDegreesOfFreedom).toBe('INF');
        expect(format(known.result.coverageFactor)).toBe('1.9599639845400542');
    });

    it('checks truncation, normal limit and invalid parameters', () => {
        expect(format(DCCGum.studentFactor('.5', 1))).toBe('1');
        expect(format(DCCGum.studentFactor('.95', '2.99'))).toBe('4.3026527297494639');
        expect(format(DCCGum.studentFactor('.95', 512))).toBe('1.9646081128301985');
        expect(() => DCCGum.studentFactor(1, 5)).toThrow(DCCMetrologyError);
        expect(() => DCCGum.studentFactor('.95', 0)).toThrow(DCCMetrologyError);
        expect(() => model().budgetForProbability([1, 1], [1])).toThrow(DCCMetrologyError);
        expect(() => model().budgetForProbability([0, 0], [1, 1])).toThrow(DCCMetrologyError);
        expect(() => model().budgetForProbability([1, 1], new Array<string>(2))).toThrow(DCCMetrologyError);
    });
});
