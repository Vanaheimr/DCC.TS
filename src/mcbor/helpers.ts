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
    MAX_DECIMAL_EXPONENT,
    cbor,
    decimal,
    integer,
    type CborValue,
    type DecimalNumber,
} from '@vanaheimr/metrological-cbor';
import type { DCCReferenceAttributes } from '../dcc/common.js';
import type { DCCAttributedList } from '../dcc/measurementResults.js';
import type {
    DSICorrelationValue,
    DSIDegreesOfFreedom,
    DSIProbability,
} from '../dsi/number.js';
import { formatPositionalDecimal, isDSINegativeZero, parseDSIDecimal } from '../dsi/number.js';
import { DCCMcborError } from '../errors.js';
import {
    XML_NAMESPACE_URI,
    qname,
    xmlAttribute,
    xmlComment,
    xmlText,
    type XmlAttribute,
    type XmlElement,
    type XmlNamespaceDeclaration,
    type XmlNode,
} from '../xml/ast.js';
import { NamespaceBindings, NamespaceScope, scopedElement } from '../xml/scope.js';

export type CborEntry = cbor.CborEntry;
export type CborMap   = cbor.CborMap;

/** RFC 8949 Decimal Fraction CBOR Tag. */
export const DECIMAL_FRACTION_TAG = 4;

// ---------------------------------------------------------------------------
// Low-Level Deterministic CBOR Map & Primitive Helpers
// ---------------------------------------------------------------------------

export function pushOptText(entries: CborEntry[], key: string, value: string | undefined): void {
    if (value !== undefined) {
        entries.push([cbor.text(key), cbor.text(value)]);
    }
}

export function pushOptNonEmptyText(entries: CborEntry[], key: string, value: string | undefined): void {
    if (value !== undefined && value.length > 0) {
        entries.push([cbor.text(key), cbor.text(value)]);
    }
}

export function pushOptBool(entries: CborEntry[], key: string, value: boolean | undefined): void {
    if (value !== undefined) {
        entries.push([cbor.text(key), cbor.bool(value)]);
    }
}

export function pushOptInt(entries: CborEntry[], key: string, value: number | bigint | undefined): void {
    if (value !== undefined) {
        entries.push([cbor.text(key), cbor.int(value)]);
    }
}

export function pushOptArray<T>(
    entries: CborEntry[],
    key: string,
    items: readonly T[] | undefined,
    encodeItem: (item: T) => CborValue,
): void {
    if (items !== undefined && items.length > 0) {
        entries.push([cbor.text(key), cbor.array(items.map(encodeItem))]);
    }
}

export function pushRefAttrs(
    entries: CborEntry[],
    attrs: DCCReferenceAttributes | undefined,
    extra?: { readonly index?: number | undefined; readonly listDimension?: number | undefined },
): void {
    if (attrs !== undefined) {
        pushOptText(entries, 'id', attrs.id);
        pushOptArray(entries, 'refId', attrs.refId, cbor.text);
        pushOptArray(entries, 'refType', attrs.refType, cbor.text);
    }
    if (extra !== undefined) {
        pushOptInt(entries, 'index', extra.index);
        pushOptInt(entries, 'listDimension', extra.listDimension);
    }
}

export function invalidMcbor(message: string, cause?: unknown): DCCMcborError {
    return new DCCMcborError('ERR_MCBOR_INVALID', message, cause !== undefined ? { cause } : undefined);
}

export function expectMap(val: CborValue | undefined, what: string): Map<string, CborValue> {
    if (val?.type !== 'map') {
        throw invalidMcbor(`Expected CBOR map for ${what}.`);
    }
    const out = new Map<string, CborValue>();
    for (const [k, v] of val.entries) {
        if (k.type !== 'text') {
            throw invalidMcbor(`Expected text map key in ${what}, got ${k.type}.`);
        }
        out.set(k.value, v);
    }
    return out;
}

export function reqField(map: ReadonlyMap<string, CborValue>, key: string, what: string): CborValue {
    const val = map.get(key);
    if (val === undefined) {
        throw invalidMcbor(`Missing required field '${key}' in ${what}.`);
    }
    return val;
}

export function expectText(val: CborValue | undefined, what: string): string {
    if (val?.type !== 'text') {
        throw invalidMcbor(`Expected text string for ${what}.`);
    }
    return val.value;
}

export function optText(map: ReadonlyMap<string, CborValue>, key: string, what: string): string | undefined {
    const val = map.get(key);
    return val !== undefined ? expectText(val, `${what}.${key}`) : undefined;
}

export function reqText(map: ReadonlyMap<string, CborValue>, key: string, what: string): string {
    return expectText(reqField(map, key, what), `${what}.${key}`);
}

export function expectBool(val: CborValue | undefined, what: string): boolean {
    if (val?.type !== 'bool') {
        throw invalidMcbor(`Expected boolean for ${what}.`);
    }
    return val.value;
}

export function optBool(map: ReadonlyMap<string, CborValue>, key: string, what: string): boolean | undefined {
    const val = map.get(key);
    return val !== undefined ? expectBool(val, `${what}.${key}`) : undefined;
}

export function reqBool(map: ReadonlyMap<string, CborValue>, key: string, what: string): boolean {
    return expectBool(reqField(map, key, what), `${what}.${key}`);
}

export function expectBytes(val: CborValue | undefined, what: string): Uint8Array {
    if (val?.type !== 'bytes') {
        throw invalidMcbor(`Expected byte string for ${what}.`);
    }
    return val.value;
}

export function expectSafeInt(val: CborValue | undefined, what: string): number {
    if (val?.type !== 'int') {
        throw invalidMcbor(`Expected integer for ${what}.`);
    }
    if (val.value > BigInt(Number.MAX_SAFE_INTEGER) || val.value < BigInt(Number.MIN_SAFE_INTEGER)) {
        throw invalidMcbor(`Integer out of safe range for ${what}: ${val.value.toString()}.`);
    }
    return Number(val.value);
}

export function expectNonNegSafeInt(val: CborValue | undefined, what: string): number {
    const n = expectSafeInt(val, what);
    if (n < 0) {
        throw invalidMcbor(`Expected non-negative integer for ${what}, got ${n}.`);
    }
    return n;
}

export function optSafeInt(map: ReadonlyMap<string, CborValue>, key: string, what: string): number | undefined {
    const val = map.get(key);
    return val !== undefined ? expectSafeInt(val, `${what}.${key}`) : undefined;
}

export function optNonNegSafeInt(map: ReadonlyMap<string, CborValue>, key: string, what: string): number | undefined {
    const val = map.get(key);
    return val !== undefined ? expectNonNegSafeInt(val, `${what}.${key}`) : undefined;
}

export function expectArray(val: CborValue | undefined, what: string, allowEmpty = false): readonly CborValue[] {
    if (val?.type !== 'array') {
        throw invalidMcbor(`Expected CBOR array for ${what}.`);
    }
    if (!allowEmpty && val.items.length === 0) {
        throw invalidMcbor(`Expected non-empty CBOR array for ${what}.`);
    }
    return val.items;
}

export function optArray<T>(
    map: ReadonlyMap<string, CborValue>,
    key: string,
    what: string,
    decodeItem: (item: CborValue) => T,
    allowEmpty = false,
): T[] | undefined {
    const val = map.get(key);
    if (val === undefined) {
        return undefined;
    }
    return expectArray(val, `${what}.${key}`, allowEmpty).map(decodeItem);
}

export function reqArray<T>(
    map: ReadonlyMap<string, CborValue>,
    key: string,
    what: string,
    decodeItem: (item: CborValue) => T,
    allowEmpty = false,
): T[] {
    return expectArray(reqField(map, key, what), `${what}.${key}`, allowEmpty).map(decodeItem);
}

export function readRefAttrs(map: ReadonlyMap<string, CborValue>, what: string): DCCReferenceAttributes {
    const id      = optText(map, 'id', what);
    const refId   = optArray(map, 'refId', what, item => expectText(item, `${what}.refId[]`));
    const refType = optArray(map, 'refType', what, item => expectText(item, `${what}.refType[]`));
    return {
        ...(id !== undefined      ? { id }      : {}),
        ...(refId !== undefined   ? { refId }   : {}),
        ...(refType !== undefined ? { refType } : {}),
    };
}

// ---------------------------------------------------------------------------
// §3.1 Exact Decimals & IEEE Non-Finite Tokens (DsiNumber)
// ---------------------------------------------------------------------------

export function encodeDsiDecimal(num: DecimalNumber): CborValue {
    if (isDSINegativeZero(num)) {
        const token = formatPositionalDecimal(num);
        if (token.length > 31) throw invalidMcbor('Negative zero exceeds 28 fractional digits.');
        return cbor.text(token);
    }
    if (num.kind === 'int') {
        return cbor.int(num.value);
    }
    return cbor.tag(
        DECIMAL_FRACTION_TAG,
        cbor.array([cbor.int(num.exponent), cbor.int(num.mantissa)]),
    );
}

export function decodeDsiDecimal(item: CborValue, what: string): DecimalNumber {
    if (item.type === 'text') {
        if (!/^-0(?:\.0{1,28})?$/.test(item.value)) throw invalidMcbor('Invalid negative zero in ' + what);
        return parseDSIDecimal(item.value);
    }
    if (item.type === 'int') {
        return integer(item.value);
    }
    if (cbor.isTagged(item, DECIMAL_FRACTION_TAG)) {
        const pair = expectArray(item.value, `${what} decimal fraction`);
        if (pair.length !== 2) {
            throw invalidMcbor(`Decimal fraction Tag 4 in ${what} must have 2 elements [exponent, mantissa].`);
        }
        const expItem  = pair[0];
        const mantItem = pair[1];
        if (expItem?.type !== 'int' || mantItem?.type !== 'int') {
            throw invalidMcbor(`Decimal fraction Tag 4 in ${what} requires integer exponent and mantissa.`);
        }
        if (expItem.value > BigInt(MAX_DECIMAL_EXPONENT) || expItem.value < -BigInt(MAX_DECIMAL_EXPONENT)) {
            throw invalidMcbor(`Decimal exponent ${expItem.value.toString()} in ${what} exceeds supported bounds.`);
        }
        try {
            return decimal(mantItem.value, Number(expItem.value));
        } catch (err) {
            throw invalidMcbor(`Invalid decimal fraction in ${what}: ${err instanceof Error ? err.message : String(err)}`, err);
        }
    }
    throw invalidMcbor(`Expected integer or Tag 4 decimal fraction for ${what}, got ${item.type}.`);
}

export function encodeDsiProbability(prob: DSIProbability): CborValue {
    if (prob === 'NaN') {
        return cbor.float(Number.NaN, 2);
    }
    return encodeDsiDecimal(prob);
}

export function decodeDsiProbability(item: CborValue, what: string): DSIProbability {
    if (item.type === 'float' && Number.isNaN(item.value)) {
        return 'NaN';
    }
    return decodeDsiDecimal(item, what);
}

export function encodeDsiDof(dof: DSIDegreesOfFreedom): CborValue {
    if (dof === 'NaN') {
        return cbor.float(Number.NaN, 2);
    }
    if (dof === 'INF') {
        return cbor.float(Number.POSITIVE_INFINITY, 2);
    }
    return encodeDsiDecimal(dof);
}

export function decodeDsiDof(item: CborValue, what: string): DSIDegreesOfFreedom {
    if (item.type === 'float') {
        if (Number.isNaN(item.value)) {
            return 'NaN';
        }
        if (item.value === Number.POSITIVE_INFINITY) {
            return 'INF';
        }
        throw invalidMcbor(`Invalid float value ${String(item.value)} for ${what} (only NaN or +INF allowed).`);
    }
    return decodeDsiDecimal(item, what);
}

export function encodeDsiCorrelation(corr: DSICorrelationValue): CborValue {
    if (corr === 'NaN') {
        return cbor.float(Number.NaN, 2);
    }
    return encodeDsiDecimal(corr);
}

export function decodeDsiCorrelation(item: CborValue, what: string): DSICorrelationValue {
    if (item.type === 'float' && Number.isNaN(item.value)) {
        return 'NaN';
    }
    return decodeDsiDecimal(item, what);
}

// ---------------------------------------------------------------------------
// §3.3 Attributed List Containers
// ---------------------------------------------------------------------------

export function hasAnyRefAttr(attrs: DCCReferenceAttributes | undefined): boolean {
    return attrs !== undefined && (
        attrs.id !== undefined ||
        (attrs.refId !== undefined && attrs.refId.length > 0) ||
        (attrs.refType !== undefined && attrs.refType.length > 0)
    );
}

export function encodeAttributedList<T>(
    items: readonly T[],
    attrs: DCCReferenceAttributes | undefined,
    encodeItem: (item: T) => CborValue,
): CborValue {
    const encodedItems = cbor.array(items.map(encodeItem));
    if (!hasAnyRefAttr(attrs)) {
        return encodedItems;
    }
    const entries: CborEntry[] = [[cbor.text('items'), encodedItems]];
    pushRefAttrs(entries, attrs);
    return cbor.map(entries);
}

export function decodeAttributedList<T>(
    val: CborValue,
    what: string,
    decodeItem: (item: CborValue) => T,
): DCCAttributedList<T> {
    if (val.type === 'array') {
        return {
            items: expectArray(val, what).map(decodeItem),
        };
    }
    const map   = expectMap(val, what);
    const items = reqArray(map, 'items', what, decodeItem);
    const refs  = readRefAttrs(map, what);
    return {
        items,
        ...refs,
    };
}

// ---------------------------------------------------------------------------
// §3.4 Arbitrary Foreign XML AST (XmlAstNode)
// ---------------------------------------------------------------------------

const ROOT_XML_PREFIX_SCOPE: Readonly<Record<string, string>> = Object.freeze({
    dcc: 'https://ptb.de/dcc',
    si:  'https://ptb.de/si',
    xml: XML_NAMESPACE_URI,
});

export function encodeXmlAstNode(el: XmlElement): CborMap {
    return encodeXmlAstNodeScoped(el, '', new NamespaceBindings(ROOT_XML_PREFIX_SCOPE));
}

function encodeXmlAstNodeScoped(
    el: XmlElement,
    inheritedDefaultNs: string,
    prefixes: NamespaceBindings,
): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), cbor.text(el.name.localName)],
    ];
    pushOptNonEmptyText(entries, 'ns', el.name.namespaceUri);
    pushOptNonEmptyText(entries, 'prefix', el.name.prefix);

    let nextDefault = inheritedDefaultNs;
    const mark      = prefixes.mark();
    const nsDecls: Array<readonly [string, string]> = [];

    for (const d of el.namespaceDeclarations) {
        if (d.prefix === '') {
            nextDefault = d.namespaceUri;
        } else {
            prefixes.set(d.prefix, d.namespaceUri);
        }
        nsDecls.push([d.prefix, d.namespaceUri]);
    }

    if (el.name.namespaceUri.length > 0) {
        if (el.name.prefix.length === 0) {
            if (nextDefault !== el.name.namespaceUri) {
                nsDecls.push(['', el.name.namespaceUri]);
                nextDefault = el.name.namespaceUri;
            }
        } else if (prefixes.get(el.name.prefix) !== el.name.namespaceUri) {
            nsDecls.push([el.name.prefix, el.name.namespaceUri]);
            prefixes.set(el.name.prefix, el.name.namespaceUri);
        }
    }

    for (const a of el.attributes) {
        if (a.name.namespaceUri.length > 0 && a.name.prefix.length > 0 && a.name.prefix !== 'xml') {
            if (prefixes.get(a.name.prefix) !== a.name.namespaceUri) {
                nsDecls.push([a.name.prefix, a.name.namespaceUri]);
                prefixes.set(a.name.prefix, a.name.namespaceUri);
            }
        }
    }

    if (nsDecls.length > 0) {
        const nsEntries: CborEntry[] = nsDecls.map(([p, u]) => [
            cbor.text(p),
            cbor.text(u),
        ]);
        entries.push([cbor.text('nsDecls'), cbor.map(nsEntries)]);
    }

    if (el.attributes.length > 0) {
        const attrItems: CborValue[] = el.attributes.map(a => {
            const aEntries: CborEntry[] = [
                [cbor.text('name'), cbor.text(a.name.localName)],
                [cbor.text('value'), cbor.text(a.value)],
            ];
            pushOptNonEmptyText(aEntries, 'ns', a.name.namespaceUri);
            pushOptNonEmptyText(aEntries, 'prefix', a.name.prefix);
            return cbor.map(aEntries);
        });
        entries.push([cbor.text('attrs'), cbor.array(attrItems)]);
    }

    if (el.children.length > 0) {
        const childItems: CborValue[] = el.children.map(child => {
            switch (child.kind) {
                case 'element':
                    return encodeXmlAstNodeScoped(child, nextDefault, prefixes);
                case 'text':
                    if (child.isCData === true) {
                        return cbor.map([[cbor.text('cdata'), cbor.text(child.value)]]);
                    }
                    return cbor.text(child.value);
                case 'comment':
                    return cbor.map([[cbor.text('comment'), cbor.text(child.value)]]);
            }
        });
        entries.push([cbor.text('children'), cbor.array(childItems)]);
    }

    prefixes.restore(mark);
    return cbor.map(entries);
}

// A new root scope for every tree, since the scope carries the copy budget.
const rootXmlScope = (): NamespaceScope => new NamespaceScope(
    Object.entries(ROOT_XML_PREFIX_SCOPE).map(([prefix, namespaceUri]) => ({ prefix, namespaceUri })),
);

export function decodeXmlAstNode(val: CborValue, parentScope: NamespaceScope = rootXmlScope()): XmlElement {
    const map    = expectMap(val, 'XmlAstNode');
    const name   = reqText(map, 'name', 'XmlAstNode');
    const ns     = optText(map, 'ns', 'XmlAstNode') ?? '';
    const prefix = optText(map, 'prefix', 'XmlAstNode') ?? '';

    const nsDecls: XmlNamespaceDeclaration[] = [];
    const nsDeclsVal = map.get('nsDecls');
    if (nsDeclsVal !== undefined) {
        if (nsDeclsVal.type !== 'map' || nsDeclsVal.entries.length === 0) {
            throw invalidMcbor('XmlAstNode.nsDecls must be a non-empty CBOR map.');
        }
        for (const [k, v] of nsDeclsVal.entries) {
            const p = expectText(k, 'XmlAstNode.nsDecls key');
            const u = expectText(v, 'XmlAstNode.nsDecls value');
            nsDecls.push(Object.freeze({ prefix: p, namespaceUri: u }));
        }
    }
    const added = ns.length > 0 ? [...nsDecls, { prefix, namespaceUri: ns }] : nsDecls;
    const scope = added.length > 0 ? new NamespaceScope(added, parentScope) : parentScope;

    const attrs: XmlAttribute[] = [];
    const attrsVal = map.get('attrs');
    if (attrsVal !== undefined) {
        for (const attrItem of expectArray(attrsVal, 'XmlAstNode.attrs')) {
            const aMap    = expectMap(attrItem, 'XmlAstAttr');
            const aName   = reqText(aMap, 'name', 'XmlAstAttr');
            const aVal    = reqText(aMap, 'value', 'XmlAstAttr');
            const aNs     = optText(aMap, 'ns', 'XmlAstAttr') ?? '';
            const aPrefix = optText(aMap, 'prefix', 'XmlAstAttr') ?? '';
            attrs.push(xmlAttribute(aName, aVal, aNs, aPrefix));
        }
    }

    const children: XmlNode[] = [];
    const childrenVal = map.get('children');
    if (childrenVal !== undefined) {
        for (const childItem of expectArray(childrenVal, 'XmlAstNode.children')) {
            if (childItem.type === 'text') {
                children.push(xmlText(childItem.value, false));
            } else if (childItem.type === 'map') {
                const cMap = expectMap(childItem, 'XmlAstChild');
                if (cMap.size === 1 && cMap.has('cdata')) {
                    children.push(xmlText(reqText(cMap, 'cdata', 'XmlAstChild'), true));
                } else if (cMap.size === 1 && cMap.has('comment')) {
                    children.push(xmlComment(reqText(cMap, 'comment', 'XmlAstChild')));
                } else {
                    children.push(decodeXmlAstNode(childItem, scope));
                }
            } else {
                throw invalidMcbor(`Invalid XmlAstChild CBOR type '${childItem.type}'.`);
            }
        }
    }

    return scopedElement({
        name:                  qname(ns, name, prefix),
        attributes:            Object.freeze(attrs),
        namespaceDeclarations: Object.freeze(nsDecls),
        children:              Object.freeze(children),
    }, scope);
}
