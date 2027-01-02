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
    SIPrefix,
    STANDARD_UNITS,
    decodeMetrologicalValue,
    encodeMetrologicalValue,
    equalsExact,
    decimal,
    integer,
    metrologicalValue,
    sameUnitQuantity,
    uncertainty,
    unitById,
    type DecimalNumber,
    type SIPrefixExponent,
    type StandardUnitId,
} from '@vanaheimr/metrological-cbor';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
    DCCData,
    DCCError,
    DCCIdentification,
    DCCItem,
    DCCMeasurementResult,
    DCCQuantity,
    DCCResult,
    DCCSchema,
    DCCSoftware,
    DSIReal,
    DSIUnit,
    DigitalCalibrationCertificate,
    canFoldDSIPrefix,
    parseXml,
    scaleDecimalByPowerOfTen,
    serializeXml,
    toDSIHybridWithCoherentSI,
    toDSIReal,
} from '../../src/index.js';

const ALL_PREFIXES: readonly SIPrefixExponent[] = [
    SIPrefix.Quecto,
    SIPrefix.Ronto,
    SIPrefix.Yocto,
    SIPrefix.Zepto,
    SIPrefix.Atto,
    SIPrefix.Femto,
    SIPrefix.Pico,
    SIPrefix.Nano,
    SIPrefix.Micro,
    SIPrefix.Milli,
    SIPrefix.Centi,
    SIPrefix.Deci,
    SIPrefix.None,
    SIPrefix.Deca,
    SIPrefix.Hecto,
    SIPrefix.Kilo,
    SIPrefix.Mega,
    SIPrefix.Giga,
    SIPrefix.Tera,
    SIPrefix.Peta,
    SIPrefix.Exa,
    SIPrefix.Zetta,
    SIPrefix.Yotta,
    SIPrefix.Ronna,
    SIPrefix.Quetta,
];

const ALL_STANDARD_UNIT_IDS: readonly StandardUnitId[] = STANDARD_UNITS.map(u => u.id as StandardUnitId);

const exactDecimalArb: fc.Arbitrary<DecimalNumber> = fc.oneof(
    // Arbitrary bigints up to ~25 decimal digits (well beyond IEEE-754 float64!)
    fc.bigInt({ min: -1000000000000000000000000n, max: 1000000000000000000000000n }).map(integer),
    // Arbitrary decimal fractions (strictly negative exponent per mCBOR Clause 3.1, including trailing zeros)
    fc.tuple(
        fc.bigInt({ min: -1000000000000000000000n, max: 1000000000000000000000n }),
        fc.integer({ min: -12, max: -1 }),
    ).map(([m, e]) => decimal(m, e)),
);

const positiveUncertaintyMagnitudeArb: fc.Arbitrary<DecimalNumber> = fc.oneof(
    fc.bigInt({ min: 0n, max: 1000000000000n }).map(integer),
    fc.tuple(
        fc.bigInt({ min: 0n, max: 1000000000000000n }),
        fc.integer({ min: -9, max: -1 }),
    ).map(([m, e]) => decimal(m, e)),
);

function readPositiveIntEnv(name: string, fallback: number): number {
    const raw = typeof process !== 'undefined' ? process.env[name] : undefined;
    if (raw === undefined || raw.trim().length === 0) {
        return fallback;
    }
    const parsed = Number.parseInt(raw.trim(), 10);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function readOptionalSeedEnv(name: string): number | undefined {
    const raw = typeof process !== 'undefined' ? process.env[name] : undefined;
    if (raw === undefined || raw.trim().length === 0) {
        return undefined;
    }
    const parsed = Number.parseInt(raw.trim(), 10);
    return Number.isSafeInteger(parsed) ? parsed : undefined;
}

const FUZZ_RUNS     = readPositiveIntEnv('DCC_FUZZ_RUNS', 200);
const CERT_RUNS     = readPositiveIntEnv('DCC_FUZZ_RUNS', 50) === 200
    ? 50
    : Math.max(50, Math.floor(FUZZ_RUNS / 4));
const PROPERTY_SEED = readOptionalSeedEnv('DCC_PROPERTY_SEED');

function fcParams(numRuns: number): fc.Parameters<unknown> {
    return PROPERTY_SEED !== undefined
        ? { numRuns, seed: PROPERTY_SEED }
        : { numRuns };
}

describe('Property-based roundtrip and fuzz testing (fast-check)', () => {

    it('round-trips arbitrary exact MetrologicalValues across all 50 units through D-SI v2.3.0 XML and CBOR Tag 44252', async () => {
        const readingArb = fc.tuple(
            exactDecimalArb,
            fc.constantFrom(...ALL_STANDARD_UNIT_IDS),
            fc.constantFrom(...ALL_PREFIXES),
            fc.option(
                fc.tuple(
                    positiveUncertaintyMagnitudeArb,
                    fc.constantFrom('1', '2', '3'),
                    fc.constantFrom('0.68', '0.95', '0.99'),
                    fc.constantFrom('normal' as const, 'rectangular' as const, 'triangular' as const),
                ),
                { nil: undefined },
            ),
        );

        await fc.assert(
            fc.property(readingArb, ([val, unitId, rawPrefix, uncSpec]) => {
                const uRef   = unitById(unitId);
                const prefix = uRef.unit.affine ? SIPrefix.None : rawPrefix;
                const unc    = uncSpec !== undefined
                    ? uncertainty({
                          magnitude:           uncSpec[0],
                          coverageFactor:      integer(BigInt(uncSpec[1])),
                          coverageProbability: decimal(BigInt(uncSpec[2].slice(2)), -2),
                          distribution:        uncSpec[3],
                      })
                    : undefined;

                const mv = metrologicalValue({
                    value:       val,
                    unit:        uRef,
                    prefix,
                    uncertainty: unc,
                });

                // 1. MetrologicalValue -> DSIReal -> XML string -> DSIReal
                const dsiReal  = toDSIReal(mv);
                const xml      = serializeXml(dsiReal.toXml());
                const reparsed = DSIReal.parse(parseXml(xml).root);

                expect(equalsExact(reparsed.value, dsiReal.value)).toBe(true);
                expect(reparsed.unit.text).toBe(dsiReal.unit.text);

                // 2. DSIReal -> MetrologicalValue -> CBOR Tag 44252 -> MetrologicalValue
                const backMv    = reparsed.toMetrologicalValue({ allowStandardUncertaintyFallback: true });
                const cborBytes = encodeMetrologicalValue(backMv);
                const cborMv    = decodeMetrologicalValue(cborBytes);

                expect(sameUnitQuantity(cborMv.unit, mv.unit)).toBe(true);

                if (canFoldDSIPrefix(mv.unit)) {
                    expect(cborMv.prefix).toBe(mv.prefix);
                    expect(equalsExact(cborMv.value, mv.value)).toBe(true);
                    if (mv.uncertainty !== undefined && cborMv.uncertainty !== undefined) {
                        expect(equalsExact(cborMv.uncertainty.magnitude, mv.uncertainty.magnitude)).toBe(true);
                    }
                } else {
                    // Exponentiated units (e.g. m², m³) intentionally scale value to prefix 0 instead of folding prefix
                    expect(cborMv.prefix).toBe(SIPrefix.None);
                    expect(equalsExact(cborMv.value, scaleDecimalByPowerOfTen(mv.value, mv.prefix))).toBe(true);
                }
            }),
            fcParams(FUZZ_RUNS),
        );
    });

    it('produces XSD-valid DCC v3.4.0 certificates for arbitrary exact D-SI real and Eichrecht hybrid quantities', async () => {
        const kwhArb = fc.oneof(
            fc.bigInt({ min: 0n, max: 999999999n }).map(integer),
            fc.tuple(
                fc.bigInt({ min: 0n, max: 999999999999n }),
                fc.integer({ min: -6, max: -1 }),
            ).map(([m, e]) => decimal(m, e)),
        ).map(val =>
            metrologicalValue({
                value:  val,
                unit:   unitById(2), // WattHour
                prefix: SIPrefix.Kilo,
            }),
        );

        await fc.assert(
            fc.property(kwhArb, kwhMv => {
                const hybrid = toDSIHybridWithCoherentSI(kwhMv);
                expect(hybrid.areRealsPhysicallyConsistent()).toBe(true);

                const cert = new DigitalCalibrationCertificate({
                    administrativeData: {
                        dccSoftware:           [new DCCSoftware({ name: 'FuzzRunner', release: '1.0.0' })],
                        coreData:              {
                            countryCodeISO3166_1:      'DE',
                            usedLangCodeISO639_1:      ['en'],
                            mandatoryLangCodeISO639_1: ['en'],
                            uniqueIdentifier:          'DCC-FUZZ-01',
                            beginPerformanceDate:      '2026-12-19',
                            endPerformanceDate:        '2026-12-19',
                            performanceLocation:       'laboratory',
                        },
                        items:                 [
                            new DCCItem({
                                name:            'Meter',
                                identifications: [new DCCIdentification({ issuer: 'manufacturer', value: 'SN-FUZZ' })],
                            }),
                        ],
                        calibrationLaboratory: { contact: { name: 'Lab', location: { city: 'Jena' } } },
                        respPersons:           [{ person: { name: 'Signer' } }],
                        customer:              { name: 'Customer', location: { city: 'Berlin' } },
                    },
                    measurementResults: [
                        new DCCMeasurementResult({
                            name:    'Energy Check',
                            results: [
                                new DCCResult({
                                    name: 'Transferred Energy',
                                    data: new DCCData([
                                        new DCCQuantity({
                                            value: hybrid,
                                        }),
                                    ]),
                                }),
                            ],
                        }),
                    ],
                });

                const validation = cert.validate();
                expect(validation.errors).toEqual([]);
                expect(validation.isValid).toBe(true);

                const xmlText  = cert.toXmlString();
                const reparsed = DigitalCalibrationCertificate.parse(xmlText);
                expect(reparsed.toXmlString()).toBe(xmlText);
            }),
            fcParams(CERT_RUNS),
        );
    });

    it('never throws untyped exceptions when fuzzing XML parser, D-SI unit parser, and XSD validator on adversarial strings', async () => {
        const adversarialArb = fc.oneof(
            fc.string({ maxLength: 300 }),
            fc.stringMatching(/^[<>/?!:\\a-zA-Z0-9\s"{}=-]{0,160}$/),
        );

        await fc.assert(
            fc.property(adversarialArb, raw => {
                // 1. XML parser throws only DCCError on malformed input
                try {
                    parseXml(raw);
                } catch (err) {
                    expect(err).toBeInstanceOf(DCCError);
                }

                // 2. DSIUnit parser throws only DCCError on malformed unit strings
                try {
                    new DSIUnit(raw);
                } catch (err) {
                    expect(err).toBeInstanceOf(DCCError);
                }

                // 3. DCCSchema.validate never throws on arbitrary input strings — returns DCCValidationResult
                const res = DCCSchema.validate(raw);
                expect(typeof res.isValid).toBe('boolean');
                expect(Array.isArray(res.errors)).toBe(true);
            }),
            fcParams(FUZZ_RUNS),
        );
    });

});
