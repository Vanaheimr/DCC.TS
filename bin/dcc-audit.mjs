#!/usr/bin/env node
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

import process from 'node:process';
import { parseArgs } from 'node:util';
import { DCCAuditPackage, DCCError } from '@vanaheimr/dcc';
import { encode, jsonToCbor } from '@vanaheimr/metrological-cbor';
import { CliError, MiB, loadPolicy, loadTrust, read, save, withSigners } from './audit-io.mjs';

const usage = `dcc-audit verify (--xml FILE | --mcbor FILE | --package FILE --reviewers FILE)
dcc-audit create (--xml FILE | --mcbor FILE) --reviewers FILE --signer ID=PEM ...
                 --out NEW_FILE [--password-stdin] [--sign-rejected]
Both commands require --trust FILE --policy FILE --policy-sha256 HEX
Optional flags: --aad FILE (COSE only), --format json|cbor, --report NEW_FILE
The decision goes to stdout. Exit 0 accepted, 1 rejected, 2 usage, 3 I/O, 4 verification error.
`;

function argumentsFor(command, args) {
    const invalid = () => { throw new CliError(2, 'INVALID_ARGUMENTS'); };
    if (command !== 'verify' && command !== 'create') invalid();
    const string = { type: 'string' };
    const flag = { type: 'boolean' };
    const options = {
        xml: string, mcbor: string, trust: string, reviewers: string, policy: string, 'policy-sha256': string,
        aad: string, format: { ...string, default: 'json' }, report: string,
        ...command === 'verify' ? { package: string } : {
            signer: { ...string, multiple: true }, out: string, 'password-stdin': flag, 'sign-rejected': flag,
        },
    };
    let parsed;
    try {
        parsed = parseArgs({ options, args, tokens: true });
    } catch {
        invalid();
    }
    const seen = new Set();
    for (const token of parsed.tokens) {
        if (token.kind !== 'option' || token.value === '' || (token.name !== 'signer' && seen.has(token.name))) invalid();
        seen.add(token.name);
    }
    const a = parsed.values;
    if ([a.xml, a.mcbor, a.package].filter(Boolean).length !== 1 || (a.xml && a.aad) ||
        !a.trust || !a.policy || !/^[a-f0-9]{64}$/.test(a['policy-sha256'] ?? '') ||
        !['json', 'cbor'].includes(a.format) || Boolean(a.reviewers) !== Boolean(a.package || command === 'create') ||
        (command === 'create' && (!a.signer || !a.out || a.out === a.report))) invalid();
    return a;
}

async function evaluate(args) {
    const policy = await loadPolicy(args.policy, args['policy-sha256']);
    const trust = await loadTrust(args.trust, policy.configuration.trustSha256);
    const aad = args.aad ? read(args.aad, 32 * MiB) : new Uint8Array();
    const reviewers = args.reviewers && await loadTrust(args.reviewers, policy.configuration.reviewersSha256);
    if (args.package) return policy.verifyPackage(read(args.package, 64 * MiB), { trust, reviewers }, aad);

    const source = read(args.xml ?? args.mcbor, 32 * MiB);
    const result = args.xml ? await policy.verifyXml(source, trust) : await policy.verifyMcbor(source, trust, aad);
    if (!args.out) return result;
    if (!args['sign-rejected'] && result.decision.reasons.some(reason => reason.code !== 'REVIEW_REQUIRED'))
        return result;

    // Enforce role separation before using a private key, then replay the complete package before writing.
    const lab = new Set(trust.configuration.keys.map(key => key.spkiSha256));
    if (reviewers.configuration.keys.some(key => lab.has(key.spkiSha256)))
        throw new CliError(4, 'ERR_TRUST_PROFILE_INVALID');
    const packet = await withSigners(reviewers, args, signers =>
        DCCAuditPackage.create(result.report, source, { reviewers, signers, externalAad: aad }));
    const replay = await policy.verifyPackage(packet, { trust, reviewers }, aad);
    if (replay.decision.accepted || args['sign-rejected']) save(args.out, packet);
    return replay;
}

async function main(argv) {
    if (argv.length === 1 && argv[0] === '--help') {
        process.stdout.write(usage);
        return;
    }
    const args = argumentsFor(argv[0], argv.slice(1));
    const { report, decision } = await evaluate(args);
    const binary = args.format === 'cbor';
    const output = binary
        ? encode(jsonToCbor(decision, { readings: 'none' }), { mapKeys: 'sorted', floats: 'shortest' })
        : JSON.stringify(decision) + '\n';
    if (args.report) save(args.report, binary ? report.toCbor() : report.toJsonText());
    process.stdout.write(output);
    process.exitCode = decision.accepted ? 0 : 1;
}

try {
    await main(process.argv.slice(2));
} catch (error) {
    const code = error instanceof CliError || error instanceof DCCError ? error.code : 'AUDIT_FAILED';
    process.stderr.write(JSON.stringify({ code }) + '\n');
    process.exitCode = error instanceof CliError ? error.exit : 4;
}
