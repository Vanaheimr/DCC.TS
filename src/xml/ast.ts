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

import { namespaceRecord } from './scope.js';

export const XML_NAMESPACE_URI   = 'http://www.w3.org/XML/1998/namespace';
export const XMLNS_NAMESPACE_URI = 'http://www.w3.org/2000/xmlns/';

/**
 * 1-based line and column position within an XML source document.
 */
export interface XmlLocation {
    readonly line:   number;
    readonly column: number;
}

/**
 * Expanded XML qualified name (namespace URI + local name + lexical prefix).
 */
export interface QName {
    readonly namespaceUri: string;
    readonly localName:    string;
    readonly prefix:       string;
}

/**
 * Creates a frozen {@link QName}.
 */
export function qname(namespaceUri: string, localName: string, prefix = ''): QName {
    return Object.freeze({ namespaceUri, localName, prefix });
}

/**
 * Formats a {@link QName} into its lexical `prefix:localName` or `localName` form.
 */
export function formatQName(name: QName): string {
    return name.prefix.length > 0 ? `${name.prefix}:${name.localName}` : name.localName;
}

/**
 * Formats a {@link QName} in Clark notation (`{namespaceUri}localName` or `localName`).
 */
export function formatClarkName(name: QName): string {
    return name.namespaceUri.length > 0 ? `{${name.namespaceUri}}${name.localName}` : name.localName;
}

/**
 * Checks semantic equality of two {@link QName}s (matching `namespaceUri` and `localName`).
 */
export function equalsQName(left: QName, right: QName): boolean {
    return left.namespaceUri === right.namespaceUri && left.localName === right.localName;
}

/**
 * An `xmlns` or `xmlns:prefix` namespace declaration attached to an {@link XmlElement}.
 */
export interface XmlNamespaceDeclaration {
    /** Empty string `""` for default `xmlns="..."`, otherwise the declared prefix. */
    readonly prefix:       string;
    readonly namespaceUri: string;
    readonly location?:    XmlLocation | undefined;
}

/**
 * An XML attribute (excluding `xmlns` / `xmlns:*` declarations).
 */
export interface XmlAttribute {
    readonly name:      QName;
    readonly value:     string;
    readonly location?: XmlLocation | undefined;
}

/**
 * An XML text or CDATA node.
 */
export interface XmlText {
    readonly kind:      'text';
    readonly value:     string;
    readonly isCData?:  boolean | undefined;
    readonly location?: XmlLocation | undefined;
}

/**
 * An XML comment node (`<!-- ... -->`).
 */
export interface XmlComment {
    readonly kind:      'comment';
    readonly value:     string;
    readonly location?: XmlLocation | undefined;
}

/**
 * Union of child node types inside an {@link XmlElement}.
 */
export type XmlNode = XmlElement | XmlText | XmlComment;

/**
 * An immutable, namespace-resolved XML element.
 */
export interface XmlElement {
    readonly kind:                  'element';
    readonly name:                  QName;
    readonly attributes:            readonly XmlAttribute[];
    readonly namespaceDeclarations: readonly XmlNamespaceDeclaration[];
    readonly inScopeNamespaces:     Readonly<Record<string, string>>;
    readonly children:              readonly XmlNode[];
    readonly location?:             XmlLocation | undefined;
}

/**
 * XML declaration metadata (`<?xml version="1.0" encoding="UTF-8"?>`).
 */
export interface XmlDeclaration {
    readonly version:     string;
    readonly encoding?:   string | undefined;
    readonly standalone?: 'yes' | 'no' | undefined;
}

/**
 * An immutable XML document with a single root {@link XmlElement}.
 */
export interface XmlDocument {
    readonly declaration?:     XmlDeclaration | undefined;
    readonly leadingComments:  readonly XmlComment[];
    readonly root:             XmlElement;
    readonly trailingComments: readonly XmlComment[];
}

/**
 * Options for constructing an {@link XmlElement} programmatically.
 */
export interface CreateXmlElementOptions {
    readonly attributes?:            readonly XmlAttribute[] | undefined;
    readonly namespaceDeclarations?: readonly XmlNamespaceDeclaration[] | undefined;
    readonly children?:              readonly (XmlNode | string)[] | undefined;
    readonly inScopeNamespaces?:     Readonly<Record<string, string>> | undefined;
    readonly location?:              XmlLocation | undefined;
}

const DEFAULT_IN_SCOPE: Readonly<Record<string, string>> = Object.freeze(namespaceRecord({
    xml: XML_NAMESPACE_URI,
}));

/**
 * Constructs a frozen {@link XmlText} node.
 */
export function xmlText(value: string, isCData = false, location?: XmlLocation): XmlText {
    return Object.freeze({
        kind: 'text',
        value,
        ...(isCData ? { isCData: true } : {}),
        ...(location !== undefined ? { location } : {}),
    });
}

/**
 * Constructs a frozen {@link XmlComment} node.
 */
export function xmlComment(value: string, location?: XmlLocation): XmlComment {
    return Object.freeze({
        kind: 'comment',
        value,
        ...(location !== undefined ? { location } : {}),
    });
}

/**
 * Constructs a frozen {@link XmlAttribute}.
 */
export function xmlAttribute(localName: string, value: string, namespaceUri = '', prefix = '', location?: XmlLocation): XmlAttribute {
    return Object.freeze({
        name: qname(namespaceUri, localName, prefix),
        value,
        ...(location !== undefined ? { location } : {}),
    });
}

/**
 * Constructs a frozen {@link XmlElement} programmatically.
 */
export function createXmlElement(name: QName, options?: CreateXmlElementOptions): XmlElement {
    const nsDecls = options?.namespaceDeclarations ?? [];
    let scope = options?.inScopeNamespaces ?? DEFAULT_IN_SCOPE;

    const needsElementBinding = name.namespaceUri.length > 0 && scope[name.prefix] !== name.namespaceUri;
    if (nsDecls.length > 0 || needsElementBinding) {
        const nextScope = namespaceRecord(scope);
        if (needsElementBinding) {
            nextScope[name.prefix] = name.namespaceUri;
        }
        for (const decl of nsDecls) {
            if (decl.namespaceUri.length === 0 && decl.prefix.length === 0) {
                delete nextScope[''];
            } else {
                nextScope[decl.prefix] = decl.namespaceUri;
            }
        }
        scope = Object.freeze(nextScope);
    }

    const normalizedChildren: XmlNode[] = [];
    for (const child of options?.children ?? []) {
        if (typeof child === 'string') {
            if (child.length > 0) {
                normalizedChildren.push(xmlText(child));
            }
        } else {
            normalizedChildren.push(child);
        }
    }

    return Object.freeze({
        kind:                  'element',
        name,
        attributes:            Object.freeze([...(options?.attributes ?? [])]),
        namespaceDeclarations: Object.freeze([...nsDecls]),
        inScopeNamespaces:     scope,
        children:              Object.freeze(normalizedChildren),
        ...(options?.location !== undefined ? { location: options.location } : {}),
    });
}

/**
 * Constructs a frozen {@link XmlElement} containing a single text value.
 */
export function textElement(
    namespaceUri: string,
    localName: string,
    prefix: string,
    text: string,
    attributes?: readonly XmlAttribute[],
): XmlElement {
    return createXmlElement(qname(namespaceUri, localName, prefix), {
        attributes,
        children: [xmlText(text)],
    });
}

/**
 * Constructs a frozen {@link XmlDocument}.
 */
export function createXmlDocument(
    root: XmlElement,
    options?: {
        readonly declaration?:      XmlDeclaration | undefined;
        readonly leadingComments?:  readonly XmlComment[] | undefined;
        readonly trailingComments?: readonly XmlComment[] | undefined;
    },
): XmlDocument {
    return Object.freeze({
        declaration:      options?.declaration ?? Object.freeze({ version: '1.0', encoding: 'UTF-8' }),
        leadingComments:  Object.freeze([...(options?.leadingComments ?? [])]),
        root,
        trailingComments: Object.freeze([...(options?.trailingComments ?? [])]),
    });
}

/**
 * Returns all direct child elements of `parent`, optionally filtered by `namespaceUri` and `localName`.
 */
export function childElements(parent: XmlElement, namespaceUri?: string, localName?: string): XmlElement[] {
    const result: XmlElement[] = [];
    for (const child of parent.children) {
        if (child.kind !== 'element') {
            continue;
        }
        if (namespaceUri !== undefined && child.name.namespaceUri !== namespaceUri) {
            continue;
        }
        if (localName !== undefined && child.name.localName !== localName) {
            continue;
        }
        result.push(child);
    }
    return result;
}

/**
 * Returns the first direct child element matching `namespaceUri` and `localName`, or `undefined`.
 */
export function childElement(parent: XmlElement, namespaceUri: string, localName: string): XmlElement | undefined {
    for (const child of parent.children) {
        if (child.kind === 'element' &&
            child.name.namespaceUri === namespaceUri &&
            child.name.localName === localName) {
            return child;
        }
    }
    return undefined;
}

/**
 * Returns all descendant elements in document order, optionally filtered by `namespaceUri` and `localName`.
 */
export function descendantElements(root: XmlElement, namespaceUri?: string, localName?: string): XmlElement[] {
    const result: XmlElement[] = [];
    const visit = (el: XmlElement): void => {
        for (const child of el.children) {
            if (child.kind === 'element') {
                if ((namespaceUri === undefined || child.name.namespaceUri === namespaceUri) &&
                    (localName === undefined || child.name.localName === localName)) {
                    result.push(child);
                }
                visit(child);
            }
        }
    };
    visit(root);
    return result;
}

/**
 * Returns the value of an attribute matching `localName` and `namespaceUri` (default `""`), or `undefined`.
 */
export function attributeValue(element: XmlElement, localName: string, namespaceUri = ''): string | undefined {
    for (const attr of element.attributes) {
        if (attr.name.localName === localName && attr.name.namespaceUri === namespaceUri) {
            return attr.value;
        }
    }
    return undefined;
}

/**
 * Returns the concatenated text content of `element` and all its descendant elements.
 */
export function elementText(element: XmlElement): string {
    let text = '';
    for (const child of element.children) {
        if (child.kind === 'text') {
            text += child.value;
        } else if (child.kind === 'element') {
            text += elementText(child);
        }
    }
    return text;
}

/**
 * Returns the concatenated text of the first matching direct child element, or `undefined` if absent.
 */
export function childText(parent: XmlElement, namespaceUri: string, localName: string): string | undefined {
    const el = childElement(parent, namespaceUri, localName);
    return el !== undefined ? elementText(el) : undefined;
}

/**
 * Resolves a lexical QName value (such as `"dcc:textType"` or `"string"`) using the in-scope namespaces of `contextElement`.
 */
export function resolveLexicalQName(
    contextElement: XmlElement,
    lexicalName: string,
    useDefaultNamespace = true,
): QName | undefined {
    const trimmed  = lexicalName.trim();
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx < 0) {
        const ns = useDefaultNamespace ? (contextElement.inScopeNamespaces[''] ?? '') : '';
        return qname(ns, trimmed, '');
    }
    const prefix    = trimmed.slice(0, colonIdx);
    const localName = trimmed.slice(colonIdx + 1);
    if (prefix.length === 0 || localName.length === 0 || localName.includes(':')) {
        return undefined;
    }
    const scope = contextElement.inScopeNamespaces;
    const ns    = Object.hasOwn(scope, prefix) ? scope[prefix] : undefined;
    if (ns === undefined) {
        return undefined;
    }
    return qname(ns, localName, prefix);
}
