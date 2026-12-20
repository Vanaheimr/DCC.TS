/*
 * Copyright (c) 2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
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
    METROLOGICAL_VALUE_TAG,
    cbor,
    decimal,
    decode,
    encode,
    integer,
    mcborToJson,
    mcborToJsonText,
    metrologicalValueFromCbor,
    metrologicalValueToCbor,
    transform,
    type CborValue,
    type DecodeLimits,
    type DecimalNumber,
    type JsonValue,
    type ToJsonOptions,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';

type CborEntry = cbor.CborEntry;
type CborMap   = cbor.CborMap;
import {
    DCCAdministrativeData,
    DCCCalibrationLaboratory,
    DCCCoreData,
    DCCItem,
    DCCItemList,
    DCCPerformanceLocation,
    DCCRefTypeDefinition,
    DCCReportAmendedSubstituted,
    DCCRespPerson,
    type DCCPerformanceLocationValue,
    type DCCReportChangeType,
} from '../dcc/administrativeData.js';
import { DigitalCalibrationCertificate } from '../dcc/certificate.js';
import {
    DCCByteData,
    DCCContact,
    DCCContactNotStrict,
    DCCEquipmentClass,
    DCCFormula,
    DCCHash,
    DCCIdentification,
    DCCLocation,
    DCCPositionCoordinates,
    DCCPrimitiveQuantity,
    DCCRefList,
    DCCRichContent,
    DCCSoftware,
    DCCText,
    DCCVariable,
    DCCXml,
    type DCCFormulaCodomain,
    type DCCFormulaExpression,
    type DCCIdentificationIssuer,
    type DCCLocationField,
    type DCCPrimitiveQuantityValue,
    type DCCRefEntry,
    type DCCReferenceAttributes,
    type DCCRichContentItem,
    type DCCSoftwareType,
    type DCCStringWithLang,
    type DCCVariableDomain,
} from '../dcc/common.js';
import {
    DCCData,
    DCCFormulaUncertainty,
    DCCInfluenceCondition,
    DCCInformationSource,
    DCCInstrumentQuantity,
    DCCList,
    DCCMeasurand,
    DCCMeasurandSpecification,
    DCCMeasurementResult,
    DCCMeasurementResultList,
    DCCMeasuringEquipment,
    DCCMeasuringEquipmentList,
    DCCQuantity,
    DCCRelativeUncertainty,
    DCCResult,
    DCCStatementMetaData,
    DCCUncertainty,
    DCCUsedMethod,
    type DCCAttributedList,
    type DCCConformityStatus,
    type DCCDataItem,
    type DCCItemStatus,
    type DCCListItem,
    type DCCQuantityValue,
    type DCCRelativeUncertaintyDeprecated,
    type DCCRelativeUncertaintyUnit,
    type DCCUncertaintyContent,
} from '../dcc/measurementResults.js';
import { DSIComplex } from '../dsi/complex.js';
import { DSIConstant } from '../dsi/constant.js';
import { DSIHybrid } from '../dsi/hybrid.js';
import {
    DSIComplexList,
    DSIComplexListXmlList,
    DSIList,
    DSIRealIntervalXmlList,
    DSIRealList,
    DSIRealListXmlList,
    type DSIListMember,
} from '../dsi/lists.js';
import {
    formatDSIDecimal,
    type DSICorrelationValue,
    type DSIDegreesOfFreedom,
    type DSIProbability,
} from '../dsi/number.js';
import { DSIQuantityKindPid, DSIUnitPid, type DSIPidFramework } from '../dsi/pids.js';
import type { AnyDSIQuantity } from '../dsi/quantity.js';
import { DSIReal } from '../dsi/real.js';
import { DSIRealInterval } from '../dsi/realInterval.js';
import {
    DSICorrelations,
    DSICovarianceMatrix,
    DSICoverageIntervalMU,
    DSIDependenciesMU,
    DSIExpandedMU,
    DSIMultiDependenciesMU,
    DSIRegionMU,
    DSIStandardMU,
    covarianceComponent,
    type DSIBivariateUncertainty,
    type DSICovarianceComponent,
    type DSIMultivariateUncertainty,
    type DSIUnivariateUncertainty,
} from '../dsi/uncertainty.js';
import { DCCError, DCCMcborError, DCCXmlError } from '../errors.js';
import {
    XML_NAMESPACE_URI,
    createXmlElement,
    qname,
    xmlAttribute,
    xmlComment,
    xmlText,
    type XmlAttribute,
    type XmlElement,
    type XmlNamespaceDeclaration,
    type XmlNode,
} from '../xml/ast.js';
import { type XmlParseOptions } from '../xml/parser.js';
import { serializeXml } from '../xml/writer.js';

/** IANA media type for binary mCBOR-DCC documents (`MCBOR-DCC.md` §2). */
export const MCBOR_DCC_MEDIA_TYPE = 'application/vnd.ptb.dcc+cbor';

/** Format discriminator string in `DccRootMap` (`MCBOR-DCC.md` §4.1). */
export const MCBOR_DCC_FORMAT = 'mCBOR-DCC';

/** Format version integer in `DccRootMap` (`MCBOR-DCC.md` §4.1). */
export const MCBOR_DCC_FORMAT_VERSION = 1;

/** IANA Self-Described CBOR Tag (`0xd9d9f7`). */
export const SELF_DESCRIBED_CBOR_TAG = 55799;

/** RFC 9052 `COSE_Sign` CBOR Tag (`0xd862`). */
export const COSE_SIGN_TAG = 98;

/** RFC 8949 Decimal Fraction CBOR Tag. */
const DECIMAL_FRACTION_TAG = 4;

/**
 * Options for encoding a {@link DigitalCalibrationCertificate} into deterministic mCBOR-DCC bytes.
 */
export interface EncodeMcborOptions {
    /**
     * When `true`, silently drops non-canonical `<ds:Signature>` XML blocks instead of throwing
     * `DCCXmlError('ERR_NON_CANONICAL_SIGNED_XML')` (`MCBOR-DCC.md` §5.2).
     */
    readonly stripNonCanonicalXmlSignatures?: boolean | undefined;
    /** Optional unit registry passed when checking CBOR Tag 44252 bijectivity. */
    readonly registry?:                       UnitRegistry | undefined;
}

/**
 * Options for decoding a {@link DigitalCalibrationCertificate} from deterministic mCBOR-DCC bytes.
 */
export interface DecodeMcborOptions {
    /** Optional CBOR decoder resource limits. */
    readonly limits?:   Partial<DecodeLimits> | undefined;
    /** Optional unit registry used to resolve CBOR Tag 44252 units. */
    readonly registry?: UnitRegistry | undefined;
}

/**
 * Options for {@link DigitalCalibrationCertificate.parseAuto}.
 */
export interface ParseAutoOptions extends DecodeMcborOptions {
    /** Optional XML parser options when the input is detected as DCC-XML. */
    readonly xml?: XmlParseOptions | undefined;
}

// ---------------------------------------------------------------------------
// Low-Level Deterministic CBOR Map & Primitive Helpers
// ---------------------------------------------------------------------------

function pushOptText(entries: CborEntry[], key: string, value: string | undefined): void {
    if (value !== undefined) {
        entries.push([cbor.text(key), cbor.text(value)]);
    }
}

function pushOptNonEmptyText(entries: CborEntry[], key: string, value: string | undefined): void {
    if (value !== undefined && value.length > 0) {
        entries.push([cbor.text(key), cbor.text(value)]);
    }
}

function pushOptBool(entries: CborEntry[], key: string, value: boolean | undefined): void {
    if (value !== undefined) {
        entries.push([cbor.text(key), cbor.bool(value)]);
    }
}

function pushOptInt(entries: CborEntry[], key: string, value: number | bigint | undefined): void {
    if (value !== undefined) {
        entries.push([cbor.text(key), cbor.int(value)]);
    }
}

function pushOptArray<T>(
    entries: CborEntry[],
    key: string,
    items: readonly T[] | undefined,
    encodeItem: (item: T) => CborValue,
): void {
    if (items !== undefined && items.length > 0) {
        entries.push([cbor.text(key), cbor.array(items.map(encodeItem))]);
    }
}

function pushRefAttrs(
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

function invalidMcbor(message: string, cause?: unknown): DCCMcborError {
    return new DCCMcborError('ERR_MCBOR_INVALID', message, cause !== undefined ? { cause } : undefined);
}

function expectMap(val: CborValue | undefined, what: string): Map<string, CborValue> {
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

function reqField(map: ReadonlyMap<string, CborValue>, key: string, what: string): CborValue {
    const val = map.get(key);
    if (val === undefined) {
        throw invalidMcbor(`Missing required field '${key}' in ${what}.`);
    }
    return val;
}

function expectText(val: CborValue | undefined, what: string): string {
    if (val?.type !== 'text') {
        throw invalidMcbor(`Expected text string for ${what}.`);
    }
    return val.value;
}

function optText(map: ReadonlyMap<string, CborValue>, key: string, what: string): string | undefined {
    const val = map.get(key);
    return val !== undefined ? expectText(val, `${what}.${key}`) : undefined;
}

function reqText(map: ReadonlyMap<string, CborValue>, key: string, what: string): string {
    return expectText(reqField(map, key, what), `${what}.${key}`);
}

function expectBool(val: CborValue | undefined, what: string): boolean {
    if (val?.type !== 'bool') {
        throw invalidMcbor(`Expected boolean for ${what}.`);
    }
    return val.value;
}

function optBool(map: ReadonlyMap<string, CborValue>, key: string, what: string): boolean | undefined {
    const val = map.get(key);
    return val !== undefined ? expectBool(val, `${what}.${key}`) : undefined;
}

function reqBool(map: ReadonlyMap<string, CborValue>, key: string, what: string): boolean {
    return expectBool(reqField(map, key, what), `${what}.${key}`);
}

function expectBytes(val: CborValue | undefined, what: string): Uint8Array {
    if (val?.type !== 'bytes') {
        throw invalidMcbor(`Expected byte string for ${what}.`);
    }
    return val.value;
}

function expectSafeInt(val: CborValue | undefined, what: string): number {
    if (val?.type !== 'int') {
        throw invalidMcbor(`Expected integer for ${what}.`);
    }
    if (val.value > BigInt(Number.MAX_SAFE_INTEGER) || val.value < BigInt(Number.MIN_SAFE_INTEGER)) {
        throw invalidMcbor(`Integer out of safe range for ${what}: ${val.value.toString()}.`);
    }
    return Number(val.value);
}

function expectNonNegSafeInt(val: CborValue | undefined, what: string): number {
    const n = expectSafeInt(val, what);
    if (n < 0) {
        throw invalidMcbor(`Expected non-negative integer for ${what}, got ${n}.`);
    }
    return n;
}

function optSafeInt(map: ReadonlyMap<string, CborValue>, key: string, what: string): number | undefined {
    const val = map.get(key);
    return val !== undefined ? expectSafeInt(val, `${what}.${key}`) : undefined;
}

function optNonNegSafeInt(map: ReadonlyMap<string, CborValue>, key: string, what: string): number | undefined {
    const val = map.get(key);
    return val !== undefined ? expectNonNegSafeInt(val, `${what}.${key}`) : undefined;
}

function expectArray(val: CborValue | undefined, what: string, allowEmpty = false): readonly CborValue[] {
    if (val?.type !== 'array') {
        throw invalidMcbor(`Expected CBOR array for ${what}.`);
    }
    if (!allowEmpty && val.items.length === 0) {
        throw invalidMcbor(`Expected non-empty CBOR array for ${what}.`);
    }
    return val.items;
}

function optArray<T>(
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

function reqArray<T>(
    map: ReadonlyMap<string, CborValue>,
    key: string,
    what: string,
    decodeItem: (item: CborValue) => T,
    allowEmpty = false,
): T[] {
    return expectArray(reqField(map, key, what), `${what}.${key}`, allowEmpty).map(decodeItem);
}

function readRefAttrs(map: ReadonlyMap<string, CborValue>, what: string): DCCReferenceAttributes {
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

function encodeDsiDecimal(num: DecimalNumber): CborValue {
    if (num.kind === 'int') {
        return cbor.int(num.value);
    }
    return cbor.tag(
        DECIMAL_FRACTION_TAG,
        cbor.array([cbor.int(num.exponent), cbor.int(num.mantissa)]),
    );
}

function decodeDsiDecimal(item: CborValue, what: string): DecimalNumber {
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

function encodeDsiProbability(prob: DSIProbability): CborValue {
    if (prob === 'NaN') {
        return cbor.float(Number.NaN, 2);
    }
    return encodeDsiDecimal(prob);
}

function decodeDsiProbability(item: CborValue, what: string): DSIProbability {
    if (item.type === 'float' && Number.isNaN(item.value)) {
        return 'NaN';
    }
    return decodeDsiDecimal(item, what);
}

function encodeDsiDof(dof: DSIDegreesOfFreedom): CborValue {
    if (dof === 'NaN') {
        return cbor.float(Number.NaN, 2);
    }
    if (dof === 'INF') {
        return cbor.float(Number.POSITIVE_INFINITY, 2);
    }
    return encodeDsiDecimal(dof);
}

function decodeDsiDof(item: CborValue, what: string): DSIDegreesOfFreedom {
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

function encodeDsiCorrelation(corr: DSICorrelationValue): CborValue {
    if (corr === 'NaN') {
        return cbor.float(Number.NaN, 2);
    }
    return encodeDsiDecimal(corr);
}

function decodeDsiCorrelation(item: CborValue, what: string): DSICorrelationValue {
    if (item.type === 'float' && Number.isNaN(item.value)) {
        return 'NaN';
    }
    return decodeDsiDecimal(item, what);
}

// ---------------------------------------------------------------------------
// §3.3 Attributed List Containers
// ---------------------------------------------------------------------------

function hasAnyRefAttr(attrs: DCCReferenceAttributes | undefined): boolean {
    return attrs !== undefined && (
        attrs.id !== undefined ||
        (attrs.refId !== undefined && attrs.refId.length > 0) ||
        (attrs.refType !== undefined && attrs.refType.length > 0)
    );
}

function encodeAttributedList<T>(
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

function decodeAttributedList<T>(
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

function encodeXmlAstNode(el: XmlElement): CborMap {
    return encodeXmlAstNodeScoped(el, '', ROOT_XML_PREFIX_SCOPE);
}

function encodeXmlAstNodeScoped(
    el: XmlElement,
    inheritedDefaultNs: string,
    inheritedPrefixes: Readonly<Record<string, string>>,
): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), cbor.text(el.name.localName)],
    ];
    pushOptNonEmptyText(entries, 'ns', el.name.namespaceUri);
    pushOptNonEmptyText(entries, 'prefix', el.name.prefix);

    let nextDefault = inheritedDefaultNs;
    const nextPrefixes: Record<string, string>      = { ...inheritedPrefixes };
    const nsDecls: Array<readonly [string, string]> = [];

    for (const d of el.namespaceDeclarations) {
        if (d.prefix === '') {
            nextDefault = d.namespaceUri;
        } else {
            nextPrefixes[d.prefix] = d.namespaceUri;
        }
        nsDecls.push([d.prefix, d.namespaceUri]);
    }

    if (el.name.namespaceUri.length > 0) {
        if (el.name.prefix.length === 0) {
            if (nextDefault !== el.name.namespaceUri) {
                nsDecls.push(['', el.name.namespaceUri]);
                nextDefault = el.name.namespaceUri;
            }
        } else if (nextPrefixes[el.name.prefix] !== el.name.namespaceUri) {
            nsDecls.push([el.name.prefix, el.name.namespaceUri]);
            nextPrefixes[el.name.prefix] = el.name.namespaceUri;
        }
    }

    for (const a of el.attributes) {
        if (a.name.namespaceUri.length > 0 && a.name.prefix.length > 0 && a.name.prefix !== 'xml') {
            if (nextPrefixes[a.name.prefix] !== a.name.namespaceUri) {
                nsDecls.push([a.name.prefix, a.name.namespaceUri]);
                nextPrefixes[a.name.prefix] = a.name.namespaceUri;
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
                    return encodeXmlAstNodeScoped(child, nextDefault, nextPrefixes);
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

    return cbor.map(entries);
}

function decodeXmlAstNode(
    val: CborValue,
    parentScope: Readonly<Record<string, string>> = ROOT_XML_PREFIX_SCOPE,
): XmlElement {
    const map    = expectMap(val, 'XmlAstNode');
    const name   = reqText(map, 'name', 'XmlAstNode');
    const ns     = optText(map, 'ns', 'XmlAstNode') ?? '';
    const prefix = optText(map, 'prefix', 'XmlAstNode') ?? '';

    const nsDecls: XmlNamespaceDeclaration[] = [];
    const nextScope: Record<string, string>  = { ...parentScope };
    const nsDeclsVal = map.get('nsDecls');
    if (nsDeclsVal !== undefined) {
        if (nsDeclsVal.type !== 'map' || nsDeclsVal.entries.length === 0) {
            throw invalidMcbor('XmlAstNode.nsDecls must be a non-empty CBOR map.');
        }
        for (const [k, v] of nsDeclsVal.entries) {
            const p = expectText(k, 'XmlAstNode.nsDecls key');
            const u = expectText(v, 'XmlAstNode.nsDecls value');
            nsDecls.push(Object.freeze({ prefix: p, namespaceUri: u }));
            if (p === '' && u === '') {
                delete nextScope[''];
            } else {
                nextScope[p] = u;
            }
        }
    }
    if (ns.length > 0) {
        nextScope[prefix] = ns;
    }
    const frozenScope = Object.freeze(nextScope);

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
                    children.push(decodeXmlAstNode(childItem, frozenScope));
                }
            } else {
                throw invalidMcbor(`Invalid XmlAstChild CBOR type '${childItem.type}'.`);
            }
        }
    }

    return createXmlElement(qname(ns, name, prefix), {
        attributes:            attrs,
        namespaceDeclarations: nsDecls,
        inScopeNamespaces:     frozenScope,
        children,
    });
}

// ---------------------------------------------------------------------------
// §3.5 D-SI v2.3.0 PIDs, Uncertainties, and Quantities
// ---------------------------------------------------------------------------

function encodeDsiPid(pid: { readonly framework: DSIPidFramework; readonly pid: string }): CborMap {
    return cbor.map([
        [cbor.text('framework'), cbor.text(pid.framework)],
        [cbor.text('pid'), cbor.text(pid.pid)],
    ]);
}

function decodeDsiPidTuple(val: CborValue, what: string): { readonly framework: DSIPidFramework; readonly pid: string } {
    const map = expectMap(val, what);
    const fw  = reqText(map, 'framework', what);
    if (fw !== 'SIDF' && fw !== 'QUDT') {
        throw invalidMcbor(`Invalid D-SI PID framework '${fw}' in ${what}.`);
    }
    const pid = reqText(map, 'pid', what);
    return { framework: fw, pid };
}

function decodeQuantityKindPid(val: CborValue, what: string): DSIQuantityKindPid {
    const { framework, pid } = decodeDsiPidTuple(val, what);
    return new DSIQuantityKindPid(framework, pid);
}

function decodeUnitPid(val: CborValue, what: string): DSIUnitPid {
    const { framework, pid } = decodeDsiPidTuple(val, what);
    return new DSIUnitPid(framework, pid);
}

function encodeCorrelations(corr: DSICorrelations): CborMap {
    return cbor.map([
        [cbor.text('values'), cbor.array(corr.values.map(encodeDsiCorrelation))],
        [cbor.text('correlatedQuantityIds'), cbor.array(corr.correlatedQuantityIds.map(cbor.text))],
    ]);
}

function decodeCorrelations(val: CborValue): DSICorrelations {
    const map  = expectMap(val, 'DsiCorrelations');
    const vals = reqArray(map, 'values', 'DsiCorrelations', item => decodeDsiCorrelation(item, 'DsiCorrelations.values[]'));
    const ids  = reqArray(map, 'correlatedQuantityIds', 'DsiCorrelations', item => expectText(item, 'DsiCorrelations.correlatedQuantityIds[]'));
    return new DSICorrelations(vals, ids);
}

function encodeDependenciesMU(dep: DSIDependenciesMU): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('kind'), cbor.text('dependenciesMU')],
        [cbor.text('inputQuantityIds'), cbor.array(dep.inputQuantityIds.map(cbor.text))],
        [cbor.text('valueContributionsMU'), cbor.array(dep.valueContributionsMU.map(encodeDsiDecimal))],
    ];
    if (dep.valueStandardMU !== undefined) {
        entries.push([cbor.text('valueStandardMU'), encodeDsiDecimal(dep.valueStandardMU)]);
    }
    pushOptArray(entries, 'labels', dep.labels, cbor.text);
    if (dep.effectiveDegreesOfFreedom !== undefined) {
        entries.push([cbor.text('effectiveDegreesOfFreedom'), encodeDsiDof(dep.effectiveDegreesOfFreedom)]);
    }
    return cbor.map(entries);
}

function decodeDependenciesMU(map: ReadonlyMap<string, CborValue>): DSIDependenciesMU {
    const ids      = reqArray(map, 'inputQuantityIds', 'dependenciesMU', i => expectText(i, 'inputQuantityIds[]'));
    const contribs = reqArray(map, 'valueContributionsMU', 'dependenciesMU', i => decodeDsiDecimal(i, 'valueContributionsMU[]'));
    const stdVal   = map.get('valueStandardMU');
    const dofVal   = map.get('effectiveDegreesOfFreedom');
    const labels   = optArray(map, 'labels', 'dependenciesMU', i => expectText(i, 'labels[]'));
    return new DSIDependenciesMU({
        inputQuantityIds:          ids,
        valueContributionsMU:      contribs,
        valueStandardMU:           stdVal !== undefined ? decodeDsiDecimal(stdVal, 'dependenciesMU.valueStandardMU') : undefined,
        labels,
        effectiveDegreesOfFreedom: dofVal !== undefined ? decodeDsiDof(dofVal, 'dependenciesMU.effectiveDegreesOfFreedom') : undefined,
    });
}

function encodeUnivariateUnc(unc: DSIUnivariateUncertainty): CborMap {
    switch (unc.kind) {
        case 'standardMU': {
            const entries: CborEntry[] = [
                [cbor.text('kind'), cbor.text('standardMU')],
                [cbor.text('valueStandardMU'), encodeDsiDecimal(unc.valueStandardMU)],
            ];
            pushOptNonEmptyText(entries, 'distribution', unc.distribution?.trim());
            if (unc.distributionParameter1 !== undefined) {
                entries.push([cbor.text('distributionParameter1'), encodeDsiDecimal(unc.distributionParameter1)]);
            }
            if (unc.distributionParameter2 !== undefined) {
                entries.push([cbor.text('distributionParameter2'), encodeDsiDecimal(unc.distributionParameter2)]);
            }
            if (unc.degreesOfFreedom !== undefined) {
                entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(unc.degreesOfFreedom)]);
            }
            if (unc.correlations !== undefined) {
                entries.push([cbor.text('correlations'), encodeCorrelations(unc.correlations)]);
            }
            return cbor.map(entries);
        }

        case 'expandedMU': {
            const entries: CborEntry[] = [
                [cbor.text('kind'), cbor.text('expandedMU')],
                [cbor.text('valueExpandedMU'), encodeDsiDecimal(unc.valueExpandedMU)],
                [cbor.text('coverageFactor'), encodeDsiDecimal(unc.coverageFactor)],
            ];
            if (unc.coverageProbability !== undefined && unc.coverageProbability !== 'NaN') {
                entries.push([cbor.text('coverageProbability'), encodeDsiProbability(unc.coverageProbability)]);
            }
            pushOptNonEmptyText(entries, 'distribution', unc.distribution?.trim());
            if (unc.distributionParameter1 !== undefined) {
                entries.push([cbor.text('distributionParameter1'), encodeDsiDecimal(unc.distributionParameter1)]);
            }
            if (unc.distributionParameter2 !== undefined) {
                entries.push([cbor.text('distributionParameter2'), encodeDsiDecimal(unc.distributionParameter2)]);
            }
            if (unc.degreesOfFreedom !== undefined) {
                entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(unc.degreesOfFreedom)]);
            }
            if (unc.correlations !== undefined) {
                entries.push([cbor.text('correlations'), encodeCorrelations(unc.correlations)]);
            }
            return cbor.map(entries);
        }

        case 'coverageIntervalMU': {
            const entries: CborEntry[] = [
                [cbor.text('kind'), cbor.text('coverageIntervalMU')],
                [cbor.text('valueStandardMU'), encodeDsiDecimal(unc.valueStandardMU)],
                [cbor.text('intervalMin'), encodeDsiDecimal(unc.intervalMin)],
                [cbor.text('intervalMax'), encodeDsiDecimal(unc.intervalMax)],
            ];
            if (unc.coverageProbability !== undefined && unc.coverageProbability !== 'NaN') {
                entries.push([cbor.text('coverageProbability'), encodeDsiProbability(unc.coverageProbability)]);
            }
            pushOptNonEmptyText(entries, 'distribution', unc.distribution?.trim());
            if (unc.distributionParameter1 !== undefined) {
                entries.push([cbor.text('distributionParameter1'), encodeDsiDecimal(unc.distributionParameter1)]);
            }
            if (unc.distributionParameter2 !== undefined) {
                entries.push([cbor.text('distributionParameter2'), encodeDsiDecimal(unc.distributionParameter2)]);
            }
            if (unc.degreesOfFreedom !== undefined) {
                entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(unc.degreesOfFreedom)]);
            }
            if (unc.correlations !== undefined) {
                entries.push([cbor.text('correlations'), encodeCorrelations(unc.correlations)]);
            }
            return cbor.map(entries);
        }

        case 'dependenciesMU':
            return encodeDependenciesMU(unc);
    }
}

function decodeUnivariateUnc(val: CborValue): DSIUnivariateUncertainty {
    const map  = expectMap(val, 'DsiUnivariateUnc');
    const kind = reqText(map, 'kind', 'DsiUnivariateUnc');
    switch (kind) {
        case 'standardMU': {
            const p1   = map.get('distributionParameter1');
            const p2   = map.get('distributionParameter2');
            const dof  = map.get('degreesOfFreedom');
            const corr = map.get('correlations');
            return new DSIStandardMU({
                valueStandardMU:        decodeDsiDecimal(reqField(map, 'valueStandardMU', 'standardMU'), 'standardMU.valueStandardMU'),
                distribution:           optText(map, 'distribution', 'standardMU'),
                distributionParameter1: p1 !== undefined ? decodeDsiDecimal(p1, 'standardMU.distributionParameter1') : undefined,
                distributionParameter2: p2 !== undefined ? decodeDsiDecimal(p2, 'standardMU.distributionParameter2') : undefined,
                degreesOfFreedom:       dof !== undefined ? decodeDsiDof(dof, 'standardMU.degreesOfFreedom') : undefined,
                correlations:           corr !== undefined ? decodeCorrelations(corr) : undefined,
            });
        }

        case 'expandedMU': {
            const prob = map.get('coverageProbability');
            const p1   = map.get('distributionParameter1');
            const p2   = map.get('distributionParameter2');
            const dof  = map.get('degreesOfFreedom');
            const corr = map.get('correlations');
            const decodedProb = prob !== undefined ? decodeDsiProbability(prob, 'expandedMU.coverageProbability') : undefined;
            return new DSIExpandedMU({
                valueExpandedMU:        decodeDsiDecimal(reqField(map, 'valueExpandedMU', 'expandedMU'), 'expandedMU.valueExpandedMU'),
                coverageFactor:         decodeDsiDecimal(reqField(map, 'coverageFactor', 'expandedMU'), 'expandedMU.coverageFactor'),
                coverageProbability:    decodedProb === 'NaN' ? undefined : decodedProb,
                distribution:           optText(map, 'distribution', 'expandedMU'),
                distributionParameter1: p1 !== undefined ? decodeDsiDecimal(p1, 'expandedMU.distributionParameter1') : undefined,
                distributionParameter2: p2 !== undefined ? decodeDsiDecimal(p2, 'expandedMU.distributionParameter2') : undefined,
                degreesOfFreedom:       dof !== undefined ? decodeDsiDof(dof, 'expandedMU.degreesOfFreedom') : undefined,
                correlations:           corr !== undefined ? decodeCorrelations(corr) : undefined,
            });
        }

        case 'coverageIntervalMU': {
            const prob = map.get('coverageProbability');
            const p1   = map.get('distributionParameter1');
            const p2   = map.get('distributionParameter2');
            const dof  = map.get('degreesOfFreedom');
            const corr = map.get('correlations');
            const decodedProb = prob !== undefined ? decodeDsiProbability(prob, 'coverageIntervalMU.coverageProbability') : undefined;
            return new DSICoverageIntervalMU({
                valueStandardMU:        decodeDsiDecimal(reqField(map, 'valueStandardMU', 'coverageIntervalMU'), 'coverageIntervalMU.valueStandardMU'),
                intervalMin:            decodeDsiDecimal(reqField(map, 'intervalMin', 'coverageIntervalMU'), 'coverageIntervalMU.intervalMin'),
                intervalMax:            decodeDsiDecimal(reqField(map, 'intervalMax', 'coverageIntervalMU'), 'coverageIntervalMU.intervalMax'),
                coverageProbability:    decodedProb === 'NaN' ? undefined : decodedProb,
                distribution:           optText(map, 'distribution', 'coverageIntervalMU'),
                distributionParameter1: p1 !== undefined ? decodeDsiDecimal(p1, 'coverageIntervalMU.distributionParameter1') : undefined,
                distributionParameter2: p2 !== undefined ? decodeDsiDecimal(p2, 'coverageIntervalMU.distributionParameter2') : undefined,
                degreesOfFreedom:       dof !== undefined ? decodeDsiDof(dof, 'coverageIntervalMU.degreesOfFreedom') : undefined,
                correlations:           corr !== undefined ? decodeCorrelations(corr) : undefined,
            });
        }

        case 'dependenciesMU':
            return decodeDependenciesMU(map);

        default:
            throw invalidMcbor(`Unknown D-SI univariate uncertainty kind '${kind}'.`);
    }
}

function encodeRegionMU(region: DSIRegionMU): CborMap {
    const matrixCols = region.covarianceMatrix.columns.map(col =>
        cbor.array(col.map(comp =>
            cbor.map([
                [cbor.text('value'), encodeDsiDecimal(comp.value)],
                [cbor.text('unit'), cbor.text(comp.unit.text)],
            ]),
        )),
    );
    const entries: CborEntry[] = [
        [cbor.text('kind'), cbor.text('regionMU')],
        [cbor.text('regionKind'), cbor.text(region.regionKind)],
        [cbor.text('covarianceMatrix'), cbor.array(matrixCols)],
        [cbor.text('coverageFactor'), encodeDsiDecimal(region.coverageFactor)],
    ];
    if (region.coverageProbability !== undefined && region.coverageProbability !== 'NaN') {
        entries.push([cbor.text('coverageProbability'), encodeDsiProbability(region.coverageProbability)]);
    }
    pushOptNonEmptyText(entries, 'distribution', region.distribution?.trim());
    if (region.degreesOfFreedom !== undefined) {
        entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(region.degreesOfFreedom)]);
    }
    return cbor.map(entries);
}

function decodeRegionMUFromMap(map: ReadonlyMap<string, CborValue>): DSIRegionMU {
    const rk = reqText(map, 'regionKind', 'regionMU');
    if (rk !== 'ellipsoidal' && rk !== 'rectangular') {
        throw invalidMcbor(`Invalid regionMU.regionKind '${rk}'.`);
    }
    const cols: DSICovarianceComponent[][] = reqArray(map, 'covarianceMatrix', 'regionMU', colVal =>
        expectArray(colVal, 'regionMU.covarianceMatrix[]').map(compVal => {
            const compMap = expectMap(compVal, 'covarianceComponent');
            return covarianceComponent(
                decodeDsiDecimal(reqField(compMap, 'value', 'covarianceComponent'), 'covarianceComponent.value'),
                reqText(compMap, 'unit', 'covarianceComponent'),
            );
        }),
    );
    const prob        = map.get('coverageProbability');
    const decodedProb = prob !== undefined ? decodeDsiProbability(prob, 'regionMU.coverageProbability') : undefined;
    const dof         = map.get('degreesOfFreedom');
    return new DSIRegionMU({
        regionKind:          rk,
        covarianceMatrix:    new DSICovarianceMatrix(cols),
        coverageFactor:      decodeDsiDecimal(reqField(map, 'coverageFactor', 'regionMU'), 'regionMU.coverageFactor'),
        coverageProbability: decodedProb === 'NaN' ? undefined : decodedProb,
        distribution:        optText(map, 'distribution', 'regionMU'),
        degreesOfFreedom:    dof !== undefined ? decodeDsiDof(dof, 'regionMU.degreesOfFreedom') : undefined,
    });
}

function decodeRegionMU(val: CborValue): DSIRegionMU {
    const map  = expectMap(val, 'regionMU');
    const kind = reqText(map, 'kind', 'regionMU');
    if (kind !== 'regionMU') {
        throw invalidMcbor(`Expected 'regionMU', got '${kind}'.`);
    }
    return decodeRegionMUFromMap(map);
}

function encodeMultiUnc(unc: DSIMultivariateUncertainty | DSIBivariateUncertainty): CborMap {
    if (unc.kind === 'regionMU') {
        return encodeRegionMU(unc);
    }
    return cbor.map([
        [cbor.text('kind'), cbor.text('multiDependenciesMU')],
        [cbor.text('dependencies'), cbor.array(unc.dependencies.map(encodeDependenciesMU))],
    ]);
}

function decodeMultiUnc(val: CborValue): DSIMultivariateUncertainty {
    const map  = expectMap(val, 'DsiMultiUnc');
    const kind = reqText(map, 'kind', 'DsiMultiUnc');
    if (kind === 'regionMU') {
        return decodeRegionMUFromMap(map);
    }
    if (kind === 'multiDependenciesMU') {
        const deps = reqArray(map, 'dependencies', 'multiDependenciesMU', item => {
            const dMap  = expectMap(item, 'dependenciesMU');
            const dKind = optText(dMap, 'kind', 'dependenciesMU');
            if (dKind !== undefined && dKind !== 'dependenciesMU') {
                throw invalidMcbor(`Expected 'dependenciesMU', got '${dKind}'.`);
            }
            return decodeDependenciesMU(dMap);
        });
        return new DSIMultiDependenciesMU(deps);
    }
    throw invalidMcbor(`Unknown multivariate uncertainty kind '${kind}'.`);
}

function tryEncodeDirectTag44252(real: DSIReal, registry?: UnitRegistry): CborValue | undefined {
    if (real.uniqueId !== undefined ||
        (real.label !== undefined && real.label.length > 0) ||
        real.quantityKind !== undefined ||
        real.unitPid !== undefined ||
        real.significantDigit !== undefined ||
        real.dateTime !== undefined) {
        return undefined;
    }
    if (real.value.kind === 'decimal' && real.value.exponent >= 0) {
        return undefined;
    }
    const mv = real.tryToMetrologicalValue({
        allowStandardUncertaintyFallback: false,
        ...(registry !== undefined ? { registry } : {}),
    });
    if (mv === undefined) {
        return undefined;
    }
    let rt: DSIReal;
    try {
        rt = DSIReal.fromMetrologicalValue(mv);
    } catch {
        return undefined;
    }
    if (serializeXml(rt.toXml(), { pretty: false }) !== serializeXml(real.toXml(), { pretty: false })) {
        return undefined;
    }
    try {
        return metrologicalValueToCbor(mv);
    } catch {
        return undefined;
    }
}

function encodeDSIRealMap(real: DSIReal): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('real')],
        [cbor.text('value'), encodeDsiDecimal(real.value)],
        [cbor.text('unit'), cbor.text(real.unit.text)],
    ];
    pushOptText(entries, 'uniqueId', real.uniqueId);
    pushOptNonEmptyText(entries, 'label', real.label);
    if (real.quantityKind !== undefined) {
        entries.push([cbor.text('quantityKind'), encodeDsiPid(real.quantityKind)]);
    }
    if (real.unitPid !== undefined) {
        entries.push([cbor.text('unitPid'), encodeDsiPid(real.unitPid)]);
    }
    pushOptInt(entries, 'significantDigit', real.significantDigit);
    pushOptText(entries, 'dateTime', real.dateTime);
    if (real.uncertainty !== undefined) {
        entries.push([cbor.text('uncertainty'), encodeUnivariateUnc(real.uncertainty)]);
    }
    return cbor.map(entries);
}

function encodeDSIReal(real: DSIReal, registry?: UnitRegistry): CborValue {
    return tryEncodeDirectTag44252(real, registry) ?? encodeDSIRealMap(real);
}

function decodeDSIRealFromMap(map: ReadonlyMap<string, CborValue>): DSIReal {
    const qkVal  = map.get('quantityKind');
    const upVal  = map.get('unitPid');
    const uncVal = map.get('uncertainty');
    return new DSIReal({
        value:            decodeDsiDecimal(reqField(map, 'value', 'DsiRealMap'), 'DsiRealMap.value'),
        unit:             reqText(map, 'unit', 'DsiRealMap'),
        uniqueId:         optText(map, 'uniqueId', 'DsiRealMap'),
        label:            optText(map, 'label', 'DsiRealMap'),
        quantityKind:     qkVal !== undefined  ? decodeQuantityKindPid(qkVal, 'DsiRealMap.quantityKind') : undefined,
        unitPid:          upVal !== undefined  ? decodeUnitPid(upVal, 'DsiRealMap.unitPid')              : undefined,
        significantDigit: optSafeInt(map, 'significantDigit', 'DsiRealMap'),
        dateTime:         optText(map, 'dateTime', 'DsiRealMap'),
        uncertainty:      uncVal !== undefined ? decodeUnivariateUnc(uncVal)                             : undefined,
    });
}

function decodeDSIReal(val: CborValue, registry?: UnitRegistry): DSIReal {
    if (cbor.isTagged(val, METROLOGICAL_VALUE_TAG)) {
        const mv = metrologicalValueFromCbor(val, {
            strict: true,
            ...(registry !== undefined ? { registry } : {}),
        });
        return DSIReal.fromMetrologicalValue(mv);
    }
    const map = expectMap(val, 'DsiReal');
    const dsi = reqText(map, 'dsi', 'DsiReal');
    if (dsi !== 'real') {
        throw invalidMcbor(`Expected D-SI 'real', got '${dsi}'.`);
    }
    return decodeDSIRealFromMap(map);
}

function encodeDSIRealInterval(interval: DSIRealInterval): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('realInterval')],
        [cbor.text('lower'), encodeDsiDecimal(interval.lowerBound)],
        [cbor.text('lowerInclusive'), cbor.bool(interval.lowerBoundInclusive)],
        [cbor.text('upper'), encodeDsiDecimal(interval.upperBound)],
        [cbor.text('upperInclusive'), cbor.bool(interval.upperBoundInclusive)],
        [cbor.text('unit'), cbor.text(interval.unit.text)],
    ];
    pushOptNonEmptyText(entries, 'label', interval.label);
    if (interval.quantityKind !== undefined) {
        entries.push([cbor.text('quantityKind'), encodeDsiPid(interval.quantityKind)]);
    }
    if (interval.unitPid !== undefined) {
        entries.push([cbor.text('unitPid'), encodeDsiPid(interval.unitPid)]);
    }
    pushOptText(entries, 'dateTime', interval.dateTime);
    return cbor.map(entries);
}

function decodeDSIRealIntervalFromMap(map: ReadonlyMap<string, CborValue>): DSIRealInterval {
    const qkVal = map.get('quantityKind');
    const upVal = map.get('unitPid');
    return new DSIRealInterval({
        lowerBound:          decodeDsiDecimal(reqField(map, 'lower', 'DsiRealInterval'), 'DsiRealInterval.lower'),
        lowerBoundInclusive: reqBool(map, 'lowerInclusive', 'DsiRealInterval'),
        upperBound:          decodeDsiDecimal(reqField(map, 'upper', 'DsiRealInterval'), 'DsiRealInterval.upper'),
        upperBoundInclusive: reqBool(map, 'upperInclusive', 'DsiRealInterval'),
        unit:                reqText(map, 'unit', 'DsiRealInterval'),
        label:               optText(map, 'label', 'DsiRealInterval'),
        quantityKind:        qkVal !== undefined ? decodeQuantityKindPid(qkVal, 'DsiRealInterval.quantityKind') : undefined,
        unitPid:             upVal !== undefined ? decodeUnitPid(upVal, 'DsiRealInterval.unitPid')              : undefined,
        dateTime:            optText(map, 'dateTime', 'DsiRealInterval'),
    });
}

function encodeDSIConstant(constant: DSIConstant): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('constant')],
        [cbor.text('value'), encodeDsiDecimal(constant.value)],
        [cbor.text('unit'), cbor.text(constant.unit.text)],
    ];
    pushOptText(entries, 'uniqueId', constant.uniqueId);
    pushOptNonEmptyText(entries, 'label', constant.label);
    if (constant.quantityKind !== undefined) {
        entries.push([cbor.text('quantityKind'), encodeDsiPid(constant.quantityKind)]);
    }
    if (constant.unitPid !== undefined) {
        entries.push([cbor.text('unitPid'), encodeDsiPid(constant.unitPid)]);
    }
    pushOptInt(entries, 'significantDigit', constant.significantDigit);
    pushOptText(entries, 'dateTime', constant.dateTime);
    if (constant.valueStandardMU !== undefined) {
        entries.push([cbor.text('valueStandardMU'), encodeDsiDecimal(constant.valueStandardMU)]);
    }
    pushOptNonEmptyText(entries, 'distribution', constant.distribution?.trim());
    if (constant.distributionParameter1 !== undefined) {
        entries.push([cbor.text('distributionParameter1'), encodeDsiDecimal(constant.distributionParameter1)]);
    }
    if (constant.distributionParameter2 !== undefined) {
        entries.push([cbor.text('distributionParameter2'), encodeDsiDecimal(constant.distributionParameter2)]);
    }
    if (constant.degreesOfFreedom !== undefined) {
        entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(constant.degreesOfFreedom)]);
    }
    if (constant.correlations !== undefined) {
        entries.push([cbor.text('correlations'), encodeCorrelations(constant.correlations)]);
    }
    return cbor.map(entries);
}

function decodeDSIConstantFromMap(map: ReadonlyMap<string, CborValue>): DSIConstant {
    const qkVal   = map.get('quantityKind');
    const upVal   = map.get('unitPid');
    const uStdVal = map.get('valueStandardMU');
    const p1Val   = map.get('distributionParameter1');
    const p2Val   = map.get('distributionParameter2');
    const dofVal  = map.get('degreesOfFreedom');
    const corrVal = map.get('correlations');
    return new DSIConstant({
        value:                  decodeDsiDecimal(reqField(map, 'value', 'DsiConstant'), 'DsiConstant.value'),
        unit:                   reqText(map, 'unit', 'DsiConstant'),
        uniqueId:               optText(map, 'uniqueId', 'DsiConstant'),
        label:                  optText(map, 'label', 'DsiConstant'),
        quantityKind:           qkVal !== undefined   ? decodeQuantityKindPid(qkVal, 'DsiConstant.quantityKind') : undefined,
        unitPid:                upVal !== undefined   ? decodeUnitPid(upVal, 'DsiConstant.unitPid')              : undefined,
        significantDigit:       optSafeInt(map, 'significantDigit', 'DsiConstant'),
        dateTime:               optText(map, 'dateTime', 'DsiConstant'),
        valueStandardMU:        uStdVal !== undefined ? decodeDsiDecimal(uStdVal, 'DsiConstant.valueStandardMU') : undefined,
        distribution:           optText(map, 'distribution', 'DsiConstant'),
        distributionParameter1: p1Val !== undefined   ? decodeDsiDecimal(p1Val, 'DsiConstant.distributionParameter1') : undefined,
        distributionParameter2: p2Val !== undefined   ? decodeDsiDecimal(p2Val, 'DsiConstant.distributionParameter2') : undefined,
        degreesOfFreedom:       dofVal !== undefined  ? decodeDsiDof(dofVal, 'DsiConstant.degreesOfFreedom')     : undefined,
        correlations:           corrVal !== undefined ? decodeCorrelations(corrVal)                              : undefined,
    });
}

function encodeDSIComplex(complex: DSIComplex): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('complex')],
        [cbor.text('form'), cbor.text(complex.form)],
        [cbor.text('first'), encodeDsiDecimal(complex.firstComponent)],
        [cbor.text('second'), encodeDsiDecimal(complex.secondComponent)],
        [cbor.text('unit'), cbor.text(complex.unit.text)],
    ];
    if (complex.unitPhase !== undefined) {
        entries.push([cbor.text('unitPhase'), cbor.text(complex.unitPhase.text)]);
    }
    if (complex.componentUniqueIds !== undefined) {
        entries.push([
            cbor.text('componentUniqueIds'),
            cbor.array([cbor.text(complex.componentUniqueIds[0]), cbor.text(complex.componentUniqueIds[1])]),
        ]);
    }
    pushOptNonEmptyText(entries, 'label', complex.label);
    if (complex.quantityKind !== undefined) {
        entries.push([cbor.text('quantityKind'), encodeDsiPid(complex.quantityKind)]);
    }
    if (complex.unitPid !== undefined) {
        entries.push([cbor.text('unitPid'), encodeDsiPid(complex.unitPid)]);
    }
    if (complex.unitPhasePid !== undefined) {
        entries.push([cbor.text('unitPhasePid'), encodeDsiPid(complex.unitPhasePid)]);
    }
    pushOptText(entries, 'dateTime', complex.dateTime);
    if (complex.bivariateUncertainty !== undefined) {
        entries.push([cbor.text('bivariateUncertainty'), encodeMultiUnc(complex.bivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIComplexFromMap(map: ReadonlyMap<string, CborValue>): DSIComplex {
    const form  = reqText(map, 'form', 'DsiComplex');
    const first = decodeDsiDecimal(reqField(map, 'first', 'DsiComplex'), 'DsiComplex.first');
    const sec   = decodeDsiDecimal(reqField(map, 'second', 'DsiComplex'), 'DsiComplex.second');
    const unit  = reqText(map, 'unit', 'DsiComplex');
    const qkVal = map.get('quantityKind');
    const upVal = map.get('unitPid');
    const biv   = map.get('bivariateUncertainty');

    let ids: readonly [string, string] | undefined;
    const idsVal = map.get('componentUniqueIds');
    if (idsVal !== undefined) {
        const arr = expectArray(idsVal, 'DsiComplex.componentUniqueIds');
        if (arr.length !== 2) {
            throw invalidMcbor('DsiComplex.componentUniqueIds must have exactly 2 elements.');
        }
        ids = [expectText(arr[0], 'componentUniqueIds[0]'), expectText(arr[1], 'componentUniqueIds[1]')];
    }

    if (form === 'cartesian') {
        return DSIComplex.fromCartesian({
            valueReal:            first,
            valueImag:            sec,
            unit,
            componentUniqueIds:   ids,
            label:                optText(map, 'label', 'DsiComplex'),
            quantityKind:         qkVal !== undefined ? decodeQuantityKindPid(qkVal, 'DsiComplex.quantityKind') : undefined,
            unitPid:              upVal !== undefined ? decodeUnitPid(upVal, 'DsiComplex.unitPid')              : undefined,
            dateTime:             optText(map, 'dateTime', 'DsiComplex'),
            bivariateUncertainty: biv !== undefined   ? decodeMultiUnc(biv)                                     : undefined,
        });
    }
    if (form === 'polar') {
        const phPid = map.get('unitPhasePid');
        return DSIComplex.fromPolar({
            valueMagnitude:       first,
            valuePhase:           sec,
            unit,
            unitPhase:            reqText(map, 'unitPhase', 'DsiComplex'),
            componentUniqueIds:   ids,
            label:                optText(map, 'label', 'DsiComplex'),
            quantityKind:         qkVal !== undefined ? decodeQuantityKindPid(qkVal, 'DsiComplex.quantityKind') : undefined,
            unitPid:              upVal !== undefined ? decodeUnitPid(upVal, 'DsiComplex.unitPid')              : undefined,
            unitPhasePid:         phPid !== undefined ? decodeUnitPid(phPid, 'DsiComplex.unitPhasePid')         : undefined,
            dateTime:             optText(map, 'dateTime', 'DsiComplex'),
            bivariateUncertainty: biv !== undefined   ? decodeMultiUnc(biv)                                     : undefined,
        });
    }
    throw invalidMcbor(`Invalid DsiComplex.form '${form}'.`);
}

function decodeDSIComplex(val: CborValue): DSIComplex {
    const map = expectMap(val, 'DsiComplex');
    const dsi = reqText(map, 'dsi', 'DsiComplex');
    if (dsi !== 'complex') {
        throw invalidMcbor(`Expected D-SI 'complex', got '${dsi}'.`);
    }
    return decodeDSIComplexFromMap(map);
}

function encodeDSIRealList(list: DSIRealList, registry?: UnitRegistry): CborMap {
    const encodedItems = list.items.map(item => {
        const stripped = list.listUnivariateUncertainty !== undefined && item.uncertainty === list.listUnivariateUncertainty
            ? item.with({ uncertainty: undefined })
            : item;
        return encodeDSIReal(stripped, registry);
    });
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('realList')],
        [cbor.text('items'), cbor.array(encodedItems)],
    ];
    pushOptNonEmptyText(entries, 'label', list.label);
    pushOptText(entries, 'dateTime', list.dateTime);
    if (list.listQuantityKind !== undefined) {
        entries.push([cbor.text('listQuantityKind'), encodeDsiPid(list.listQuantityKind)]);
    }
    if (list.listUnit !== undefined) {
        entries.push([cbor.text('listUnit'), cbor.text(list.listUnit.text)]);
    }
    if (list.listUnitPid !== undefined) {
        entries.push([cbor.text('listUnitPid'), encodeDsiPid(list.listUnitPid)]);
    }
    pushOptInt(entries, 'listSignificantDigit', list.listSignificantDigit);
    if (list.listUnivariateUncertainty !== undefined) {
        entries.push([cbor.text('listUnivariateUncertainty'), encodeUnivariateUnc(list.listUnivariateUncertainty)]);
    }
    if (list.multivariateUncertainty !== undefined) {
        entries.push([cbor.text('multivariateUncertainty'), encodeRegionMU(list.multivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIRealListFromMap(map: ReadonlyMap<string, CborValue>, registry?: UnitRegistry): DSIRealList {
    const listQk   = map.get('listQuantityKind');
    const listUpid = map.get('listUnitPid');
    const listUncV = map.get('listUnivariateUncertainty');
    const multiVal = map.get('multivariateUncertainty');
    const listUnc  = listUncV !== undefined ? decodeUnivariateUnc(listUncV) : undefined;

    const rawItems = reqArray(map, 'items', 'DsiRealList', item => decodeDSIReal(item, registry));
    const items    = listUnc !== undefined
        ? rawItems.map(r => (r.uncertainty === undefined ? r.with({ uncertainty: listUnc }) : r))
        : rawItems;

    return new DSIRealList({
        items,
        label:                     optText(map, 'label', 'DsiRealList'),
        dateTime:                  optText(map, 'dateTime', 'DsiRealList'),
        listQuantityKind:          listQk !== undefined   ? decodeQuantityKindPid(listQk, 'DsiRealList.listQuantityKind') : undefined,
        listUnit:                  optText(map, 'listUnit', 'DsiRealList'),
        listUnitPid:               listUpid !== undefined ? decodeUnitPid(listUpid, 'DsiRealList.listUnitPid')            : undefined,
        listSignificantDigit:      optSafeInt(map, 'listSignificantDigit', 'DsiRealList'),
        listUnivariateUncertainty: listUnc,
        multivariateUncertainty:   multiVal !== undefined ? decodeRegionMU(multiVal)                                      : undefined,
    });
}

function encodeDSIRealListXmlList(list: DSIRealListXmlList): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('realListXMLList')],
        [cbor.text('values'), cbor.array(list.values.map(encodeDsiDecimal))],
        [cbor.text('units'), cbor.array(list.units.map(u => cbor.text(u.text)))],
    ];
    pushOptArray(entries, 'uniqueIds', list.uniqueIds, cbor.text);
    pushOptArray(entries, 'labels', list.labels, cbor.text);
    pushOptArray(entries, 'quantityKinds', list.quantityKinds, encodeDsiPid);
    pushOptArray(entries, 'unitPids', list.unitPids, encodeDsiPid);
    pushOptArray(entries, 'significantDigits', list.significantDigits, cbor.int);
    pushOptArray(entries, 'dateTimes', list.dateTimes, cbor.text);
    pushOptArray(entries, 'univariateUncertainties', list.univariateUncertainties, encodeUnivariateUnc);
    if (list.multivariateUncertainty !== undefined) {
        entries.push([cbor.text('multivariateUncertainty'), encodeMultiUnc(list.multivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIRealListXmlListFromMap(map: ReadonlyMap<string, CborValue>): DSIRealListXmlList {
    const multiVal = map.get('multivariateUncertainty');
    return new DSIRealListXmlList({
        values:                  reqArray(map, 'values', 'DsiRealListXmlList', i => decodeDsiDecimal(i, 'values[]')),
        units:                   reqArray(map, 'units', 'DsiRealListXmlList', i => expectText(i, 'units[]')),
        uniqueIds:               optArray(map, 'uniqueIds', 'DsiRealListXmlList', i => expectText(i, 'uniqueIds[]')),
        labels:                  optArray(map, 'labels', 'DsiRealListXmlList', i => expectText(i, 'labels[]')),
        quantityKinds:           optArray(map, 'quantityKinds', 'DsiRealListXmlList', i => decodeQuantityKindPid(i, 'quantityKinds[]')),
        unitPids:                optArray(map, 'unitPids', 'DsiRealListXmlList', i => decodeUnitPid(i, 'unitPids[]')),
        significantDigits:       optArray(map, 'significantDigits', 'DsiRealListXmlList', i => expectSafeInt(i, 'significantDigits[]')),
        dateTimes:               optArray(map, 'dateTimes', 'DsiRealListXmlList', i => expectText(i, 'dateTimes[]')),
        univariateUncertainties: optArray(map, 'univariateUncertainties', 'DsiRealListXmlList', decodeUnivariateUnc),
        multivariateUncertainty: multiVal !== undefined ? decodeMultiUnc(multiVal) : undefined,
    });
}

function decodeDSIRealListXmlList(val: CborValue): DSIRealListXmlList {
    const map = expectMap(val, 'DsiRealListXmlList');
    const dsi = reqText(map, 'dsi', 'DsiRealListXmlList');
    if (dsi !== 'realListXMLList') {
        throw invalidMcbor(`Expected D-SI 'realListXMLList', got '${dsi}'.`);
    }
    return decodeDSIRealListXmlListFromMap(map);
}

function encodeDSIRealIntervalXmlList(list: DSIRealIntervalXmlList): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('realIntervalXMLList')],
        [cbor.text('lowerBounds'), cbor.array(list.lowerBounds.map(encodeDsiDecimal))],
        [cbor.text('upperBounds'), cbor.array(list.upperBounds.map(encodeDsiDecimal))],
        [cbor.text('lowerBoundsInclusive'), cbor.bool(list.lowerBoundsInclusive)],
        [cbor.text('upperBoundsInclusive'), cbor.bool(list.upperBoundsInclusive)],
        [cbor.text('units'), cbor.array(list.units.map(u => cbor.text(u.text)))],
    ];
    pushOptArray(entries, 'labels', list.labels, cbor.text);
    pushOptArray(entries, 'unitPids', list.unitPids, encodeDsiPid);
    pushOptArray(entries, 'quantityKinds', list.quantityKinds, encodeDsiPid);
    pushOptArray(entries, 'dateTimes', list.dateTimes, cbor.text);
    return cbor.map(entries);
}

function decodeDSIRealIntervalXmlListFromMap(map: ReadonlyMap<string, CborValue>): DSIRealIntervalXmlList {
    return new DSIRealIntervalXmlList({
        lowerBounds:          reqArray(map, 'lowerBounds', 'DsiRealIntervalXmlList', i => decodeDsiDecimal(i, 'lowerBounds[]')),
        upperBounds:          reqArray(map, 'upperBounds', 'DsiRealIntervalXmlList', i => decodeDsiDecimal(i, 'upperBounds[]')),
        lowerBoundsInclusive: reqBool(map, 'lowerBoundsInclusive', 'DsiRealIntervalXmlList'),
        upperBoundsInclusive: reqBool(map, 'upperBoundsInclusive', 'DsiRealIntervalXmlList'),
        units:                reqArray(map, 'units', 'DsiRealIntervalXmlList', i => expectText(i, 'units[]')),
        labels:               optArray(map, 'labels', 'DsiRealIntervalXmlList', i => expectText(i, 'labels[]')),
        unitPids:             optArray(map, 'unitPids', 'DsiRealIntervalXmlList', i => decodeUnitPid(i, 'unitPids[]')),
        quantityKinds:        optArray(map, 'quantityKinds', 'DsiRealIntervalXmlList', i => decodeQuantityKindPid(i, 'quantityKinds[]')),
        dateTimes:            optArray(map, 'dateTimes', 'DsiRealIntervalXmlList', i => expectText(i, 'dateTimes[]')),
    });
}

function encodeDSIComplexList(list: DSIComplexList): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('complexList')],
        [cbor.text('items'), cbor.array(list.items.map(encodeDSIComplex))],
    ];
    pushOptNonEmptyText(entries, 'label', list.label);
    pushOptText(entries, 'dateTime', list.dateTime);
    if (list.listQuantityKind !== undefined) {
        entries.push([cbor.text('listQuantityKind'), encodeDsiPid(list.listQuantityKind)]);
    }
    if (list.listUnit !== undefined) {
        entries.push([cbor.text('listUnit'), cbor.text(list.listUnit.text)]);
    }
    if (list.listUnitPhase !== undefined) {
        entries.push([cbor.text('listUnitPhase'), cbor.text(list.listUnitPhase.text)]);
    }
    if (list.listUnitPid !== undefined) {
        entries.push([cbor.text('listUnitPid'), encodeDsiPid(list.listUnitPid)]);
    }
    if (list.listUnitPhasePid !== undefined) {
        entries.push([cbor.text('listUnitPhasePid'), encodeDsiPid(list.listUnitPhasePid)]);
    }
    if (list.listBivariateUncertainty !== undefined) {
        entries.push([cbor.text('listBivariateUncertainty'), encodeMultiUnc(list.listBivariateUncertainty)]);
    }
    if (list.multivariateUncertainty !== undefined) {
        entries.push([cbor.text('multivariateUncertainty'), encodeRegionMU(list.multivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIComplexListFromMap(map: ReadonlyMap<string, CborValue>): DSIComplexList {
    const listQk   = map.get('listQuantityKind');
    const listUpid = map.get('listUnitPid');
    const listPhP  = map.get('listUnitPhasePid');
    const listBiv  = map.get('listBivariateUncertainty');
    const multiVal = map.get('multivariateUncertainty');
    return new DSIComplexList({
        items:                    reqArray(map, 'items', 'DsiComplexList', decodeDSIComplex),
        label:                    optText(map, 'label', 'DsiComplexList'),
        dateTime:                 optText(map, 'dateTime', 'DsiComplexList'),
        listQuantityKind:         listQk !== undefined   ? decodeQuantityKindPid(listQk, 'DsiComplexList.listQuantityKind') : undefined,
        listUnit:                 optText(map, 'listUnit', 'DsiComplexList'),
        listUnitPhase:            optText(map, 'listUnitPhase', 'DsiComplexList'),
        listUnitPid:              listUpid !== undefined ? decodeUnitPid(listUpid, 'DsiComplexList.listUnitPid')            : undefined,
        listUnitPhasePid:         listPhP !== undefined  ? decodeUnitPid(listPhP, 'DsiComplexList.listUnitPhasePid')        : undefined,
        listBivariateUncertainty: listBiv !== undefined  ? decodeMultiUnc(listBiv)                                          : undefined,
        multivariateUncertainty:  multiVal !== undefined ? decodeRegionMU(multiVal)                                         : undefined,
    });
}

function encodeDSIComplexListXmlList(list: DSIComplexListXmlList): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('complexListXMLList')],
        [cbor.text('form'), cbor.text(list.form)],
        [cbor.text('firstComponents'), cbor.array(list.firstComponents.map(encodeDsiDecimal))],
        [cbor.text('secondComponents'), cbor.array(list.secondComponents.map(encodeDsiDecimal))],
        [cbor.text('units'), cbor.array(list.units.map(u => cbor.text(u.text)))],
    ];
    if (list.phaseUnits !== undefined && list.phaseUnits.length > 0) {
        entries.push([cbor.text('phaseUnits'), cbor.array(list.phaseUnits.map(u => cbor.text(u.text)))]);
    }
    pushOptArray(entries, 'labels', list.labels, cbor.text);
    pushOptArray(entries, 'quantityKinds', list.quantityKinds, encodeDsiPid);
    pushOptArray(entries, 'unitPids', list.unitPids, encodeDsiPid);
    pushOptArray(entries, 'phaseUnitPids', list.phaseUnitPids, encodeDsiPid);
    pushOptArray(entries, 'dateTimes', list.dateTimes, cbor.text);
    if (list.bivariateUncertainty !== undefined) {
        entries.push([cbor.text('bivariateUncertainty'), encodeMultiUnc(list.bivariateUncertainty)]);
    }
    if (list.multivariateUncertainty !== undefined) {
        entries.push([cbor.text('multivariateUncertainty'), encodeMultiUnc(list.multivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIComplexListXmlListFromMap(map: ReadonlyMap<string, CborValue>): DSIComplexListXmlList {
    const form  = reqText(map, 'form', 'DsiComplexListXmlList');
    const first = reqArray(map, 'firstComponents', 'DsiComplexListXmlList', i => decodeDsiDecimal(i, 'firstComponents[]'));
    const sec   = reqArray(map, 'secondComponents', 'DsiComplexListXmlList', i => decodeDsiDecimal(i, 'secondComponents[]'));
    const units = reqArray(map, 'units', 'DsiComplexListXmlList', i => expectText(i, 'units[]'));
    const biv   = map.get('bivariateUncertainty');
    const multi = map.get('multivariateUncertainty');

    if (form === 'cartesian') {
        return DSIComplexListXmlList.fromCartesian({
            realValues:              first,
            imagValues:              sec,
            units,
            labels:                  optArray(map, 'labels', 'DsiComplexListXmlList', i => expectText(i, 'labels[]')),
            quantityKinds:           optArray(map, 'quantityKinds', 'DsiComplexListXmlList', i => decodeQuantityKindPid(i, 'quantityKinds[]')),
            unitPids:                optArray(map, 'unitPids', 'DsiComplexListXmlList', i => decodeUnitPid(i, 'unitPids[]')),
            dateTimes:               optArray(map, 'dateTimes', 'DsiComplexListXmlList', i => expectText(i, 'dateTimes[]')),
            bivariateUncertainty:    biv !== undefined   ? decodeMultiUnc(biv)   : undefined,
            multivariateUncertainty: multi !== undefined ? decodeMultiUnc(multi) : undefined,
        });
    }
    if (form === 'polar') {
        return DSIComplexListXmlList.fromPolar({
            magnitudes:              first,
            phases:                  sec,
            units,
            phaseUnits:              reqArray(map, 'phaseUnits', 'DsiComplexListXmlList', i => expectText(i, 'phaseUnits[]')),
            labels:                  optArray(map, 'labels', 'DsiComplexListXmlList', i => expectText(i, 'labels[]')),
            quantityKinds:           optArray(map, 'quantityKinds', 'DsiComplexListXmlList', i => decodeQuantityKindPid(i, 'quantityKinds[]')),
            unitPids:                optArray(map, 'unitPids', 'DsiComplexListXmlList', i => decodeUnitPid(i, 'unitPids[]')),
            phaseUnitPids:           optArray(map, 'phaseUnitPids', 'DsiComplexListXmlList', i => decodeUnitPid(i, 'phaseUnitPids[]')),
            dateTimes:               optArray(map, 'dateTimes', 'DsiComplexListXmlList', i => expectText(i, 'dateTimes[]')),
            bivariateUncertainty:    biv !== undefined   ? decodeMultiUnc(biv)   : undefined,
            multivariateUncertainty: multi !== undefined ? decodeMultiUnc(multi) : undefined,
        });
    }
    throw invalidMcbor(`Invalid DsiComplexListXmlList.form '${form}'.`);
}

function encodeDSIList(list: DSIList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('list')],
        [cbor.text('children'), cbor.array(list.children.map(c => encodeDSIQuantity(c, registry)))],
    ];
    pushOptNonEmptyText(entries, 'label', list.label);
    pushOptText(entries, 'dateTime', list.dateTime);
    return cbor.map(entries);
}

function decodeDSIListMember(val: CborValue, registry?: UnitRegistry): DSIListMember {
    const qty = decodeDSIQuantity(val, registry);
    switch (qty.kind) {
        case 'realList':
        case 'realListXMLList':
        case 'complexList':
        case 'complexListXMLList':
        case 'list':
            return qty;
        default:
            throw invalidMcbor(`D-SI quantity '${qty.kind}' is not a valid <si:list> child member.`);
    }
}

function decodeDSIListFromMap(map: ReadonlyMap<string, CborValue>, registry?: UnitRegistry): DSIList {
    return new DSIList({
        children: reqArray(map, 'children', 'DsiList', item => decodeDSIListMember(item, registry)),
        label:    optText(map, 'label', 'DsiList'),
        dateTime: optText(map, 'dateTime', 'DsiList'),
    });
}

function encodeDSIQuantity(qty: AnyDSIQuantity, registry?: UnitRegistry): CborValue {
    switch (qty.kind) {
        case 'real':
            return encodeDSIReal(qty, registry);
        case 'realInterval':
            return encodeDSIRealInterval(qty);
        case 'constant':
            return encodeDSIConstant(qty);
        case 'complex':
            return encodeDSIComplex(qty);
        case 'hybrid':
            return cbor.map([
                [cbor.text('dsi'), cbor.text('hybrid')],
                [cbor.text('representations'), cbor.array(qty.representations.map(r => encodeDSIQuantity(r, registry)))],
            ]);
        case 'realList':
            return encodeDSIRealList(qty, registry);
        case 'realListXMLList':
            return encodeDSIRealListXmlList(qty);
        case 'realIntervalXMLList':
            return encodeDSIRealIntervalXmlList(qty);
        case 'complexList':
            return encodeDSIComplexList(qty);
        case 'complexListXMLList':
            return encodeDSIComplexListXmlList(qty);
        case 'list':
            return encodeDSIList(qty, registry);
    }
}

function decodeDSIQuantity(val: CborValue, registry?: UnitRegistry): AnyDSIQuantity {
    if (cbor.isTagged(val, METROLOGICAL_VALUE_TAG)) {
        const mv = metrologicalValueFromCbor(val, {
            strict: true,
            ...(registry !== undefined ? { registry } : {}),
        });
        return DSIReal.fromMetrologicalValue(mv);
    }
    const map = expectMap(val, 'DsiQuantity');
    const dsi = reqText(map, 'dsi', 'DsiQuantity');
    switch (dsi) {
        case 'real':
            return decodeDSIRealFromMap(map);
        case 'realInterval':
            return decodeDSIRealIntervalFromMap(map);
        case 'constant':
            return decodeDSIConstantFromMap(map);
        case 'complex':
            return decodeDSIComplexFromMap(map);
        case 'hybrid':
            return new DSIHybrid(
                reqArray(map, 'representations', 'DsiHybrid', item => decodeDSIQuantity(item, registry)),
            );
        case 'realList':
            return decodeDSIRealListFromMap(map, registry);
        case 'realListXMLList':
            return decodeDSIRealListXmlListFromMap(map);
        case 'realIntervalXMLList':
            return decodeDSIRealIntervalXmlListFromMap(map);
        case 'complexList':
            return decodeDSIComplexListFromMap(map);
        case 'complexListXMLList':
            return decodeDSIComplexListXmlListFromMap(map);
        case 'list':
            return decodeDSIListFromMap(map, registry);
        default:
            throw invalidMcbor(`Unknown D-SI quantity kind '${dsi}'.`);
    }
}

// ---------------------------------------------------------------------------
// §4.2 Common DCC Types
// ---------------------------------------------------------------------------

function encodeLocalizedString(s: DCCStringWithLang): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('value'), cbor.text(s.value)],
    ];
    pushOptText(entries, 'lang', s.lang);
    pushRefAttrs(entries, s);
    return cbor.map(entries);
}

function decodeLocalizedString(val: CborValue): DCCStringWithLang {
    const map  = expectMap(val, 'DccLocalizedString');
    const text = reqText(map, 'value', 'DccLocalizedString');
    const lang = optText(map, 'lang', 'DccLocalizedString');
    const refs = readRefAttrs(map, 'DccLocalizedString');
    return Object.freeze({
        value: text,
        ...(lang !== undefined ? { lang } : {}),
        ...refs,
    });
}

function encodeDCCText(text: DCCText): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('contents'), cbor.array(text.contents.map(encodeLocalizedString))],
    ];
    pushOptText(entries, 'id', text.id);
    pushOptArray(entries, 'refId', text.refId, cbor.text);
    return cbor.map(entries);
}

function decodeDCCText(val: CborValue): DCCText {
    const map      = expectMap(val, 'DccText');
    const contents = reqArray(map, 'contents', 'DccText', decodeLocalizedString);
    const id       = optText(map, 'id', 'DccText');
    const refId    = optArray(map, 'refId', 'DccText', i => expectText(i, 'DccText.refId[]'));
    return new DCCText(contents, {
        ...(id !== undefined    ? { id }    : {}),
        ...(refId !== undefined ? { refId } : {}),
    });
}

function encodeDCCByteData(bd: DCCByteData, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('fileName'), cbor.text(bd.fileName)],
        [cbor.text('mimeType'), cbor.text(bd.mimeType)],
        [cbor.text('data'), cbor.bytes(bd.toBytes())],
    ];
    if (bd.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(bd.name)]);
    }
    if (bd.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(bd.description, registry)]);
    }
    pushRefAttrs(entries, bd);
    return cbor.map(entries);
}

function decodeDCCByteData(val: CborValue, registry?: UnitRegistry): DCCByteData {
    const map    = expectMap(val, 'DccByteData');
    const nameV  = map.get('name');
    const descV  = map.get('description');
    const bytes  = expectBytes(reqField(map, 'data', 'DccByteData'), 'DccByteData.data');
    return DCCByteData.fromBytes(bytes, {
        fileName:    reqText(map, 'fileName', 'DccByteData'),
        mimeType:    reqText(map, 'mimeType', 'DccByteData'),
        name:        nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccByteData'),
    });
}

function encodeDCCCustomXml(custom: DCCXml): CborMap {
    const entries: CborEntry[] = [];
    if (custom.element !== undefined) {
        entries.push([cbor.text('element'), encodeXmlAstNode(custom.element)]);
    }
    pushRefAttrs(entries, custom);
    return cbor.map(entries);
}

function decodeDCCCustomXml(val: CborValue): DCCXml {
    const map    = expectMap(val, 'DccCustomXml');
    const elemV  = map.get('element');
    return new DCCXml({
        element: elemV !== undefined ? decodeXmlAstNode(elemV) : undefined,
        ...readRefAttrs(map, 'DccCustomXml'),
    });
}

function encodeDCCRichContentItem(item: DCCRichContentItem, registry?: UnitRegistry): CborMap {
    switch (item.kind) {
        case 'content':
            return cbor.map([
                [cbor.text('kind'), cbor.text('content')],
                [cbor.text('content'), encodeLocalizedString(item.content)],
            ]);
        case 'file':
            return cbor.map([
                [cbor.text('kind'), cbor.text('file')],
                [cbor.text('file'), encodeDCCByteData(item.file, registry)],
            ]);
        case 'formula':
            return cbor.map([
                [cbor.text('kind'), cbor.text('formula')],
                [cbor.text('formula'), encodeDCCFormula(item.formula, registry)],
            ]);
    }
}

function decodeDCCRichContentItem(val: CborValue, registry?: UnitRegistry): DCCRichContentItem {
    const map  = expectMap(val, 'DccRichContentItem');
    const kind = reqText(map, 'kind', 'DccRichContentItem');
    switch (kind) {
        case 'content':
            return Object.freeze({
                kind:    'content',
                content: decodeLocalizedString(reqField(map, 'content', 'DccRichContentItem')),
            });
        case 'file':
            return Object.freeze({
                kind: 'file',
                file: decodeDCCByteData(reqField(map, 'file', 'DccRichContentItem'), registry),
            });
        case 'formula':
            return Object.freeze({
                kind:    'formula',
                formula: decodeDCCFormula(reqField(map, 'formula', 'DccRichContentItem'), registry),
            });
        default:
            throw invalidMcbor(`Unknown DccRichContentItem kind '${kind}'.`);
    }
}

function encodeDCCRichContent(rc: DCCRichContent, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(rc.items.map(i => encodeDCCRichContentItem(i, registry)))],
    ];
    if (rc.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(rc.name)]);
    }
    pushRefAttrs(entries, rc);
    return cbor.map(entries);
}

function decodeDCCRichContent(val: CborValue, registry?: UnitRegistry): DCCRichContent {
    const map   = expectMap(val, 'DccRichContent');
    const nameV = map.get('name');
    const items = reqArray(map, 'items', 'DccRichContent', i => decodeDCCRichContentItem(i, registry), true);
    return new DCCRichContent({
        name: nameV !== undefined ? decodeDCCText(nameV) : undefined,
        items,
        ...readRefAttrs(map, 'DccRichContent'),
    });
}

function encodeDCCPositionCoordinates(coords: DCCPositionCoordinates, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('positionCoordinateSystem'), cbor.text(coords.positionCoordinateSystem)],
        [cbor.text('positionCoordinate1'), encodeDSIReal(coords.positionCoordinate1, registry)],
        [cbor.text('positionCoordinate2'), encodeDSIReal(coords.positionCoordinate2, registry)],
    ];
    if (coords.positionCoordinate3 !== undefined) {
        entries.push([cbor.text('positionCoordinate3'), encodeDSIReal(coords.positionCoordinate3, registry)]);
    }
    pushOptText(entries, 'reference', coords.reference);
    if (coords.declaration !== undefined) {
        entries.push([cbor.text('declaration'), encodeDCCRichContent(coords.declaration, registry)]);
    }
    pushOptText(entries, 'link', coords.link);
    pushRefAttrs(entries, coords);
    return cbor.map(entries);
}

function decodeDCCPositionCoordinates(val: CborValue, registry?: UnitRegistry): DCCPositionCoordinates {
    const map   = expectMap(val, 'DccPositionCoordinates');
    const c3Val = map.get('positionCoordinate3');
    const declV = map.get('declaration');
    return new DCCPositionCoordinates({
        positionCoordinateSystem: reqText(map, 'positionCoordinateSystem', 'DccPositionCoordinates'),
        positionCoordinate1:      decodeDSIReal(reqField(map, 'positionCoordinate1', 'DccPositionCoordinates'), registry),
        positionCoordinate2:      decodeDSIReal(reqField(map, 'positionCoordinate2', 'DccPositionCoordinates'), registry),
        positionCoordinate3:      c3Val !== undefined ? decodeDSIReal(c3Val, registry)        : undefined,
        reference:                optText(map, 'reference', 'DccPositionCoordinates'),
        declaration:              declV !== undefined ? decodeDCCRichContent(declV, registry) : undefined,
        link:                     optText(map, 'link', 'DccPositionCoordinates'),
        ...readRefAttrs(map, 'DccPositionCoordinates'),
    });
}

function encodeDCCLocationField(field: DCCLocationField, registry?: UnitRegistry): CborMap {
    switch (field.kind) {
        case 'further':
            return cbor.map([
                [cbor.text('kind'), cbor.text('further')],
                [cbor.text('further'), encodeDCCRichContent(field.value, registry)],
            ]);
        case 'positionCoordinates':
            return cbor.map([
                [cbor.text('kind'), cbor.text('positionCoordinates')],
                [cbor.text('positionCoordinates'), encodeDCCPositionCoordinates(field.value, registry)],
            ]);
        case 'city':
        case 'countryCode':
        case 'postCode':
        case 'postOfficeBox':
        case 'state':
        case 'street':
        case 'streetNo':
            return cbor.map([
                [cbor.text('kind'), cbor.text(field.kind)],
                [cbor.text('value'), cbor.text(field.value)],
            ]);
    }
}

function decodeDCCLocationField(val: CborValue, registry?: UnitRegistry): DCCLocationField {
    const map  = expectMap(val, 'DccLocationField');
    const kind = reqText(map, 'kind', 'DccLocationField');
    switch (kind) {
        case 'further':
            return { kind: 'further', value: decodeDCCRichContent(reqField(map, 'further', 'DccLocationField'), registry) };
        case 'positionCoordinates':
            return {
                kind:  'positionCoordinates',
                value: decodeDCCPositionCoordinates(reqField(map, 'positionCoordinates', 'DccLocationField'), registry),
            };
        case 'city':
        case 'countryCode':
        case 'postCode':
        case 'postOfficeBox':
        case 'state':
        case 'street':
        case 'streetNo':
            return { kind, value: reqText(map, 'value', 'DccLocationField') };
        default:
            throw invalidMcbor(`Unknown DccLocationField kind '${kind}'.`);
    }
}

function encodeDCCLocation(loc: DCCLocation, registry?: UnitRegistry): CborMap {
    return cbor.map([
        [cbor.text('fields'), cbor.array(loc.fields.map(f => encodeDCCLocationField(f, registry)))],
    ]);
}

function decodeDCCLocation(val: CborValue, registry?: UnitRegistry): DCCLocation {
    const map = expectMap(val, 'DccLocation');
    return new DCCLocation({
        fields: reqArray(map, 'fields', 'DccLocation', i => decodeDCCLocationField(i, registry)),
    });
}

function encodeDCCContactLike(
    contact: DCCContact | DCCContactNotStrict,
    registry?: UnitRegistry,
): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(contact.name)],
    ];
    pushOptText(entries, 'eMail', contact.eMail);
    pushOptText(entries, 'phone', contact.phone);
    pushOptText(entries, 'fax', contact.fax);
    pushOptText(entries, 'link', contact.link);
    if (contact.location !== undefined) {
        entries.push([cbor.text('location'), encodeDCCLocation(contact.location, registry)]);
    }
    if (contact.descriptionData !== undefined) {
        entries.push([cbor.text('descriptionData'), encodeDCCByteData(contact.descriptionData, registry)]);
    }
    pushRefAttrs(entries, contact);
    return cbor.map(entries);
}

function decodeDCCContact(val: CborValue, registry?: UnitRegistry): DCCContact {
    const map   = expectMap(val, 'DccContact');
    const descV = map.get('descriptionData');
    return new DCCContact({
        name:            decodeDCCText(reqField(map, 'name', 'DccContact')),
        eMail:           optText(map, 'eMail', 'DccContact'),
        phone:           optText(map, 'phone', 'DccContact'),
        fax:             optText(map, 'fax', 'DccContact'),
        link:            optText(map, 'link', 'DccContact'),
        location:        decodeDCCLocation(reqField(map, 'location', 'DccContact'), registry),
        descriptionData: descV !== undefined ? decodeDCCByteData(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccContact'),
    });
}

function decodeDCCContactNotStrict(val: CborValue, registry?: UnitRegistry): DCCContactNotStrict {
    const map   = expectMap(val, 'DccContactNotStrict');
    const locV  = map.get('location');
    const descV = map.get('descriptionData');
    return new DCCContactNotStrict({
        name:            decodeDCCText(reqField(map, 'name', 'DccContactNotStrict')),
        eMail:           optText(map, 'eMail', 'DccContactNotStrict'),
        phone:           optText(map, 'phone', 'DccContactNotStrict'),
        fax:             optText(map, 'fax', 'DccContactNotStrict'),
        link:            optText(map, 'link', 'DccContactNotStrict'),
        location:        locV !== undefined  ? decodeDCCLocation(locV, registry)  : undefined,
        descriptionData: descV !== undefined ? decodeDCCByteData(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccContactNotStrict'),
    });
}

function encodeDCCSoftware(sw: DCCSoftware, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(sw.name)],
        [cbor.text('release'), cbor.text(sw.release)],
    ];
    pushOptText(entries, 'type', sw.type);
    if (sw.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(sw.description, registry)]);
    }
    pushRefAttrs(entries, sw);
    return cbor.map(entries);
}

function decodeDCCSoftware(val: CborValue, registry?: UnitRegistry): DCCSoftware {
    const map   = expectMap(val, 'DccSoftware');
    const typeV = optText(map, 'type', 'DccSoftware');
    const descV = map.get('description');
    return new DCCSoftware({
        name:        decodeDCCText(reqField(map, 'name', 'DccSoftware')),
        release:     reqText(map, 'release', 'DccSoftware'),
        type:        typeV !== undefined ? (typeV as DCCSoftwareType)             : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry)  : undefined,
        ...readRefAttrs(map, 'DccSoftware'),
    });
}

function encodeDCCIdentification(id: DCCIdentification): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('issuer'), cbor.text(id.issuer)],
        [cbor.text('value'), cbor.text(id.value)],
    ];
    if (id.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(id.name)]);
    }
    pushRefAttrs(entries, id);
    return cbor.map(entries);
}

function decodeDCCIdentification(val: CborValue): DCCIdentification {
    const map   = expectMap(val, 'DccIdentification');
    const nameV = map.get('name');
    return new DCCIdentification({
        issuer: reqText(map, 'issuer', 'DccIdentification') as DCCIdentificationIssuer,
        value:  reqText(map, 'value', 'DccIdentification'),
        name:   nameV !== undefined ? decodeDCCText(nameV) : undefined,
        ...readRefAttrs(map, 'DccIdentification'),
    });
}

function encodeDCCEquipmentClass(ec: DCCEquipmentClass): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('reference'), cbor.text(ec.reference)],
        [cbor.text('classID'), cbor.text(ec.classID)],
    ];
    pushOptText(entries, 'link', ec.link);
    pushRefAttrs(entries, ec);
    return cbor.map(entries);
}

function decodeDCCEquipmentClass(val: CborValue): DCCEquipmentClass {
    const map = expectMap(val, 'DccEquipmentClass');
    return new DCCEquipmentClass({
        reference: reqText(map, 'reference', 'DccEquipmentClass'),
        classID:   reqText(map, 'classID', 'DccEquipmentClass'),
        link:      optText(map, 'link', 'DccEquipmentClass'),
        ...readRefAttrs(map, 'DccEquipmentClass'),
    });
}

function encodeDCCHash(hash: DCCHash, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('referral'), encodeDCCText(hash.referral)],
        [cbor.text('referralID'), cbor.text(hash.referralID)],
        [cbor.text('procedure'), cbor.text(hash.procedure)],
        [cbor.text('value'), cbor.text(hash.value)],
    ];
    if (hash.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(hash.description, registry)]);
    }
    pushOptBool(entries, 'inValidityRange', hash.inValidityRange);
    pushOptBool(entries, 'traceable', hash.traceable);
    if (hash.linkedReport !== undefined) {
        entries.push([cbor.text('linkedReport'), encodeDCCHash(hash.linkedReport, registry)]);
    }
    pushRefAttrs(entries, hash);
    return cbor.map(entries);
}

function decodeDCCHash(val: CborValue, registry?: UnitRegistry): DCCHash {
    const map     = expectMap(val, 'DccHash');
    const descV   = map.get('description');
    const linkedV = map.get('linkedReport');
    return new DCCHash({
        referral:        decodeDCCText(reqField(map, 'referral', 'DccHash')),
        referralID:      reqText(map, 'referralID', 'DccHash'),
        procedure:       reqText(map, 'procedure', 'DccHash'),
        value:           reqText(map, 'value', 'DccHash'),
        description:     descV !== undefined   ? decodeDCCRichContent(descV, registry) : undefined,
        inValidityRange: optBool(map, 'inValidityRange', 'DccHash'),
        traceable:       optBool(map, 'traceable', 'DccHash'),
        linkedReport:    linkedV !== undefined ? decodeDCCHash(linkedV, registry)      : undefined,
        ...readRefAttrs(map, 'DccHash'),
    });
}

function encodeDCCRefList(rl: DCCRefList, registry?: UnitRegistry): CborMap {
    const encodedRefs: CborValue[] = rl.refs.map(r =>
        r.refId !== undefined ? cbor.text(r.refId) : cbor.nullValue,
    );
    const entries: CborEntry[] = [
        [cbor.text('refs'), cbor.array(encodedRefs)],
    ];
    if (rl.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(rl.name)]);
    }
    if (rl.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(rl.description, registry)]);
    }
    pushRefAttrs(entries, { id: rl.id, refType: rl.refType }, { index: rl.index });
    return cbor.map(entries);
}

function decodeDCCRefList(val: CborValue, registry?: UnitRegistry): DCCRefList {
    const map   = expectMap(val, 'DccRefList');
    const nameV = map.get('name');
    const descV = map.get('description');
    const refs: DCCRefEntry[] = reqArray(map, 'refs', 'DccRefList', item => {
        if (item.type === 'null') {
            return {};
        }
        return { refId: expectText(item, 'DccRefList.refs[]') };
    });
    const refAttrs = readRefAttrs(map, 'DccRefList');
    return new DCCRefList({
        refs,
        name:        nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        id:          refAttrs.id,
        refType:     refAttrs.refType,
        index:       optNonNegSafeInt(map, 'index', 'DccRefList'),
    });
}

function encodeQuantityValue(val: DCCQuantityValue | DCCPrimitiveQuantityValue, registry?: UnitRegistry): CborValue {
    switch (val.kind) {
        case 'noQuantity':
            return cbor.map([
                [cbor.text('kind'), cbor.text('noQuantity')],
                [cbor.text('content'), encodeDCCRichContent(val.content, registry)],
            ]);
        case 'charsXMLList':
            return cbor.map([
                [cbor.text('kind'), cbor.text('charsXMLList')],
                [cbor.text('values'), cbor.array(val.values.map(cbor.text))],
            ]);
        case 'dsi':
            return encodeDSIQuantity(val.quantity, registry);
        case 'dsiList':
            return encodeDSIList(val.list, registry);
    }
}

function decodePrimitiveQuantityValue(val: CborValue, registry?: UnitRegistry): DCCPrimitiveQuantityValue {
    if (cbor.isTagged(val, METROLOGICAL_VALUE_TAG)) {
        return Object.freeze({ kind: 'dsi', quantity: decodeDSIReal(val, registry) });
    }
    const map  = expectMap(val, 'DccPrimitiveQuantityValue');
    const kind = optText(map, 'kind', 'DccPrimitiveQuantityValue');
    if (kind === 'noQuantity') {
        return Object.freeze({
            kind:    'noQuantity',
            content: decodeDCCRichContent(reqField(map, 'content', 'noQuantity'), registry),
        });
    }
    if (kind === 'charsXMLList') {
        return Object.freeze({
            kind:   'charsXMLList',
            values: Object.freeze(reqArray(map, 'values', 'charsXMLList', i => expectText(i, 'charsXMLList.values[]'), true)),
        });
    }
    const dsi = decodeDSIQuantity(val, registry);
    if (dsi.kind === 'real' ||
        dsi.kind === 'realInterval' ||
        dsi.kind === 'hybrid' ||
        dsi.kind === 'complex' ||
        dsi.kind === 'constant' ||
        dsi.kind === 'realListXMLList' ||
        dsi.kind === 'complexListXMLList') {
        return Object.freeze({ kind: 'dsi', quantity: dsi });
    }
    throw invalidMcbor(`D-SI quantity '${dsi.kind}' is not valid in primitiveQuantity.`);
}

function decodeQuantityValue(val: CborValue, registry?: UnitRegistry): DCCQuantityValue {
    if (!cbor.isTagged(val, METROLOGICAL_VALUE_TAG)) {
        const map = expectMap(val, 'DccQuantityValue');
        if (optText(map, 'dsi', 'DccQuantityValue') === 'list') {
            return Object.freeze({ kind: 'dsiList', list: decodeDSIListFromMap(map, registry) });
        }
    }
    return decodePrimitiveQuantityValue(val, registry);
}

function encodeDCCPrimitiveQuantity(pq: DCCPrimitiveQuantity, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('value'), encodeQuantityValue(pq.value, registry)],
    ];
    if (pq.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(pq.name)]);
    }
    if (pq.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(pq.description, registry)]);
    }
    pushRefAttrs(entries, pq, { index: pq.index });
    return cbor.map(entries);
}

function decodeDCCPrimitiveQuantity(val: CborValue, registry?: UnitRegistry): DCCPrimitiveQuantity {
    const map   = expectMap(val, 'DccPrimitiveQuantity');
    const nameV = map.get('name');
    const descV = map.get('description');
    return new DCCPrimitiveQuantity({
        value:       decodePrimitiveQuantityValue(reqField(map, 'value', 'DccPrimitiveQuantity'), registry),
        name:        nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        index:       optNonNegSafeInt(map, 'index', 'DccPrimitiveQuantity'),
        ...readRefAttrs(map, 'DccPrimitiveQuantity'),
    });
}

function encodeDCCVariable(v: DCCVariable, registry?: UnitRegistry): CborMap {
    const domVal: CborMap = v.domain.kind === 'unit'
        ? cbor.map([
              [cbor.text('kind'), cbor.text('unit')],
              [cbor.text('unit'), cbor.text(v.domain.unit.text)],
          ])
        : cbor.map([
              [cbor.text('kind'), cbor.text('domain')],
              [
                  cbor.text('quantities'),
                  encodeAttributedList(
                      v.domain.quantities,
                      v.domain.attributes,
                      q => encodeDCCPrimitiveQuantity(q, registry),
                  ),
              ],
          ]);

    const entries: CborEntry[] = [
        [cbor.text('domain'), domVal],
    ];
    if (v.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(v.name)]);
    }
    if (v.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(v.description, registry)]);
    }
    if (v.inputQuantityRefList !== undefined) {
        entries.push([cbor.text('inputQuantityRefList'), encodeDCCRefList(v.inputQuantityRefList, registry)]);
    }
    pushRefAttrs(entries, v);
    return cbor.map(entries);
}

function decodeDCCVariable(val: CborValue, registry?: UnitRegistry): DCCVariable {
    const map      = expectMap(val, 'DccVariable');
    const domMap   = expectMap(reqField(map, 'domain', 'DccVariable'), 'DccVariable.domain');
    const domKind  = reqText(domMap, 'kind', 'DccVariable.domain');
    let domain: DCCVariableDomain | string;
    if (domKind === 'unit') {
        domain = reqText(domMap, 'unit', 'DccVariable.domain');
    } else if (domKind === 'domain') {
        const list = decodeAttributedList(
            reqField(domMap, 'quantities', 'DccVariable.domain'),
            'DccVariable.domain.quantities',
            i => decodeDCCPrimitiveQuantity(i, registry),
        );
        domain = {
            kind:       'domain',
            quantities: list.items,
            attributes: hasAnyRefAttr(list) ? { id: list.id, refId: list.refId, refType: list.refType } : undefined,
        };
    } else {
        throw invalidMcbor(`Unknown DccVariable.domain kind '${domKind}'.`);
    }

    const nameV = map.get('name');
    const descV = map.get('description');
    const refLV = map.get('inputQuantityRefList');
    return new DCCVariable({
        domain,
        name:                 nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description:          descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        inputQuantityRefList: refLV !== undefined ? decodeDCCRefList(refLV, registry)     : undefined,
        ...readRefAttrs(map, 'DccVariable'),
    });
}

function encodeDCCFormula(f: DCCFormula, registry?: UnitRegistry): CborMap {
    const exprVal: CborMap = f.expression.kind === 'latex'
        ? cbor.map([
              [cbor.text('kind'), cbor.text('latex')],
              [cbor.text('latex'), cbor.text(f.expression.latex)],
          ])
        : cbor.map([
              [cbor.text('kind'), cbor.text('mathml')],
              [cbor.text('mathml'), encodeDCCCustomXml(f.expression.mathml)],
          ]);

    const entries: CborEntry[] = [
        [cbor.text('expression'), exprVal],
    ];
    if (f.parameters !== undefined && f.parameters.length > 0) {
        entries.push([
            cbor.text('parameters'),
            encodeAttributedList(f.parameters, f.parametersAttributes, p => encodeDCCPrimitiveQuantity(p, registry)),
        ]);
    }
    pushOptArray(entries, 'variables', f.variables, v => encodeDCCVariable(v, registry));
    if (f.codomain !== undefined) {
        const codVal: CborMap = f.codomain.kind === 'unit'
            ? cbor.map([
                  [cbor.text('kind'), cbor.text('unit')],
                  [cbor.text('unit'), cbor.text(f.codomain.unit.text)],
              ])
            : cbor.map([
                  [cbor.text('kind'), cbor.text('codomain')],
                  [
                      cbor.text('quantities'),
                      encodeAttributedList(
                          f.codomain.quantities,
                          f.codomain.attributes,
                          q => encodeDCCPrimitiveQuantity(q, registry),
                      ),
                  ],
              ]);
        entries.push([cbor.text('codomain'), codVal]);
    }
    pushRefAttrs(entries, f);
    return cbor.map(entries);
}

function decodeDCCFormula(val: CborValue, registry?: UnitRegistry): DCCFormula {
    const map      = expectMap(val, 'DccFormula');
    const exprMap  = expectMap(reqField(map, 'expression', 'DccFormula'), 'DccFormula.expression');
    const exprKind = reqText(exprMap, 'kind', 'DccFormula.expression');
    let expression: DCCFormulaExpression;
    if (exprKind === 'latex') {
        expression = { kind: 'latex', latex: reqText(exprMap, 'latex', 'DccFormula.expression') };
    } else if (exprKind === 'mathml') {
        expression = { kind: 'mathml', mathml: decodeDCCCustomXml(reqField(exprMap, 'mathml', 'DccFormula.expression')) };
    } else {
        throw invalidMcbor(`Unknown DccFormula.expression kind '${exprKind}'.`);
    }

    const paramsV = map.get('parameters');
    const paramsList = paramsV !== undefined
        ? decodeAttributedList(paramsV, 'DccFormula.parameters', i => decodeDCCPrimitiveQuantity(i, registry))
        : undefined;

    let codomain: DCCFormulaCodomain | string | undefined;
    const codV = map.get('codomain');
    if (codV !== undefined) {
        const codMap  = expectMap(codV, 'DccFormula.codomain');
        const codKind = reqText(codMap, 'kind', 'DccFormula.codomain');
        if (codKind === 'unit') {
            codomain = reqText(codMap, 'unit', 'DccFormula.codomain');
        } else if (codKind === 'codomain') {
            const list = decodeAttributedList(
                reqField(codMap, 'quantities', 'DccFormula.codomain'),
                'DccFormula.codomain.quantities',
                i => decodeDCCPrimitiveQuantity(i, registry),
            );
            codomain = {
                kind:       'codomain',
                quantities: list.items,
                attributes: hasAnyRefAttr(list) ? { id: list.id, refId: list.refId, refType: list.refType } : undefined,
            };
        } else {
            throw invalidMcbor(`Unknown DccFormula.codomain kind '${codKind}'.`);
        }
    }

    return new DCCFormula({
        expression,
        parameters:           paramsList?.items,
        parametersAttributes: paramsList !== undefined && hasAnyRefAttr(paramsList)
            ? { id: paramsList.id, refId: paramsList.refId, refType: paramsList.refType }
            : undefined,
        variables:            optArray(map, 'variables', 'DccFormula', i => decodeDCCVariable(i, registry)),
        codomain,
        ...readRefAttrs(map, 'DccFormula'),
    });
}

// ---------------------------------------------------------------------------
// §4.3 Administrative Data & §4.4 Measurement Results
// ---------------------------------------------------------------------------

function encodeDCCStatementMetaData(stmt: DCCStatementMetaData, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [];
    if (stmt.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(stmt.name)]);
    }
    if (stmt.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(stmt.description, registry)]);
    }
    pushOptArray(entries, 'countryCodesISO3166', stmt.countryCodesISO3166, cbor.text);
    pushOptText(entries, 'convention', stmt.convention);
    pushOptBool(entries, 'traceable', stmt.traceable);
    pushOptArray(entries, 'norms', stmt.norms, cbor.text);
    pushOptArray(entries, 'references', stmt.references, cbor.text);
    pushOptArray(entries, 'links', stmt.links, cbor.text);
    if (stmt.declaration !== undefined) {
        entries.push([cbor.text('declaration'), encodeDCCRichContent(stmt.declaration, registry)]);
    }
    pushOptBool(entries, 'valid', stmt.valid);
    pushOptArray(entries, 'validXMLList', stmt.validXMLList, cbor.bool);
    pushOptText(entries, 'date', stmt.date);
    pushOptText(entries, 'period', stmt.period);
    if (stmt.respAuthority !== undefined) {
        entries.push([cbor.text('respAuthority'), encodeDCCContactLike(stmt.respAuthority, registry)]);
    }
    pushOptText(entries, 'conformity', stmt.conformity);
    pushOptArray(entries, 'conformityXMLList', stmt.conformityXMLList, cbor.text);
    if (stmt.data !== undefined) {
        entries.push([cbor.text('data'), encodeDCCData(stmt.data, registry)]);
    }
    pushOptText(entries, 'nonSIDefinition', stmt.nonSIDefinition);
    pushOptText(entries, 'nonSIUnit', stmt.nonSIUnit);
    if (stmt.location !== undefined) {
        entries.push([cbor.text('location'), encodeDCCLocation(stmt.location, registry)]);
    }
    pushRefAttrs(entries, stmt);
    return cbor.map(entries);
}

function decodeDCCStatementMetaData(val: CborValue, registry?: UnitRegistry): DCCStatementMetaData {
    const map   = expectMap(val, 'DccStatementMetaData');
    const nameV = map.get('name');
    const descV = map.get('description');
    const declV = map.get('declaration');
    const authV = map.get('respAuthority');
    const dataV = map.get('data');
    const locV  = map.get('location');
    const confV = optText(map, 'conformity', 'DccStatementMetaData');
    return new DCCStatementMetaData({
        name:                nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description:         descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        countryCodesISO3166: optArray(map, 'countryCodesISO3166', 'DccStatementMetaData', i => expectText(i, 'countryCodesISO3166[]')),
        convention:          optText(map, 'convention', 'DccStatementMetaData'),
        traceable:           optBool(map, 'traceable', 'DccStatementMetaData'),
        norms:               optArray(map, 'norms', 'DccStatementMetaData', i => expectText(i, 'norms[]')),
        references:          optArray(map, 'references', 'DccStatementMetaData', i => expectText(i, 'references[]')),
        links:               optArray(map, 'links', 'DccStatementMetaData', i => expectText(i, 'links[]')),
        declaration:         declV !== undefined ? decodeDCCRichContent(declV, registry) : undefined,
        valid:               optBool(map, 'valid', 'DccStatementMetaData'),
        validXMLList:        optArray(map, 'validXMLList', 'DccStatementMetaData', i => expectBool(i, 'validXMLList[]')),
        date:                optText(map, 'date', 'DccStatementMetaData'),
        period:              optText(map, 'period', 'DccStatementMetaData'),
        respAuthority:       authV !== undefined ? decodeDCCContact(authV, registry)     : undefined,
        conformity:          confV !== undefined ? (confV as DCCConformityStatus)        : undefined,
        conformityXMLList:   optArray(map, 'conformityXMLList', 'DccStatementMetaData', i => expectText(i, 'conformityXMLList[]') as DCCConformityStatus),
        data:                dataV !== undefined ? decodeDCCData(dataV, registry)        : undefined,
        nonSIDefinition:     optText(map, 'nonSIDefinition', 'DccStatementMetaData'),
        nonSIUnit:           optText(map, 'nonSIUnit', 'DccStatementMetaData'),
        location:            locV !== undefined  ? decodeDCCLocation(locV, registry)     : undefined,
        ...readRefAttrs(map, 'DccStatementMetaData'),
    });
}

function encodeDCCInstrumentQuantity(iq: DCCInstrumentQuantity, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('value'), encodeQuantityValue(iq.value, registry)],
    ];
    if (iq.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(iq.name)]);
    }
    if (iq.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(iq.description, registry)]);
    }
    pushOptArray(entries, 'metaDataList', iq.metaDataList, m => encodeDCCStatementMetaData(m, registry));
    pushRefAttrs(entries, iq, { index: iq.index });
    return cbor.map(entries);
}

function decodeDCCInstrumentQuantity(val: CborValue, registry?: UnitRegistry): DCCInstrumentQuantity {
    const map   = expectMap(val, 'DccInstrumentQuantity');
    const nameV = map.get('name');
    const descV = map.get('description');
    return new DCCInstrumentQuantity({
        value:        decodePrimitiveQuantityValue(reqField(map, 'value', 'DccInstrumentQuantity'), registry),
        name:         nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description:  descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        metaDataList: optArray(map, 'metaDataList', 'DccInstrumentQuantity', i => decodeDCCStatementMetaData(i, registry)),
        index:        optNonNegSafeInt(map, 'index', 'DccInstrumentQuantity'),
        ...readRefAttrs(map, 'DccInstrumentQuantity'),
    });
}

function encodeDCCRefTypeDefinition(def: DCCRefTypeDefinition, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(def.name)],
        [cbor.text('namespace'), cbor.text(def.namespace)],
        [cbor.text('link'), cbor.text(def.link)],
    ];
    if (def.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(def.description, registry)]);
    }
    pushOptText(entries, 'release', def.release);
    pushOptText(entries, 'value', def.value);
    pushOptText(entries, 'procedure', def.procedure);
    pushOptArray(entries, 'refType', def.refType, cbor.text);
    return cbor.map(entries);
}

function decodeDCCRefTypeDefinition(val: CborValue, registry?: UnitRegistry): DCCRefTypeDefinition {
    const map   = expectMap(val, 'DccRefTypeDefinition');
    const descV = map.get('description');
    return new DCCRefTypeDefinition({
        name:        decodeDCCText(reqField(map, 'name', 'DccRefTypeDefinition')),
        namespace:   reqText(map, 'namespace', 'DccRefTypeDefinition'),
        link:        reqText(map, 'link', 'DccRefTypeDefinition'),
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        release:     optText(map, 'release', 'DccRefTypeDefinition'),
        value:       optText(map, 'value', 'DccRefTypeDefinition'),
        procedure:   optText(map, 'procedure', 'DccRefTypeDefinition'),
        refType:     optArray(map, 'refType', 'DccRefTypeDefinition', i => expectText(i, 'DccRefTypeDefinition.refType[]')),
    });
}

function encodeDCCCoreData(core: DCCCoreData, registry?: UnitRegistry): CborMap {
    const perfEntries: CborEntry[] = [
        [cbor.text('value'), cbor.text(core.performanceLocation.value)],
    ];
    pushRefAttrs(perfEntries, core.performanceLocation);

    const entries: CborEntry[] = [
        [cbor.text('countryCodeISO3166_1'), cbor.text(core.countryCodeISO3166_1)],
        [cbor.text('usedLangCodeISO639_1'), cbor.array(core.usedLangCodeISO639_1.map(cbor.text))],
        [cbor.text('mandatoryLangCodeISO639_1'), cbor.array(core.mandatoryLangCodeISO639_1.map(cbor.text))],
        [cbor.text('uniqueIdentifier'), cbor.text(core.uniqueIdentifier)],
        [cbor.text('beginPerformanceDate'), cbor.text(core.beginPerformanceDate)],
        [cbor.text('endPerformanceDate'), cbor.text(core.endPerformanceDate)],
        [cbor.text('performanceLocation'), cbor.map(perfEntries)],
    ];
    pushOptArray(entries, 'identifications', core.identifications, encodeDCCIdentification);
    pushOptText(entries, 'receiptDate', core.receiptDate);
    pushOptText(entries, 'issueDate', core.issueDate);
    if (core.reportAmendedSubstituted !== undefined) {
        const amendEntries: CborEntry[] = [
            [cbor.text('typeOfChange'), cbor.text(core.reportAmendedSubstituted.typeOfChange)],
            [cbor.text('replacedUniqueIdentifier'), cbor.text(core.reportAmendedSubstituted.replacedUniqueIdentifier)],
        ];
        pushRefAttrs(amendEntries, core.reportAmendedSubstituted);
        entries.push([cbor.text('reportAmendedSubstituted'), cbor.map(amendEntries)]);
    }
    if (core.previousReport !== undefined) {
        entries.push([cbor.text('previousReport'), encodeDCCHash(core.previousReport, registry)]);
    }
    return cbor.map(entries);
}

function decodeDCCCoreData(val: CborValue, registry?: UnitRegistry): DCCCoreData {
    const map     = expectMap(val, 'DccCoreData');
    const perfMap = expectMap(reqField(map, 'performanceLocation', 'DccCoreData'), 'DccCoreData.performanceLocation');
    const perfLoc = new DCCPerformanceLocation({
        value: reqText(perfMap, 'value', 'DccPerformanceLocation') as DCCPerformanceLocationValue,
        ...readRefAttrs(perfMap, 'DccPerformanceLocation'),
    });

    let amend: DCCReportAmendedSubstituted | undefined;
    const amendV = map.get('reportAmendedSubstituted');
    if (amendV !== undefined) {
        const amendMap = expectMap(amendV, 'DccReportAmendedSubstituted');
        amend = new DCCReportAmendedSubstituted({
            typeOfChange:             reqText(amendMap, 'typeOfChange', 'DccReportAmendedSubstituted') as DCCReportChangeType,
            replacedUniqueIdentifier: reqText(amendMap, 'replacedUniqueIdentifier', 'DccReportAmendedSubstituted'),
            ...readRefAttrs(amendMap, 'DccReportAmendedSubstituted'),
        });
    }

    const prevV = map.get('previousReport');
    return new DCCCoreData({
        countryCodeISO3166_1:      reqText(map, 'countryCodeISO3166_1', 'DccCoreData'),
        usedLangCodeISO639_1:      reqArray(map, 'usedLangCodeISO639_1', 'DccCoreData', i => expectText(i, 'usedLangCodeISO639_1[]')),
        mandatoryLangCodeISO639_1: reqArray(map, 'mandatoryLangCodeISO639_1', 'DccCoreData', i => expectText(i, 'mandatoryLangCodeISO639_1[]')),
        uniqueIdentifier:          reqText(map, 'uniqueIdentifier', 'DccCoreData'),
        identifications:           optArray(map, 'identifications', 'DccCoreData', decodeDCCIdentification),
        receiptDate:               optText(map, 'receiptDate', 'DccCoreData'),
        beginPerformanceDate:      reqText(map, 'beginPerformanceDate', 'DccCoreData'),
        endPerformanceDate:        reqText(map, 'endPerformanceDate', 'DccCoreData'),
        performanceLocation:       perfLoc,
        issueDate:                 optText(map, 'issueDate', 'DccCoreData'),
        reportAmendedSubstituted:  amend,
        previousReport:            prevV !== undefined ? decodeDCCHash(prevV, registry) : undefined,
    });
}

function encodeDCCItem(item: DCCItem, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(item.name)],
        [cbor.text('identifications'), cbor.array(item.identifications.map(encodeDCCIdentification))],
    ];
    pushOptArray(entries, 'equipmentClasses', item.equipmentClasses, encodeDCCEquipmentClass);
    if (item.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(item.description, registry)]);
    }
    if (item.owner !== undefined) {
        entries.push([cbor.text('owner'), encodeDCCContactLike(item.owner, registry)]);
    }
    pushOptArray(entries, 'installedSoftwares', item.installedSoftwares, s => encodeDCCSoftware(s, registry));
    if (item.manufacturer !== undefined) {
        entries.push([cbor.text('manufacturer'), encodeDCCContactLike(item.manufacturer, registry)]);
    }
    pushOptText(entries, 'model', item.model);
    pushOptArray(entries, 'itemQuantities', item.itemQuantities, q => encodeDCCInstrumentQuantity(q, registry));
    if (item.subItems !== undefined) {
        entries.push([cbor.text('subItems'), encodeDCCItemList(item.subItems, registry)]);
    }
    pushRefAttrs(entries, item);
    return cbor.map(entries);
}

function decodeDCCItem(val: CborValue, registry?: UnitRegistry): DCCItem {
    const map    = expectMap(val, 'DccItem');
    const descV  = map.get('description');
    const ownerV = map.get('owner');
    const mfgV   = map.get('manufacturer');
    const subV   = map.get('subItems');
    return new DCCItem({
        name:               decodeDCCText(reqField(map, 'name', 'DccItem')),
        equipmentClasses:   optArray(map, 'equipmentClasses', 'DccItem', decodeDCCEquipmentClass),
        description:        descV !== undefined  ? decodeDCCRichContent(descV, registry)    : undefined,
        owner:              ownerV !== undefined ? decodeDCCContact(ownerV, registry)       : undefined,
        installedSoftwares: optArray(map, 'installedSoftwares', 'DccItem', i => decodeDCCSoftware(i, registry)),
        manufacturer:       mfgV !== undefined   ? decodeDCCContactNotStrict(mfgV, registry) : undefined,
        model:              optText(map, 'model', 'DccItem'),
        identifications:    reqArray(map, 'identifications', 'DccItem', decodeDCCIdentification),
        itemQuantities:     optArray(map, 'itemQuantities', 'DccItem', i => decodeDCCInstrumentQuantity(i, registry)),
        subItems:           subV !== undefined   ? decodeDCCItemList(subV, registry)        : undefined,
        ...readRefAttrs(map, 'DccItem'),
    });
}

function encodeDCCItemList(list: DCCItemList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(list.items.map(i => encodeDCCItem(i, registry)))],
    ];
    if (list.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(list.name)]);
    }
    pushOptArray(entries, 'equipmentClasses', list.equipmentClasses, encodeDCCEquipmentClass);
    if (list.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(list.description, registry)]);
    }
    if (list.owner !== undefined) {
        entries.push([cbor.text('owner'), encodeDCCContactLike(list.owner, registry)]);
    }
    if (list.manufacturer !== undefined) {
        entries.push([cbor.text('manufacturer'), encodeDCCContactLike(list.manufacturer, registry)]);
    }
    pushOptArray(entries, 'identifications', list.identifications, encodeDCCIdentification);
    pushOptText(entries, 'id', list.id);
    pushOptArray(entries, 'refId', list.refId, cbor.text);
    return cbor.map(entries);
}

function decodeDCCItemList(val: CborValue, registry?: UnitRegistry): DCCItemList {
    const map    = expectMap(val, 'DccItemList');
    const nameV  = map.get('name');
    const descV  = map.get('description');
    const ownerV = map.get('owner');
    const mfgV   = map.get('manufacturer');
    const refs   = readRefAttrs(map, 'DccItemList');
    return new DCCItemList({
        items:            reqArray(map, 'items', 'DccItemList', i => decodeDCCItem(i, registry)),
        name:             nameV !== undefined  ? decodeDCCText(nameV)                      : undefined,
        equipmentClasses: optArray(map, 'equipmentClasses', 'DccItemList', decodeDCCEquipmentClass),
        description:      descV !== undefined  ? decodeDCCRichContent(descV, registry)     : undefined,
        owner:            ownerV !== undefined ? decodeDCCContact(ownerV, registry)        : undefined,
        manufacturer:     mfgV !== undefined   ? decodeDCCContactNotStrict(mfgV, registry) : undefined,
        identifications:  optArray(map, 'identifications', 'DccItemList', decodeDCCIdentification),
        id:               refs.id,
        refId:            refs.refId,
    });
}

function encodeDCCCalibrationLaboratory(lab: DCCCalibrationLaboratory, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('contact'), encodeDCCContactLike(lab.contact, registry)],
    ];
    pushOptText(entries, 'calibrationLaboratoryCode', lab.calibrationLaboratoryCode);
    pushOptBool(entries, 'cryptElectronicSeal', lab.cryptElectronicSeal);
    pushOptBool(entries, 'cryptElectronicSignature', lab.cryptElectronicSignature);
    pushOptBool(entries, 'cryptElectronicTimeStamp', lab.cryptElectronicTimeStamp);
    return cbor.map(entries);
}

function decodeDCCCalibrationLaboratory(val: CborValue, registry?: UnitRegistry): DCCCalibrationLaboratory {
    const map = expectMap(val, 'DccCalibrationLaboratory');
    return new DCCCalibrationLaboratory({
        contact:                   decodeDCCContact(reqField(map, 'contact', 'DccCalibrationLaboratory'), registry),
        calibrationLaboratoryCode: optText(map, 'calibrationLaboratoryCode', 'DccCalibrationLaboratory'),
        cryptElectronicSeal:       optBool(map, 'cryptElectronicSeal', 'DccCalibrationLaboratory'),
        cryptElectronicSignature:  optBool(map, 'cryptElectronicSignature', 'DccCalibrationLaboratory'),
        cryptElectronicTimeStamp:  optBool(map, 'cryptElectronicTimeStamp', 'DccCalibrationLaboratory'),
    });
}

function encodeDCCRespPerson(rp: DCCRespPerson, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('person'), encodeDCCContactLike(rp.person, registry)],
    ];
    if (rp.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(rp.description, registry)]);
    }
    pushOptText(entries, 'role', rp.role);
    pushOptBool(entries, 'mainSigner', rp.mainSigner);
    pushOptBool(entries, 'cryptElectronicSeal', rp.cryptElectronicSeal);
    pushOptBool(entries, 'cryptElectronicSignature', rp.cryptElectronicSignature);
    pushOptBool(entries, 'cryptElectronicTimeStamp', rp.cryptElectronicTimeStamp);
    pushRefAttrs(entries, rp);
    return cbor.map(entries);
}

function decodeDCCRespPerson(val: CborValue, registry?: UnitRegistry): DCCRespPerson {
    const map   = expectMap(val, 'DccRespPerson');
    const descV = map.get('description');
    return new DCCRespPerson({
        person:                   decodeDCCContactNotStrict(reqField(map, 'person', 'DccRespPerson'), registry),
        description:              descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        role:                     optText(map, 'role', 'DccRespPerson'),
        mainSigner:               optBool(map, 'mainSigner', 'DccRespPerson'),
        cryptElectronicSeal:      optBool(map, 'cryptElectronicSeal', 'DccRespPerson'),
        cryptElectronicSignature: optBool(map, 'cryptElectronicSignature', 'DccRespPerson'),
        cryptElectronicTimeStamp: optBool(map, 'cryptElectronicTimeStamp', 'DccRespPerson'),
        ...readRefAttrs(map, 'DccRespPerson'),
    });
}

function encodeDCCAdministrativeData(admin: DCCAdministrativeData, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dccSoftware'), cbor.array(admin.dccSoftware.map(s => encodeDCCSoftware(s, registry)))],
        [cbor.text('coreData'), encodeDCCCoreData(admin.coreData, registry)],
        [cbor.text('items'), encodeDCCItemList(admin.items, registry)],
        [cbor.text('calibrationLaboratory'), encodeDCCCalibrationLaboratory(admin.calibrationLaboratory, registry)],
        [cbor.text('respPersons'), cbor.array(admin.respPersons.map(p => encodeDCCRespPerson(p, registry)))],
        [cbor.text('customer'), encodeDCCContactLike(admin.customer, registry)],
    ];
    pushOptArray(entries, 'refTypeDefinitions', admin.refTypeDefinitions, d => encodeDCCRefTypeDefinition(d, registry));
    pushOptArray(entries, 'statements', admin.statements, s => encodeDCCStatementMetaData(s, registry));
    return cbor.map(entries);
}

function decodeDCCAdministrativeData(val: CborValue, registry?: UnitRegistry): DCCAdministrativeData {
    const map = expectMap(val, 'DccAdministrativeData');
    return new DCCAdministrativeData({
        dccSoftware:           reqArray(map, 'dccSoftware', 'DccAdministrativeData', i => decodeDCCSoftware(i, registry)),
        refTypeDefinitions:    optArray(map, 'refTypeDefinitions', 'DccAdministrativeData', i => decodeDCCRefTypeDefinition(i, registry)),
        coreData:              decodeDCCCoreData(reqField(map, 'coreData', 'DccAdministrativeData'), registry),
        items:                 decodeDCCItemList(reqField(map, 'items', 'DccAdministrativeData'), registry),
        calibrationLaboratory: decodeDCCCalibrationLaboratory(reqField(map, 'calibrationLaboratory', 'DccAdministrativeData'), registry),
        respPersons:           reqArray(map, 'respPersons', 'DccAdministrativeData', i => decodeDCCRespPerson(i, registry)),
        customer:              decodeDCCContact(reqField(map, 'customer', 'DccAdministrativeData'), registry),
        statements:            optArray(map, 'statements', 'DccAdministrativeData', i => decodeDCCStatementMetaData(i, registry)),
    });
}

function encodeDCCInformationSource(src: DCCInformationSource): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('reference'), cbor.text(src.reference)],
    ];
    pushOptText(entries, 'referenceID', src.referenceID);
    pushOptText(entries, 'link', src.link);
    pushRefAttrs(entries, src);
    return cbor.map(entries);
}

function decodeDCCInformationSource(val: CborValue): DCCInformationSource {
    const map = expectMap(val, 'DccInformationSource');
    return new DCCInformationSource({
        reference:   reqText(map, 'reference', 'DccInformationSource'),
        referenceID: optText(map, 'referenceID', 'DccInformationSource'),
        link:        optText(map, 'link', 'DccInformationSource'),
        ...readRefAttrs(map, 'DccInformationSource'),
    });
}

function encodeDCCMeasurandSpecification(spec: DCCMeasurandSpecification, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(spec.name)],
    ];
    if (spec.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(spec.description, registry)]);
    }
    if (spec.informationSources !== undefined) {
        entries.push([
            cbor.text('informationSources'),
            encodeAttributedList(spec.informationSources.items, spec.informationSources, encodeDCCInformationSource),
        ]);
    }
    pushRefAttrs(entries, spec);
    return cbor.map(entries);
}

function decodeDCCMeasurandSpecification(val: CborValue, registry?: UnitRegistry): DCCMeasurandSpecification {
    const map   = expectMap(val, 'DccMeasurandSpecification');
    const descV = map.get('description');
    const infoV = map.get('informationSources');
    return new DCCMeasurandSpecification({
        name:               decodeDCCText(reqField(map, 'name', 'DccMeasurandSpecification')),
        description:        descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        informationSources: infoV !== undefined
            ? decodeAttributedList(infoV, 'DccMeasurandSpecification.informationSources', decodeDCCInformationSource)
            : undefined,
        ...readRefAttrs(map, 'DccMeasurandSpecification'),
    });
}

function encodeDCCMeasurand(m: DCCMeasurand, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(m.name)],
    ];
    if (m.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(m.description, registry)]);
    }
    if (m.informationSources !== undefined) {
        entries.push([
            cbor.text('informationSources'),
            encodeAttributedList(m.informationSources.items, m.informationSources, encodeDCCInformationSource),
        ]);
    }
    if (m.measurandSpecifications !== undefined) {
        entries.push([
            cbor.text('measurandSpecifications'),
            encodeAttributedList(
                m.measurandSpecifications.items,
                m.measurandSpecifications,
                s => encodeDCCMeasurandSpecification(s, registry),
            ),
        ]);
    }
    pushRefAttrs(entries, m);
    return cbor.map(entries);
}

function decodeDCCMeasurand(val: CborValue, registry?: UnitRegistry): DCCMeasurand {
    const map    = expectMap(val, 'DccMeasurand');
    const descV  = map.get('description');
    const infoV  = map.get('informationSources');
    const specsV = map.get('measurandSpecifications');
    return new DCCMeasurand({
        name:                    decodeDCCText(reqField(map, 'name', 'DccMeasurand')),
        description:             descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        informationSources:      infoV !== undefined
            ? decodeAttributedList(infoV, 'DccMeasurand.informationSources', decodeDCCInformationSource)
            : undefined,
        measurandSpecifications: specsV !== undefined
            ? decodeAttributedList(specsV, 'DccMeasurand.measurandSpecifications', i => decodeDCCMeasurandSpecification(i, registry))
            : undefined,
        ...readRefAttrs(map, 'DccMeasurand'),
    });
}

function encodeDCCUsedMethod(um: DCCUsedMethod, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(um.name)],
    ];
    if (um.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(um.description, registry)]);
    }
    pushOptArray(entries, 'norms', um.norms, cbor.text);
    pushOptArray(entries, 'references', um.references, cbor.text);
    pushOptArray(entries, 'links', um.links, cbor.text);
    pushOptArray(entries, 'usedMethodQuantities', um.usedMethodQuantities, q => encodeDCCPrimitiveQuantity(q, registry));
    pushRefAttrs(entries, um);
    return cbor.map(entries);
}

function decodeDCCUsedMethod(val: CborValue, registry?: UnitRegistry): DCCUsedMethod {
    const map   = expectMap(val, 'DccUsedMethod');
    const descV = map.get('description');
    return new DCCUsedMethod({
        name:                 decodeDCCText(reqField(map, 'name', 'DccUsedMethod')),
        description:          descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        norms:                optArray(map, 'norms', 'DccUsedMethod', i => expectText(i, 'norms[]')),
        references:           optArray(map, 'references', 'DccUsedMethod', i => expectText(i, 'references[]')),
        links:                optArray(map, 'links', 'DccUsedMethod', i => expectText(i, 'links[]')),
        usedMethodQuantities: optArray(map, 'usedMethodQuantities', 'DccUsedMethod', i => decodeDCCPrimitiveQuantity(i, registry)),
        ...readRefAttrs(map, 'DccUsedMethod'),
    });
}

function encodeDCCMeasuringEquipment(eq: DCCMeasuringEquipment, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(eq.name)],
    ];
    pushOptArray(entries, 'equipmentClasses', eq.equipmentClasses, encodeDCCEquipmentClass);
    if (eq.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(eq.description, registry)]);
    }
    if (eq.certificate !== undefined) {
        entries.push([cbor.text('certificate'), encodeDCCHash(eq.certificate, registry)]);
    }
    if (eq.manufacturer !== undefined) {
        entries.push([cbor.text('manufacturer'), encodeDCCContactLike(eq.manufacturer, registry)]);
    }
    pushOptText(entries, 'model', eq.model);
    pushOptArray(entries, 'identifications', eq.identifications, encodeDCCIdentification);
    pushOptArray(entries, 'measuringEquipmentQuantities', eq.measuringEquipmentQuantities, q => encodeDCCInstrumentQuantity(q, registry));
    pushOptArray(entries, 'installedSoftware', eq.installedSoftware, s => encodeDCCSoftware(s, registry));
    pushRefAttrs(entries, eq);
    return cbor.map(entries);
}

function decodeDCCMeasuringEquipment(val: CborValue, registry?: UnitRegistry): DCCMeasuringEquipment {
    const map   = expectMap(val, 'DccMeasuringEquipment');
    const descV = map.get('description');
    const certV = map.get('certificate');
    const mfgV  = map.get('manufacturer');
    return new DCCMeasuringEquipment({
        name:                         decodeDCCText(reqField(map, 'name', 'DccMeasuringEquipment')),
        equipmentClasses:             optArray(map, 'equipmentClasses', 'DccMeasuringEquipment', decodeDCCEquipmentClass),
        description:                  descV !== undefined ? decodeDCCRichContent(descV, registry)     : undefined,
        certificate:                  certV !== undefined ? decodeDCCHash(certV, registry)            : undefined,
        manufacturer:                 mfgV !== undefined  ? decodeDCCContactNotStrict(mfgV, registry) : undefined,
        model:                        optText(map, 'model', 'DccMeasuringEquipment'),
        identifications:              optArray(map, 'identifications', 'DccMeasuringEquipment', decodeDCCIdentification),
        measuringEquipmentQuantities: optArray(map, 'measuringEquipmentQuantities', 'DccMeasuringEquipment', i => decodeDCCInstrumentQuantity(i, registry)),
        installedSoftware:            optArray(map, 'installedSoftware', 'DccMeasuringEquipment', i => decodeDCCSoftware(i, registry)),
        ...readRefAttrs(map, 'DccMeasuringEquipment'),
    });
}

function encodeDCCMeasuringEquipmentList(list: DCCMeasuringEquipmentList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(list.items.map(i => encodeDCCMeasuringEquipment(i, registry)))],
    ];
    if (list.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(list.name)]);
    }
    pushOptArray(entries, 'equipmentClasses', list.equipmentClasses, encodeDCCEquipmentClass);
    if (list.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(list.description, registry)]);
    }
    if (list.owner !== undefined) {
        entries.push([cbor.text('owner'), encodeDCCContactLike(list.owner, registry)]);
    }
    pushOptArray(entries, 'identifications', list.identifications, encodeDCCIdentification);
    return cbor.map(entries);
}

function decodeDCCMeasuringEquipmentList(val: CborValue, registry?: UnitRegistry): DCCMeasuringEquipmentList {
    const map    = expectMap(val, 'DccMeasuringEquipmentList');
    const nameV  = map.get('name');
    const descV  = map.get('description');
    const ownerV = map.get('owner');
    return new DCCMeasuringEquipmentList({
        items:            reqArray(map, 'items', 'DccMeasuringEquipmentList', i => decodeDCCMeasuringEquipment(i, registry)),
        name:             nameV !== undefined  ? decodeDCCText(nameV)                  : undefined,
        equipmentClasses: optArray(map, 'equipmentClasses', 'DccMeasuringEquipmentList', decodeDCCEquipmentClass),
        description:      descV !== undefined  ? decodeDCCRichContent(descV, registry) : undefined,
        owner:            ownerV !== undefined ? decodeDCCContact(ownerV, registry)    : undefined,
        identifications:  optArray(map, 'identifications', 'DccMeasuringEquipmentList', decodeDCCIdentification),
    });
}

function encodeDCCInfluenceCondition(cond: DCCInfluenceCondition, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(cond.name)],
    ];
    if (cond.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(cond.description, registry)]);
    }
    pushOptText(entries, 'status', cond.status);
    if (cond.certificate !== undefined) {
        entries.push([cbor.text('certificate'), encodeDCCHash(cond.certificate, registry)]);
    }
    if (cond.data !== undefined) {
        entries.push([cbor.text('data'), encodeDCCData(cond.data, registry)]);
    }
    pushRefAttrs(entries, cond);
    return cbor.map(entries);
}

function decodeDCCInfluenceCondition(val: CborValue, registry?: UnitRegistry): DCCInfluenceCondition {
    const map     = expectMap(val, 'DccInfluenceCondition');
    const descV   = map.get('description');
    const statusV = optText(map, 'status', 'DccInfluenceCondition');
    const certV   = map.get('certificate');
    const dataV   = map.get('data');
    return new DCCInfluenceCondition({
        name:        decodeDCCText(reqField(map, 'name', 'DccInfluenceCondition')),
        description: descV !== undefined   ? decodeDCCRichContent(descV, registry) : undefined,
        status:      statusV !== undefined ? (statusV as DCCItemStatus)            : undefined,
        certificate: certV !== undefined   ? decodeDCCHash(certV, registry)        : undefined,
        data:        dataV !== undefined   ? decodeDCCData(dataV, registry)        : undefined,
        ...readRefAttrs(map, 'DccInfluenceCondition'),
    });
}

function encodeDCCRelativeUncertainty(rel: DCCRelativeUncertainty): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('mode'), cbor.text(rel.mode)],
        [cbor.text('values'), cbor.array(rel.values.map(encodeDsiDecimal))],
        [cbor.text('units'), cbor.array(rel.units.map(cbor.text))],
    ];
    pushOptArray(entries, 'coverageFactors', rel.coverageFactors, encodeDsiDecimal);
    pushOptArray(entries, 'coverageProbabilities', rel.coverageProbabilities, encodeDsiProbability);
    pushOptArray(entries, 'distributions', rel.distributions, cbor.text);
    pushRefAttrs(entries, rel);
    return cbor.map(entries);
}

function decodeDCCRelativeUncertainty(val: CborValue): DCCRelativeUncertainty {
    const map   = expectMap(val, 'DccRelativeUncertainty');
    const mode  = reqText(map, 'mode', 'DccRelativeUncertainty');
    const vals  = reqArray(map, 'values', 'DccRelativeUncertainty', i => decodeDsiDecimal(i, 'values[]'));
    const units = reqArray(map, 'units', 'DccRelativeUncertainty', i => expectText(i, 'units[]') as DCCRelativeUncertaintyUnit);
    const ks    = optArray(map, 'coverageFactors', 'DccRelativeUncertainty', i => decodeDsiDecimal(i, 'coverageFactors[]'));
    const probs = optArray(map, 'coverageProbabilities', 'DccRelativeUncertainty', i => decodeDsiProbability(i, 'coverageProbabilities[]'));
    const dists = optArray(map, 'distributions', 'DccRelativeUncertainty', i => expectText(i, 'distributions[]'));
    const refs  = readRefAttrs(map, 'DccRelativeUncertainty');

    if (mode === 'single') {
        const v0 = vals[0];
        const u0 = units[0];
        if (vals.length !== 1 || units.length !== 1 || v0 === undefined || u0 === undefined) {
            throw invalidMcbor('DccRelativeUncertainty mode=single requires exactly 1 value and 1 unit.');
        }
        return new DCCRelativeUncertainty({
            mode:                'single',
            value:               v0,
            unit:                u0,
            coverageFactor:      ks?.[0],
            coverageProbability: probs?.[0],
            distribution:        dists?.[0],
            ...refs,
        });
    }
    if (mode === 'xmlList') {
        return new DCCRelativeUncertainty({
            mode:                  'xmlList',
            values:                vals,
            units,
            coverageFactors:       ks,
            coverageProbabilities: probs,
            distributions:         dists,
            ...refs,
        });
    }
    throw invalidMcbor(`Invalid DccRelativeUncertainty.mode '${mode}'.`);
}

function encodeDCCFormulaUncertainty(fu: DCCFormulaUncertainty, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('formula'), encodeDCCFormula(fu.formula, registry)],
    ];
    if (fu.coverageFactor !== undefined) {
        entries.push([cbor.text('coverageFactor'), encodeDsiDecimal(fu.coverageFactor)]);
    }
    if (fu.coverageProbability !== undefined) {
        entries.push([cbor.text('coverageProbability'), encodeDsiProbability(fu.coverageProbability)]);
    }
    pushRefAttrs(entries, fu);
    return cbor.map(entries);
}

function decodeDCCFormulaUncertainty(val: CborValue, registry?: UnitRegistry): DCCFormulaUncertainty {
    const map   = expectMap(val, 'DccFormulaUncertainty');
    const kVal  = map.get('coverageFactor');
    const pVal  = map.get('coverageProbability');
    return new DCCFormulaUncertainty({
        formula:             decodeDCCFormula(reqField(map, 'formula', 'DccFormulaUncertainty'), registry),
        coverageFactor:      kVal !== undefined ? decodeDsiDecimal(kVal, 'DccFormulaUncertainty.coverageFactor')         : undefined,
        coverageProbability: pVal !== undefined ? decodeDsiProbability(pVal, 'DccFormulaUncertainty.coverageProbability') : undefined,
        ...readRefAttrs(map, 'DccFormulaUncertainty'),
    });
}

function encodeDCCUncertainty(u: DCCUncertainty, registry?: UnitRegistry): CborMap {
    const contentVal: CborMap = u.content.kind === 'relativeUncertainty'
        ? cbor.map([
              [cbor.text('kind'), cbor.text('relativeUncertainty')],
              [cbor.text('relativeUncertainty'), encodeDCCRelativeUncertainty(u.content.relativeUncertainty)],
          ])
        : cbor.map([
              [cbor.text('kind'), cbor.text('formulaUncertainty')],
              [cbor.text('formulaUncertainty'), encodeDCCFormulaUncertainty(u.content.formulaUncertainty, registry)],
          ]);

    const entries: CborEntry[] = [
        [cbor.text('content'), contentVal],
    ];
    if (u.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(u.name)]);
    }
    if (u.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(u.description, registry)]);
    }
    pushRefAttrs(entries, u);
    return cbor.map(entries);
}

function decodeDCCUncertainty(val: CborValue, registry?: UnitRegistry): DCCUncertainty {
    const map         = expectMap(val, 'DccUncertainty');
    const contentMap  = expectMap(reqField(map, 'content', 'DccUncertainty'), 'DccUncertainty.content');
    const contentKind = reqText(contentMap, 'kind', 'DccUncertainty.content');
    let content: DCCUncertaintyContent;
    if (contentKind === 'relativeUncertainty') {
        content = {
            kind:                'relativeUncertainty',
            relativeUncertainty: decodeDCCRelativeUncertainty(reqField(contentMap, 'relativeUncertainty', 'DccUncertainty.content')),
        };
    } else if (contentKind === 'formulaUncertainty') {
        content = {
            kind:               'formulaUncertainty',
            formulaUncertainty: decodeDCCFormulaUncertainty(reqField(contentMap, 'formulaUncertainty', 'DccUncertainty.content'), registry),
        };
    } else {
        throw invalidMcbor(`Unknown DccUncertainty.content kind '${contentKind}'.`);
    }

    const nameV = map.get('name');
    const descV = map.get('description');
    return new DCCUncertainty({
        content,
        name:        nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccUncertainty'),
    });
}

function encodeDeprecatedRelativeUncertainty(dep: DCCRelativeUncertaintyDeprecated, registry?: UnitRegistry): CborMap {
    if (dep.kind === 'single') {
        return cbor.map([
            [cbor.text('kind'), cbor.text('single')],
            [cbor.text('real'), encodeDSIReal(dep.real, registry)],
        ]);
    }
    return cbor.map([
        [cbor.text('kind'), cbor.text('xmlList')],
        [cbor.text('list'), encodeDSIRealListXmlList(dep.list)],
    ]);
}

function decodeDeprecatedRelativeUncertainty(val: CborValue, registry?: UnitRegistry): DCCRelativeUncertaintyDeprecated {
    const map  = expectMap(val, 'DccRelativeUncertaintyDeprecated');
    const kind = reqText(map, 'kind', 'DccRelativeUncertaintyDeprecated');
    if (kind === 'single') {
        return Object.freeze({
            kind: 'single',
            real: decodeDSIReal(reqField(map, 'real', 'DccRelativeUncertaintyDeprecated'), registry),
        });
    }
    if (kind === 'xmlList') {
        return Object.freeze({
            kind: 'xmlList',
            list: decodeDSIRealListXmlList(reqField(map, 'list', 'DccRelativeUncertaintyDeprecated')),
        });
    }
    throw invalidMcbor(`Invalid DccRelativeUncertaintyDeprecated kind '${kind}'.`);
}

interface MeasurementContextCarrier {
    readonly measurands:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData: readonly DCCStatementMetaData[] | undefined;
}

function pushMeasurementContext(entries: CborEntry[], ctx: MeasurementContextCarrier, registry?: UnitRegistry): void {
    if (ctx.measurands !== undefined) {
        entries.push([
            cbor.text('measurands'),
            encodeAttributedList(ctx.measurands.items, ctx.measurands, m => encodeDCCMeasurand(m, registry)),
        ]);
    }
    pushOptArray(entries, 'usedMethods', ctx.usedMethods, m => encodeDCCUsedMethod(m, registry));
    pushOptArray(entries, 'usedSoftware', ctx.usedSoftware, s => encodeDCCSoftware(s, registry));
    if (ctx.measuringEquipments !== undefined) {
        entries.push([cbor.text('measuringEquipments'), encodeDCCMeasuringEquipmentList(ctx.measuringEquipments, registry)]);
    }
    pushOptArray(entries, 'influenceConditions', ctx.influenceConditions, c => encodeDCCInfluenceCondition(c, registry));
    pushOptArray(entries, 'measurementMetaData', ctx.measurementMetaData, m => encodeDCCStatementMetaData(m, registry));
}

function readMeasurementContext(
    map: ReadonlyMap<string, CborValue>,
    what: string,
    registry?: UnitRegistry,
): {
    readonly measurands?:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods?:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware?:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments?: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions?: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData?: readonly DCCStatementMetaData[] | undefined;
} {
    const measV  = map.get('measurands');
    const equipV = map.get('measuringEquipments');
    return {
        measurands:          measV !== undefined
            ? decodeAttributedList(measV, `${what}.measurands`, i => decodeDCCMeasurand(i, registry))
            : undefined,
        usedMethods:         optArray(map, 'usedMethods', what, i => decodeDCCUsedMethod(i, registry)),
        usedSoftware:        optArray(map, 'usedSoftware', what, i => decodeDCCSoftware(i, registry)),
        measuringEquipments: equipV !== undefined ? decodeDCCMeasuringEquipmentList(equipV, registry) : undefined,
        influenceConditions: optArray(map, 'influenceConditions', what, i => decodeDCCInfluenceCondition(i, registry)),
        measurementMetaData: optArray(map, 'measurementMetaData', what, i => decodeDCCStatementMetaData(i, registry)),
    };
}

function encodeDCCQuantity(qty: DCCQuantity, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('value'), encodeQuantityValue(qty.value, registry)],
    ];
    if (qty.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(qty.name)]);
    }
    if (qty.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(qty.description, registry)]);
    }
    if (qty.uncertainties !== undefined) {
        entries.push([
            cbor.text('uncertainties'),
            encodeAttributedList(qty.uncertainties.items, qty.uncertainties, u => encodeDCCUncertainty(u, registry)),
        ]);
    }
    if (qty.relativeUncertainty !== undefined) {
        entries.push([cbor.text('relativeUncertainty'), encodeDeprecatedRelativeUncertainty(qty.relativeUncertainty, registry)]);
    }
    pushMeasurementContext(entries, qty, registry);
    pushRefAttrs(entries, qty, { index: qty.index });
    return cbor.map(entries);
}

function decodeDCCQuantity(val: CborValue, registry?: UnitRegistry): DCCQuantity {
    const map    = expectMap(val, 'DccQuantity');
    const nameV  = map.get('name');
    const descV  = map.get('description');
    const uncsV  = map.get('uncertainties');
    const relUV  = map.get('relativeUncertainty');
    return new DCCQuantity({
        value:               decodeQuantityValue(reqField(map, 'value', 'DccQuantity'), registry),
        name:                nameV !== undefined ? decodeDCCText(nameV)                                : undefined,
        description:         descV !== undefined ? decodeDCCRichContent(descV, registry)               : undefined,
        uncertainties:       uncsV !== undefined
            ? decodeAttributedList(uncsV, 'DccQuantity.uncertainties', i => decodeDCCUncertainty(i, registry))
            : undefined,
        relativeUncertainty: relUV !== undefined ? decodeDeprecatedRelativeUncertainty(relUV, registry) : undefined,
        ...readMeasurementContext(map, 'DccQuantity', registry),
        index:               optNonNegSafeInt(map, 'index', 'DccQuantity'),
        ...readRefAttrs(map, 'DccQuantity'),
    });
}

function encodeDCCListItem(item: DCCListItem, registry?: UnitRegistry): CborMap {
    if (item instanceof DCCQuantity) {
        return cbor.map([
            [cbor.text('itemKind'), cbor.text('quantity')],
            [cbor.text('quantity'), encodeDCCQuantity(item, registry)],
        ]);
    }
    if (item instanceof DCCList) {
        return cbor.map([
            [cbor.text('itemKind'), cbor.text('list')],
            [cbor.text('list'), encodeDCCList(item, registry)],
        ]);
    }
    return cbor.map([
        [cbor.text('itemKind'), cbor.text('refList')],
        [cbor.text('refList'), encodeDCCRefList(item, registry)],
    ]);
}

function decodeDCCListItem(val: CborValue, registry?: UnitRegistry): DCCListItem {
    const map      = expectMap(val, 'DccListItem');
    const itemKind = reqText(map, 'itemKind', 'DccListItem');
    switch (itemKind) {
        case 'quantity':
            return decodeDCCQuantity(reqField(map, 'quantity', 'DccListItem'), registry);
        case 'list':
            return decodeDCCList(reqField(map, 'list', 'DccListItem'), registry);
        case 'refList':
            return decodeDCCRefList(reqField(map, 'refList', 'DccListItem'), registry);
        default:
            throw invalidMcbor(`Unknown DccListItem itemKind '${itemKind}'.`);
    }
}

function encodeDCCList(list: DCCList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(list.items.map(i => encodeDCCListItem(i, registry)))],
    ];
    if (list.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(list.name)]);
    }
    if (list.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(list.description, registry)]);
    }
    pushOptText(entries, 'dateTime', list.dateTime);
    pushOptArray(entries, 'dateTimeXMLList', list.dateTimeXMLList, cbor.text);
    pushMeasurementContext(entries, list, registry);
    if (list.uncertainties !== undefined) {
        entries.push([
            cbor.text('uncertainties'),
            encodeAttributedList(list.uncertainties.items, list.uncertainties, u => encodeDCCUncertainty(u, registry)),
        ]);
    }
    pushRefAttrs(entries, list, { listDimension: list.listDimension });
    return cbor.map(entries);
}

function decodeDCCList(val: CborValue, registry?: UnitRegistry): DCCList {
    const map   = expectMap(val, 'DccList');
    const nameV = map.get('name');
    const descV = map.get('description');
    const uncsV = map.get('uncertainties');
    return new DCCList({
        items:           reqArray(map, 'items', 'DccList', i => decodeDCCListItem(i, registry)),
        name:            nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description:     descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        dateTime:        optText(map, 'dateTime', 'DccList'),
        dateTimeXMLList: optArray(map, 'dateTimeXMLList', 'DccList', i => expectText(i, 'dateTimeXMLList[]')),
        ...readMeasurementContext(map, 'DccList', registry),
        uncertainties:   uncsV !== undefined
            ? decodeAttributedList(uncsV, 'DccList.uncertainties', i => decodeDCCUncertainty(i, registry))
            : undefined,
        listDimension:   optNonNegSafeInt(map, 'listDimension', 'DccList'),
        ...readRefAttrs(map, 'DccList'),
    });
}

function encodeDCCDataItem(item: DCCDataItem, registry?: UnitRegistry): CborMap {
    switch (item.kind) {
        case 'text':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('text')],
                [cbor.text('text'), encodeDCCRichContent(item.text, registry)],
            ]);
        case 'formula':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('formula')],
                [cbor.text('formula'), encodeDCCFormula(item.formula, registry)],
            ]);
        case 'byteData':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('byteData')],
                [cbor.text('byteData'), encodeDCCByteData(item.byteData, registry)],
            ]);
        case 'xml':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('xml')],
                [cbor.text('xml'), encodeDCCCustomXml(item.xml)],
            ]);
        case 'quantity':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('quantity')],
                [cbor.text('quantity'), encodeDCCQuantity(item.quantity, registry)],
            ]);
        case 'list':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('list')],
                [cbor.text('list'), encodeDCCList(item.list, registry)],
            ]);
    }
}

function decodeDCCDataItem(val: CborValue, registry?: UnitRegistry): DCCDataItem {
    const map      = expectMap(val, 'DccDataItem');
    const itemKind = reqText(map, 'itemKind', 'DccDataItem');
    switch (itemKind) {
        case 'text':
            return Object.freeze({ kind: 'text', text: decodeDCCRichContent(reqField(map, 'text', 'DccDataItem'), registry) });
        case 'formula':
            return Object.freeze({ kind: 'formula', formula: decodeDCCFormula(reqField(map, 'formula', 'DccDataItem'), registry) });
        case 'byteData':
            return Object.freeze({ kind: 'byteData', byteData: decodeDCCByteData(reqField(map, 'byteData', 'DccDataItem'), registry) });
        case 'xml':
            return Object.freeze({ kind: 'xml', xml: decodeDCCCustomXml(reqField(map, 'xml', 'DccDataItem')) });
        case 'quantity':
            return Object.freeze({ kind: 'quantity', quantity: decodeDCCQuantity(reqField(map, 'quantity', 'DccDataItem'), registry) });
        case 'list':
            return Object.freeze({ kind: 'list', list: decodeDCCList(reqField(map, 'list', 'DccDataItem'), registry) });
        default:
            throw invalidMcbor(`Unknown DccDataItem itemKind '${itemKind}'.`);
    }
}

function encodeDCCData(data: DCCData, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(data.items.map(i => encodeDCCDataItem(i, registry)))],
    ];
    if (data.uncertainties !== undefined) {
        entries.push([
            cbor.text('uncertainties'),
            encodeAttributedList(data.uncertainties.items, data.uncertainties, u => encodeDCCUncertainty(u, registry)),
        ]);
    }
    pushRefAttrs(entries, data);
    return cbor.map(entries);
}

function decodeDCCData(val: CborValue, registry?: UnitRegistry): DCCData {
    const map   = expectMap(val, 'DccData');
    const uncsV = map.get('uncertainties');
    return new DCCData({
        items:         reqArray(map, 'items', 'DccData', i => decodeDCCDataItem(i, registry)),
        uncertainties: uncsV !== undefined
            ? decodeAttributedList(uncsV, 'DccData.uncertainties', i => decodeDCCUncertainty(i, registry))
            : undefined,
        ...readRefAttrs(map, 'DccData'),
    });
}

function encodeDCCResult(res: DCCResult, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(res.name)],
        [cbor.text('data'), encodeDCCData(res.data, registry)],
    ];
    if (res.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(res.description, registry)]);
    }
    pushRefAttrs(entries, res);
    return cbor.map(entries);
}

function decodeDCCResult(val: CborValue, registry?: UnitRegistry): DCCResult {
    const map   = expectMap(val, 'DccResult');
    const descV = map.get('description');
    return new DCCResult({
        name:        decodeDCCText(reqField(map, 'name', 'DccResult')),
        data:        decodeDCCData(reqField(map, 'data', 'DccResult'), registry),
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccResult'),
    });
}

function encodeDCCMeasurementResult(mr: DCCMeasurementResult, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(mr.name)],
        [cbor.text('results'), cbor.array(mr.results.map(r => encodeDCCResult(r, registry)))],
    ];
    if (mr.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(mr.description, registry)]);
    }
    pushMeasurementContext(entries, mr, registry);
    pushRefAttrs(entries, mr);
    return cbor.map(entries);
}

function decodeDCCMeasurementResult(val: CborValue, registry?: UnitRegistry): DCCMeasurementResult {
    const map   = expectMap(val, 'DccMeasurementResult');
    const descV = map.get('description');
    return new DCCMeasurementResult({
        name:        decodeDCCText(reqField(map, 'name', 'DccMeasurementResult')),
        results:     reqArray(map, 'results', 'DccMeasurementResult', i => decodeDCCResult(i, registry)),
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        ...readMeasurementContext(map, 'DccMeasurementResult', registry),
        ...readRefAttrs(map, 'DccMeasurementResult'),
    });
}

function encodeDCCMeasurementResultList(list: DCCMeasurementResultList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('measurementResults'), cbor.array(list.measurementResults.map(mr => encodeDCCMeasurementResult(mr, registry)))],
    ];
    pushMeasurementContext(entries, list, registry);
    return cbor.map(entries);
}

function decodeDCCMeasurementResultList(val: CborValue, registry?: UnitRegistry): DCCMeasurementResultList {
    const map = expectMap(val, 'DccMeasurementResultList');
    return new DCCMeasurementResultList({
        measurementResults: reqArray(map, 'measurementResults', 'DccMeasurementResultList', i => decodeDCCMeasurementResult(i, registry)),
        ...readMeasurementContext(map, 'DccMeasurementResultList', registry),
    });
}

// ---------------------------------------------------------------------------
// §4.1 & §5 Root Certificate Codec & Public Entry Points
// ---------------------------------------------------------------------------

/**
 * Builds the deterministic CBOR AST (`#6.55799(DccRootMap)`) for a {@link DigitalCalibrationCertificate}.
 */
export function certificateToMcborAst(
    certificate: DigitalCalibrationCertificate,
    options?: EncodeMcborOptions,
): CborValue {
    const registry = options?.registry;
    let xmlSignaturesToEmit = certificate.xmlSignatures;

    if (xmlSignaturesToEmit !== undefined && xmlSignaturesToEmit.length > 0 && !certificate.isSignedXmlCanonical()) {
        if (options?.stripNonCanonicalXmlSignatures === true) {
            xmlSignaturesToEmit = undefined;
        } else {
            throw new DCCXmlError(
                'ERR_NON_CANONICAL_SIGNED_XML',
                'Signed DCC-XML is not in the Canonical DCC-XML Profile (e.g. contains inter-element indentation or non-canonical xs:all element order), so transporting XMLDSig signatures without payload duplication would break their digest. Canonicalize before signing or pass { stripNonCanonicalXmlSignatures: true }.',
            );
        }
    }

    const entries: CborEntry[] = [
        [cbor.text('format'), cbor.text(MCBOR_DCC_FORMAT)],
        [cbor.text('formatVersion'), cbor.int(MCBOR_DCC_FORMAT_VERSION)],
        [cbor.text('schemaVersion'), cbor.text(certificate.schemaVersion)],
        [cbor.text('administrativeData'), encodeDCCAdministrativeData(certificate.administrativeData, registry)],
        [cbor.text('measurementResults'), encodeDCCMeasurementResultList(certificate.measurementResults, registry)],
    ];
    pushOptText(entries, 'schemaLocation', certificate.schemaLocation);
    if (certificate.reportTitle !== undefined) {
        entries.push([cbor.text('reportTitle'), encodeDCCText(certificate.reportTitle)]);
    }
    if (certificate.comment !== undefined) {
        entries.push([cbor.text('comment'), cbor.array(certificate.comment.map(encodeXmlAstNode))]);
    }
    if (certificate.document !== undefined) {
        entries.push([cbor.text('document'), encodeDCCByteData(certificate.document, registry)]);
    }
    pushOptArray(entries, 'xmlSignatures', xmlSignaturesToEmit, cbor.text);

    return cbor.tag(SELF_DESCRIBED_CBOR_TAG, cbor.map(entries));
}

/**
 * Encodes a {@link DigitalCalibrationCertificate} into deterministic RFC 8949 mCBOR-DCC bytes (`#6.55799(DccRootMap)`).
 */
export function encodeCertificateToMcbor(
    certificate: DigitalCalibrationCertificate,
    options?: EncodeMcborOptions,
): Uint8Array {
    const ast = certificateToMcborAst(certificate, options);
    return encode(ast, { floats: 'shortest', mapKeys: 'sorted' });
}

function decodeDccRootMap(rootMapVal: CborValue, registry?: UnitRegistry): DigitalCalibrationCertificate {
    const map    = expectMap(rootMapVal, 'DccRootMap');
    const format = reqText(map, 'format', 'DccRootMap');
    if (format !== MCBOR_DCC_FORMAT) {
        throw invalidMcbor(`Unsupported mCBOR format '${format}' (expected '${MCBOR_DCC_FORMAT}').`);
    }
    const versionItem = reqField(map, 'formatVersion', 'DccRootMap');
    if (versionItem.type !== 'int' || versionItem.value !== BigInt(MCBOR_DCC_FORMAT_VERSION)) {
        throw new DCCMcborError(
            'ERR_MCBOR_UNSUPPORTED_VERSION',
            `Unsupported mCBOR-DCC formatVersion '${versionItem.type === 'int' ? versionItem.value.toString() : versionItem.type}' (expected ${MCBOR_DCC_FORMAT_VERSION}).`,
        );
    }

    const titleV   = map.get('reportTitle');
    const commentV = map.get('comment');
    const docV     = map.get('document');
    const xmlSigs  = optArray(map, 'xmlSignatures', 'DccRootMap', i => expectText(i, 'xmlSignatures[]'));

    return new DigitalCalibrationCertificate({
        schemaVersion:      reqText(map, 'schemaVersion', 'DccRootMap'),
        schemaLocation:     optText(map, 'schemaLocation', 'DccRootMap'),
        reportTitle:        titleV !== undefined ? decodeDCCText(titleV) : undefined,
        administrativeData: decodeDCCAdministrativeData(reqField(map, 'administrativeData', 'DccRootMap'), registry),
        measurementResults: decodeDCCMeasurementResultList(reqField(map, 'measurementResults', 'DccRootMap'), registry),
        comment:            commentV !== undefined
            ? expectArray(commentV, 'DccRootMap.comment', true).map(i => decodeXmlAstNode(i))
            : undefined,
        document:           docV !== undefined ? decodeDCCByteData(docV, registry) : undefined,
        xmlSignatures:      xmlSigs,
    });
}

/**
 * Decodes deterministic mCBOR-DCC bytes (`#6.55799(DccRootMap)`) strictly into a {@link DigitalCalibrationCertificate}.
 *
 * Rejects non-deterministic CBOR encodings, duplicate keys, indefinite-length items, and trailing bytes.
 */
export function decodeCertificateFromMcbor(
    bytes: Uint8Array,
    options?: DecodeMcborOptions,
): DigitalCalibrationCertificate {
    try {
        const top = decode(bytes, {
            strict: true,
            ...(options?.limits !== undefined ? { limits: options.limits } : {}),
        });
        if (!cbor.isTagged(top, SELF_DESCRIBED_CBOR_TAG)) {
            throw invalidMcbor(`Expected outer Self-Described CBOR Tag ${SELF_DESCRIBED_CBOR_TAG} (0xd9d9f7) on UnsignedMcborDcc.`);
        }
        return decodeDccRootMap(top.value, options?.registry);
    } catch (err) {
        if (err instanceof DCCError) {
            throw err;
        }
        throw invalidMcbor(err instanceof Error ? err.message : 'Failed to decode mCBOR-DCC.', err);
    }
}

function unwrapCoseSignPayloadBytes(coseSignTag: CborValue, limits?: Partial<DecodeLimits>): Uint8Array {
    if (!cbor.isTagged(coseSignTag, COSE_SIGN_TAG)) {
        throw invalidMcbor(`Expected COSE_Sign CBOR Tag ${COSE_SIGN_TAG}.`);
    }
    const items = expectArray(coseSignTag.value, 'COSE_Sign');
    if (items.length !== 4) {
        throw invalidMcbor(`COSE_Sign must be a 4-element CBOR array, got ${items.length}.`);
    }
    const bodyProtected = expectBytes(items[0], 'COSE_Sign.protected');
    if (items[1]?.type !== 'map') {
        throw invalidMcbor('COSE_Sign.unprotected must be a CBOR map.');
    }
    const payload = expectBytes(items[2], 'COSE_Sign.payload');
    expectArray(items[3], 'COSE_Sign.signatures');

    const protVal = decode(bodyProtected, {
        strict: true,
        ...(limits !== undefined ? { limits } : {}),
    });
    if (protVal.type !== 'map') {
        throw invalidMcbor('COSE_Sign body protected header must decode to a CBOR map.');
    }
    let contentType: string | undefined;
    for (const [k, v] of protVal.entries) {
        if (k.type === 'int' && k.value === 3n && v.type === 'text') {
            contentType = v.value;
        }
    }
    if (contentType !== MCBOR_DCC_MEDIA_TYPE) {
        throw invalidMcbor(`Unexpected COSE_Sign content_type '${contentType ?? 'missing'}' (expected '${MCBOR_DCC_MEDIA_TYPE}').`);
    }
    return payload;
}

function looksLikeXmlBytes(bytes: Uint8Array): boolean {
    let i = 0;
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
        i = 3;
    }
    while (i < bytes.length) {
        const b = bytes[i];
        if (b === 0x20 || b === 0x09 || b === 0x0A || b === 0x0D) {
            i += 1;
            continue;
        }
        return b === 0x3C;
    }
    return false;
}

/**
 * Auto-detects DCC-XML vs unsigned/signed binary mCBOR-DCC (`MCBOR-DCC.md` §2) and parses into a
 * {@link DigitalCalibrationCertificate}.
 *
 * Note: when `input` is a Tag `98` `COSE_Sign` envelope, `parseAutoCertificate` unwraps and decodes its
 * inner `UnsignedMcborDcc` payload without authenticating signatures — call `DCCMcborSignature.verify`
 * to authenticate signers!
 */
export function parseAutoCertificate(
    input: string | Uint8Array,
    options?: ParseAutoOptions,
): DigitalCalibrationCertificate {
    if (typeof input === 'string') {
        return DigitalCalibrationCertificate.parse(input, options?.xml);
    }

    if (input.length === 0) {
        throw invalidMcbor('Cannot parse empty byte buffer as DCC-XML or mCBOR-DCC.');
    }

    if (looksLikeXmlBytes(input)) {
        let xmlTextDecoded: string;
        try {
            xmlTextDecoded = new TextDecoder('utf-8', { fatal: true }).decode(input);
        } catch (err) {
            throw new DCCXmlError('ERR_XML_SYNTAX', 'Invalid UTF-8 byte sequence in DCC-XML input.', { cause: err });
        }
        return DigitalCalibrationCertificate.parse(xmlTextDecoded, options?.xml);
    }

    try {
        const top = decode(input, {
            strict: true,
            ...(options?.limits !== undefined ? { limits: options.limits } : {}),
        });
        if (top.type === 'tag' && top.tag === BigInt(COSE_SIGN_TAG)) {
            const payload = unwrapCoseSignPayloadBytes(top, options?.limits);
            return decodeCertificateFromMcbor(payload, options);
        }
        if (top.type === 'tag' && top.tag === BigInt(SELF_DESCRIBED_CBOR_TAG)) {
            const inner = top.value;
            if (inner.type === 'tag' && inner.tag === BigInt(COSE_SIGN_TAG)) {
                const payload = unwrapCoseSignPayloadBytes(inner, options?.limits);
                return decodeCertificateFromMcbor(payload, options);
            }
            return decodeDccRootMap(inner, options?.registry);
        }
        throw invalidMcbor('Unrecognized binary DCC input: expected CBOR Tag 55799, CBOR Tag 98, or UTF-8 XML.');
    } catch (err) {
        if (err instanceof DCCError) {
            throw err;
        }
        throw invalidMcbor(err instanceof Error ? err.message : 'Failed to parse binary mCBOR-DCC input.', err);
    }
}

function normalizeNonFiniteFloatsForJson(ast: CborValue): CborValue {
    return transform(ast, item => {
        if (item.type === 'float') {
            if (Number.isNaN(item.value)) {
                return cbor.text('NaN');
            }
            if (item.value === Number.POSITIVE_INFINITY) {
                return cbor.text('INF');
            }
            if (item.value === Number.NEGATIVE_INFINITY) {
                return cbor.text('-INF');
            }
        }
        return item;
    });
}

/**
 * Converts a {@link DigitalCalibrationCertificate} or deterministic mCBOR-DCC `Uint8Array` into a human-readable
 * `mJSON-DCC` value tree via `@vanaheimr/metrological-cbor`'s `mcborToJson`, formatting CBOR Tag `44252` readings
 * as canonical metrological strings and preserving exact decimal scale & arbitrary-precision integers without
 * IEEE-754 rounding.
 */
export function certificateToMcborJson(
    input: DigitalCalibrationCertificate | Uint8Array,
    options?: ToJsonOptions & EncodeMcborOptions,
): JsonValue {
    const rawAst: CborValue = input instanceof Uint8Array
        ? decode(input, options?.cbor ?? { strict: true })
        : certificateToMcborAst(input, options);

    const safeAst = normalizeNonFiniteFloatsForJson(rawAst);

    const resolvedOptions: ToJsonOptions = {
        ...options,
        bigIntegers: options?.bigIntegers ?? 'string',
        onUnknownTag: options?.onUnknownTag ?? ((tagNum, taggedValue, path): JsonValue => {
            if (tagNum === BigInt(SELF_DESCRIBED_CBOR_TAG)) {
                return mcborToJson(taggedValue, resolvedOptions);
            }
            if (tagNum === BigInt(COSE_SIGN_TAG)) {
                const payload = unwrapCoseSignPayloadBytes(cbor.tag(COSE_SIGN_TAG, taggedValue));
                return certificateToMcborJson(payload, resolvedOptions);
            }
            if (tagNum === BigInt(DECIMAL_FRACTION_TAG)) {
                const dec = decodeDsiDecimal(cbor.tag(DECIMAL_FRACTION_TAG, taggedValue), `JSON${path.length > 0 ? `/${path.join('/')}` : ''}`);
                return formatDSIDecimal(dec);
            }
            throw invalidMcbor(`Unsupported CBOR Tag ${tagNum.toString()} during mJSON-DCC conversion.`);
        }),
    };

    return mcborToJson(safeAst, resolvedOptions);
}

/**
 * Converts a {@link DigitalCalibrationCertificate} or deterministic mCBOR-DCC `Uint8Array` into exact JSON text
 * via `@vanaheimr/metrological-cbor`'s `mcborToJsonText`.
 */
export function certificateToMcborJsonText(
    input: DigitalCalibrationCertificate | Uint8Array,
    options?: ToJsonOptions & EncodeMcborOptions,
): string {
    const rawAst: CborValue = input instanceof Uint8Array
        ? decode(input, options?.cbor ?? { strict: true })
        : certificateToMcborAst(input, options);
    const safeAst = normalizeNonFiniteFloatsForJson(rawAst);
    return mcborToJsonText(safeAst, options);
}
