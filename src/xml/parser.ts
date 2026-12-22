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

import { DCCXmlError } from '../errors.js';
import {
    XMLNS_NAMESPACE_URI,
    XML_NAMESPACE_URI,
    qname,
    xmlComment,
    xmlText,
    type QName,
    type XmlAttribute,
    type XmlComment,
    type XmlDeclaration,
    type XmlDocument,
    type XmlElement,
    type XmlLocation,
    type XmlNamespaceDeclaration,
    type XmlNode,
} from './ast.js';

/**
 * Resource bounds enforced while parsing XML input.
 */
export interface XmlParseLimits {
    /** Maximum input string length in UTF-16 code units (default: 16 MiB). */
    readonly maxInputLength?:          number | undefined;
    /** Maximum element nesting depth (default: 128). */
    readonly maxDepth?:                number | undefined;
    /** Maximum total element count in a document (default: 250,000). */
    readonly maxElements?:             number | undefined;
    /** Maximum attributes (including `xmlns` declarations) per element (default: 128). */
    readonly maxAttributesPerElement?: number | undefined;
}

/**
 * Options for {@link parseXml}.
 */
export interface XmlParseOptions {
    readonly limits?:               XmlParseLimits | undefined;
    /** Preserve whitespace-only text nodes between elements (default: `false`). */
    readonly preserveWhitespace?:   boolean | undefined;
}

/**
 * Resolved concrete resource bounds for {@link parseXml}.
 */
export interface ResolvedXmlParseLimits {
    readonly maxInputLength:          number;
    readonly maxDepth:                number;
    readonly maxElements:             number;
    readonly maxAttributesPerElement: number;
}

export const DEFAULT_XML_LIMITS: ResolvedXmlParseLimits = Object.freeze({
    maxInputLength:          16 * 1024 * 1024,
    maxDepth:                128,
    maxElements:             250_000,
    maxAttributesPerElement: 128,
});

function isNameStartCodePoint(cp: number): boolean {
    return cp === 0x3A || // ':'
           (cp >= 0x41 && cp <= 0x5A) || // A-Z
           cp === 0x5F || // '_'
           (cp >= 0x61 && cp <= 0x7A) || // a-z
           (cp >= 0xC0 && cp <= 0xD6) ||
           (cp >= 0xD8 && cp <= 0xF6) ||
           (cp >= 0xF8 && cp <= 0x2FF) ||
           (cp >= 0x370 && cp <= 0x37D) ||
           (cp >= 0x37F && cp <= 0x1FFF) ||
           (cp >= 0x200C && cp <= 0x200D) ||
           (cp >= 0x2070 && cp <= 0x218F) ||
           (cp >= 0x2C00 && cp <= 0x2FEF) ||
           (cp >= 0x3001 && cp <= 0xD7FF) ||
           (cp >= 0xF900 && cp <= 0xFDCF) ||
           (cp >= 0xFDF0 && cp <= 0xFFFD) ||
           (cp >= 0x10000 && cp <= 0xEFFFF);
}

function isNameCodePoint(cp: number): boolean {
    return isNameStartCodePoint(cp) ||
           cp === 0x2D || // '-'
           cp === 0x2E || // '.'
           (cp >= 0x30 && cp <= 0x39) || // 0-9
           cp === 0xB7 ||
           (cp >= 0x0300 && cp <= 0x036F) ||
           (cp >= 0x203F && cp <= 0x2040);
}

function isXmlWhitespace(ch: string): boolean {
    return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isValidXmlCodePoint(cp: number): boolean {
    return cp === 0x09 ||
           cp === 0x0A ||
           cp === 0x0D ||
           (cp >= 0x20 && cp <= 0xD7FF) ||
           (cp >= 0xE000 && cp <= 0xFFFD) ||
           (cp >= 0x10000 && cp <= 0x10FFFF);
}

export function isValidNcName(name: string): boolean {
    if (name.length === 0 || name.includes(':')) {
        return false;
    }
    let first = true;
    for (const ch of name) {
        const cp = ch.codePointAt(0) ?? 0;
        if (first) {
            if (!isNameStartCodePoint(cp)) {
                return false;
            }
            first = false;
        } else if (!isNameCodePoint(cp)) {
            return false;
        }
    }
    return true;
}

function splitQName(rawName: string, loc: XmlLocation): { readonly prefix: string; readonly localName: string } {
    const colonIdx = rawName.indexOf(':');
    if (colonIdx < 0) {
        if (!isValidNcName(rawName)) {
            throw new DCCXmlError('ERR_XML_SYNTAX', `Invalid XML name '${rawName}' at line ${loc.line}, column ${loc.column}.`, loc);
        }
        return { prefix: '', localName: rawName };
    }
    const prefix    = rawName.slice(0, colonIdx);
    const localName = rawName.slice(colonIdx + 1);
    if (!isValidNcName(prefix) || !isValidNcName(localName)) {
        throw new DCCXmlError('ERR_XML_SYNTAX', `Invalid XML QName '${rawName}' at line ${loc.line}, column ${loc.column}.`, loc);
    }
    return { prefix, localName };
}

interface RawAttr {
    readonly rawName:  string;
    readonly value:    string;
    readonly location: XmlLocation;
}

interface OpenElementFrame {
    readonly rawName:               string;
    readonly name:                  QName;
    readonly attributes:            readonly XmlAttribute[];
    readonly namespaceDeclarations: readonly XmlNamespaceDeclaration[];
    readonly inScopeNamespaces:     Readonly<Record<string, string>>;
    readonly children:              XmlNode[];
    readonly location:              XmlLocation;
}

/**
 * Parses an XML string into an immutable, namespace-resolved {@link XmlDocument}.
 *
 * Strictly prohibits DTDs (`<!DOCTYPE`, `<!ENTITY`), external references, and
 * unknown entity references, matching `DtdProcessing.Prohibit` and `XmlResolver = null`
 * in `DCC.NET`.
 */
export function parseXml(xmlSource: string, options?: XmlParseOptions): XmlDocument {
    const maxInputLength          = options?.limits?.maxInputLength          ?? DEFAULT_XML_LIMITS.maxInputLength;
    const maxDepth                = options?.limits?.maxDepth                ?? DEFAULT_XML_LIMITS.maxDepth;
    const maxElements             = options?.limits?.maxElements             ?? DEFAULT_XML_LIMITS.maxElements;
    const maxAttributesPerElement = options?.limits?.maxAttributesPerElement ?? DEFAULT_XML_LIMITS.maxAttributesPerElement;
    const preserveWhitespace      = options?.preserveWhitespace              ?? false;

    if (![maxInputLength, maxDepth, maxElements, maxAttributesPerElement].every(n => Number.isSafeInteger(n) && n >= 0)) {
        throw new DCCXmlError('ERR_XML_LIMIT_EXCEEDED', 'XML limits must be non-negative safe integers.');
    }
    if (xmlSource.length > maxInputLength) {
        throw new DCCXmlError(
            'ERR_XML_LIMIT_EXCEEDED',
            `XML input length (${xmlSource.length}) exceeds configured limit (${maxInputLength}).`,
            { line: 1, column: 1 },
        );
    }

    const strippedBom = xmlSource.startsWith('\uFEFF') ? xmlSource.slice(1) : xmlSource;
    const input       = strippedBom.replace(/\r\n?/g, '\n');

    // Validate absence of illegal XML 1.0 characters in raw input.
    {
        let checkLine = 1;
        let checkCol  = 1;
        for (const ch of input) {
            const cp = ch.codePointAt(0) ?? 0;
            if (!isValidXmlCodePoint(cp)) {
                throw new DCCXmlError(
                    'ERR_XML_SYNTAX',
                    `Illegal XML character U+${cp.toString(16).toUpperCase().padStart(4, '0')} at line ${checkLine}, column ${checkCol}.`,
                    { line: checkLine, column: checkCol },
                );
            }
            if (ch === '\n') {
                checkLine += 1;
                checkCol   = 1;
            } else {
                checkCol += 1;
            }
        }
    }

    let pos    = 0;
    let line   = 1;
    let column = 1;

    const currentLocation = (): XmlLocation => ({ line, column });

    const advance = (count = 1): void => {
        for (let i = 0; i < count && pos < input.length; i++) {
            if (input[pos] === '\n') {
                line  += 1;
                column = 1;
            } else {
                column += 1;
            }
            pos += 1;
        }
    };

    const skipWhitespace = (): void => {
        while (pos < input.length && isXmlWhitespace(input[pos] ?? '')) {
            advance(1);
        }
    };

    const startsWith = (literal: string): boolean => input.startsWith(literal, pos);

    const readName = (): string => {
        const start = pos;
        while (pos < input.length) {
            const ch = input[pos] ?? '';
            if (isXmlWhitespace(ch) || ch === '=' || ch === '/' || ch === '>' || ch === '?' || ch === '<' || ch === '"' || ch === '\'') {
                break;
            }
            advance(1);
        }
        return input.slice(start, pos);
    };

    const decodeEntities = (raw: string, startLoc: XmlLocation, inAttribute: boolean): string => {
        if (!inAttribute && raw.includes(']]>')) {
            throw new DCCXmlError(
                'ERR_XML_SYNTAX',
                `Character data must not contain literal ']]>' at line ${startLoc.line}, column ${startLoc.column}.`,
                startLoc,
            );
        }

        let out = '';
        let idx = 0;
        while (idx < raw.length) {
            const ch = raw[idx] ?? '';
            if (inAttribute && ch === '<') {
                throw new DCCXmlError(
                    'ERR_XML_SYNTAX',
                    `Unescaped '<' is not permitted inside an attribute value at line ${startLoc.line}, column ${startLoc.column}.`,
                    startLoc,
                );
            }
            if (inAttribute && (ch === '\t' || ch === '\n' || ch === '\r')) {
                out += ' ';
                idx += 1;
                continue;
            }
            if (ch !== '&') {
                out += ch;
                idx += 1;
                continue;
            }

            const semi = raw.indexOf(';', idx + 1);
            if (semi < 0) {
                throw new DCCXmlError(
                    'ERR_XML_SYNTAX',
                    `Unterminated entity reference '&' at line ${startLoc.line}, column ${startLoc.column}.`,
                    startLoc,
                );
            }
            const ref = raw.slice(idx + 1, semi);
            if (ref === 'lt') {
                out += '<';
            } else if (ref === 'gt') {
                out += '>';
            } else if (ref === 'amp') {
                out += '&';
            } else if (ref === 'apos') {
                out += '\'';
            } else if (ref === 'quot') {
                out += '"';
            } else if (ref.startsWith('#x')) {
                const hex = ref.slice(2);
                if (!/^[0-9a-fA-F]+$/.test(hex)) {
                    throw new DCCXmlError('ERR_XML_SYNTAX', `Invalid hexadecimal character reference '&#x${hex};'.`, startLoc);
                }
                const cp = Number.parseInt(hex, 16);
                if (!Number.isSafeInteger(cp) || !isValidXmlCodePoint(cp)) {
                    throw new DCCXmlError('ERR_XML_SYNTAX', `Character reference '&#x${hex};' is outside the valid XML character range.`, startLoc);
                }
                out += String.fromCodePoint(cp);
            } else if (ref.startsWith('#')) {
                const dec = ref.slice(1);
                if (!/^[0-9]+$/.test(dec)) {
                    throw new DCCXmlError('ERR_XML_SYNTAX', `Invalid decimal character reference '&#${dec};'.`, startLoc);
                }
                const cp = Number.parseInt(dec, 10);
                if (!Number.isSafeInteger(cp) || !isValidXmlCodePoint(cp)) {
                    throw new DCCXmlError('ERR_XML_SYNTAX', `Character reference '&#${dec};' is outside the valid XML character range.`, startLoc);
                }
                out += String.fromCodePoint(cp);
            } else {
                throw new DCCXmlError(
                    'ERR_XML_ENTITY_UNKNOWN',
                    `Unknown or prohibited entity reference '&${ref};' at line ${startLoc.line}, column ${startLoc.column}.`,
                    startLoc,
                );
            }
            idx = semi + 1;
        }
        return out;
    };

    const readQuotedAttributeValue = (): string => {
        const quote = input[pos];
        if (quote !== '"' && quote !== '\'') {
            const loc = currentLocation();
            throw new DCCXmlError('ERR_XML_SYNTAX', `Expected quoted attribute value at line ${loc.line}, column ${loc.column}.`, loc);
        }
        const valLoc = currentLocation();
        advance(1);
        const start = pos;
        while (pos < input.length && input[pos] !== quote) {
            advance(1);
        }
        if (pos >= input.length) {
            throw new DCCXmlError('ERR_XML_SYNTAX', `Unterminated attribute value starting at line ${valLoc.line}, column ${valLoc.column}.`, valLoc);
        }
        const raw = input.slice(start, pos);
        advance(1);
        return decodeEntities(raw, valLoc, true);
    };

    const parseXmlDeclaration = (): XmlDeclaration => {
        const declLoc = currentLocation();
        advance(5); // '<?xml'
        if (pos >= input.length || !isXmlWhitespace(input[pos] ?? '')) {
            throw new DCCXmlError('ERR_XML_SYNTAX', `Malformed XML declaration at line ${declLoc.line}, column ${declLoc.column}.`, declLoc);
        }

        const attrs = new Map<string, string>();
        while (pos < input.length) {
            skipWhitespace();
            if (startsWith('?>')) {
                advance(2);
                const version = attrs.get('version');
                if (version !== '1.0' && version !== '1.1') {
                    throw new DCCXmlError('ERR_XML_SYNTAX', `Unsupported or missing XML declaration version '${version ?? ''}'.`, declLoc);
                }
                const encoding   = attrs.get('encoding');
                const standalone = attrs.get('standalone');
                if (standalone !== undefined && standalone !== 'yes' && standalone !== 'no') {
                    throw new DCCXmlError('ERR_XML_SYNTAX', `Invalid XML standalone value '${standalone}'.`, declLoc);
                }
                for (const key of attrs.keys()) {
                    if (key !== 'version' && key !== 'encoding' && key !== 'standalone') {
                        throw new DCCXmlError('ERR_XML_SYNTAX', `Unexpected pseudo-attribute '${key}' in XML declaration.`, declLoc);
                    }
                }
                return Object.freeze({
                    version,
                    ...(encoding !== undefined ? { encoding } : {}),
                    ...(standalone !== undefined ? { standalone } : {}),
                });
            }
            const attrLoc = currentLocation();
            const name    = readName();
            if (name.length === 0 || attrs.has(name)) {
                throw new DCCXmlError('ERR_XML_SYNTAX', `Invalid XML declaration attribute '${name}' at line ${attrLoc.line}, column ${attrLoc.column}.`, attrLoc);
            }
            skipWhitespace();
            if (input[pos] !== '=') {
                throw new DCCXmlError('ERR_XML_SYNTAX', `Expected '=' in XML declaration at line ${line}, column ${column}.`, currentLocation());
            }
            advance(1);
            skipWhitespace();
            const value = readQuotedAttributeValue();
            attrs.set(name, value);
        }

        throw new DCCXmlError('ERR_XML_SYNTAX', `Unterminated XML declaration starting at line ${declLoc.line}, column ${declLoc.column}.`, declLoc);
    };

    const parseComment = (): XmlComment => {
        const commentLoc = currentLocation();
        advance(4); // '<!--'
        const endIdx = input.indexOf('-->', pos);
        if (endIdx < 0) {
            throw new DCCXmlError('ERR_XML_SYNTAX', `Unterminated XML comment starting at line ${commentLoc.line}, column ${commentLoc.column}.`, commentLoc);
        }
        const body = input.slice(pos, endIdx);
        if (body.includes('--') || body.endsWith('-')) {
            throw new DCCXmlError('ERR_XML_SYNTAX', `'--' is not permitted inside an XML comment at line ${commentLoc.line}, column ${commentLoc.column}.`, commentLoc);
        }
        advance(endIdx - pos + 3);
        return xmlComment(body, commentLoc);
    };

    const skipProcessingInstruction = (): void => {
        const piLoc = currentLocation();
        advance(2); // '<?'
        const target = readName();
        if (!isValidNcName(target) || target.toLowerCase() === 'xml') {
            throw new DCCXmlError('ERR_XML_SYNTAX', `Invalid or misplaced processing instruction '<?${target}' at line ${piLoc.line}, column ${piLoc.column}.`, piLoc);
        }
        if (pos < input.length && !startsWith('?>') && !isXmlWhitespace(input[pos] ?? '')) {
            throw new DCCXmlError('ERR_XML_SYNTAX', `Malformed processing instruction '<?${target}' at line ${piLoc.line}, column ${piLoc.column}.`, piLoc);
        }
        const endIdx = input.indexOf('?>', pos);
        if (endIdx < 0) {
            throw new DCCXmlError('ERR_XML_SYNTAX', `Unterminated processing instruction starting at line ${piLoc.line}, column ${piLoc.column}.`, piLoc);
        }
        advance(endIdx - pos + 2);
    };

    let declaration: XmlDeclaration | undefined;
    if (startsWith('<?xml') && (pos + 5 < input.length && (isXmlWhitespace(input[pos + 5] ?? '') || input[pos + 5] === '?'))) {
        declaration = parseXmlDeclaration();
    }

    const leadingComments:  XmlComment[] = [];
    const trailingComments: XmlComment[] = [];
    const stack:            OpenElementFrame[] = [];
    let root:               XmlElement | undefined;
    let elementCount = 0;

    const rootScope: Readonly<Record<string, string>> = Object.freeze({
        xml: XML_NAMESPACE_URI,
    });

    const finalizeFrame = (frame: OpenElementFrame): XmlElement =>
        Object.freeze({
            kind:                  'element',
            name:                  frame.name,
            attributes:            frame.attributes,
            namespaceDeclarations: frame.namespaceDeclarations,
            inScopeNamespaces:     frame.inScopeNamespaces,
            children:              Object.freeze(frame.children),
            location:              frame.location,
        });

    while (pos < input.length) {
        if (input[pos] !== '<') {
            const textLoc   = currentLocation();
            const nextLtIdx = input.indexOf('<', pos);
            const rawSlice  = nextLtIdx < 0 ? input.slice(pos) : input.slice(pos, nextLtIdx);
            advance(rawSlice.length);

            if (stack.length === 0) {
                if (rawSlice.trim().length > 0) {
                    throw new DCCXmlError(
                        'ERR_XML_SYNTAX',
                        `Unexpected character data outside root element at line ${textLoc.line}, column ${textLoc.column}.`,
                        textLoc,
                    );
                }
                continue;
            }

            const decoded = decodeEntities(rawSlice, textLoc, false);
            if (preserveWhitespace || decoded.trim().length > 0 || !/^[\s]+$/.test(rawSlice)) {
                // Note: even when preserveWhitespace is false, keep text inside leaf elements (e.g. `<si:value>1.0</si:value>`
                // or `<dcc:fileName> </dcc:fileName>`). We filter inter-element formatting whitespace only when an element also has element children, or keep all text and trim at consumer/mixed check.
                // Wait: keeping ALL non-empty text nodes when an element has no element children, and dropping pure-indentation text nodes around element children?
                // Let's keep decoded text nodes here and strip pure-indentation whitespace ONLY on elements that contain child elements when `!preserveWhitespace`!
                stack[stack.length - 1]?.children.push(xmlText(decoded, false, textLoc));
            } else {
                stack[stack.length - 1]?.children.push(xmlText(decoded, false, textLoc));
            }
            continue;
        }

        // Markup starting with '<'
        if (startsWith('<!--')) {
            const comment = parseComment();
            if (stack.length > 0) {
                stack[stack.length - 1]?.children.push(comment);
            } else if (root === undefined) {
                leadingComments.push(comment);
            } else {
                trailingComments.push(comment);
            }
            continue;
        }

        if (startsWith('<![CDATA[')) {
            const cdataLoc = currentLocation();
            if (stack.length === 0) {
                throw new DCCXmlError('ERR_XML_SYNTAX', `CDATA section is not permitted outside the root element at line ${cdataLoc.line}, column ${cdataLoc.column}.`, cdataLoc);
            }
            advance(9);
            const endIdx = input.indexOf(']]>', pos);
            if (endIdx < 0) {
                throw new DCCXmlError('ERR_XML_SYNTAX', `Unterminated CDATA section starting at line ${cdataLoc.line}, column ${cdataLoc.column}.`, cdataLoc);
            }
            const body = input.slice(pos, endIdx);
            advance(endIdx - pos + 3);
            stack[stack.length - 1]?.children.push(xmlText(body, true, cdataLoc));
            continue;
        }

        if (startsWith('<!DOCTYPE') || startsWith('<!ENTITY') || startsWith('<!ELEMENT') || startsWith('<!ATTLIST') || startsWith('<!NOTATION')) {
            const dtdLoc = currentLocation();
            throw new DCCXmlError(
                'ERR_XML_DTD_PROHIBITED',
                `DTD and entity declarations are strictly prohibited for security (line ${dtdLoc.line}, column ${dtdLoc.column}).`,
                dtdLoc,
            );
        }

        if (startsWith('<!')) {
            const bangLoc = currentLocation();
            throw new DCCXmlError('ERR_XML_SYNTAX', `Unsupported markup declaration at line ${bangLoc.line}, column ${bangLoc.column}.`, bangLoc);
        }

        if (startsWith('<?')) {
            skipProcessingInstruction();
            continue;
        }

        if (startsWith('</')) {
            const closeLoc = currentLocation();
            advance(2);
            const closeRawName = readName();
            skipWhitespace();
            if (input[pos] !== '>') {
                throw new DCCXmlError('ERR_XML_SYNTAX', `Expected '>' in closing tag '</${closeRawName}' at line ${line}, column ${column}.`, currentLocation());
            }
            advance(1);

            const openFrame = stack.pop();
            if (openFrame === undefined) {
                throw new DCCXmlError('ERR_XML_TAG_MISMATCH', `Unexpected closing tag '</${closeRawName}>' at line ${closeLoc.line}, column ${closeLoc.column}.`, closeLoc);
            }
            if (openFrame.rawName !== closeRawName) {
                throw new DCCXmlError(
                    'ERR_XML_TAG_MISMATCH',
                    `Mismatched closing tag '</${closeRawName}>' for '<${openFrame.rawName}>' (opened at line ${openFrame.location.line}, column ${openFrame.location.column}) at line ${closeLoc.line}, column ${closeLoc.column}.`,
                    closeLoc,
                );
            }

            if (!preserveWhitespace && openFrame.children.some(c => c.kind === 'element')) {
                // Strip indentation-only whitespace text nodes inside element-bearing containers,
                // while leaving mixed-content text intact if non-whitespace characters appear.
                const hasNonWhitespaceText = openFrame.children.some(c => c.kind === 'text' && !c.isCData && c.value.trim().length > 0);
                if (!hasNonWhitespaceText) {
                    for (let i = openFrame.children.length - 1; i >= 0; i--) {
                        const child = openFrame.children[i];
                        if (child?.kind === 'text' && !child.isCData && child.value.trim().length === 0) {
                            openFrame.children.splice(i, 1);
                        }
                    }
                }
            }

            const completed = finalizeFrame(openFrame);
            if (stack.length > 0) {
                stack[stack.length - 1]?.children.push(completed);
            } else {
                root = completed;
            }
            continue;
        }

        // Start tag `<name ...>` or `<name .../>`
        const openLoc = currentLocation();
        if (root !== undefined && stack.length === 0) {
            throw new DCCXmlError('ERR_XML_SYNTAX', `Multiple root elements are not permitted (line ${openLoc.line}, column ${openLoc.column}).`, openLoc);
        }

        elementCount += 1;
        if (elementCount > maxElements) {
            throw new DCCXmlError(
                'ERR_XML_LIMIT_EXCEEDED',
                `XML element count exceeds configured limit (${maxElements}) at line ${openLoc.line}, column ${openLoc.column}.`,
                openLoc,
            );
        }
        if (stack.length + 1 > maxDepth) {
            throw new DCCXmlError(
                'ERR_XML_LIMIT_EXCEEDED',
                `XML nesting depth (${stack.length + 1}) exceeds configured limit (${maxDepth}) at line ${openLoc.line}, column ${openLoc.column}.`,
                openLoc,
            );
        }

        advance(1); // '<'
        const rawTagName = readName();
        const tagParts   = splitQName(rawTagName, openLoc);
        if (tagParts.prefix === 'xmlns' || rawTagName === 'xmlns') {
            throw new DCCXmlError('ERR_XML_NAMESPACE_UNBOUND', `Element name '${rawTagName}' must not use reserved 'xmlns' prefix.`, openLoc);
        }

        const rawAttrs: RawAttr[]  = [];
        const seenRawAttrNames     = new Set<string>();
        let selfClosing            = false;

        while (pos < input.length) {
            const hadWs = isXmlWhitespace(input[pos] ?? '');
            skipWhitespace();
            if (startsWith('/>')) {
                selfClosing = true;
                advance(2);
                break;
            }
            if (input[pos] === '>') {
                advance(1);
                break;
            }
            if (!hadWs && rawAttrs.length > 0) {
                throw new DCCXmlError('ERR_XML_SYNTAX', `Missing whitespace between attributes at line ${line}, column ${column}.`, currentLocation());
            }

            if (rawAttrs.length + 1 > maxAttributesPerElement) {
                throw new DCCXmlError(
                    'ERR_XML_LIMIT_EXCEEDED',
                    `Element '<${rawTagName}>' exceeds maximum attributes per element (${maxAttributesPerElement}).`,
                    currentLocation(),
                );
            }

            const attrLoc     = currentLocation();
            const rawAttrName = readName();
            if (rawAttrName.length === 0) {
                throw new DCCXmlError('ERR_XML_SYNTAX', `Unexpected character '${input[pos] ?? 'EOF'}' inside tag '<${rawTagName}>' at line ${attrLoc.line}, column ${attrLoc.column}.`, attrLoc);
            }
            if (seenRawAttrNames.has(rawAttrName)) {
                throw new DCCXmlError('ERR_XML_DUPLICATE_ATTRIBUTE', `Duplicate attribute '${rawAttrName}' on '<${rawTagName}>' at line ${attrLoc.line}, column ${attrLoc.column}.`, attrLoc);
            }
            seenRawAttrNames.add(rawAttrName);

            skipWhitespace();
            if (input[pos] !== '=') {
                throw new DCCXmlError('ERR_XML_SYNTAX', `Expected '=' after attribute '${rawAttrName}' at line ${line}, column ${column}.`, currentLocation());
            }
            advance(1);
            skipWhitespace();
            const attrValue = readQuotedAttributeValue();
            rawAttrs.push({ rawName: rawAttrName, value: attrValue, location: attrLoc });
        }

        // First pass: collect xmlns declarations and build element scope
        const parentScope: Readonly<Record<string, string>> =
            stack.length > 0 ? (stack[stack.length - 1]?.inScopeNamespaces ?? rootScope) : rootScope;

        const nsDeclarations: XmlNamespaceDeclaration[] = [];
        let scopeCopy: Record<string, string> | undefined;

        for (const attr of rawAttrs) {
            if (attr.rawName === 'xmlns') {
                if (attr.value === XML_NAMESPACE_URI || attr.value === XMLNS_NAMESPACE_URI) {
                    throw new DCCXmlError('ERR_XML_NAMESPACE_UNBOUND', `Reserved namespace URI '${attr.value}' cannot be bound as default namespace.`, attr.location);
                }
                scopeCopy ??= { ...parentScope };
                if (attr.value.length === 0) {
                    delete scopeCopy[''];
                } else {
                    scopeCopy[''] = attr.value;
                }
                nsDeclarations.push(Object.freeze({ prefix: '', namespaceUri: attr.value, location: attr.location }));
            } else if (attr.rawName.startsWith('xmlns:')) {
                const declaredPrefix = attr.rawName.slice('xmlns:'.length);
                if (!isValidNcName(declaredPrefix) || declaredPrefix === 'xmlns') {
                    throw new DCCXmlError('ERR_XML_NAMESPACE_UNBOUND', `Invalid namespace prefix declaration '${attr.rawName}'.`, attr.location);
                }
                if (declaredPrefix === 'xml' && attr.value !== XML_NAMESPACE_URI) {
                    throw new DCCXmlError('ERR_XML_NAMESPACE_UNBOUND', `Prefix 'xml' can only be bound to '${XML_NAMESPACE_URI}'.`, attr.location);
                }
                if (declaredPrefix !== 'xml' && (attr.value === XML_NAMESPACE_URI || attr.value === XMLNS_NAMESPACE_URI)) {
                    throw new DCCXmlError('ERR_XML_NAMESPACE_UNBOUND', `Reserved namespace URI '${attr.value}' cannot be bound to prefix '${declaredPrefix}'.`, attr.location);
                }
                if (attr.value.length === 0) {
                    throw new DCCXmlError('ERR_XML_NAMESPACE_UNBOUND', `Prefixed namespace declaration 'xmlns:${declaredPrefix}' must not be empty in XML 1.0.`, attr.location);
                }
                scopeCopy ??= { ...parentScope };
                scopeCopy[declaredPrefix] = attr.value;
                nsDeclarations.push(Object.freeze({ prefix: declaredPrefix, namespaceUri: attr.value, location: attr.location }));
            }
        }

        const activeScope: Readonly<Record<string, string>> =
            scopeCopy !== undefined ? Object.freeze(scopeCopy) : parentScope;

        // Resolve element QName
        let elementNs: string;
        if (tagParts.prefix.length > 0) {
            const bound = activeScope[tagParts.prefix];
            if (bound === undefined) {
                throw new DCCXmlError(
                    'ERR_XML_NAMESPACE_UNBOUND',
                    `Unbound element namespace prefix '${tagParts.prefix}' on '<${rawTagName}>' at line ${openLoc.line}, column ${openLoc.column}.`,
                    openLoc,
                );
            }
            elementNs = bound;
        } else {
            elementNs = activeScope[''] ?? '';
        }
        const elementQName = qname(elementNs, tagParts.localName, tagParts.prefix);

        // Second pass: resolve non-xmlns attributes and detect expanded duplicate attributes
        const resolvedAttrs: XmlAttribute[] = [];
        const seenExpandedAttrs             = new Set<string>();

        for (const attr of rawAttrs) {
            if (attr.rawName === 'xmlns' || attr.rawName.startsWith('xmlns:')) {
                continue;
            }
            const parts = splitQName(attr.rawName, attr.location);
            let attrNs  = '';
            if (parts.prefix.length > 0) {
                const bound = activeScope[parts.prefix];
                if (bound === undefined) {
                    throw new DCCXmlError(
                        'ERR_XML_NAMESPACE_UNBOUND',
                        `Unbound attribute namespace prefix '${parts.prefix}' on '${attr.rawName}' at line ${attr.location.line}, column ${attr.location.column}.`,
                        attr.location,
                    );
                }
                attrNs = bound;
            }
            const expandedKey = `{${attrNs}}${parts.localName}`;
            if (seenExpandedAttrs.has(expandedKey)) {
                throw new DCCXmlError(
                    'ERR_XML_DUPLICATE_ATTRIBUTE',
                    `Duplicate expanded attribute '${expandedKey}' on '<${rawTagName}>' at line ${attr.location.line}, column ${attr.location.column}.`,
                    attr.location,
                );
            }
            seenExpandedAttrs.add(expandedKey);

            resolvedAttrs.push(Object.freeze({
                name:     qname(attrNs, parts.localName, parts.prefix),
                value:    attr.value,
                location: attr.location,
            }));
        }

        const frame: OpenElementFrame = {
            rawName:               rawTagName,
            name:                  elementQName,
            attributes:            Object.freeze(resolvedAttrs),
            namespaceDeclarations: Object.freeze(nsDeclarations),
            inScopeNamespaces:     activeScope,
            children:              [],
            location:              openLoc,
        };

        if (selfClosing) {
            const completed = finalizeFrame(frame);
            if (stack.length > 0) {
                stack[stack.length - 1]?.children.push(completed);
            } else {
                root = completed;
            }
        } else {
            stack.push(frame);
        }
    }

    if (stack.length > 0) {
        const unclosed = stack[stack.length - 1];
        throw new DCCXmlError(
            'ERR_XML_TAG_MISMATCH',
            `Unclosed XML element '<${unclosed?.rawName ?? ''}>' opened at line ${unclosed?.location.line ?? 1}, column ${unclosed?.location.column ?? 1}.`,
            unclosed?.location,
        );
    }

    if (root === undefined) {
        throw new DCCXmlError('ERR_XML_EMPTY', 'The XML document does not contain a root element.', { line: 1, column: 1 });
    }

    return Object.freeze({
        ...(declaration !== undefined ? { declaration } : {}),
        leadingComments:  Object.freeze(leadingComments),
        root,
        trailingComments: Object.freeze(trailingComments),
    });
}
