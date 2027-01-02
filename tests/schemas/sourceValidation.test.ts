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
import {
    DCCSchema, DCCSchemaError, DCCValidationError, DCCValidationResult, DCCXmlError, DCCXmlSignature,
    DigitalCalibrationCertificate as Certificate, isValidXsdDateTime, parseXml,
} from '../../src/index.js';
import { DCCKey } from '../../src/crypto.js';

const xml = readFileSync(new URL('../assets/minimal_v3.4.0.xml', import.meta.url), 'utf8');
const corrected = xml.replace('>1.0.0<', '>v1.0.0<');
const value = '<si:value>1.00</si:value>';
const reading = xml.replace(/<dcc:text>[\s\S]*?<\/dcc:text>/,
    '<dcc:quantity xmlns:si="https://ptb.de/si"><si:real>' + value +
    '<si:unit>\\metre</si:unit></si:real></dcc:quantity>');
const duplicate = reading.replace(value, value + '<si:value>2.00</si:value>');

describe('source validation before model construction', () => {
    it('distinguishes a normalized valid model from an invalid original measurement', () => {
        expect(Certificate.parseValidated(reading).toXmlString()).toContain(value);
        expect(Certificate.parse(duplicate).validate().isValid).toBe(true);
        const result = DCCSchema.validate(duplicate);
        expect(result.findings).toHaveLength(1);
        const finding = result.findings[0];
        expect(finding).toMatchObject({
            source: 'XSD', severity: 'error', code: 'XSD_CHILD_SEQUENCE', actual: '{https://ptb.de/si}value',
        });
        expect(finding?.path).toMatch(/\/Q\{https:\/\/ptb.de\/si\}value\[2\]$/);
        expect(finding?.line).toBeGreaterThan(1);
        expect(finding?.column).toBeGreaterThan(1);
        expect(result.errors).toEqual([finding?.message]);
        expect(Object.isFrozen(result.findings)).toBe(true);
        expect(Object.isFrozen(finding)).toBe(true);
        try {
            Certificate.parseValidated(duplicate);
            expect.unreachable();
        } catch (error) {
            if (!(error instanceof DCCValidationError)) throw error;
            expect(error).toBeInstanceOf(DCCSchemaError);
            expect(error.code).toBe('ERR_SCHEMA_VALIDATION');
            expect(error.path).toBe(finding?.path);
            expect(error.result).toEqual(result);
        }
    });

    it.each([
        ['duplicate singleton', xml.replace('</dcc:uniqueIdentifier>', '</dcc:uniqueIdentifier><dcc:uniqueIdentifier>Other</dcc:uniqueIdentifier>')],
        ['unknown element', xml.replace('<dcc:items>', '<dcc:unknown/><dcc:items>')],
        ['duplicate xs:all member', xml.replace('<dcc:items>', '<dcc:items/><dcc:items>')],
        ['out of order', reading.replace(value, '').replace('</si:unit>', '</si:unit>' + value)],
        ['non-XML whitespace between elements', xml.replace('<dcc:items>', '\u00A0<dcc:items>')],
        ['unknown attribute', xml.replace('<dcc:items>', '<dcc:items extra="test">')],
    ])('rejects %s through every strict XML entry point', (_, input) => {
        const document = parseXml(input);
        for (const source of [input, document, document.root]) {
            expect(() => Certificate.parseValidated(source)).toThrow(DCCValidationError);
            expect(() => Certificate.parse(source, { strict: true })).toThrow(DCCValidationError);
            expect(Certificate.tryParse(source, { strict: true })).toBeUndefined();
        }
        expect(() => Certificate.parseAuto(new TextEncoder().encode(input), { xml: { strict: true } }))
            .toThrow(DCCValidationError);
    });

    it('refuses to sign text that only JavaScript treats as whitespace', async () => {
        const signingKey = await DCCKey.generateKey('ed25519');
        const input = xml.replace('<dcc:items>', '\u3000<dcc:items>');
        expect(DCCSchema.validate(input).findings[0]).toMatchObject({ source: 'XSD', code: 'XSD_UNEXPECTED_TEXT' });
        await expect(DCCXmlSignature.sign(input, { signingKey })).rejects.toMatchObject({ code: 'ERR_SIGNATURE_INVALID' });
        await expect(DCCXmlSignature.sign(xml, { signingKey })).resolves.toContain('Signature');
    });

    it('names the schema version required for XML signatures', async () => {
        const signingKey = await DCCKey.generateKey('ed25519');
        for (const [input, found] of [
            [xml.replace('"3.4.0-rc.4"', '"3.4.0"'), "'3.4.0'"], [xml.replace('schemaVersion="3.4.0-rc.4"', ''), 'none'],
        ] as const) {
            await expect(DCCXmlSignature.sign(input, { signingKey })).rejects.toMatchObject({
                code: 'ERR_SIGNATURE_INVALID', message: `XML signatures require schemaVersion '3.4.0-rc.4', found ${found}`,
            });
        }
        await expect(DCCXmlSignature.sign('<a/>', { signingKey })).rejects.toThrow('digitalCalibrationCertificate root element');
    });

    it('preserves parser errors and resource limits', () => {
        const dtd = '<!DOCTYPE dcc><dcc/>';
        expect(() => Certificate.parseValidated(dtd)).toThrow(DCCXmlError);
        expect(DCCSchema.validate(dtd).findings[0]).toMatchObject({
            source: 'XML', severity: 'error', code: 'ERR_XML_DTD_PROHIBITED', line: 1, column: 1,
        });
        const xmlLimits = { maxDepth: 2 };
        expect(() => Certificate.parseValidated(xml, { xmlLimits })).toThrow(DCCXmlError);
        expect(DCCSchema.validate(xml, { xmlLimits }).findings[0]?.code).toBe('ERR_XML_LIMIT_EXCEEDED');
        expect(Certificate.tryParse(xml, { strict: true, limits: xmlLimits })).toBeUndefined();
    });

    it('runs the rc.4 profile only when requested and after XSD success', () => {
        expect(Certificate.parseValidated(xml).validate().isValid).toBe(true);
        expect(() => Certificate.parseValidated(xml, { schematron: true })).toThrow(DCCValidationError);
        expect(Certificate.tryParse(xml, { strict: { schematron: true } })).toBeUndefined();
        const combined = DCCSchema.validate(xml, { schematron: true });
        expect(combined.findings[0]).toMatchObject({ code: 'RELEASE', source: 'Schematron', severity: 'error' });
        expect(combined.errors).toEqual([combined.findings[0]?.message]);
        expect(DCCSchema.validate(duplicate, { schematron: true }).findings.map(f => f.source)).toEqual(['XSD']);
        const warning = DCCSchema.validate(corrected, { schematron: true });
        expect(warning.isValid).toBe(true);
        expect(warning.warnings.length).toBeGreaterThan(0);
        expect(Certificate.parseValidated(corrected, { schematron: true }).validateSchematron().isValid).toBe(true);
        const final = corrected.replace('schemaVersion="3.4.0-rc.4"', 'schemaVersion="3.4.0"');
        expect(Certificate.parseValidated(final, { allowFinalReleaseVersion: true }).schemaVersion).toBe('3.4.0');
        expect(DCCSchema.validate(final, { allowFinalReleaseVersion: true, schematron: true }).findings[0]?.code)
            .toBe('VERSION');
    });

    it('tracks paths for deferred references and retains the legacy constructor', () => {
        const missing = corrected.replace('<dcc:items>', '<dcc:items refId="missing">');
        const issue = DCCSchema.validate(missing).findings.find(f => f.code === 'XSD_UNRESOLVED_IDREF');
        expect(issue?.path).toContain('items[1]/@Q{}refId');
        expect(issue?.actual).toBe('missing');
        const result = new DCCValidationResult(['bad'], ['deprecated']);
        expect(result.errors).toEqual(['bad']);
        expect(result.warnings).toEqual(['deprecated']);
        expect(result.findings.map(f => f.severity)).toEqual(['error', 'warning']);
    });

    it('retains the original signature block and canonical bytes', async () => {
        const key = await DCCKey.generateKey('ed25519');
        try {
            const signed = await Certificate.parseValidated(xml).signToXmlString({ signingKey: key });
            const strict = Certificate.parseValidated(signed);
            expect(strict.toCanonicalXmlString()).toBe(signed);
            expect(strict.toMcborBytes()).toEqual(Certificate.parse(signed).toMcborBytes());
        } finally {
            key.destroy();
        }
    });
});

describe('XSD 1.0 calendar boundaries across schema and model', () => {
    it.each([
        ['0000-01-01', false], ['-0000-01-01', false], ['02026-01-01', false],
        ['-0001-01-01', true], ['1900-02-29', false], ['2000-02-29', true],
        ['2026-04-31', false], ['2026-00-01', false], ['2026-13-01', false],
        ['2026-12-01+14:01', false], ['2026-12-01-14:00', true],
        ['100000000000000000000004-02-29', true], ['100000000000000000000005-02-29', false],
    ] as const)('checks calendar date %s', (date, valid) => {
        const input = xml.replace('2026-01-01', date);
        const result = DCCSchema.validate(input);
        expect(result.isValid).toBe(valid);
        expect(Certificate.tryParse(input) !== undefined).toBe(valid);
        if (!valid) expect(result.findings[0]).toMatchObject({ expected: 'xs:date', actual: date });
    });

    it.each([
        ['2026-01-01T24:00:00Z', true], ['2026-01-01T24:00:00.000Z', true],
        ['2026-01-01T24:00:00.001Z', false], ['2026-01-01T24:01:00Z', false],
        ['2026-01-01T23:59:59.999999999999+14:00', true], ['2026-01-01T12:00:00-14:01', false],
        ['2026-01-01T12:60:00', false], ['2026-01-01T12:34:60', false],
        ['2026-02-29T00:00:00', false], ['0000-01-01T00:00:00', false],
        ['02026-01-01T00:00:00', false], ['2026-01-01', false],
    ] as const)('checks timestamp %s', (date, valid) => {
        const input = reading.replace('</si:real>', '<si:dateTime>' + date + '</si:dateTime></si:real>');
        expect(DCCSchema.validate(input).isValid).toBe(valid);
        expect(isValidXsdDateTime(date)).toBe(valid);
        expect(Certificate.tryParse(input) !== undefined).toBe(valid);
    });
});
