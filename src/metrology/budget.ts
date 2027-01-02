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

import { mantissaOf, negate, scaleOf, type DecimalNumber } from '@vanaheimr/metrological-cbor';
import { multiplyDecimal as mul, toDecimalNumber, type DecimalInput } from '../dsi/number.js';
import { DCCMetrologyError } from '../errors.js';
import type { DCCGumResult } from './gum.js';
import { at, divide, places, plus, pow, root, scaled, value } from './monteCarloMath.js';
import { factor, finiteDegrees } from './student.js';

/** One input in covariance order. Each cross term is split equally for attribution. */
export interface DCCGumContribution {
    readonly sensitivity: DecimalNumber;
    readonly standardUncertainty: DecimalNumber;
    readonly signedContribution: DecimalNumber;
    readonly diagonalVariance: DecimalNumber;
    readonly allocatedVariance: DecimalNumber;
    /** Signed fraction, not a probability. Undefined for zero total variance. */
    readonly fraction?: DecimalNumber;
}

/** One nonzero input covariance, indexed from zero. */
export interface DCCGumPair {
    readonly first: number;
    readonly second: number;
    readonly covariance: DecimalNumber;
    readonly correlation: DecimalNumber;
    /** Twice the covariance times both signed sensitivities. */
    readonly crossTerm: DecimalNumber;
}

/** Welch–Satterthwaite estimate and the degrees actually used for coverage. */
export interface DCCGumCoverage {
    readonly probability: DecimalNumber;
    readonly degreesOfFreedom: readonly (DecimalNumber | 'INF')[];
    readonly effectiveDegreesOfFreedom: DecimalNumber | 'INF';
    readonly tableDegreesOfFreedom: DecimalNumber | 'INF';
}

/** Variance attribution for one output. Fixed factors imply no probability. */
export interface DCCGumBudget {
    readonly result: DCCGumResult;
    readonly inputs: readonly DCCGumContribution[];
    readonly pairs: readonly DCCGumPair[];
    readonly coverage?: DCCGumCoverage;
}

function fraction(a: DecimalNumber, b: DecimalNumber): DecimalNumber {
    const n = places([a, b]);
    return value(divide(scaled(a, n) * pow(28), scaled(b, n)), 28);
}

export function budget(matrix: readonly (readonly DecimalNumber[])[], c: DecimalNumber[],
                       propagate: (k: DecimalInput) => DCCGumResult,
                       sqrt: (x: DecimalNumber) => DecimalNumber, k: DecimalInput,
                       degrees?: readonly DecimalInput[], probability?: DecimalInput): DCCGumBudget {
    const result = propagate(k);
    const diagonal = c.map((x, i) => mul(mul(x, x), at(at(matrix, i), i)));
    const allocated = diagonal.slice();
    const pairs: DCCGumPair[] = [];
    for (let i = 0; i < c.length; i++) {
        for (let j = i + 1; j < c.length; j++) {
            const covariance = at(at(matrix, i), j);
            if (mantissaOf(covariance) === 0n) continue;
            const half = mul(covariance, mul(at(c, i), at(c, j)));
            allocated[i] = plus(at(allocated, i), half);
            allocated[j] = plus(at(allocated, j), half);
            // A nonzero covariance in a PSD matrix implies two positive variances.
            const left = at(at(matrix, i), i);
            const right = at(at(matrix, j), j);
            const scale = places([left, right, covariance]);
            const rho = root(scaled(covariance, scale) ** 2n * pow(56), scaled(left, scale) * scaled(right, scale));
            const correlation = value(mantissaOf(covariance) < 0n ? -rho : rho, 28);
            pairs.push({ first: i, second: j, covariance, correlation, crossTerm: plus(half, half) });
        }
    }
    const inputs = c.map((sensitivity, i) => {
        const allocatedVariance = at(allocated, i);
        const diagonalVariance = at(diagonal, i);
        const magnitude = sqrt(diagonalVariance);
        return {
            sensitivity, standardUncertainty: sqrt(at(at(matrix, i), i)),
            signedContribution: mantissaOf(sensitivity) < 0n ? negate(magnitude) : magnitude,
            diagonalVariance, allocatedVariance,
            ...(mantissaOf(result.variance) === 0n ? {} : { fraction: fraction(allocatedVariance, result.variance) }),
        };
    });
    if (degrees === undefined || probability === undefined) return { result, inputs, pairs };
    if (degrees.length !== c.length || mantissaOf(result.variance) === 0n) {
        throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected one degree per input and positive output variance.');
    }
    const df = Array.from(degrees, (_, i) => {
        const d = at(degrees, i);
        return d === 'INF' ? 'INF' as const : finiteDegrees(d);
    });
    // Exact rational sum of squared variance terms / degrees. Never floor a rounded estimate.
    const n = places([...diagonal, result.variance]);
    let numerator = 0n;
    let denominator = 1n;
    for (const [i, d] of df.entries()) {
        const v = scaled(at(diagonal, i), n);
        if (d === 'INF' || v === 0n) continue;
        numerator = numerator * mantissaOf(d) + v * v * pow(scaleOf(d)) * denominator;
        denominator *= mantissaOf(d);
    }
    if (numerator && pairs.some(pair => mantissaOf(pair.crossTerm) !== 0n)) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Welch-Satterthwaite requires independent active contributions.');
    }
    const total = scaled(result.variance, n) ** 2n * denominator;
    const table = numerator ? total / numerator : 0n;
    const p = toDecimalNumber(probability);
    return {
        inputs, pairs, result: propagate(factor(p, table)),
        coverage: {
            probability: p, degreesOfFreedom: df,
            effectiveDegreesOfFreedom: numerator ? value(divide(total * pow(28), numerator), 28) : 'INF',
            tableDegreesOfFreedom: numerator ? value(table, 0) : 'INF',
        },
    };
}
