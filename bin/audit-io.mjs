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

import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { closeSync, constants, fstatSync, openSync, readSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { TextDecoder } from 'node:util';
import { jsonTextToCbor, mcborToJson } from '@vanaheimr/metrological-cbor';
import { DCCAuditPolicy, DCCTrustProfile } from '@vanaheimr/dcc';
import { DCCKey } from '@vanaheimr/dcc/crypto';

export class CliError extends Error {
    constructor(exit, code) {
        super(code);
        this.exit = exit;
        this.code = code;
    }
}

export const MiB = 1024 * 1024;
const text = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

// Bound allocations before reading. Do not follow a growing input indefinitely.
export function read(path, limit) {
    try {
        const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
        try {
            const stat = fstatSync(fd);
            if (!stat.isFile() || stat.size > limit) throw new CliError(3, 'INPUT_TYPE_OR_SIZE');
            const buffer = Buffer.alloc(stat.size);
            let offset = 0;
            while (offset < stat.size) {
                const n = readSync(fd, buffer, offset, stat.size - offset);
                if (!n) throw new CliError(3, 'INPUT_CHANGED');
                offset += n;
            }
            if (readSync(fd, Buffer.alloc(1))) throw new CliError(3, 'INPUT_CHANGED');
            return buffer;
        } finally {
            closeSync(fd);
        }
    } catch (error) {
        if (error instanceof CliError) throw error;
        throw new CliError(3, 'INPUT_READ_FAILED');
    }
}

export function save(path, data) {
    try {
        writeFileSync(path, data, { flag: 'wx', mode: 0o600 });
    } catch (error) {
        throw new CliError(3, error.code === 'EEXIST' ? 'OUTPUT_EXISTS' : 'OUTPUT_WRITE_FAILED');
    }
}

export async function loadPolicy(path, digest) {
    const bytes = read(path, 65536);
    return DCCAuditPolicy.create((bytes[0] >> 5) === 5 ? bytes : text(bytes), digest);
}

function fields(value, names) {
    if (!value || Array.isArray(value) || typeof value !== 'object' ||
        names.length !== Object.keys(value).length || names.some(name => !Object.hasOwn(value, name)))
        throw new CliError(4, 'INVALID_TRUST_FILE');
}

export async function loadTrust(path, pin) {
    const raw = mcborToJson(jsonTextToCbor(text(read(path, 4 * MiB)), { readings: 'none' }));
    fields(raw, ['version', 'id', 'revision', 'policy', 'keys']);
    if (raw.version !== 1 || !Array.isArray(raw.keys) || !raw.keys.length || raw.keys.length > 256)
        throw new CliError(4, 'INVALID_TRUST_FILE');
    const keys = [];
    for (const entry of raw.keys) {
        fields(entry, ['id', 'algorithm', 'spkiBase64']);
        if (typeof entry.spkiBase64 !== 'string') throw new CliError(4, 'INVALID_SPKI');
        const der = Buffer.from(entry.spkiBase64, 'base64');
        if (der.toString('base64') !== entry.spkiBase64) throw new CliError(4, 'INVALID_SPKI');
        const key = await DCCKey.importSubjectPublicKeyInfo(entry.algorithm, der);
        keys.push({ id: entry.id, key });
    }
    const profile = await DCCTrustProfile.create({ id: raw.id, revision: raw.revision, policy: raw.policy, keys });
    if (profile.sha256 !== pin) throw new CliError(4, 'ERR_TRUST_PROFILE_INVALID');
    return profile;
}

async function passwordFromPipe() {
    if (process.stdin.isTTY) throw new CliError(2, 'PASSWORD_PIPE_REQUIRED');
    const data = Buffer.alloc(4096);
    let used = 0;
    try {
        for await (const chunk of process.stdin) {
            if (used + chunk.length > data.length) throw new CliError(4, 'INVALID_PASSWORD_INPUT');
            used += chunk.copy(data, used);
            chunk.fill(0);
        }
        const password = text(data.subarray(0, used)).replace(/\r?\n$/, '');
        if (!password || /[\r\n]/.test(password)) throw new CliError(4, 'INVALID_PASSWORD_INPUT');
        return password;
    } finally {
        data.fill(0);
    }
}

// Signing is opt-in. No password is accepted through argv, environment or trust files.
export async function withSigners(reviewers, args, callback) {
    const files = new Map();
    for (const spec of args.signer) {
        const split = spec.indexOf('=');
        const id = spec.slice(0, split);
        if (split < 1 || !spec.slice(split + 1) || files.has(id)) throw new CliError(2, 'INVALID_SIGNER');
        files.set(id, spec.slice(split + 1));
    }
    const pins = reviewers.configuration.keys;
    if (files.size !== pins.length || pins.some(pin => !files.has(pin.id))) throw new CliError(2, 'SIGNER_SET_MISMATCH');
    const password = args['password-stdin'] ? await passwordFromPipe() : undefined;
    const signers = [];
    try {
        for (const pin of pins) {
            const raw = read(files.get(pin.id), MiB);
            try {
                const pem = text(raw);
                const label = password === undefined ? 'PRIVATE KEY' : 'ENCRYPTED PRIVATE KEY';
                if (!pem.startsWith('-----BEGIN ' + label + '-----')) throw new CliError(4, 'EXPECTED_PKCS8_PEM');
                const key = await DCCKey.importFromPem(pin.algorithm, pem, password);
                signers.push({ id: pin.id, key });
                if (createHash('sha256').update(key.exportSubjectPublicKeyInfo()).digest('hex') !== pin.spkiSha256)
                    throw new CliError(4, 'SIGNER_KEY_MISMATCH');
            } finally {
                raw.fill(0);
            }
        }
        return await callback(signers);
    } finally {
        for (const signer of signers) signer.key.destroy();
    }
}
