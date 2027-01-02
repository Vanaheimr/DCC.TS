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

import { validCalendar } from '../schemas/calendar.js';
import { DCCModelError } from '../errors.js';
import type { DSIComplex } from '../dsi/complex.js';
import type { DSIConstant } from '../dsi/constant.js';
import type { DSIHybrid } from '../dsi/hybrid.js';
import type { DSIComplexListXmlList, DSIRealListXmlList } from '../dsi/lists.js';
import { joinXmlList, splitXmlList } from '../dsi/number.js';
import { DSIQuantity, type AnyDSIQuantity } from '../dsi/quantity.js';
import { DSIReal } from '../dsi/real.js';
import type { DSIRealInterval } from '../dsi/realInterval.js';
import { DSIUnit, toDSIUnit, type DSIUnitInput } from '../dsi/unit.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import {
    attributeValue,
    childElement,
    childElements,
    childText,
    createXmlElement,
    elementText,
    qname,
    textElement,
    xmlAttribute,
    xmlText,
    type XmlAttribute,
    type XmlElement,
} from '../xml/ast.js';

const DCC = DCCSchema.NAMESPACE_URI;
const SI  = DCCSchema.SI_NAMESPACE_URI;

// ---------------------------------------------------------------------------
// Validation & Base64 Helpers (Browser + Node neutral, no Buffer)
// ---------------------------------------------------------------------------

export function assertNotEmptyString(value: string, fieldName: string): string {
    if (!/^[^\s]+(\s+[^\s]+)*$/u.test(value)) {
        throw new DCCModelError(
            'ERR_DCC_INVALID_VALUE',
            `DCC field '${fieldName}' must be non-empty without leading or trailing whitespace (got ${JSON.stringify(value)}).`,
        );
    }
    return value;
}

export function assertISO3166(code: string, fieldName = 'countryCodeISO3166_1'): string {
    if (!/^[A-Z]{2}$/.test(code)) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', `DCC ${fieldName} '${code}' must be two uppercase ASCII letters (ISO 3166-1 alpha-2).`);
    }
    return code;
}

export function assertISO639(code: string, fieldName = 'lang'): string {
    if (!/^[a-z]{2}$/.test(code)) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', `DCC ${fieldName} '${code}' must be two lowercase ASCII letters (ISO 639-1).`);
    }
    return code;
}

export function assertXsdDate(dateText: string, fieldName: string): string {
    if (!validCalendar(dateText, 'date')) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', `DCC ${fieldName} '${dateText}' is not a valid XSD xs:date.`);
    }
    return dateText;
}

import { base64ToBytes, bytesToBase64 } from '../base64.js';
export { base64ToBytes, bytesToBase64 };

// ---------------------------------------------------------------------------
// Reference Attributes (id, refId, refType, index)
// ---------------------------------------------------------------------------

/**
 * Attributes defined by `dcc:referenceAttributeGroup` (`@id`, `@refId`, `@refType`).
 */
export interface DCCReferenceAttributes {
    readonly id?:      string | undefined;
    readonly refId?:   readonly string[] | undefined;
    readonly refType?: readonly string[] | undefined;
}

/**
 * Ergonomic input form of {@link DCCReferenceAttributes}, allowing either a single token string
 * or an array of tokens for `refId` and `refType`.
 */
export interface DCCReferenceAttributesInput {
    readonly id?:      string | undefined;
    readonly refId?:   readonly string[] | string | undefined;
    readonly refType?: readonly string[] | string | undefined;
}

/**
 * Attributes `@id` and `@refId` used on `dcc:textType` and `dcc:itemListType`.
 */
export interface DCCIdRefAttributes {
    readonly id?:    string | undefined;
    readonly refId?: readonly string[] | string | undefined;
}

export function normalizeRefTokens(tokens: readonly string[] | string | undefined, attrName: string): readonly string[] | undefined {
    if (tokens === undefined) {
        return undefined;
    }
    const list = typeof tokens === 'string' ? splitXmlList(tokens) : [...tokens];
    if (list.length === 0) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', `DCC @${attrName} must contain at least one non-whitespace token.`);
    }
    for (const t of list) {
        if (t.trim().length === 0 || /\s/.test(t)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid token '${t}' in DCC @${attrName}.`);
        }
    }
    return Object.freeze(list);
}

export function buildReferenceXmlAttributes(
    attrs: DCCReferenceAttributes | undefined,
    extra?: { readonly index?: number | undefined; readonly lang?: string | undefined; readonly listDimension?: number | undefined },
): XmlAttribute[] {
    const out: XmlAttribute[] = [];
    if (extra?.lang !== undefined) {
        out.push(xmlAttribute('lang', assertISO639(extra.lang, 'lang')));
    }
    if (attrs?.id !== undefined) {
        out.push(xmlAttribute('id', attrs.id));
    }
    if (attrs?.refId !== undefined && attrs.refId.length > 0) {
        out.push(xmlAttribute('refId', joinXmlList(attrs.refId)));
    }
    if (attrs?.refType !== undefined && attrs.refType.length > 0) {
        out.push(xmlAttribute('refType', joinXmlList(attrs.refType)));
    }
    if (extra?.index !== undefined) {
        if (!Number.isSafeInteger(extra.index) || extra.index < 0) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `DCC @index (${String(extra.index)}) must be a non-negative integer.`);
        }
        out.push(xmlAttribute('index', String(extra.index)));
    }
    if (extra?.listDimension !== undefined) {
        if (!Number.isSafeInteger(extra.listDimension) || extra.listDimension < 1) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `DCC @listDimension (${String(extra.listDimension)}) must be a positive integer.`);
        }
        out.push(xmlAttribute('listDimension', String(extra.listDimension)));
    }
    return out;
}

export function readReferenceAttributes(el: XmlElement): DCCReferenceAttributes {
    const id          = attributeValue(el, 'id');
    const refIdRaw    = attributeValue(el, 'refId');
    const refTypeRaw  = attributeValue(el, 'refType');
    const refId       = refIdRaw !== undefined   ? normalizeRefTokens(refIdRaw, 'refId')     : undefined;
    const refType     = refTypeRaw !== undefined ? normalizeRefTokens(refTypeRaw, 'refType') : undefined;
    return Object.freeze({
        ...(id !== undefined      ? { id }      : {}),
        ...(refId !== undefined   ? { refId }   : {}),
        ...(refType !== undefined ? { refType } : {}),
    });
}

export function readOptionalIndex(el: XmlElement): number | undefined {
    const raw = attributeValue(el, 'index');
    if (raw === undefined) {
        return undefined;
    }
    const trimmed = raw.trim();
    if (!/^\+?\d+$/.test(trimmed)) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid @index '${raw}'.`);
    }
    return Number.parseInt(trimmed, 10);
}

// ---------------------------------------------------------------------------
// DCCText & DCCStringWithLang (dcc:textType / dcc:stringWithLangType)
// ---------------------------------------------------------------------------

export interface DCCStringWithLang extends DCCReferenceAttributes {
    readonly value: string;
    readonly lang?: string | undefined;
}

export interface DCCStringWithLangInput extends DCCReferenceAttributesInput {
    readonly value: string;
    readonly lang?: string | undefined;
}

export type DCCTextInput =
    | DCCText
    | string
    | Readonly<Record<string, string>>
    | readonly (DCCStringWithLangInput | string)[];

/**
 * Multi-language text block (`dcc:textType`) containing one or more `<dcc:content>` elements.
 */
export class DCCText {

    readonly contents: readonly DCCStringWithLang[];
    readonly id:       string | undefined;
    readonly refId:    readonly string[] | undefined;

    constructor(
        contents: readonly (DCCStringWithLangInput | string)[],
        attrs?: { readonly id?: string | undefined; readonly refId?: readonly string[] | string | undefined },
    ) {
        if (contents.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:textType requires at least one <dcc:content> element.');
        }

        const normalized: DCCStringWithLang[] = contents.map(entry => {
            if (typeof entry === 'string') {
                return Object.freeze({ value: entry });
            }
            if (entry.lang !== undefined) {
                assertISO639(entry.lang, 'lang');
            }
            return Object.freeze({
                value: entry.value,
                ...(entry.lang !== undefined    ? { lang: entry.lang }                                  : {}),
                ...(entry.id !== undefined      ? { id: entry.id }                                      : {}),
                ...(entry.refId !== undefined   ? { refId: normalizeRefTokens(entry.refId, 'refId') }   : {}),
                ...(entry.refType !== undefined ? { refType: normalizeRefTokens(entry.refType, 'refType') } : {}),
            });
        });

        this.contents = Object.freeze(normalized);
        this.id       = attrs?.id;
        this.refId    = normalizeRefTokens(attrs?.refId, 'refId');
        Object.freeze(this);
    }

    static of(input: DCCTextInput): DCCText {
        if (input instanceof DCCText) {
            return input;
        }
        if (typeof input === 'string') {
            return new DCCText([input]);
        }
        if (Array.isArray(input)) {
            return new DCCText(input as readonly (DCCStringWithLangInput | string)[]);
        }
        const entries = Object.entries(input as Readonly<Record<string, string>>);
        return new DCCText(entries.map(([lang, value]) => ({ lang, value })));
    }

    /** Returns the content matching `lang`, or the first content value if not found. */
    text(lang?: string): string {
        if (lang !== undefined) {
            const match = this.contents.find(c => c.lang === lang);
            if (match !== undefined) {
                return match.value;
            }
        }
        return this.contents[0]?.value ?? '';
    }

    toXml(localName: string): XmlElement {
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes({ id: this.id, refId: this.refId }),
            children:   this.contents.map(c => renderStringWithLang(c, 'content')),
        });
    }

    static parse(element: XmlElement): DCCText {
        const contentEls = childElements(element, DCC, 'content');
        if (contentEls.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', `Expected <dcc:content> inside '<dcc:${element.name.localName}>'.`, element.location);
        }
        const refs = readReferenceAttributes(element);
        return new DCCText(
            contentEls.map(parseStringWithLang),
            { id: refs.id, refId: refs.refId },
        );
    }

}

export function renderStringWithLang(entry: DCCStringWithLang, localName = 'content'): XmlElement {
    return createXmlElement(qname(DCC, localName, 'dcc'), {
        attributes: buildReferenceXmlAttributes(entry, { lang: entry.lang }),
        children:   entry.value.length > 0 ? [xmlText(entry.value)] : [],
    });
}

export function parseStringWithLang(el: XmlElement): DCCStringWithLang {
    const lang = attributeValue(el, 'lang');
    const refs = readReferenceAttributes(el);
    return Object.freeze({
        value: elementText(el),
        ...(lang !== undefined ? { lang: assertISO639(lang, 'lang') } : {}),
        ...refs,
    });
}

// ---------------------------------------------------------------------------
// DCCXml (dcc:xmlType)
// ---------------------------------------------------------------------------

export interface DCCXmlOptions extends DCCReferenceAttributesInput {
    readonly element?: XmlElement | undefined;
}

/**
 * Application-specific foreign XML block (`dcc:xmlType`, allowing an element from `##other`).
 */
export class DCCXml {

    readonly element: XmlElement | undefined;
    readonly id:      string | undefined;
    readonly refId:   readonly string[] | undefined;
    readonly refType: readonly string[] | undefined;

    constructor(options?: DCCXmlOptions) {
        if (options?.element !== undefined &&
            (options.element.name.namespaceUri.length === 0 || options.element.name.namespaceUri === DCC)) {
            throw new DCCModelError(
                'ERR_DCC_INVALID_ELEMENT',
                `Child element of dcc:xmlType must belong to a foreign namespace (##other), got '${options.element.name.namespaceUri}'.`,
            );
        }
        this.element = options?.element;
        this.id      = options?.id;
        this.refId   = normalizeRefTokens(options?.refId, 'refId');
        this.refType = normalizeRefTokens(options?.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'xml'): XmlElement {
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children:   this.element !== undefined ? [this.element] : [],
        });
    }

    static parse(element: XmlElement): DCCXml {
        const children = childElements(element);
        if (children.length > 1) {
            throw new DCCModelError('ERR_DCC_INVALID_ELEMENT', 'dcc:xmlType allows at most one child element.', element.location);
        }
        return new DCCXml({
            element: children[0],
            ...readReferenceAttributes(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCByteData (dcc:byteDataType)
// ---------------------------------------------------------------------------

export interface DCCByteDataOptions extends DCCReferenceAttributesInput {
    readonly name?:        DCCTextInput | undefined;
    readonly description?: DCCRichContentInput | undefined;
    readonly fileName:     string;
    readonly mimeType:     string;
    readonly dataBase64:   string;
}

/**
 * Binary-encoded embedded file block (`dcc:byteDataType`, e.g. PDF/HTML human-readable certificate).
 */
export class DCCByteData {

    readonly name:        DCCText | undefined;
    readonly description: DCCRichContent | undefined;
    readonly fileName:    string;
    readonly mimeType:    string;
    readonly dataBase64:  string;
    readonly id:          string | undefined;
    readonly refId:       readonly string[] | undefined;
    readonly refType:     readonly string[] | undefined;

    constructor(options: DCCByteDataOptions) {
        // Validate Base64 syntax upfront
        void base64ToBytes(options.dataBase64);

        this.name        = options.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.fileName    = options.fileName;
        this.mimeType    = assertNotEmptyString(options.mimeType, 'mimeType');
        this.dataBase64  = options.dataBase64.replace(/[\t\n\r ]+/g, '');
        this.id          = options.id;
        this.refId       = normalizeRefTokens(options.refId, 'refId');
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    static fromBytes(
        bytes: Uint8Array,
        options: Omit<DCCByteDataOptions, 'dataBase64'>,
    ): DCCByteData {
        return new DCCByteData({
            ...options,
            dataBase64: bytesToBase64(bytes),
        });
    }

    toBytes(): Uint8Array {
        return base64ToBytes(this.dataBase64);
    }

    toXml(localName = 'byteData'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        children.push(textElement(DCC, 'fileName', 'dcc', this.fileName));
        children.push(textElement(DCC, 'mimeType', 'dcc', this.mimeType));
        children.push(textElement(DCC, 'dataBase64', 'dcc', this.dataBase64));

        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCByteData {
        const nameEl     = childElement(element, DCC, 'name');
        const descEl     = childElement(element, DCC, 'description');
        const fileName   = childText(element, DCC, 'fileName');
        const mimeType   = childText(element, DCC, 'mimeType');
        const dataBase64 = childText(element, DCC, 'dataBase64');

        if (fileName === undefined || mimeType === undefined || dataBase64 === undefined) {
            throw new DCCModelError(
                'ERR_DCC_MISSING_REQUIRED',
                `dcc:byteDataType '<dcc:${element.name.localName}>' requires fileName, mimeType, and dataBase64.`,
                element.location,
            );
        }

        return new DCCByteData({
            name:        nameEl !== undefined ? DCCText.parse(nameEl)        : undefined,
            description: descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            fileName,
            mimeType,
            dataBase64,
            ...readReferenceAttributes(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCRichContent (dcc:richContentType)
// ---------------------------------------------------------------------------

export type DCCRichContentItem =
    | { readonly kind: 'content'; readonly content: DCCStringWithLang }
    | { readonly kind: 'file';    readonly file: DCCByteData }
    | { readonly kind: 'formula'; readonly formula: DCCFormula };

export interface DCCRichContentOptions extends DCCReferenceAttributesInput {
    readonly name?:  DCCTextInput | undefined;
    readonly items?: readonly DCCRichContentItem[] | undefined;
}

export type DCCRichContentInput =
    | DCCRichContent
    | string
    | Readonly<Record<string, string>>;

/**
 * Rich content container (`dcc:richContentType`) combining localized text, embedded files, and mathematical formulas.
 */
export class DCCRichContent {

    readonly name:    DCCText | undefined;
    readonly items:   readonly DCCRichContentItem[];
    readonly id:      string | undefined;
    readonly refId:   readonly string[] | undefined;
    readonly refType: readonly string[] | undefined;

    constructor(options?: DCCRichContentOptions) {
        this.name    = options?.name !== undefined ? DCCText.of(options.name) : undefined;
        this.items   = Object.freeze([...(options?.items ?? [])]);
        this.id      = options?.id;
        this.refId   = normalizeRefTokens(options?.refId, 'refId');
        this.refType = normalizeRefTokens(options?.refType, 'refType');
        Object.freeze(this);
    }

    static of(input: DCCRichContentInput): DCCRichContent {
        if (input instanceof DCCRichContent) {
            return input;
        }
        if (typeof input === 'string') {
            return new DCCRichContent({
                items: [{ kind: 'content', content: Object.freeze({ value: input }) }],
            });
        }
        return new DCCRichContent({
            items: Object.entries(input).map(([lang, value]) => ({
                kind:    'content' as const,
                content: Object.freeze({ lang, value }),
            })),
        });
    }

    toXml(localName: string): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        for (const item of this.items) {
            switch (item.kind) {
                case 'content':
                    children.push(renderStringWithLang(item.content, 'content'));
                    break;
                case 'file':
                    children.push(item.file.toXml('file'));
                    break;
                case 'formula':
                    children.push(item.formula.toXml('formula'));
                    break;
            }
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCRichContent {
        let name: DCCText | undefined;
        const items: DCCRichContentItem[] = [];

        for (const child of childElements(element, DCC)) {
            switch (child.name.localName) {
                case 'name':
                    name = DCCText.parse(child);
                    break;
                case 'content':
                    items.push(Object.freeze({ kind: 'content', content: parseStringWithLang(child) }));
                    break;
                case 'file':
                    items.push(Object.freeze({ kind: 'file', file: DCCByteData.parse(child) }));
                    break;
                case 'formula':
                    items.push(Object.freeze({ kind: 'formula', formula: DCCFormula.parse(child) }));
                    break;
                default:
                    throw new DCCModelError('ERR_DCC_INVALID_ELEMENT', `Unexpected child '<dcc:${child.name.localName}>' inside dcc:richContentType.`, child.location);
            }
        }

        return new DCCRichContent({
            name,
            items,
            ...readReferenceAttributes(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCRefList (dcc:refListType)
// ---------------------------------------------------------------------------

export interface DCCRefEntry {
    readonly refId?: string | undefined;
}

export interface DCCRefListOptions {
    readonly name?:        DCCTextInput | undefined;
    readonly description?: DCCRichContentInput | undefined;
    readonly refs:         readonly (DCCRefEntry | string)[];
    readonly id?:          string | undefined;
    readonly refType?:     readonly string[] | string | undefined;
    readonly index?:       number | undefined;
}

/**
 * List of references to other elements within the DCC (`dcc:refListType`).
 */
export class DCCRefList {

    readonly name:        DCCText | undefined;
    readonly description: DCCRichContent | undefined;
    readonly refs:        readonly DCCRefEntry[];
    readonly id:          string | undefined;
    readonly refType:     readonly string[] | undefined;
    readonly index:       number | undefined;

    constructor(options: DCCRefListOptions) {
        if (options.refs.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:refListType requires at least one <dcc:ref> element.');
        }
        this.name        = options.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.refs        = Object.freeze(options.refs.map(r => (typeof r === 'string' ? Object.freeze({ refId: r }) : Object.freeze({ ...(r.refId !== undefined ? { refId: r.refId } : {}) }))));
        this.id          = options.id;
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        this.index       = options.index;
        Object.freeze(this);
    }

    toXml(localName = 'refList'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        for (const r of this.refs) {
            children.push(
                createXmlElement(qname(DCC, 'ref', 'dcc'), {
                    attributes: r.refId !== undefined ? [xmlAttribute('refId', r.refId)] : [],
                }),
            );
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes({ id: this.id, refType: this.refType }, { index: this.index }),
            children,
        });
    }

    static parse(element: XmlElement): DCCRefList {
        const nameEl = childElement(element, DCC, 'name');
        const descEl = childElement(element, DCC, 'description');
        const refEls = childElements(element, DCC, 'ref');
        const refs   = readReferenceAttributes(element);

        return new DCCRefList({
            name:        nameEl !== undefined ? DCCText.parse(nameEl)        : undefined,
            description: descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            refs:        refEls.map(el => ({ refId: attributeValue(el, 'refId') })),
            id:          refs.id,
            refType:     refs.refType,
            index:       readOptionalIndex(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCPrimitiveQuantity & DCCFormula & DCCVariable
// ---------------------------------------------------------------------------

export type DCCPrimitiveDSIQuantity =
    | DSIReal
    | DSIRealInterval
    | DSIHybrid<AnyDSIQuantity>
    | DSIComplex
    | DSIConstant
    | DSIRealListXmlList
    | DSIComplexListXmlList;

export type DCCPrimitiveQuantityValue =
    | { readonly kind: 'noQuantity';   readonly content: DCCRichContent }
    | { readonly kind: 'charsXMLList'; readonly values: readonly string[] }
    | { readonly kind: 'dsi';          readonly quantity: DCCPrimitiveDSIQuantity };

export type DCCPrimitiveQuantityValueInput =
    | DCCPrimitiveQuantityValue
    | DCCPrimitiveDSIQuantity;

export function normalizePrimitiveQuantityValue(input: DCCPrimitiveQuantityValueInput): DCCPrimitiveQuantityValue {
    switch (input.kind) {
        case 'noQuantity':
        case 'dsi':
            return input;
        case 'charsXMLList':
            if (input.values.some(v => v.length === 0 || /\s/.test(v))) {
                throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'dcc:charsXMLList items must not contain whitespace.');
            }
            return Object.freeze({ kind: 'charsXMLList', values: Object.freeze([...input.values]) });
        default:
            return Object.freeze({ kind: 'dsi', quantity: input });
    }
}

export function serializePrimitiveQuantityValue(val: DCCPrimitiveQuantityValue): XmlElement {
    switch (val.kind) {
        case 'noQuantity':
            return val.content.toXml('noQuantity');
        case 'charsXMLList':
            return textElement(DCC, 'charsXMLList', 'dcc', joinXmlList(val.values));
        case 'dsi':
            return val.quantity.toXml();
    }
}

export function parsePrimitiveQuantityValueFromChildren(parent: XmlElement): DCCPrimitiveQuantityValue {
    const noQty = childElement(parent, DCC, 'noQuantity');
    if (noQty !== undefined) {
        return Object.freeze({ kind: 'noQuantity', content: DCCRichContent.parse(noQty) });
    }

    const charsEl = childElement(parent, DCC, 'charsXMLList');
    if (charsEl !== undefined) {
        return Object.freeze({ kind: 'charsXMLList', values: Object.freeze(splitXmlList(elementText(charsEl))) });
    }

    for (const child of childElements(parent, SI)) {
        const dsi = DSIQuantity.parse(child);
        if (dsi.kind === 'real' ||
            dsi.kind === 'realInterval' ||
            dsi.kind === 'hybrid' ||
            dsi.kind === 'complex' ||
            dsi.kind === 'constant' ||
            dsi.kind === 'realListXMLList' ||
            dsi.kind === 'complexListXMLList') {
            return Object.freeze({ kind: 'dsi', quantity: dsi });
        }
        throw new DCCModelError(
            'ERR_DCC_INVALID_ELEMENT',
            `D-SI element '<si:${child.name.localName}>' is not permitted in dcc:primitiveQuantityGroup.`,
            child.location,
        );
    }

    throw new DCCModelError(
        'ERR_DCC_MISSING_REQUIRED',
        `Expected a dcc:primitiveQuantityGroup value inside '<dcc:${parent.name.localName}>'.`,
        parent.location,
    );
}

export interface DCCPrimitiveQuantityOptions extends DCCReferenceAttributesInput {
    readonly name?:        DCCTextInput | undefined;
    readonly description?: DCCRichContentInput | undefined;
    readonly value:        DCCPrimitiveQuantityValueInput;
    readonly index?:       number | undefined;
}

/**
 * Quantity used in formulas and for used-method quantities (`dcc:primitiveQuantityType`).
 */
export class DCCPrimitiveQuantity {

    readonly name:        DCCText | undefined;
    readonly description: DCCRichContent | undefined;
    readonly value:       DCCPrimitiveQuantityValue;
    readonly index:       number | undefined;
    readonly id:          string | undefined;
    readonly refId:       readonly string[] | undefined;
    readonly refType:     readonly string[] | undefined;

    constructor(options: DCCPrimitiveQuantityOptions) {
        this.name        = options.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.value       = normalizePrimitiveQuantityValue(options.value);
        this.index       = options.index;
        this.id          = options.id;
        this.refId       = normalizeRefTokens(options.refId, 'refId');
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'primitiveQuantity'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        children.push(serializePrimitiveQuantityValue(this.value));

        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this, { index: this.index }),
            children,
        });
    }

    static parse(element: XmlElement): DCCPrimitiveQuantity {
        const nameEl = childElement(element, DCC, 'name');
        const descEl = childElement(element, DCC, 'description');
        return new DCCPrimitiveQuantity({
            name:        nameEl !== undefined ? DCCText.parse(nameEl)        : undefined,
            description: descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            value:       parsePrimitiveQuantityValueFromChildren(element),
            index:       readOptionalIndex(element),
            ...readReferenceAttributes(element),
        });
    }

}

export type DCCVariableDomain =
    | { readonly kind: 'unit';   readonly unit: DSIUnit }
    | { readonly kind: 'domain'; readonly quantities: readonly DCCPrimitiveQuantity[]; readonly attributes?: DCCReferenceAttributes | undefined };

export interface DCCVariableOptions extends DCCReferenceAttributesInput {
    readonly name?:                 DCCTextInput | undefined;
    readonly description?:          DCCRichContentInput | undefined;
    readonly inputQuantityRefList?: DCCRefList | undefined;
    readonly domain:                DCCVariableDomain | DSIUnitInput;
}

/**
 * Formula variable specification (`dcc:variableType`).
 */
export class DCCVariable {

    readonly name:                 DCCText | undefined;
    readonly description:          DCCRichContent | undefined;
    readonly inputQuantityRefList: DCCRefList | undefined;
    readonly domain:               DCCVariableDomain;
    readonly id:                   string | undefined;
    readonly refId:                readonly string[] | undefined;
    readonly refType:              readonly string[] | undefined;

    constructor(options: DCCVariableOptions) {
        let dom: DCCVariableDomain;
        if (typeof options.domain === 'string' || options.domain instanceof DSIUnit) {
            dom = Object.freeze({ kind: 'unit', unit: toDSIUnit(options.domain) });
        } else if (options.domain.kind === 'domain' && options.domain.quantities.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:domain requires at least one primitiveQuantity.');
        } else {
            dom = options.domain;
        }

        this.name                 = options.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description          = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.inputQuantityRefList = options.inputQuantityRefList;
        this.domain               = dom;
        this.id                   = options.id;
        this.refId                = normalizeRefTokens(options.refId, 'refId');
        this.refType              = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'variable'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.inputQuantityRefList !== undefined) {
            children.push(this.inputQuantityRefList.toXml('inputQuantityRefList'));
        }
        if (this.domain.kind === 'unit') {
            children.push(textElement(SI, 'unit', 'si', this.domain.unit.text));
        } else {
            children.push(
                createXmlElement(qname(DCC, 'domain', 'dcc'), {
                    attributes: buildReferenceXmlAttributes(this.domain.attributes),
                    children:   this.domain.quantities.map(q => q.toXml('primitiveQuantity')),
                }),
            );
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCVariable {
        const nameEl   = childElement(element, DCC, 'name');
        const descEl   = childElement(element, DCC, 'description');
        const refEl    = childElement(element, DCC, 'inputQuantityRefList');
        const unitEl   = childElement(element, SI, 'unit');
        const domainEl = childElement(element, DCC, 'domain');

        let domain: DCCVariableDomain;
        if (unitEl !== undefined) {
            domain = Object.freeze({ kind: 'unit', unit: new DSIUnit(elementText(unitEl)) });
        } else if (domainEl !== undefined) {
            domain = Object.freeze({
                kind:       'domain',
                quantities: Object.freeze(childElements(domainEl, DCC, 'primitiveQuantity').map(el => DCCPrimitiveQuantity.parse(el))),
                attributes: readReferenceAttributes(domainEl),
            });
        } else {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:variableType requires si:unit or dcc:domain.', element.location);
        }

        return new DCCVariable({
            name:                 nameEl !== undefined ? DCCText.parse(nameEl)        : undefined,
            description:          descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            inputQuantityRefList: refEl !== undefined  ? DCCRefList.parse(refEl)      : undefined,
            domain,
            ...readReferenceAttributes(element),
        });
    }

}

export type DCCFormulaExpression =
    | { readonly kind: 'latex';  readonly latex: string }
    | { readonly kind: 'mathml'; readonly mathml: DCCXml };

export type DCCFormulaCodomain =
    | { readonly kind: 'unit';     readonly unit: DSIUnit }
    | { readonly kind: 'codomain'; readonly quantities: readonly DCCPrimitiveQuantity[]; readonly attributes?: DCCReferenceAttributes | undefined };

export interface DCCFormulaParametersObjectInput extends DCCReferenceAttributesInput {
    readonly items: readonly DCCPrimitiveQuantity[];
}

export interface DCCFormulaOptions extends DCCReferenceAttributesInput {
    readonly expression:           DCCFormulaExpression;
    readonly parameters?:          readonly DCCPrimitiveQuantity[] | DCCFormulaParametersObjectInput | undefined;
    readonly parametersAttributes?: DCCReferenceAttributesInput | undefined;
    readonly variables?:           readonly DCCVariable[] | undefined;
    readonly codomain?:            DCCFormulaCodomain | DSIUnitInput | undefined;
}

/**
 * Formula or equation block (`dcc:formulaType`), supporting LaTeX or MathML plus typed parameters, variables, and codomain/unit.
 */
export class DCCFormula {

    readonly expression:           DCCFormulaExpression;
    readonly parameters:           readonly DCCPrimitiveQuantity[] | undefined;
    readonly parametersAttributes: DCCReferenceAttributes | undefined;
    readonly variables:            readonly DCCVariable[] | undefined;
    readonly codomain:             DCCFormulaCodomain | undefined;
    readonly id:                   string | undefined;
    readonly refId:                readonly string[] | undefined;
    readonly refType:              readonly string[] | undefined;

    constructor(options: DCCFormulaOptions) {
        let cod: DCCFormulaCodomain | undefined;
        if (options.codomain !== undefined) {
            if (typeof options.codomain === 'string' || options.codomain instanceof DSIUnit) {
                cod = Object.freeze({ kind: 'unit', unit: toDSIUnit(options.codomain) });
            } else {
                cod = options.codomain;
            }
        }

        let paramItems: readonly DCCPrimitiveQuantity[] | undefined;
        let paramAttrsInput: DCCReferenceAttributesInput | undefined = options.parametersAttributes;
        if (options.parameters !== undefined) {
            if (Array.isArray(options.parameters)) {
                const list = options.parameters as readonly DCCPrimitiveQuantity[];
                paramItems = list.length > 0 ? Object.freeze([...list]) : undefined;
            } else {
                const obj = options.parameters as DCCFormulaParametersObjectInput;
                if (obj.items.length === 0) {
                    throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:parameters requires at least one parameter.');
                }
                paramItems      = Object.freeze([...obj.items]);
                paramAttrsInput = paramAttrsInput ?? obj;
            }
        }

        let normalizedParamAttrs: DCCReferenceAttributes | undefined;
        if (paramItems !== undefined && paramAttrsInput !== undefined) {
            const pId      = paramAttrsInput.id;
            const pRefId   = normalizeRefTokens(paramAttrsInput.refId, 'refId');
            const pRefType = normalizeRefTokens(paramAttrsInput.refType, 'refType');
            if (pId !== undefined || pRefId !== undefined || pRefType !== undefined) {
                normalizedParamAttrs = Object.freeze({
                    ...(pId !== undefined      ? { id: pId }           : {}),
                    ...(pRefId !== undefined   ? { refId: pRefId }     : {}),
                    ...(pRefType !== undefined ? { refType: pRefType } : {}),
                });
            }
        }

        this.expression           = options.expression;
        this.parameters           = paramItems;
        this.parametersAttributes = normalizedParamAttrs;
        this.variables            = options.variables !== undefined && options.variables.length > 0 ? Object.freeze([...options.variables]) : undefined;
        this.codomain             = cod;
        this.id                   = options.id;
        this.refId                = normalizeRefTokens(options.refId, 'refId');
        this.refType              = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    static fromLatex(latex: string, options?: Omit<DCCFormulaOptions, 'expression'>): DCCFormula {
        return new DCCFormula({ ...options, expression: { kind: 'latex', latex } });
    }

    toXml(localName = 'formula'): XmlElement {
        const children: XmlElement[] = [];
        if (this.expression.kind === 'latex') {
            children.push(textElement(DCC, 'latex', 'dcc', this.expression.latex));
        } else {
            children.push(this.expression.mathml.toXml('mathml'));
        }

        if (this.parameters !== undefined && this.parameters.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'parameters', 'dcc'), {
                    attributes: buildReferenceXmlAttributes(this.parametersAttributes),
                    children:   this.parameters.map(p => p.toXml('parameter')),
                }),
            );
        }
        if (this.variables !== undefined && this.variables.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'variables', 'dcc'), {
                    children: this.variables.map(v => v.toXml('variable')),
                }),
            );
        }
        if (this.codomain !== undefined) {
            if (this.codomain.kind === 'unit') {
                children.push(textElement(SI, 'unit', 'si', this.codomain.unit.text));
            } else {
                children.push(
                    createXmlElement(qname(DCC, 'codomain', 'dcc'), {
                        attributes: buildReferenceXmlAttributes(this.codomain.attributes),
                        children:   this.codomain.quantities.map(q => q.toXml('primitiveQuantity')),
                    }),
                );
            }
        }

        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCFormula {
        const latexEl  = childElement(element, DCC, 'latex');
        const mathmlEl = childElement(element, DCC, 'mathml');
        let expression: DCCFormulaExpression;

        if (latexEl !== undefined) {
            expression = Object.freeze({ kind: 'latex', latex: elementText(latexEl) });
        } else if (mathmlEl !== undefined) {
            expression = Object.freeze({ kind: 'mathml', mathml: DCCXml.parse(mathmlEl) });
        } else {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:formulaType requires dcc:latex or dcc:mathml.', element.location);
        }

        const paramsEl = childElement(element, DCC, 'parameters');
        const varsEl   = childElement(element, DCC, 'variables');
        const unitEl   = childElement(element, SI, 'unit');
        const codEl    = childElement(element, DCC, 'codomain');

        let codomain: DCCFormulaCodomain | undefined;
        if (unitEl !== undefined) {
            codomain = Object.freeze({ kind: 'unit', unit: new DSIUnit(elementText(unitEl)) });
        } else if (codEl !== undefined) {
            codomain = Object.freeze({
                kind:       'codomain',
                quantities: Object.freeze(childElements(codEl, DCC, 'primitiveQuantity').map(el => DCCPrimitiveQuantity.parse(el))),
                attributes: readReferenceAttributes(codEl),
            });
        }

        return new DCCFormula({
            expression,
            parameters:           paramsEl !== undefined ? childElements(paramsEl, DCC, 'parameter').map(el => DCCPrimitiveQuantity.parse(el)) : undefined,
            parametersAttributes: paramsEl !== undefined ? readReferenceAttributes(paramsEl) : undefined,
            variables:            varsEl !== undefined   ? childElements(varsEl, DCC, 'variable').map(el => DCCVariable.parse(el))             : undefined,
            codomain,
            ...readReferenceAttributes(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCHash, DCCIdentification, DCCEquipmentClass, DCCSoftware
// ---------------------------------------------------------------------------

export interface DCCHashOptions extends DCCReferenceAttributesInput {
    readonly referral:         DCCTextInput;
    readonly referralID:       string;
    readonly procedure:        string;
    readonly value:            string;
    readonly description?:     DCCRichContentInput | undefined;
    readonly inValidityRange?: boolean | undefined;
    readonly traceable?:       boolean | undefined;
    readonly linkedReport?:    DCCHash | undefined;
}

/**
 * Cryptographic hash reference to another report or certificate (`dcc:hashType`).
 */
export class DCCHash {

    readonly referral:        DCCText;
    readonly referralID:      string;
    readonly procedure:       string;
    readonly value:           string;
    readonly description:     DCCRichContent | undefined;
    readonly inValidityRange: boolean | undefined;
    readonly traceable:       boolean | undefined;
    readonly linkedReport:    DCCHash | undefined;
    readonly id:              string | undefined;
    readonly refId:           readonly string[] | undefined;
    readonly refType:         readonly string[] | undefined;

    constructor(options: DCCHashOptions) {
        this.referral        = DCCText.of(options.referral);
        this.referralID      = assertNotEmptyString(options.referralID, 'referralID');
        this.procedure       = assertNotEmptyString(options.procedure, 'procedure');
        this.value           = assertNotEmptyString(options.value, 'value');
        this.description     = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.inValidityRange = options.inValidityRange;
        this.traceable       = options.traceable;
        this.linkedReport    = options.linkedReport;
        this.id              = options.id;
        this.refId           = normalizeRefTokens(options.refId, 'refId');
        this.refType         = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName: string): XmlElement {
        const children: XmlElement[] = [
            this.referral.toXml('referral'),
            textElement(DCC, 'referralID', 'dcc', this.referralID),
            textElement(DCC, 'procedure', 'dcc', this.procedure),
            textElement(DCC, 'value', 'dcc', this.value),
        ];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.inValidityRange !== undefined) {
            children.push(textElement(DCC, 'inValidityRange', 'dcc', String(this.inValidityRange)));
        }
        if (this.traceable !== undefined) {
            children.push(textElement(DCC, 'traceable', 'dcc', String(this.traceable)));
        }
        if (this.linkedReport !== undefined) {
            children.push(this.linkedReport.toXml('linkedReport'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCHash {
        const referralEl = childElement(element, DCC, 'referral');
        const referralID = childText(element, DCC, 'referralID');
        const procedure  = childText(element, DCC, 'procedure');
        const value      = childText(element, DCC, 'value');
        const descEl     = childElement(element, DCC, 'description');
        const linkedEl   = childElement(element, DCC, 'linkedReport');

        if (referralEl === undefined || referralID === undefined || procedure === undefined || value === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:hashType requires referral, referralID, procedure, and value.', element.location);
        }

        return new DCCHash({
            referral:        DCCText.parse(referralEl),
            referralID,
            procedure,
            value,
            description:     descEl !== undefined   ? DCCRichContent.parse(descEl) : undefined,
            inValidityRange: parseOptionalXmlBoolean(childText(element, DCC, 'inValidityRange')),
            traceable:       parseOptionalXmlBoolean(childText(element, DCC, 'traceable')),
            linkedReport:    linkedEl !== undefined ? DCCHash.parse(linkedEl)      : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export function parseXmlBoolean(text: string): boolean {
    const parsed = parseOptionalXmlBoolean(text);
    if (parsed === undefined) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid xs:boolean '${text}'.`);
    }
    return parsed;
}

export function parseOptionalXmlBoolean(text: string | undefined): boolean | undefined {
    if (text === undefined) {
        return undefined;
    }
    const trimmed = text.trim();
    if (trimmed === 'true' || trimmed === '1') {
        return true;
    }
    if (trimmed === 'false' || trimmed === '0') {
        return false;
    }
    throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid xs:boolean '${text}'.`);
}

export const DCC_IDENTIFICATION_ISSUERS = [
    'manufacturer',
    'calibrationLaboratory',
    'customer',
    'owner',
    'other',
    'unknown',
] as const;

export type DCCIdentificationIssuer = (typeof DCC_IDENTIFICATION_ISSUERS)[number];

export interface DCCIdentificationOptions extends DCCReferenceAttributesInput {
    readonly issuer: DCCIdentificationIssuer;
    readonly value:  string;
    readonly name?:  DCCTextInput | undefined;
}

/**
 * Identification entry (e.g. serial number, order number, asset tag) (`dcc:identificationType`).
 */
export class DCCIdentification {

    readonly issuer:  DCCIdentificationIssuer;
    readonly value:   string;
    readonly name:    DCCText | undefined;
    readonly id:      string | undefined;
    readonly refId:   readonly string[] | undefined;
    readonly refType: readonly string[] | undefined;

    constructor(options: DCCIdentificationOptions) {
        if (!DCC_IDENTIFICATION_ISSUERS.includes(options.issuer)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid dcc:identification issuer '${options.issuer}'.`);
        }
        this.issuer  = options.issuer;
        this.value   = assertNotEmptyString(options.value, 'identification.value');
        this.name    = options.name !== undefined ? DCCText.of(options.name) : undefined;
        this.id      = options.id;
        this.refId   = normalizeRefTokens(options.refId, 'refId');
        this.refType = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'identification'): XmlElement {
        const children: XmlElement[] = [
            textElement(DCC, 'issuer', 'dcc', this.issuer),
            textElement(DCC, 'value', 'dcc', this.value),
        ];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCIdentification {
        const issuer = childText(element, DCC, 'issuer');
        const value  = childText(element, DCC, 'value');
        const nameEl = childElement(element, DCC, 'name');
        if (issuer === undefined || value === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:identification requires issuer and value.', element.location);
        }
        return new DCCIdentification({
            issuer: issuer.trim() as DCCIdentificationIssuer,
            value,
            name:   nameEl !== undefined ? DCCText.parse(nameEl) : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCEquipmentClassOptions extends DCCReferenceAttributesInput {
    readonly reference: string;
    readonly classID:   string;
    readonly link?:     string | undefined;
}

/**
 * Equipment classification entry (`dcc:equipmentClassType`).
 */
export class DCCEquipmentClass {

    readonly reference: string;
    readonly classID:   string;
    readonly link:      string | undefined;
    readonly id:        string | undefined;
    readonly refId:     readonly string[] | undefined;
    readonly refType:   readonly string[] | undefined;

    constructor(options: DCCEquipmentClassOptions) {
        this.reference = assertNotEmptyString(options.reference, 'equipmentClass.reference');
        this.classID   = assertNotEmptyString(options.classID, 'equipmentClass.classID');
        this.link      = options.link;
        this.id        = options.id;
        this.refId     = normalizeRefTokens(options.refId, 'refId');
        this.refType   = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'equipmentClass'): XmlElement {
        const children: XmlElement[] = [
            textElement(DCC, 'reference', 'dcc', this.reference),
            textElement(DCC, 'classID', 'dcc', this.classID),
        ];
        if (this.link !== undefined) {
            children.push(textElement(DCC, 'link', 'dcc', this.link));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCEquipmentClass {
        const reference = childText(element, DCC, 'reference');
        const classID   = childText(element, DCC, 'classID');
        if (reference === undefined || classID === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:equipmentClass requires reference and classID.', element.location);
        }
        return new DCCEquipmentClass({
            reference,
            classID,
            link: childText(element, DCC, 'link'),
            ...readReferenceAttributes(element),
        });
    }

}

export const DCC_SOFTWARE_TYPES = [
    'application',
    'bios',
    'driver',
    'editor',
    'firmware',
    'library',
    'os',
    'other',
] as const;

export type DCCSoftwareType = (typeof DCC_SOFTWARE_TYPES)[number];

export interface DCCSoftwareOptions extends DCCReferenceAttributesInput {
    readonly name:         DCCTextInput;
    readonly release:      string;
    readonly type?:        DCCSoftwareType | undefined;
    readonly description?: DCCRichContentInput | undefined;
}

/**
 * Software metadata (`dcc:softwareType`), e.g. DCC authoring software, instrument firmware, or evaluation software.
 */
export class DCCSoftware {

    readonly name:        DCCText;
    readonly release:     string;
    readonly type:        DCCSoftwareType | undefined;
    readonly description: DCCRichContent | undefined;
    readonly id:          string | undefined;
    readonly refId:       readonly string[] | undefined;
    readonly refType:     readonly string[] | undefined;

    constructor(options: DCCSoftwareOptions) {
        if (options.type !== undefined && !DCC_SOFTWARE_TYPES.includes(options.type)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid dcc:software type '${options.type}'.`);
        }
        this.name        = DCCText.of(options.name);
        this.release     = assertNotEmptyString(options.release, 'software.release');
        this.type        = options.type;
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.id          = options.id;
        this.refId       = normalizeRefTokens(options.refId, 'refId');
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'software'): XmlElement {
        const children: XmlElement[] = [
            this.name.toXml('name'),
            textElement(DCC, 'release', 'dcc', this.release),
        ];
        if (this.type !== undefined) {
            children.push(textElement(DCC, 'type', 'dcc', this.type));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCSoftware {
        const nameEl  = childElement(element, DCC, 'name');
        const release = childText(element, DCC, 'release');
        const typeRaw = childText(element, DCC, 'type');
        const descEl  = childElement(element, DCC, 'description');

        if (nameEl === undefined || release === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:software requires name and release.', element.location);
        }

        return new DCCSoftware({
            name:        DCCText.parse(nameEl),
            release,
            type:        typeRaw !== undefined ? (typeRaw.trim() as DCCSoftwareType) : undefined,
            description: descEl !== undefined  ? DCCRichContent.parse(descEl)        : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCPositionCoordinates, DCCLocation, DCCContact, DCCContactNotStrict
// ---------------------------------------------------------------------------

export interface DCCPositionCoordinatesOptions extends DCCReferenceAttributesInput {
    readonly positionCoordinateSystem: string;
    readonly reference?:               string | undefined;
    readonly declaration?:             DCCRichContentInput | undefined;
    readonly positionCoordinate1:      DSIReal;
    readonly positionCoordinate2:      DSIReal;
    readonly positionCoordinate3?:     DSIReal | undefined;
    readonly link?:                    string | undefined;
}

function renderRealQuantityContent(real: DSIReal, localName: string): XmlElement {
    const siEl = real.toXml();
    return createXmlElement(qname(DCC, localName, 'dcc'), {
        children: siEl.children,
    });
}

function parseRealQuantityContent(element: XmlElement): DSIReal {
    const syntheticSiReal = createXmlElement(DSIReal.XML_NAME, {
        children: element.children,
    });
    return DSIReal.parse(syntheticSiReal);
}

/**
 * Geographic or local spatial coordinates (`dcc:positionCoordinatesType`).
 */
export class DCCPositionCoordinates {

    readonly positionCoordinateSystem: string;
    readonly reference:                string | undefined;
    readonly declaration:              DCCRichContent | undefined;
    readonly positionCoordinate1:      DSIReal;
    readonly positionCoordinate2:      DSIReal;
    readonly positionCoordinate3:      DSIReal | undefined;
    readonly link:                     string | undefined;
    readonly id:                       string | undefined;
    readonly refId:                    readonly string[] | undefined;
    readonly refType:                  readonly string[] | undefined;

    constructor(options: DCCPositionCoordinatesOptions) {
        this.positionCoordinateSystem = assertNotEmptyString(options.positionCoordinateSystem, 'positionCoordinateSystem');
        this.reference                = options.reference !== undefined ? assertNotEmptyString(options.reference, 'positionCoordinates.reference') : undefined;
        this.declaration              = options.declaration !== undefined ? DCCRichContent.of(options.declaration) : undefined;
        this.positionCoordinate1      = options.positionCoordinate1;
        this.positionCoordinate2      = options.positionCoordinate2;
        this.positionCoordinate3      = options.positionCoordinate3;
        this.link                     = options.link;
        this.id                       = options.id;
        this.refId                    = normalizeRefTokens(options.refId, 'refId');
        this.refType                  = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'positionCoordinates'): XmlElement {
        const children: XmlElement[] = [
            textElement(DCC, 'positionCoordinateSystem', 'dcc', this.positionCoordinateSystem),
        ];
        if (this.reference !== undefined) {
            children.push(textElement(DCC, 'reference', 'dcc', this.reference));
        }
        if (this.declaration !== undefined) {
            children.push(this.declaration.toXml('declaration'));
        }
        children.push(renderRealQuantityContent(this.positionCoordinate1, 'positionCoordinate1'));
        children.push(renderRealQuantityContent(this.positionCoordinate2, 'positionCoordinate2'));
        if (this.positionCoordinate3 !== undefined) {
            children.push(renderRealQuantityContent(this.positionCoordinate3, 'positionCoordinate3'));
        }
        if (this.link !== undefined) {
            children.push(textElement(DCC, 'link', 'dcc', this.link));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCPositionCoordinates {
        const sys   = childText(element, DCC, 'positionCoordinateSystem');
        const desc  = childElement(element, DCC, 'declaration');
        const c1El  = childElement(element, DCC, 'positionCoordinate1');
        const c2El  = childElement(element, DCC, 'positionCoordinate2');
        const c3El  = childElement(element, DCC, 'positionCoordinate3');

        if (sys === undefined || c1El === undefined || c2El === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:positionCoordinates requires system, coordinate1, and coordinate2.', element.location);
        }

        return new DCCPositionCoordinates({
            positionCoordinateSystem: sys,
            reference:                childText(element, DCC, 'reference'),
            declaration:              desc !== undefined ? DCCRichContent.parse(desc)     : undefined,
            positionCoordinate1:      parseRealQuantityContent(c1El),
            positionCoordinate2:      parseRealQuantityContent(c2El),
            positionCoordinate3:      c3El !== undefined ? parseRealQuantityContent(c3El) : undefined,
            link:                     childText(element, DCC, 'link'),
            ...readReferenceAttributes(element),
        });
    }

}

export type DCCLocationField =
    | { readonly kind: 'city';                readonly value: string }
    | { readonly kind: 'countryCode';         readonly value: string }
    | { readonly kind: 'postCode';            readonly value: string }
    | { readonly kind: 'postOfficeBox';       readonly value: string }
    | { readonly kind: 'state';               readonly value: string }
    | { readonly kind: 'street';              readonly value: string }
    | { readonly kind: 'streetNo';            readonly value: string }
    | { readonly kind: 'further';             readonly value: DCCRichContent }
    | { readonly kind: 'positionCoordinates'; readonly value: DCCPositionCoordinates };

export interface DCCLocationOptions {
    readonly street?:              string | undefined;
    readonly streetNo?:            string | undefined;
    readonly postCode?:            string | undefined;
    readonly postOfficeBox?:       string | undefined;
    readonly city?:                string | undefined;
    readonly state?:               string | undefined;
    readonly countryCode?:         string | undefined;
    readonly further?:             DCCRichContentInput | undefined;
    readonly positionCoordinates?: DCCPositionCoordinates | undefined;
    readonly fields?:              readonly DCCLocationField[] | undefined;
}

/**
 * Postal and/or geographic location (`dcc:locationType`).
 */
export class DCCLocation {

    readonly fields: readonly DCCLocationField[];

    constructor(options: DCCLocationOptions) {
        const list: DCCLocationField[] = [];
        if (options.fields !== undefined && options.fields.length > 0) {
            for (const f of options.fields) {
                if (f.kind === 'countryCode') {
                    assertISO3166(f.value, 'location.countryCode');
                } else if (f.kind !== 'further' && f.kind !== 'positionCoordinates') {
                    assertNotEmptyString(f.value, `location.${f.kind}`);
                }
                list.push(f);
            }
        } else {
            if (options.street !== undefined) {
                list.push({ kind: 'street', value: assertNotEmptyString(options.street, 'location.street') });
            }
            if (options.streetNo !== undefined) {
                list.push({ kind: 'streetNo', value: assertNotEmptyString(options.streetNo, 'location.streetNo') });
            }
            if (options.postCode !== undefined) {
                list.push({ kind: 'postCode', value: assertNotEmptyString(options.postCode, 'location.postCode') });
            }
            if (options.postOfficeBox !== undefined) {
                list.push({ kind: 'postOfficeBox', value: assertNotEmptyString(options.postOfficeBox, 'location.postOfficeBox') });
            }
            if (options.city !== undefined) {
                list.push({ kind: 'city', value: assertNotEmptyString(options.city, 'location.city') });
            }
            if (options.state !== undefined) {
                list.push({ kind: 'state', value: assertNotEmptyString(options.state, 'location.state') });
            }
            if (options.countryCode !== undefined) {
                list.push({ kind: 'countryCode', value: assertISO3166(options.countryCode, 'location.countryCode') });
            }
            if (options.further !== undefined) {
                list.push({ kind: 'further', value: DCCRichContent.of(options.further) });
            }
            if (options.positionCoordinates !== undefined) {
                list.push({ kind: 'positionCoordinates', value: options.positionCoordinates });
            }
        }

        if (list.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:locationType requires at least one location child element.');
        }

        this.fields = Object.freeze(list);
        Object.freeze(this);
    }

    get city(): string | undefined {
        const f = this.fields.find(x => x.kind === 'city');
        return f?.kind === 'city' ? f.value : undefined;
    }

    get countryCode(): string | undefined {
        const f = this.fields.find(x => x.kind === 'countryCode');
        return f?.kind === 'countryCode' ? f.value : undefined;
    }

    get postCode(): string | undefined {
        const f = this.fields.find(x => x.kind === 'postCode');
        return f?.kind === 'postCode' ? f.value : undefined;
    }

    get street(): string | undefined {
        const f = this.fields.find(x => x.kind === 'street');
        return f?.kind === 'street' ? f.value : undefined;
    }

    get streetNo(): string | undefined {
        const f = this.fields.find(x => x.kind === 'streetNo');
        return f?.kind === 'streetNo' ? f.value : undefined;
    }

    toXml(localName = 'location'): XmlElement {
        const children: XmlElement[] = [];
        for (const f of this.fields) {
            switch (f.kind) {
                case 'further':
                    children.push(f.value.toXml('further'));
                    break;
                case 'positionCoordinates':
                    children.push(f.value.toXml('positionCoordinates'));
                    break;
                default:
                    children.push(textElement(DCC, f.kind, 'dcc', f.value));
                    break;
            }
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), { children });
    }

    static parse(element: XmlElement): DCCLocation {
        const fields: DCCLocationField[] = [];
        for (const child of childElements(element, DCC)) {
            switch (child.name.localName) {
                case 'city':
                case 'countryCode':
                case 'postCode':
                case 'postOfficeBox':
                case 'state':
                case 'street':
                case 'streetNo':
                    fields.push({ kind: child.name.localName, value: elementText(child) });
                    break;
                case 'further':
                    fields.push({ kind: 'further', value: DCCRichContent.parse(child) });
                    break;
                case 'positionCoordinates':
                    fields.push({ kind: 'positionCoordinates', value: DCCPositionCoordinates.parse(child) });
                    break;
                default:
                    throw new DCCModelError('ERR_DCC_INVALID_ELEMENT', `Unexpected child '<dcc:${child.name.localName}>' in dcc:locationType.`, child.location);
            }
        }
        return new DCCLocation({ fields });
    }

}

export interface DCCContactOptions extends DCCReferenceAttributesInput {
    readonly name:             DCCTextInput;
    readonly eMail?:           string | undefined;
    readonly phone?:           string | undefined;
    readonly fax?:             string | undefined;
    readonly link?:            string | undefined;
    readonly location:         DCCLocation | DCCLocationOptions;
    readonly descriptionData?: DCCByteData | undefined;
}

/**
 * Contact block with mandatory location (`dcc:contactType`, used for `customer`, `calibrationLaboratory/contact`, `owner`, `respAuthority`).
 */
export class DCCContact {

    readonly name:            DCCText;
    readonly eMail:           string | undefined;
    readonly phone:           string | undefined;
    readonly fax:             string | undefined;
    readonly link:            string | undefined;
    readonly location:        DCCLocation;
    readonly descriptionData: DCCByteData | undefined;
    readonly id:              string | undefined;
    readonly refId:           readonly string[] | undefined;
    readonly refType:         readonly string[] | undefined;

    constructor(options: DCCContactOptions) {
        this.name            = DCCText.of(options.name);
        this.eMail           = options.eMail !== undefined ? assertNotEmptyString(options.eMail, 'contact.eMail') : undefined;
        this.phone           = options.phone !== undefined ? assertNotEmptyString(options.phone, 'contact.phone') : undefined;
        this.fax             = options.fax !== undefined   ? assertNotEmptyString(options.fax, 'contact.fax')     : undefined;
        this.link            = options.link;
        this.location        = options.location instanceof DCCLocation ? options.location : new DCCLocation(options.location);
        this.descriptionData = options.descriptionData;
        this.id              = options.id;
        this.refId           = normalizeRefTokens(options.refId, 'refId');
        this.refType         = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName: string): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.eMail !== undefined) {
            children.push(textElement(DCC, 'eMail', 'dcc', this.eMail));
        }
        if (this.phone !== undefined) {
            children.push(textElement(DCC, 'phone', 'dcc', this.phone));
        }
        if (this.fax !== undefined) {
            children.push(textElement(DCC, 'fax', 'dcc', this.fax));
        }
        if (this.link !== undefined) {
            children.push(textElement(DCC, 'link', 'dcc', this.link));
        }
        children.push(this.location.toXml('location'));
        if (this.descriptionData !== undefined) {
            children.push(this.descriptionData.toXml('descriptionData'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCContact {
        const nameEl = childElement(element, DCC, 'name');
        const locEl  = childElement(element, DCC, 'location');
        const descEl = childElement(element, DCC, 'descriptionData');
        if (nameEl === undefined || locEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:contactType requires name and location.', element.location);
        }
        return new DCCContact({
            name:            DCCText.parse(nameEl),
            eMail:           childText(element, DCC, 'eMail'),
            phone:           childText(element, DCC, 'phone'),
            fax:             childText(element, DCC, 'fax'),
            link:            childText(element, DCC, 'link'),
            location:        DCCLocation.parse(locEl),
            descriptionData: descEl !== undefined ? DCCByteData.parse(descEl) : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCContactNotStrictOptions extends DCCReferenceAttributesInput {
    readonly name:             DCCTextInput;
    readonly eMail?:           string | undefined;
    readonly phone?:           string | undefined;
    readonly fax?:             string | undefined;
    readonly link?:            string | undefined;
    readonly location?:        DCCLocation | DCCLocationOptions | undefined;
    readonly descriptionData?: DCCByteData | undefined;
}

/**
 * Contact block with optional location (`dcc:contactNotStrictType`, used for `manufacturer` and `respPerson/person`).
 */
export class DCCContactNotStrict {

    readonly name:            DCCText;
    readonly eMail:           string | undefined;
    readonly phone:           string | undefined;
    readonly fax:             string | undefined;
    readonly link:            string | undefined;
    readonly location:        DCCLocation | undefined;
    readonly descriptionData: DCCByteData | undefined;
    readonly id:              string | undefined;
    readonly refId:           readonly string[] | undefined;
    readonly refType:         readonly string[] | undefined;

    constructor(options: DCCContactNotStrictOptions) {
        this.name            = DCCText.of(options.name);
        this.eMail           = options.eMail !== undefined ? assertNotEmptyString(options.eMail, 'contact.eMail') : undefined;
        this.phone           = options.phone !== undefined ? assertNotEmptyString(options.phone, 'contact.phone') : undefined;
        this.fax             = options.fax !== undefined   ? assertNotEmptyString(options.fax, 'contact.fax')     : undefined;
        this.link            = options.link;
        this.location        = options.location === undefined
            ? undefined
            : (options.location instanceof DCCLocation ? options.location : new DCCLocation(options.location));
        this.descriptionData = options.descriptionData;
        this.id              = options.id;
        this.refId           = normalizeRefTokens(options.refId, 'refId');
        this.refType         = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName: string): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.eMail !== undefined) {
            children.push(textElement(DCC, 'eMail', 'dcc', this.eMail));
        }
        if (this.phone !== undefined) {
            children.push(textElement(DCC, 'phone', 'dcc', this.phone));
        }
        if (this.fax !== undefined) {
            children.push(textElement(DCC, 'fax', 'dcc', this.fax));
        }
        if (this.link !== undefined) {
            children.push(textElement(DCC, 'link', 'dcc', this.link));
        }
        if (this.location !== undefined) {
            children.push(this.location.toXml('location'));
        }
        if (this.descriptionData !== undefined) {
            children.push(this.descriptionData.toXml('descriptionData'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCContactNotStrict {
        const nameEl = childElement(element, DCC, 'name');
        const locEl  = childElement(element, DCC, 'location');
        const descEl = childElement(element, DCC, 'descriptionData');
        if (nameEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:contactNotStrictType requires name.', element.location);
        }
        return new DCCContactNotStrict({
            name:            DCCText.parse(nameEl),
            eMail:           childText(element, DCC, 'eMail'),
            phone:           childText(element, DCC, 'phone'),
            fax:             childText(element, DCC, 'fax'),
            link:            childText(element, DCC, 'link'),
            location:        locEl !== undefined  ? DCCLocation.parse(locEl)  : undefined,
            descriptionData: descEl !== undefined ? DCCByteData.parse(descEl) : undefined,
            ...readReferenceAttributes(element),
        });
    }

}
