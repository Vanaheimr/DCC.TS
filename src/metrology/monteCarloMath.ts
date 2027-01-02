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

import { decimal, integer, mantissaOf, negate, scaleOf, type DecimalNumber } from '@vanaheimr/metrological-cbor';
import { DECIMAL_ZERO as zero, subtractDecimal } from '../dsi/number.js';
import { DCCMetrologyError } from '../errors.js';
import { bigintSqrtFloor } from './quantities.js';

export function at<T>(row: readonly T[], i: number): T {
    const x = row[i];
    if (x === undefined) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Missing sample or matrix entry.');
    return x;
}

export function plus(x: DecimalNumber, y: DecimalNumber): DecimalNumber {
    return subtractDecimal(x, negate(y));
}

export function places(xs: readonly (DecimalNumber | undefined)[]): number {
    let n = 0;
    for (const x of xs) {
        if (x !== undefined && scaleOf(x) > n) {
            n = scaleOf(x);
        }
    }
    return n;
}

export function pow(n: number): bigint { return 10n ** BigInt(n); }
export function scaled(x: DecimalNumber, places: number): bigint { return mantissaOf(x) * pow(places - scaleOf(x)); }
export function value(n: bigint, places: number): DecimalNumber {
    if (n === 0n) return zero;
    while (places > 0 && n % 10n === 0n) {
        n /= 10n;
        places--;
    }
    return places > 0 ? decimal(n, -places) : integer(n * pow(-places));
}

export function divide(n: bigint, d: bigint): bigint {
    if (n < 0n) return -divide(-n, d);
    const q = n / d;
    const r = 2n * (n % d);
    return r > d || (r === d && q % 2n !== 0n) ? q + 1n : q;
}

export function root(n: bigint, d: bigint): bigint {
    const q = bigintSqrtFloor(n / d);
    const r = 4n * n - (2n * q + 1n) ** 2n * d;
    return r > 0n || (r === 0n && q % 2n !== 0n) ? q + 1n : q;
}

// Exact integer moments on a common decimal grid, even for large offsets.
export class Moments {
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

export function tolerance(u: DecimalNumber, digits: number): DecimalNumber {
    const m = mantissaOf(u);
    if (m === 0n) return zero;
    let shift = m.toString().length - digits;
    if (shift > 0 && divide(m, pow(shift)) >= pow(digits)) shift++;
    return value(5n, scaleOf(u) - shift + 1);
}
