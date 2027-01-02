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

import { DCCMetrologyError } from '../errors.js';

/** Per-operation work bounds. Adaptive runs reserve the entire requested batch budget. */
export interface DCCSimulationLimits {
    /** Maximum observations or trials (default 1,000,000). */
    readonly maxTrials?: number;
    /** Maximum scalar values across all output vectors (default 2,000,000). */
    readonly maxValues?: number;
}

export const MAX_MATRIX_DIMENSION = 64;

function exceeded(label: string): never {
    throw new DCCMetrologyError('ERR_METROLOGY_LIMIT_EXCEEDED', 'Metrology limit exceeded: ' + label);
}

export function checkDimension(size: number): void {
    if (size > MAX_MATRIX_DIMENSION) exceeded('matrix dimension');
}

export function checkNumericToken(text: string): void {
    // Limit input digits, never the numerical magnitude of a scientific exponent.
    if (text.length > 4096) exceeded('numeric token length');
}

/** Validate the budget once, including for streaming inputs of unknown length. */
export function trialLimit(limits?: DCCSimulationLimits, width = 1, paired = false): number {
    const { maxTrials = 1_000_000, maxValues = 2_000_000 } = limits ?? {};
    if (!Number.isSafeInteger(maxTrials) || maxTrials < 0) exceeded('trial count');
    checkDimension(width);
    if (!Number.isSafeInteger(maxValues) || maxValues < 0) exceeded('sample values');
    if (!width) return maxTrials;
    const capacity = Number(BigInt(maxValues) / BigInt(paired ? 2 * width : width));
    return capacity < maxTrials ? capacity : maxTrials;
}

export function checkTrials(count: number, limits?: DCCSimulationLimits, width = 1, paired = false): void {
    if (!Number.isSafeInteger(count) || count < 0 || count > trialLimit(limits, width, paired)) exceeded('trial count');
}

export function* boundedSamples<T>(source: Iterable<T>, limits?: DCCSimulationLimits, width = 1, paired = false): Generator<T> {
    const budget = trialLimit(limits, width, paired);
    let count = 0;
    for (const sample of source) {
        if (++count > budget) exceeded('sample count');
        yield sample;
    }
}
