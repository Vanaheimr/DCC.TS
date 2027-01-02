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

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    DCCSchema,
    attributeValue,
    childElements,
    parseXml,
} from '../../src/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const minimalXml = readFileSync(resolve(root, 'tests', 'assets', 'minimal_v3.4.0.xml'), 'utf8');

describe('DCCSchema and pure-TypeScript offline XSD 1.0 validator', () => {
    it('exposes all three bundled PTB XSD sources and expected namespaces/versions', () => {
        expect(DCCSchema.getSchemaSource().length).toBeGreaterThan(10_000);
        expect(DCCSchema.getSISchemaSource().length).toBeGreaterThan(50_000);
        expect(DCCSchema.getXmlDSigSchemaSource().length).toBeGreaterThan(5_000);

        const dccRoot = DCCSchema.loadSchemaDocument().root;
        const siRoot  = DCCSchema.loadSISchemaDocument().root;

        expect(dccRoot.name.namespaceUri).toBe(DCCSchema.XS_NAMESPACE_URI);
        expect(dccRoot.name.localName).toBe('schema');
        expect(attributeValue(dccRoot, 'targetNamespace')).toBe(DCCSchema.NAMESPACE_URI);
        expect(attributeValue(dccRoot, 'version')).toBe(DCCSchema.SCHEMA_VERSION);
        expect(DCCSchema.SCHEMA_VERSION.startsWith(DCCSchema.SCHEMA_FAMILY_VERSION)).toBe(true);

        expect(siRoot.name.namespaceUri).toBe(DCCSchema.XS_NAMESPACE_URI);
        expect(siRoot.name.localName).toBe('schema');
        expect(attributeValue(siRoot, 'targetNamespace')).toBe(DCCSchema.SI_NAMESPACE_URI);
        expect(attributeValue(siRoot, 'version')).toBe(DCCSchema.SI_SCHEMA_VERSION);
    });

    it('defines root digitalCalibrationCertificate element and the five DCC v3.4.0 sections', () => {
        const dccRoot = DCCSchema.loadSchemaDocument().root;
        const rootEl = childElements(dccRoot, DCCSchema.XS_NAMESPACE_URI, 'element')
            .find(e => attributeValue(e, 'name') === 'digitalCalibrationCertificate');
        const rootCt = childElements(dccRoot, DCCSchema.XS_NAMESPACE_URI, 'complexType')
            .find(ct => attributeValue(ct, 'name') === 'digitalCalibrationCertificateType');

        expect(rootEl).toBeDefined();
        expect(rootCt).toBeDefined();
        if (rootCt === undefined) {
            expect.unreachable();
        }

        const seq = childElements(rootCt, DCCSchema.XS_NAMESPACE_URI, 'sequence')[0];
        expect(seq).toBeDefined();
        if (seq === undefined) {
            expect.unreachable();
        }

        const sectionNames = childElements(seq, DCCSchema.XS_NAMESPACE_URI, 'element')
            .map(e => attributeValue(e, 'name'))
            .filter((n): n is string => n !== undefined);

        expect(sectionNames).toEqual([
            'reportTitle',
            'administrativeData',
            'measurementResults',
            'comment',
            'document',
        ]);
    });

    it('compiles all three namespaces offline into CompiledXsdSchemaSet', () => {
        const schemaSet = DCCSchema.getCompiledSchemaSet();
        expect(schemaSet.contains(DCCSchema.NAMESPACE_URI)).toBe(true);
        expect(schemaSet.contains(DCCSchema.SI_NAMESPACE_URI)).toBe(true);
        expect(schemaSet.contains(DCCSchema.XMLDSIG_NAMESPACE_URI)).toBe(true);
    });

    it('validates the official minimal_v3.4.0.xml document without errors or warnings', () => {
        const fromText = DCCSchema.validate(minimalXml);
        expect(fromText.isValid).toBe(true);
        expect(fromText.errors).toEqual([]);
        expect(fromText.warnings).toEqual([]);

        const parsedDoc = parseXml(minimalXml);
        const fromDoc = DCCSchema.validate(parsedDoc);
        expect(fromDoc.isValid).toBe(true);
        expect(fromDoc.errors).toEqual([]);
    });

    it('rejects legacy schemaVersion="3.2.1" and supports optional allowFinalReleaseVersion for "3.4.0"', () => {
        const legacyXml = minimalXml.replace('schemaVersion="3.4.0-rc.4"', 'schemaVersion="3.2.1"');
        const legacyRes = DCCSchema.validate(legacyXml);
        expect(legacyRes.isValid).toBe(false);
        expect(legacyRes.errors.some(e => e.includes('schemaVersion'))).toBe(true);
        expect(legacyRes.errors[0]).toMatch(/bundled PTB schema is DCC 3\.4\.0-rc\.4\.$/);

        const final340Xml = minimalXml.replace('schemaVersion="3.4.0-rc.4"', 'schemaVersion="3.4.0"');
        expect(DCCSchema.validate(final340Xml).isValid).toBe(false);
        expect(DCCSchema.validate(final340Xml).errors[0]).toContain('DCC 3.4.0-rc.4. Set allowFinalReleaseVersion');
        expect(DCCSchema.validate(final340Xml, { allowFinalReleaseVersion: true }).isValid).toBe(true);
    });

    it('rejects non-DCC root elements and DTD/XXE payloads safely', () => {
        const wrongRoot = DCCSchema.validate('<notACalibrationCertificate/>');
        expect(wrongRoot.isValid).toBe(false);
        expect(wrongRoot.errors.length).toBeGreaterThan(0);

        const dtdAttempt = DCCSchema.validate('<!DOCTYPE dcc:digitalCalibrationCertificate><dcc:digitalCalibrationCertificate xmlns:dcc="https://ptb.de/dcc"/>');
        expect(dtdAttempt.isValid).toBe(false);
        expect(dtdAttempt.errors[0]).toContain('DTD');
    });

    it('enforces xs:all, xs:sequence, xs:pattern, whiteSpace facets, substitutionGroups, XMLDSig, and xs:ID/IDREFS', () => {
        // 1. Rich valid certificate with reportTitle, substitutionGroup PIDs, id + refId, and XMLDSig envelope
        const richValidXml = `<?xml version="1.0" encoding="UTF-8"?>
<dcc:digitalCalibrationCertificate
    xmlns:dcc="https://ptb.de/dcc"
    xmlns:si="https://ptb.de/si"
    xmlns:ds="http://www.w3.org/2000/09/xmldsig#"
    schemaVersion="3.4.0-rc.4">
  <dcc:reportTitle>
    <dcc:content lang="en">Calibration Certificate</dcc:content>
  </dcc:reportTitle>
  <dcc:administrativeData>
    <!-- Customer placed first inside xs:all to verify order independence -->
    <dcc:customer>
      <dcc:name><dcc:content>Customer</dcc:content></dcc:name>
      <dcc:location><dcc:city>Berlin</dcc:city></dcc:location>
    </dcc:customer>
    <dcc:dccSoftware>
      <dcc:software id="sw_1">
        <dcc:name><dcc:content>@vanaheimr/dcc</dcc:content></dcc:name>
        <dcc:release>0.1.0</dcc:release>
        <dcc:type>library</dcc:type>
      </dcc:software>
    </dcc:dccSoftware>
    <dcc:coreData>
      <dcc:countryCodeISO3166_1>DE</dcc:countryCodeISO3166_1>
      <dcc:usedLangCodeISO639_1>en</dcc:usedLangCodeISO639_1>
      <dcc:mandatoryLangCodeISO639_1>en</dcc:mandatoryLangCodeISO639_1>
      <dcc:uniqueIdentifier>DCC-2026-0001</dcc:uniqueIdentifier>
      <dcc:beginPerformanceDate>2026-12-18</dcc:beginPerformanceDate>
      <dcc:endPerformanceDate>2026-12-19</dcc:endPerformanceDate>
      <dcc:performanceLocation>laboratory</dcc:performanceLocation>
    </dcc:coreData>
    <dcc:items>
      <dcc:item id="item_1">
        <dcc:name><dcc:content>DC Energy Meter</dcc:content></dcc:name>
        <dcc:identifications>
          <dcc:identification>
            <dcc:issuer>manufacturer</dcc:issuer>
            <dcc:value>SN-42</dcc:value>
          </dcc:identification>
        </dcc:identifications>
      </dcc:item>
    </dcc:items>
    <dcc:calibrationLaboratory>
      <dcc:contact>
        <dcc:name><dcc:content>PTB Lab</dcc:content></dcc:name>
        <dcc:location><dcc:city>Braunschweig</dcc:city></dcc:location>
      </dcc:contact>
    </dcc:calibrationLaboratory>
    <dcc:respPersons>
      <dcc:respPerson>
        <dcc:person><dcc:name><dcc:content>Dr. Metrology</dcc:content></dcc:name></dcc:person>
        <dcc:mainSigner>true</dcc:mainSigner>
      </dcc:respPerson>
    </dcc:respPersons>
  </dcc:administrativeData>
  <dcc:measurementResults>
    <dcc:measurementResult refId="item_1 sw_1">
      <dcc:name><dcc:content>DC Voltage Test</dcc:content></dcc:name>
      <dcc:results>
        <dcc:result>
          <dcc:name><dcc:content>Point 1</dcc:content></dcc:name>
          <dcc:data>
            <dcc:quantity refType="basic_measuredValue">
              <dcc:name><dcc:content>U_DC</dcc:content></dcc:name>
              <si:real>
                <si:quantityTypeQUDT>http://qudt.org/vocab/quantitykind/Voltage</si:quantityTypeQUDT>
                <si:value>800.00</si:value>
                <si:unit>\\volt</si:unit>
                <si:unitPidSIDF>https://si-digital-framework.org/SI/units/volt</si:unitPidSIDF>
                <si:measurementUncertaintyUnivariate>
                  <si:expandedMU>
                    <si:valueExpandedMU>0.12</si:valueExpandedMU>
                    <si:coverageFactor>2</si:coverageFactor>
                    <si:coverageProbability>0.95</si:coverageProbability>
                    <si:distribution>normal</si:distribution>
                  </si:expandedMU>
                </si:measurementUncertaintyUnivariate>
              </si:real>
            </dcc:quantity>
          </dcc:data>
        </dcc:result>
      </dcc:results>
    </dcc:measurementResult>
  </dcc:measurementResults>
  <ds:Signature Id="sig_1">
    <ds:SignedInfo>
      <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
      <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>
      <ds:Reference URI="">
        <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
        <ds:DigestValue>YWJjZA==</ds:DigestValue>
      </ds:Reference>
    </ds:SignedInfo>
    <ds:SignatureValue>YWJjZA==</ds:SignatureValue>
  </ds:Signature>
</dcc:digitalCalibrationCertificate>`;

        const validRes = DCCSchema.validate(richValidXml);
        expect(validRes.errors).toEqual([]);
        expect(validRes.isValid).toBe(true);

        // 2. Unresolved IDREF must fail
        const badIdRef = DCCSchema.validate(richValidXml.replace('refId="item_1 sw_1"', 'refId="item_1 missing_id"'));
        expect(badIdRef.isValid).toBe(false);
        expect(badIdRef.errors.some(e => e.includes('missing_id'))).toBe(true);

        // 3. Duplicate xs:ID must fail
        const dupId = DCCSchema.validate(richValidXml.replace('Id="sig_1"', 'Id="item_1"'));
        expect(dupId.isValid).toBe(false);
        expect(dupId.errors.some(e => e.includes('Duplicate xs:ID'))).toBe(true);

        // 4. Lowercase ISO 3166 country code must fail pattern [A-Z]{2}
        const badCountry = DCCSchema.validate(richValidXml.replace('>DE<', '>de<'));
        expect(badCountry.isValid).toBe(false);

        // 5. Coverage factor < 1 must fail si:kValueType pattern
        const badK = DCCSchema.validate(richValidXml.replace('<si:coverageFactor>2</si:coverageFactor>', '<si:coverageFactor>0.5</si:coverageFactor>'));
        expect(badK.isValid).toBe(false);

        // 6. Leading/trailing whitespace in dcc:notEmptyStringType (whiteSpace="preserve") must fail
        const badNotEmpty = DCCSchema.validate(richValidXml.replace('>DCC-2026-0001<', '> DCC-2026-0001 <'));
        expect(badNotEmpty.isValid).toBe(false);
    });
});
