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

import type { MetrologicalValue } from '@vanaheimr/metrological-cbor';
import { snapshot } from '../audit/encoding.js';
import { formatDSIDecimal, multiplyDecimal, toDecimalNumber, type DecimalInput } from '../dsi/number.js';
import type { DSIReal } from '../dsi/real.js';
import { toDSIUnit, type DSIUnitInput } from '../dsi/unit.js';
import { DCCMetrologyError } from '../errors.js';
import { toDSIReal } from './bridge.js';
import type { DCCCalibrationCurve, DCCMpeOptions } from './calibration.js';
import type { DCCConformityBounds } from './conformity.js';
import type { DCCDecisionRule } from './decisionRule.js';
import { DCCGum, rootPlaces, type DCCGumCorrelations } from './gum.js';
import { checkTrials, type DCCSimulationLimits } from './limits.js';
import { propagateScalar, type DCCMonteCarloModel, type DCCMonteCarloOptions } from './monteCarlo.js';
import { at, Moments } from './monteCarloMath.js';
import { computeSampleStatisticsWithTrace } from './quantities.js';

export type DCCCalculationValue = string | number | boolean | null | readonly DCCCalculationValue[] |
    { readonly [name: string]: DCCCalculationValue };

/** A caller-labelled calculation. Values use decimal strings, counts and scales use integers. */
export interface DCCCalculation {
    readonly id: string;
    readonly operation: 'typeA' | 'gum' | 'monteCarlo' | 'calibrationMpe' | 'decision';
    readonly unit: string;
    readonly inputs: Readonly<Record<string, DCCCalculationValue>>;
    readonly intermediates: Readonly<Record<string, DCCCalculationValue>>;
    readonly rounding: Readonly<Record<string, DCCCalculationValue>>;
    readonly outputs: Readonly<Record<string, DCCCalculationValue>>;
}

function record(data: DCCCalculation): DCCCalculation {
    if (!data.id.trim()) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Missing calculation ID.');
    return snapshot(data);
}

function text(input: DecimalInput): string {
    return formatDSIDecimal(toDecimalNumber(input));
}

function bounds({ lower, upper }: DCCConformityBounds): { lower: string | null; upper: string | null } {
    return { lower: lower ? text(lower) : null, upper: upper ? text(upper) : null };
}

/** Opt-in records of computations performed by the DCC metrology engines. */
export const DCCMetrologyAudit = Object.freeze({
    /** Bessel-corrected statistics. The residual numerator is sum((n*x_i - sum)^2) on the integer grid. */
    typeA(id: string, unit: DSIUnitInput, samples: readonly DecimalInput[], decimalPlaces = 6,
          limits?: DCCSimulationLimits): DCCCalculation {
        checkTrials(samples.length, limits);
        const values = Array.from(samples, (_, i) => toDecimalNumber(at(samples, i)));
        const trace = computeSampleStatisticsWithTrace(values, decimalPlaces, limits);
        const { result } = trace;
        return record({
            id, operation: 'typeA', unit: toDSIUnit(unit).text, inputs: { samples: values.map(text) },
            intermediates: {
                count: result.count, degreesOfFreedom: result.degreesOfFreedom, gridExponent: trace.gridExponent,
                sum: String(trace.sum), squaredResidualNumerator: String(trace.squaredResidualNumerator),
                varianceDenominator: String(trace.varianceDenominator),
                varianceOfMeanDenominator: String(trace.varianceOfMeanDenominator),
            },
            rounding: { mode: 'half-up', decimalPlaces },
            outputs: { mean: text(result.mean), sampleStdDev: text(result.sampleStdDev), stdErrorOfMean: text(result.stdErrorOfMean) },
        });
    },

    /** Scalar first-order propagation. Sensitivities include any required unit conversion. */
    gum(id: string, unit: DSIUnitInput, standardUncertainties: readonly DecimalInput[], correlations: DCCGumCorrelations,
        sensitivities: readonly DecimalInput[], coverageFactor: DecimalInput = 2): DCCCalculation {
        const model = DCCGum.fromCorrelations(standardUncertainties, correlations);
        const result = model.propagate(sensitivities, coverageFactor);
        const k2 = multiplyDecimal(result.coverageFactor, result.coverageFactor);
        return record({
            id, operation: 'gum', unit: toDSIUnit(unit).text,
            inputs: {
                standardUncertainties: standardUncertainties.map(text), correlations: correlations.map(row => row.map(text)),
                sensitivities: sensitivities.map(text), coverageFactor: text(result.coverageFactor),
            },
            intermediates: { covariance: model.inputCovariance.map(row => row.map(text)), variance: text(result.variance) },
            rounding: { mode: 'half-even', standardRootPlaces: rootPlaces(result.variance),
                expandedRootPlaces: rootPlaces(multiplyDecimal(result.variance, k2)) },
            outputs: { standardUncertainty: text(result.standardUncertainty), expandedUncertainty: text(result.expandedUncertainty) },
        });
    },

    /** Reproduction requires the same deterministic application model and its parameters. */
    monteCarlo(id: string, unit: DSIUnitInput, modelId: string, model: DCCMonteCarloModel,
               options: DCCMonteCarloOptions): DCCCalculation {
        if (!modelId.trim()) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Missing model ID.');
        const moments = new Moments();
        const seed = options.seed;
        const result = propagateScalar(model, options, moments);
        return record({
            id, operation: 'monteCarlo', unit: toDSIUnit(unit).text,
            inputs: { modelId, generator: 'SplitMix64', seed: String(seed), trials: result.trials,
                probability: text(result.probability), interval: result.interval },
            intermediates: { gridPlaces: moments.places, sum: String(moments.sum), sumOfSquares: String(moments.squares) },
            rounding: { mode: 'half-even', decimalPlaces: moments.places + 28 },
            outputs: { estimate: text(result.estimate), standardUncertainty: text(result.standardUncertainty),
                lower: text(result.lower), upper: text(result.upper) },
        });
    },

    /** Interpolation and inclusive MPE decision in the live reading's unit. */
    calibrationMpe(id: string, curve: DCCCalibrationCurve, live: MetrologicalValue,
                   options: DCCMpeOptions & { readonly allowExtrapolation?: boolean }): DCCCalculation {
        const { segmentIndex, offset, span, evaluation: e, decision: d } = curve.checkConformityWithTrace(live, options);
        return record({
            id, operation: 'calibrationMpe', unit: toDSIReal(live).unit.text,
            inputs: {
                live: text(live.value), livePrefix: live.prefix, curvePrefix: curve.prefix,
                uncertainty: live.uncertainty ? text(live.uncertainty.magnitude) : null,
                coverageFactor: live.uncertainty?.coverageFactor ? text(live.uncertainty.coverageFactor) : null,
                points: curve.points.map(p => ({ indicated: text(p.indicatedValue), reference: text(p.referenceValue),
                    expandedUncertainty: text(p.expandedUncertainty), coverageFactor: text(p.coverageFactor) })),
                relativeMpePercent: text(options.relativeMpePercent), minimumAbsoluteMpe: text(options.minimumAbsoluteMpe ?? 0),
                includeExpandedUncertainty: options.includeExpandedUncertainty ?? false,
                allowExtrapolation: options.allowExtrapolation ?? false,
            },
            intermediates: {
                segmentIndex, offset: text(offset), span: text(span), isExtrapolated: e.isExtrapolated,
                correction: text(e.appliedCorrection), corrected: text(e.correctedValue.value), error: text(d.measuredError),
                interpolatedExpandedUncertainty: text(e.interpolatedExpandedUncertainty), coverageFactor: text(e.coverageFactor),
                expandedUncertainty: text(d.expandedUncertainty), mpe: text(d.maximumPermissibleError),
                guardBandedLimit: text(d.guardBandedLimit),
            },
            rounding: { mode: 'half-even', guardPlaces: 34 },
            outputs: { rule: 'abs(error) <= guardBandedLimit', isCompliant: d.isCompliant },
        });
    },

    /** Preserve both the agreed rule and the actual acceptance interval used for this reading. */
    decision(id: string, rule: DCCDecisionRule, reading: DSIReal): DCCCalculation {
        const { limits: resolved, status } = rule.decideWithLimits(reading);
        const mu = reading.uncertainty;
        return record({
            id, operation: 'decision', unit: rule.unit.text,
            inputs: {
                value: text(reading.value), mode: rule.mode, convention: rule.convention,
                expandedMultiplier: rule.expandedMultiplier ? text(rule.expandedMultiplier) : null,
                expandedUncertainty: mu?.kind === 'expandedMU' ? text(mu.valueExpandedMU) : null,
                coverageFactor: mu?.kind === 'expandedMU' ? text(mu.coverageFactor) : null,
                tolerance: bounds(resolved.tolerance),
            },
            intermediates: { acceptance: bounds(resolved.acceptance) },
            rounding: { mode: 'exact' }, outputs: { status },
        });
    },
});
