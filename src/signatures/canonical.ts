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

import { DCCSignatureError } from '../errors.js';
import { formatQName, type XmlElement } from '../xml/ast.js';
import { NamespaceBindings } from '../xml/scope.js';

function escapeText(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\r', '&#xD;');
}

function attribute(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
        .replaceAll('\t', '&#x9;').replaceAll('\n', '&#xA;').replaceAll('\r', '&#xD;');
}

// Canonical order is Unicode code point order, independent of host locale.
function compare(a: string, b: string): number {
    const right = b[Symbol.iterator]();
    for (const ch of a) {
        const next = right.next();
        if (next.done) return 1;
        if (ch !== next.value) return (ch.codePointAt(0) ?? 0) - (next.value.codePointAt(0) ?? 0);
    }
    return right.next().done ? 0 : -1;
}

// Exclusive C14N without comments or an InclusiveNamespaces list, on the DCC XML AST.
export function canonical(element: XmlElement, rendered = new NamespaceBindings({ '': '' })): string {
    const {name, attributes, children} = element;
    const visible = new Map([[name.prefix, name.namespaceUri]]);
    for (const a of attributes) {
        if (a.name.prefix && a.name.prefix !== 'xml') visible.set(a.name.prefix, a.name.namespaceUri);
    }
    const mark = rendered.mark();
    let result = '<' + formatQName(name);
    for (const [prefix, uri] of [...visible].sort(([a],[b]) => compare(a,b))) {
        if (rendered.get(prefix) === uri) continue;
        if (uri && !/^[a-z][a-z0-9+.-]*:/i.test(uri)) throw new DCCSignatureError('ERR_SIGNATURE_INVALID', 'Relative XML namespace');
        result += ' xmlns' + (prefix ? ':' + prefix : '') + '="' + attribute(uri) + '"';
        rendered.set(prefix, uri);
    }
    for (const a of [...attributes].sort((a,b) => compare(a.name.namespaceUri, b.name.namespaceUri)
        || compare(a.name.localName, b.name.localName))) {
        result += ' ' + formatQName(a.name) + '="' + attribute(a.value) + '"';
    }
    result += '>';
    for (const child of children) {
        if (child.kind === 'element') result += canonical(child, rendered);
        if (child.kind === 'text') result += escapeText(child.value);
    }
    rendered.restore(mark);
    return result + '</' + formatQName(name) + '>';
}
