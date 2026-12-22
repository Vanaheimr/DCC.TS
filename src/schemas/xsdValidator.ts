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

import { DCCValidationResult, type DCCValidationFinding } from './validationResult.js';
import { validCalendar } from './calendar.js';
import { DCCSchemaError } from '../errors.js';
import {
    XML_NAMESPACE_URI,
    attributeValue,
    childElements,
    elementText,
    formatClarkName,
    qname,
    resolveLexicalQName,
    type QName,
    type XmlDocument,
    type XmlElement,
    type XmlLocation,
} from '../xml/ast.js';
import { isValidNcName } from '../xml/parser.js';

export const XS_NAMESPACE_URI  = 'http://www.w3.org/2001/XMLSchema';
export const XSI_NAMESPACE_URI = 'http://www.w3.org/2001/XMLSchema-instance';

function clarkKey(ns: string, local: string): string {
    return ns.length > 0 ? `{${ns}}${local}` : local;
}

function clarkOf(name: QName): string {
    return clarkKey(name.namespaceUri, name.localName);
}

function collapseXmlWhitespace(value: string): string {
    return value.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '').replace(/[\t\n\r ]+/g, ' ');
}

function formatLoc(loc: XmlLocation | undefined, message: string): string {
    return loc !== undefined ? `Line ${loc.line}, Pos ${loc.column}: ${message}` : message;
}

// ---------------------------------------------------------------------------
// Compiled XSD Model
// ---------------------------------------------------------------------------

interface SimpleTypeFacets {
    readonly patterns:      readonly RegExp[];
    readonly patternTexts:  readonly string[];
    readonly enumerations:  readonly string[];
    readonly minLength?:    number | undefined;
    readonly minInclusive?: number | undefined;
    readonly maxInclusive?: number | undefined;
}

type CompiledSimpleType =
    | {
        readonly kind:         'builtin';
        readonly name:         string;
        readonly whiteSpace:   'preserve' | 'collapse';
    }
    | {
        readonly kind:         'restriction';
        readonly key?:         string | undefined;
        readonly baseTypeRef:  SimpleTypeRef;
        readonly facets:       SimpleTypeFacets;
    }
    | {
        readonly kind:         'list';
        readonly key?:         string | undefined;
        readonly itemTypeRef:  SimpleTypeRef;
        readonly facets:       SimpleTypeFacets;
    }
    | {
        readonly kind:           'union';
        readonly key?:           string | undefined;
        readonly memberTypeRefs: readonly SimpleTypeRef[];
        readonly facets:         SimpleTypeFacets;
    };

type SimpleTypeRef =
    | { readonly form: 'named';  readonly key: string }
    | { readonly form: 'inline'; readonly def: CompiledSimpleType };

interface CompiledAttributeUse {
    readonly name:          QName;
    readonly required:      boolean;
    readonly prohibited:    boolean;
    readonly simpleTypeRef: SimpleTypeRef;
}

interface CompiledAttributeGroup {
    readonly key:        string;
    readonly attributes: readonly CompiledAttributeUse[];
    readonly groupRefs:  readonly string[];
}

type TypeRef =
    | { readonly form: 'named';         readonly key: string }
    | { readonly form: 'inlineSimple';  readonly def: CompiledSimpleType }
    | { readonly form: 'inlineComplex'; readonly def: CompiledComplexType }
    | { readonly form: 'anyType' };

interface CompiledElementDecl {
    readonly name:               QName;
    readonly typeRef:            TypeRef;
    readonly abstract:           boolean;
    readonly substitutionGroup?: string | undefined;
    readonly deprecated:         boolean;
}

type WildcardNamespaceConstraint =
    | { readonly kind: 'any' }
    | { readonly kind: 'other'; readonly targetNamespace: string }
    | { readonly kind: 'set';   readonly namespaces: ReadonlySet<string> };

interface CompiledWildcard {
    readonly constraint:      WildcardNamespaceConstraint;
    readonly processContents: 'strict' | 'lax' | 'skip';
}

type CompiledParticle =
    | {
        readonly kind:      'element';
        readonly minOccurs: number;
        readonly maxOccurs: number | 'unbounded';
        readonly refKey?:   string | undefined;
        readonly localDecl?: CompiledElementDecl | undefined;
    }
    | {
        readonly kind:      'any';
        readonly minOccurs: number;
        readonly maxOccurs: number | 'unbounded';
        readonly wildcard:  CompiledWildcard;
    }
    | {
        readonly kind:      'groupRef';
        readonly minOccurs: number;
        readonly maxOccurs: number | 'unbounded';
        readonly groupKey:  string;
    }
    | {
        readonly kind:      'sequence' | 'choice';
        readonly minOccurs: number;
        readonly maxOccurs: number | 'unbounded';
        readonly particles: readonly CompiledParticle[];
    };

interface CompiledAllMember {
    readonly minOccurs: 0 | 1;
    readonly maxOccurs: 1;
    readonly refKey?:   string | undefined;
    readonly localDecl?: CompiledElementDecl | undefined;
}

type ComplexContentModel =
    | { readonly kind: 'empty' }
    | { readonly kind: 'simpleContent'; readonly baseSimpleRef: SimpleTypeRef }
    | { readonly kind: 'particle';      readonly particle: CompiledParticle; readonly mixed: boolean }
    | { readonly kind: 'all';           readonly members: readonly CompiledAllMember[]; readonly mixed: boolean };

interface CompiledComplexType {
    readonly key?:            string | undefined;
    readonly targetNamespace: string;
    readonly attributes:      readonly CompiledAttributeUse[];
    readonly attrGroupRefs:   readonly string[];
    readonly content:         ComplexContentModel;
}

interface CompiledModelGroup {
    readonly key:      string;
    readonly particle: CompiledParticle;
}

export interface XsdValidateOptions {
    /** Optional override allowing `"3.4.0"` in addition to `"3.4.0-rc.4"` on root `@schemaVersion`. */
    readonly allowFinalReleaseVersion?: boolean | undefined;
    /** Emit warnings when elements annotated as `[deprecated]` in the PTB XSDs are used (default: `false`). */
    readonly warnOnDeprecated?:         boolean | undefined;
}

/**
 * A compiled, immutable, offline set of W3C XSD 1.0 schemas.
 */
export class CompiledXsdSchemaSet {

    /** Target namespace URIs covered by this compiled schema set. */
    readonly namespaces:          ReadonlySet<string>;
    /** @internal */
    readonly globalElements:      ReadonlyMap<string, CompiledElementDecl>;
    /** @internal */
    readonly simpleTypes:         ReadonlyMap<string, CompiledSimpleType>;
    /** @internal */
    readonly complexTypes:        ReadonlyMap<string, CompiledComplexType>;
    /** @internal */
    readonly modelGroups:         ReadonlyMap<string, CompiledModelGroup>;
    /** @internal */
    readonly attributeGroups:     ReadonlyMap<string, CompiledAttributeGroup>;
    /** @internal */
    readonly substitutionMembers: ReadonlyMap<string, readonly CompiledElementDecl[]>;

    /** @internal */
    constructor(init: {
        readonly namespaces:          ReadonlySet<string>;
        readonly globalElements:      ReadonlyMap<string, CompiledElementDecl>;
        readonly simpleTypes:         ReadonlyMap<string, CompiledSimpleType>;
        readonly complexTypes:        ReadonlyMap<string, CompiledComplexType>;
        readonly modelGroups:         ReadonlyMap<string, CompiledModelGroup>;
        readonly attributeGroups:     ReadonlyMap<string, CompiledAttributeGroup>;
        readonly substitutionMembers: ReadonlyMap<string, readonly CompiledElementDecl[]>;
    }) {
        this.namespaces          = init.namespaces;
        this.globalElements      = init.globalElements;
        this.simpleTypes         = init.simpleTypes;
        this.complexTypes        = init.complexTypes;
        this.modelGroups         = init.modelGroups;
        this.attributeGroups     = init.attributeGroups;
        this.substitutionMembers = init.substitutionMembers;
        Object.freeze(this);
    }

    /** Whether this compiled schema set contains a schema targeting `namespaceUri`. */
    contains(namespaceUri: string): boolean {
        return this.namespaces.has(namespaceUri);
    }

}

// ---------------------------------------------------------------------------
// Built-in XSD 1.0 Atomic & List Primitives
// ---------------------------------------------------------------------------

const XS_DOUBLE_RE    = /^(?:[-+]?(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|INF)|NaN)$/;
const XS_INTEGER_RE   = /^[-+]?\d+$/;
const XS_NONNEG_RE    = /^(?:\+?\d+|-0+)$/;
const XS_POSINT_RE    = /^\+?0*[1-9]\d*$/;
const XS_DURATION_RE  = /^-?P(?=\d|T)(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?)?$/;
const XS_BASE64_RE    = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function buildBuiltInSimpleTypes(): Map<string, CompiledSimpleType> {
    const map = new Map<string, CompiledSimpleType>();
    const add = (local: string, whiteSpace: 'preserve' | 'collapse'): void => {
        map.set(clarkKey(XS_NAMESPACE_URI, local), Object.freeze({ kind: 'builtin', name: local, whiteSpace }));
    };
    add('string', 'preserve');
    add('anyURI', 'collapse');
    add('boolean', 'collapse');
    add('double', 'collapse');
    add('decimal', 'collapse');
    add('integer', 'collapse');
    add('nonNegativeInteger', 'collapse');
    add('positiveInteger', 'collapse');
    add('date', 'collapse');
    add('dateTime', 'collapse');
    add('duration', 'collapse');
    add('base64Binary', 'collapse');
    add('ID', 'collapse');
    add('IDREF', 'collapse');
    add('IDREFS', 'collapse');
    return map;
}

// ---------------------------------------------------------------------------
// Schema Compiler
// ---------------------------------------------------------------------------

function hasDeprecatedAnnotation(el: XmlElement): boolean {
    for (const ann of childElements(el, XS_NAMESPACE_URI, 'annotation')) {
        for (const doc of childElements(ann, XS_NAMESPACE_URI, 'documentation')) {
            const txt = elementText(doc).toLowerCase();
            if (txt.includes('[deprecated') || txt.includes('deprectated') || txt.includes('deprecated element')) {
                return true;
            }
        }
    }
    return false;
}

function parseOccurs(el: XmlElement): { readonly minOccurs: number; readonly maxOccurs: number | 'unbounded' } {
    const minAttr   = attributeValue(el, 'minOccurs');
    const maxAttr   = attributeValue(el, 'maxOccurs');
    const minOccurs = minAttr !== undefined ? Number.parseInt(minAttr, 10) : 1;
    const maxOccurs = maxAttr === undefined
        ? 1
        : (maxAttr === 'unbounded' ? 'unbounded' : Number.parseInt(maxAttr, 10));
    if (!Number.isInteger(minOccurs) || minOccurs < 0 ||
        (maxOccurs !== 'unbounded' && (!Number.isInteger(maxOccurs) || maxOccurs < minOccurs))) {
        throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Invalid minOccurs/maxOccurs on '${el.name.localName}'.`, el.location);
    }
    return { minOccurs, maxOccurs };
}

function resolveRequiredQName(el: XmlElement, attrName: string): QName {
    const raw = attributeValue(el, attrName);
    if (raw === undefined) {
        throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Missing required XSD attribute '${attrName}' on '${el.name.localName}'.`, el.location);
    }
    const resolved = resolveLexicalQName(el, raw, true);
    if (resolved === undefined) {
        throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Unable to resolve QName '${raw}' on '${el.name.localName}@${attrName}'.`, el.location);
    }
    return resolved;
}

function compileFacets(parentEl: XmlElement): SimpleTypeFacets {
    const patterns:     RegExp[] = [];
    const patternTexts: string[] = [];
    const enumerations: string[] = [];
    let minLength:      number | undefined;
    let minInclusive:   number | undefined;
    let maxInclusive:   number | undefined;

    for (const child of childElements(parentEl, XS_NAMESPACE_URI)) {
        const val = attributeValue(child, 'value');
        if (val === undefined) {
            continue;
        }
        switch (child.name.localName) {
            case 'pattern':
                patternTexts.push(val);
                patterns.push(new RegExp(`^(?:${val})$`, 'u'));
                break;
            case 'enumeration':
                enumerations.push(val);
                break;
            case 'minLength':
                minLength = Number.parseInt(val, 10);
                break;
            case 'minInclusive':
                minInclusive = Number(val);
                break;
            case 'maxInclusive':
                maxInclusive = Number(val);
                break;
            default:
                break;
        }
    }

    return Object.freeze({
        patterns:     Object.freeze(patterns),
        patternTexts: Object.freeze(patternTexts),
        enumerations: Object.freeze(enumerations),
        ...(minLength    !== undefined ? { minLength }    : {}),
        ...(minInclusive !== undefined ? { minInclusive } : {}),
        ...(maxInclusive !== undefined ? { maxInclusive } : {}),
    });
}

function compileSimpleTypeElement(stEl: XmlElement, key?: string): CompiledSimpleType {
    const restrictionEl = childElements(stEl, XS_NAMESPACE_URI, 'restriction')[0];
    if (restrictionEl !== undefined) {
        const facets = compileFacets(restrictionEl);
        let baseTypeRef: SimpleTypeRef;
        if (attributeValue(restrictionEl, 'base') !== undefined) {
            baseTypeRef = { form: 'named', key: clarkOf(resolveRequiredQName(restrictionEl, 'base')) };
        } else {
            const inlineBase = childElements(restrictionEl, XS_NAMESPACE_URI, 'simpleType')[0];
            if (inlineBase === undefined) {
                throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `xs:restriction must specify @base or inline xs:simpleType.`, restrictionEl.location);
            }
            baseTypeRef = { form: 'inline', def: compileSimpleTypeElement(inlineBase) };
        }
        return Object.freeze({
            kind: 'restriction',
            ...(key !== undefined ? { key } : {}),
            baseTypeRef,
            facets,
        });
    }

    const listEl = childElements(stEl, XS_NAMESPACE_URI, 'list')[0];
    if (listEl !== undefined) {
        const facets = compileFacets(stEl);
        let itemTypeRef: SimpleTypeRef;
        if (attributeValue(listEl, 'itemType') !== undefined) {
            itemTypeRef = { form: 'named', key: clarkOf(resolveRequiredQName(listEl, 'itemType')) };
        } else {
            const inlineItem = childElements(listEl, XS_NAMESPACE_URI, 'simpleType')[0];
            if (inlineItem === undefined) {
                throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `xs:list must specify @itemType or inline xs:simpleType.`, listEl.location);
            }
            itemTypeRef = { form: 'inline', def: compileSimpleTypeElement(inlineItem) };
        }
        return Object.freeze({
            kind: 'list',
            ...(key !== undefined ? { key } : {}),
            itemTypeRef,
            facets,
        });
    }

    const unionEl = childElements(stEl, XS_NAMESPACE_URI, 'union')[0];
    if (unionEl !== undefined) {
        const facets = compileFacets(stEl);
        const memberTypeRefs: SimpleTypeRef[] = [];
        const memberTypesAttr = attributeValue(unionEl, 'memberTypes');
        if (memberTypesAttr !== undefined) {
            for (const token of collapseXmlWhitespace(memberTypesAttr).split(' ')) {
                if (token.length === 0) {
                    continue;
                }
                const resolved = resolveLexicalQName(unionEl, token, true);
                if (resolved === undefined) {
                    throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Cannot resolve union memberType '${token}'.`, unionEl.location);
                }
                memberTypeRefs.push({ form: 'named', key: clarkOf(resolved) });
            }
        }
        for (const inlineMember of childElements(unionEl, XS_NAMESPACE_URI, 'simpleType')) {
            memberTypeRefs.push({ form: 'inline', def: compileSimpleTypeElement(inlineMember) });
        }
        return Object.freeze({
            kind:           'union',
            ...(key !== undefined ? { key } : {}),
            memberTypeRefs: Object.freeze(memberTypeRefs),
            facets,
        });
    }

    throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Unsupported xs:simpleType definition.`, stEl.location);
}

function compileAttributeDecls(
    containerEl: XmlElement,
    targetNamespace: string,
    attributeFormQualified: boolean,
): { readonly attributes: readonly CompiledAttributeUse[]; readonly attrGroupRefs: readonly string[] } {
    const attributes:    CompiledAttributeUse[] = [];
    const attrGroupRefs: string[]               = [];

    for (const child of childElements(containerEl, XS_NAMESPACE_URI)) {
        if (child.name.localName === 'attribute') {
            const nameAttr = attributeValue(child, 'name');
            if (nameAttr === undefined) {
                continue;
            }
            const use        = attributeValue(child, 'use') ?? 'optional';
            const required   = use === 'required';
            const prohibited = use === 'prohibited';
            const form       = attributeValue(child, 'form');
            const qualified  = form === 'qualified' || (form === undefined && attributeFormQualified);
            const attrQName  = qname(qualified ? targetNamespace : '', nameAttr, '');

            let simpleTypeRef: SimpleTypeRef;
            if (attributeValue(child, 'type') !== undefined) {
                simpleTypeRef = { form: 'named', key: clarkOf(resolveRequiredQName(child, 'type')) };
            } else {
                const inlineSt = childElements(child, XS_NAMESPACE_URI, 'simpleType')[0];
                simpleTypeRef = inlineSt !== undefined
                    ? { form: 'inline', def: compileSimpleTypeElement(inlineSt) }
                    : { form: 'named', key: clarkKey(XS_NAMESPACE_URI, 'string') };
            }
            attributes.push(Object.freeze({ name: attrQName, required, prohibited, simpleTypeRef }));
        } else if (child.name.localName === 'attributeGroup' && attributeValue(child, 'ref') !== undefined) {
            attrGroupRefs.push(clarkOf(resolveRequiredQName(child, 'ref')));
        }
    }

    return {
        attributes:    Object.freeze(attributes),
        attrGroupRefs: Object.freeze(attrGroupRefs),
    };
}

function compileElementDecl(
    elNode: XmlElement,
    targetNamespace: string,
    elementFormQualified: boolean,
    isGlobal: boolean,
): CompiledElementDecl {
    const nameAttr = attributeValue(elNode, 'name');
    if (nameAttr === undefined) {
        throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Expected @name on xs:element declaration.`, elNode.location);
    }
    const form      = attributeValue(elNode, 'form');
    const qualified = isGlobal || form === 'qualified' || (form === undefined && elementFormQualified);
    const elemName  = qname(qualified ? targetNamespace : '', nameAttr, '');
    const abstract  = attributeValue(elNode, 'abstract') === 'true' || attributeValue(elNode, 'abstract') === '1';

    let substitutionGroup: string | undefined;
    if (attributeValue(elNode, 'substitutionGroup') !== undefined) {
        substitutionGroup = clarkOf(resolveRequiredQName(elNode, 'substitutionGroup'));
    }

    let typeRef: TypeRef;
    if (attributeValue(elNode, 'type') !== undefined) {
        const typeQName = resolveRequiredQName(elNode, 'type');
        if (typeQName.namespaceUri === XS_NAMESPACE_URI && typeQName.localName === 'anyType') {
            typeRef = { form: 'anyType' };
        } else {
            typeRef = { form: 'named', key: clarkOf(typeQName) };
        }
    } else {
        const inlineCt = childElements(elNode, XS_NAMESPACE_URI, 'complexType')[0];
        const inlineSt = childElements(elNode, XS_NAMESPACE_URI, 'simpleType')[0];
        if (inlineCt !== undefined) {
            typeRef = { form: 'inlineComplex', def: compileComplexTypeElement(inlineCt, targetNamespace, elementFormQualified, false) };
        } else if (inlineSt !== undefined) {
            typeRef = { form: 'inlineSimple', def: compileSimpleTypeElement(inlineSt) };
        } else {
            typeRef = { form: 'anyType' };
        }
    }

    return Object.freeze({
        name: elemName,
        typeRef,
        abstract,
        ...(substitutionGroup !== undefined ? { substitutionGroup } : {}),
        deprecated: hasDeprecatedAnnotation(elNode),
    });
}

function compileWildcard(anyEl: XmlElement, targetNamespace: string): CompiledWildcard {
    const nsAttr = (attributeValue(anyEl, 'namespace') ?? '##any').trim();
    let constraint: WildcardNamespaceConstraint;
    if (nsAttr === '##any') {
        constraint = { kind: 'any' };
    } else if (nsAttr === '##other') {
        constraint = { kind: 'other', targetNamespace };
    } else {
        const set = new Set<string>();
        for (const token of collapseXmlWhitespace(nsAttr).split(' ')) {
            if (token === '##targetNamespace') {
                set.add(targetNamespace);
            } else if (token === '##local') {
                set.add('');
            } else if (token.length > 0) {
                set.add(token);
            }
        }
        constraint = { kind: 'set', namespaces: set };
    }

    const pcAttr = attributeValue(anyEl, 'processContents') ?? 'strict';
    const processContents: 'strict' | 'lax' | 'skip' =
        pcAttr === 'lax' || pcAttr === 'skip' ? pcAttr : 'strict';

    return Object.freeze({ constraint, processContents });
}

function compileParticle(
    pEl: XmlElement,
    targetNamespace: string,
    elementFormQualified: boolean,
): CompiledParticle {
    const { minOccurs, maxOccurs } = parseOccurs(pEl);

    switch (pEl.name.localName) {
        case 'element': {
            if (attributeValue(pEl, 'ref') !== undefined) {
                return Object.freeze({
                    kind: 'element',
                    minOccurs,
                    maxOccurs,
                    refKey: clarkOf(resolveRequiredQName(pEl, 'ref')),
                });
            }
            return Object.freeze({
                kind:      'element',
                minOccurs,
                maxOccurs,
                localDecl: compileElementDecl(pEl, targetNamespace, elementFormQualified, false),
            });
        }

        case 'any':
            return Object.freeze({
                kind:     'any',
                minOccurs,
                maxOccurs,
                wildcard: compileWildcard(pEl, targetNamespace),
            });

        case 'group':
            return Object.freeze({
                kind:     'groupRef',
                minOccurs,
                maxOccurs,
                groupKey: clarkOf(resolveRequiredQName(pEl, 'ref')),
            });

        case 'sequence':
        case 'choice': {
            const particles: CompiledParticle[] = [];
            for (const child of childElements(pEl, XS_NAMESPACE_URI)) {
                if (child.name.localName === 'annotation') {
                    continue;
                }
                particles.push(compileParticle(child, targetNamespace, elementFormQualified));
            }
            return Object.freeze({
                kind:      pEl.name.localName,
                minOccurs,
                maxOccurs,
                particles: Object.freeze(particles),
            });
        }

        default:
            throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Unsupported XSD particle '${pEl.name.localName}'.`, pEl.location);
    }
}

function compileComplexTypeElement(
    ctEl: XmlElement,
    targetNamespace: string,
    elementFormQualified: boolean,
    attributeFormQualified: boolean,
    key?: string,
): CompiledComplexType {
    const mixed = attributeValue(ctEl, 'mixed') === 'true' || attributeValue(ctEl, 'mixed') === '1';

    const simpleContentEl = childElements(ctEl, XS_NAMESPACE_URI, 'simpleContent')[0];
    if (simpleContentEl !== undefined) {
        const extEl = childElements(simpleContentEl, XS_NAMESPACE_URI, 'extension')[0];
        if (extEl === undefined) {
            throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Unsupported xs:simpleContent without xs:extension.`, simpleContentEl.location);
        }
        const baseKey = clarkOf(resolveRequiredQName(extEl, 'base'));
        const { attributes, attrGroupRefs } = compileAttributeDecls(extEl, targetNamespace, attributeFormQualified);
        return Object.freeze({
            ...(key !== undefined ? { key } : {}),
            targetNamespace,
            attributes,
            attrGroupRefs,
            content: Object.freeze({
                kind:          'simpleContent' as const,
                baseSimpleRef: { form: 'named' as const, key: baseKey },
            }),
        });
    }

    const { attributes, attrGroupRefs } = compileAttributeDecls(ctEl, targetNamespace, attributeFormQualified);

    const allEl = childElements(ctEl, XS_NAMESPACE_URI, 'all')[0];
    if (allEl !== undefined) {
        const members: CompiledAllMember[] = [];
        for (const memberEl of childElements(allEl, XS_NAMESPACE_URI, 'element')) {
            const { minOccurs } = parseOccurs(memberEl);
            const min01: 0 | 1  = minOccurs === 0 ? 0 : 1;
            if (attributeValue(memberEl, 'ref') !== undefined) {
                members.push(Object.freeze({
                    minOccurs: min01,
                    maxOccurs: 1,
                    refKey:    clarkOf(resolveRequiredQName(memberEl, 'ref')),
                }));
            } else {
                members.push(Object.freeze({
                    minOccurs: min01,
                    maxOccurs: 1,
                    localDecl: compileElementDecl(memberEl, targetNamespace, elementFormQualified, false),
                }));
            }
        }
        return Object.freeze({
            ...(key !== undefined ? { key } : {}),
            targetNamespace,
            attributes,
            attrGroupRefs,
            content: Object.freeze({ kind: 'all', members: Object.freeze(members), mixed }),
        });
    }

    for (const child of childElements(ctEl, XS_NAMESPACE_URI)) {
        if (child.name.localName === 'sequence' || child.name.localName === 'choice' || child.name.localName === 'group') {
            return Object.freeze({
                ...(key !== undefined ? { key } : {}),
                targetNamespace,
                attributes,
                attrGroupRefs,
                content: Object.freeze({
                    kind:     'particle',
                    particle: compileParticle(child, targetNamespace, elementFormQualified),
                    mixed,
                }),
            });
        }
    }

    return Object.freeze({
        ...(key !== undefined ? { key } : {}),
        targetNamespace,
        attributes,
        attrGroupRefs,
        content: mixed
            ? Object.freeze({
                kind:     'particle',
                particle: Object.freeze({ kind: 'sequence', minOccurs: 1, maxOccurs: 1, particles: [] }),
                mixed:    true,
            })
            : Object.freeze({ kind: 'empty' }),
    });
}

/**
 * Compiles one or more parsed XSD schema {@link XmlDocument}s into an offline {@link CompiledXsdSchemaSet}.
 */
export function compileXsdSchemaSet(schemaDocuments: readonly XmlDocument[]): CompiledXsdSchemaSet {
    const namespaces      = new Set<string>();
    const globalElements  = new Map<string, CompiledElementDecl>();
    const simpleTypes     = buildBuiltInSimpleTypes();
    const complexTypes    = new Map<string, CompiledComplexType>();
    const modelGroups     = new Map<string, CompiledModelGroup>();
    const attributeGroups = new Map<string, CompiledAttributeGroup>();

    for (const doc of schemaDocuments) {
        const root = doc.root;
        if (root.name.namespaceUri !== XS_NAMESPACE_URI || root.name.localName !== 'schema') {
            throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Expected xs:schema root element, found '${formatClarkName(root.name)}'.`, root.location);
        }

        const targetNamespace        = attributeValue(root, 'targetNamespace') ?? '';
        const elementFormQualified   = attributeValue(root, 'elementFormDefault') === 'qualified';
        const attributeFormQualified = attributeValue(root, 'attributeFormDefault') === 'qualified';

        if (targetNamespace.length > 0) {
            namespaces.add(targetNamespace);
        }

        for (const top of childElements(root, XS_NAMESPACE_URI)) {
            switch (top.name.localName) {
                case 'annotation':
                case 'import':
                    break;

                case 'simpleType': {
                    const name = attributeValue(top, 'name');
                    if (name !== undefined) {
                        const key = clarkKey(targetNamespace, name);
                        simpleTypes.set(key, compileSimpleTypeElement(top, key));
                    }
                    break;
                }

                case 'complexType': {
                    const name = attributeValue(top, 'name');
                    if (name !== undefined) {
                        const key = clarkKey(targetNamespace, name);
                        complexTypes.set(
                            key,
                            compileComplexTypeElement(top, targetNamespace, elementFormQualified, attributeFormQualified, key),
                        );
                    }
                    break;
                }

                case 'element': {
                    const decl = compileElementDecl(top, targetNamespace, elementFormQualified, true);
                    globalElements.set(clarkOf(decl.name), decl);
                    break;
                }

                case 'group': {
                    const name = attributeValue(top, 'name');
                    if (name !== undefined) {
                        const key = clarkKey(targetNamespace, name);
                        const body = childElements(top, XS_NAMESPACE_URI).find(
                            c => c.name.localName === 'sequence' || c.name.localName === 'choice',
                        );
                        if (body === undefined) {
                            throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Model group '${key}' has no sequence or choice.`, top.location);
                        }
                        modelGroups.set(key, Object.freeze({
                            key,
                            particle: compileParticle(body, targetNamespace, elementFormQualified),
                        }));
                    }
                    break;
                }

                case 'attributeGroup': {
                    const name = attributeValue(top, 'name');
                    if (name !== undefined) {
                        const key = clarkKey(targetNamespace, name);
                        const { attributes, attrGroupRefs } = compileAttributeDecls(top, targetNamespace, attributeFormQualified);
                        attributeGroups.set(key, Object.freeze({
                            key,
                            attributes,
                            groupRefs: attrGroupRefs,
                        }));
                    }
                    break;
                }

                default:
                    throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Unsupported top-level XSD declaration 'xs:${top.name.localName}'.`, top.location);
            }
        }
    }

    // Build transitive substitutionGroup membership table
    const directSubMembers = new Map<string, CompiledElementDecl[]>();
    for (const decl of globalElements.values()) {
        if (decl.substitutionGroup !== undefined) {
            let list = directSubMembers.get(decl.substitutionGroup);
            if (list === undefined) {
                list = [];
                directSubMembers.set(decl.substitutionGroup, list);
            }
            list.push(decl);
        }
    }

    const substitutionMembers = new Map<string, readonly CompiledElementDecl[]>();
    const collectSubs = (headKey: string): CompiledElementDecl[] => {
        const result: CompiledElementDecl[] = [];
        const head = globalElements.get(headKey);
        if (head !== undefined && !head.abstract) {
            result.push(head);
        }
        for (const sub of directSubMembers.get(headKey) ?? []) {
            if (!sub.abstract) {
                result.push(sub);
            }
            for (const nested of directSubMembers.get(clarkOf(sub.name)) ?? []) {
                result.push(...collectSubs(clarkOf(nested.name)));
            }
        }
        return result;
    };

    for (const key of globalElements.keys()) {
        if (directSubMembers.has(key)) {
            substitutionMembers.set(key, Object.freeze(collectSubs(key)));
        }
    }

    return new CompiledXsdSchemaSet({
        namespaces,
        globalElements,
        simpleTypes,
        complexTypes,
        modelGroups,
        attributeGroups,
        substitutionMembers,
    });
}

// ---------------------------------------------------------------------------
// Instance Validation Engine
// ---------------------------------------------------------------------------

interface ValidationContext {
    readonly schemaSet:  CompiledXsdSchemaSet;
    readonly options:    XsdValidateOptions;
    readonly path:       string;
    readonly findings:   DCCValidationFinding[];
    readonly seenIds:    Map<string, XmlLocation | undefined>;
    readonly idRefs:     { readonly id: string; readonly path: string; readonly location: XmlLocation | undefined }[];
}

function expandedName(name: QName): string {
    return `Q{${name.namespaceUri}}${name.localName}`;
}

function attributeContext(ctx: ValidationContext, name: QName): ValidationContext {
    return { ...ctx, path: ctx.path + '/@' + expandedName(name) };
}

function childPath(ctx: ValidationContext, child: XmlElement, positions: Map<string, number>): string {
    const name = expandedName(child.name);
    const index = (positions.get(name) ?? 0) + 1;
    positions.set(name, index);
    return `${ctx.path}/${name}[${index}]`;
}

function childContext(ctx: ValidationContext, child: XmlElement, positions: Map<string, number>): ValidationContext {
    return { ...ctx, path: childPath(ctx, child, positions) };
}

function firstChildContext(ctx: ValidationContext, children: readonly XmlElement[]): ValidationContext {
    return children[0] ? childContext(ctx, children[0], new Map()) : ctx;
}

function typeLabel(st: CompiledSimpleType): string {
    return st.kind === 'builtin' ? 'xs:' + st.name : st.key ?? st.kind;
}

function report(ctx: ValidationContext, code: string, location: XmlLocation | undefined, message: string,
                details?: Pick<DCCValidationFinding, 'path' | 'expected' | 'actual'>): void {
    ctx.findings.push({
        source: 'XSD', code, severity: code === 'XSD_DEPRECATED' ? 'warning' : 'error',
        path: ctx.path, ...location, ...details, message: formatLoc(location, message),
    });
}

function resolveSimpleType(schemaSet: CompiledXsdSchemaSet, ref: SimpleTypeRef): CompiledSimpleType {
    if (ref.form === 'inline') {
        return ref.def;
    }
    const found = schemaSet.simpleTypes.get(ref.key);
    if (found === undefined) {
        throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Referenced XSD simpleType '${ref.key}' was not found.`);
    }
    return found;
}

function getWhiteSpaceFacet(schemaSet: CompiledXsdSchemaSet, st: CompiledSimpleType): 'preserve' | 'collapse' {
    switch (st.kind) {
        case 'builtin':
            return st.whiteSpace;
        case 'list':
            return 'collapse';
        case 'restriction':
            return getWhiteSpaceFacet(schemaSet, resolveSimpleType(schemaSet, st.baseTypeRef));
        case 'union':
            return 'collapse';
    }
}

function validateSimpleValue(
    ctx: ValidationContext,
    st: CompiledSimpleType,
    rawLexical: string,
    loc: XmlLocation | undefined,
    recordIds: boolean,
): string | undefined {
    const ws        = getWhiteSpaceFacet(ctx.schemaSet, st);
    const effective = ws === 'collapse' ? collapseXmlWhitespace(rawLexical) : rawLexical;

    switch (st.kind) {
        case 'builtin': {
            switch (st.name) {
                case 'string':
                    return undefined;

                case 'anyURI':
                    return undefined;

                case 'boolean':
                    return effective === 'true' || effective === 'false' || effective === '1' || effective === '0'
                        ? undefined
                        : `'${rawLexical}' is not a valid xs:boolean.`;

                case 'double':
                case 'decimal':
                    if (!XS_DOUBLE_RE.test(effective)) {
                        return `'${rawLexical}' is not a valid xs:${st.name}.`;
                    }
                    if (st.name === 'decimal' && (/[eE]/.test(effective) || effective === 'NaN' || effective.endsWith('INF'))) {
                        return `'${rawLexical}' is not a valid xs:decimal.`;
                    }
                    return undefined;

                case 'integer':
                    return XS_INTEGER_RE.test(effective) ? undefined : `'${rawLexical}' is not a valid xs:integer.`;

                case 'nonNegativeInteger':
                    return XS_NONNEG_RE.test(effective) ? undefined : `'${rawLexical}' is not a valid xs:nonNegativeInteger.`;

                case 'positiveInteger':
                    return XS_POSINT_RE.test(effective) ? undefined : `'${rawLexical}' is not a valid xs:positiveInteger.`;

                case 'date':
                case 'dateTime':
                    return validCalendar(effective, st.name) ? undefined : `'${rawLexical}' is not a valid xs:${st.name}.`;

                case 'duration':
                    return XS_DURATION_RE.test(effective) ? undefined : `'${rawLexical}' is not a valid xs:duration.`;

                case 'base64Binary': {
                    const stripped = effective.replace(/ /g, '');
                    return XS_BASE64_RE.test(stripped) ? undefined : `Invalid xs:base64Binary value.`;
                }

                case 'ID': {
                    if (!isValidNcName(effective)) {
                        return `'${rawLexical}' is not a valid xs:ID (NCName).`;
                    }
                    if (recordIds) {
                        if (ctx.seenIds.has(effective)) {
                            return `Duplicate xs:ID '${effective}'.`;
                        }
                        ctx.seenIds.set(effective, loc);
                    }
                    return undefined;
                }

                case 'IDREF': {
                    if (!isValidNcName(effective)) {
                        return `'${rawLexical}' is not a valid xs:IDREF (NCName).`;
                    }
                    if (recordIds) {
                        ctx.idRefs.push({ id: effective, location: loc, path: ctx.path });
                    }
                    return undefined;
                }

                case 'IDREFS': {
                    if (effective.length === 0) {
                        return `xs:IDREFS must contain at least one ID reference.`;
                    }
                    const tokens = effective.split(' ');
                    for (const token of tokens) {
                        if (!isValidNcName(token)) {
                            return `'${token}' in xs:IDREFS is not a valid NCName.`;
                        }
                        if (recordIds) {
                            ctx.idRefs.push({ id: token, location: loc, path: ctx.path });
                        }
                    }
                    return undefined;
                }

                default:
                    return undefined;
            }
        }

        case 'restriction': {
            const baseType = resolveSimpleType(ctx.schemaSet, st.baseTypeRef);
            const baseErr  = validateSimpleValue(ctx, baseType, effective, loc, recordIds);
            if (baseErr !== undefined) {
                return baseErr;
            }
            return checkFacets(ctx, st.facets, baseType, effective);
        }

        case 'list': {
            const itemType = resolveSimpleType(ctx.schemaSet, st.itemTypeRef);
            const tokens   = effective.length === 0 ? [] : effective.split(' ');
            if (st.facets.minLength !== undefined && tokens.length < st.facets.minLength) {
                return `List has ${tokens.length} item(s), minimum required is ${st.facets.minLength}.`;
            }
            for (const pattern of st.facets.patterns) {
                if (!pattern.test(effective)) {
                    return `Value '${effective}' does not match required XSD list pattern.`;
                }
            }
            if (st.facets.enumerations.length > 0 && !st.facets.enumerations.includes(effective)) {
                return `Value '${effective}' is not one of [${st.facets.enumerations.join(', ')}].`;
            }
            for (const token of tokens) {
                const itemErr = validateSimpleValue(ctx, itemType, token, loc, recordIds);
                if (itemErr !== undefined) {
                    return itemErr;
                }
            }
            return undefined;
        }

        case 'union': {
            for (const pattern of st.facets.patterns) {
                if (!pattern.test(effective)) {
                    return `Value '${effective}' does not match union pattern.`;
                }
            }
            for (const memberRef of st.memberTypeRefs) {
                const memberType = resolveSimpleType(ctx.schemaSet, memberRef);
                // Probe without mutating seenIds first
                if (validateSimpleValue(ctx, memberType, effective, loc, false) === undefined) {
                    if (recordIds) {
                        validateSimpleValue(ctx, memberType, effective, loc, true);
                    }
                    return undefined;
                }
            }
            return `Value '${rawLexical}' does not match any member type of XSD union.`;
        }
    }
}

function isListDerived(schemaSet: CompiledXsdSchemaSet, st: CompiledSimpleType): boolean {
    if (st.kind === 'list') {
        return true;
    }
    if (st.kind === 'builtin' && st.name === 'IDREFS') {
        return true;
    }
    if (st.kind === 'restriction') {
        return isListDerived(schemaSet, resolveSimpleType(schemaSet, st.baseTypeRef));
    }
    return false;
}

function checkFacets(
    ctx: ValidationContext,
    facets: SimpleTypeFacets,
    baseType: CompiledSimpleType,
    effective: string,
): string | undefined {
    if (facets.patterns.length > 0) {
        // In XSD 1.0, multiple <xs:pattern> elements inside a single <xs:restriction> form a disjunction (OR).
        const matched = facets.patterns.some(re => re.test(effective));
        if (!matched) {
            return `Value '${effective}' does not match pattern '${facets.patternTexts.join(' | ')}'.`;
        }
    }

    if (facets.enumerations.length > 0 && !facets.enumerations.includes(effective)) {
        return `Value '${effective}' is not in enumeration [${facets.enumerations.join(', ')}].`;
    }

    if (facets.minLength !== undefined) {
        const len = isListDerived(ctx.schemaSet, baseType)
            ? (effective.length === 0 ? 0 : effective.split(' ').length)
            : effective.length;
        if (len < facets.minLength) {
            return `Length ${len} of '${effective}' is less than minLength ${facets.minLength}.`;
        }
    }

    if (facets.minInclusive !== undefined || facets.maxInclusive !== undefined) {
        const num = effective === 'INF'
            ? Number.POSITIVE_INFINITY
            : (effective === '-INF' ? Number.NEGATIVE_INFINITY : Number(effective));
        if (Number.isNaN(num)) {
            return `Value '${effective}' violates numeric range bounds.`;
        }
        if (facets.minInclusive !== undefined && num < facets.minInclusive) {
            return `Value '${effective}' is less than minInclusive ${facets.minInclusive}.`;
        }
        if (facets.maxInclusive !== undefined && num > facets.maxInclusive) {
            return `Value '${effective}' exceeds maxInclusive ${facets.maxInclusive}.`;
        }
    }

    return undefined;
}

function collectAllowedAttributes(schemaSet: CompiledXsdSchemaSet, ct: CompiledComplexType): Map<string, CompiledAttributeUse> {
    const result = new Map<string, CompiledAttributeUse>();
    const visitGroup = (groupKey: string): void => {
        const group = schemaSet.attributeGroups.get(groupKey);
        if (group === undefined) {
            throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Referenced attributeGroup '${groupKey}' was not found.`);
        }
        for (const attr of group.attributes) {
            result.set(clarkOf(attr.name), attr);
        }
        for (const nestedRef of group.groupRefs) {
            visitGroup(nestedRef);
        }
    };

    for (const groupRef of ct.attrGroupRefs) {
        visitGroup(groupRef);
    }
    for (const attr of ct.attributes) {
        result.set(clarkOf(attr.name), attr);
    }
    return result;
}

function matchesWildcard(el: XmlElement, wildcard: CompiledWildcard): boolean {
    const ns = el.name.namespaceUri;
    switch (wildcard.constraint.kind) {
        case 'any':
            return true;
        case 'other':
            return ns.length > 0 && ns !== wildcard.constraint.targetNamespace;
        case 'set':
            return wildcard.constraint.namespaces.has(ns);
    }
}

function resolveCandidateElementDecls(
    schemaSet: CompiledXsdSchemaSet,
    refKey: string | undefined,
    localDecl: CompiledElementDecl | undefined,
): readonly CompiledElementDecl[] {
    if (localDecl !== undefined) {
        return localDecl.abstract ? [] : [localDecl];
    }
    if (refKey === undefined) {
        return [];
    }
    const subs = schemaSet.substitutionMembers.get(refKey);
    if (subs !== undefined) {
        return subs;
    }
    const globalDecl = schemaSet.globalElements.get(refKey);
    if (globalDecl === undefined) {
        throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Referenced global XSD element '${refKey}' was not found.`);
    }
    return globalDecl.abstract ? [] : [globalDecl];
}

interface ChildMatchBinding {
    readonly decl?:     CompiledElementDecl | undefined;
    readonly wildcard?: CompiledWildcard | undefined;
}

function matchParticleOnce(
    schemaSet: CompiledXsdSchemaSet,
    particle: CompiledParticle,
    startPos: number,
    children: readonly XmlElement[],
    bindingsByChildIndex: Map<number, ChildMatchBinding>,
): Set<number> {
    switch (particle.kind) {
        case 'element': {
            if (startPos >= children.length) {
                return new Set();
            }
            const child      = children[startPos];
            const candidates = resolveCandidateElementDecls(schemaSet, particle.refKey, particle.localDecl);
            for (const cand of candidates) {
                if (cand.name.namespaceUri === child?.name.namespaceUri &&
                    cand.name.localName === child.name.localName) {
                    bindingsByChildIndex.set(startPos, { decl: cand });
                    return new Set([startPos + 1]);
                }
            }
            return new Set();
        }

        case 'any': {
            if (startPos >= children.length) {
                return new Set();
            }
            const child = children[startPos];
            if (child !== undefined && matchesWildcard(child, particle.wildcard)) {
                if (!bindingsByChildIndex.has(startPos)) {
                    bindingsByChildIndex.set(startPos, { wildcard: particle.wildcard });
                }
                return new Set([startPos + 1]);
            }
            return new Set();
        }

        case 'groupRef': {
            const group = schemaSet.modelGroups.get(particle.groupKey);
            if (group === undefined) {
                throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Referenced XSD model group '${particle.groupKey}' was not found.`);
            }
            return matchParticle(schemaSet, group.particle, new Set([startPos]), children, bindingsByChildIndex);
        }

        case 'sequence': {
            let current = new Set([startPos]);
            for (const sub of particle.particles) {
                current = matchParticle(schemaSet, sub, current, children, bindingsByChildIndex);
                if (current.size === 0) {
                    break;
                }
            }
            return current;
        }

        case 'choice': {
            const union = new Set<number>();
            for (const branch of particle.particles) {
                const branchOut = matchParticle(schemaSet, branch, new Set([startPos]), children, bindingsByChildIndex);
                for (const p of branchOut) {
                    union.add(p);
                }
            }
            return union;
        }
    }
}

function matchParticle(
    schemaSet: CompiledXsdSchemaSet,
    particle: CompiledParticle,
    startPositions: ReadonlySet<number>,
    children: readonly XmlElement[],
    bindingsByChildIndex: Map<number, ChildMatchBinding>,
): Set<number> {
    if (startPositions.size === 0 || particle.maxOccurs === 0) {
        return particle.minOccurs === 0 ? new Set(startPositions) : new Set();
    }

    let current = new Set(startPositions);

    // 1. Satisfy mandatory minOccurs iterations
    for (let i = 0; i < particle.minOccurs; i++) {
        const next = new Set<number>();
        for (const pos of current) {
            for (const p of matchParticleOnce(schemaSet, particle, pos, children, bindingsByChildIndex)) {
                next.add(p);
            }
        }
        if (next.size === 0) {
            return new Set();
        }
        current = next;
    }

    const result = new Set(current);

    // 2. Satisfy optional extra occurrences up to maxOccurs without cycling on empty matches
    if (particle.maxOccurs === 'unbounded') {
        let frontier = current;
        while (frontier.size > 0) {
            const newlyDiscovered = new Set<number>();
            for (const pos of frontier) {
                for (const p of matchParticleOnce(schemaSet, particle, pos, children, bindingsByChildIndex)) {
                    if (!result.has(p)) {
                        result.add(p);
                        newlyDiscovered.add(p);
                    }
                }
            }
            frontier = newlyDiscovered;
        }
    } else {
        const extra = particle.maxOccurs - particle.minOccurs;
        let frontier = current;
        for (let step = 0; step < extra && frontier.size > 0; step++) {
            const nextFrontier = new Set<number>();
            for (const pos of frontier) {
                for (const p of matchParticleOnce(schemaSet, particle, pos, children, bindingsByChildIndex)) {
                    result.add(p);
                    if (p > pos) {
                        nextFrontier.add(p);
                    }
                }
            }
            frontier = nextFrontier;
        }
    }

    return result;
}

function validateElementAgainstDecl(ctx: ValidationContext, element: XmlElement, decl: CompiledElementDecl): void {
    if (decl.deprecated && ctx.options.warnOnDeprecated === true) {
        report(ctx, 'XSD_DEPRECATED', element.location,
               `Element '${formatClarkName(element.name)}' is marked as deprecated in the XSD schema.`);
    }

    const typeRef = decl.typeRef;
    if (typeRef.form === 'anyType') {
        return;
    }

    if (typeRef.form === 'inlineSimple') {
        validateElementWithSimpleType(ctx, element, typeRef.def);
        return;
    }

    if (typeRef.form === 'inlineComplex') {
        validateElementWithComplexType(ctx, element, typeRef.def);
        return;
    }

    const simple = ctx.schemaSet.simpleTypes.get(typeRef.key);
    if (simple !== undefined) {
        validateElementWithSimpleType(ctx, element, simple);
        return;
    }

    const complex = ctx.schemaSet.complexTypes.get(typeRef.key);
    if (complex !== undefined) {
        validateElementWithComplexType(ctx, element, complex);
        return;
    }

    throw new DCCSchemaError('ERR_SCHEMA_COMPILE', `Referenced XSD type '${typeRef.key}' was not found.`);
}

function validateIntrinsicAttributes(ctx: ValidationContext, element: XmlElement): Set<string> {
    const handled = new Set<string>();
    for (const attr of element.attributes) {
        if (attr.name.namespaceUri === XML_NAMESPACE_URI) {
            handled.add(clarkOf(attr.name));
        } else if (attr.name.namespaceUri === XSI_NAMESPACE_URI) {
            handled.add(clarkOf(attr.name));
            if (attr.name.localName === 'schemaLocation') {
                const tokens = collapseXmlWhitespace(attr.value).split(' ').filter(t => t.length > 0);
                if (tokens.length % 2 !== 0) {
                    report(attributeContext(ctx, attr.name), 'XSD_SCHEMA_LOCATION', attr.location,
                           `xsi:schemaLocation must contain pairs of namespace URI and schema URI.`,
                           { actual: attr.value });
                }
            } else if (attr.name.localName === 'nil' && (attr.value.trim() === 'true' || attr.value.trim() === '1')) {
                report(attributeContext(ctx, attr.name), 'XSD_NOT_NILLABLE', attr.location,
                       `Element '${formatClarkName(element.name)}' is not nillable.`,
                       { actual: attr.value });
            } else if (attr.name.localName !== 'noNamespaceSchemaLocation' && attr.name.localName !== 'type' && attr.name.localName !== 'nil') {
                report(attributeContext(ctx, attr.name), 'XSD_UNSUPPORTED_XSI_ATTRIBUTE', attr.location,
                       `Unsupported XMLSchema-instance attribute 'xsi:${attr.name.localName}'.`);
            }
        }
    }
    return handled;
}

function validateElementWithSimpleType(ctx: ValidationContext, element: XmlElement, st: CompiledSimpleType): void {
    const intrinsic = validateIntrinsicAttributes(ctx, element);
    for (const attr of element.attributes) {
        if (!intrinsic.has(clarkOf(attr.name))) {
            report(attributeContext(ctx, attr.name), 'XSD_UNEXPECTED_ATTRIBUTE', attr.location ?? element.location,
                   `Attribute '${formatClarkName(attr.name)}' is not allowed on simple element '${formatClarkName(element.name)}'.`);
        }
    }

    const childEls = childElements(element);
    if (childEls.length > 0) {
        report(firstChildContext(ctx, childEls), 'XSD_UNEXPECTED_CHILD', childEls[0]?.location ?? element.location,
               `Element '${formatClarkName(element.name)}' has simple type content and cannot contain child elements.`);
        return;
    }

    const err = validateSimpleValue(ctx, st, elementText(element), element.location, true);
    if (err !== undefined) {
        report(ctx, 'XSD_INVALID_VALUE', element.location,
               `Invalid value for '${formatClarkName(element.name)}': ${err}`,
               { actual: elementText(element), expected: typeLabel(st) });
    }
}

function validateElementWithComplexType(ctx: ValidationContext, element: XmlElement, ct: CompiledComplexType): void {
    const intrinsic    = validateIntrinsicAttributes(ctx, element);
    const allowedAttrs = collectAllowedAttributes(ctx.schemaSet, ct);
    const presentAttrs = new Set<string>();

    const isDccRoot = element.name.namespaceUri === 'https://ptb.de/dcc' &&
                      element.name.localName === 'digitalCalibrationCertificate';

    for (const attr of element.attributes) {
        const key = clarkOf(attr.name);
        if (intrinsic.has(key)) {
            continue;
        }
        presentAttrs.add(key);
        const attrUse = allowedAttrs.get(key);
        if (attrUse === undefined || attrUse.prohibited) {
            report(attributeContext(ctx, attr.name), 'XSD_UNEXPECTED_ATTRIBUTE', attr.location ?? element.location,
                   `Attribute '${formatClarkName(attr.name)}' is not declared on '${formatClarkName(element.name)}'.`);
            continue;
        }

        if (isDccRoot && attr.name.namespaceUri === '' && attr.name.localName === 'schemaVersion' &&
            ctx.options.allowFinalReleaseVersion === true && attr.value === '3.4.0') {
            continue;
        }

        const st  = resolveSimpleType(ctx.schemaSet, attrUse.simpleTypeRef);
        const err = validateSimpleValue(attributeContext(ctx, attr.name), st, attr.value, attr.location ?? element.location, true);
        if (err !== undefined) {
            report(attributeContext(ctx, attr.name), 'XSD_INVALID_ATTRIBUTE', attr.location ?? element.location,
                   `Invalid attribute '${formatClarkName(attr.name)}' on '${formatClarkName(element.name)}': ${err}`,
                   { actual: attr.value, expected: typeLabel(st) });
        }
    }

    for (const [key, attrUse] of allowedAttrs.entries()) {
        if (attrUse.required && !presentAttrs.has(key)) {
            report(ctx, 'XSD_MISSING_ATTRIBUTE', element.location,
                   `Missing required attribute '${formatClarkName(attrUse.name)}' on '${formatClarkName(element.name)}'.`,
                   { expected: formatClarkName(attrUse.name) });
        }
    }

    const directChildren = childElements(element);

    switch (ct.content.kind) {
        case 'empty': {
            if (directChildren.length > 0) {
                report(firstChildContext(ctx, directChildren), 'XSD_UNEXPECTED_CHILD', directChildren[0]?.location ?? element.location,
                       `Element '${formatClarkName(element.name)}' must be empty.`);
            }
            for (const node of element.children) {
                if (node.kind === 'text' && node.value.trim().length > 0) {
                    report(ctx, 'XSD_UNEXPECTED_TEXT', node.location ?? element.location,
                           `Element '${formatClarkName(element.name)}' cannot contain character data.`);
                    break;
                }
            }
            break;
        }

        case 'simpleContent': {
            if (directChildren.length > 0) {
                report(firstChildContext(ctx, directChildren), 'XSD_UNEXPECTED_CHILD', directChildren[0]?.location ?? element.location,
                       `Element '${formatClarkName(element.name)}' has simpleContent and cannot contain child elements.`);
                break;
            }
            const baseSt = resolveSimpleType(ctx.schemaSet, ct.content.baseSimpleRef);
            const err    = validateSimpleValue(ctx, baseSt, elementText(element), element.location, true);
            if (err !== undefined) {
                report(ctx, 'XSD_INVALID_VALUE', element.location,
                       `Invalid content in '${formatClarkName(element.name)}': ${err}`,
                       { actual: elementText(element), expected: typeLabel(baseSt) });
            }
            break;
        }

        case 'all': {
            if (!ct.content.mixed) {
                for (const node of element.children) {
                    if (node.kind === 'text' && node.value.trim().length > 0) {
                        report(ctx, 'XSD_UNEXPECTED_TEXT', node.location ?? element.location,
                               `Unexpected text content inside element-only '${formatClarkName(element.name)}'.`);
                        break;
                    }
                }
            }

            const memberByChildKey = new Map<string, { readonly idx: number; readonly decl: CompiledElementDecl }>();
            ct.content.members.forEach((member, idx) => {
                for (const cand of resolveCandidateElementDecls(ctx.schemaSet, member.refKey, member.localDecl)) {
                    memberByChildKey.set(clarkOf(cand.name), { idx, decl: cand });
                }
            });

            const counts = new Map<number, number>();
            const positions = new Map<string, number>();
            for (const child of directChildren) {
                const childCtx = childContext(ctx, child, positions);
                const match = memberByChildKey.get(clarkOf(child.name));
                if (match === undefined) {
                    report(childCtx, 'XSD_UNEXPECTED_CHILD', child.location ?? element.location,
                           `Unexpected child element '${formatClarkName(child.name)}' inside '${formatClarkName(element.name)}'.`,
                           { actual: formatClarkName(child.name) });
                    continue;
                }
                const prev = counts.get(match.idx) ?? 0;
                if (prev >= 1) {
                    report(childCtx, 'XSD_DUPLICATE_CHILD', child.location ?? element.location,
                           `Duplicate child element '${formatClarkName(child.name)}' inside xs:all of '${formatClarkName(element.name)}'.`,
                           { actual: formatClarkName(child.name) });
                }
                counts.set(match.idx, prev + 1);
                validateElementAgainstDecl(childCtx, child, match.decl);
            }

            ct.content.members.forEach((member, idx) => {
                if (member.minOccurs === 1 && (counts.get(idx) ?? 0) === 0) {
                    const cands = resolveCandidateElementDecls(ctx.schemaSet, member.refKey, member.localDecl);
                    const label = cands[0] !== undefined ? formatClarkName(cands[0].name) : (member.refKey ?? 'unknown');
                    report(ctx, 'XSD_MISSING_CHILD', element.location,
                           `Missing required child element '${label}' inside '${formatClarkName(element.name)}'.`,
                           { expected: label });
                }
            });
            break;
        }

        case 'particle': {
            if (!ct.content.mixed) {
                for (const node of element.children) {
                    if (node.kind === 'text' && node.value.trim().length > 0) {
                        report(ctx, 'XSD_UNEXPECTED_TEXT', node.location ?? element.location,
                               `Unexpected text content inside element-only '${formatClarkName(element.name)}'.`);
                        break;
                    }
                }
            }

            const positions = new Map<string, number>();
            const paths = directChildren.map(child => childPath(ctx, child, positions));
            const bindings  = new Map<number, ChildMatchBinding>();
            const endStates = matchParticle(ctx.schemaSet, ct.content.particle, new Set([0]), directChildren, bindings);

            if (!endStates.has(directChildren.length)) {
                let furthest = 0;
                for (const idx of bindings.keys()) {
                    if (idx + 1 > furthest) {
                        furthest = idx + 1;
                    }
                }
                const offending = directChildren[furthest];
                if (offending !== undefined) {
                    report(ctx, 'XSD_CHILD_SEQUENCE', offending.location ?? element.location,
                           `Invalid or out-of-sequence child element '${formatClarkName(offending.name)}' inside '${formatClarkName(element.name)}'.`,
                           { path: paths[furthest], actual: formatClarkName(offending.name) });
                } else {
                    report(ctx, 'XSD_INCOMPLETE_CONTENT', element.location,
                           `Incomplete child element content inside '${formatClarkName(element.name)}'.`);
                }
            }

            // Validate every matched child recursively
            for (let i = 0; i < directChildren.length; i++) {
                const child   = directChildren[i];
                const binding = bindings.get(i);
                if (child === undefined || binding === undefined) {
                    continue;
                }
                const childCtx = { ...ctx, path: paths[i] ?? ctx.path };
                const wc = binding.wildcard;
                if (binding.decl !== undefined) {
                    validateElementAgainstDecl(childCtx, child, binding.decl);
                } else if (wc !== undefined && wc.processContents !== 'skip') {
                    const globalDecl = ctx.schemaSet.globalElements.get(clarkOf(child.name));
                    if (globalDecl !== undefined) {
                        validateElementAgainstDecl(childCtx, child, globalDecl);
                    } else if (wc.processContents === 'strict') {
                        report(childCtx, 'XSD_UNRESOLVED_WILDCARD', child.location ?? element.location,
                               `Strict wildcard could not resolve global element declaration for '${formatClarkName(child.name)}'.`);
                    } else {
                        validateLaxSubtree(childCtx, child);
                    }
                }
            }
            break;
        }
    }
}

function validateLaxSubtree(ctx: ValidationContext, element: XmlElement): void {
    validateIntrinsicAttributes(ctx, element);
    const positions = new Map<string, number>();
    for (const child of childElements(element)) {
        const childCtx = childContext(ctx, child, positions);
        const globalDecl = ctx.schemaSet.globalElements.get(clarkOf(child.name));
        if (globalDecl !== undefined) {
            validateElementAgainstDecl(childCtx, child, globalDecl);
        } else {
            validateLaxSubtree(childCtx, child);
        }
    }
}

/**
 * Validates a parsed {@link XmlDocument} against a {@link CompiledXsdSchemaSet}.
 */
export function validateDocumentWithXsd(
    document: XmlDocument,
    schemaSet: CompiledXsdSchemaSet,
    expectedRootName?: QName,
    options?: XsdValidateOptions,
): DCCValidationResult {
    const ctx: ValidationContext = {
        schemaSet,
        options:  options ?? {},
        findings: [],
        path:     '/' + expandedName(document.root.name) + '[1]',
        seenIds:  new Map(),
        idRefs:   [],
    };

    const root = document.root;
    if (expectedRootName !== undefined &&
        (root.name.namespaceUri !== expectedRootName.namespaceUri || root.name.localName !== expectedRootName.localName)) {
        report(ctx, 'XSD_ROOT_MISMATCH', root.location,
               `Expected root element '${formatClarkName(expectedRootName)}', but found '${formatClarkName(root.name)}'.`,
               { expected: formatClarkName(expectedRootName), actual: formatClarkName(root.name) });
    }

    const rootDecl = schemaSet.globalElements.get(clarkOf(root.name));
    if (rootDecl === undefined) {
        report(ctx, 'XSD_UNKNOWN_ROOT', root.location,
               `No global XSD element declaration found for root element '${formatClarkName(root.name)}'.`);
        return new DCCValidationResult({ findings: ctx.findings });
    }

    validateElementAgainstDecl(ctx, root, rootDecl);

    // Check document-wide xs:IDREF / xs:IDREFS referential integrity
    for (const ref of ctx.idRefs) {
        if (!ctx.seenIds.has(ref.id)) {
            report(ctx, 'XSD_UNRESOLVED_IDREF', ref.location,
                   `Unresolved IDREF '${ref.id}': no element in the document carries id="${ref.id}".`,
                   { path: ref.path, actual: ref.id });
        }
    }

    return new DCCValidationResult({ findings: ctx.findings });
}
