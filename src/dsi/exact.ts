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

import { checkNumericToken } from '../metrology/limits.js';
import { DSIError } from '../errors.js';

// An unbounded decimal exponent is kept separate even for products. A large
// difference of orders never requires allocating the intervening zeroes.
export interface Exact { n: bigint; exponent: bigint }

export function exact(value: string | undefined, shift = 0n): Exact | undefined {
    if (value) checkNumericToken(value);
    if (!value || !/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value)) return undefined;
    const [digits = '', power = '0'] = value.split(/[eE]/);
    const dot = digits.indexOf('.');
    return {
        n: BigInt(digits.replace('.', '')),
        exponent: BigInt(power) + shift - BigInt(dot < 0 ? 0 : digits.length - dot - 1),
    };
}

export function compare(a: Exact | undefined, b: Exact | undefined): number | undefined {
    if (!a || !b) return undefined;
    if (a.n === 0n || b.n === 0n || (a.n < 0n) !== (b.n < 0n)) return a.n === b.n ? 0 : a.n < b.n ? -1 : 1;
    const sign = a.n < 0n ? -1 : 1;
    const x = (a.n < 0n ? -a.n : a.n).toString();
    const y = (b.n < 0n ? -b.n : b.n).toString();
    const delta = a.exponent + BigInt(x.length) - b.exponent - BigInt(y.length);
    if (delta !== 0n) return delta < 0n ? -sign : sign;
    const l = x.padEnd(y.length, '0');
    const r = y.padEnd(x.length, '0');
    return l === r ? 0 : l < r ? -sign : sign;
}

export function product(a: Exact, b: Exact): Exact {
    return { n: a.n * b.n, exponent: a.exponent + b.exponent };
}

export interface Cell { value: Exact | undefined; unit: string | undefined }

function coordinate(unit: string): string | undefined {
    if (unit === '\\one') return '';
    return /^((?:\\(?:quecto|ronto|yocto|zepto|atto|femto|pico|nano|micro|milli|centi|deci|deca|hecto|kilo|mega|giga|tera|peta|exa|zetta|ronna|yotta|quetta))?\\[a-zA-Z]+)\\tothe\{2\}$/.exec(unit)?.[1];
}

function compatible(a: string, b: string, c: string): boolean {
    if (a === b && b === c) return true;
    const x = coordinate(a);
    const y = coordinate(b);
    return x !== undefined && y !== undefined && (x + y === c || y + x === c);
}

// Remove insignificant zeros before finding the common integer scale. Never
// expand an untrusted absolute exponent into a string of zeros.
function canonical(value: Exact, shift: bigint): Exact {
    if (value.n === 0n) return value;
    const digits = value.n.toString();
    const trimmed = digits.replace(/0+$/, '');
    return { n: BigInt(trimmed), exponent: value.exponent + BigInt(digits.length - trimmed.length) - shift };
}

/** Check a nonempty square D-SI matrix. Undefined means the input cannot be compared safely. */
export function positiveSemidefinite(columns: readonly (readonly Cell[])[]): boolean | undefined {
    const n = columns.length;
    // Applying the same decimal scaling to row and column i preserves PSD.
    // Use half the decimal order of the diagonal to handle distant scales.
    const shifts = columns.map((col, i) => {
        const v = col[i]?.value;
        if (!v || v.n === 0n) return 0n;
        const digits = (v.n < 0n ? -v.n : v.n).toString().length;
        return (v.exponent + BigInt(digits)) / 2n;
    });
    const values: Exact[] = [];
    let base: bigint | undefined;
    let top: bigint | undefined;
    for (const [i, col] of columns.entries()) {
        const a = col[i]?.unit;
        for (const [j, cell] of col.entries()) {
            const b = columns[j]?.[j]?.unit;
            if (!cell.value || !a || !b || !cell.unit || !compatible(a, b, cell.unit)) return undefined;
            const v = canonical(cell.value, (shifts[i] ?? 0n) + (shifts[j] ?? 0n));
            values.push(v);
            if (v.n === 0n) continue;
            if (base === undefined || v.exponent < base) base = v.exponent;
            if (top === undefined || v.exponent > top) top = v.exponent;
        }
    }
    if (base === undefined || top === undefined) return true;
    for (const [i, col] of columns.entries()) {
        for (let j = 0; j < i; j++) {
            if (compare(col[j]?.value, columns[j]?.[i]?.value) !== 0) return false;
        }
    }
    if (top - base > 4096n) return undefined;
    const scale = base;
    const matrix = values.map(v => v.n === 0n ? 0n : v.n * 10n ** (v.exponent - scale));
    return eliminate(matrix, n);
}

// Fraction-free symmetric Bareiss elimination on a private lower triangle.
// Every trailing block is a positive multiple of a Schur complement.
// A zero pivot is legal only with a zero residual column. Skip it without
// changing the previous nonzero divisor so singular PSD matrices pass.
function eliminate(matrix: bigint[], n: number): boolean {
    function at(i: number, j: number): bigint {
        const entry = matrix[i * n + j];
        if (entry === undefined) throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'Incomplete covariance matrix.');
        return entry;
    }
    let previous = 1n;
    for (let k = 0; k < n; k++) {
        const pivot = at(k, k);
        if (pivot < 0n) return false;
        if (pivot === 0n) {
            for (let i = k + 1; i < n; i++) if (at(i, k) !== 0n) return false;
            continue;
        }
        for (let i = k + 1; i < n; i++) {
            const column = at(i, k);
            for (let j = k + 1; j <= i; j++) {
                matrix[i * n + j] = (pivot * at(i, j) - column * at(j, k)) / previous;
            }
        }
        previous = pivot;
    }
    return true;
}
