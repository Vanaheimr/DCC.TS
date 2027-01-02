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

import { boundedSamples, checkTrials, checkDimension, type DCCSimulationLimits } from './limits.js';
import { compareDecimal as cmp, mantissaOf, type DecimalNumber } from '@vanaheimr/metrological-cbor';
import { DCCStatementMetaData, type DCCQuantity } from '../dcc/measurementResults.js';
import {
    DECIMAL_ZERO as zero, DECIMAL_ONE as one, multiplyDecimal as mul, subtractDecimal as sub,
    toDecimalNumber as dec, type DecimalInput,
} from '../dsi/number.js';
import { DSIReal } from '../dsi/real.js';
import { type DSICovarianceMatrix } from '../dsi/uncertainty.js';
import { toDSIUnit, type DSIUnit, type DSIUnitInput } from '../dsi/unit.js';
import { DCCMetrologyError } from '../errors.js';
import {
    DCCConformity, probability, report, type DCCConformityLimits, type DCCConformityResult, type DCCGlobalRisks,
} from './conformity.js';
import { numberText } from './decisionRule.js';
import { validateCorrelations, type DCCGumCorrelations } from './gum.js';
import { DCCMonteCarlo, DCCMonteCarloSampler, type DCCMonteCarloOptions } from './monteCarlo.js';
import { coordinateUnit, factor, score, type DCCMonteCarloVectorModel } from './monteCarloJoint.js';
import { at, places, plus, pow, scaled } from './monteCarloMath.js';

/** One complete set of values in coordinate order. */
export type DCCJointPoint = readonly DecimalInput[];
/** Reproducible sample size and seed. */
export type DCCJointSimulation = Pick<DCCMonteCarloOptions, 'trials' | 'seed' | 'limits'>;

function vector(x: DCCJointPoint): DecimalNumber[] {
    return Array.from(x, (_, i) => dec(at(x, i)));
}

/** A closed specification or acceptance region in at least two ordered coordinates. */
export class DCCJointRegion {
    private constructor(readonly dimension: number, readonly description: string,
                        private readonly test: (x: readonly DecimalNumber[]) => boolean) {
        Object.freeze(this);
    }

    /** Cartesian product of inclusive one-sided or two-sided intervals. */
    static box(limits: readonly DCCConformityLimits[]): DCCJointRegion {
        checkDimension(limits.length);
        if (limits.length < 2) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected at least two coordinates.');
        const axes = Array.from(limits, (_, i) => new DCCConformity(at(limits, i)).tolerance);
        const text = axes.map(a => `[${numberText(a.lower)},${numberText(a.upper)}]`).join(',');
        return new DCCJointRegion(axes.length, `box(${text})`, x => axes.every((a, i) =>
            (!a.lower || cmp(at(x, i), a.lower) >= 0) && (!a.upper || cmp(at(x, i), a.upper) <= 0)));
    }

    /** Ellipsoid with PSD shape in coordinate product units and positive radius.
     * Singular shapes require membership in the affine support. */
    static ellipsoid(center: DCCJointPoint, shape: readonly DCCJointPoint[], radius: DecimalInput = 1): DCCJointRegion {
        const origin = vector(center);
        const k = dec(radius);
        const n = origin.length;
        if (n < 2 || mantissaOf(k) <= 0n || shape.length !== n || shape.some(row => row.length !== n)) {
            throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected a positive radius and matching square shape.');
        }
        checkDimension(shape.length);
        const rows = Array.from(shape, (_, i) => vector(at(shape, i)));
        const p = places(rows.flat());
        const matrix = rows.map(row => row.map(x => scaled(x, p)));
        for (const [i, row] of matrix.entries()) {
            for (let j = 0; j < i; j++) if (row[j] !== at(matrix, j)[i]) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Asymmetric shape.');
        }
        if (factor(matrix) < 0) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Indefinite shape.');
        const rowText = (row: readonly DecimalNumber[]): string => '[' + row.map(numberText).join(',') + ']';
        const text = `ellipsoid(${rowText(origin)},[${rows.map(rowText).join(',')}],${numberText(k)})`;
        const r = places([k]);
        const bound = scaled(k, r) ** 2n;
        const scale = pow(p + 2 * r);
        return new DCCJointRegion(n, text, x => {
            const delta = x.map((v, i) => sub(v, at(origin, i)));
            const q = places(delta);
            const distance = score(delta.map(v => scaled(v, q)), matrix, [], 'ellipsoidal');
            return distance.d !== 0n && distance.n * scale <= distance.d * bound * pow(2 * q);
        });
    }

    /** Test membership without rounding coordinates or inverting the shape matrix. */
    contains(point: DCCJointPoint): boolean {
        if (point.length !== this.dimension) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Wrong vector dimension.');
        return this.test(vector(point));
    }
}

/** Joint posterior counts and item risks for the measured vector. */
export interface DCCJointAssessment {
    readonly trials: number;
    readonly conformingTrials: number;
    readonly result: DCCConformityResult;
    /** Compare the empirical fraction before rounding. This is not a statistical confidence bound. */
    meetsProbability(minimum: DecimalInput): boolean;
}

function sampler(options: DCCJointSimulation, width: number, paired = false): DCCMonteCarloSampler {
    if (!Number.isSafeInteger(options.trials) || options.trials <= 0 || options.trials > 2147483647) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected a positive trial count.');
    }
    checkTrials(options.trials, options.limits, width, paired);
    return new DCCMonteCarloSampler(options.seed);
}

/** Joint conformity of an ordered vector of properties. Each sample represents one complete realization. */
export class DCCJointConformity {
    readonly units: readonly DSIUnit[];
    readonly convention: string;

    /** Use the tolerance region for acceptance unless another region is supplied. */
    constructor(units: readonly DSIUnitInput[], readonly tolerance: DCCJointRegion,
                readonly acceptance: DCCJointRegion = tolerance) {
        if (units.length !== tolerance.dimension || units.length !== acceptance.dimension) {
            throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected one unit per coordinate and matching regions.');
        }
        this.units = Object.freeze(Array.from(units, (_, i) => toDSIUnit(at(units, i))));
        const axes = this.units.map(u => u.text).join(',');
        this.convention = `DCC-Joint/1 T=${tolerance.description} A=${acceptance.description} units=[${axes}]`;
        Object.freeze(this);
    }

    /** Estimate the posterior probability from complete vectors, preserving dependence. */
    assessSamples(measured: DCCJointPoint, samples: Iterable<DCCJointPoint>, limits?: DCCSimulationLimits): DCCJointAssessment {
        const accepted = this.acceptance.contains(measured);
        let trials = 0;
        let conformingTrials = 0;
        for (const row of boundedSamples(samples, limits, this.units.length)) {
            trials++;
            if (this.tolerance.contains(row)) conformingTrials++;
        }
        if (!trials) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected at least one posterior vector.');
        const hits = BigInt(conformingTrials);
        const count = BigInt(trials);
        return {
            trials, conformingTrials, result: report(accepted, probability(hits, count)),
            meetsProbability(minimum: DecimalInput): boolean {
                const p = dec(minimum);
                if (cmp(p, zero) < 0 || cmp(p, one) > 0) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected a probability.');
                const digits = places([p]);
                return hits * pow(digits) >= count * scaled(p, digits);
            },
        };
    }

    /** Evaluate a vector model once per trial with a reproducible simulation stream. */
    assessMonteCarlo(measured: DCCJointPoint, model: DCCMonteCarloVectorModel, options: DCCJointSimulation): DCCJointAssessment {
        const rng = sampler(options, this.units.length);
        function* rows(): Generator<DCCJointPoint> {
            for (let i = 0; i < options.trials; i++) yield model(rng);
        }
        return this.assessSamples(measured, rows(), options.limits);
    }

    private normal(means: DCCJointPoint, covariance: DSICovarianceMatrix): DCCMonteCarloVectorModel {
        if (covariance.dimension !== this.units.length) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Wrong covariance dimension.');
        for (const [i, u] of this.units.entries()) {
            const unit = coordinateUnit(u);
            const squared = unit === '\\one' ? unit : unit + '\\tothe{2}';
            if (at(at(covariance.columns, i), i).unit.text !== squared) {
                throw new DCCMetrologyError('ERR_METROLOGY_UNIT_MISMATCH', 'Covariance diagonal and coordinate units differ.');
            }
        }
        return DCCMonteCarlo.multivariateNormal(means, covariance);
    }

    /** Simulate a Gaussian posterior with a D-SI covariance, including singular matrices. */
    assessNormal(measured: DCCJointPoint, means: DCCJointPoint, covariance: DSICovarianceMatrix, options: DCCJointSimulation): DCCJointAssessment {
        checkTrials(options.trials, options.limits, this.units.length);
        return this.assessMonteCarlo(measured, this.normal(means, covariance), options);
    }

    /** Simulate a Gaussian posterior with standard uncertainties and a validated correlation matrix. */
    assessCorrelatedNormal(measured: DCCJointPoint, means: DCCJointPoint, uncertainties: DCCJointPoint,
                           correlations: DCCGumCorrelations, options: DCCJointSimulation): DCCJointAssessment {
        checkTrials(options.trials, options.limits, this.units.length);
        checkDimension(uncertainties.length);
        checkDimension(means.length);
        const u = vector(uncertainties);
        const mu = vector(means);
        const r = validateCorrelations(u, correlations);
        if (mu.length !== this.units.length || r.dimension !== mu.length) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Wrong input dimension.');
        const draw = DCCMonteCarlo.multivariateNormal(mu.map(() => zero), r);
        return this.assessMonteCarlo(measured, rng =>
            draw(rng).map((z, i) => plus(at(mu, i), mul(at(u, i), z))), options);
    }

    /** Estimate unconditional risks over paired true and measured vectors. */
    globalSamples(pairs: Iterable<readonly DCCJointPoint[]>, limits?: DCCSimulationLimits): DCCGlobalRisks {
        let total = 0n;
        let conforming = 0n;
        let accepted = 0n;
        let consumer = 0n;
        let producer = 0n;
        for (const pair of boundedSamples(pairs, limits, this.units.length, true)) {
            if (pair.length !== 2) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected property and measurement vectors.');
            const c = this.tolerance.contains(at(pair, 0));
            const a = this.acceptance.contains(at(pair, 1));
            total++;
            if (c) conforming++;
            if (a) accepted++;
            if (a && !c) consumer++;
            if (c && !a) producer++;
        }
        if (!total) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected paired vectors.');
        return {
            conformanceProbability: probability(conforming, total), acceptanceProbability: probability(accepted, total),
            consumerRisk: probability(consumer, total), producerRisk: probability(producer, total),
        };
    }

    /** Gaussian process with independent additive Gaussian measurement errors.
     * Each covariance can have correlated components. Bias is measured minus true. */
    globalNormal(means: DCCJointPoint, processCovariance: DSICovarianceMatrix, measurementCovariance: DSICovarianceMatrix,
                 options: DCCJointSimulation, bias: DCCJointPoint = means.map(() => zero)): DCCGlobalRisks {
        const rng = sampler(options, this.units.length, true);
        const property = this.normal(means, processCovariance);
        const error = this.normal(bias, measurementCovariance);
        function* pairs(): Generator<readonly DCCJointPoint[]> {
            for (let t = 0; t < options.trials; t++) {
                const x = vector(property(rng));
                const y = vector(error(rng)).map((v, i) => plus(at(x, i), v));
                yield [x, y];
            }
        }
        return this.globalSamples(pairs(), options.limits);
    }

    /** Issue one aggregate status referencing every identified scalar quantity in axis order. */
    createStatement(quantities: readonly DCCQuantity[]): DCCStatementMetaData {
        if (quantities.length !== this.units.length) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected one quantity per coordinate.');
        const ids = new Set<string>();
        const values = Array.from(quantities, (_, i) => {
            const q = at(quantities, i);
            if (!q.id?.trim() || ids.has(q.id) || q.value.kind !== 'dsi' || !(q.value.quantity instanceof DSIReal) ||
                q.value.quantity.unit.text !== at(this.units, i).text) {
                throw new DCCMetrologyError('ERR_METROLOGY_UNIT_MISMATCH', 'Expected distinct IDs and matching D-SI real units.');
            }
            ids.add(q.id);
            return q.value.quantity.value;
        });
        return new DCCStatementMetaData({
            convention: this.convention, refId: [...ids], conformity: this.acceptance.contains(values) ? 'pass' : 'fail',
        });
    }

    /** Verify the convention, aggregate status and ordered IDs by recomputation. */
    matches(statement: DCCStatementMetaData, quantities: readonly DCCQuantity[]): boolean {
        const expected = this.createStatement(quantities);
        return statement.convention === this.convention && statement.conformity === expected.conformity &&
            statement.conformityXMLList === undefined && statement.refId?.length === quantities.length &&
            statement.refId.every((id, i) => id === quantities[i]?.id);
    }
}
