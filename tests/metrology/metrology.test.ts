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

import {
    METROLOGICAL_VALUE_TAG,
    SIPrefix,
    Units,
    decode,
    equalsExact,
    formatDecimal,
    metrologicalValue,
    parseDecimal,
    uncertainty,
    unitById,
    walk,
    type DecimalNumber,
} from '@vanaheimr/metrological-cbor';
import { describe, expect, it } from 'vitest';
import {
    DCCData,
    DCCIdentification,
    DCCItem,
    DCCMeasurementResult,
    DCCQuantity,
    DCCResult,
    DCCSoftware,
    DigitalCalibrationCertificate,
    amperes,
    celsius,
    computeExactSampleStatistics,
    decodeCertificateProjectionFromMcbor,
    decodeDSIRealFromMcbor,
    encodeCertificateProjectionToMcbor,
    encodeDSIRealToMcbor,
    formatDSIDecimal,
    formatDSIRealAsMcborText,
    joules,
    kilograms,
    kilowattHours,
    metrologicalToDSIUnitString,
    ohms,
    parseDSIRealFromMcborText,
    projectCertificateToJson,
    samplesToDSIReal,
    serializeXml,
    toDSIHybridWithCoherentSI,
    toDSIReal,
    toDSIRealElement,
    toDSIRealListXmlList,
    tryParseDSIRealToMetrologicalValue,
    tryToAmperes,
    tryToCelsius,
    tryToCoulombs,
    tryToJoules,
    tryToKilograms,
    tryToKilowattHours,
    tryToMetrologicalValues,
    tryToOhms,
    tryToVolts,
    tryToWattHours,
    tryToWatts,
    volts,
    wattHours,
    watts,
} from '../../src/index.js';

function expectDecimalText(val: DecimalNumber | undefined): string | undefined {
    return val !== undefined ? formatDecimal(val) : undefined;
}

describe('MetrologicalCBOR <-> PTB DCC v3.4.0 / D-SI v2.3.0 integration layer', () => {

    it('converts MetrologicalValues to DSIReal, XML, CBOR Tag 44252, and canonical text losslessly', () => {
        const reading = volts('800.00', {
            uncertainty: uncertainty({
                magnitude:           parseDecimal('0.12'),
                coverageFactor:      parseDecimal('2'),
                coverageProbability: parseDecimal('0.95'),
                distribution:        'normal',
            }),
        });

        expect(metrologicalToDSIUnitString(reading)).toBe('\\volt');

        const dsiReal = toDSIReal(reading, {
            uniqueId: 'u_dc_800v',
            label:    'DC Output Voltage',
        });
        expect(formatDSIDecimal(dsiReal.value)).toBe('800.00');
        expect(dsiReal.unit.text).toBe('\\volt');

        // XML element roundtrip
        const xmlText = serializeXml(toDSIRealElement(reading));
        const backMv  = tryParseDSIRealToMetrologicalValue(xmlText);
        expect(backMv).toBeDefined();
        if (backMv?.uncertainty !== undefined && reading.uncertainty !== undefined) {
            expect(equalsExact(backMv.value, reading.value)).toBe(true);
            expect(equalsExact(backMv.uncertainty.magnitude, reading.uncertainty.magnitude)).toBe(true);
        }

        // CBOR Tag 44252 roundtrip
        const cborBytes = encodeDSIRealToMcbor(dsiReal);
        const rawCbor   = decode(cborBytes);
        expect(rawCbor.type).toBe('tag');
        if (rawCbor.type === 'tag') {
            expect(rawCbor.tag).toBe(BigInt(METROLOGICAL_VALUE_TAG));
        }

        const fromCbor = decodeDSIRealFromMcbor(cborBytes, { label: 'FromCBOR' });
        expect(equalsExact(fromCbor.value, dsiReal.value)).toBe(true);
        expect(fromCbor.unit.text).toBe('\\volt');

        // Canonical mCBOR text roundtrip
        const text    = formatDSIRealAsMcborText(dsiReal);
        const fromTxt = parseDSIRealFromMcborText(text);
        expect(equalsExact(fromTxt.value, dsiReal.value)).toBe(true);
        expect(fromTxt.unit.text).toBe('\\volt');
    });

    it('creates coherent-SI + legal-unit <si:hybrid> pairs for Eichrecht kWh, Wh, MWh, Ah, mAh, t, l, and h', () => {
        // 1.10 kWh +/- 0.02 kWh (k=2) -> [3.96 MJ +/- 0.072 MJ, 1.10 kWh +/- 0.02 kWh]
        const kwhReading = kilowattHours('1.10', {
            uncertainty: uncertainty({
                magnitude:           parseDecimal('0.02'),
                coverageFactor:      parseDecimal('2'),
                coverageProbability: parseDecimal('0.95'),
                distribution:        'normal',
            }),
        });

        const hybridKwh = toDSIHybridWithCoherentSI(kwhReading, { label: 'TransferredEnergy' });
        expect(hybridKwh.representations).toHaveLength(2);
        expect(hybridKwh.areRealsPhysicallyConsistent()).toBe(true);
        expect(hybridKwh.representations[0]?.unit.text).toBe('\\mega\\joule');
        expect(expectDecimalText(hybridKwh.representations[0]?.value)).toBe('3.96');
        expect(hybridKwh.representations[1]?.unit.text).toBe('\\kilo\\watt\\hour');
        expect(expectDecimalText(hybridKwh.representations[1]?.value)).toBe('1.10');

        // Cross-unit exact extraction on DSIHybrid & DSIReal
        expect(expectDecimalText(tryToKilowattHours(hybridKwh))).toBe('1.10');
        expect(expectDecimalText(tryToWattHours(hybridKwh))).toBe('1100');
        expect(expectDecimalText(tryToJoules(hybridKwh))).toBe('3960000');
        expect(expectDecimalText(tryToKilowattHours(toDSIReal(joules('3600000'))))).toBe('1.000');

        // 500 Wh -> [1800000 J, 500 Wh]
        const hybridWh = toDSIHybridWithCoherentSI(wattHours('500'));
        expect(hybridWh.representations[0]?.unit.text).toBe('\\joule');
        expect(expectDecimalText(hybridWh.representations[0]?.value)).toBe('1800000');

        // 12.5 MWh -> [45.0 GJ, 12.5 MWh]
        const mwhReading = metrologicalValue({
            value:  parseDecimal('12.5'),
            unit:   unitById(Units.WattHour),
            prefix: SIPrefix.Mega,
        });
        const hybridMwh = toDSIHybridWithCoherentSI(mwhReading);
        expect(hybridMwh.representations[0]?.unit.text).toBe('\\giga\\joule');
        expect(expectDecimalText(hybridMwh.representations[0]?.value)).toBe('45.0');

        // 2500 mAh -> [9000 C, 2500 mAh]
        const mahReading = metrologicalValue({
            value:  parseDecimal('2500'),
            unit:   unitById(Units.AmpereHour),
            prefix: SIPrefix.Milli,
        });
        const hybridMah = toDSIHybridWithCoherentSI(mahReading);
        expect(hybridMah.representations[0]?.unit.text).toBe('\\coulomb');
        expect(expectDecimalText(tryToCoulombs(hybridMah))).toBe('9000');

        // 2.5 t -> [2500.0 kg, 2.5 t]
        const tonneReading = metrologicalValue({
            value: parseDecimal('2.5'),
            unit:  unitById(Units.Tonne),
        });
        const hybridTonne = toDSIHybridWithCoherentSI(tonneReading);
        expect(hybridTonne.representations[0]?.unit.text).toBe('\\kilogram');
        expect(expectDecimalText(tryToKilograms(hybridTonne))).toBe('2500.0');

        // 50 l -> [0.050 m³, 50 l]
        const litreReading = metrologicalValue({
            value: parseDecimal('50'),
            unit:  unitById(Units.Litre),
        });
        const hybridLitre = toDSIHybridWithCoherentSI(litreReading);
        expect(hybridLitre.representations[0]?.unit.text).toBe('\\metre\\tothe{3}');
        expect(expectDecimalText(hybridLitre.representations[0]?.value)).toBe('0.050');

        // 1.5 h -> [5400.0 s, 1.5 h]
        const hourReading = metrologicalValue({
            value: parseDecimal('1.5'),
            unit:  unitById(Units.Hour),
        });
        const hybridHour = toDSIHybridWithCoherentSI(hourReading);
        expect(hybridHour.representations[0]?.unit.text).toBe('\\second');
        expect(expectDecimalText(hybridHour.representations[0]?.value)).toBe('5400.0');
    });

    it('packs and expands <si:realListXMLList> from MetrologicalValue arrays and extracts typed SI units', () => {
        const list = toDSIRealListXmlList([
            amperes('100.0'),
            amperes('250.0'),
            amperes('500.0'),
        ]);
        expect(list.units).toHaveLength(1);
        expect(list.units[0]?.text).toBe('\\ampere');

        const expanded = tryToMetrologicalValues(list);
        expect(expanded).toHaveLength(3);
        expect(expectDecimalText(expanded?.[1]?.value)).toBe('250.0');

        expect(expectDecimalText(tryToVolts(toDSIReal(volts('400.0'))))).toBe('400.0');
        expect(expectDecimalText(tryToAmperes(toDSIReal(amperes('125', { prefix: SIPrefix.Milli }))))).toBe('0.125');
        expect(expectDecimalText(tryToWatts(toDSIReal(watts('350', { prefix: SIPrefix.Kilo }))))).toBe('350000');
        expect(expectDecimalText(tryToOhms(toDSIReal(ohms('2.5', { prefix: SIPrefix.Milli }))))).toBe('0.0025');
        expect(expectDecimalText(tryToCelsius(toDSIReal(celsius('23.4'))))).toBe('23.4');
        expect(expectDecimalText(tryToKilograms(toDSIReal(kilograms('12.5'))))).toBe('12.5');
    });

    it('computes exact BigInt GUM Type A sample statistics and metrological compatibility without binary floats', () => {
        const stats = computeExactSampleStatistics(['10.0', '12.0', '14.0'], 6);
        expect(stats.count).toBe(3);
        expect(stats.degreesOfFreedom).toBe(2);
        expect(formatDecimal(stats.mean)).toBe('12.000000');
        expect(formatDecimal(stats.sampleStdDev)).toBe('2.000000');
        // 2 / sqrt(3) = 1.1547005... -> rounded half-up to 6 decimals = 1.154701
        expect(formatDecimal(stats.stdErrorOfMean)).toBe('1.154701');

        const repeatedReal = samplesToDSIReal(
            ['800.00', '800.02', '799.98', '800.00'],
            '\\volt',
            {
                decimalPlaces:       4,
                coverageFactor:      '2',
                coverageProbability: '0.95',
                label:               'Type A Repeated Voltage',
            },
        );
        expect(formatDecimal(repeatedReal.value)).toBe('800.0000');
        expect(repeatedReal.uncertainty?.kind).toBe('expandedMU');

        // GUM metrological compatibility check against live reading
        const compatibleLive = volts('800.01', {
            uncertainty: uncertainty({ magnitude: parseDecimal('0.01') }),
        });
        const incompatibleLive = volts('801.50', {
            uncertainty: uncertainty({ magnitude: parseDecimal('0.01') }),
        });
        expect(repeatedReal.isCompatibleWith(compatibleLive)).toBe(true);
        expect(repeatedReal.isCompatibleWith(incompatibleLive)).toBe(false);
    });

    it('projects a DigitalCalibrationCertificate to JSON and mCBOR Tag 44252 using schema-aware reading detection', () => {
        const cert = new DigitalCalibrationCertificate({
            administrativeData: {
                dccSoftware:           [new DCCSoftware({ name: '@vanaheimr/dcc', release: '0.1.0' })],
                coreData:              {
                    countryCodeISO3166_1:      'DE',
                    usedLangCodeISO639_1:      ['en'],
                    mandatoryLangCodeISO639_1: ['en'],
                    uniqueIdentifier:          '1 h', // Intentionally looks like a reading to verify schema-aware predicate!
                    beginPerformanceDate:      '2026-12-19',
                    endPerformanceDate:        '2026-12-19',
                    performanceLocation:       'laboratory',
                },
                items:                 [
                    new DCCItem({
                        name:            'DC Meter',
                        identifications: [new DCCIdentification({ issuer: 'manufacturer', value: 'SN-1' })],
                    }),
                ],
                calibrationLaboratory: { contact: { name: 'Lab', location: { city: 'Jena' } } },
                respPersons:           [{ person: { name: 'Tester' } }],
                customer:              { name: 'Customer', location: { city: 'Berlin' } },
            },
            measurementResults: [
                new DCCMeasurementResult({
                    name:    'DC Calibration',
                    results: [
                        new DCCResult({
                            name: 'Energy & Voltage',
                            data: new DCCData([
                                new DCCQuantity({
                                    id:      'q_energy',
                                    name:    '1 h', // Prose name that must NOT become Tag 44252!
                                    refType: 'eichrecht_energy',
                                    value:   toDSIHybridWithCoherentSI(kilowattHours('20.000')),
                                }),
                                new DCCQuantity({
                                    id:      'q_sweep',
                                    name:    'Voltage Points',
                                    value:   toDSIRealListXmlList([volts('400.0'), volts('800.0')]),
                                }),
                            ]),
                        }),
                    ],
                }),
            ],
        });

        expect(cert.validate().isValid).toBe(true);

        const jsonProj = projectCertificateToJson(cert);
        expect(jsonProj.uniqueIdentifier).toBe('1 h');
        expect(jsonProj.quantities).toHaveLength(2);
        expect(jsonProj.quantities[0]?.readings).toEqual(['72.000 MJ', '20.000 kWh']);
        expect(jsonProj.quantities[1]?.readings).toEqual(['400.0 V', '800.0 V']);

        const mcborBytes = encodeCertificateProjectionToMcbor(cert);
        const rawRoot    = decode(mcborBytes);

        // Count actual CBOR Tag 44252 nodes inside the encoded document:
        // 1 (q_energy.reading) + 2 (q_energy.readings) + 2 (q_sweep.readings) = 5 tags;
        // uniqueIdentifier="1 h" and name="1 h" MUST stay plain CBOR text strings!
        let tagCount = 0;
        walk(rawRoot, node => {
            if (node.type === 'tag' && node.tag === BigInt(METROLOGICAL_VALUE_TAG)) {
                tagCount++;
            }
        });
        expect(tagCount).toBe(5);

        const decodedProj = decodeCertificateProjectionFromMcbor(mcborBytes);
        expect(decodedProj).toEqual(jsonProj);
    });

});
