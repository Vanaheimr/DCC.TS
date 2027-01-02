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

import type { DCCSignatureAlgorithm } from '../signatures/profiles.js';

export interface DCCByteEvidence {
    readonly length: number;
    readonly sha256: string;
    /** Present only for explicitly requested full evidence. */
    readonly base64?: string;
}

export interface DCCKeyAttempt {
    readonly algorithm: DCCSignatureAlgorithm;
    readonly spkiSha256: string;
    readonly outcome: 'valid' | 'invalid' | 'unavailable';
}

export interface DCCSignerEvidence {
    readonly signedInput?: DCCByteEvidence;
    readonly signature?: DCCByteEvidence;
    readonly signerProtected?: DCCByteEvidence;
    readonly xmlReference?: {
        readonly digestAlgorithm: string;
        /** Null for malformed or unexpected-length values. */
        readonly declaredBase64: string | null;
        /** Includes transforms and reference parameters as well as the digest. */
        readonly signedInfoMatches: boolean;
        readonly computedBase64: string;
        readonly canonicalization: string;
        readonly transform: string;
    };
    readonly attempts: readonly DCCKeyAttempt[];
}
