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

import { checkTrials } from './limits.js';
import {
    absoluteValue, compareDecimal, decimal, divideDecimal, exponentOf, integer, isNegative,
    isZero, mantissaOf, metrologicalValue, negate, sameUnitQuantity, scaleOf, uncertainty,
    type DecimalNumber, type MetrologicalValue, type UnitRef,
} from '@vanaheimr/metrological-cbor';
import type { DSIRealList, DSIRealListXmlList } from '../dsi/lists.js';
import {
    DECIMAL_ZERO as zero, multiplyDecimal as multiply, scaleDecimalByPowerOfTen as scale,
    subtractDecimal as subtract, toDecimalNumber, type DecimalInput,
} from '../dsi/number.js';
import { DCCMetrologyError, DSIError } from '../errors.js';
import { tryToMetrologicalValues } from './bridge.js';
import { DCCGum, type DCCGumCorrelations } from './gum.js';
import { bigintSqrtFloor } from './quantities.js';

const two = integer(2n);

// Retain input resolution plus 34 guard places for non-terminating quotients and roots.
// Only strip zeros introduced by the calculation, never rewrite an original reading.
function reduced(m: bigint, places: number): DecimalNumber {
    if (m === 0n) return zero;
    while (places > 0 && m % 10n === 0n) {
        m /= 10n;
        places--;
    }
    return places === 0 ? integer(m) : decimal(m, -places);
}

function divide(a: DecimalNumber, b: DecimalNumber): DecimalNumber {
    const places = scaleOf(a) + mantissaOf(absoluteValue(b)).toString().length + 34;
    const result = divideDecimal(a, b, { scale: places, rounding: 'half-even' });
    return reduced(result.mantissa, places);
}

function quadrature(a: DecimalNumber, b: DecimalNumber): DecimalNumber {
    const places = (scaleOf(a) > scaleOf(b) ? scaleOf(a) : scaleOf(b)) + 34;
    const x = mantissaOf(a) * 10n ** BigInt(places + exponentOf(a));
    const y = mantissaOf(b) * 10n ** BigInt(places + exponentOf(b));
    const squared = x * x + y * y;
    const root = bigintSqrtFloor(squared);
    // Compare with (root + 1/2)^2. An integral radicand cannot be an exact tie.
    return reduced(squared - root * root > root ? root + 1n : root, places);
}

function positive(value: DecimalInput, label: string): DecimalNumber {
    const number = toDecimalNumber(value);
    if (compareDecimal(number, zero) <= 0) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', `${label} must be positive.`);
    return number;
}

function requireUnit(value: MetrologicalValue, unit: UnitRef, prefix: number): void {
    if (!sameUnitQuantity(value.unit, unit) || (value.affine && value.prefix !== prefix)) {
        throw new DSIError('ERR_DSI_UNIT_UNSUPPORTED', 'Incompatible units in calibration data.');
    }
}

/** Certified point in a common unit and SI prefix. Correction is reference minus indication. */
export class DCCCalibrationPoint {
    readonly referenceValue: DecimalNumber;
    readonly indicatedValue: DecimalNumber;
    readonly expandedUncertainty: DecimalNumber;
    readonly coverageFactor: DecimalNumber;

    constructor(referenceValue: DecimalInput, indicatedValue: DecimalInput,
                expandedUncertainty: DecimalInput = 0n, coverageFactor: DecimalInput = 2n) {
        this.referenceValue = toDecimalNumber(referenceValue);
        this.indicatedValue = toDecimalNumber(indicatedValue);
        this.expandedUncertainty = toDecimalNumber(expandedUncertainty);
        this.coverageFactor = positive(coverageFactor, 'Coverage factor');
        if (isNegative(this.expandedUncertainty)) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Negative calibration uncertainty.');
        Object.freeze(this);
    }

    get correction(): DecimalNumber { return subtract(this.referenceValue, this.indicatedValue); }
    get systematicError(): DecimalNumber { return negate(this.correction); }
    get standardUncertainty(): DecimalNumber { return divide(this.expandedUncertainty, this.coverageFactor); }
}

/** All dimensional results are in the live reading's unit and prefix. */
export interface DCCCalibrationEvaluation {
    readonly rawIndicatedReading: MetrologicalValue;
    readonly correctedValue: MetrologicalValue;
    readonly appliedCorrection: DecimalNumber;
    readonly estimatedSystematicError: DecimalNumber;
    readonly interpolatedExpandedUncertainty: DecimalNumber;
    readonly combinedExpandedUncertainty: DecimalNumber;
    readonly coverageFactor: DecimalNumber;
    readonly isExtrapolated: boolean;
}

/** Interpolation geometry on the curve's input grid and the resulting live reading. */
export interface DCCCalibrationTrace {
    readonly segmentIndex: number;
    readonly offset: DecimalNumber;
    readonly span: DecimalNumber;
    readonly evaluation: DCCCalibrationEvaluation;
}

export interface DCCMpeConformityResult {
    readonly isCompliant: boolean;
    readonly measuredError: DecimalNumber;
    readonly maximumPermissibleError: DecimalNumber;
    readonly expandedUncertainty: DecimalNumber;
    readonly guardBandedLimit: DecimalNumber;
}

export interface DCCMpeOptions {
    /** Percent of the absolute reference value, e.g. "0.1" for 0.1 %. */
    readonly relativeMpePercent: DecimalInput;
    /** Absolute floor in the reference prefix (live prefix for curve evaluation). */
    readonly minimumAbsoluteMpe?: DecimalInput;
    /** Subtract combined expanded uncertainty from the limit. */
    readonly includeExpandedUncertainty?: boolean;
}

function assess(reference: DecimalNumber, error: DecimalNumber, expanded: DecimalNumber,
                options: DCCMpeOptions): DCCMpeConformityResult {
    const percent = positive(options.relativeMpePercent, 'Relative MPE');
    const floor = toDecimalNumber(options.minimumAbsoluteMpe ?? zero);
    if (isNegative(floor)) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Negative absolute MPE.');
    const relative = scale(multiply(absoluteValue(reference), percent), -2);
    const limit = compareDecimal(relative, floor) > 0 ? relative : floor;
    const guarded = options.includeExpandedUncertainty ? subtract(limit, expanded) : limit;
    return {
        isCompliant: compareDecimal(absoluteValue(error), guarded) <= 0,
        measuredError: error, maximumPermissibleError: limit,
        expandedUncertainty: expanded, guardBandedLimit: guarded,
    };
}

function standard(value: MetrologicalValue, prefix: number): DecimalNumber {
    const u = value.uncertainty;
    if (!u) return zero;
    const magnitude = scale(u.magnitude, value.prefix - prefix);
    return u.coverageFactor ? divide(magnitude, u.coverageFactor) : magnitude;
}

function point(reference: MetrologicalValue, indicated: MetrologicalValue, prefix: number,
               defaultK: DecimalNumber = two): DCCCalibrationPoint {
    const a = standard(reference, prefix);
    const b = standard(indicated, prefix);
    let k = defaultK;
    let expanded = zero;
    if (!isZero(a) && !isZero(b)) {
        expanded = multiply(quadrature(a, b), k);
    } else if (!isZero(a) || !isZero(b)) {
        const source = isZero(a) ? indicated : reference;
        const u = source.uncertainty;
        if (u?.coverageFactor) {
            k = u.coverageFactor;
            expanded = scale(u.magnitude, source.prefix - prefix);
        } else {
            expanded = multiply(isZero(a) ? b : a, k);
        }
    }
    return new DCCCalibrationPoint(scale(reference.value, reference.prefix - prefix),
                                   scale(indicated.value, indicated.prefix - prefix), expanded, k);
}

/** Piecewise-linear correction versus indication. Use evaluateCorrelated to include correlations between corrections and the live reading. */
export class DCCCalibrationCurve {
    readonly points: readonly DCCCalibrationPoint[];

    constructor(readonly unit: UnitRef, readonly prefix: number, points: readonly DCCCalibrationPoint[]) {
        checkTrials(points.length);
        if (points.length < 2) throw new DSIError('ERR_DSI_LIST_INVALID', 'At least two calibration points required.');
        // Apply the same unit and prefix constraints as an actual reading.
        metrologicalValue({ value: zero, unit, prefix });
        const sorted = [...points].sort((a, b) => compareDecimal(a.indicatedValue, b.indicatedValue));
        for (const [i, current] of sorted.entries()) {
            const previous = sorted[i - 1];
            if (previous && compareDecimal(previous.indicatedValue, current.indicatedValue) === 0) {
                throw new DSIError('ERR_DSI_LIST_INVALID', 'Duplicate indication after SI prefix conversion.');
            }
        }
        this.points = Object.freeze(sorted);
        Object.freeze(this);
    }

    get minimumIndicatedValue(): DecimalNumber { return this.at(0).indicatedValue; }
    get maximumIndicatedValue(): DecimalNumber { return this.at(this.points.length - 1).indicatedValue; }

    private at(index: number): DCCCalibrationPoint {
        const value = this.points[index];
        if (!value) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Invalid calibration point index.');
        return value;
    }

    /** Pair by position before sorting, normalizing to the first reference's prefix. */
    static fromMetrologicalVectors(reference: readonly MetrologicalValue[],
                                   indicated: readonly MetrologicalValue[]): DCCCalibrationCurve {
        checkTrials(reference.length, undefined, 1, true);
        const first = reference[0];
        if (!first || reference.length !== indicated.length) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Expected equally sized nonempty calibration vectors.');
        }
        const points = reference.map((r, i) => {
            const d = indicated[i];
            if (!d) throw new DSIError('ERR_DSI_LIST_INVALID', 'Missing indicated reading.');
            requireUnit(r, first.unit, first.prefix);
            requireUnit(d, first.unit, first.prefix);
            return point(r, d, first.prefix);
        });
        return new DCCCalibrationCurve(first.unit, first.prefix, points);
    }

    /** Read structured or compact D-SI 2.3.0 tables. */
    static fromDSIRealLists(reference: DSIRealList | DSIRealListXmlList,
                            indicated: DSIRealList | DSIRealListXmlList): DCCCalibrationCurve {
        checkTrials('items' in reference ? reference.items.length : reference.values.length);
        checkTrials('items' in indicated ? indicated.items.length : indicated.values.length);
        const options = { allowStandardUncertaintyFallback: true };
        const a = tryToMetrologicalValues(reference, options);
        const b = tryToMetrologicalValues(indicated, options);
        if (!a || !b) throw new DSIError('ERR_DSI_CONVERSION_FAILED', 'Unrepresentable calibration table.');
        return DCCCalibrationCurve.fromMetrologicalVectors(a, b);
    }

    private segment(x: DecimalNumber): number {
        let lo = 0;
        let hi = this.points.length - 2;
        if (compareDecimal(x, this.at(1).indicatedValue) <= 0) return 0;
        if (compareDecimal(x, this.at(hi).indicatedValue) >= 0) return hi;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (compareDecimal(x, this.at(mid).indicatedValue) < 0) hi = mid - 1;
            else if (compareDecimal(x, this.at(mid + 1).indicatedValue) > 0) lo = mid + 1;
            else return mid;
        }
        return lo;
    }

    /** Interpolate correction and standard uncertainty. Extrapolation requires explicit opt-in. */
    evaluate(live: MetrologicalValue, allowExtrapolation = false): DCCCalibrationEvaluation {
        return this.evaluateCore(live, allowExtrapolation).evaluation;
    }

    /**
     * Propagate correlated point corrections (sorted by indication) followed by the live reading.
     * Indication knots are fixed. At an interior knot use the segment on its right.
     */
    evaluateCorrelated(live: MetrologicalValue, correlations: DCCGumCorrelations,
                       coverageFactor: DecimalInput = two, allowExtrapolation = false): DCCCalibrationEvaluation {
        return this.evaluateCore(live, allowExtrapolation, {
            correlations, k: positive(coverageFactor, 'Coverage factor'),
        }).evaluation;
    }

    private evaluateCore(live: MetrologicalValue, allowExtrapolation: boolean,
                         gum?: { correlations: DCCGumCorrelations; k: DecimalNumber }): DCCCalibrationTrace {
        requireUnit(live, this.unit, this.prefix);
        const x = scale(live.value, live.prefix - this.prefix);
        const outside = compareDecimal(x, this.minimumIndicatedValue) < 0 ||
                        compareDecimal(x, this.maximumIndicatedValue) > 0;
        if (outside && !allowExtrapolation) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Reading outside certified calibration range.');
        let index = this.segment(x);
        if (gum && index + 2 < this.points.length && compareDecimal(x, this.at(index + 1).indicatedValue) === 0) index++;
        const a = this.at(index);
        const b = this.at(index + 1);
        const offset = subtract(x, a.indicatedValue);
        const span = subtract(b.indicatedValue, a.indicatedValue);
        const interpolate = (left: DecimalNumber, right: DecimalNumber): DecimalNumber => {
            const delta = divide(multiply(offset, subtract(right, left)), span);
            return scale(subtract(left, negate(delta)), this.prefix - live.prefix);
        };
        const correction = interpolate(a.correction, b.correction);
        const sameK = compareDecimal(a.coverageFactor, b.coverageFactor) === 0;
        const k = gum?.k ?? (sameK ? a.coverageFactor : two);
        const liveU = standard(live, live.prefix);
        let expanded: DecimalNumber;
        let combined: DecimalNumber;
        if (gum) {
            const inputs = this.points.map(p => scale(p.standardUncertainty, this.prefix - live.prefix));
            const model = DCCGum.fromCorrelations([...inputs, liveU], gum.correlations);
            // y = x + C(x). The live derivative is the slope of the reference chord.
            const weights = this.points.map(() => zero);
            weights[index] = subtract(span, offset);
            weights[index + 1] = offset;
            const rise = subtract(b.referenceValue, a.referenceValue);
            expanded = model.expandedRatio([...weights, zero], k, span);
            combined = model.expandedRatio([...weights, rise], k, span);
        } else {
            let u = interpolate(a.standardUncertainty, b.standardUncertainty);
            expanded = sameK ? interpolate(a.expandedUncertainty, b.expandedUncertainty) : multiply(u, k);
            if (isNegative(expanded)) expanded = u = zero;
            combined = isZero(liveU) ? expanded : multiply(quadrature(u, liveU), k);
        }
        const correctedValue = metrologicalValue({
            value: subtract(live.value, negate(correction)), unit: this.unit, prefix: live.prefix,
            uncertainty: gum || !isZero(combined) || live.uncertainty ? uncertainty({
                magnitude: combined, coverageFactor: k, distribution: gum ? undefined : 'normal',
                coverageProbability: !gum && compareDecimal(k, two) === 0 ? decimal(95n, -2) : undefined,
            }) : undefined,
        });
        const evaluation = {
            rawIndicatedReading: live, correctedValue, appliedCorrection: correction,
            estimatedSystematicError: negate(correction), interpolatedExpandedUncertainty: expanded,
            combinedExpandedUncertainty: combined, coverageFactor: k, isExtrapolated: outside,
        };
        return { segmentIndex: index, offset, span, evaluation };
    }

    /** Assess the estimated error against a percentage of the corrected value. */
    checkConformityAtReading(live: MetrologicalValue,
                             options: DCCMpeOptions & { readonly allowExtrapolation?: boolean }): DCCMpeConformityResult {
        return this.checkConformityWithTrace(live, options).decision;
    }

    /** Retain the actual segment and intermediates used for the MPE decision. */
    checkConformityWithTrace(live: MetrologicalValue, options: DCCMpeOptions & { readonly allowExtrapolation?: boolean }):
        DCCCalibrationTrace & { readonly decision: DCCMpeConformityResult } {
        const trace = this.evaluateCore(live, options.allowExtrapolation ?? false);
        const result = trace.evaluation;
        const decision = assess(result.correctedValue.value, result.estimatedSystematicError,
                                result.combinedExpandedUncertainty, options);
        return { ...trace, decision };
    }

    /** Compare simultaneous DUT and reference readings in the reference prefix. */
    static checkMaximumPermissibleError(live: MetrologicalValue, reference: MetrologicalValue,
                                       options: DCCMpeOptions & { readonly coverageFactor?: DecimalInput }): DCCMpeConformityResult {
        requireUnit(live, reference.unit, reference.prefix);
        const sample = point(reference, live, reference.prefix, positive(options.coverageFactor ?? two, 'Coverage factor'));
        return assess(sample.referenceValue, sample.systematicError, sample.expandedUncertainty, options);
    }
}
