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

import { pow } from './monteCarloMath.js';

// Fixed point. At |z| <= 12 the largest exponential series terms cost at
// most 32 digits of cancellation. Outside this range the tail is < 2e-33.
export const scale = pow(72);
const limit = 12n * scale;
const invRootTwoPi = 398942280401432677939946059934381868475858631164934657665925829670657926n;

function series(z: bigint, integrate: boolean): bigint {
    const exponent = -(z * z) / (2n * scale);
    let sum = scale;
    let term = scale;
    for (let i = 1n; term !== 0n; i++) {
        term = term * exponent / (i * scale);
        sum += integrate ? term / (2n * i + 1n) : term;
    }
    return sum * invRootTwoPi / scale;
}

function cdf(z: bigint): bigint {
    if (z <= -limit) return 0n;
    if (z >= limit) return scale;
    return scale / 2n + z * series(z, true) / scale;
}

/** All coordinates in a call use the same integer grid. */
export interface Bounds {
    lower?: bigint;
    upper?: bigint;
}

export function inside(x: bigint, limits: Bounds): boolean {
    return (limits.lower === undefined || x >= limits.lower) && (limits.upper === undefined || x <= limits.upper);
}

export function normal(limits: Bounds, mean: bigint, u: bigint): bigint {
    if (u === 0n) return inside(mean, limits) ? scale : 0n;
    return (limits.upper === undefined ? scale : cdf((limits.upper - mean) * scale / u)) -
           (limits.lower === undefined ? 0n : cdf((limits.lower - mean) * scale / u));
}

// Positive nodes and weights of the 16-point Gauss-Legendre rule, scaled by 10^29.
const grid = pow(29);
const quadrature = [
    [9501250983763744018531933542n, 18945061045506849628539672321n],
    [28160355077925891323046050146n, 18260341504492358886676366797n],
    [45801677765722738634241944298n, 16915651939500253818931207903n],
    [61787624440264374844667176405n, 14959598881657673208150173055n],
    [75540440835500303389510119485n, 12462897125553387205247628219n],
    [86563120238783174388046789771n, 9515851168249278480992510760n],
    [94457502307323257607798841553n, 6225352393864789286284383699n],
    [98940093499164993259615417345n, 2715245941175409485178057246n],
] as const;

/** Integrate the two disjoint error events in JCGM 106 Annex A.5. */
export function risks(t: Bounds, a: Bounds, mean: bigint, process: bigint, measurement: bigint,
                      bias: bigint): [bigint, bigint] {
    if (process === 0n) {
        const accepted = normal(a, mean + bias, measurement);
        return inside(mean, t) ? [0n, scale - accepted] : [accepted, 0n];
    }

    // Split at every discontinuity. Resolve narrow measurement transitions
    // even if the measuring system is much more precise than the process.
    const cuts = new Set<bigint>();
    function cut(offset: bigint): void {
        const z = offset * scale / process;
        if (z > -limit && z < limit) cuts.add(z);
    }
    for (let i = -12n; i <= 12n; i += 2n) {
        cuts.add(i * scale);
        for (const edge of [a.lower, a.upper]) {
            if (edge !== undefined) cut(edge - mean - bias + i * measurement);
        }
    }
    for (const edge of [t.lower, t.upper]) if (edge !== undefined) cut(edge - mean);
    const points = [...cuts].sort((x, y) => x < y ? -1 : x > y ? 1 : 0);
    const shift = (mean + bias) * scale;
    const bounds: Bounds = {};
    if (a.lower !== undefined) bounds.lower = a.lower * scale;
    if (a.upper !== undefined) bounds.upper = a.upper * scale;
    let consumer = 0n;
    let producer = 0n;
    let left = -limit;
    for (const right of points) {
        if (left === right) continue;
        const center = (left + right) / 2n;
        const half = (right - left) / 2n;
        const x = mean * scale + process * center;
        const conforms = (t.lower === undefined || x >= t.lower * scale) &&
                         (t.upper === undefined || x <= t.upper * scale);
        function error(z: bigint): bigint {
            const accepted = normal(bounds, shift + process * z, measurement * scale);
            return series(z, false) * (conforms ? scale - accepted : accepted) / scale;
        }
        let sum = 0n;
        for (const [node, weight] of quadrature) {
            const offset = half * node / grid;
            sum += weight * (error(center - offset) + error(center + offset));
        }
        const mass = sum * half / (grid * scale);
        if (conforms) producer += mass;
        else consumer += mass;
        left = right;
    }
    return [consumer, producer];
}
