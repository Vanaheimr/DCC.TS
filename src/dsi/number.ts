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
import { validCalendar } from '../schemas/calendar.js';
import {
    compareDecimal,
    decimal,
    exponentOf,
    formatDecimal,
    integer,
    isNegative,
    isZero,
    mantissaOf,
    parseDecimal,
    type DecimalNumber,
} from '@vanaheimr/metrological-cbor';
import { DCCMetrologyError, DSIError } from '../errors.js';

/**
 * Flexible, exact decimal input accepted by D-SI constructors.
 *
 * - `DecimalNumber`: used verbatim (`IntegerNumber` or `DecimalFraction`).
 * - `string`: parsed losslessly via {@link parseDSIDecimal} (preserving trailing zeros such as `"800.00"`).
 * - `bigint`: converted to an exact `IntegerNumber`.
 * - `number`: accepted **only** for safe integers (`Number.isSafeInteger`); binary floats are rejected to prevent silent scale/precision loss.
 */
export type DecimalInput = DecimalNumber | string | bigint | number;

/** The sign of a D-SI zero is metadata. Numeric comparison still treats both zeros as equal. */
export function isDSINegativeZero(value: DecimalNumber): boolean {
    return 'negativeZero' in value && value.negativeZero === true && isZero(value);
}

function signedZero(value: DecimalNumber, negative: boolean): DecimalNumber {
    if (!negative || !isZero(value)) return value;
    return Object.freeze({ ...value, negativeZero: true });
}

/**
 * A D-SI coverage probability (`[0, 1]` without scientific notation, or `'NaN'`).
 */
export type DSIProbability = DecimalNumber | 'NaN';

/**
 * A D-SI degrees-of-freedom value (`>= 1` / positive decimal, `'INF'`, or `'NaN'`).
 */
export type DSIDegreesOfFreedom = DecimalNumber | 'INF' | 'NaN';

/**
 * A D-SI correlation coefficient (`[-1, 1]` or `'NaN'`).
 */
export type DSICorrelationValue = DecimalNumber | 'NaN';

export const DECIMAL_ZERO: DecimalNumber      = integer(0n);
export const DECIMAL_ONE: DecimalNumber       = integer(1n);
export const DECIMAL_MINUS_ONE: DecimalNumber = integer(-1n);

const XML_WHITESPACE_SPLIT_RE = /[\t\n\r ]+/;

/**
 * Splits an XSD `xs:list` string by XML whitespace (`space`, `\t`, `\r`, `\n`).
 */
export function splitXmlList(text: string | undefined): string[] {
    if (text === undefined) {
        return [];
    }
    const trimmed = text.trim();
    return trimmed.length === 0 ? [] : trimmed.split(XML_WHITESPACE_SPLIT_RE);
}

/**
 * Joins items into a space-separated XSD `xs:list` string.
 */
export function joinXmlList(items: readonly string[]): string {
    return items.join(' ');
}

/**
 * Coerces a {@link DecimalInput} into a validated exact {@link DecimalNumber}.
 */
export function toDecimalNumber(input: DecimalInput): DecimalNumber {
    if (typeof input === 'object') {
        return input;
    }
    if (typeof input === 'bigint') {
        return integer(input);
    }
    if (typeof input === 'number') {
        if (!Number.isSafeInteger(input)) {
            throw new DSIError(
                'ERR_DSI_NUMBER_SYNTAX',
                `Non-integer JavaScript number (${String(input)}) is rejected to preserve exact metrological precision; pass a decimal string (e.g. "${String(input)}") or DecimalNumber instead.`,
            );
        }
        return signedZero(integer(input), Object.is(input, -0));
    }
    return parseDSIDecimal(input);
}

/**
 * Parses a D-SI finite decimal string (matching `si:decimalType` excluding `NaN`) into an exact {@link DecimalNumber}.
 */
export function parseDSIDecimal(text: string): DecimalNumber {
    const trimmed = text.trim();
    checkNumericToken(trimmed);
    if (trimmed.length === 0 || trimmed.toLowerCase() === 'nan' || trimmed.toLowerCase().endsWith('inf')) {
        throw new DSIError('ERR_DSI_NUMBER_SYNTAX', `'${text}' is not a finite D-SI decimal number.`);
    }

    // Normalize XSD shorthand `.5` -> `0.5` and `5.` -> `5.0` (or `5.e2` -> `5e2`) before delegating to mCBOR parseDecimal
    let normalized = trimmed;
    if (/^[+-]?\.\d/.test(normalized)) {
        normalized = normalized.startsWith('-') || normalized.startsWith('+')
            ? `${normalized[0] ?? ''}0${normalized.slice(1)}`
            : `0${normalized}`;
    } else if (/^[+-]?\d+\.(?:[eE][+-]?\d+)?$/.test(normalized)) {
        normalized = normalized.replace('.', '');
    }

    try {
        return signedZero(parseDecimal(normalized), normalized.startsWith('-'));
    } catch (err) {
        throw new DSIError('ERR_DSI_NUMBER_SYNTAX', `'${text}' is not a valid D-SI decimal value.`, { cause: err });
    }
}

/**
 * Attempts to parse a finite D-SI decimal string, returning `undefined` on failure.
 */
export function tryParseDSIDecimal(text: string | undefined): DecimalNumber | undefined {
    if (text === undefined) {
        return undefined;
    }
    try {
        return parseDSIDecimal(text);
    } catch (error) {
        if (error instanceof DCCMetrologyError) throw error;
        return undefined;
    }
}

/**
 * Formats an exact {@link DecimalNumber} into a `si:decimalType`-valid string,
 * preserving both trailing zeros (`800.00`) and non-negative decimal fraction exponents (`5e2`).
 */
export function formatDSIDecimal(value: DecimalNumber): string {
    if (isDSINegativeZero(value)) return formatPositionalDecimal(value);
    if (value.kind === 'decimal' && value.exponent >= 0) {
        return `${value.mantissa.toString()}e${String(value.exponent)}`;
    }
    return formatDecimal(value);
}

/**
 * Formats a {@link DecimalNumber} strictly in positional (non-scientific) notation.
 */
export function formatPositionalDecimal(value: DecimalNumber): string {
    if (!isDSINegativeZero(value)) return formatDecimal(value);
    return exponentOf(value) >= 0 ? '-0' : '-' + formatDecimal(value);
}

/**
 * Parses a space-separated `si:decimalXMLListType` into a non-empty array of {@link DecimalNumber}s.
 */
export function tryParseDSIDecimalList(text: string | undefined): DecimalNumber[] | undefined {
    const tokens = splitXmlList(text);
    if (tokens.length === 0) {
        return undefined;
    }
    const result: DecimalNumber[] = [];
    for (const token of tokens) {
        const parsed = tryParseDSIDecimal(token);
        if (parsed === undefined) {
            return undefined;
        }
        result.push(parsed);
    }
    return result;
}

/**
 * Parses a space-separated `xs:integer` list into a non-empty array of safe integers.
 */
export function tryParseIntList(text: string | undefined): number[] | undefined {
    const tokens = splitXmlList(text);
    if (tokens.length === 0) {
        return undefined;
    }
    const out: number[] = [];
    for (const token of tokens) {
        if (!/^[-+]?\d+$/.test(token)) {
            return undefined;
        }
        const val = Number.parseInt(token, 10);
        if (!Number.isSafeInteger(val)) {
            return undefined;
        }
        out.push(val);
    }
    return out;
}

/**
 * Parses a `si:probabilityValueType` token (`[0, 1]` without `e`/`E`, or `'NaN'`).
 */
export function tryParseDSIProbability(text: string | undefined): DSIProbability | undefined {
    if (text === undefined) {
        return undefined;
    }
    const trimmed = text.trim();
    if (trimmed.length === 0) {
        return undefined;
    }
    if (trimmed.toLowerCase() === 'nan') {
        return 'NaN';
    }
    if (/[eE]/.test(trimmed)) {
        return undefined;
    }
    const dec = tryParseDSIDecimal(trimmed);
    if (dec === undefined || isNegative(dec) || compareDecimal(dec, DECIMAL_ONE) > 0) {
        return undefined;
    }
    return dec;
}

/**
 * Formats a {@link DSIProbability} (or `undefined`, which becomes `'NaN'`) according to `si:probabilityValueType`.
 */
export function formatDSIProbability(probability: DSIProbability | undefined): string {
    if (probability === undefined || probability === 'NaN') {
        return 'NaN';
    }
    if (isNegative(probability) || compareDecimal(probability, DECIMAL_ONE) > 0) {
        throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', `Coverage probability '${formatPositionalDecimal(probability)}' must lie in [0, 1].`);
    }
    return formatPositionalDecimal(probability);
}

/**
 * Parses an optional `si:dofType` token (`>= 1` / positive, `'INF'`, or `'NaN'`).
 */
export function tryParseDSIDof(text: string | undefined): { readonly ok: true; readonly value: DSIDegreesOfFreedom | undefined } | { readonly ok: false } {
    if (text === undefined || text.trim().length === 0) {
        return { ok: true, value: undefined };
    }
    const trimmed = text.trim();
    if (trimmed.toLowerCase() === 'nan') {
        return { ok: true, value: 'NaN' };
    }
    if (trimmed.toUpperCase() === 'INF') {
        return { ok: true, value: 'INF' };
    }
    const dec = tryParseDSIDecimal(trimmed);
    if (dec === undefined || isNegative(dec) || isZero(dec)) {
        return { ok: false };
    }
    return { ok: true, value: dec };
}

/**
 * Formats a {@link DSIDegreesOfFreedom} according to `si:dofType`.
 */
export function formatDSIDof(dof: DSIDegreesOfFreedom): string {
    if (dof === 'NaN' || dof === 'INF') {
        return dof;
    }
    if (compareDecimal(dof, DECIMAL_ONE) < 0) {
        throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', `D-SI v2.3.0 degreesOfFreedom '${formatPositionalDecimal(dof)}' must be >= 1 (or 'INF' / 'NaN').`);
    }
    return formatPositionalDecimal(dof);
}

/**
 * Parses a correlation token in `[-1, 1]` or `'NaN'`.
 */
export function tryParseDSICorrelation(text: string): DSICorrelationValue | undefined {
    const trimmed = text.trim();
    if (trimmed.toLowerCase() === 'nan') {
        return 'NaN';
    }
    const dec = tryParseDSIDecimal(trimmed);
    if (dec === undefined ||
        compareDecimal(dec, DECIMAL_MINUS_ONE) < 0 ||
        compareDecimal(dec, DECIMAL_ONE) > 0) {
        return undefined;
    }
    return dec;
}

/**
 * Formats a {@link DSICorrelationValue} according to `si:valueCorrelationType`.
 */
export function formatDSICorrelation(corr: DSICorrelationValue): string {
    if (corr === 'NaN') {
        return 'NaN';
    }
    return formatDSIDecimal(corr);
}

/**
 * Validates an XSD `xs:dateTime` lexical string.
 */
export function isValidXsdDateTime(text: string): boolean {
    return validCalendar(text.trim(), 'dateTime');
}

/**
 * Parses a space-separated `si:dateTimeXMLListType` into validated ISO-8601 / XSD dateTime strings.
 */
export function tryParseDateTimeList(text: string | undefined): string[] | undefined {
    const tokens = splitXmlList(text);
    if (tokens.length === 0 || tokens.some(t => !isValidXsdDateTime(t))) {
        return undefined;
    }
    return tokens;
}

// ---------------------------------------------------------------------------
// Exact BigInt Decimal Arithmetic Helpers
// ---------------------------------------------------------------------------

function makeCanonicalDecimal(mantissa: bigint, exponent: number): DecimalNumber {
    if (exponent >= 0) {
        return integer(mantissa * (10n ** BigInt(exponent)));
    }
    return decimal(mantissa, exponent);
}

/**
 * Multiplies a {@link DecimalNumber} by $10^{\text{power}}$ without losing significant digits,
 * normalizing integral results (`exponent >= 0`) to `IntegerNumber` per mCBOR Clause 3.1.
 */
export function scaleDecimalByPowerOfTen(value: DecimalNumber, power: number): DecimalNumber {
    if (power === 0) {
        return value;
    }
    const nextExp = exponentOf(value) + power;
    return signedZero(makeCanonicalDecimal(mantissaOf(value), nextExp), isDSINegativeZero(value));
}

/**
 * Multiplies two exact {@link DecimalNumber}s.
 */
export function multiplyDecimal(left: DecimalNumber, right: DecimalNumber): DecimalNumber {
    const m = mantissaOf(left) * mantissaOf(right);
    return signedProduct(m, exponentOf(left) + exponentOf(right), left, right);
}

function signedProduct(m: bigint, exponent: number, left: DecimalNumber, right: DecimalNumber): DecimalNumber {
    const negative = (isNegative(left) || isDSINegativeZero(left)) !== (isNegative(right) || isDSINegativeZero(right));
    return signedZero(makeCanonicalDecimal(m, exponent), negative);
}

/**
 * Multiplies `value` by a rational decimal factor (such as `3.6` for `kWh -> MJ`) while
 * normalizing unnecessary trailing zero inflation caused by a decimal factor's fractional digits
 * down to at most `max(scale(value), targetMinScale)`.
 */
export function multiplyPreservingScale(value: DecimalNumber, factorValue: DecimalNumber): DecimalNumber {
    const rawMantissa = mantissaOf(value) * mantissaOf(factorValue);
    let rawExp        = exponentOf(value) + exponentOf(factorValue);
    const minExp      = exponentOf(value);

    // Trim factor-induced extra trailing zero if divisible by 10 (e.g. 50.000 * 3.6 = 180.0000 -> 180.000)
    let m = rawMantissa;
    while (rawExp < minExp && m !== 0n && m % 10n === 0n) {
        m      /= 10n;
        rawExp += 1;
    }

    return signedProduct(m, m === 0n ? minExp : rawExp, value, factorValue);
}

/**
 * Subtracts `right` from `left` in exact `bigint` arithmetic.
 */
export function subtractDecimal(left: DecimalNumber, right: DecimalNumber): DecimalNumber {
    const eLeft  = exponentOf(left);
    const eRight = exponentOf(right);
    const minExp = eLeft <= eRight ? eLeft : eRight;
    const mLeft  = mantissaOf(left)  * (10n ** BigInt(eLeft - minExp));
    const mRight = mantissaOf(right) * (10n ** BigInt(eRight - minExp));
    const diff   = mLeft - mRight;
    if (left.kind === 'int' && right.kind === 'int' && minExp === 0) {
        return integer(diff);
    }
    return makeCanonicalDecimal(diff, minExp);
}

/**
 * Absolute value of an exact {@link DecimalNumber}.
 */
export function absDecimal(value: DecimalNumber): DecimalNumber {
    const m = mantissaOf(value);
    if (m >= 0n && !isDSINegativeZero(value)) {
        return value;
    }
    return value.kind === 'int' ? integer(-m) : decimal(-m, value.exponent);
}
