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

import { cbor } from '@vanaheimr/metrological-cbor';
import { DCCAuditError } from '../errors.js';
import { encodeDeterministic } from '../mcbor/cose.js';
import type { DCCSignatureResult } from '../signatures/result.js';
import { deterministicCbor, sha256, snapshot } from './encoding.js';
import { DCCAuditReport, type DCCAuditData, type DCCAuditOptions } from './report.js';
import { signProof, verifyProof, type DCCAuditSigningOptions } from './signature.js';
import type { DCCTrustProfile } from './trust.js';
import { bound, bytesOf, envelope, equal, invalid, PACKAGE_LIMIT, PROOF_LIMIT, REPORT_LIMIT, tuple } from './wire.js';

type Format = DCCAuditData['format'];

/** Offline package limits apply in addition to the report's own decoder limits. */
export interface DCCAuditPackageOptions {
    /** Independently approved certificate keys and policy. */
    readonly trust: DCCTrustProfile;
    /** Independently approved reviewers, in a separate trust domain. */
    readonly reviewers: DCCTrustProfile;
    /** May lower the fixed 64 MiB container limit. */
    readonly maxPackageBytes?: number;
}

export interface DCCAuditPackageInput extends DCCAuditSigningOptions {
    /** Original COSE AAD, if any. XML has no external AAD. */
    readonly externalAad?: Uint8Array;
}

export interface DCCAuditManifest {
    readonly version: 1;
    readonly format: Format;
    readonly entries: readonly { readonly name: string; readonly length: number; readonly sha256: string }[];
}

/** Reviewer-authenticated evidence. The DCC and the calculations still require replay. */
export interface DCCAuditEvidence {
    readonly manifest: DCCAuditManifest;
    readonly source: Uint8Array;
    readonly externalAad: Uint8Array;
    readonly reportBytes: Uint8Array;
    readonly reportSignature: Uint8Array;
    readonly review: DCCSignatureResult;
}

/** A matching replay can reproduce a negative certificate result. Inspect report.data.result. */
export interface DCCAuditReplay extends DCCAuditEvidence {
    readonly report: DCCAuditReport;
}

const names = ['source', 'externalAad', 'report', 'certificateTrust', 'reviewerTrust', 'reportSignature'] as const;

async function manifestFor(format: Format, parts: readonly Uint8Array[]): Promise<DCCAuditManifest> {
    const entries = [];
    for (const [i, name] of names.entries()) {
        const part = parts[i];
        if (!part) invalid('Missing audit component.');
        entries.push({ name, length: part.length, sha256: await sha256(part) });
    }
    return snapshot({ version: 1, format, entries });
}

function mismatch(message: string): never {
    throw new DCCAuditError('ERR_AUDIT_REPLAY_MISMATCH', message);
}

async function create(report: DCCAuditReport, original: Uint8Array, options: DCCAuditPackageInput): Promise<Uint8Array> {
    const { format, trust, source, externalAad } = report.data;
    if (!trust) invalid('A portable report requires an explicit certificate trust profile.');
    const { reviewers } = options;
    bound(options.signers.length, 32);
    const signing = { reviewers, signers: options.signers.map(({ id, key }) => ({ id, key })) };
    const aadLength = options.externalAad?.length ?? 0;
    bound(original.length + aadLength, PACKAGE_LIMIT);
    if (format === 'DCC-XML' && aadLength) invalid('XML cannot have external AAD.');
    const bytes = new Uint8Array(original);
    const aad = options.externalAad ? new Uint8Array(options.externalAad) : new Uint8Array();
    if (bytes.length !== source.length || await sha256(bytes) !== source.sha256) mismatch('Original certificate differs.');
    if (externalAad ? await sha256(aad) !== externalAad.sha256 : aadLength !== 0) mismatch('External AAD differs.');
    const reportBytes = report.toCbor();
    const parts = [bytes, aad, reportBytes, deterministicCbor(trust.configuration), deterministicCbor(reviewers.configuration)];
    bound(parts.reduce((sum, part) => sum + part.length, 0), PACKAGE_LIMIT);
    parts.push(await signProof('report', reportBytes, signing));
    const manifest = deterministicCbor(await manifestFor(format, parts));
    const proof = await signProof('manifest', manifest, signing);
    const result = encodeDeterministic(cbor.array([
        cbor.text('DCC-Audit-Package'), cbor.int(1), cbor.text(format),
        ...parts.map(part => cbor.bytes(part)), cbor.bytes(manifest), cbor.bytes(proof),
    ]));
    bound(result.length, PACKAGE_LIMIT);
    return result;
}

async function open(input: Uint8Array, options: DCCAuditPackageOptions): Promise<DCCAuditEvidence> {
    const { reviewers, trust, maxPackageBytes = PACKAGE_LIMIT } = options;
    bound(input.length, maxPackageBytes);
    const [label, version, kind, ...items] = tuple(envelope(input, PACKAGE_LIMIT), 11);
    if (label?.type !== 'text' || label.value !== 'DCC-Audit-Package' || version?.type !== 'int' || version.value !== 1n ||
        kind?.type !== 'text' || (kind.value !== 'DCC-XML' && kind.value !== 'mCBOR-DCC')) invalid('Unknown audit package.');
    const source = bytesOf(items[0]);
    const externalAad = bytesOf(items[1]);
    const reportBytes = bytesOf(items[2]);
    const reportSignature = bytesOf(items[5]);
    const manifestBytes = bytesOf(items[6]);
    bound(reportBytes.length, REPORT_LIMIT);
    bound(reportSignature.length, PROOF_LIMIT);
    bound(manifestBytes.length, 4096);
    if (kind.value === 'DCC-XML' && externalAad.length) invalid('Unexpected XML AAD.');
    // Never instantiate keys or choose policies from the package.
    if (!equal(bytesOf(items[3]), deterministicCbor(trust.configuration)) ||
        !equal(bytesOf(items[4]), deterministicCbor(reviewers.configuration)))
        throw new DCCAuditError('ERR_TRUST_PROFILE_INVALID', 'Packaged trust profile differs from independent trust.');
    const manifest = await manifestFor(kind.value, items.slice(0, names.length).map(bytesOf));
    if (!equal(manifestBytes, deterministicCbor(manifest))) mismatch('Audit manifest mismatch.');
    await verifyProof('manifest', manifestBytes, bytesOf(items[7]), reviewers);
    const review = await verifyProof('report', reportBytes, reportSignature, reviewers);
    return { manifest, source, externalAad, reportBytes, reportSignature, review };
}

/** A fixed-layout CBOR evidence package. No archive paths, implicit trust or executable models. */
export const DCCAuditPackage = Object.freeze({
    /** Sign the report and a separate manifest binding it to all original inputs. */
    create,
    /** Check the reviewers and manifest before releasing the bytes for independent analysis. */
    open,
    /** Re-run certificate verification with local settings and caller-recomputed calculation records. */
    async verify(input: Uint8Array, options: DCCAuditPackageOptions,
                 replay: Omit<DCCAuditOptions, 'trust' | 'importEmbeddedKey'> = {}): Promise<DCCAuditReplay> {
        const { trust } = options;
        const settings = { ...replay, trust, calculations: snapshot(replay.calculations ?? []),
            ...(replay.xmlLimits ? { xmlLimits: { ...replay.xmlLimits } } : {}),
            ...(replay.limits ? { limits: { ...replay.limits } } : {}) };
        const evidence = await open(input, options);
        const report = evidence.manifest.format === 'DCC-XML'
            ? await DCCAuditReport.verifyXml(evidence.source, settings)
            : await DCCAuditReport.verifyMcbor(evidence.source, { ...settings, externalAad: evidence.externalAad });
        if (!report.matches(evidence.reportBytes)) mismatch('Recomputed report differs from the signed report.');
        return { ...evidence, report };
    },
});
