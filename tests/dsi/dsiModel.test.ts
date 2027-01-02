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
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    SIPrefix,
    Units,
    formatDecimal,
    formatMetrologicalValue,
    integer,
    metrologicalValue,
    parseMetrologicalValue,
    uncertainty,
    unitById,
} from '@vanaheimr/metrological-cbor';
import {
    DCCSchema,
    DSIComplex,
    DSIComplexList,
    DSIComplexListXmlList,
    DSIConstant,
    DSICorrelations,
    DSICovarianceMatrix,
    DSICoverageIntervalMU,
    DSIDependenciesMU,
    DSIExpandedMU,
    DSIHybrid,
    DSIList,
    DSIQuantity,
    DSIQuantityKindPid,
    DSIReal,
    decodeDccReading,
    encodeDccReading,
    isDSINegativeZero,
    formatDSIDecimal,
    absDecimal,
    multiplyDecimal,
    multiplyPreservingScale,
    parseDSIDecimal,
    encodeDSIRealToMcbor,
    DSIRealInterval,
    DSIRealIntervalXmlList,
    DSIRealList,
    DSIRealListXmlList,
    DSIRegionMU,
    DSIStandardMU,
    DSIUnit,
    DSIUnitPid,
    childElement,
    covarianceComponent,
    createXmlDocument,
    createXmlElement,
    descendantElements,
    elementText,
    parseXml,
    qname,
    textElement,
    type AnyDSIQuantity,
    type XmlElement,
} from '../../src/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const minimalXml = readFileSync(resolve(root, 'tests', 'assets', 'minimal_v3.4.0.xml'), 'utf8');

describe('D-SI negative zero', () => {
    it('retains the sign and every shared decimal scale without altering tag 44252', () => {
        for (let scale = 0; scale <= 28; scale++) {
            const token = scale === 0 ? '-0' : '-0.' + '0'.repeat(scale);
            const real = new DSIReal({ value: token, unit: '\\volt' });
            const bytes = encodeDccReading(real);
            const copy = decodeDccReading(bytes);
            expect(isDSINegativeZero(real.value)).toBe(true);
            expect(formatDSIDecimal(copy.value)).toBe(token);
            expect(formatDSIDecimal(absDecimal(real.value))).toBe(token.slice(1));
            expect(encodeDccReading(copy)).toEqual(bytes);
            expect(encodeDccReading(new DSIReal({ value: token.slice(1), unit: '\\volt' }))).not.toEqual(bytes);
            expect(() => encodeDSIRealToMcbor(real)).toThrow();
        }
        expect(formatDSIDecimal(new DSIReal({ value: -0, unit: '\\volt' }).value)).toBe('-0');
    });

    it('retains the sign and scale through unit factors', () => {
        const zero = parseDSIDecimal('-0.00');
        expect(formatDSIDecimal(parseDSIDecimal('-0e2'))).toBe('-0');
        expect(formatDSIDecimal(multiplyDecimal(zero, parseDSIDecimal('3.6')))).toBe('-0.000');
        expect(formatDSIDecimal(multiplyPreservingScale(zero, parseDSIDecimal('3.6')))).toBe('-0.00');
        expect(formatDSIDecimal(multiplyDecimal(zero, parseDSIDecimal('-1')))).toBe('0.00');
    });

    it('rejects alternate encodings and values outside the signed-zero profile', () => {
        const bytes = encodeDccReading(new DSIReal({ value: '-0.00', unit: '\\volt' }));
        for (const token of ['+0.00', '-0.01', '-00.0', ' -0.0', '-0e00']) {
            const bad = bytes.slice();
            bad.set(new TextEncoder().encode(token), bytes.length - 5);
            expect(() => decodeDccReading(bad)).toThrow();
        }
        expect(() => encodeDccReading(new DSIReal({ value: '-0.' + '0'.repeat(29), unit: '\\volt' }))).toThrow();
    });
});

describe('PTB D-SI v2.3.0 domain model (src/dsi/)', () => {
    it('writes shared real-list metadata once and preserves row overrides', () => {
        const input = parseXml('<realList xmlns="https://ptb.de/si">' +
            '<listQuantityTypeQUDT>voltage</listQuantityTypeQUDT><listUnit>\\volt</listUnit>' +
            '<listUnitPidSIDF>V</listUnitPidSIDF><listSignificantDigit>4</listSignificantDigit>' +
            '<real><value>1.200</value></real>' +
            '<real><value>2.00</value><unitPidQUDT>other</unitPidQUDT><significantDigit>3</significantDigit></real>' +
            '</realList>');
        const list = DSIRealList.parse(input.root);
        expect(list.items[0]?.quantityKind).toEqual(list.listQuantityKind);
        expect(list.items[0]?.significantDigit).toBe(4);
        const xml = list.toXml();
        const si = DCCSchema.SI_NAMESPACE_URI;
        expect(descendantElements(xml, si, 'quantityTypeQUDT')).toHaveLength(0);
        expect(descendantElements(xml, si, 'unitPidSIDF')).toHaveLength(0);
        expect(descendantElements(xml, si, 'unitPidQUDT').map(elementText)).toEqual(['other']);
        expect(descendantElements(xml, si, 'significantDigit').map(elementText)).toEqual(['3']);
    });

    it('keeps the common complex uncertainty on the list and the override on its row', () => {
        const cell = (value: string): string => '<covariance><value>' + value + '</value><unit>\\volt\\tothe{2}</unit></covariance>';
        const region = (factor: string): string => '<ellipsoidalRegionMU><covarianceMatrix>' +
            '<column>' + cell('1') + cell('0') + '</column><column>' + cell('0') + cell('1') + '</column>' +
            '</covarianceMatrix><coverageFactor>' + factor + '</coverageFactor>' +
            '<coverageProbability>0.95</coverageProbability></ellipsoidalRegionMU>';
        const input = parseXml('<complexList xmlns="https://ptb.de/si"><listUnit>\\volt</listUnit>' +
            '<listMeasurementUncertaintyBivariate>' + region('2') + '</listMeasurementUncertaintyBivariate>' +
            '<complex><valueReal>1</valueReal><valueImag>0</valueImag></complex>' +
            '<complex><valueReal>2</valueReal><valueImag>1</valueImag>' +
            '<measurementUncertaintyBivariate>' + region('3') + '</measurementUncertaintyBivariate></complex></complexList>');
        const list = DSIComplexList.parse(input.root);
        expect(list.items[0]?.bivariateUncertainty).toBe(list.listBivariateUncertainty);
        expect(descendantElements(list.toXml(), DCCSchema.SI_NAMESPACE_URI, 'coverageFactor').map(elementText))
            .toEqual(['2', '3']);
    });

    it('keeps both constant uncertainty fields and their original scales', () => {
        const input = parseXml('<constant xmlns="https://ptb.de/si"><value>1.200</value><unit>\\volt</unit>' +
            '<uncertainty>0.00500</uncertainty><valueStandardMU>0.0040</valueStandardMU></constant>');
        const output = DSIConstant.parse(input.root).toXml();
        expect(descendantElements(output, DCCSchema.SI_NAMESPACE_URI, 'uncertainty').map(elementText)).toEqual(['0.00500']);
        expect(descendantElements(output, DCCSchema.SI_NAMESPACE_URI, 'valueStandardMU').map(elementText)).toEqual(['0.0040']);
    });

    it('distinguishes the historic row wrapper from a direct expandedUnc', () => {
        const xml = '<realList xmlns="https://ptb.de/si"><listUnit>\\volt</listUnit><listsignificantDigit>4</listsignificantDigit>' +
            '<real><value>1.200</value><measurementUncertaintyUnivaraite><standardMU><valueStandardMU>0.050</valueStandardMU>' +
            '</standardMU></measurementUncertaintyUnivaraite></real></realList>';
        const list = DSIRealList.parse(parseXml(xml).root);
        expect(list.legacyDigit).toBe(true);
        expect(list.items[0]?.legacyRowWrapper).toBe(true);
        expect(descendantElements(list.toXml(), DCCSchema.SI_NAMESPACE_URI, 'measurementUncertaintyUnivaraite')).toHaveLength(1);
    });

    it('rejects a historic region without a covariance matrix', () => {
        const input = parseXml('<complex xmlns="https://ptb.de/si"><valueReal>1</valueReal><valueImag>0</valueImag>' +
            '<unit>\\volt</unit><rectangularRegion><coverageFactor>2</coverageFactor>' +
            '<coverageProbability>0.95</coverageProbability></rectangularRegion></complex>');
        expect(DSIComplex.tryParse(input.root)).toBeUndefined();
    });

    it('preserves deprecated scalar uncertainty and its decimal scale', () => {
        const input = parseXml('<real xmlns="https://ptb.de/si"><value>10</value><unit>\\volt</unit>' +
            '<expandedUnc><uncertainty>0.100</uncertainty><coverageFactor>2</coverageFactor>' +
            '<coverageProbability>0.95</coverageProbability></expandedUnc></real>');
        const real = DSIReal.parse(input.root);
        expect(real.uncertainty).toMatchObject({ kind: 'expandedMU', legacy: true });
        const values = descendantElements(real.toXml(), DCCSchema.SI_NAMESPACE_URI, 'uncertainty');
        expect(values.map(elementText)).toEqual(['0.100']);
    });

    it('broadcasts each interval column independently and rejects partial columns', () => {
        const xml = '<realListXMLList xmlns="https://ptb.de/si">' +
            '<valueXMLList>1 2 3</valueXMLList><unitXMLList>\\volt</unitXMLList>' +
            '<measurementUncertaintyUnivariateXMLList><coverageIntervalMUXMLList>' +
            '<valueStandardMUXMLList>0.100</valueStandardMUXMLList>' +
            '<intervalMinXMLList>0.9 1.9 2.9</intervalMinXMLList><intervalMaxXMLList>1.1 2.1 3.1</intervalMaxXMLList>' +
            '<coverageProbabilityXMLList>0.95</coverageProbabilityXMLList><distributionXMLList>normal</distributionXMLList>' +
            '<distrParameter1XMLList>0.01 0.020 0.03</distrParameter1XMLList><distrParameter2XMLList>0.400</distrParameter2XMLList>' +
            '<degreesOfFreedomXMLList>10 INF 12</degreesOfFreedomXMLList>' +
            '</coverageIntervalMUXMLList></measurementUncertaintyUnivariateXMLList></realListXMLList>';
        const list = DSIRealListXmlList.parse(parseXml(xml).root);
        expect(list.univariateUncertainties).toHaveLength(3);
        expect(list.univariateUncertainties?.[1]).toEqual(new DSICoverageIntervalMU({
            valueStandardMU: '0.100', intervalMin: '1.9', intervalMax: '2.1', coverageProbability: '0.95',
            distribution: 'normal', distributionParameter1: '0.020', distributionParameter2: '0.400', degreesOfFreedom: 'INF',
        }));
        const values = descendantElements(list.toXml(), DCCSchema.SI_NAMESPACE_URI, 'distrParameter1XMLList');
        expect(values.map(elementText)).toEqual(['0.01 0.020 0.03']);
        expect(DSIRealListXmlList.tryParse(parseXml(xml.replace('0.020 0.03', '0.020')).root)).toBeUndefined();
    });

    it('checks the full covariance matrix exactly without changing its entries', () => {
        function matrix(rows: (string | number)[][]): DSICovarianceMatrix {
            return new DSICovarianceMatrix(rows.map(col => col.map(v => covarianceComponent(v, '\\volt\\tothe{2}'))));
        }
        function equicorrelation(x: string): DSICovarianceMatrix {
            return matrix([[1, x, x], [x, 1, x], [x, x, 1]]);
        }
        expect(equicorrelation('-0.4999999999999999999999999999').isPositiveSemidefinite()).toBe(true);
        const singular = equicorrelation('-0.5000');
        const before = singular.toXmlList();
        expect(singular.isPositiveSemidefinite()).toBe(true);
        expect(singular.toXmlList()).toEqual(before);
        expect(equicorrelation('-0.5000000000000000000000000001').isPositiveSemidefinite()).toBe(false);
        expect(matrix([[0, 0, 0], [0, 4, 2], [0, 2, 1]]).isPositiveSemidefinite()).toBe(true);
        expect(matrix([[4, 2, 0], [2, 1, 1], [0, 1, 2]]).isPositiveSemidefinite()).toBe(false);
        expect(matrix([[1, 0], [1, 1]]).isPositiveSemidefinite()).toBe(false);
        expect(matrix([[-1]]).isPositiveSemidefinite()).toBe(false);
        expect(matrix([[0]]).isPositiveSemidefinite()).toBe(true);
    });

    it('requires comparable units for a covariance verdict', () => {
        const v = covarianceComponent(1, '\\volt\\tothe{2}');
        const a = covarianceComponent(1, '\\ampere\\tothe{2}');
        const cross = covarianceComponent(1, '\\volt\\ampere');
        expect(new DSICovarianceMatrix([[v, cross], [cross, a]]).isPositiveSemidefinite()).toBe(true);
        expect(new DSICovarianceMatrix([[v, a], [a, a]]).isPositiveSemidefinite()).toBeUndefined();
    });

    it('normalizes multi-prefix compound units to MetrologicalValue while preserving verbatim XML', () => {
        // \milli\volt\kilo\ohm\tothe{-1} = 10^-3 * (10^3)^-1 V*Ohm^-1 = 10^-6 V*Ohm^-1 (Micro)
        const dsiReal = new DSIReal({
            value:       '25.0',
            unit:        '\\milli\\volt\\kilo\\ohm\\tothe{-1}',
            uncertainty: new DSIStandardMU('0.5'),
        });

        const mv = dsiReal.tryToMetrologicalValue();
        expect(mv).toBeDefined();
        if (mv === undefined) {
            expect.unreachable();
        }
        expect(mv.formatValue()).toBe('25.0');
        expect(mv.prefix).toBe(SIPrefix.Micro);

        const unitEl = childElement(dsiReal.toXml(), DCCSchema.SI_NAMESPACE_URI, 'unit');
        expect(unitEl).toBeDefined();
        if (unitEl === undefined) {
            expect.unreachable();
        }
        expect(elementText(unitEl)).toBe('\\milli\\volt\\kilo\\ohm\\tothe{-1}');
    });

    it('safely scales non-foldable prefixed units (such as 5×10³ m²) instead of emitting wrong \\kilo\\metre\\tothe{2}', () => {
        const areaReading = metrologicalValue({
            value:  integer(5),
            unit:   unitById(Units.SquareMeter),
            prefix: SIPrefix.Kilo, // 5 * 10^3 m^2 = 5000 m^2 (NOT 5 km^2 = 5 * 10^6 m^2!)
        });

        expect(() => DSIUnit.fromMetrological(unitById(Units.SquareMeter), SIPrefix.Kilo)).toThrow();

        const dsiReal = DSIReal.fromMetrologicalValue(areaReading);
        expect(dsiReal.unit.text).toBe('\\metre\\tothe{2}');
        expect(formatDecimal(dsiReal.value)).toBe('5000');

        const roundtripped = dsiReal.toMetrologicalValue();
        expect(roundtripped.compareQuantity(areaReading)).toBe(0);
    });

    it('disambiguates active (W), apparent (VA), and reactive (var) power via DSIQuantityKindPid', () => {
        const activeMv   = parseMetrologicalValue('22.0 kW');
        const apparentMv = parseMetrologicalValue('22.5 kVA');
        const reactiveMv = parseMetrologicalValue('4.7 kvar');

        const activeDsi   = DSIReal.fromMetrologicalValue(activeMv, { quantityKind: DSIQuantityKindPid.QUDTActivePower });
        const apparentDsi = DSIReal.fromMetrologicalValue(apparentMv);
        const reactiveDsi = DSIReal.fromMetrologicalValue(reactiveMv);

        expect(activeDsi.unit.text).toBe('\\kilo\\watt');
        expect(apparentDsi.unit.text).toBe('\\kilo\\volt\\ampere');
        expect(reactiveDsi.unit.text).toBe('\\kilo\\volt\\ampere');

        const parsedActive   = DSIReal.parse(activeDsi.toXml()).toMetrologicalValue();
        const parsedApparent = DSIReal.parse(apparentDsi.toXml()).toMetrologicalValue();
        const parsedReactive = DSIReal.parse(reactiveDsi.toXml()).toMetrologicalValue();

        expect(formatMetrologicalValue(parsedActive)).toBe('22.0 kW');
        expect(formatMetrologicalValue(parsedApparent)).toBe('22.5 kVA');
        expect(formatMetrologicalValue(parsedReactive)).toBe('4.7 kvar');
    });

    it('evaluates DSIRealInterval containment and exact bigint GUM compatibility across SI prefixes', () => {
        const interval = new DSIRealInterval({
            lowerBound:          '207.0',
            upperBound:          '253.0',
            unit:                '\\volt',
            lowerBoundInclusive: true,
            upperBoundInclusive: false,
            label:               'EN 50160 Grid Voltage Window',
            unitPid:             DSIUnitPid.SIDFVolt,
            quantityKind:        DSIQuantityKindPid.QUDTVoltage,
        });

        expect(interval.contains(parseMetrologicalValue('0.207 kV'))).toBe(true);
        expect(interval.contains(parseMetrologicalValue('230.0 V'))).toBe(true);
        expect(interval.contains(parseMetrologicalValue('0.253 kV'))).toBe(false); // exclusive upper bound

        const certPoint = DSIReal.fromMetrologicalValue(
            parseMetrologicalValue('(800.00 ±0.20) V, k=2, p=0.95'),
        );
        expect(certPoint.isCompatibleWith(parseMetrologicalValue('0.80015 kV'))).toBe(true);
        expect(certPoint.isCompatibleWith(parseMetrologicalValue('0.80020 kV'))).toBe(true); // exact boundary!
        expect(certPoint.isCompatibleWith(parseMetrologicalValue('0.80021 kV'))).toBe(false);

        // Also test combined standard uncertainties with non-terminating decimal k_cert = 3 (u_cert = 0.30 / 3 = 0.10 V)
        const certK3 = DSIReal.fromMetrologicalValue(
            metrologicalValue({
                value:       integer(100),
                unit:        unitById(Units.Volt),
                uncertainty: uncertainty({ magnitude: integer(3), coverageFactor: integer(3) }), // u_c = 1 V
            }),
        );
        const liveWithU = metrologicalValue({
            value:       integer(102),
            unit:        unitById(Units.Volt),
            uncertainty: uncertainty({ magnitude: integer(1) }), // u_l = 1 V -> combined k=2 * sqrt(1^2 + 1^2) = 2*sqrt(2) ≈ 2.828 V >= 2 V
        });
        expect(certK3.isCompatibleWith(liveWithU)).toBe(true);
    });

    it('verifies physical consistency of DSIHybrid (MJ ⇄ kWh) and detects tampered representations', () => {
        const validHybrid = DSIHybrid.fromReals(
            new DSIReal({ value: '180.000', unit: '\\mega\\joule' }),
            new DSIReal({ value: '50.000', unit: '\\kilo\\watt\\hour' }),
        );
        const tamperedHybrid = DSIHybrid.fromReals(
            new DSIReal({ value: '181.000', unit: '\\mega\\joule' }),
            new DSIReal({ value: '50.000', unit: '\\kilo\\watt\\hour' }),
        );

        expect(validHybrid.areRealsPhysicallyConsistent()).toBe(true);
        expect(tamperedHybrid.areRealsPhysicallyConsistent()).toBe(false);
        const extractedWh = validHybrid.tryGetMetrologicalValue(Units.WattHour);
        expect(extractedWh).toBeDefined();
        if (extractedWh === undefined) {
            expect.unreachable();
        }
        expect(formatMetrologicalValue(extractedWh)).toBe('50.000 kWh');
    });

    it('round-trips every D-SI v2.3.0 quantity & list type via XML and passes full offline DCC v3.4.0 XSD validation', () => {
        const inputRefVoltage = new DSIReal({
            value:            '800.000',
            unit:             '\\volt',
            uniqueId:         'q_u_ref',
            label:            'Reference Voltage',
            quantityKind:     DSIQuantityKindPid.QUDTVoltage,
            unitPid:          DSIUnitPid.SIDFVolt,
            significantDigit: -3,
            uncertainty:      new DSIStandardMU({
                valueStandardMU:  '0.020',
                distribution:     'normal',
                degreesOfFreedom: 50,
                correlations:     new DSICorrelations(['0.25'], ['q_i_ref']),
            }),
        });

        const dependentPower = new DSIReal({
            value:        '240.00',
            unit:         '\\kilo\\watt',
            uniqueId:     'q_p_dc',
            label:        'Combined DC Power',
            quantityKind: DSIQuantityKindPid.QUDTActivePower,
            uncertainty:  new DSIDependenciesMU({
                inputQuantityIds:          ['q_u_ref', 'q_i_ref'],
                valueContributionsMU:      ['0.06', '0.08'],
                valueStandardMU:           '0.10',
                labels:                    ['VoltageContribution', 'CurrentContribution'],
                effectiveDegreesOfFreedom: 42,
            }),
        });

        const asymmetricTemp = new DSIReal({
            value:       '23.0',
            unit:        '\\degreecelsius',
            label:       'Ambient Temperature',
            uncertainty: new DSICoverageIntervalMU({
                valueStandardMU:     '0.3',
                intervalMin:         '22.4',
                intervalMax:         '23.7',
                coverageProbability: '0.95',
                distribution:        'rectangular',
            }),
        });

        const operatingInterval = new DSIRealInterval({
            lowerBound:          '150.0',
            upperBound:          '1000.0',
            unit:                '\\volt',
            lowerBoundInclusive: true,
            upperBoundInclusive: true,
            label:               'Certified DC Voltage Range',
            unitPid:             DSIUnitPid.SIDFVolt,
        });

        const intervalList = new DSIRealIntervalXmlList({
            lowerBounds: ['150.0', '200.0'],
            upperBounds: ['500.0', '1000.0'],
            units:       ['\\volt'],
            labels:      ['LowBand', 'HighBand'],
        });
        expect(intervalList.expandToIntervals()).toHaveLength(2);

        const elementaryCharge = new DSIConstant({
            value:           '1.602176634e-19',
            unit:            '\\coulomb',
            label:           'Elementary charge e',
            valueStandardMU: '0',
        });

        const hybridEnergy = DSIHybrid.fromReals(
            new DSIReal({ value: '180.000', unit: '\\mega\\joule', quantityKind: DSIQuantityKindPid.QUDTEnergy }),
            new DSIReal({ value: '50.000', unit: '\\kilo\\watt\\hour', quantityKind: DSIQuantityKindPid.QUDTEnergy }),
        );

        const cov2x2 = new DSICovarianceMatrix([
            [covarianceComponent('0.0004', '\\ohm\\tothe{2}'), covarianceComponent('0.0001', '\\ohm\\tothe{2}')],
            [covarianceComponent('0.0001', '\\ohm\\tothe{2}'), covarianceComponent('0.0009', '\\ohm\\tothe{2}')],
        ]);

        const acImpedance = DSIComplex.fromCartesian({
            valueReal:            '0.120',
            valueImag:            '0.045',
            unit:                 '\\ohm',
            label:                'AC Loop Impedance Z',
            componentUniqueIds:   ['z_re', 'z_im'],
            unitPid:              DSIUnitPid.SIDFOhm,
            bivariateUncertainty: new DSIRegionMU({
                regionKind:          'ellipsoidal',
                covarianceMatrix:    cov2x2,
                coverageFactor:      2,
                coverageProbability: '0.95',
                distribution:        'normal',
            }),
        });

        const acPhasorList = DSIComplexListXmlList.fromPolar({
            magnitudes: ['230.1', '229.8', '230.3'],
            phases:     ['0.0', '-120.0', '120.0'],
            units:      ['\\volt'],
            phaseUnits: ['\\degree'],
            labels:     ['L1', 'L2', 'L3'],
        });
        expect(acPhasorList.expandToComplexes()).toHaveLength(3);

        const currentCurvePoints = [
            parseMetrologicalValue('(50.00 ±0.05) A, k=2, p=0.95, dist=normal'),
            parseMetrologicalValue('(150.00 ±0.10) A, k=2, p=0.95, dist=normal'),
            parseMetrologicalValue('(300.00 ±0.18) A, k=2, p=0.95, dist=normal'),
            parseMetrologicalValue('(500.00 ±0.30) A, k=2, p=0.95, dist=normal'),
        ];
        const currentXmlList = DSIRealListXmlList.fromMetrologicalValues(currentCurvePoints);

        const compositeMatrixList = new DSIList({
            children: [
                new DSIRealList({
                    items:                     [new DSIReal({ value: '50.01', unit: '\\ampere' }), new DSIReal({ value: '150.03', unit: '\\ampere' })],
                    label:                     'DUT Readings',
                    listUnit:                  '\\ampere',
                    listUnivariateUncertainty: new DSIExpandedMU({
                        valueExpandedMU:     '0.05',
                        coverageFactor:      2,
                        coverageProbability: '0.95',
                        distribution:        'normal',
                    }),
                }),
                currentXmlList,
                new DSIComplexList({
                    items:    [acImpedance],
                    label:    'Impedance Vector',
                    listUnit: '\\ohm',
                }),
            ],
            label: 'Composite Calibration Table',
        });

        // Note: si:realIntervalXMLList is a valid D-SI element (e.g. inside si:hybrid), whereas dcc:quantityType primitiveQuantityGroup
        // allows si:real, si:realInterval, si:hybrid, si:complex, si:constant, si:realListXMLList, si:complexListXMLList, and si:list.
        const hybridIntervals = new DSIHybrid([intervalList]);

        const allQuantities: AnyDSIQuantity[] = [
            inputRefVoltage,
            dependentPower,
            asymmetricTemp,
            operatingInterval,
            elementaryCharge,
            hybridEnergy,
            hybridIntervals,
            acImpedance,
            acPhasorList,
            currentXmlList,
            compositeMatrixList,
        ];

        const dccNs = DCCSchema.NAMESPACE_URI;
        const dccQuantityElements: XmlElement[] = [];

        allQuantities.forEach((qty, idx) => {
            const xml          = qty.toXml();
            const roundtripped = DSIQuantity.parse(xml);
            expect(roundtripped.elementName.localName).toBe(qty.elementName.localName);

            dccQuantityElements.push(
                createXmlElement(qname(dccNs, 'quantity', 'dcc'), {
                    children: [
                        createXmlElement(qname(dccNs, 'name', 'dcc'), {
                            children: [textElement(dccNs, 'content', 'dcc', `Quantity_${String(idx + 1)}`)],
                        }),
                        roundtripped.toXml(),
                    ],
                }),
            );
        });

        // Verify 4-point calibration curve round-trips back to byte/representation-identical MetrologicalValues (including trailing zeros!)
        const parsedCurrentList = DSIRealListXmlList.parse(currentXmlList.toXml());
        const roundtrippedCurve = parsedCurrentList.toMetrologicalValues();
        expect(roundtrippedCurve).toHaveLength(currentCurvePoints.length);
        roundtrippedCurve.forEach((mv, i) => {
            const expectedPt = currentCurvePoints[i];
            expect(expectedPt).toBeDefined();
            if (expectedPt === undefined) {
                expect.unreachable();
            }
            expect(formatMetrologicalValue(mv)).toBe(formatMetrologicalValue(expectedPt));
        });

        // Splice all 11 D-SI v2.3.0 quantity elements into minimal_v3.4.0.xml <dcc:data> and validate against DCC v3.4.0 + D-SI v2.3.0 XSDs!
        const baseDoc = parseXml(minimalXml);
        const replaceDataChildren = (el: XmlElement): XmlElement => {
            if (el.name.namespaceUri === dccNs && el.name.localName === 'data') {
                return createXmlElement(el.name, {
                    attributes:            el.attributes,
                    namespaceDeclarations: el.namespaceDeclarations,
                    children:              dccQuantityElements,
                });
            }
            return createXmlElement(el.name, {
                attributes:            el.attributes,
                namespaceDeclarations: el.namespaceDeclarations,
                children:              el.children.map(c => (c.kind === 'element' ? replaceDataChildren(c) : c)),
            });
        };

        const fullDoc = createXmlDocument(replaceDataChildren(baseDoc.root), { declaration: baseDoc.declaration });
        expect(descendantElements(fullDoc.root, dccNs, 'quantity')).toHaveLength(allQuantities.length);

        const validation = DCCSchema.validate(fullDoc);
        expect(validation.errors).toEqual([]);
        expect(validation.isValid).toBe(true);
    });
});
