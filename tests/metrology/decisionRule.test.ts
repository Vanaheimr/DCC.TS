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
import { DCCDecisionRule, DCCConformity, DCCMetrologyError, DCCQuantity, DCCStatementMetaData, DSIExpandedMU, DSIReal } from '../../src/index.js';

const unit = '\\volt';
const limits = DCCConformity.guarded({ lower: -1, upper: 1 }, '.2');
const reading = (value: string, u = '.2'): DSIReal => new DSIReal({ value, unit, uncertainty:
    new DSIExpandedMU({ valueExpandedMU: u, coverageFactor: 2, distribution: 'normal' }) });

describe('ILAC-G8 and JCGM 106 decision statements', () => {
    it('assigns both edges of each conditional region', () => {
        const rule = new DCCDecisionRule(limits, unit, 'nonBinary');
        for (const sign of ['-', '']) {
            expect(rule.decide(reading(sign + '.79'))).toBe('pass');
            expect(rule.decide(reading(sign + '.8'))).toBe('conditionalPass');
            expect(rule.decide(reading(sign + '1'))).toBe('conditionalPass');
            expect(rule.decide(reading(sign + '1.2'))).toBe('conditionalFail');
            expect(rule.decide(reading(sign + '1.21'))).toBe('fail');
        }
        expect(new DCCDecisionRule(limits, unit).decide(reading('.8'))).toBe('pass');
        expect(new DCCDecisionRule(limits, unit, 'passOnly').decide(reading('.9'))).toBe('noPass');
        expect(new DCCDecisionRule(limits, unit, 'failOnly').decide(reading('.7'))).toBe('noFail');
    });

    it('computes one guard per reading and checks the ordered references', () => {
        const rule = new DCCDecisionRule(new DCCConformity({ upper: 1 }), unit, 'nonBinary', '.5');
        const a = new DCCQuantity({ value: reading('.85'), id: 'a' });
        const b = new DCCQuantity({ value: reading('.85', '.4'), id: 'b' });
        const statement = rule.createStatement([a, b]);
        expect(statement.conformityXMLList).toEqual(['pass', 'conditionalPass']);
        expect(rule.matches(statement, [a, b])).toBe(true);
        expect(rule.matches(statement, [b, a])).toBe(false);
        expect(rule.matches(new DCCStatementMetaData({ refId: statement.refId, conformityXMLList: statement.conformityXMLList, convention: 'other' }), [a, b])).toBe(false);
        expect(rule.createStatement([a]).conformity).toBe('pass');
        expect(rule.limitsFor(reading('.85')).assessNormalReading(reading('.85'), unit).accepted).toBe(true);
        expect(() => rule.createStatement([])).toThrow(DCCMetrologyError);
        expect(() => rule.createStatement([a, a])).toThrow(DCCMetrologyError);
        expect(() => rule.createStatement([new DCCQuantity({ value: reading('0') })])).toThrow(DCCMetrologyError);
        expect(() => rule.decide(new DSIReal({ value: 1, unit }))).toThrow(DCCMetrologyError);
        expect(() => rule.decide(new DSIReal({ value: 1, unit: '\\ampere' }))).toThrow(DCCMetrologyError);
        expect(() => new DCCDecisionRule(limits, unit, 'binary', '1')).toThrow(DCCMetrologyError);
        expect(() => new DCCDecisionRule(new DCCConformity({ upper: 1 }), unit, 'nonBinary', -1)).toThrow(DCCMetrologyError);
    });
});
