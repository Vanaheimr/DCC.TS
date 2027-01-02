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

import { compareDecimal, isNegative, negate, type DecimalNumber } from '@vanaheimr/metrological-cbor';
import {
    absDecimal, DECIMAL_ONE as one, DECIMAL_ZERO as zero, subtractDecimal as sub, toDecimalNumber, type DecimalInput,
} from '../dsi/number.js';
import type { DSIReal } from '../dsi/real.js';
import { DCCMetrologyError } from '../errors.js';
import type { DCCGumResult } from './gum.js';
import {
    adaptiveScalar, type DCCMonteCarloAdaptiveOptions, type DCCMonteCarloAdaptiveResult, type DCCMonteCarloModel,
} from './monteCarlo.js';
import { tolerance } from './monteCarloMath.js';

/** Scalar GUM prediction and the corresponding simulation in the same coordinate unit. */
export interface DCCGumValidationOptions extends DCCMonteCarloAdaptiveOptions {
    readonly estimate: DecimalInput;
    readonly gumResult: DCCGumResult;
    readonly model: DCCMonteCarloModel;
    /** Select a coverage factor for this probability when propagating the GUM prediction. */
    readonly probability: DecimalInput;
}

/** Agreement of the two interval endpoints under JCGM 101 section 8.1. */
export interface DCCGumIntervalComparison {
    readonly gumLower: DecimalNumber;
    readonly gumUpper: DecimalNumber;
    readonly lowerEndpointDifference: DecimalNumber;
    readonly upperEndpointDifference: DecimalNumber;
    readonly numericalTolerance: DecimalNumber;
    readonly intervalsAgree: boolean;
}

/** A comparison can establish agreement or disagreement only after convergence. */
export interface DCCGumValidationResult {
    readonly estimate: DecimalNumber;
    readonly gumResult: DCCGumResult;
    readonly monteCarloResult: DCCMonteCarloAdaptiveResult;
    readonly comparison: DCCGumIntervalComparison;
    readonly status: 'validated' | 'notValidated' | 'inconclusive';
    readonly isValidated: boolean;
}

function compare(estimate: DecimalNumber, expanded: DecimalNumber, lower: DecimalNumber, upper: DecimalNumber,
                 standard: DecimalNumber, digits: 1 | 2): DCCGumIntervalComparison {
    const gumLower = sub(estimate, expanded);
    const gumUpper = sub(estimate, negate(expanded));
    const lowerEndpointDifference = absDecimal(sub(gumLower, lower));
    const upperEndpointDifference = absDecimal(sub(gumUpper, upper));
    const numericalTolerance = tolerance(standard, digits);
    const intervalsAgree = compareDecimal(lowerEndpointDifference, numericalTolerance) <= 0 &&
                           compareDecimal(upperEndpointDifference, numericalTolerance) <= 0;
    return { gumLower, gumUpper, lowerEndpointDifference, upperEndpointDifference, numericalTolerance, intervalsAgree };
}

function explicitProbability(input: DecimalInput | null | undefined): DecimalNumber {
    if (input === null || input === undefined) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected an explicit coverage probability.');
    return toDecimalNumber(input);
}

/** Validate a scalar GUM result using the adaptive simulation tolerance of section 8.2. */
export function validateWithMonteCarlo(options: DCCGumValidationOptions): DCCGumValidationResult {
    const { gumResult, model } = options;
    const estimate = toDecimalNumber(options.estimate);
    const probability = explicitProbability(options.probability);
    if (isNegative(gumResult.expandedUncertainty)) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Negative expanded uncertainty.');
    const mc = adaptiveScalar(model, { ...options, probability }, true);
    const comparison = compare(estimate, gumResult.expandedUncertainty, mc.lower, mc.upper,
                               mc.standardUncertainty, options.significantDigits ?? 2);
    const status = !mc.converged ? 'inconclusive' : comparison.intervalsAgree ? 'validated' : 'notValidated';
    return { estimate, gumResult, monteCarloResult: mc, comparison, status, isValidated: status === 'validated' };
}

/** Compare D-SI endpoints. The XML alone cannot establish simulation convergence. */
export function compareIntervals(gum: DSIReal, monteCarlo: DSIReal, significantDigits: 1 | 2 = 2): DCCGumIntervalComparison {
    const g = gum.uncertainty;
    const mc = monteCarlo.uncertainty;
    if (g?.kind !== 'expandedMU' || mc?.kind !== 'coverageIntervalMU') {
        throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected expandedMU and coverageIntervalMU.');
    }
    const p = g.coverageProbability;
    const q = mc.coverageProbability;
    if (gum.unit.text !== monteCarlo.unit.text || !p || p === 'NaN' || !q || q === 'NaN' || compareDecimal(p, zero) <= 0 || compareDecimal(p, one) >= 0 ||
        compareDecimal(p, q) !== 0 || compareDecimal(mc.intervalMin, mc.intervalMax) > 0 ||
        ![1, 2].includes(significantDigits)) {
        throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected ordered D-SI intervals with the same unit, coverage probability and valid precision.');
    }
    return compare(gum.value, g.valueExpandedMU, mc.intervalMin, mc.intervalMax, mc.valueStandardMU, significantDigits);
}
