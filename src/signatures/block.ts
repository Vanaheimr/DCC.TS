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
import { DCCSchema } from '../schemas/dccSchema.js';
import { childElements, type XmlElement } from '../xml/ast.js';
import { parseXml, type XmlParseLimits } from '../xml/parser.js';

const DCC = DCCSchema.NAMESPACE_URI;
const DS = DCCSchema.XMLDSIG_NAMESPACE_URI;

export function parseStandaloneSignatureBlock(rawSignatureXml: string, limits?: XmlParseLimits): XmlElement {
    try {
        return parseXml(rawSignatureXml, { preserveWhitespace: true, limits }).root;
    } catch (error) {
        if (!(error instanceof DCCXmlError) || error.code !== 'ERR_XML_NAMESPACE_UNBOUND') throw error;
        const wrapped = parseXml(
            `<dcc:wrapper xmlns:dcc="${DCC}" xmlns:ds="${DS}">${rawSignatureXml}</dcc:wrapper>`,
            { preserveWhitespace: true, limits },
        ).root;
        const first = childElements(wrapped)[0];
        if (first === undefined) {
            throw new DCCXmlError('ERR_XML_SYNTAX', 'Invalid XMLDSig <Signature> XML block.');
        }
        return first;
    }
}
