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

import { formatDecimal, parseDecimal } from '@vanaheimr/metrological-cbor';
import { describe, expect, it } from 'vitest';
import {
    DSIComplex,
    DSIComplexList,
    DSIComplexListXmlList,
    DSIConstant,
    DSICorrelations,
    DSICovarianceMatrix,
    DSICoverageIntervalMU,
    DSIDependenciesMU,
    DSIList,
    DSIMultiDependenciesMU,
    DSIQuantity,
    DSIQuantityKindPid,
    DSIReal,
    DSIRealInterval,
    DSIRealIntervalXmlList,
    DSIRealList,
    DSIRealListXmlList,
    DSIRegionMU,
    DSIStandardMU,
    DSIUnitPid,
    coulombs,
    covarianceComponent,
    hertz,
    kelvin,
    meters,
    metrologicalToDSIUnit,
    seconds,
    toDSIReal,
    tryParseDSIRealToMetrologicalValue,
    tryToCoulombs,
    tryToHertz,
    tryToKelvin,
    tryToMeters,
    tryToSeconds,
    tryToVoltAmperes,
    tryToVoltAmperesReactive,
    voltAmperes,
    voltAmperesReactive,
} from '../../src/index.js';

describe('Extended PTB D-SI v2.3.0 & Metrology coverage', () => {

    it('round-trips DSIConstant with full GUM metadata and MetrologicalValue conversion', () => {
        const cBasic = new DSIConstant({
            value:            '9192631770',
            unit:             '\\hertz',
            uniqueId:         'const_cs133',
            label:            'Caesium-133 hyperfine transition frequency',
            unitPid:          DSIUnitPid.SIDFHertz,
            significantDigit: 0,
            dateTime:         '2026-12-19T00:00:00Z',
            valueStandardMU:  '0',
            distribution:     'normal',
            degreesOfFreedom: '100',
        });

        const fullConst = new DSIConstant({
            value:                  cBasic.value,
            unit:                   cBasic.unit,
            uniqueId:               cBasic.uniqueId,
            label:                  cBasic.label,
            unitPid:                cBasic.unitPid,
            quantityKind:           new DSIQuantityKindPid('SIDF', 'https://si-digital-framework.org/quantities/FRQN'),
            significantDigit:       0,
            dateTime:               '2026-12-19T00:00:00Z',
            valueStandardMU:        '0.001',
            distribution:           'student-t',
            distributionParameter1: '0',
            distributionParameter2: '1',
            degreesOfFreedom:       'INF',
            correlations:           new DSICorrelations(['NaN', '-0.5'], ['id_a', 'id_b']),
        });

        const reparsed = DSIConstant.parse(fullConst.toXml());
        expect(reparsed.uniqueId).toBe('const_cs133');
        expect(reparsed.degreesOfFreedom).toBe('INF');
        expect(reparsed.correlations?.values[0]).toBe('NaN');

        const backMv = cBasic.tryToMetrologicalValue();
        expect(backMv).toBeDefined();
        expect(formatDecimal(backMv?.value ?? parseDecimal('0'))).toBe('9192631770');
        expect(tryParseDSIRealToMetrologicalValue(cBasic)).toBeDefined();
    });

    it('round-trips polar DSIComplex, Cartesian DSIComplexListXmlList, and bivariate/multivariate dependencies', () => {
        const bivDeps = new DSIMultiDependenciesMU([
            new DSIDependenciesMU({
                inputQuantityIds:          ['in_1', 'in_2'],
                valueContributionsMU:      ['0.02', '0.0'],
                labels:                    ['MagContrib1', 'MagContrib2'],
                effectiveDegreesOfFreedom: '50',
            }),
            new DSIDependenciesMU({
                inputQuantityIds:          ['in_1', 'in_2'],
                valueContributionsMU:      ['0.0', '0.05'],
                labels:                    ['PhaseContrib1', 'PhaseContrib2'],
                effectiveDegreesOfFreedom: '50',
            }),
        ]);

        const polarComplex = DSIComplex.fromPolar({
            valueMagnitude:       '230.0',
            valuePhase:           '0.5236',
            unit:                 '\\volt',
            unitPhase:            '\\radian',
            componentUniqueIds:   ['phasor_u1_mag', 'phasor_u1_ph'],
            label:                'Phase Voltage U1',
            quantityKind:         DSIQuantityKindPid.QUDTVoltage,
            unitPid:              DSIUnitPid.SIDFVolt,
            unitPhasePid:         new DSIUnitPid('SIDF', 'https://si-digital-framework.org/SI/units/radian'),
            dateTime:             '2026-12-19T10:00:00Z',
            bivariateUncertainty: bivDeps,
        });

        const parsedPolar = DSIComplex.parse(polarComplex.toXml());
        expect(parsedPolar.form).toBe('polar');
        expect(parsedPolar.bivariateUncertainty?.kind).toBe('multiDependenciesMU');

        const cov2x2 = new DSICovarianceMatrix([
            [covarianceComponent('0.01', '\\ohm\\tothe{2}'), covarianceComponent('0.002', '\\ohm\\tothe{2}')],
            [covarianceComponent('0.002', '\\ohm\\tothe{2}'), covarianceComponent('0.04', '\\ohm\\tothe{2}')],
        ]);
        const rectRegion = new DSIRegionMU({
            regionKind:          'rectangular',
            covarianceMatrix:    cov2x2,
            coverageFactor:      '2',
            coverageProbability: '0.95',
            distribution:        'rectangular',
            degreesOfFreedom:    '25',
        });

        const cartXmlList = DSIComplexListXmlList.fromCartesian({
            realValues:           ['10.0', '20.0'],
            imagValues:           ['-1.5', '2.5'],
            units:                ['\\ohm'],
            labels:               ['Z1', 'Z2'],
            quantityKinds:        [new DSIQuantityKindPid('QUDT', 'http://qudt.org/vocab/quantitykind/Impedance')],
            unitPids:             [DSIUnitPid.SIDFOhm],
            dateTimes:            ['2026-12-19T10:00:00Z'],
            bivariateUncertainty: rectRegion,
        });

        const parsedCartList = DSIComplexListXmlList.parse(cartXmlList.toXml());
        expect(parsedCartList.expandToComplexes()).toHaveLength(2);
        expect(parsedCartList.bivariateUncertainty?.kind).toBe('regionMU');
    });

    it('round-trips DSIRealListXmlList, DSIRealIntervalXmlList, DSIRealList, DSIComplexList, and nested DSIList', () => {
        const cov2 = new DSICovarianceMatrix([
            [covarianceComponent('0.01', '\\volt\\tothe{2}'), covarianceComponent('0.001', '\\volt\\tothe{2}')],
            [covarianceComponent('0.001', '\\volt\\tothe{2}'), covarianceComponent('0.01', '\\volt\\tothe{2}')],
        ]);

        const realXmlList = new DSIRealListXmlList({
            values:                  ['100.0', '200.0'],
            units:                   ['\\volt'],
            uniqueIds:               ['v_1', 'v_2'],
            labels:                  ['Point1', 'Point2'],
            quantityKinds:           [DSIQuantityKindPid.QUDTVoltage],
            unitPids:                [DSIUnitPid.SIDFVolt],
            significantDigits:       [-1],
            dateTimes:               ['2026-12-19T11:00:00Z'],
            univariateUncertainties: [
                new DSICoverageIntervalMU({
                    valueStandardMU:     '0.05',
                    intervalMin:         '99.9',
                    intervalMax:         '100.1',
                    coverageProbability: '0.95',
                    distribution:        'triangular',
                }),
            ],
            multivariateUncertainty: new DSIRegionMU({
                regionKind:          'ellipsoidal',
                covarianceMatrix:    cov2,
                coverageFactor:      '2',
                coverageProbability: '0.95',
            }),
        });

        const parsedRealXmlList = DSIRealListXmlList.parse(realXmlList.toXml());
        expect(parsedRealXmlList.expandToReals()).toHaveLength(2);

        const exclusiveIntervals = new DSIRealIntervalXmlList({
            lowerBounds:          ['0.0', '10.0'],
            upperBounds:          ['10.0', '20.0'],
            units:                ['\\ampere'],
            lowerBoundsInclusive: false,
            upperBoundsInclusive: false,
            unitPids:             [DSIUnitPid.SIDFAmpere],
            quantityKinds:        [DSIQuantityKindPid.QUDTElectricCurrent],
            dateTimes:            ['2026-12-19T11:05:00Z'],
        });
        const parsedIntervals = DSIRealIntervalXmlList.parse(exclusiveIntervals.toXml());
        expect(parsedIntervals.lowerBoundsInclusive).toBe(false);
        expect(parsedIntervals.upperBoundsInclusive).toBe(false);

        const singleExcl = new DSIRealInterval({
            lowerBound:          '1.0',
            upperBound:          '5.0',
            unit:                '\\metre',
            lowerBoundInclusive: false,
            upperBoundInclusive: true,
            dateTime:            '2026-12-19T11:06:00Z',
        });
        expect(DSIRealInterval.parse(singleExcl.toXml()).lowerBoundInclusive).toBe(false);

        const realList = new DSIRealList({
            items: [
                new DSIReal({ value: '1.0', unit: '\\second' }),
                new DSIReal({ value: '2.0', unit: '\\second' }),
            ],
            label:                     'Timings',
            dateTime:                  '2026-12-19T11:10:00Z',
            listUnit:                  '\\second',
            listUnitPid:               DSIUnitPid.SIDFSecond,
            listQuantityKind:          DSIQuantityKindPid.QUDTTime,
            listUnivariateUncertainty: new DSIStandardMU({ valueStandardMU: '0.01', distribution: 'u-shaped' }),
        });

        const complexList = new DSIComplexList({
            items: [
                DSIComplex.fromPolar({
                    valueMagnitude: '10',
                    valuePhase:     '0',
                    unit:           '\\ampere',
                    unitPhase:      '\\radian',
                }),
            ],
            label:            'Current Phasors',
            dateTime:         '2026-12-19T11:15:00Z',
            listUnit:         '\\ampere',
            listUnitPhase:    '\\radian',
            listUnitPid:      DSIUnitPid.SIDFAmpere,
            listQuantityKind: DSIQuantityKindPid.QUDTElectricCurrent,
        });

        const nestedList = new DSIList({
            label:    'Outer Matrix',
            dateTime: '2026-12-19T11:20:00Z',
            children: [
                new DSIList({
                    label:    'Inner Sublist',
                    children: [realList, complexList],
                }),
            ],
        });

        const parsedNested = DSIQuantity.parse(nestedList.toXml());
        expect(parsedNested.kind).toBe('list');
    });

    it('exercises all remaining typed SI constructors and unit extractors', () => {
        const va  = voltAmperes('22000');
        const varQ = voltAmperesReactive('1500');
        const hz  = hertz('50.000');
        const k   = kelvin('296.15');
        const m   = meters('4.50');
        const s   = seconds('180.0');
        const c   = coulombs('3600');

        expect(metrologicalToDSIUnit(va.unit).text).toBe('\\volt\\ampere');

        expect(formatDecimal(tryToVoltAmperes(toDSIReal(va)) ?? parseDecimal('0'))).toBe('22000');
        expect(formatDecimal(tryToVoltAmperesReactive(toDSIReal(varQ)) ?? parseDecimal('0'))).toBe('1500');
        expect(formatDecimal(tryToHertz(toDSIReal(hz)) ?? parseDecimal('0'))).toBe('50.000');
        expect(formatDecimal(tryToKelvin(toDSIReal(k)) ?? parseDecimal('0'))).toBe('296.15');
        expect(formatDecimal(tryToMeters(toDSIReal(m)) ?? parseDecimal('0'))).toBe('4.50');
        expect(formatDecimal(tryToSeconds(toDSIReal(s)) ?? parseDecimal('0'))).toBe('180.0');
        expect(formatDecimal(tryToCoulombs(toDSIReal(c)) ?? parseDecimal('0'))).toBe('3600');
    });

});
