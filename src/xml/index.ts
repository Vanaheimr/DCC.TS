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

export {
    XMLNS_NAMESPACE_URI,
    XML_NAMESPACE_URI,
    attributeValue,
    childElement,
    childElements,
    childText,
    createXmlDocument,
    createXmlElement,
    descendantElements,
    elementText,
    equalsQName,
    formatClarkName,
    formatQName,
    qname,
    resolveLexicalQName,
    textElement,
    xmlAttribute,
    xmlComment,
    xmlText,
    type CreateXmlElementOptions,
    type QName,
    type XmlAttribute,
    type XmlComment,
    type XmlDeclaration,
    type XmlDocument,
    type XmlElement,
    type XmlLocation,
    type XmlNamespaceDeclaration,
    type XmlNode,
    type XmlText,
} from './ast.js';

export {
    DEFAULT_XML_LIMITS,
    parseXml,
    type ResolvedXmlParseLimits,
    type XmlParseLimits,
    type XmlParseOptions,
} from './parser.js';

export {
    serializeXml,
    serializeXmlElement,
    type XmlWriteOptions,
} from './writer.js';
