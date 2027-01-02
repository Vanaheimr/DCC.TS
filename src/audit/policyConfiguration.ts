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

import { decode, jsonTextToCbor, mcborToJson } from '@vanaheimr/metrological-cbor';
import { DCCAuditError } from '../errors.js';
import { DCCConformity } from '../metrology/conformity.js';
import { DCCDecisionRule } from '../metrology/decisionRule.js';
import { DCCSignatureAlgorithm } from '../signatures/profiles.js';
import { deterministicCbor, snapshot, utf8 } from './encoding.js';
import type { DCCAuditData } from './report.js';
import { equal } from './wire.js';

/** One rule for a signed D-SI real. A null selector requires exactly one quantity in the certificate. */
export interface DCCAuditDecisionRule {
    readonly id: string;
    readonly quantityId: string | null;
    readonly unit: string;
    readonly lower: string | null;
    readonly upper: string | null;
    readonly expandedMultiplier: string | null;
    readonly mode: 'binary' | 'nonBinary';
    readonly acceptConditionalPass: boolean;
}

/** Independently authorized verification settings and acceptance criteria. All fields are explicit. */
export interface DCCAuditPolicyConfiguration {
    readonly version: 1;
    readonly id: string;
    readonly revision: string;
    readonly formats: readonly DCCAuditData['format'][];
    readonly schemas: DCCAuditData['schemas'];
    readonly trustSha256: string;
    /** A non-null pin requires a signed, replayed package for acceptance. */
    readonly reviewersSha256: string | null;
    readonly algorithms: readonly DCCSignatureAlgorithm[];
    readonly minimumSigners: number;
    readonly validateSchematron: boolean;
    readonly rejectWarnings: boolean;
    readonly evidence: DCCAuditData['evidence'];
    /** Calculations are emitted in this order. An empty list requests document checks only. */
    readonly decisions: readonly DCCAuditDecisionRule[];
}

const maxBytes = 65536;

export function invalidPolicy(message: string, cause?: unknown): never {
    throw new DCCAuditError('ERR_AUDIT_POLICY_INVALID', message, { cause });
}

function fields(value: unknown, names: string[]): asserts value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype ||
        Object.keys(value).length !== names.length || names.some(name => !Object.hasOwn(value, name)))
        invalidPolicy('Unexpected or missing policy fields. Expected ' + names.join(', ') + '.');
}

function identifier(value: unknown): string {
    if (typeof value !== 'string' || value.length > 256 || value.length === 0 || value.trim() !== value || /[\r\n\t]/.test(value))
        invalidPolicy('Invalid policy identifier or unit.');
    return value;
}

function digest(value: unknown): string {
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) invalidPolicy('Expected a lowercase SHA-256 digest.');
    return value;
}

function flag(value: unknown): boolean {
    if (typeof value !== 'boolean') invalidPolicy('Expected a boolean policy flag.');
    return value;
}

function selection<T extends string>(value: unknown, choices: readonly T[]): T {
    const found = choices.find(choice => value === choice);
    if (!found) invalidPolicy('Unknown policy option.');
    return found;
}

function allowList<T extends string>(value: unknown, choices: readonly T[]): T[] {
    if (!Array.isArray(value) || !value.length || value.length > choices.length) invalidPolicy('Invalid policy allowlist.');
    const list = Array.from(value, item => selection(item, choices));
    if (new Set(list).size !== list.length) invalidPolicy('Duplicate policy option.');
    return list.sort();
}

function decimal(value: unknown): string | null {
    if (value === null) return null;
    if (typeof value !== 'string' || value.length > 128 || !/^-?[0-9]+(?:\.[0-9]+)?$/.test(value))
        invalidPolicy('Policy limits must be exact decimal strings.');
    return value;
}

export function compileRule(rule: DCCAuditDecisionRule): DCCDecisionRule {
    return new DCCDecisionRule(new DCCConformity({
        ...(rule.lower === null ? {} : { lower: rule.lower }),
        ...(rule.upper === null ? {} : { upper: rule.upper }),
    }), rule.unit, rule.mode, rule.expandedMultiplier ?? undefined);
}

function decision(raw: unknown): DCCAuditDecisionRule {
    fields(raw, ['id', 'quantityId', 'unit', 'lower', 'upper', 'expandedMultiplier', 'mode', 'acceptConditionalPass']);
    const rule: DCCAuditDecisionRule = {
        id: identifier(raw['id']), quantityId: raw['quantityId'] === null ? null : identifier(raw['quantityId']),
        unit: identifier(raw['unit']), lower: decimal(raw['lower']), upper: decimal(raw['upper']),
        expandedMultiplier: decimal(raw['expandedMultiplier']), mode: selection(raw['mode'], ['binary', 'nonBinary']),
        acceptConditionalPass: flag(raw['acceptConditionalPass']),
    };
    if (rule.expandedMultiplier?.startsWith('-') || (rule.mode === 'binary' && rule.acceptConditionalPass))
        invalidPolicy('Inconsistent guard band or conditional acceptance.');
    compileRule(rule);
    return rule;
}

function schemas(raw: unknown): DCCAuditData['schemas'] {
    fields(raw, ['dccVersion', 'siVersion', 'dccSha256', 'siSha256', 'xmlDsigSha256', 'schematronSha256']);
    return {
        dccVersion: identifier(raw['dccVersion']), siVersion: identifier(raw['siVersion']),
        dccSha256: digest(raw['dccSha256']), siSha256: digest(raw['siSha256']),
        xmlDsigSha256: digest(raw['xmlDsigSha256']), schematronSha256: digest(raw['schematronSha256']),
    };
}

function normalize(raw: unknown): DCCAuditPolicyConfiguration {
    fields(raw, ['version', 'id', 'revision', 'formats', 'schemas', 'trustSha256', 'reviewersSha256',
        'algorithms', 'minimumSigners', 'validateSchematron', 'rejectWarnings', 'evidence', 'decisions']);
    const count = raw['minimumSigners'];
    const rules = raw['decisions'];
    if (raw['version'] !== 1 || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || count > 32 ||
        !Array.isArray(rules) || rules.length > 64) invalidPolicy('Unsupported version, signer count or rule count.');
    const decisions = Array.from(rules, decision);
    if (new Set(decisions.map(rule => rule.id)).size !== decisions.length) invalidPolicy('Duplicate policy decision ID.');
    const policy: DCCAuditPolicyConfiguration = {
        version: 1, id: identifier(raw['id']), revision: identifier(raw['revision']),
        formats: allowList(raw['formats'], ['DCC-XML', 'mCBOR-DCC']), schemas: schemas(raw['schemas']),
        trustSha256: digest(raw['trustSha256']),
        reviewersSha256: raw['reviewersSha256'] === null ? null : digest(raw['reviewersSha256']),
        algorithms: allowList(raw['algorithms'], Object.values(DCCSignatureAlgorithm)), minimumSigners: count,
        validateSchematron: flag(raw['validateSchematron']), rejectWarnings: flag(raw['rejectWarnings']),
        evidence: selection(raw['evidence'], ['digests', 'full']), decisions,
    };
    if (policy.trustSha256 === policy.reviewersSha256) invalidPolicy('Separate laboratory and reviewer profiles are required.');
    return snapshot(policy);
}

export function readPolicy(input: DCCAuditPolicyConfiguration | string | Uint8Array): DCCAuditPolicyConfiguration {
    try {
        if ((typeof input === 'string' || input instanceof Uint8Array) && input.length > maxBytes) invalidPolicy('Policy too large.');
        let raw: unknown = input;
        if (typeof input === 'string') {
            if (utf8(input).length > maxBytes) invalidPolicy('Policy too large.');
            // The lossless parser preserves duplicate keys until the JSON projection rejects them.
            raw = mcborToJson(jsonTextToCbor(input, { readings: 'none' }));
        } else if (input instanceof Uint8Array) {
            raw = mcborToJson(decode(input, { strict: true, limits: {
                maxItems: 2048, maxDepth: 6, maxArrayItems: 64, maxMapPairs: 16, maxStringBytes: 1024,
            } }));
        }
        const config = normalize(raw);
        if (utf8(JSON.stringify(config)).length > maxBytes) invalidPolicy('Policy too large.');
        if (input instanceof Uint8Array && !equal(input, deterministicCbor(config))) invalidPolicy('Non-canonical policy CBOR.');
        return config;
    } catch (cause) {
        if (cause instanceof DCCAuditError && cause.code === 'ERR_AUDIT_POLICY_INVALID') throw cause;
        invalidPolicy('Invalid audit policy.', cause);
    }
}
