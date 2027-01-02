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
import { describe, expect, it } from 'vitest';
import { DCCSchema, DCCSchemaError, DCCSchematron, DCCXmlError, DigitalCalibrationCertificate, parseXml } from '../src/index.js';

const xml = readFileSync(new URL('./assets/minimal_v3.4.0.xml', import.meta.url), 'utf8');
const corrected = xml.replace('>1.0.0<', '>v1.0.0<');

describe('DCCSchematron', () => {
    it('keeps XSD and semantic validation separate for XML, document and model', () => {
        expect(DCCSchema.validate(xml).isValid).toBe(true);
        const result = DCCSchematron.validate(xml);
        expect(result.isValid).toBe(false);
        expect(result.findings.filter(f => f.role === 'error').map(f => f.id)).toEqual(['RELEASE']);
        expect(DCCSchematron.validate(parseXml(xml))).toEqual(result);
        expect(DigitalCalibrationCertificate.parse(xml).validateSchematron()).toEqual(result);
        expect(DCCSchematron.validate(corrected).isValid).toBe(true);
        expect(Object.isFrozen(result.findings)).toBe(true);
        expect(result.findings.every(f => Object.isFrozen(f))).toBe(true);
    });

    it('uses expanded names, XML whitespace and indexed attribute paths', () => {
        const input = '<digitalCalibrationCertificate xmlns="https://ptb.de/dcc" schemaVersion="3.4.0-rc.4">' +
            '<item id="a"/><item refId="a&#9;b"/><item xmlns="urn:other" id="b"/></digitalCalibrationCertificate>';
        const result = DCCSchematron.validate(input);
        expect(result.findings.map(f => f.id).sort()).toEqual(['REF-UNKNOWN', 'SPACE-REFID']);
        expect(result.findings.every(f => f.location.endsWith('/Q{https://ptb.de/dcc}item[2]/@Q{}refId'))).toBe(true);
    });

    it('retains the version guard and distinguishes warnings from errors', () => {
        const warning = DCCSchematron.validate(corrected.replace('<dcc:items>', '<dcc:items id="unused">'));
        expect(warning.isValid).toBe(true);
        expect(warning.findings.some(f => f.id === 'ID-UNUSED' && f.role === 'warning')).toBe(true);
        const missing = DCCSchematron.validate(corrected.replace('schemaVersion="3.4.0-rc.4"', ''));
        expect(missing.findings.filter(f => f.role === 'error').map(f => f.id)).toEqual(['VERSION']);
    });

    it('compares exact legacy ratios beyond binary and fixed decimal precision', () => {
        const ratio = '0.123456789012345678901234567890123456789';
        const source = '<digitalCalibrationCertificate xmlns="https://ptb.de/dcc" xmlns:s="https://ptb.de/si" schemaVersion="3.4.0-rc.4">' +
            '<quantity><s:real><s:value>-1</s:value><s:expandedUnc><s:uncertainty>' + ratio + '</s:uncertainty></s:expandedUnc></s:real>' +
            '<relativeUncertainty><relativeUncertaintySingle><s:value>' + ratio + '</s:value><s:unit>\\one</s:unit>' +
            '</relativeUncertaintySingle></relativeUncertainty></quantity></digitalCalibrationCertificate>';
        expect(DCCSchematron.validate(source).findings).toHaveLength(0);
        const rounded = DCCSchematron.validate(source.replace(ratio, ratio.slice(0, -1)));
        expect(rounded.findings.map(f => f.id)).toEqual(['REL-RATIO']);
        expect(rounded.isValid).toBe(true);

        // Scientific notation and huge exponents (O(1) comparison without 10n ** delta allocation)
        const sciValid = '<digitalCalibrationCertificate xmlns="https://ptb.de/dcc" xmlns:s="https://ptb.de/si" schemaVersion="3.4.0-rc.4">' +
            '<quantity><s:real><s:value>-2.0e2</s:value><s:expandedUnc><s:uncertainty>1.00E0</s:uncertainty></s:expandedUnc></s:real>' +
            '<relativeUncertainty><relativeUncertaintySingle><s:value>5.0e-1</s:value><s:unit>\\percent</s:unit>' +
            '</relativeUncertaintySingle></relativeUncertainty></quantity>' +
            '<quantity><s:real><s:value>4.0e3</s:value><s:expandedUnc><s:uncertainty>1.0e-1</s:uncertainty></s:expandedUnc></s:real>' +
            '<relativeUncertainty><relativeUncertaintySingle><s:value>2.5E1</s:value><s:unit>\\ppm</s:unit>' +
            '</relativeUncertaintySingle></relativeUncertainty></quantity>' +
            '<quantity><s:real><s:value>1e500000</s:value><s:expandedUnc><s:uncertainty>5e499998</s:uncertainty></s:expandedUnc></s:real>' +
            '<relativeUncertainty><relativeUncertaintySingle><s:value>5</s:value><s:unit>\\percent</s:unit>' +
            '</relativeUncertaintySingle></relativeUncertainty></quantity></digitalCalibrationCertificate>';
        expect(DCCSchematron.validate(sciValid).findings).toHaveLength(0);

        const sciMismatch = sciValid
            .replace('1.00E0', '2.00E0')
            .replace('5e499998', '6e499998');
        expect(DCCSchematron.validate(sciMismatch).findings.map(f => f.id)).toEqual(['REL-RATIO', 'REL-RATIO']);
    });

    it('compares tiny bounds, covariance products and SI prefixes exactly', () => {
        const source = String.raw`
            <digitalCalibrationCertificate xmlns="https://ptb.de/dcc" xmlns:s="https://ptb.de/si" schemaVersion="3.4.0-rc.4">
              <s:realInterval>
                <s:valueLowerBoundIncluded>2E-500</s:valueLowerBoundIncluded>
                <s:valueUpperBoundIncluded>1e-500</s:valueUpperBoundIncluded>
              </s:realInterval>
              <s:covarianceMatrixXMLList>
                <s:columnXMLList><s:covarianceXMLList>
                  <s:valueXMLList>1E-500 2e-500</s:valueXMLList><s:unitXMLList>\one</s:unitXMLList>
                </s:covarianceXMLList></s:columnXMLList>
                <s:columnXMLList><s:covarianceXMLList>
                  <s:valueXMLList>2E-500 1e-500</s:valueXMLList><s:unitXMLList>\one</s:unitXMLList>
                </s:covarianceXMLList></s:columnXMLList>
              </s:covarianceMatrixXMLList>
              <s:hybrid>
                <s:real><s:value>1</s:value><s:unit>\volt</s:unit></s:real>
                <s:real><s:value>999.999999999999999999999</s:value><s:unit>\milli\volt</s:unit></s:real>
              </s:hybrid>
            </digitalCalibrationCertificate>`;
        const result = DCCSchematron.validate(source);
        expect(result.findings.filter(f => f.role === 'error').map(f => f.id).sort()).toEqual(['COV-BOUND', 'RANGE-ORDER']);
        expect(result.findings.filter(f => f.role === 'warning').map(f => f.id)).toEqual(['HYBRID-VALUE']);
        const valid = source.replaceAll('2E-500', '1e-500').replace('2e-500', '1e-500').replace('999.999999999999999999999', '1000');
        expect(DCCSchematron.validate(valid).findings).toHaveLength(0);
    });

    it('rejects malformed, oversized, foreign and DTD-bearing XML', () => {
        expect(() => DCCSchematron.validate('<bad>')).toThrow(DCCXmlError);
        expect(() => DCCSchematron.validate(xml, { maxInputLength: 10 })).toThrow(DCCXmlError);
        expect(() => DCCSchematron.validate('<digitalCalibrationCertificate/>')).toThrow(DCCSchemaError);
        expect(() => DCCSchematron.validate('<!DOCTYPE x><x/>')).toThrow(DCCXmlError);
    });
});
