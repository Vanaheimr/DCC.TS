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

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    DCCXmlError,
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
    parseXml,
    qname,
    resolveLexicalQName,
    serializeXml,
    textElement,
    xmlAttribute,
} from '../../src/index.js';
import { EMBEDDED_DCC_XSD, EMBEDDED_SI_FORMAT_XSD, EMBEDDED_XMLDSIG_XSD } from '../../src/schemas/v3.4.0.generated.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('Safe XML parser and deterministic writer', () => {
    it('parses and round-trips minimal_v3.4.0.xml and all three bundled PTB XSD schemas', () => {
        const minimalXml = readFileSync(resolve(root, 'tests', 'assets', 'minimal_v3.4.0.xml'), 'utf8');
        const doc = parseXml(minimalXml);

        expect(doc.declaration?.version).toBe('1.0');
        expect(doc.declaration?.encoding).toBe('UTF-8');
        expect(doc.leadingComments).toHaveLength(1);
        expect(doc.root.name.namespaceUri).toBe('https://ptb.de/dcc');
        expect(doc.root.name.localName).toBe('digitalCalibrationCertificate');
        expect(doc.root.name.prefix).toBe('dcc');
        expect(attributeValue(doc.root, 'schemaVersion')).toBe('3.4.0-rc.4');

        const admin = childElement(doc.root, 'https://ptb.de/dcc', 'administrativeData');
        expect(admin).toBeDefined();
        if (admin === undefined) {
            expect.unreachable();
        }
        const coreData = childElement(admin, 'https://ptb.de/dcc', 'coreData');
        expect(coreData).toBeDefined();
        if (coreData === undefined) {
            expect.unreachable();
        }
        expect(childText(coreData, 'https://ptb.de/dcc', 'countryCodeISO3166_1')).toBe('DE');
        expect(descendantElements(doc.root, 'https://ptb.de/dcc', 'content').length).toBeGreaterThanOrEqual(6);

        const serialized = serializeXml(doc);
        const reparsed = parseXml(serialized);
        expect(serializeXml(reparsed)).toBe(serialized);

        // Parse all three embedded PTB XSD schemas (thousands of lines of complex XML + namespaces)
        const dccXsdDoc = parseXml(EMBEDDED_DCC_XSD);
        const siXsdDoc = parseXml(EMBEDDED_SI_FORMAT_XSD);
        const dsigXsdDoc = parseXml(EMBEDDED_XMLDSIG_XSD);

        expect(dccXsdDoc.root.name.localName).toBe('schema');
        expect(attributeValue(dccXsdDoc.root, 'version')).toBe('3.4.0-rc.4');
        expect(siXsdDoc.root.name.localName).toBe('schema');
        expect(attributeValue(siXsdDoc.root, 'version')).toBe('2.3.0');
        expect(dsigXsdDoc.root.name.localName).toBe('schema');
    });

    it('rejects DTDs, ENTITY declarations, and unknown entity references (XXE & Billion-Laughs defense)', () => {
        const xxeXml = `<?xml version="1.0"?>
<!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
<foo>&xxe;</foo>`;

        expect(() => parseXml(xxeXml)).toThrow(DCCXmlError);
        try {
            parseXml(xxeXml);
        } catch (err) {
            expect((err as DCCXmlError).code).toBe('ERR_XML_DTD_PROHIBITED');
            expect((err as DCCXmlError).line).toBe(2);
        }

        expect(() => parseXml('<root>&unknownEntity;</root>')).toThrow(
            expect.objectContaining({ code: 'ERR_XML_ENTITY_UNKNOWN' }),
        );
    });

    it('handles namespaces, default namespace reset, entities, CDATA, QName resolution, and helpers', () => {
        const xml = `\uFEFF<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<?xml-stylesheet type="text/xsl" href="dcc.xsl"?>
<dcc:root xmlns:dcc="https://ptb.de/dcc" xmlns="https://example.org/default" attr="a&amp;b&#x20;&#65;">
  <child xmlns="">plain &lt;text&gt;</child>
  <dcc:raw><![CDATA[<not-a-tag>&literal]]></dcc:raw>
</dcc:root>`;

        const doc = parseXml(xml);
        expect(doc.declaration?.standalone).toBe('yes');
        expect(attributeValue(doc.root, 'attr')).toBe('a&b A');

        const [firstChild, secondChild] = childElements(doc.root);
        expect(firstChild).toBeDefined();
        expect(secondChild).toBeDefined();
        if (firstChild === undefined || secondChild === undefined) {
            expect.unreachable();
        }
        expect(firstChild.name.namespaceUri).toBe('');
        expect(firstChild.name.localName).toBe('child');
        expect(elementText(firstChild)).toBe('plain <text>');

        expect(secondChild.name.namespaceUri).toBe('https://ptb.de/dcc');
        expect(elementText(secondChild)).toBe('<not-a-tag>&literal');

        const resolved = resolveLexicalQName(doc.root, 'dcc:textType');
        expect(resolved).toBeDefined();
        if (resolved === undefined) {
            expect.unreachable();
        }
        expect(formatQName(resolved)).toBe('dcc:textType');
        expect(formatClarkName(resolved)).toBe('{https://ptb.de/dcc}textType');
        expect(equalsQName(resolved, qname('https://ptb.de/dcc', 'textType', 'other'))).toBe(true);

        // Programmatic construction automatically emits required xmlns declarations
        const built = createXmlDocument(
            createXmlElement(qname('https://ptb.de/si', 'real', 'si'), {
                attributes: [xmlAttribute('id', 'q1')],
                children: [
                    textElement('https://ptb.de/si', 'value', 'si', '800.00'),
                    textElement('https://ptb.de/si', 'unit', 'si', '\\volt'),
                ],
            }),
        );
        const builtXml = serializeXml(built, { pretty: false, includeDeclaration: false });
        expect(builtXml).toBe('<si:real xmlns:si="https://ptb.de/si" id="q1"><si:value>800.00</si:value><si:unit>\\volt</si:unit></si:real>');
    });

    it('enforces resource limits and strict XML 1.0 syntax checks', () => {
        expect(() => parseXml('   ')).toThrow(expect.objectContaining({ code: 'ERR_XML_EMPTY' }));
        expect(() => parseXml('<a></b>')).toThrow(expect.objectContaining({ code: 'ERR_XML_TAG_MISMATCH' }));
        expect(() => parseXml('<a><b></a>')).toThrow(expect.objectContaining({ code: 'ERR_XML_TAG_MISMATCH' }));
        expect(() => parseXml('<a x="1" x="2"/>')).toThrow(expect.objectContaining({ code: 'ERR_XML_DUPLICATE_ATTRIBUTE' }));
        expect(() => parseXml('<p:a xmlns:p="urn:1" xmlns:q="urn:1" p:k="1" q:k="2"/>')).toThrow(
            expect.objectContaining({ code: 'ERR_XML_DUPLICATE_ATTRIBUTE' }),
        );
        expect(() => parseXml('<unbound:a/>')).toThrow(expect.objectContaining({ code: 'ERR_XML_NAMESPACE_UNBOUND' }));
        expect(() => parseXml('<a attr="bad < char"/>')).toThrow(expect.objectContaining({ code: 'ERR_XML_SYNTAX' }));
        expect(() => parseXml('<a>bad ]]> sequence</a>')).toThrow(expect.objectContaining({ code: 'ERR_XML_SYNTAX' }));
        expect(() => parseXml('<!-- illegal -- double dash --><a/>')).toThrow(expect.objectContaining({ code: 'ERR_XML_SYNTAX' }));

        expect(() => parseXml('<a><b><c/></b></a>', { limits: { maxDepth: 2 } })).toThrow(
            expect.objectContaining({ code: 'ERR_XML_LIMIT_EXCEEDED' }),
        );
        expect(() => parseXml('<a><b/><c/></a>', { limits: { maxElements: 2 } })).toThrow(
            expect.objectContaining({ code: 'ERR_XML_LIMIT_EXCEEDED' }),
        );
        expect(() => parseXml('<a x="1" y="2"/>', { limits: { maxAttributesPerElement: 1 } })).toThrow(
            expect.objectContaining({ code: 'ERR_XML_LIMIT_EXCEEDED' }),
        );
        expect(() => parseXml('<aaaa/>', { limits: { maxInputLength: 4 } })).toThrow(
            expect.objectContaining({ code: 'ERR_XML_LIMIT_EXCEEDED' }),
        );
    });
});
