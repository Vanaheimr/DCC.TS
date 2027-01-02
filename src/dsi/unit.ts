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

import {
    EXPONENT_ONE,
    SIPrefix,
    UnitRegistry,
    Units,
    factor,
    isSIPrefix,
    metrologicalValue,
    prefixName,
    sameExponent,
    uncertainty,
    unitById,
    type MetrologicalValue,
    unitExponent,
    unitProduct,
    type DecimalNumber,
    type SIPrefixExponent,
    type StandardUnitId,
    type Uncertainty,
    type UnitDefinition,
    type UnitExponent,
    type UnitFactor,
    type UnitRef,
} from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import { scaleDecimalByPowerOfTen } from './number.js';
import type { DSIQuantityKindPid } from './pids.js';

/**
 * A single factor within a parsed PTB D-SI v2.3.0 unit expression,
 * preserving its per-factor SI prefix and rational exponent
 * (e.g. `\milli\volt` or `\kilo\ohm\tothe{-1}`).
 */
export interface DSIUnitTerm {
    readonly prefix:      SIPrefixExponent;
    readonly unit:        UnitDefinition;
    readonly numerator:   number;
    readonly denominator: number;
}

/**
 * Flexible unit input accepted by D-SI quantity constructors (`DSIUnit` instance or raw D-SI string like `"\volt"`).
 */
export type DSIUnitInput = DSIUnit | string;

const UNIT_ID_TO_DSI: ReadonlyMap<number, string> = new Map<number, string>([
    [Units.One,                    '\\one'],
    [Units.WattHour,               '\\watt\\hour'],
    [Units.Watt,                   '\\watt'],
    [Units.Ampere,                 '\\ampere'],
    [Units.Volt,                   '\\volt'],
    [Units.Percent,                '\\percent'],
    [Units.DegreeCelsius,          '\\degreecelsius'],
    [Units.Second,                 '\\second'],
    [Units.Hertz,                  '\\hertz'],
    [Units.VoltAmpereReactive,     '\\volt\\ampere'],
    [Units.VoltAmpere,             '\\volt\\ampere'],
    [Units.AmpereHour,             '\\ampere\\hour'],
    [Units.VoltAmpereReactiveHour, '\\volt\\ampere\\hour'],
    [Units.Ohm,                    '\\ohm'],
    [Units.Meter,                  '\\metre'],
    [Units.Gram,                   '\\gram'],
    [Units.Kelvin,                 '\\kelvin'],
    [Units.Hour,                   '\\hour'],
    [Units.Minute,                 '\\minute'],
    [Units.Joule,                  '\\joule'],
    [Units.Pascal,                 '\\pascal'],
    [Units.BitPerSecond,           '\\bit\\second\\tothe{-1}'],
    [Units.Siemens,                '\\siemens'],
    [Units.Mole,                   '\\mole'],
    [Units.Candela,                '\\candela'],
    [Units.Newton,                 '\\newton'],
    [Units.Coulomb,                '\\coulomb'],
    [Units.Farad,                  '\\farad'],
    [Units.Weber,                  '\\weber'],
    [Units.Tesla,                  '\\tesla'],
    [Units.Henry,                  '\\henry'],
    [Units.Lumen,                  '\\lumen'],
    [Units.Lux,                    '\\lux'],
    [Units.Becquerel,              '\\becquerel'],
    [Units.Gray,                   '\\gray'],
    [Units.Sievert,                '\\sievert'],
    [Units.Katal,                  '\\katal'],
    [Units.Radian,                 '\\radian'],
    [Units.Steradian,              '\\steradian'],
    [Units.Day,                    '\\day'],
    [Units.Degree,                 '\\degree'],
    [Units.Litre,                  '\\litre'],
    [Units.Tonne,                  '\\tonne'],
    [Units.Permille,               '\\permille'],
    [Units.PartsPerMillion,        '\\ppm'],
    [Units.Bit,                    '\\bit'],
    [Units.Byte,                   '\\byte'],
    [Units.BytePerSecond,          '\\byte\\second\\tothe{-1}'],
    [Units.SquareMeter,            '\\metre\\tothe{2}'],
    [Units.CubicMeter,             '\\metre\\tothe{3}'],
]);

function stdDef(id: StandardUnitId): UnitDefinition {
    return UnitRegistry.standard.byId(id);
}

const DSI_NAME_TO_UNIT: ReadonlyMap<string, UnitDefinition> = new Map<string, UnitDefinition>([
    ['one',             stdDef(Units.One)],
    ['second',          stdDef(Units.Second)],
    ['metre',           stdDef(Units.Meter)],
    ['meter',           stdDef(Units.Meter)],
    ['gram',            stdDef(Units.Gram)],
    ['ampere',          stdDef(Units.Ampere)],
    ['kelvin',          stdDef(Units.Kelvin)],
    ['mole',            stdDef(Units.Mole)],
    ['candela',         stdDef(Units.Candela)],
    ['hertz',           stdDef(Units.Hertz)],
    ['newton',          stdDef(Units.Newton)],
    ['pascal',          stdDef(Units.Pascal)],
    ['joule',           stdDef(Units.Joule)],
    ['watt',            stdDef(Units.Watt)],
    ['coulomb',         stdDef(Units.Coulomb)],
    ['volt',            stdDef(Units.Volt)],
    ['farad',           stdDef(Units.Farad)],
    ['ohm',             stdDef(Units.Ohm)],
    ['siemens',         stdDef(Units.Siemens)],
    ['weber',           stdDef(Units.Weber)],
    ['tesla',           stdDef(Units.Tesla)],
    ['henry',           stdDef(Units.Henry)],
    ['degreecelsius',   stdDef(Units.DegreeCelsius)],
    ['lumen',           stdDef(Units.Lumen)],
    ['lux',             stdDef(Units.Lux)],
    ['becquerel',       stdDef(Units.Becquerel)],
    ['gray',            stdDef(Units.Gray)],
    ['sievert',         stdDef(Units.Sievert)],
    ['katal',           stdDef(Units.Katal)],
    ['radian',          stdDef(Units.Radian)],
    ['steradian',       stdDef(Units.Steradian)],
    ['minute',          stdDef(Units.Minute)],
    ['hour',            stdDef(Units.Hour)],
    ['day',             stdDef(Units.Day)],
    ['degree',          stdDef(Units.Degree)],
    ['litre',           stdDef(Units.Litre)],
    ['liter',           stdDef(Units.Litre)],
    ['tonne',           stdDef(Units.Tonne)],
    ['percent',         stdDef(Units.Percent)],
    ['permille',        stdDef(Units.Permille)],
    ['ppm',             stdDef(Units.PartsPerMillion)],
    ['partspermillion', stdDef(Units.PartsPerMillion)],
    ['var',             stdDef(Units.VoltAmpereReactive)],
    ['bit',             stdDef(Units.Bit)],
    ['byte',            stdDef(Units.Byte)],
]);

const DSI_NAME_TO_PREFIX: ReadonlyMap<string, SIPrefixExponent> = new Map<string, SIPrefixExponent>([
    ['quetta', SIPrefix.Quetta],
    ['ronna',  SIPrefix.Ronna],
    ['yotta',  SIPrefix.Yotta],
    ['zetta',  SIPrefix.Zetta],
    ['exa',    SIPrefix.Exa],
    ['peta',   SIPrefix.Peta],
    ['tera',   SIPrefix.Tera],
    ['giga',   SIPrefix.Giga],
    ['mega',   SIPrefix.Mega],
    ['kilo',   SIPrefix.Kilo],
    ['hecto',  SIPrefix.Hecto],
    ['deca',   SIPrefix.Deca],
    ['deci',   SIPrefix.Deci],
    ['centi',  SIPrefix.Centi],
    ['milli',  SIPrefix.Milli],
    ['micro',  SIPrefix.Micro],
    ['nano',   SIPrefix.Nano],
    ['pico',   SIPrefix.Pico],
    ['femto',  SIPrefix.Femto],
    ['atto',   SIPrefix.Atto],
    ['zepto',  SIPrefix.Zepto],
    ['yocto',  SIPrefix.Yocto],
    ['ronto',  SIPrefix.Ronto],
    ['quecto', SIPrefix.Quecto],
]);

function exponentComponents(exp: UnitExponent): { readonly num: number; readonly den: number } {
    return exp.kind === 'integer'
        ? { num: exp.value, den: 1 }
        : { num: exp.numerator, den: exp.denominator };
}

function tryParseDSITerms(dsiText: string): readonly DSIUnitTerm[] | undefined {
    const trimmed = dsiText.trim();
    if (!trimmed.startsWith('\\')) {
        return undefined;
    }

    const tokens = trimmed
        .split('\\')
        .map(t => t.trim())
        .filter(t => t.length > 0);

    const parsedTerms: DSIUnitTerm[] = [];
    let pending: SIPrefixExponent | undefined;

    for (const token of tokens) {
        const lower = token.toLowerCase();
        if (lower.startsWith('tothe{') && lower.endsWith('}')) {
            if (parsedTerms.length === 0 || pending !== undefined) {
                return undefined;
            }
            const powerBody = token.slice('tothe{'.length, -1).trim();
            const sepIdx    = powerBody.includes('/') ? powerBody.indexOf('/') : powerBody.indexOf('_');
            let num: number;
            let den = 1;

            if (sepIdx >= 0) {
                const numStr = powerBody.slice(0, sepIdx);
                const denStr = powerBody.slice(sepIdx + 1);
                if (!/^[-+]?\d+$/.test(numStr) || !/^\+?\d+$/.test(denStr)) {
                    return undefined;
                }
                num = Number.parseInt(numStr, 10);
                den = Number.parseInt(denStr, 10);
                if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num === 0 || den <= 0) {
                    return undefined;
                }
            } else {
                if (!/^[-+]?\d+$/.test(powerBody)) {
                    return undefined;
                }
                num = Number.parseInt(powerBody, 10);
                if (!Number.isSafeInteger(num) || num === 0) {
                    return undefined;
                }
            }

            const last = parsedTerms[parsedTerms.length - 1];
            if (last === undefined) {
                return undefined;
            }
            parsedTerms[parsedTerms.length - 1] = Object.freeze({
                prefix:      last.prefix,
                unit:        last.unit,
                numerator:   num,
                denominator: den,
            });
            continue;
        }

        if (lower === 'kilogram') {
            if (pending !== undefined) {
                return undefined;
            }
            parsedTerms.push(Object.freeze({
                prefix:      SIPrefix.Kilo,
                unit:        stdDef(Units.Gram),
                numerator:   1,
                denominator: 1,
            }));
            continue;
        }

        const prefix = DSI_NAME_TO_PREFIX.get(lower);
        if (prefix !== undefined) {
            if (pending !== undefined) {
                return undefined;
            }
            pending = prefix;
            continue;
        }

        const unit = DSI_NAME_TO_UNIT.get(lower);
        if (unit === undefined) {
            return undefined;
        }

        parsedTerms.push(Object.freeze({
            prefix:      pending ?? SIPrefix.None,
            unit,
            numerator:   1,
            denominator: 1,
        }));
        pending = undefined;
    }

    if (pending !== undefined || parsedTerms.length === 0) {
        return undefined;
    }

    return Object.freeze(parsedTerms);
}

function buildCollapsedUnitRef(
    terms: readonly DSIUnitTerm[],
    quantityKind?: DSIQuantityKindPid,
    registry: UnitRegistry = UnitRegistry.standard,
): UnitRef {
    const first  = terms[0];
    const second = terms[1];
    const third  = terms[2];

    if (terms.length === 2 &&
        first !== undefined && second !== undefined &&
        first.numerator === 1 && first.denominator === 1 &&
        second.numerator === 1 && second.denominator === 1) {
        if (first.unit.id === Units.Watt && second.unit.id === Units.Hour) {
            return unitById(Units.WattHour, registry);
        }
        if (first.unit.id === Units.Ampere && second.unit.id === Units.Hour) {
            return unitById(Units.AmpereHour, registry);
        }
        if (first.unit.id === Units.Volt && second.unit.id === Units.Ampere) {
            if (quantityKind?.isReactivePower === true) {
                return unitById(Units.VoltAmpereReactive, registry);
            }
            if (quantityKind?.isActivePower === true) {
                return unitById(Units.Watt, registry);
            }
            return unitById(Units.VoltAmpere, registry);
        }
    }

    if (terms.length === 3 &&
        first !== undefined && second !== undefined && third !== undefined &&
        first.numerator === 1 && first.denominator === 1 &&
        second.numerator === 1 && second.denominator === 1 &&
        third.numerator === 1 && third.denominator === 1 &&
        first.unit.id === Units.Volt &&
        second.unit.id === Units.Ampere &&
        third.unit.id === Units.Hour) {
        return unitById(Units.VoltAmpereReactiveHour, registry);
    }

    if (terms.length === 2 &&
        first !== undefined && second !== undefined &&
        first.numerator === 1 && first.denominator === 1 &&
        second.numerator === -1 && second.denominator === 1 &&
        second.unit.id === Units.Second) {
        if (first.unit.id === Units.Bit) {
            return unitById(Units.BitPerSecond, registry);
        }
        if (first.unit.id === Units.Byte) {
            return unitById(Units.BytePerSecond, registry);
        }
    }

    if (terms.length === 1 && first !== undefined) {
        const exp = unitExponent(first.numerator, first.denominator);
        if (sameExponent(exp, EXPONENT_ONE)) {
            return unitById(first.unit.id, registry);
        }
        if (first.unit.id === Units.Meter && exp.kind === 'integer' && exp.value === 2) {
            return unitById(Units.SquareMeter, registry);
        }
        if (first.unit.id === Units.Meter && exp.kind === 'integer' && exp.value === 3) {
            return unitById(Units.CubicMeter, registry);
        }
    }

    const factors: UnitFactor[] = terms.map(t =>
        factor(unitById(t.unit.id, registry), unitExponent(t.numerator, t.denominator)),
    );
    return unitProduct(factors);
}

/**
 * Determines whether an SI prefix on `unit` can be folded directly onto the first D-SI factor
 * without altering the power applied to the prefix.
 */
export function canFoldDSIPrefix(unit: UnitRef): boolean {
    if (unit.kind === 'named') {
        return unit.unit.id !== Units.SquareMeter && unit.unit.id !== Units.CubicMeter;
    }
    const first = unit.factors[0];
    if (first === undefined) {
        return false;
    }
    return first.unit.unit.id !== Units.SquareMeter &&
           first.unit.unit.id !== Units.CubicMeter &&
           sameExponent(first.exponent, EXPONENT_ONE);
}

/**
 * Coerces a {@link DSIUnitInput} into a {@link DSIUnit} instance.
 */
export function toDSIUnit(input: DSIUnitInput): DSIUnit {
    return input instanceof DSIUnit ? input : new DSIUnit(input);
}

/**
 * Represents a PTB D-SI v2.3.0 unit expression (`si:unitType`), preserving the exact XML string
 * verbatim for signature-safe roundtrips while bridging cleanly to `@vanaheimr/metrological-cbor`.
 */
export class DSIUnit {

    readonly text:  string;
    readonly terms: readonly DSIUnitTerm[];

    constructor(text: string, preParsedTerms?: readonly DSIUnitTerm[]) {
        if (text.trim().length === 0) {
            throw new DSIError('ERR_DSI_UNIT_EMPTY', 'A D-SI unit string must not be empty.');
        }
        this.text  = text.trim();
        this.terms = preParsedTerms ?? tryParseDSITerms(this.text) ?? Object.freeze([]);
        Object.freeze(this);
    }

    get isRecognizedSI(): boolean {
        return this.terms.length > 0;
    }

    get isRelativeUncertaintyUnit(): boolean {
        return this.text === '\\one' || this.text === '\\percent' || this.text === '\\ppm';
    }

    static fromMetrological(unit: UnitRef, prefix: number = SIPrefix.None): DSIUnit {
        if (!isSIPrefix(prefix)) {
            throw new DSIError('ERR_DSI_UNIT_SYNTAX', `Invalid SI prefix exponent '${String(prefix)}'.`);
        }

        const factors: readonly { readonly def: UnitDefinition; readonly exponent: UnitExponent }[] =
            unit.kind === 'named'
                ? [{ def: unit.unit, exponent: EXPONENT_ONE }]
                : unit.factors.map(f => ({ def: f.unit.unit, exponent: f.exponent }));

        if (factors.length === 0) {
            throw new DSIError('ERR_DSI_UNIT_EMPTY', 'UnitRef must contain at least one factor.');
        }

        if (prefix !== SIPrefix.None && !canFoldDSIPrefix(unit)) {
            throw new DSIError(
                'ERR_DSI_UNIT_UNSUPPORTED',
                `SI prefix 10^${String(prefix)} cannot be folded directly onto an exponentiated leading D-SI unit factor without changing its power; scale the numeric value to prefix 0 first.`,
            );
        }

        let out = '';
        for (let i = 0; i < factors.length; i++) {
            const entry = factors[i];
            if (entry === undefined) {
                continue;
            }
            const termPrefix: SIPrefixExponent = i === 0 ? prefix : SIPrefix.None;

            if (entry.def.id === Units.Gram && termPrefix === SIPrefix.Kilo) {
                out += '\\kilogram';
            } else {
                const dsiBase = UNIT_ID_TO_DSI.get(entry.def.id);
                if (dsiBase === undefined) {
                    throw new DSIError(
                        'ERR_DSI_UNIT_UNSUPPORTED',
                        `Unit '${entry.def.name}' ('${entry.def.symbol}', id=${String(entry.def.id)}) does not have a registered D-SI unit mapping.`,
                    );
                }
                if (termPrefix !== SIPrefix.None) {
                    out += `\\${prefixName(termPrefix).toLowerCase()}`;
                }
                out += dsiBase;
            }

            const { num, den } = exponentComponents(entry.exponent);
            if (num !== 1 || den !== 1) {
                out += den === 1
                    ? `\\tothe{${String(num)}}`
                    : `\\tothe{${String(num)}/${String(den)}}`;
            }
        }

        return new DSIUnit(out, tryParseDSITerms(out));
    }

    tryToMetrologicalUnit(
        options?: {
            readonly quantityKind?: DSIQuantityKindPid | undefined;
            readonly registry?:     UnitRegistry | undefined;
        },
    ): { readonly unit: UnitRef; readonly prefix: SIPrefixExponent } | undefined {
        const first = this.terms[0];
        if (first === undefined) {
            return undefined;
        }
        if (first.prefix !== SIPrefix.None && (first.numerator !== 1 || first.denominator !== 1)) {
            return undefined;
        }
        for (let i = 1; i < this.terms.length; i++) {
            const term = this.terms[i];
            if (term !== undefined && term.prefix !== SIPrefix.None) {
                return undefined;
            }
        }
        return {
            unit:   buildCollapsedUnitRef(this.terms, options?.quantityKind, options?.registry),
            prefix: first.prefix,
        };
    }

    tryCreateMetrologicalValue(
        rawValue: DecimalNumber,
        rawUncertainty?: Uncertainty,
        options?: {
            readonly quantityKind?: DSIQuantityKindPid | undefined;
            readonly registry?:     UnitRegistry | undefined;
        },
    ): MetrologicalValue | undefined {
        const direct = this.tryToMetrologicalUnit(options);
        if (direct !== undefined) {
            return metrologicalValue({
                value:       rawValue,
                unit:        direct.unit,
                prefix:      direct.prefix,
                uncertainty: rawUncertainty,
            });
        }

        if (this.terms.length === 0) {
            return undefined;
        }

        let totalExponent = 0;
        for (const term of this.terms) {
            if (term.prefix === SIPrefix.None) {
                continue;
            }
            if (term.unit.affine) {
                return undefined;
            }
            const weighted = term.prefix * term.numerator;
            if (weighted % term.denominator !== 0) {
                return undefined;
            }
            totalExponent += weighted / term.denominator;
        }

        const collapsedUnit = buildCollapsedUnitRef(this.terms, options?.quantityKind, options?.registry);
        if (collapsedUnit.kind === 'named' && collapsedUnit.unit.affine && totalExponent !== 0) {
            return undefined;
        }

        if (isSIPrefix(totalExponent)) {
            return metrologicalValue({
                value:       rawValue,
                unit:        collapsedUnit,
                prefix:      totalExponent,
                uncertainty: rawUncertainty,
            });
        }

        try {
            const scaledValue = scaleDecimalByPowerOfTen(rawValue, totalExponent);
            const scaledUncertainty = rawUncertainty !== undefined
                ? uncertainty({
                    magnitude:           scaleDecimalByPowerOfTen(rawUncertainty.magnitude, totalExponent),
                    coverageFactor:      rawUncertainty.coverageFactor,
                    coverageProbability: rawUncertainty.coverageProbability,
                    distribution:        rawUncertainty.distribution,
                    degreesOfFreedom:    rawUncertainty.degreesOfFreedom,
                })
                : undefined;

            return metrologicalValue({
                value:       scaledValue,
                unit:        collapsedUnit,
                prefix:      SIPrefix.None,
                uncertainty: scaledUncertainty,
            });
        } catch {
            return undefined;
        }
    }

    equals(other: DSIUnit | undefined): boolean {
        return this.text === other?.text;
    }

    toString(): string {
        return this.text;
    }

}
