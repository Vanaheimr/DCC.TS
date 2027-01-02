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
import {
    compareDecimal, formatDecimal, parseDecimal, parseMetrologicalValue as read, type DecimalNumber,
} from '@vanaheimr/metrological-cbor';
import {
    DCCCalibrationCurve as Curve, DCCCalibrationPoint as Point, DCCMetrologyError, DSIReal, DSIRealList,
    DSIRealListXmlList, DSIError, parseXml, serializeXml,
} from '../../src/index.js';

function equal(actual: DecimalNumber, expected: string): void {
    expect(compareDecimal(actual, parseDecimal(expected)), formatDecimal(actual)).toBe(0);
}

const refs = ['(100.00 ±0.02) V', '(300.00 ±0.06) V', '(500.00 ±0.08) V']
    .map(s => read(s + ', k=2, p=0.95, dist=normal'));
const dut = ['100.10 V', '300.30 V', '500.10 V'].map(s => read(s));
const curve = Curve.fromMetrologicalVectors(refs, dut);

describe('DCCCalibrationCurve', () => {
    it('uses the indicated axis, returns the live prefix and preserves raw precision', () => {
        const live = read('0.40020 kV');
        const result = curve.evaluate(live);
        expect(result.rawIndicatedReading).toBe(live);
        expect(formatDecimal(result.correctedValue.value)).toBe('0.40000');
        expect(result.correctedValue.prefix).toBe(3);
        equal(result.appliedCorrection, '-0.00020');
        equal(result.estimatedSystematicError, '0.00020');
        equal(result.interpolatedExpandedUncertainty, '0.00007');
        equal(result.combinedExpandedUncertainty, '0.00007');
        expect(result.isExtrapolated).toBe(false);
    });

    it('round-trips both D-SI table representations', () => {
        const structured = (values: typeof refs): DSIRealList => DSIRealList.parse(parseXml(serializeXml(
            new DSIRealList({ items: values.map(v => DSIReal.fromMetrologicalValue(v)) }).toXml(),
        )).root);
        const compact = (values: typeof refs): DSIRealListXmlList => DSIRealListXmlList.parse(parseXml(serializeXml(
            DSIRealListXmlList.fromMetrologicalValues(values).toXml(),
        )).root);
        for (const table of [structured, compact]) {
            const result = Curve.fromDSIRealLists(table(refs), table(dut)).evaluate(read('(200.20 ±0.03) V, k=2'));
            equal(result.correctedValue.value, '200');
            equal(result.combinedExpandedUncertainty, '0.05');
            expect(result.correctedValue.uncertainty?.distribution).toBe('normal');
        }
    });

    it('uses standard uncertainties for unlike k and combines independent contributions', () => {
        const readings = [read('1 A'), read('3 A')];
        const mixed = Curve.fromMetrologicalVectors([read('(1 ±0.03) A, k=3'), read('(3 ±0.06) A, k=2')], readings);
        equal(mixed.evaluate(read('2 A')).combinedExpandedUncertainty, '0.04');
        const compact = DSIRealListXmlList.fromMetrologicalValues([read('(1 ±0.03) A, k=3'), read('(3 ±0.06) A, k=2')]);
        const xml = serializeXml(compact.toXml());
        expect(xml).toContain('>NaN</si:coverageProbabilityXMLList>');
        const parsed = DSIRealListXmlList.parse(parseXml(xml).root);
        const restored = Curve.fromDSIRealLists(parsed, DSIRealListXmlList.fromMetrologicalValues(readings));
        equal(restored.evaluate(read('2 A')).combinedExpandedUncertainty, '0.04');
        const paired = Curve.fromMetrologicalVectors([read('(1 ±0.03) A'), read('(3 ±0.03) A')],
            [read('(1 ±40) mA'), read('(3 ±0.04) A')]);
        equal(paired.evaluate(read('2 A')).combinedExpandedUncertainty, '0.1');
        const k3 = Curve.fromMetrologicalVectors([read('(1 ±0.03) A, k=3'), read('(3 ±0.09) A, k=3')], readings);
        equal(k3.evaluate(read('2 A')).coverageFactor, '3');
        expect(k3.evaluate(read('2 A')).correctedValue.uncertainty?.coverageProbability).toBeUndefined();
    });

    it('sorts paired points after conversion without losing sub-integer differences', () => {
        const large = 9007199254740993n;
        const points = [6n, 3n, 0n, 1n, 4n, 2n, 5n].map(n => new Point(large + n * n, large + n));
        const c = new Curve(curve.unit, 0, points);
        expect(points[0]).toBe(c.points.at(-1));
        equal(c.minimumIndicatedValue, String(large));
        equal(c.maximumIndicatedValue, String(large + 6n));
        for (let i = 0n; i < 6n; i++) {
            const result = c.evaluate(read(`${large + i}.5 V`));
            equal(result.correctedValue.value, `${large + i * i + i}.5`);
            expect(result.correctedValue.uncertainty).toBeUndefined();
        }
    });

    it('retains tiny uncertainties and rounds non-terminating ratios without floating point', () => {
        const tiny = '0.0000000000000000000000000001';
        const c = new Curve(curve.unit, 0, [new Point(0n, 0n, tiny), new Point(1n, 3n, tiny)]);
        const result = c.evaluate(read(`(1 ±${tiny}) V, k=2`));
        expect(formatDecimal(result.correctedValue.value)).toMatch(/^0\.3{33}/);
        expect(formatDecimal(result.combinedExpandedUncertainty)).toMatch(/^0\.0{27}14142135623730950488/);
    });

    it('requires explicit extrapolation and clamps negative extrapolated uncertainty', () => {
        expect(() => curve.evaluate(read('100.09 V'))).toThrow(DCCMetrologyError);
        expect(() => curve.evaluate(read('500.11 V'))).toThrow(DCCMetrologyError);
        const result = curve.evaluate(read('-100.10 V'), true);
        expect(result.isExtrapolated).toBe(true);
        equal(result.correctedValue.value, '-100');
        equal(result.combinedExpandedUncertainty, '0');
    });

    it('rejects invalid vectors, units, factors and limits', () => {
        expect(() => new Point(1, 2, '-0.1')).toThrow(DCCMetrologyError);
        expect(() => new Point(1, 2, 0, 0)).toThrow(DCCMetrologyError);
        expect(() => new Point(0.1, 2)).toThrow();
        expect(() => Curve.fromMetrologicalVectors(refs, [])).toThrow(DSIError);
        expect(() => Curve.fromMetrologicalVectors(refs.slice(1), [read('1 V'), read('1000 mV')])).toThrow(DSIError);
        expect(() => curve.evaluate(read('200 A'))).toThrow(DSIError);
        expect(() => curve.checkConformityAtReading(read('200 V'), { relativeMpePercent: 0 })).toThrow(DCCMetrologyError);
        expect(() => Curve.checkMaximumPermissibleError(read('1 A'), read('1 V'), { relativeMpePercent: 1 })).toThrow(DSIError);
    });

    it('includes equality at the MPE limit and rejects an exhausted guard band', () => {
        const live = read('200.20 V');
        const options = { relativeMpePercent: '0.1' };
        expect(curve.checkConformityAtReading(live, options).isCompliant).toBe(true);
        expect(curve.checkConformityAtReading(live, { ...options, includeExpandedUncertainty: true }).isCompliant).toBe(false);
        const result = Curve.checkMaximumPermissibleError(read('0 mV'), read('(0 ±0.02) V, k=2'),
            { ...options, minimumAbsoluteMpe: '0.01', includeExpandedUncertainty: true });
        equal(result.guardBandedLimit, '-0.01');
        expect(result.isCompliant).toBe(false);
    });
});
