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
import { DCCConformity, DCCMetrologyError, DCCMonteCarlo, DSIExpandedMU, DSIReal, DSIStandardMU, toDecimalNumber as dec } from '../../src/index.js';

describe('JCGM 106 conformity assessment', () => {
    it('reproduces the diode and oil examples', () => {
        const diode = new DCCConformity({ upper: '-5.40' }).assessNormal('-5.47', '.05');
        expect(diode.accepted).toBe(true);
        expect(fmt(diode.conformanceProbability)).toBe('0.9192433407662289535038113694');
        expect(diode.specificConsumerRisk).toEqual(diode.nonconformanceProbability);
        expect(diode.specificProducerRisk).toBeUndefined();
        const oil = new DCCConformity({ lower: '12.5', upper: '16.3' }).assessNormal('13.6', '1.8');
        expect(fmt(oil.conformanceProbability)).toBe('0.6626297864953078253558684507');
    });

    it('changes the decision while preserving the conformance probability', () => {
        const limits = { lower: -1, upper: 1 };
        const simple = new DCCConformity(limits).assessNormal(1, '.1');
        const guarded = DCCConformity.guarded(limits, '.2');
        const rejected = guarded.assessNormal(1, '.1');
        expect(simple.accepted).toBe(true);
        expect(rejected.accepted).toBe(false);
        expect(rejected.specificProducerRisk).toEqual(simple.conformanceProbability);
        expect(rejected.specificConsumerRisk).toBeUndefined();
        expect(guarded.assessNormal('-.8', 0).accepted).toBe(true);
        expect(DCCConformity.guarded(limits, '-.2').assessNormal('1.2', 0).specificConsumerRisk).toEqual(dec(1));
    });

    it('checks normal D-SI and MPE results', () => {
        const rule = new DCCConformity({ lower: -1, upper: 1 });
        const reading = { value: 0, unit: '\\volt' };
        const s = new DSIReal({ ...reading, uncertainty: new DSIStandardMU({ valueStandardMU: '.5', distribution: 'normal' }) });
        const e = new DSIReal({ ...reading, uncertainty: new DSIExpandedMU({
            valueExpandedMU: 1, coverageFactor: 2, distribution: 'normal',
        }) });
        const expected = rule.assessNormal(0, '.5');
        expect(rule.assessNormalReading(s, '\\volt')).toEqual(expected);
        expect(rule.assessNormalReading(e, '\\volt')).toEqual(expected);
        expect(DCCConformity.assessMpeNormal({
            isCompliant: true, measuredError: dec(0), maximumPermissibleError: dec(1),
            expandedUncertainty: dec(1), guardBandedLimit: dec(0),
        }, 2)).toEqual(expected);
        expect(() => rule.assessNormalReading(s, '\\milli\\volt')).toThrow(DCCMetrologyError);
        const unknown = new DSIReal({ ...reading, uncertainty: new DSIStandardMU(1) });
        expect(() => rule.assessNormalReading(unknown, '\\volt')).toThrow(DCCMetrologyError);
    });

    it('accepts a coverage factor with a positive decimal exponent', () => {
        const rule = new DCCConformity({ upper: 1 });
        const reading = new DSIReal({ value: 0, unit: '\\volt', uncertainty: new DSIExpandedMU({
            valueExpandedMU: 5, coverageFactor: '1e1', distribution: 'normal',
        }) });
        expect(rule.assessNormalReading(reading, '\\volt')).toEqual(rule.assessNormal(0, '.5'));
    });

    it('uses the entire population as the denominator of both global risks', () => {
        const rule = new DCCConformity({ lower: 0, upper: 1 });
        expect(rule.assessRectangular(0, -1, 1).conformanceProbability).toEqual(dec('.5'));
        expect(rule.assessSamples(0, [-1, 0, 1, 2]).conformanceProbability).toEqual(dec('.5'));
        const r = rule.globalSamples([[0, 0], [1, 2], [2, 0], [2, 2], [2, 3]]);
        expect(r.consumerRisk).toEqual(dec('.2'));
        expect(r.producerRisk).toEqual(dec('.2'));
        expect(r.acceptanceProbability).toEqual(dec('.4'));
    });

    it('resolves Gaussian process risks including narrow measurement transitions', () => {
        const rule = new DCCConformity({ upper: 0 });
        const equal = rule.globalNormal(0, 1, 1);
        expect(equal.consumerRisk).toEqual(dec('.125'));
        expect(equal.producerRisk).toEqual(dec('.125'));
        expect(rule.globalNormal(0, 1, '1e-10').consumerRisk).toEqual(dec('.000000000015915494'));
        const resistor = DCCConformity.guarded({ lower: '1499.8', upper: '1500.2' }, '.02').globalNormal(1500, '.12', '.04');
        expect(fmt(resistor.consumerRisk)).toMatch(/^0\.00987829/);
        expect(fmt(resistor.producerRisk)).toMatch(/^0\.06902651/);
    });

    it('bounds conformance from an empirical interval and keeps capability independent of the guard', () => {
        const rule = DCCConformity.guarded({ lower: -1, upper: 1 }, '.2');
        expect(rule.measurementCapabilityIndex('.1')).toEqual(dec(5));
        const mc = DCCMonteCarlo.summarize([-1, 0, 1], { probability: '.5' });
        const reading = DCCMonteCarlo.toDSIReal(mc, '\\volt');
        expect(rule.assessIntervalReading(reading, '\\volt').minimumProbability).toEqual(dec('.5'));
        expect(rule.assessInterval(2, 1, 3, '.95').maximumProbability).toEqual(dec(1));
        expect(rule.assessInterval(2, '1.1', 3, '.95').maximumProbability).toEqual(dec('.05'));
        expect(() => new DCCConformity({ upper: 1 }).measurementCapabilityIndex('.1')).toThrow(DCCMetrologyError);
    });

    it('rejects invalid limits, uncertainties and missing samples', () => {
        expect(() => new DCCConformity({})).toThrow(DCCMetrologyError);
        expect(() => DCCConformity.guarded({ lower: -1, upper: 1 }, 2)).toThrow(DCCMetrologyError);
        const rule = new DCCConformity({ upper: 1 });
        expect(() => rule.assessSamples(0, [])).toThrow(DCCMetrologyError);
        expect(() => rule.globalNormal(0, -1, 1)).toThrow(DCCMetrologyError);
        expect(() => rule.assessNormal(0, -1)).toThrow(DCCMetrologyError);
    });
});
