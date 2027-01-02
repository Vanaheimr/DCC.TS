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

import { DCCAuditError } from '../errors.js';
import { DCCSignatureAlgorithm, DCCSignaturePolicy, type DCCVerificationKey } from '../signatures/profiles.js';
import { sha256, snapshot, utf8 } from './encoding.js';

/** Stable application identifier and SHA-256 of DER SubjectPublicKeyInfo. */
export interface DCCTrustPin {
    readonly id: string;
    readonly algorithm: DCCSignatureAlgorithm;
    readonly spkiSha256: string;
}

/** Portable public configuration. Its origin must be authenticated independently. */
export interface DCCTrustConfiguration {
    readonly version: 1;
    readonly id: string;
    readonly revision: string;
    readonly policy: DCCSignaturePolicy;
    readonly keys: readonly DCCTrustPin[];
}

export interface DCCTrustKey {
    readonly id: string;
    readonly key: DCCVerificationKey;
}

function invalid(message: string): never {
    throw new DCCAuditError('ERR_TRUST_PROFILE_INVALID', message);
}

function identifier(id: string): void {
    if (typeof id !== 'string' || !id || id.length > 256 || id.trim() !== id || /[\r\n\t]/.test(id))
        invalid('Expected a non-empty profile, revision or key identifier.');
}

/** Binds caller-trusted keys to a deterministic configuration in ascending key ID order. */
export class DCCTrustProfile {
    readonly #keys: readonly DCCVerificationKey[];

    private constructor(readonly configuration: DCCTrustConfiguration, readonly sha256: string, keys: DCCVerificationKey[]) {
        this.#keys = Object.freeze(keys);
        Object.freeze(this);
    }

    /** Verification-only views, in the same order as the pins. */
    get trustedKeys(): readonly DCCVerificationKey[] { return this.#keys; }

    toJSON(): DCCTrustConfiguration { return this.configuration; }

    static async create(input: {
        readonly id: string;
        readonly revision: string;
        readonly policy?: DCCSignaturePolicy;
        readonly keys: readonly DCCTrustKey[];
    }): Promise<DCCTrustProfile> {
        const { id, revision, policy = DCCSignaturePolicy.RequireAllPresentValid } = input;
        identifier(id);
        identifier(revision);
        if (!Object.values(DCCSignaturePolicy).includes(policy)) invalid('Unknown signature policy.');
        const ids = new Set<string>();
        const entries = Array.from(input.keys, ({ id: keyId, key }) => {
            identifier(keyId);
            if (ids.has(keyId)) invalid('Duplicate key identifier.');
            ids.add(keyId);
            const algorithm = key.algorithm;
            if (!Object.values(DCCSignatureAlgorithm).includes(algorithm)) invalid('Unknown verification algorithm.');
            const spki = new Uint8Array(key.exportSubjectPublicKeyInfo());
            if (!spki.length) invalid('Empty SubjectPublicKeyInfo.');
            // Snapshot public bytes before the first await. Expose no signing or private export methods.
            const ensureBound = (): void => {
                const current = key.exportSubjectPublicKeyInfo();
                if (algorithm !== key.algorithm || current.length !== spki.length || !spki.every((b, i) => current[i] === b))
                    invalid('The verification provider changed its public key. Bind a new profile revision.');
            };
            const view: DCCVerificationKey = Object.freeze({
                algorithm, exportSubjectPublicKeyInfo: (): Uint8Array => spki.slice(),
                async verify(message: Uint8Array, signature: Uint8Array, context?: Uint8Array): Promise<boolean> {
                    ensureBound();
                    const valid = await key.verify(message, signature, context);
                    ensureBound();
                    return valid;
                },
            });
            return { keyId, view, spki };
        }).sort((a, b) => a.keyId < b.keyId ? -1 : a.keyId > b.keyId ? 1 : 0);

        const keys: DCCTrustPin[] = [];
        const seen = new Set<string>();
        for (const { keyId, view, spki } of entries) {
            const spkiSha256 = await sha256(spki);
            if (seen.has(spkiSha256)) invalid('Duplicate public key.');
            seen.add(spkiSha256);
            keys.push({ id: keyId, algorithm: view.algorithm, spkiSha256 });
        }
        const config = snapshot<DCCTrustConfiguration>({ version: 1, id, revision, policy, keys });
        return new DCCTrustProfile(config, await sha256(utf8(JSON.stringify(config))), entries.map(e => e.view));
    }

    /** Rebind an independently trusted configuration. Reject missing, additional and rotated keys. */
    static async bind(configuration: DCCTrustConfiguration, keys: readonly DCCTrustKey[]): Promise<DCCTrustProfile> {
        const version: unknown = configuration.version;
        if (version !== 1) invalid('Unsupported trust configuration version.');
        const expected = snapshot(configuration);
        const bound = await DCCTrustProfile.create({ ...expected, keys });
        if (JSON.stringify(bound.configuration) !== JSON.stringify(expected)) invalid('Trust configuration mismatch.');
        return bound;
    }
}
