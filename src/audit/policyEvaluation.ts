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

import { DigitalCalibrationCertificate } from '../dcc/certificate.js';
import { DSIReal } from '../dsi/real.js';
import { DCCError } from '../errors.js';
import { DCCMetrologyAudit, type DCCCalculation } from '../metrology/audit.js';
import { compileRule, type DCCAuditPolicyConfiguration } from './policyConfiguration.js';
import { DCCAuditReport, type DCCAuditData } from './report.js';
import type { DCCTrustProfile } from './trust.js';

/** Reasons are additive. A failed document check cannot be overridden by a measurement rule. */
export type DCCAuditPolicyReasonCode =
    | 'REVIEW_REQUIRED' | 'FORMAT_DENIED' | 'SCHEMA_SET_MISMATCH' | 'CERTIFICATE_INVALID'
    | 'NOT_AUTHENTICATED' | 'SIGNATURE_POLICY_FAILED' | 'ALGORITHM_DENIED' | 'SIGNER_QUORUM'
    | 'XSD_FAILED' | 'SCHEMATRON_FAILED' | 'WARNING' | 'QUANTITY_MISSING' | 'QUANTITY_AMBIGUOUS'
    | 'NOT_REAL' | 'UNIT_MISMATCH' | 'DECISION_UNAVAILABLE' | 'DECISION_DENIED';

export interface DCCAuditPolicyReason {
    readonly code: DCCAuditPolicyReasonCode;
    readonly ruleId?: string;
}

function documentChecks(config: DCCAuditPolicyConfiguration, data: DCCAuditData): DCCAuditPolicyReason[] {
    const reasons: DCCAuditPolicyReason[] = [];
    const { result } = data;
    if (!config.formats.includes(data.format)) reasons.push({ code: 'FORMAT_DENIED' });
    if (JSON.stringify(config.schemas) !== JSON.stringify(data.schemas)) reasons.push({ code: 'SCHEMA_SET_MISMATCH' });
    if (!result.allValid || result.integrity !== 'valid') reasons.push({ code: 'CERTIFICATE_INVALID' });
    if (!result.authenticated || result.keyTrust !== 'trusted') reasons.push({ code: 'NOT_AUTHENTICATED' });
    if (result.policyStatus !== 'valid') reasons.push({ code: 'SIGNATURE_POLICY_FAILED' });
    if (result.signatures.some(algorithm => !config.algorithms.includes(algorithm))) reasons.push({ code: 'ALGORITHM_DENIED' });
    const signers = new Set(data.signers.flatMap(s => s.integrity === 'valid' && s.spkiSha256 ? [s.spkiSha256] : []));
    if (signers.size < config.minimumSigners) reasons.push({ code: 'SIGNER_QUORUM' });
    if (result.schema !== 'valid') reasons.push({ code: 'XSD_FAILED' });
    if (config.validateSchematron && result.schematron !== 'valid') reasons.push({ code: 'SCHEMATRON_FAILED' });
    if (config.rejectWarnings && data.findings.some(f => f.severity === 'warning')) reasons.push({ code: 'WARNING' });
    return reasons;
}

function calculate(config: DCCAuditPolicyConfiguration, format: DCCAuditData['format'], source: Uint8Array,
                   reasons: DCCAuditPolicyReason[]): DCCCalculation[] {
    const certificate = format === 'DCC-XML'
        ? DigitalCalibrationCertificate.parseValidated(new TextDecoder('utf-8', { fatal: true }).decode(source))
        : DigitalCalibrationCertificate.parseAuto(source);
    const quantities = certificate.allQuantities();
    const calculations: DCCCalculation[] = [];
    for (const rule of config.decisions) {
        const ruleId = rule.id;
        const matches = rule.quantityId === null ? quantities : quantities.filter(q => q.id === rule.quantityId);
        const first = matches[0];
        if (!first || matches.length !== 1) {
            reasons.push({ code: first ? 'QUANTITY_AMBIGUOUS' : 'QUANTITY_MISSING', ruleId });
            continue;
        }
        const reading = first.value.kind === 'dsi' ? first.value.quantity : undefined;
        if (!(reading instanceof DSIReal)) {
            reasons.push({ code: 'NOT_REAL', ruleId });
            continue;
        }
        if (reading.unit.text !== rule.unit) {
            reasons.push({ code: 'UNIT_MISMATCH', ruleId });
            continue;
        }
        try {
            const trace = DCCMetrologyAudit.decision(rule.id, compileRule(rule), reading);
            calculations.push(trace);
            const status = trace.outputs['status'];
            if (status !== 'pass' && !(status === 'conditionalPass' && rule.acceptConditionalPass))
                reasons.push({ code: 'DECISION_DENIED', ruleId });
        } catch (cause) {
            if (!(cause instanceof DCCError) || cause.code.endsWith('_LIMIT_EXCEEDED')) throw cause;
            reasons.push({ code: 'DECISION_UNAVAILABLE', ruleId });
        }
    }
    return calculations;
}

export async function evaluate(config: DCCAuditPolicyConfiguration, format: DCCAuditData['format'], source: Uint8Array,
                               trust: DCCTrustProfile, externalAad: Uint8Array):
                               Promise<{ report: DCCAuditReport; reasons: DCCAuditPolicyReason[] }> {
    const settings = { trust, validateSchema: true, validateSchematron: config.validateSchematron, evidence: config.evidence };
    let report = format === 'DCC-XML' ? await DCCAuditReport.verifyXml(source, settings)
        : await DCCAuditReport.verifyMcbor(source, { ...settings, externalAad });
    const reasons: DCCAuditPolicyReason[] = [];
    const { result } = report.data;
    if (config.decisions.length && result.authenticated && result.allValid && result.schema === 'valid') {
        // Never use calculations or measurement values supplied by the stored report.
        const traces = calculate(config, format, source, reasons);
        if (traces.length) report = report.withCalculations(traces);
    }
    return { report, reasons: [...documentChecks(config, report.data), ...reasons] };
}
