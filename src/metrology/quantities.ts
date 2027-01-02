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

import { checkTrials, type DCCSimulationLimits } from './limits.js';
import {
    SIPrefix,
    Units,
    decimal,
    exponentOf,
    integer,
    mantissaOf,
    metrologicalValue,
    unitById,
    type DecimalNumber,
    type MetrologicalValue,
    type SIPrefixExponent,
    type StandardUnitId,
    type Uncertainty,
} from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import type { DSIHybrid } from '../dsi/hybrid.js';
import {
    multiplyDecimal,
    scaleDecimalByPowerOfTen,
    toDecimalNumber,
    type DecimalInput,
} from '../dsi/number.js';
import type { AnyDSIQuantity } from '../dsi/quantity.js';
import { DSIReal, type DSIRealMetadata } from '../dsi/real.js';
import { DSIExpandedMU, DSIStandardMU } from '../dsi/uncertainty.js';
import type { DSIUnitInput } from '../dsi/unit.js';

// ---------------------------------------------------------------------------
// Exact BigInt Integer Square Root & Bessel-Corrected Sample Statistics
// ---------------------------------------------------------------------------

/**
 * Computes $\lfloor \sqrt{n} \rfloor$ for $n \ge 0$ using pure arbitrary-precision `bigint` Newton-Raphson iteration.
 */
export function bigintSqrtFloor(n: bigint): bigint {
    if (n < 0n) {
        throw new DSIError('ERR_DSI_NUMBER_SYNTAX', 'Square root of negative integer is undefined.');
    }
    if (n < 2n) {
        return n;
    }
    // Initial overestimate via bit length: 2^ceil(bits / 2)
    const bitLen = n.toString(2).length;
    let x    = 1n << BigInt((bitLen + 1) >> 1);
    let next = (x + n / x) >> 1n;
    while (next < x) {
        x    = next;
        next = (x + n / x) >> 1n;
    }
    return x;
}

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
    if (denominator <= 0n) {
        throw new DSIError('ERR_DSI_NUMBER_SYNTAX', 'Denominator must be positive.');
    }
    const sign = numerator < 0n ? -1n : 1n;
    const absN = numerator < 0n ? -numerator : numerator;
    const q    = absN / denominator;
    const rem  = absN % denominator;
    return sign * (rem * 2n >= denominator ? q + 1n : q);
}

export interface ExactSampleStatistics {
    readonly count:            number;
    readonly degreesOfFreedom: number;
    readonly mean:             DecimalNumber;
    /** Bessel-corrected sample standard deviation $s = \sqrt{\frac{1}{n-1}\sum (x_i - \bar{x})^2}$. */
    readonly sampleStdDev:     DecimalNumber;
    /** Type A standard uncertainty of the mean $u(\bar{x}) = s / \sqrt{n}$. */
    readonly stdErrorOfMean:   DecimalNumber;
}

/**
 * Computes exact sample mean, Bessel-corrected sample standard deviation $s$, and Type A standard
 * uncertainty of the mean $s/\sqrt{n}$ for $n \ge 2$ decimal observations using **pure `bigint` arithmetic**
 * (zero binary floating-point operations), rounded half-up to `decimalPlaces` fractional digits.
 */
export function computeExactSampleStatistics(
    samples: readonly DecimalInput[],
    decimalPlaces = 6,
    limits?: DCCSimulationLimits,
): ExactSampleStatistics {
    return computeSampleStatisticsWithTrace(samples, decimalPlaces, limits).result;
}

/** Integer grid and exact fractions before rounding a Type A evaluation. */
export function computeSampleStatisticsWithTrace(
    samples: readonly DecimalInput[], decimalPlaces = 6, limits?: DCCSimulationLimits,
): {
    readonly result: ExactSampleStatistics;
    readonly gridExponent: number;
    readonly sum: bigint;
    readonly squaredResidualNumerator: bigint;
    readonly varianceDenominator: bigint;
    readonly varianceOfMeanDenominator: bigint;
} {
    checkTrials(samples.length, limits);
    if (samples.length < 2) {
        throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'At least 2 observations are required to compute sample standard deviation.');
    }
    if (!Number.isSafeInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > 50) {
        throw new DSIError('ERR_DSI_NUMBER_SYNTAX', 'decimalPlaces must be an integer between 0 and 50.');
    }

    const parsed = samples.map(toDecimalNumber);
    let minExp   = 0;
    for (const d of parsed) {
        const e = exponentOf(d);
        if (e < minExp) {
            minExp = e;
        }
    }

    // Align all observations to integer grid 10^minExp
    const scaled = parsed.map(d => mantissaOf(d) * (10n ** BigInt(exponentOf(d) - minExp)));
    const nBig   = BigInt(scaled.length);

    let sum = 0n;
    for (const x of scaled) {
        sum += x;
    }

    // Notice: (x_i - sum/n) = (n * x_i - sum) / n
    // Therefore sum((x_i - mean)^2) = sum((n * x_i - sum)^2) / n^2 — completely division-free!
    let sumSqNum = 0n;
    for (const x of scaled) {
        const diff = nBig * x - sum;
        sumSqNum  += diff * diff;
    }

    // Target grid is 10^(-decimalPlaces); shift factor relative to 10^minExp is 10^(decimalPlaces + minExp)
    // To round sqrt half-up, compute floor(sqrt(value * 4 * 10^(2*decimalPlaces))) and round last bit:
    // Let S = decimalPlaces + minExp.
    // Mean = round( (sum * 10^decimalPlaces) / (n * 10^(-minExp)) )
    const targetScale = 10n ** BigInt(decimalPlaces);
    const inputScale  = 10n ** BigInt(-minExp); // minExp <= 0, so -minExp >= 0

    const meanScaled = divRoundHalfUp(sum * targetScale, nBig * inputScale);

    // Sample variance V_s = sumSqNum / (n^2 * (n - 1) * inputScale^2)
    // Multiply by (2 * targetScale)^2 = 4 * targetScale^2 inside integer sqrt for half-up rounding:
    const varDenSample = nBig * nBig * (nBig - 1n) * inputScale * inputScale;
    const varDenMean   = varDenSample * nBig;
    const fourTargetSq = 4n * targetScale * targetScale;

    // Extra guard digits inside integer division before sqrt so integer floor introduces zero rounding bias
    const guardSq        = 10n ** 16n;
    const radicandSample = (sumSqNum * fourTargetSq * guardSq) / varDenSample;
    const radicandMean   = (sumSqNum * fourTargetSq * guardSq) / varDenMean;

    const twiceGuard     = 2n * (10n ** 8n);
    const stdDevScaled   = (bigintSqrtFloor(radicandSample) + (10n ** 8n)) / twiceGuard;
    const stdErrScaled   = (bigintSqrtFloor(radicandMean)   + (10n ** 8n)) / twiceGuard;

    const toDec = (m: bigint): DecimalNumber =>
        decimalPlaces === 0 ? integer(m) : decimal(m, -decimalPlaces);

    const result = Object.freeze({
        count:            samples.length,
        degreesOfFreedom: samples.length - 1,
        mean:             toDec(meanScaled),
        sampleStdDev:     toDec(stdDevScaled),
        stdErrorOfMean:   toDec(stdErrScaled),
    });
    return Object.freeze({ result, gridExponent: minExp, sum, squaredResidualNumerator: sumSqNum,
        varianceDenominator: varDenSample, varianceOfMeanDenominator: varDenMean });
}

export interface SamplesToDSIRealOptions extends DSIRealMetadata {
    /** Fractional digits for mean and uncertainty (default: `6`). */
    readonly decimalPlaces?:            number | undefined;
    /** Use $s/\sqrt{n}$ (Type A standard error of the mean, default `true`) or $s$ (`false`). */
    readonly useStandardErrorOfMean?:   boolean | undefined;
    /** Optional coverage factor $k \ge 1$; if provided, emits `DSIExpandedMU` ($U = k \cdot u$) instead of `DSIStandardMU`. */
    readonly coverageFactor?:           DecimalInput | undefined;
    /** Coverage probability (e.g. `"0.95"`) when `coverageFactor` is provided. */
    readonly coverageProbability?:      DecimalInput | undefined;
    /** Statistical distribution name (default: `"normal"`). */
    readonly distribution?:             string | undefined;
}

/**
 * Evaluates a series of repeated observations into a GUM Type A PTB D-SI v2.3.0 {@link DSIReal}
 * with exact `bigint` arithmetic (`degreesOfFreedom = n - 1`).
 */
export function samplesToDSIReal(
    samples: readonly DecimalInput[],
    unit: DSIUnitInput,
    options?: SamplesToDSIRealOptions,
): DSIReal {
    const stats = computeExactSampleStatistics(samples, options?.decimalPlaces ?? 6);
    const stdU  = (options?.useStandardErrorOfMean ?? true) ? stats.stdErrorOfMean : stats.sampleStdDev;
    const dist  = options?.distribution ?? 'normal';

    const unc = options?.coverageFactor !== undefined
        ? new DSIExpandedMU({
              valueExpandedMU:     multiplyDecimal(stdU, toDecimalNumber(options.coverageFactor)),
              coverageFactor:      options.coverageFactor,
              coverageProbability: options.coverageProbability,
              distribution:        dist,
              degreesOfFreedom:    stats.degreesOfFreedom,
          })
        : new DSIStandardMU({
              valueStandardMU:  stdU,
              distribution:     dist,
              degreesOfFreedom: stats.degreesOfFreedom,
          });

    return new DSIReal({
        value:            stats.mean,
        unit,
        uniqueId:         options?.uniqueId,
        label:            options?.label,
        quantityKind:     options?.quantityKind,
        unitPid:          options?.unitPid,
        significantDigit: options?.significantDigit,
        dateTime:         options?.dateTime,
        uncertainty:      unc,
    });
}

// ---------------------------------------------------------------------------
// Ergonomic Typed SI & Eichrecht Constructors and Unit Extractors
// ---------------------------------------------------------------------------

export interface TypedReadingOptions {
    readonly prefix?:      SIPrefixExponent | undefined;
    readonly uncertainty?: Uncertainty | undefined;
}

function makeReading(
    unitId: StandardUnitId,
    value: DecimalInput,
    options?: TypedReadingOptions,
    defaultPrefix: SIPrefixExponent = SIPrefix.None,
): MetrologicalValue {
    return metrologicalValue({
        value:       toDecimalNumber(value),
        unit:        unitById(unitId),
        prefix:      options?.prefix ?? defaultPrefix,
        uncertainty: options?.uncertainty,
    });
}

export const volts               = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Volt, value, options);
export const amperes             = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Ampere, value, options);
export const watts               = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Watt, value, options);
export const wattHours           = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.WattHour, value, options);
export const kilowattHours       = (value: DecimalInput, options?: Omit<TypedReadingOptions, 'prefix'>): MetrologicalValue =>
    makeReading(Units.WattHour, value, { ...options, prefix: SIPrefix.Kilo });
export const voltAmperes         = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.VoltAmpere, value, options);
export const voltAmperesReactive = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.VoltAmpereReactive, value, options);
export const ohms                = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Ohm, value, options);
export const hertz               = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Hertz, value, options);
export const celsius             = (value: DecimalInput, options?: Omit<TypedReadingOptions, 'prefix'>): MetrologicalValue =>
    makeReading(Units.DegreeCelsius, value, { ...options, prefix: SIPrefix.None });
export const kelvin              = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Kelvin, value, options);
export const kilograms           = (value: DecimalInput, options?: Omit<TypedReadingOptions, 'prefix'>): MetrologicalValue =>
    makeReading(Units.Gram, value, { ...options, prefix: SIPrefix.Kilo });
export const meters              = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Meter, value, options);
export const seconds             = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Second, value, options);
export const joules              = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Joule, value, options);
export const coulombs            = (value: DecimalInput, options?: TypedReadingOptions): MetrologicalValue => makeReading(Units.Coulomb, value, options);

function extractScaledDecimal(
    quantity: DSIReal | DSIHybrid<AnyDSIQuantity>,
    targetUnitId: StandardUnitId,
    targetPrefix: number = SIPrefix.None,
): DecimalNumber | undefined {
    const targetRef = unitById(targetUnitId);

    const mv = quantity.kind === 'real'
        ? quantity.tryToMetrologicalValue({ allowStandardUncertaintyFallback: true })
        : quantity.tryGetMetrologicalValue(targetRef);

    if (mv?.unit.kind !== 'named') {
        return undefined;
    }

    if (mv.unit.unit.id === targetUnitId) {
        if (mv.affine && mv.prefix !== targetPrefix) {
            return undefined;
        }
        return scaleDecimalByPowerOfTen(mv.value, mv.prefix - targetPrefix);
    }

    // Physical cross-unit conversions in exact BigInt arithmetic:
    // J -> Wh (1 Wh = 3600 J): divide by 3600 when exact or to 9 decimal places
    if (mv.unit.unit.id === Units.Joule && targetUnitId === Units.WattHour) {
        const joulesBase = scaleDecimalByPowerOfTen(mv.value, mv.prefix - targetPrefix);
        return divideExactOrRounded(joulesBase, 3600n, 9);
    }
    if (mv.unit.unit.id === Units.WattHour && targetUnitId === Units.Joule) {
        const whScaled = scaleDecimalByPowerOfTen(mv.value, mv.prefix - targetPrefix);
        return multiplyDecimal(whScaled, integer(3600n));
    }
    if (mv.unit.unit.id === Units.Coulomb && targetUnitId === Units.AmpereHour) {
        const cBase = scaleDecimalByPowerOfTen(mv.value, mv.prefix - targetPrefix);
        return divideExactOrRounded(cBase, 3600n, 9);
    }
    if (mv.unit.unit.id === Units.AmpereHour && targetUnitId === Units.Coulomb) {
        const ahScaled = scaleDecimalByPowerOfTen(mv.value, mv.prefix - targetPrefix);
        return multiplyDecimal(ahScaled, integer(3600n));
    }
    if (mv.unit.unit.id === Units.Tonne && targetUnitId === Units.Gram) {
        return scaleDecimalByPowerOfTen(mv.value, mv.prefix + 6 - targetPrefix);
    }

    return undefined;
}

function divideExactOrRounded(num: DecimalNumber, divisor: bigint, maxExtraDecimals: number): DecimalNumber {
    let m   = mantissaOf(num);
    let exp = exponentOf(num);
    let extra = 0;

    while (m % divisor !== 0n && extra < maxExtraDecimals) {
        m     *= 10n;
        exp   -= 1;
        extra += 1;
    }

    const q = m % divisor === 0n ? m / divisor : divRoundHalfUp(m, divisor);
    return exp === 0 ? integer(q) : decimal(q, exp);
}

export const tryToVolts               = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Volt, SIPrefix.None);
export const tryToAmperes             = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Ampere, SIPrefix.None);
export const tryToWatts               = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Watt, SIPrefix.None);
export const tryToWattHours           = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.WattHour, SIPrefix.None);
export const tryToKilowattHours       = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.WattHour, SIPrefix.Kilo);
export const tryToVoltAmperes         = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.VoltAmpere, SIPrefix.None);
export const tryToVoltAmperesReactive = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.VoltAmpereReactive, SIPrefix.None);
export const tryToOhms                = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Ohm, SIPrefix.None);
export const tryToHertz               = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Hertz, SIPrefix.None);
export const tryToCelsius             = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.DegreeCelsius, SIPrefix.None);
export const tryToKelvin              = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Kelvin, SIPrefix.None);
export const tryToKilograms           = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Gram, SIPrefix.Kilo);
export const tryToMeters              = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Meter, SIPrefix.None);
export const tryToSeconds             = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Second, SIPrefix.None);
export const tryToJoules              = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Joule, SIPrefix.None);
export const tryToCoulombs            = (q: DSIReal | DSIHybrid<AnyDSIQuantity>): DecimalNumber | undefined => extractScaledDecimal(q, Units.Coulomb, SIPrefix.None);
