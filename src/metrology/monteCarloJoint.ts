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
import { mantissaOf, scaleOf, compareDecimal, type DecimalNumber } from '@vanaheimr/metrological-cbor';
import { DSIRealList, DSIRealListXmlList } from '../dsi/lists.js';
import { DECIMAL_ONE, toDecimalNumber, type DecimalInput } from '../dsi/number.js';
import { DSIReal } from '../dsi/real.js';
import { DSICovarianceMatrix, DSIRegionMU, type DSIRegionKind } from '../dsi/uncertainty.js';
import { toDSIUnit, type DSIUnitInput } from '../dsi/unit.js';
import { DCCMetrologyError } from '../errors.js';
import type { DCCMonteCarloSampler } from './monteCarlo.js';
import { at, divide, Moments, pow, root, scaled, tolerance, value } from './monteCarloMath.js';

/** One row contains all outputs for the same realization of the inputs. */
export type DCCMonteCarloVectorModel = (random: DCCMonteCarloSampler) => readonly DecimalInput[];

/** Empirical joint region. Defaults to a 95 % ellipsoid. */
export interface DCCMonteCarloJointCoverage {
    readonly limits?: DCCSimulationLimits;
    readonly probability?: DecimalInput;
    readonly region?: DSIRegionKind;
}

/** Fixed-size propagation under JCGM 102. */
export interface DCCMonteCarloJointOptions extends DCCMonteCarloJointCoverage {
    readonly seed: bigint;
    readonly trials: number;
}

/** Adaptive propagation under section 7.8.3, starting with eleven independent batches. */
export interface DCCMonteCarloJointAdaptiveOptions extends DCCMonteCarloJointCoverage {
    readonly seed: bigint;
    readonly maxBatches: number;
    readonly significantDigits?: 1 | 2;
}

/** Joint results in model output order. Correlations of constant outputs are undefined. */
export interface DCCMonteCarloJointResult {
    readonly trials: number;
    readonly estimates: readonly DecimalNumber[];
    readonly standardUncertainties: readonly DecimalNumber[];
    readonly covariance: readonly (readonly DecimalNumber[])[];
    readonly correlation: readonly (readonly (DecimalNumber | undefined)[])[];
    readonly rank: number;
    readonly region: DSIRegionKind;
    readonly probability: DecimalNumber;
    readonly coverageFactor: DecimalNumber;
    readonly coveredTrials: number;
}

/** Includes the stopping decision and tolerances for the pooled sample. */
export interface DCCMonteCarloJointAdaptiveResult extends DCCMonteCarloJointResult {
    readonly batches: number;
    readonly converged: boolean;
    readonly tolerances: readonly DecimalNumber[];
    readonly eigenvalueTolerance: DecimalNumber;
    readonly factorTolerance: DecimalNumber;
}

interface Settings {
    probability: DecimalNumber;
    region: DSIRegionKind;
    a: bigint;
    b: bigint;
}

function settings(options: DCCMonteCarloJointCoverage): Settings {
    const probability = toDecimalNumber(options.probability ?? '0.95');
    const region = options.region ?? 'ellipsoidal';
    const a = mantissaOf(probability);
    const b = pow(scaleOf(probability));
    if (a <= 0n || a >= b || !['ellipsoidal', 'rectangular'].includes(region)) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Invalid joint coverage probability or region.');
    }
    return { probability, region, a, b };
}

function snapshot(row: readonly DecimalInput[], dimension: number | undefined): DecimalNumber[] {
    if (row.length < 2 || (dimension !== undefined && dimension !== row.length)) {
        throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected at least two outputs and a fixed vector dimension.');
    }
    return Array.from(row, (_, i) => toDecimalNumber(at(row, i)));
}

// Fraction-free elimination. Keep the pivot columns for all subsequent
// right-hand sides. Zero pivots of a PSD matrix are redundant coordinates.
export function factor(matrix: bigint[][]): number {
    let previous = 1n;
    let rank = 0;
    for (const [j, column] of matrix.entries()) {
        const pivot = at(column, j);
        if (pivot < 0n) return -1;
        if (pivot === 0n) {
            if (column.slice(j + 1).some(x => x !== 0n)) return -1;
            continue;
        }
        for (let i = j + 1; i < matrix.length; i++) {
            const row = at(matrix, i);
            for (let k = j + 1; k < matrix.length; k++) {
                row[k] = (pivot * at(row, k) - at(column, i) * at(column, k)) / previous;
            }
        }
        previous = pivot;
        rank++;
    }
    return rank;
}

interface Ratio { n: bigint; d: bigint }

function compare(a: Ratio, b: Ratio): number {
    const delta = a.n * b.d - b.n * a.d;
    return delta < 0n ? -1 : delta > 0n ? 1 : 0;
}

// Squared distances share the multiplier (M-1)/M. Rank them before rounding.
export function score(x: bigint[], matrix: bigint[][], diagonal: bigint[], region: DSIRegionKind): Ratio {
    let n = 0n;
    let d = 1n;
    for (const [j, column] of matrix.entries()) {
        const w = at(x, j);
        if (region === 'rectangular') {
            const variance = at(diagonal, j);
            if (variance > 0n && w * w * d > n * variance) {
                n = w * w;
                d = variance;
            }
        } else {
            const pivot = at(column, j);
            if (pivot === 0n) {
                // External points may lie outside the support of a singular ellipsoid.
                if (w !== 0n) return { n: 1n, d: 0n };
                continue;
            }
            // Accumulate the Mahalanobis norm on the affine support.
            n = (pivot * n + w * w) / d;
            for (let i = j + 1; i < x.length; i++) x[i] = (pivot * at(x, i) - w * at(column, i)) / d;
            d = pivot;
        }
    }
    return { n, d };
}

const precision = pow(28);

function evaluate(rows: DecimalNumber[][], options: Settings): DCCMonteCarloJointResult {
    if (rows.length < 2) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected at least two vector trials.');
    const m = BigInt(rows.length);
    const { probability, region, a, b } = options;
    const first = at(rows, 0);
    let places = 0;
    for (const row of rows) for (const x of row) if (scaleOf(x) > places) places = scaleOf(x);
    const sums = first.map(() => 0n);
    const products = first.map(() => first.map(() => 0n));
    for (const row of rows) {
        const x = row.map(v => scaled(v, places));
        for (const [i, v] of x.entries()) {
            sums[i] = at(sums, i) + v;
            const column = at(products, i);
            for (let j = 0; j <= i; j++) column[j] = at(column, j) + v * at(x, j);
        }
    }
    // A = M sum(yy^T) - sum(y) sum(y)^T, on the common integer grid.
    const matrix = sums.map((x, i) => sums.map((y, j) =>
        m * (j <= i ? at(at(products, i), j) : at(at(products, j), i)) - x * y));
    const divisor = m * (m - 1n);
    const diag = matrix.map((row, i) => at(row, i));
    const estimates = sums.map(x => value(divide(x * precision, m), places + 28));
    const standardUncertainties = diag.map(x => value(root(x * precision ** 2n, divisor), places + 28));
    const covariance = matrix.map(row => row.map(x => value(divide(x * precision, divisor), 2 * places + 28)));
    const correlation = matrix.map((row, i) => row.map((x, j) => {
        const d = at(diag, i) * at(diag, j);
        if (d === 0n) return undefined;
        return value((x < 0n ? -1n : 1n) * root(x * x * precision ** 2n, d), 28);
    }));
    const rank = factor(matrix);
    if (rank < 0) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Invalid sample covariance.');
    const scores = rows.map(row => score(row.map((v, i) => m * scaled(v, places) - at(sums, i)), matrix, diag, region));
    scores.sort(compare);
    let coveredTrials = Number((m * a + b - 1n) / b);
    const limit = at(scores, coveredTrials - 1);
    while (coveredTrials < rows.length && compare(at(scores, coveredTrials), limit) === 0) coveredTrials++;
    const coverageFactor = value(root(limit.n * (m - 1n) * precision ** 2n, limit.d * m), 28);
    return { trials: rows.length, estimates, standardUncertainties, covariance, correlation,
             rank, region, probability, coverageFactor, coveredTrials };
}

/** Summarize paired rows without modifying the input. */
export function summarizeMany(samples: readonly (readonly DecimalInput[])[],
                              options: DCCMonteCarloJointCoverage = {}): DCCMonteCarloJointResult {
    const dimension = samples[0]?.length;
    checkTrials(samples.length, options.limits, dimension);
    return evaluate(Array.from(samples, (_, i) => snapshot(at(samples, i), dimension)), settings(options));
}

type Draw = () => readonly DecimalInput[];

function append(rows: DecimalNumber[][], draw: Draw, count: number, budget: number, limits?: DCCSimulationLimits): void {
    if (!rows.length) {
        checkTrials(budget, limits, 2);
        const first = draw();
        checkTrials(budget, limits, first.length);
        rows.push(snapshot(first, undefined));
        count--;
    }
    for (let i = 0; i < count; i++) rows.push(snapshot(draw(), rows[0]?.length));
}

export function propagateMany(draw: Draw, options: DCCMonteCarloJointOptions): DCCMonteCarloJointResult {
    const config = settings(options);
    if (!Number.isSafeInteger(options.trials) || options.trials < 2 || options.trials > 2147483647) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Invalid trial count.');
    }
    const rows: DecimalNumber[][] = [];
    append(rows, draw, options.trials, options.trials, options.limits);
    return evaluate(rows, config);
}

// lambda I - R is positive semidefinite exactly at and above the largest eigenvalue.
// Use integer bisection instead of a power iteration that can miss an orthogonal mode.
function largest(result: DCCMonteCarloJointResult): DecimalNumber {
    const matrix = result.correlation.map(row => row.map(x => x ? scaled(x, 28) : 0n));
    let low = 0n;
    let high = BigInt(matrix.length) * precision;
    while (low < high) {
        const mid = (low + high) / 2n;
        const test = matrix.map((row, i) => row.map((x, j) => i === j ? mid - x : -x));
        if (factor(test) >= 0) high = mid;
        else low = mid + 1n;
    }
    return value(low, 28);
}

export function adaptiveMany(draw: Draw, options: DCCMonteCarloJointAdaptiveOptions): DCCMonteCarloJointAdaptiveResult {
    const config = settings(options);
    const tail = config.b - config.a;
    const required = (100n * config.b + tail - 1n) / tail;
    const size = required > 10000n ? required : 10000n;
    const digits = options.significantDigits ?? 2;
    if (!Number.isSafeInteger(options.maxBatches) || options.maxBatches < 11 ||
        BigInt(options.maxBatches) * size > 2147483647n || ![1, 2].includes(digits)) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Invalid joint adaptive budget or precision.');
    }
    const rows: DecimalNumber[][] = [];
    const stats: Moments[] = [];
    for (let batches = 1; ; batches++) {
        const start = rows.length;
        append(rows, draw, Number(size), Number(size) * options.maxBatches, options.limits);
        const batch = evaluate(rows.slice(start), config);
        const metrics = [...batch.estimates, ...batch.standardUncertainties, largest(batch), batch.coverageFactor];
        for (const [i, x] of metrics.entries()) (stats[i] ??= new Moments()).add(x);
        if (batches <= 10) continue;
        const pooled = evaluate(rows, config);
        const tolerances = pooled.standardUncertainties.map(u => tolerance(u, digits));
        const eigenvalueTolerance = tolerance(largest(pooled), digits);
        const factorTolerance = tolerance(pooled.coverageFactor, digits);
        const limits = [...tolerances, ...tolerances, eigenvalueTolerance, factorTolerance];
        const converged = pooled.rank === pooled.estimates.length && stats.every((s, i) => s.stable(at(limits, i)));
        if (converged || batches === options.maxBatches) {
            return { ...pooled, batches, converged, tolerances, eigenvalueTolerance, factorTolerance };
        }
    }
}

export function coordinateUnit(unit: DSIUnitInput): string {
    const u = toDSIUnit(unit);
    if (u.text !== '\\one' && (u.terms.length !== 1 || u.terms[0]?.numerator !== 1 ||
        u.terms[0].denominator !== 1 || u.text.includes('{'))) throw new DCCMetrologyError('ERR_METROLOGY_UNIT_MISMATCH', 'Expected simple coordinate units.');
    return u.text;
}

function report(result: DCCMonteCarloJointResult, units: readonly DSIUnitInput[]): DSIRegionMU {
    if (units.length !== result.estimates.length || compareDecimal(result.coverageFactor, DECIMAL_ONE) < 0) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected one unit per output and a D-SI coverage factor of at least one.');
    }
    const axes = units.map(coordinateUnit);
    const covarianceMatrix = new DSICovarianceMatrix(result.covariance.map((row, i) => row.map((x, j) => {
        const a = at(axes, i);
        const b = at(axes, j);
        const unit = a === '\\one' ? b : b === '\\one' ? a : a === b ? a + '\\tothe{2}' : a + b;
        return { value: x, unit };
    })));
    if (covarianceMatrix.isPositiveSemidefinite() !== true) throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Unrepresentable D-SI covariance.');
    return new DSIRegionMU({
        regionKind: result.region, covarianceMatrix, coverageFactor: result.coverageFactor,
        coverageProbability: result.probability,
    });
}

/** Export joint estimates in simple coordinate units with their D-SI coverage region. */
export function toDSIRealList(result: DCCMonteCarloJointResult, units: readonly DSIUnitInput[]): DSIRealList {
    const region = report(result, units);
    return new DSIRealList({
        items: result.estimates.map((x, i) => new DSIReal({ value: x, unit: at(units, i) })),
        multivariateUncertainty: region,
    });
}

/** Export the same region in the compact D-SI XML-list representation. */
export function toDSIRealListXmlList(result: DCCMonteCarloJointResult, units: readonly DSIUnitInput[]): DSIRealListXmlList {
    return new DSIRealListXmlList({ values: result.estimates, units, multivariateUncertainty: report(result, units) });
}

/** Approximate smallest coverage region on a regular mesh spanning the sample extrema. */
export interface DCCMonteCarloGrid {
    readonly minimum: readonly DecimalNumber[];
    readonly maximum: readonly DecimalNumber[];
    readonly bins: number;
    readonly cells: readonly { readonly indices: readonly number[]; readonly count: number }[];
    readonly coveredTrials: number;
    readonly trials: number;
    readonly probability: DecimalNumber;
}

/**
 * JCGM 102 section 7.7.4. Cells include the lower edge and exclude the upper edge except
 * at the sample maximum. Ties use the first observed cell. Constant coordinates use bin zero.
 */
export function smallestRegion(samples: readonly (readonly DecimalInput[])[], bins: number,
                               probability: DecimalInput = '0.95', limits?: DCCSimulationLimits): DCCMonteCarloGrid {
    if (!Number.isSafeInteger(bins) || bins < 2 || bins > 2147483647 || samples.length < 2) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected at least two bins and two vector trials.');
    }
    const config = settings({ probability });
    const dimension = at(samples, 0).length;
    checkTrials(samples.length, limits, dimension);
    const rows = Array.from(samples, (_, i) => snapshot(at(samples, i), dimension));
    const minimum = [...at(rows, 0)];
    const maximum = [...minimum];
    let places = 0;
    for (const row of rows) for (const [i, x] of row.entries()) {
        if (compareDecimal(x, at(minimum, i)) < 0) minimum[i] = x;
        if (compareDecimal(x, at(maximum, i)) > 0) maximum[i] = x;
        if (scaleOf(x) > places) places = scaleOf(x);
    }
    const occupied = new Map<string, { indices: number[]; count: number }>();
    for (const row of rows) {
        const indices = row.map((x, i) => {
            const low = scaled(at(minimum, i), places);
            const span = scaled(at(maximum, i), places) - low;
            const index = span === 0n ? 0 : Number((scaled(x, places) - low) * BigInt(bins) / span);
            return index === bins ? bins - 1 : index;
        });
        const key = indices.join(',');
        const existing = occupied.get(key);
        if (existing) existing.count++;
        else occupied.set(key, { indices, count: 1 });
    }
    const cells = [];
    let coveredTrials = 0;
    for (const cell of [...occupied.values()].sort((a, b) => b.count - a.count)) {
        cells.push(cell);
        coveredTrials += cell.count;
        if (BigInt(coveredTrials) * config.b >= config.a * BigInt(rows.length)) break;
    }
    return { minimum, maximum, bins, cells, coveredTrials, trials: rows.length, probability: config.probability };
}
