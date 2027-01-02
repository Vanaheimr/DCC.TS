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

import { describe, expect, it } from 'vitest';
import {
    DCCError,
    DCCMcborError,
    DCCMetrologyError,
    DCCModelError,
    DCCSchemaError,
    DCCSignatureError,
    DCCXmlError,
    DSIError,
} from '../src/index.js';

describe('DCCError hierarchy', () => {
    it('preserves code, message, location, path, and instanceof chain across all error subclasses', () => {
        const xmlErr = new DCCXmlError('ERR_XML_DTD_PROHIBITED', 'DTD is prohibited.', { line: 2, column: 5 });
        expect(xmlErr).toBeInstanceOf(Error);
        expect(xmlErr).toBeInstanceOf(DCCError);
        expect(xmlErr).toBeInstanceOf(DCCXmlError);
        expect(xmlErr.code).toBe('ERR_XML_DTD_PROHIBITED');
        expect(xmlErr.line).toBe(2);
        expect(xmlErr.column).toBe(5);
        expect(xmlErr.name).toBe('DCCXmlError');

        const dsiErr = new DSIError('ERR_DSI_UNIT_SYNTAX', 'Invalid unit.', { path: '/si:real/si:unit' });
        expect(dsiErr).toBeInstanceOf(DCCError);
        expect(dsiErr.path).toBe('/si:real/si:unit');

        const schemaErr = new DCCSchemaError('ERR_SCHEMA_VALIDATION', 'Schema mismatch.');
        expect(schemaErr).toBeInstanceOf(DCCError);

        const modelErr = new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'Missing coreData.', { cause: dsiErr });
        expect(modelErr).toBeInstanceOf(DCCError);
        expect(modelErr.cause).toBe(dsiErr);

        const mcborErr = new DCCMcborError('ERR_MCBOR_SIGNATURE', 'Invalid COSE signature.');
        expect(mcborErr).toBeInstanceOf(DCCError);
        expect(mcborErr.name).toBe('DCCMcborError');

        const sigErr = new DCCSignatureError('ERR_KEY_INVALID', 'Invalid key encoding.');
        expect(sigErr).toBeInstanceOf(DCCError);
        expect(sigErr.name).toBe('DCCSignatureError');

        const metErr = new DCCMetrologyError('ERR_METROLOGY_UNIT_MISMATCH', 'Reading and limit units differ.');
        expect(metErr).toBeInstanceOf(DCCError);
        expect(metErr.name).toBe('DCCMetrologyError');
        expect(metErr.code).toBe('ERR_METROLOGY_UNIT_MISMATCH');
    });
});
