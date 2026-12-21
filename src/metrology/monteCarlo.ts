/*
 * Copyright (c) 2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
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
    decimal, integer, mantissaOf, negate, scaleOf, compareDecimal, type DecimalNumber,
} from '@vanaheimr/metrological-cbor';
import {
    DECIMAL_ZERO as zero, multiplyDecimal as mul, subtractDecimal as sub, toDecimalNumber as dec, type DecimalInput,
} from '../dsi/number.js';
import { DSIReal } from '../dsi/real.js';
import { DSICoverageIntervalMU, type DSICovarianceMatrix } from '../dsi/uncertainty.js';
import type { DSIUnitInput } from '../dsi/unit.js';
import { bigintSqrtFloor } from './quantities.js';

/** Parameters for the empirical coverage interval in JCGM 101 section 7.7. */
export interface DCCMonteCarloCoverage {
    readonly probability?: DecimalInput;
    readonly interval?: 'symmetric' | 'shortest';
}

/** Fixed sample size and reproducible unsigned 64-bit stream seed. */
export interface DCCMonteCarloOptions extends DCCMonteCarloCoverage {
    readonly trials: number;
    readonly seed: bigint;
}

/** Bounded adaptive procedure following section 7.9.4. */
export interface DCCMonteCarloAdaptiveOptions extends DCCMonteCarloCoverage {
    readonly seed: bigint;
    readonly maxBatches: number;
    readonly significantDigits?: 1 | 2;
}

/** Scalar estimate, sample standard deviation and empirical interval in the model's output unit. */
export interface DCCMonteCarloResult {
    readonly trials: number;
    readonly estimate: DecimalNumber;
    readonly standardUncertainty: DecimalNumber;
    readonly lower: DecimalNumber;
    readonly upper: DecimalNumber;
    readonly probability: DecimalNumber;
    readonly interval: 'symmetric' | 'shortest';
}

/** A false convergence flag means the batch budget was exhausted. */
export interface DCCMonteCarloAdaptiveResult extends DCCMonteCarloResult {
    readonly batches: number;
    readonly converged: boolean;
    readonly tolerance: DecimalNumber;
}

/** A single draw of the measurement model, in consistent coordinate units. */
export type DCCMonteCarloModel = (random: DCCMonteCarloSampler) => DecimalInput;

function at<T>(row: readonly T[], i: number): T {
    const x = row[i];
    if (x === undefined) throw new RangeError('Missing sample or matrix entry.');
    return x;
}

function pow(n: number): bigint { return 10n ** BigInt(n); }
function scaled(x: DecimalNumber, places: number): bigint { return mantissaOf(x) * pow(places - scaleOf(x)); }
function plus(x: DecimalNumber, y: DecimalNumber): DecimalNumber { return sub(x, negate(y)); }

function value(n: bigint, places: number): DecimalNumber {
    if (n === 0n) return zero;
    while (places > 0 && n % 10n === 0n) {
        n /= 10n;
        places--;
    }
    return places > 0 ? decimal(n, -places) : integer(n * pow(-places));
}

function divide(n: bigint, d: bigint): bigint {
    if (n < 0n) return -divide(-n, d);
    const q = n / d;
    const r = 2n * (n % d);
    return r > d || (r === d && q % 2n !== 0n) ? q + 1n : q;
}

function root(n: bigint, d: bigint): bigint {
    const q = bigintSqrtFloor(n / d);
    const r = 4n * n - (2n * q + 1n) ** 2n * d;
    return r > 0n || (r === 0n && q % 2n !== 0n) ? q + 1n : q;
}

const word = 1n << 64n;
const mask = word - 1n;
const precision = 10n ** 36n;
const ln2 = 693147180559945309417232121458176568n;

// -log(n/2^128), using range reduction and 2 atanh(z), |z| <= 1/3.
function negativeLog(n: bigint): bigint {
    const bits = n.toString(2).length;
    const high = 1n << BigInt(bits);
    const z = (high - n) * precision / (high + n);
    const square = z * z / precision;
    let sum = 0n;
    for (let term = z, j = 1n; term > 0n; term = term * square / precision, j += 2n) sum += term / j;
    return BigInt(128 - bits) * ln2 + 2n * sum;
}

/** Deterministic SplitMix64 simulation stream. Each trial can draw any number of variates. */
export class DCCMonteCarloSampler {
    private spare: DecimalNumber | undefined;

    constructor(private state: bigint) {
        if (typeof state !== 'bigint' || state < 0n || state > mask) throw new RangeError('Expected a uint64 seed.');
    }

    private next(): bigint {
        this.state = (this.state + 0x9e3779b97f4a7c15n) & mask;
        let z = this.state;
        z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & mask;
        z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & mask;
        return z ^ (z >> 31n);
    }

    /** Uniform draw strictly between zero and one, for custom input distributions. */
    uniform(): DecimalNumber {
        return decimal(((2n * this.next() + 1n) * 10n ** 24n) >> 65n, -24);
    }

    /** Uniform distribution with the specified limits. */
    rectangular(low: DecimalInput, high: DecimalInput): DecimalNumber {
        return this.bounded(low, high, false);
    }

    /** Symmetric triangular distribution with the specified limits. */
    triangular(low: DecimalInput, high: DecimalInput): DecimalNumber {
        return this.bounded(low, high, true);
    }

    private bounded(low: DecimalInput, high: DecimalInput, triangular: boolean): DecimalNumber {
        const a = dec(low);
        const b = dec(high);
        if (compareDecimal(a, b) > 0) throw new RangeError('Reversed distribution limits.');
        const u = triangular ? mul(plus(this.uniform(), this.uniform()), decimal(5n, -1)) : this.uniform();
        return plus(a, mul(sub(b, a), u));
    }

    // Marsaglia polar method. Keep both coordinates integral through the accept/reject step.
    private gaussian(): DecimalNumber {
        if (this.spare !== undefined) {
            const z = this.spare;
            this.spare = undefined;
            return z;
        }
        for (;;) {
            const x = 2n * this.next() + 1n - word;
            const y = 2n * this.next() + 1n - word;
            const radius = x * x + y * y;
            if (radius >= word * word) continue;
            const factor = 2n * negativeLog(radius) * 10n ** 12n;
            const coordinate = (v: bigint): DecimalNumber => decimal((v < 0n ? -1n : 1n) * root(v * v * factor, radius), -24);
            this.spare = coordinate(y);
            return coordinate(x);
        }
    }

    /** Gaussian input with the specified mean and standard uncertainty. */
    normal(mean: DecimalInput = 0, standardUncertainty: DecimalInput = 1): DecimalNumber {
        const u = dec(standardUncertainty);
        if (compareDecimal(u, zero) < 0) throw new RangeError('Negative standard uncertainty.');
        return plus(dec(mean), mul(u, this.gaussian()));
    }
}

interface Coverage {
    probability: DecimalNumber;
    interval: 'symmetric' | 'shortest';
    a: bigint;
    b: bigint;
}

function coverage(options: DCCMonteCarloCoverage): Coverage {
    const probability = dec(options.probability ?? '0.95');
    const interval = options.interval ?? 'symmetric';
    const a = mantissaOf(probability);
    const b = pow(scaleOf(probability));
    if (a <= 0n || a >= b || !['symmetric', 'shortest'].includes(interval)) {
        throw new RangeError('Invalid coverage probability or interval.');
    }
    return { probability, interval, a, b };
}

function gap(n: number, { a, b }: Coverage): number {
    if (!Number.isSafeInteger(n) || n < 2 || n > 2147483647) throw new RangeError('Invalid trial count.');
    const q = (2n * a * BigInt(n) + b) / (2n * b);
    if (q < 1n || q >= BigInt(n)) throw new RangeError('Too few trials for this probability.');
    return Number(q);
}

// Exact integer moments on a common decimal grid, even for large offsets.
class Moments {
    count = 0n;
    places = 0;
    sum = 0n;
    squares = 0n;

    add(x: DecimalNumber): void {
        const scale = scaleOf(x);
        if (scale > this.places) {
            const factor = pow(scale - this.places);
            this.sum *= factor;
            this.squares *= factor * factor;
            this.places = scale;
        }
        const v = scaled(x, this.places);
        this.count++;
        this.sum += v;
        this.squares += v * v;
    }

    standard(): DecimalNumber {
        const m = this.count;
        return value(root((m * this.squares - this.sum ** 2n) * pow(56), m * (m - 1n)), this.places + 28);
    }

    stable(tolerance: DecimalNumber): boolean {
        const m = this.count;
        const t = mantissaOf(tolerance);
        return 4n * (m * this.squares - this.sum ** 2n) * pow(2 * scaleOf(tolerance)) <=
            t * t * m * m * (m - 1n) * pow(2 * this.places);
    }
}

function summarize(values: DecimalNumber[], settings: Coverage): DCCMonteCarloResult {
    const n = values.length;
    const q = gap(n, settings);
    const moments = new Moments();
    for (const x of values) moments.add(x);
    values.sort(compareDecimal);
    // JCGM 101 7.7.2 uses one-based ranks r and r+q.
    let index = ((n - q + 1) >> 1) - 1;
    if (settings.interval === 'shortest') {
        index = 0;
        let best = sub(at(values, q), at(values, 0));
        for (let i = 1; i + q < n; i++) {
            const width = sub(at(values, i + q), at(values, i));
            if (compareDecimal(width, best) < 0) {
                best = width;
                index = i;
            }
        }
    }
    return {
        trials: n, probability: settings.probability, interval: settings.interval,
        estimate: value(divide(moments.sum * pow(28), moments.count), moments.places + 28),
        standardUncertainty: moments.standard(), lower: at(values, index), upper: at(values, index + q),
    };
}

function tolerance(u: DecimalNumber, digits: number): DecimalNumber {
    const m = mantissaOf(u);
    if (m === 0n) return zero;
    let shift = m.toString().length - digits;
    if (shift > 0 && divide(m, pow(shift)) >= pow(digits)) shift++;
    return value(5n, scaleOf(u) - shift + 1);
}

/** Scalar Monte Carlo propagation according to JCGM 101:2008 (GUM Supplement 1). */
export const DCCMonteCarlo = Object.freeze({

    /** Report the empirical interval as a D-SI quantity without assuming a distribution or factor. */
    toDSIReal(result: DCCMonteCarloResult, unit: DSIUnitInput): DSIReal {
        return new DSIReal({
            value: result.estimate, unit,
            uncertainty: new DSICoverageIntervalMU({
                valueStandardMU: result.standardUncertainty, intervalMin: result.lower,
                intervalMax: result.upper, coverageProbability: result.probability,
            }),
        });
    },

    /** Evaluate an existing sample without changing its order. */
    summarize(samples: readonly DecimalInput[], options: DCCMonteCarloCoverage = {}): DCCMonteCarloResult {
        return summarize(Array.from(samples, (_, i) => dec(at(samples, i))), coverage(options));
    },

    /** Evaluate the scalar model once per trial, with a continuous random stream. */
    propagate(model: DCCMonteCarloModel, options: DCCMonteCarloOptions): DCCMonteCarloResult {
        const settings = coverage(options);
        gap(options.trials, settings);
        const random = new DCCMonteCarloSampler(options.seed);
        return summarize(Array.from({ length: options.trials }, () => dec(model(random))), settings);
    },

    /** Check the estimate, standard uncertainty and both interval limits after each independent batch. */
    adaptive(model: DCCMonteCarloModel, options: DCCMonteCarloAdaptiveOptions): DCCMonteCarloAdaptiveResult {
        const settings = coverage(options);
        const { a, b } = settings;
        const minimum = (100n * b + b - a - 1n) / (b - a);
        const size = minimum > 10000n ? minimum : 10000n;
        const digits = options.significantDigits ?? 2;
        if (!Number.isSafeInteger(options.maxBatches) || options.maxBatches < 2 ||
            BigInt(options.maxBatches) * size > 2147483647n || ![1, 2].includes(digits)) {
            throw new RangeError('Invalid adaptive budget or precision.');
        }
        const count = Number(size);
        gap(count, settings);
        const random = new DCCMonteCarloSampler(options.seed);
        const all: DecimalNumber[] = [];
        const pooled = new Moments();
        const fields = ['estimate', 'standardUncertainty', 'lower', 'upper'] as const;
        const stats = fields.map(field => ({ field, moments: new Moments() }));
        for (let batches = 1; ; batches++) {
            const batch: DecimalNumber[] = [];
            for (let i = 0; i < count; i++) {
                const x = dec(model(random));
                batch.push(x);
                all.push(x);
                pooled.add(x);
            }
            const result = summarize(batch, settings);
            for (const { field, moments } of stats) moments.add(result[field]);
            if (batches < 2) continue;
            const delta = tolerance(pooled.standard(), digits);
            const converged = stats.every(s => s.moments.stable(delta));
            if (converged || batches === options.maxBatches) {
                return { ...summarize(all, settings), batches, converged, tolerance: delta };
            }
        }
    },

    /** Factor a D-SI covariance once and return a joint Gaussian sampler, including singular cases. */
    multivariateNormal(means: readonly DecimalInput[], covariance: DSICovarianceMatrix):
        (random: DCCMonteCarloSampler) => readonly DecimalNumber[] {
        if (means.length !== covariance.dimension || covariance.isPositiveSemidefinite() !== true) {
            throw new RangeError('Expected matching means and a positive semidefinite covariance in compatible units.');
        }
        const mu = Array.from(means, (_, i) => dec(at(means, i)));
        const n = mu.length;
        let places = 28;
        for (const col of covariance.columns) for (const c of col) {
            if (scaleOf(c.value) > places) places = scaleOf(c.value);
        }
        const matrix = covariance.columns.map(col => col.map(c => scaled(c.value, places)));
        const lower = mu.map(() => Array<DecimalNumber>(n).fill(zero));
        let previous = 1n;
        // Fraction-free Schur complements avoid spurious pivots for singular covariances.
        for (let j = 0; j < n; j++) {
            const column = at(matrix, j);
            const pivot = at(column, j);
            if (pivot === 0n) continue;
            for (let i = j; i < n; i++) {
                const x = at(column, i);
                const magnitude = root(x * x * pow(places), previous * pivot);
                at(lower, i)[j] = value(x < 0n ? -magnitude : magnitude, places);
                const row = at(matrix, i);
                if (i > j) for (let k = j + 1; k < n; k++) {
                    row[k] = (pivot * at(row, k) - x * at(column, k)) / previous;
                }
            }
            previous = pivot;
        }
        return random => {
            const z = mu.map(() => random.normal());
            return lower.map((row, i) => {
                let x = at(mu, i);
                for (let j = 0; j <= i; j++) x = plus(x, mul(at(row, j), at(z, j)));
                return x;
            });
        };
    },
});
