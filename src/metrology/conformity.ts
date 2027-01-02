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

import { compareDecimal, isNegative, mantissaOf, negate, type DecimalNumber } from '@vanaheimr/metrological-cbor';
import {
    DECIMAL_ONE as one, DECIMAL_ZERO as zero, subtractDecimal as sub, toDecimalNumber as dec, type DecimalInput,
} from '../dsi/number.js';
import type { DSIReal } from '../dsi/real.js';
import { toDSIUnit, type DSIUnitInput } from '../dsi/unit.js';
import { boundedSamples, type DCCSimulationLimits } from './limits.js';
import { DCCMetrologyError } from '../errors.js';
import type { DCCMpeConformityResult } from './calibration.js';
import { normal, risks, scale, type Bounds } from './conformityNormal.js';
import { at, divide, places, plus, pow, scaled, value } from './monteCarloMath.js';

/** Inclusive limits in a common unit. Omit one side for a one-sided requirement. */
export interface DCCConformityLimits {
    readonly lower?: DecimalInput | undefined;
    readonly upper?: DecimalInput | undefined;
}

/** Binary decision and posterior probabilities for one measured item. */
export interface DCCConformityResult {
    readonly accepted: boolean;
    readonly conformanceProbability: DecimalNumber;
    readonly nonconformanceProbability: DecimalNumber;
    /** False acceptance probability, applicable only to an accepted item. */
    readonly specificConsumerRisk: DecimalNumber | undefined;
    /** False rejection probability, applicable only to a rejected item. */
    readonly specificProducerRisk: DecimalNumber | undefined;
}

/** Bounds inferred from a coverage interval without assuming a distribution. */
export interface DCCConformanceBounds {
    readonly accepted: boolean;
    readonly minimumProbability: DecimalNumber;
    readonly maximumProbability: DecimalNumber;
}

/** Unconditional probabilities over all items in the process. */
export interface DCCGlobalRisks {
    readonly conformanceProbability: DecimalNumber;
    readonly acceptanceProbability: DecimalNumber;
    readonly consumerRisk: DecimalNumber;
    readonly producerRisk: DecimalNumber;
}

/** Normalized decimal limits on the bounded sides of a rule. */
export interface DCCConformityBounds {
    readonly lower: DecimalNumber | undefined;
    readonly upper: DecimalNumber | undefined;
}

function limits(input: DCCConformityLimits): DCCConformityBounds {
    const lower = input.lower === undefined ? undefined : dec(input.lower);
    const upper = input.upper === undefined ? undefined : dec(input.upper);
    if ((!lower && !upper) || (lower && upper && compareDecimal(lower, upper) > 0)) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected at least one limit and ordered bounds.');
    }
    return Object.freeze({ lower, upper });
}

function contains(x: DecimalNumber, t: DCCConformityBounds): boolean {
    return (!t.lower || compareDecimal(x, t.lower) >= 0) && (!t.upper || compareDecimal(x, t.upper) <= 0);
}

function bounds(t: DCCConformityBounds, n: number, factor = 1n): Bounds {
    const result: Bounds = {};
    if (t.lower) result.lower = scaled(t.lower, n) * factor;
    if (t.upper) result.upper = scaled(t.upper, n) * factor;
    return result;
}

export function probability(x: bigint, total: bigint, digits = 28): DecimalNumber {
    return value(divide(x * pow(digits), total), digits);
}

export function report(accepted: boolean, p: DecimalNumber): DCCConformityResult {
    const q = sub(one, p);
    return {
        accepted, conformanceProbability: p, nonconformanceProbability: q,
        specificConsumerRisk: accepted ? q : undefined, specificProducerRisk: accepted ? undefined : p,
    };
}

// Multiply coordinates by k to avoid rounding u = U/k before standardization.
function gaussian(t: DCCConformityBounds, mean: DecimalNumber, uncertainty: DecimalNumber, k = one): DecimalNumber {
    if (isNegative(uncertainty) || compareDecimal(k, one) < 0) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected U >= 0 and k >= 1.');
    const n = places([mean, uncertainty, t.lower, t.upper]);
    const kPlaces = places([k]);
    const factor = scaled(k, kPlaces);
    return probability(normal(bounds(t, n, factor), scaled(mean, n) * factor,
                              scaled(uncertainty, n) * pow(kPlaces)), scale);
}

/** JCGM 106 binary rule. Tolerance applies to the property and acceptance to the measurement. */
export class DCCConformity {
    readonly tolerance: DCCConformityBounds;
    readonly acceptance: DCCConformityBounds;

    /** Simple acceptance by default. Separate acceptance limits may be asymmetric. */
    constructor(tolerance: DCCConformityLimits, acceptance: DCCConformityLimits = tolerance) {
        this.tolerance = limits(tolerance);
        this.acceptance = limits(acceptance);
        if (!!this.tolerance.lower !== !!this.acceptance.lower || !!this.tolerance.upper !== !!this.acceptance.upper) {
            throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected matching sides of the tolerance and acceptance intervals.');
        }
    }

    /** Positive width narrows acceptance. Negative width widens it (guarded rejection). */
    static guarded(tolerance: DCCConformityLimits, width: DecimalInput): DCCConformity {
        const { lower, upper } = limits(tolerance);
        const w = dec(width);
        return new DCCConformity(tolerance, {
            ...(lower ? { lower: plus(lower, w) } : {}),
            ...(upper ? { upper: sub(upper, w) } : {}),
        });
    }

    /** Measurement capability index under section 7.6 for two-sided limits and positive standard uncertainty. */
    measurementCapabilityIndex(measurementStandardUncertainty: DecimalInput): DecimalNumber {
        const { lower, upper } = this.tolerance;
        const u = dec(measurementStandardUncertainty);
        if (!lower || !upper || mantissaOf(u) <= 0n) {
            throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected two tolerance limits and positive standard uncertainty.');
        }
        const n = places([lower, upper, u]);
        const width = scaled(upper, n) - scaled(lower, n);
        const index = divide(width * pow(28), 4n * scaled(u, n));
        if (index === 0n && width !== 0n) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Capability index below reporting precision.');
        return value(index, 28);
    }

    /** Section 7.5 bounds from containment or disjointness. Partial overlap alone gives no bound. */
    assessInterval(measuredValue: DecimalInput, lower: DecimalInput, upper: DecimalInput,
                   coverageProbability: DecimalInput): DCCConformanceBounds {
        const lo = dec(lower);
        const hi = dec(upper);
        const p = dec(coverageProbability);
        if (compareDecimal(lo, hi) > 0 || mantissaOf(p) <= 0n || compareDecimal(p, one) > 0) {
            throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected ordered interval and coverage probability in (0,1].');
        }
        const t = this.tolerance;
        const contained = contains(lo, t) && contains(hi, t);
        const disjoint = (t.lower !== undefined && compareDecimal(hi, t.lower) < 0) ||
                         (t.upper !== undefined && compareDecimal(lo, t.upper) > 0);
        return {
            accepted: contains(dec(measuredValue), this.acceptance),
            minimumProbability: contained ? p : zero, maximumProbability: disjoint ? sub(one, p) : one,
        };
    }

    /** Assess a D-SI coverageIntervalMU in the stated limit unit without inferring a density. */
    assessIntervalReading(reading: DSIReal, limitUnit: DSIUnitInput): DCCConformanceBounds {
        const mu = reading.uncertainty;
        if (reading.unit.text !== toDSIUnit(limitUnit).text || mu?.kind !== 'coverageIntervalMU' ||
            !mu.coverageProbability || mu.coverageProbability === 'NaN') {
            throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected a matching unit and a coverage interval with known probability.');
        }
        return this.assessInterval(reading.value, mu.intervalMin, mu.intervalMax, mu.coverageProbability);
    }

    /** Use a normal posterior. Its mean defaults to the measured value. Zero uncertainty denotes a point mass. */
    assessNormal(measuredValue: DecimalInput, standardUncertainty: DecimalInput,
                 estimate: DecimalInput = measuredValue): DCCConformityResult {
        return report(contains(dec(measuredValue), this.acceptance),
                      gaussian(this.tolerance, dec(estimate), dec(standardUncertainty)));
    }

    /** Assess a normal D-SI standardMU or expandedMU in the stated limit unit. */
    assessNormalReading(reading: DSIReal, limitUnit: DSIUnitInput): DCCConformityResult {
        if (reading.unit.text !== toDSIUnit(limitUnit).text) throw new DCCMetrologyError('ERR_METROLOGY_UNIT_MISMATCH', 'Reading and limit units differ.');
        const mu = reading.uncertainty;
        if (mu?.kind === 'standardMU' && mu.distribution === 'normal') {
            return this.assessNormal(reading.value, mu.valueStandardMU);
        }
        if (mu?.kind === 'expandedMU' && mu.distribution === 'normal') {
            return report(contains(reading.value, this.acceptance),
                          gaussian(this.tolerance, reading.value, mu.valueExpandedMU, mu.coverageFactor));
        }
        throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected an explicitly normal standardMU or expandedMU.');
    }

    /** Use the error and decision from an MPE check with a normal error model and stated expansion factor. */
    static assessMpeNormal(result: DCCMpeConformityResult, coverageFactor: DecimalInput): DCCConformityResult {
        const limit = result.maximumPermissibleError;
        if (isNegative(limit)) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Negative MPE.');
        return report(result.isCompliant, gaussian({ lower: negate(limit), upper: limit },
                      result.measuredError, result.expandedUncertainty, dec(coverageFactor)));
    }

    /** Use a uniform posterior over the given support, including a point mass for equal bounds. */
    assessRectangular(measuredValue: DecimalInput, minimum: DecimalInput, maximum: DecimalInput): DCCConformityResult {
        const a = dec(minimum);
        const b = dec(maximum);
        const order = compareDecimal(a, b);
        if (order > 0) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Reversed support.');
        if (order === 0) return this.assessNormal(measuredValue, 0, a);
        const { lower, upper } = this.tolerance;
        const lo = lower && compareDecimal(lower, a) > 0 ? lower : a;
        const hi = upper && compareDecimal(upper, b) < 0 ? upper : b;
        const n = places([a, b, lo, hi]);
        const overlap = compareDecimal(hi, lo) > 0 ? scaled(hi, n) - scaled(lo, n) : 0n;
        return report(contains(dec(measuredValue), this.acceptance), probability(overlap, scaled(b, n) - scaled(a, n)));
    }

    /** Equally weighted posterior draws, for example from a nonlinear Monte Carlo model. */
    assessSamples(measuredValue: DecimalInput, samples: Iterable<DecimalInput>, limits?: DCCSimulationLimits): DCCConformityResult {
        let total = 0n;
        let conforming = 0n;
        for (const x of boundedSamples(samples, limits)) {
            total++;
            if (contains(dec(x), this.tolerance)) conforming++;
        }
        if (!total) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected posterior samples.');
        return report(contains(dec(measuredValue), this.acceptance), probability(conforming, total));
    }

    /** Annex A.5 with a normal process and independent additive normal measurement error.
     * Bias is the expected measurement minus the property. Results are rounded to 18 decimal places. */
    globalNormal(mean: DecimalInput, processStandardUncertainty: DecimalInput,
                 measurementStandardUncertainty: DecimalInput, bias: DecimalInput = 0): DCCGlobalRisks {
        const mu = dec(mean);
        const u = dec(processStandardUncertainty);
        const m = dec(measurementStandardUncertainty);
        const b = dec(bias);
        if (isNegative(u) || isNegative(m)) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Negative standard uncertainty.');
        const n = places([mu, u, m, b, this.tolerance.lower, this.tolerance.upper, this.acceptance.lower, this.acceptance.upper]);
        const t = bounds(this.tolerance, n);
        const pc = normal(t, scaled(mu, n), scaled(u, n));
        const [consumer, producer] = risks(t, bounds(this.acceptance, n), scaled(mu, n), scaled(u, n), scaled(m, n), scaled(b, n));
        return {
            conformanceProbability: probability(pc, scale, 18),
            acceptanceProbability: probability(pc + consumer - producer, scale, 18),
            consumerRisk: probability(consumer, scale, 18), producerRisk: probability(producer, scale, 18),
        };
    }

    /** Estimate unconditional probabilities from paired property and measurement draws. */
    globalSamples(pairs: Iterable<readonly DecimalInput[]>, limits?: DCCSimulationLimits): DCCGlobalRisks {
        let total = 0n;
        let conforming = 0n;
        let accepted = 0n;
        let consumer = 0n;
        let producer = 0n;
        for (const pair of boundedSamples(pairs, limits, 1, true)) {
            if (pair.length !== 2) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected property and measurement.');
            const c = contains(dec(at(pair, 0)), this.tolerance);
            const a = contains(dec(at(pair, 1)), this.acceptance);
            total++;
            if (c) conforming++;
            if (a) accepted++;
            if (!c && a) consumer++;
            if (c && !a) producer++;
        }
        if (!total) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected process and measurement pairs.');
        return {
            conformanceProbability: probability(conforming, total), acceptanceProbability: probability(accepted, total),
            consumerRisk: probability(consumer, total), producerRisk: probability(producer, total),
        };
    }
}
