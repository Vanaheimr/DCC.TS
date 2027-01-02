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

import { checkDimension } from './limits.js';
import { budget, type DCCGumBudget } from './budget.js';
import { studentFactor } from './student.js';
import {
    compareDecimal, decimal, exponentOf, integer, isNegative, mantissaOf, scaleOf,
    type DecimalNumber,
} from '@vanaheimr/metrological-cbor';
import {
    DECIMAL_ONE as one, DECIMAL_ZERO as zero, multiplyDecimal as multiply,
    toDecimalNumber, type DecimalInput,
} from '../dsi/number.js';
import { DSICovarianceMatrix } from '../dsi/uncertainty.js';
import { DCCMetrologyError } from '../errors.js';
import { compareIntervals, validateWithMonteCarlo } from './gumValidation.js';
import { at, plus } from './monteCarloMath.js';
import { bigintSqrtFloor } from './quantities.js';

/** Dimensionless correlation coefficients in input order. */
export type DCCGumCorrelations = readonly (readonly DecimalInput[])[];

/** First-order uncertainty of one output. No distribution or coverage probability is inferred. */
export interface DCCGumResult {
    readonly variance: DecimalNumber;
    readonly standardUncertainty: DecimalNumber;
    readonly expandedUncertainty: DecimalNumber;
    readonly coverageFactor: DecimalNumber;
}

/** Joint results in Jacobian row order, including all cross-covariances. */
export interface DCCGumOutputs {
    readonly outputs: readonly DCCGumResult[];
    readonly covariance: readonly (readonly DecimalNumber[])[];
}

function decimals(row: readonly DecimalInput[]): DecimalNumber[] {
    // Array.map would skip holes and silently omit a sensitivity from the sum.
    return Array.from(row, (_, i) => toDecimalNumber(at(row, i)));
}

function dot(a: readonly DecimalNumber[], b: readonly DecimalNumber[]): DecimalNumber {
    return a.reduce((sum, x, i) => plus(sum, multiply(x, at(b, i))), zero);
}

/** @internal Working scale for a single rounded root. */
export function rootPlaces(variance: DecimalNumber, divisor: DecimalNumber = one): number {
    return scaleOf(variance) + mantissaOf(divisor).toString().length + 34;
}

// Round sqrt(variance) / divisor only once, including non-terminating interpolation weights.
function root(variance: DecimalNumber, divisor: DecimalNumber): DecimalNumber {
    if (isNegative(variance)) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Negative propagated variance.');
    const places = rootPlaces(variance, divisor);
    const n = mantissaOf(variance) * 10n ** BigInt(2 * places + exponentOf(variance) - 2 * exponentOf(divisor));
    const d = mantissaOf(divisor) ** 2n;
    let m = bigintSqrtFloor(n / d);
    const delta = 4n * n - (2n * m + 1n) ** 2n * d;
    if (delta > 0n || (delta === 0n && m % 2n !== 0n)) m++;
    if (m === 0n) return zero;
    let scale = places;
    while (scale > 0 && m % 10n === 0n) {
        m /= 10n;
        scale--;
    }
    return scale === 0 ? integer(m) : decimal(m, -scale);
}

export function validateCorrelations(u: readonly DecimalNumber[], correlations: DCCGumCorrelations): DSICovarianceMatrix {
    if (!u.length || u.some(isNegative) || correlations.length !== u.length ||
        correlations.some(row => row.length !== u.length)) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected non-negative standard uncertainties and a matching square matrix.');
    }
    checkDimension(u.length);
    const matrix = new DSICovarianceMatrix(Array.from(correlations, (_, i) => {
        const row = decimals(at(correlations, i));
        if (compareDecimal(at(row, i), one) !== 0) {
            throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Correlation diagonal must be one.');
        }
        return row.map(value => ({ value, unit: '\\one' }));
    }));
    // Unit diagonal and PSD imply |r_ij| <= 1.
    if (matrix.isPositiveSemidefinite() !== true) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Invalid correlation matrix.');
    return matrix;
}

/** First-order GUM propagation for a fixed input covariance in the caller's coordinate units. */
export class DCCGum {

    /** Validate a scalar prediction with an adaptive Monte Carlo run under JCGM 101 section 8. */
    static readonly validateWithMonteCarlo = validateWithMonteCarlo;

    /** Compare D-SI expanded and empirical intervals at the same probability and unit. */
    static readonly compareIntervals = compareIntervals;
    private constructor(private readonly matrix: readonly (readonly DecimalNumber[])[]) {}

    /** Use the D-SI entries as stated. Include any unit conversion in the sensitivities. */
    static fromCovariance(matrix: DSICovarianceMatrix): DCCGum {
        if (matrix.isPositiveSemidefinite() !== true) {
            throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected a symmetric positive semidefinite covariance in compatible units.');
        }
        return new DCCGum(matrix.columns.map(col => col.map(c => c.value)));
    }

    /** Form diag(u) R diag(u). Validate R before any zero uncertainty can mask an invalid correlation. */
    static fromCorrelations(standardUncertainties: readonly DecimalInput[], correlations: DCCGumCorrelations): DCCGum {
        checkDimension(standardUncertainties.length);
        const u = decimals(standardUncertainties);
        const matrix = validateCorrelations(u, correlations);
        return new DCCGum(matrix.columns.map((col, i) =>
            col.map((c, j) => multiply(c.value, multiply(at(u, i), at(u, j))))));
    }

    /** Snapshot of the input covariance used for propagation, in input order. */
    get inputCovariance(): readonly (readonly DecimalNumber[])[] {
        return this.matrix.map(column => column.slice());
    }

    /** Central Student-t factor for finite degrees or the normal limit ('INF'). */
    static readonly studentFactor = studentFactor;

    /** Attribute diagonal and signed covariance terms at a specified coverage factor. */
    budget(sensitivities: readonly DecimalInput[], coverageFactor: DecimalInput = 2): DCCGumBudget {
        checkDimension(sensitivities.length);
        const c = decimals(sensitivities);
        return budget(this.matrix, c, k => this.propagate(c, k), x => root(x, one), coverageFactor);
    }

    /** Estimate a two-sided expansion under JCGM 100 G.6.4. Use 'INF' for known variances. */
    budgetForProbability(sensitivities: readonly DecimalInput[], degreesOfFreedom: readonly DecimalInput[],
                         probability: DecimalInput = '0.95'): DCCGumBudget {
        checkDimension(sensitivities.length);
        checkDimension(degreesOfFreedom.length);
        const c = decimals(sensitivities);
        return budget(this.matrix, c, k => this.propagate(c, k), x => root(x, one), one, degreesOfFreedom, probability);
    }

    /** Propagate one row of signed sensitivity coefficients. */
    propagate(sensitivities: readonly DecimalInput[], coverageFactor: DecimalInput = 2): DCCGumResult {
        return at(this.propagateMany([sensitivities], coverageFactor).outputs, 0);
    }

    /** Propagate a Jacobian (one row per output) as J U J^T. */
    propagateMany(jacobian: readonly (readonly DecimalInput[])[], coverageFactor: DecimalInput = 2): DCCGumOutputs {
        const k = toDecimalNumber(coverageFactor);
        if (compareDecimal(k, zero) <= 0 || !jacobian.length) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected positive k and outputs.');
        const covariance = this.moments(jacobian);
        const outputs = covariance.map((row, i) => {
            const variance = at(row, i);
            return {
                variance, coverageFactor: k, standardUncertainty: root(variance, one),
                expandedUncertainty: root(multiply(variance, multiply(k, k)), one),
            };
        });
        return { outputs, covariance };
    }

    /** @internal Expanded uncertainty of a weighted calibration sum divided by the segment span. */
    expandedRatio(weights: readonly DecimalNumber[], k: DecimalNumber, span: DecimalNumber): DecimalNumber {
        if (compareDecimal(k, zero) <= 0 || compareDecimal(span, zero) <= 0) {
            throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected positive k and segment span.');
        }
        const variance = at(at(this.moments([weights]), 0), 0);
        return root(multiply(variance, multiply(k, k)), span);
    }

    private moments(jacobian: readonly (readonly DecimalInput[])[]): DecimalNumber[][] {
        checkDimension(jacobian.length);
        const rows = Array.from(jacobian, (_, i) => {
            const row = at(jacobian, i);
            if (row.length !== this.matrix.length) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Wrong number of sensitivities.');
            return decimals(row);
        });
        return rows.map(row => {
            const weighted = this.matrix.map(col => dot(col, row));
            return rows.map(other => dot(weighted, other));
        });
    }
}
