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
import { buildMatrix, matrixFile, type Requirement, validate } from '../scripts/traceability/matrix.js';
import { checkResults } from '../scripts/traceability/reporter.js';

const row: Requirement = {
    id: 'TEST-1', source: 'DCC', requirement: 'Reject DTDs', support: 'full',
    implementation: ['src/xml/parser.ts#parseXml'],
    tests: ['tests/xml/xml.test.ts#rejects DTDs, ENTITY declarations, and unknown entity references (XXE & Billion-Laughs defense)'],
};

describe('requirements traceability', () => {
    it('rebuilds the exact committed matrix and includes both active outcomes per rule', () => {
        expect(buildMatrix()).toBe(readFileSync(matrixFile, 'utf8'));
    });

    it('rejects gaps, duplicate identifiers and references to absent symbols or tests', () => {
        const check = (patch: Partial<Requirement>): void => { validate([{ ...row, ...patch }], new Set()); };
        expect(() => { validate([row, row], new Set()); }).toThrow('duplicate ID');
        expect(() => { check({ tests: [] }); }).toThrow('missing or duplicate tests');
        expect(() => { check({ support: 'partial' }); }).toThrow('Incomplete');
        expect(() => { check({ support: 'unsupported', limitation: ' ' }); }).toThrow('Incomplete');
        expect(() => { check({ implementation: ['src/xml/parser.ts#removed'] }); }).toThrow('unresolved');
        expect(() => { check({ tests: ['tests/xml/xml.test.ts#removed'] }); }).toThrow('unresolved');
        expect(() => { check({ tests: ['tests/../xml.test.ts#example'] }); }).toThrow('invalid');
    });

    it('requires an unambiguous passing execution even if the source reference exists', () => {
        const ref = 'tests/example.test.ts#required';
        const required = new Set([ref]);
        const ok = { ref, passed: true };
        expect(() => { checkResults(required, [ok]); }).not.toThrow();
        expect(() => { checkResults(required, []); }).toThrow('Missing');
        expect(() => { checkResults(required, [{ ref, passed: false }]); }).toThrow('did not pass');
        expect(() => { checkResults(required, [ok, ok]); }).toThrow('Ambiguous');
    });
});
