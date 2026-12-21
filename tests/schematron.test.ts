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
    });

    it('rejects malformed, oversized, foreign and DTD-bearing XML', () => {
        expect(() => DCCSchematron.validate('<bad>')).toThrow(DCCXmlError);
        expect(() => DCCSchematron.validate(xml, { maxInputLength: 10 })).toThrow(DCCXmlError);
        expect(() => DCCSchematron.validate('<digitalCalibrationCertificate/>')).toThrow(DCCSchemaError);
        expect(() => DCCSchematron.validate('<!DOCTYPE x><x/>')).toThrow(DCCXmlError);
    });
});
