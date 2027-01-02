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
import { DCCJointConformity, DCCJointRegion, DCCMetrologyError, DCCQuantity, DCCStatementMetaData, DSICovarianceMatrix, DSIReal,
    multiplyDecimal, toDecimalNumber as dec } from '../../src/index.js';

const box = DCCJointRegion.box([{ lower: -1, upper: 1 }, { lower: -1, upper: 1 }]);
const disk = DCCJointRegion.ellipsoid([0, 0], [[1, 0], [0, 1]]);
const rule = new DCCJointConformity(['\\volt', '\\ampere'], box, disk);

describe('Joint conformity', () => {
    it('uses complete vectors and checks empirical thresholds without rounding', () => {
        const a = rule.assessSamples(['.8', '.8'], [[0, 0], [2, 0], [0, 2]]);
        expect(a.result.accepted).toBe(false);
        expect(a.result.specificProducerRisk).toEqual(dec('.3333333333333333333333333333'));
        expect(a.result.specificConsumerRisk).toBeUndefined();
        expect(a.meetsProbability('.3333333333333333333333333333')).toBe(true);
        const b = rule.assessSamples(['.6', '.8'], [[0, 0], [1, -1], [2, 2]]);
        expect(b.result.accepted).toBe(true);
        expect(b.conformingTrials).toBe(2);
        expect(b.meetsProbability('.6666666666666666666666666667')).toBe(false);
        expect(() => a.meetsProbability(-1)).toThrow(DCCMetrologyError);
        expect(rule.globalSamples([[[0, 0], [0, 0]], [[0, 2], [0, 0]], [[1, 1], [1, 1]], [[3, 0], [3, 0]]])).toEqual({
            conformanceProbability: dec('.5'), acceptanceProbability: dec('.5'),
            consumerRisk: dec('.25'), producerRisk: dec('.25'),
        });
    });

    it('rejects points off the support of a singular ellipsoid', () => {
        const plane = DCCJointRegion.ellipsoid([1, 2, 3], [[1, -1, 0], [-1, 1, 0], [0, 0, 4]]);
        expect(plane.contains(['1.6', '1.4', '4.6'])).toBe(true);
        expect(plane.contains(['1.6', '1.4000000000000000000000000001', '4.6'])).toBe(false);
        expect(plane.contains(['1.6', '1.4', '4.6000000000000000000000000001'])).toBe(false);
        const point = DCCJointRegion.ellipsoid([1, 2], [[0, 0], [0, 0]]);
        expect(point.contains([1, 2])).toBe(true);
        expect(point.contains([1, 3])).toBe(false);
    });

    it('preserves dependence in vector Monte Carlo models', () => {
        const r = new DCCJointConformity(['\\one', '\\one'], DCCJointRegion.box([{ upper: 0 }, { upper: 0 }]));
        const opts = { trials: 512, seed: 42n };
        const same = r.assessCorrelatedNormal([0, 0], [0, 0], [1, 1], [[1, 1], [1, 1]], opts);
        const opposite = r.assessCorrelatedNormal([0, 0], [0, 0], [1, 1], [[1, -1], [-1, 1]], opts);
        expect(same.conformingTrials).toBeGreaterThan(204);
        expect(same.conformingTrials).toBeLessThan(308);
        expect(opposite.conformingTrials).toBe(0);
        const nonlinear = r.assessMonteCarlo([0, 0], rng => {
            const x = rng.normal();
            return [x, multiplyDecimal(x, x)];
        }, opts);
        expect(nonlinear.conformingTrials).toBe(0);
        expect(() => r.assessCorrelatedNormal([0, 0], [0, 0], [0, 0], [[1, 2], [2, 1]], opts)).toThrow(DCCMetrologyError);
    });

    it('requires simple coordinate units for D-SI covariances', () => {
        const r = new DCCJointConformity(['\\volt\\ampere', '\\volt\\ampere'], box);
        const c = { value: 1, unit: '\\volt\\ampere\\tothe{2}' };
        const matrix = new DSICovarianceMatrix([[c, c], [c, c]]);
        expect(() => r.assessNormal([0, 0], [0, 0], matrix, { trials: 8, seed: 42n })).toThrow(/simple coordinate/);
    });

    it('verifies ordered references, units and aggregate status', () => {
        const a = new DCCQuantity({ value: new DSIReal({ value: '.8', unit: '\\volt' }), id: 'v' });
        const b = new DCCQuantity({ value: new DSIReal({ value: '.8', unit: '\\ampere' }), id: 'i' });
        const s = rule.createStatement([a, b]);
        expect(s.conformity).toBe('fail');
        expect(rule.matches(s, [a, b])).toBe(true);
        expect(rule.matches(new DCCStatementMetaData({ convention: s.convention, refId: ['i', 'v'], conformity: 'fail' }), [a, b])).toBe(false);
        expect(() => rule.createStatement([b, a])).toThrow(DCCMetrologyError);
        expect(() => rule.assessSamples([0, 0], [])).toThrow(DCCMetrologyError);
        expect(() => disk.contains([1])).toThrow(DCCMetrologyError);
        expect(() => DCCJointRegion.ellipsoid([0, 0], [[1, 2], [2, 1]])).toThrow(DCCMetrologyError);
    });
});
