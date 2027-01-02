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

import { DCCXmlError } from '../errors.js';
import {
    XML_NAMESPACE_URI,
    formatQName,
    type XmlDocument,
    type XmlElement,
    type XmlNode,
} from './ast.js';
import { NamespaceBindings } from './scope.js';

/**
 * Options controlling XML serialization.
 */
export interface XmlWriteOptions {
    /** Include `<?xml version="1.0" encoding="UTF-8"?>` when serializing an {@link XmlDocument} (default: `true`). */
    readonly includeDeclaration?: boolean | undefined;
    /** Pretty-print element hierarchies with indentation (default: `true`). */
    readonly pretty?:             boolean | undefined;
    /** Indentation unit when `pretty` is `true` (default: `"  "`). */
    readonly indent?:             string | undefined;
}

function escapeXmlText(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\r/g, '&#xD;');
}

function escapeXmlAttribute(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/\t/g, '&#x9;')
        .replace(/\n/g, '&#xA;')
        .replace(/\r/g, '&#xD;');
}

function renderElement(
    element: XmlElement,
    activeBindings: NamespaceBindings,
    depth: number,
    pretty: boolean,
    indentUnit: string,
): string {
    const mark     = activeBindings.mark();
    const rendered = renderBoundElement(element, activeBindings, depth, pretty, indentUnit);
    activeBindings.restore(mark);
    return rendered;
}

function renderBoundElement(
    element: XmlElement,
    activeBindings: NamespaceBindings,
    depth: number,
    pretty: boolean,
    indentUnit: string,
): string {
    const emittedNsDecls: string[]               = [];
    const declaredPrefixes                       = new Set<string>();

    // 1. Honor explicit namespaceDeclarations on the element
    for (const decl of element.namespaceDeclarations) {
        if (activeBindings.get(decl.prefix) === decl.namespaceUri && !(decl.prefix === '' && decl.namespaceUri === '' && activeBindings.get('') === undefined)) {
            continue;
        }
        declaredPrefixes.add(decl.prefix);
        if (decl.prefix === '') {
            if (decl.namespaceUri === '') {
                activeBindings.set('', undefined);
            } else {
                activeBindings.set('', decl.namespaceUri);
            }
            emittedNsDecls.push(`xmlns="${escapeXmlAttribute(decl.namespaceUri)}"`);
        } else {
            activeBindings.set(decl.prefix, decl.namespaceUri);
            emittedNsDecls.push(`xmlns:${decl.prefix}="${escapeXmlAttribute(decl.namespaceUri)}"`);
        }
    }

    // 2. Ensure the element's own namespace binding is declared
    if (element.name.prefix.length > 0) {
        const current = activeBindings.get(element.name.prefix);
        if (current !== element.name.namespaceUri) {
            if (declaredPrefixes.has(element.name.prefix)) {
                throw new DCCXmlError(
                    'ERR_XML_NAMESPACE_UNBOUND',
                    `Conflicting namespace binding for prefix '${element.name.prefix}' on '<${formatQName(element.name)}>'.`,
                );
            }
            declaredPrefixes.add(element.name.prefix);
            activeBindings.set(element.name.prefix, element.name.namespaceUri);
            emittedNsDecls.push(`xmlns:${element.name.prefix}="${escapeXmlAttribute(element.name.namespaceUri)}"`);
        }
    } else if (element.name.namespaceUri.length > 0) {
        if (activeBindings.get('') !== element.name.namespaceUri) {
            declaredPrefixes.add('');
            activeBindings.set('', element.name.namespaceUri);
            emittedNsDecls.push(`xmlns="${escapeXmlAttribute(element.name.namespaceUri)}"`);
        }
    } else if ((activeBindings.get('') ?? '').length > 0) {
        // Element is in no namespace while an ancestor set a default namespace -> reset xmlns=""
        declaredPrefixes.add('');
        activeBindings.set('', undefined);
        emittedNsDecls.push('xmlns=""');
    }

    // 3. Ensure every prefixed attribute's namespace binding is declared
    for (const attr of element.attributes) {
        if (attr.name.prefix.length > 0 && attr.name.prefix !== 'xml') {
            const current = activeBindings.get(attr.name.prefix);
            if (current !== attr.name.namespaceUri) {
                if (declaredPrefixes.has(attr.name.prefix)) {
                    throw new DCCXmlError(
                        'ERR_XML_NAMESPACE_UNBOUND',
                        `Conflicting namespace binding for attribute prefix '${attr.name.prefix}' on '<${formatQName(element.name)}>'.`,
                    );
                }
                declaredPrefixes.add(attr.name.prefix);
                activeBindings.set(attr.name.prefix, attr.name.namespaceUri);
                emittedNsDecls.push(`xmlns:${attr.name.prefix}="${escapeXmlAttribute(attr.name.namespaceUri)}"`);
            }
        }
    }

    const renderedAttrs = element.attributes.map(
        attr => `${formatQName(attr.name)}="${escapeXmlAttribute(attr.value)}"`,
    );

    const allHeaderTokens = [...emittedNsDecls, ...renderedAttrs];
    const tagName         = formatQName(element.name);
    const attrSuffix      = allHeaderTokens.length > 0 ? ` ${allHeaderTokens.join(' ')}` : '';
    const pad             = pretty ? indentUnit.repeat(depth) : '';

    if (element.children.length === 0) {
        return `${pad}<${tagName}${attrSuffix}/>`;
    }

    const hasElementOrCommentChild = element.children.some(c => c.kind !== 'text');
    const hasNonEmptyTextChild     = element.children.some(c => c.kind === 'text');

    // Pure text/CDATA leaf element or mixed content: never inject formatting whitespace!
    if (!hasElementOrCommentChild || hasNonEmptyTextChild) {
        let inner = '';
        for (const child of element.children) {
            inner += renderNodeInline(child, activeBindings);
        }
        return `${pad}<${tagName}${attrSuffix}>${inner}</${tagName}>`;
    }

    if (!pretty) {
        let inner = '';
        for (const child of element.children) {
            inner += renderNode(child, activeBindings, depth + 1, false, indentUnit);
        }
        return `<${tagName}${attrSuffix}>${inner}</${tagName}>`;
    }

    const lines: string[] = [`${pad}<${tagName}${attrSuffix}>`];
    for (const child of element.children) {
        lines.push(renderNode(child, activeBindings, depth + 1, true, indentUnit));
    }
    lines.push(`${pad}</${tagName}>`);
    return lines.join('\n');
}

function renderNodeInline(node: XmlNode, bindings: NamespaceBindings): string {
    switch (node.kind) {
        case 'text':
            if (node.isCData === true && !node.value.includes(']]>')) {
                return `<![CDATA[${node.value}]]>`;
            }
            return escapeXmlText(node.value);
        case 'comment':
            return `<!--${node.value}-->`;
        case 'element':
            return renderElement(node, bindings, 0, false, '');
    }
}

function renderNode(
    node: XmlNode,
    bindings: NamespaceBindings,
    depth: number,
    pretty: boolean,
    indentUnit: string,
): string {
    switch (node.kind) {
        case 'text':
            return renderNodeInline(node, bindings);
        case 'comment': {
            const pad = pretty ? indentUnit.repeat(depth) : '';
            return `${pad}<!--${node.value}-->`;
        }
        case 'element':
            return renderElement(node, bindings, depth, pretty, indentUnit);
    }
}

/**
 * Serializes an {@link XmlElement} into a deterministic XML string.
 */
export function serializeXmlElement(element: XmlElement, options?: XmlWriteOptions): string {
    const pretty     = options?.pretty ?? true;
    const indentUnit = options?.indent ?? '  ';
    return renderElement(element, new NamespaceBindings({ xml: XML_NAMESPACE_URI }), 0, pretty, indentUnit);
}

/**
 * Serializes an {@link XmlDocument} or {@link XmlElement} into a deterministic XML string.
 */
export function serializeXml(documentOrElement: XmlDocument | XmlElement, options?: XmlWriteOptions): string {
    if ('kind' in documentOrElement) {
        return serializeXmlElement(documentOrElement, options);
    }

    const pretty             = options?.pretty ?? true;
    const indentUnit         = options?.indent ?? '  ';
    const includeDeclaration = options?.includeDeclaration ?? true;
    const sep                = pretty ? '\n' : '';
    const parts: string[]    = [];

    if (includeDeclaration) {
        const decl       = documentOrElement.declaration ?? { version: '1.0', encoding: 'UTF-8' };
        const encPart    = decl.encoding !== undefined ? ` encoding="${escapeXmlAttribute(decl.encoding)}"` : '';
        const standPart  = decl.standalone !== undefined ? ` standalone="${decl.standalone}"` : '';
        parts.push(`<?xml version="${escapeXmlAttribute(decl.version)}"${encPart}${standPart}?>`);
    }

    for (const comment of documentOrElement.leadingComments) {
        parts.push(`<!--${comment.value}-->`);
    }

    parts.push(renderElement(documentOrElement.root, new NamespaceBindings({ xml: XML_NAMESPACE_URI }), 0, pretty, indentUnit));

    for (const comment of documentOrElement.trailingComments) {
        parts.push(`<!--${comment.value}-->`);
    }

    return parts.join(sep);
}
