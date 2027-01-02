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

import { compareDecimal as cmp, formatDecimal, mantissaOf, scaleOf, type DecimalNumber } from '@vanaheimr/metrological-cbor';
import { DCCStatementMetaData, type DCCConformityStatus, type DCCQuantity } from '../dcc/measurementResults.js';
import { multiplyDecimal, subtractDecimal, toDecimalNumber, type DecimalInput } from '../dsi/number.js';
import { DSIReal } from '../dsi/real.js';
import { toDSIUnit, type DSIUnit, type DSIUnitInput } from '../dsi/unit.js';
import { DCCMetrologyError } from '../errors.js';
import { DCCConformity, type DCCConformityBounds } from './conformity.js';
import { value } from './monteCarloMath.js';

/** ILAC-G8 binary and non-binary decisions, or explicit DCC pass/noPass and fail/noFail conventions. */
export type DCCDecisionMode = 'binary' | 'nonBinary' | 'passOnly' | 'failOnly';

export function numberText(x: DecimalNumber | undefined): string {
    return x === undefined ? '*' : formatDecimal(value(mantissaOf(x), scaleOf(x)));
}

function interval(limits: DCCConformityBounds): string {
    return `[${numberText(limits.lower)},${numberText(limits.upper)}]`;
}

function equalLists<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
    if (!a || !b) return a === b;
    return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Apply a JCGM 106 decision rule to D-SI readings and issue or check DCC statements. */
export class DCCDecisionRule {
    readonly limits: DCCConformity;
    readonly unit: DSIUnit;
    readonly mode: DCCDecisionMode;
    /** Optional multiplier r in w = r U, where U comes from the reading's expandedMU. */
    readonly expandedMultiplier: DecimalNumber | undefined;
    /** Deterministic description of the agreed parameters for dcc:convention. */
    readonly convention: string;

    /** Choose fixed limits or apply a multiplier to expanded uncertainties on simple limits. */
    constructor(limits: DCCConformity, unit: DSIUnitInput, mode: DCCDecisionMode = 'binary', expandedMultiplier?: DecimalInput) {
        const { tolerance: t, acceptance: a } = limits;
        if (!['binary', 'nonBinary', 'passOnly', 'failOnly'].includes(mode)) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Unknown decision mode.');
        const r = expandedMultiplier === undefined ? undefined : toDecimalNumber(expandedMultiplier);
        if (r && interval(t) !== interval(a)) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Cannot combine fixed and reading-dependent guards.');
        if (mode === 'nonBinary' && ((a.lower && t.lower && cmp(a.lower, t.lower) < 0) ||
            (a.upper && t.upper && cmp(a.upper, t.upper) > 0) || (r && mantissaOf(r) < 0n))) {
            throw new DCCMetrologyError('ERR_METROLOGY_RANGE', 'Non-binary guards must be non-negative.');
        }
        this.limits = limits;
        this.unit = toDSIUnit(unit);
        this.mode = mode;
        this.expandedMultiplier = r;
        const guard = r ? `w=${numberText(r)}*U` : `AL=${interval(a)}`;
        this.convention = `DCC-Decision/1 ${mode} TL=${interval(t)} ${guard} unit=${this.unit.text}`;
        Object.freeze(this);
    }

    /** Resolve the binary limits for this reading, also usable for JCGM 106 risk calculations. */
    limitsFor(reading: DSIReal): DCCConformity {
        if (reading.unit.text !== this.unit.text) throw new DCCMetrologyError('ERR_METROLOGY_UNIT_MISMATCH', 'Reading and limit units differ.');
        if (!this.expandedMultiplier) return this.limits;
        const mu = reading.uncertainty;
        if (mu?.kind !== 'expandedMU' || mantissaOf(mu.valueExpandedMU) < 0n) {
            throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'A reading-dependent guard requires non-negative expandedMU.');
        }
        return DCCConformity.guarded(this.limits.tolerance, multiplyDecimal(this.expandedMultiplier, mu.valueExpandedMU));
    }

    /** For a positive non-binary guard the inner and tolerance edges are conditionalPass
     * and the outer edge is conditionalFail. Zero-width edges are inclusive. */
    decide(reading: DSIReal): DCCConformityStatus {
        return this.decideWithLimits(reading).status;
    }

    /** Return the resolved limits actually used for the reported status. */
    decideWithLimits(reading: DSIReal): { readonly limits: DCCConformity; readonly status: DCCConformityStatus } {
        const limits = this.limitsFor(reading);
        return { limits, status: this.classify(reading, limits) };
    }

    private classify(reading: DSIReal, { tolerance: t, acceptance: a }: DCCConformity): DCCConformityStatus {
        const x = reading.value;
        if (this.mode !== 'nonBinary') {
            if ((a.lower && cmp(x, a.lower) < 0) || (a.upper && cmp(x, a.upper) > 0)) {
                return this.mode === 'passOnly' ? 'noPass' : 'fail';
            }
            return this.mode === 'failOnly' ? 'noFail' : 'pass';
        }
        if (t.lower && a.lower && cmp(x, t.lower) < 0) {
            return cmp(subtractDecimal(t.lower, x), subtractDecimal(a.lower, t.lower)) <= 0 ? 'conditionalFail' : 'fail';
        }
        if (t.upper && a.upper && cmp(x, t.upper) > 0) {
            return cmp(subtractDecimal(x, t.upper), subtractDecimal(t.upper, a.upper)) <= 0 ? 'conditionalFail' : 'fail';
        }
        if ((a.lower && t.lower && cmp(a.lower, t.lower) > 0 && cmp(x, a.lower) <= 0) ||
            (a.upper && t.upper && cmp(a.upper, t.upper) < 0 && cmp(x, a.upper) >= 0)) return 'conditionalPass';
        return 'pass';
    }

    /** Link one status per identified scalar quantity in input order. A singleton uses dcc:conformity. */
    createStatement(quantities: Iterable<DCCQuantity>): DCCStatementMetaData {
        const ids = new Set<string>();
        const statuses: DCCConformityStatus[] = [];
        for (const q of quantities) {
            if (!q.id?.trim() || ids.has(q.id) || q.value.kind !== 'dsi' || !(q.value.quantity instanceof DSIReal)) {
                throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected uniquely identified D-SI real quantities.');
            }
            ids.add(q.id);
            statuses.push(this.decide(q.value.quantity));
        }
        if (!ids.size) throw new DCCMetrologyError('ERR_METROLOGY_INVALID_INPUT', 'Expected at least one quantity.');
        return new DCCStatementMetaData({
            convention: this.convention, refId: [...ids],
            ...(ids.size === 1 ? { conformity: statuses[0] } : { conformityXMLList: statuses }),
        });
    }

    /** Recompute using independently selected quantities. Invalid inputs throw. Mismatches return false. */
    matches(statement: DCCStatementMetaData, quantities: Iterable<DCCQuantity>): boolean {
        const expected = this.createStatement(quantities);
        return statement.convention === this.convention && equalLists(statement.refId, expected.refId) &&
            statement.conformity === expected.conformity && equalLists(statement.conformityXMLList, expected.conformityXMLList);
    }
}
