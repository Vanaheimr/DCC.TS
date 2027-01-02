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

import { compareDecimal, mantissaOf, scaleOf, type DecimalNumber } from '@vanaheimr/metrological-cbor';
import { toDecimalNumber, type DecimalInput } from '../dsi/number.js';
import { DCCMetrologyError } from '../errors.js';
import { pow, value } from './monteCarloMath.js';
import { bigintSqrtFloor } from './quantities.js';

// Two-sided central probability. Keep guard digits through cancellation at x=14.
const grid = pow(108);
const pi = 3141592653589793238462643383279502884197169399375105820974944592307816406286n * pow(33);

function atan(x: bigint): bigint {
    if (x > grid) return pi / 2n - atan(grid * grid / x);
    const y = x * grid / (grid + bigintSqrtFloor(grid * grid + x * x));
    let sum = 0n;
    for (let term = y, i = 1n; term !== 0n; i += 2n) {
        sum += term / i;
        term = -term * y * y / (grid * grid);
    }
    return 2n * sum;
}

// Substitute x = sqrt(n) tan(theta) and integrate cos(theta)^(n-1) by parts.
function central(x: bigint, n: bigint): bigint {
    const square = n * grid * grid;
    const d = square + x * x;
    const odd = n % 2n !== 0n;
    const sine = x * grid / bigintSqrtFloor(d);
    let sum = odd ? atan(x * grid / bigintSqrtFloor(square)) : sine;
    let term = odd ? x * bigintSqrtFloor(square) * grid / d : sine;
    if (odd && n >= 3n) sum += term;
    for (let i = odd ? 3n : 2n; i < n; i += 2n) {
        term = term * (i - 1n) * square / (i * d);
        sum += term;
    }
    return odd ? sum * 2n * grid / pi : sum;
}

// For n >= 512 the binomial series converges on [0,14]. n=0 denotes the
// Gaussian limit. Normalizing at 14 loses less than 1e-32 central probability.
function integral(x: bigint, n: bigint): bigint {
    let sum = grid;
    let term = grid;
    for (let i = 1n; term !== 0n; i++) {
        const a = n === 0n ? 1n : n + 2n * i - 1n;
        const b = n === 0n ? 1n : n;
        term = -term * x * x * a / (2n * i * b * grid * grid);
        sum += term / (2n * i + 1n);
    }
    return x * sum / grid;
}

export function finiteDegrees(input: DecimalInput): DecimalNumber {
    const degrees = toDecimalNumber(input);
    if (compareDecimal(degrees, value(1n, 0)) < 0 || scaleOf(degrees) > 28 ||
        compareDecimal(degrees, value(pow(28), 0)) > 0) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected degrees in [1, 1e28] with at most 28 decimal places.');
    }
    return degrees;
}

export function factor(probability: DecimalNumber, n: bigint): DecimalNumber {
    if (scaleOf(probability) > 28 || compareDecimal(probability, value(1n, 12)) < 0 ||
        compareDecimal(probability, value(999999999999n, 12)) > 0) {
        throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Expected central probability in [1e-12, 1 - 1e-12].');
    }
    const p = mantissaOf(probability) * pow(108 - scaleOf(probability));
    const series = n === 0n || n >= 512n;
    const target = series ? integral(14n * grid, n) * p / grid : p;
    const below = (x: bigint): boolean => (series ? integral(x, n) : central(x, n)) < target;
    // Search on the result grid and test the midpoint for nearest rounding.
    const step = pow(92);
    let lo = 0n;
    let hi = pow(16);
    while (below(hi * step)) {
        if (hi >= (series ? 8n : pow(12)) * pow(16)) {
            throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Student-t quantile not bracketed.');
        }
        hi *= 2n;
    }
    while (hi - lo > 1n) {
        const mid = (lo + hi) / 2n;
        if (below(mid * step)) lo = mid;
        else hi = mid;
    }
    return value(below((lo + hi) * step / 2n) ? hi : lo, 16);
}

/** Two-sided Student-t coverage factor, truncating degrees per JCGM 100 G.6.4. */
export function studentFactor(probability: DecimalInput, degreesOfFreedom: DecimalInput): DecimalNumber {
    const df = degreesOfFreedom === 'INF' ? undefined : finiteDegrees(degreesOfFreedom);
    return factor(toDecimalNumber(probability), df ? mantissaOf(df) / pow(scaleOf(df)) : 0n);
}
