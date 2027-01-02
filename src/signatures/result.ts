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

import type { DCCErrorCode } from '../errors.js';
import type { DCCValidationResult } from '../schemas/validationResult.js';
import type { DCCSignatureAlgorithm } from './profiles.js';

/** A skipped or unavailable check is never evidence of success. */
export type DCCCheckStatus = 'valid' | 'invalid' | 'notChecked';

/** One signature in document order. Key indexes refer to the caller's trustedKeys array. */
export interface DCCSignerResult {
    readonly index: number;
    readonly algorithm?: DCCSignatureAlgorithm | undefined;
    readonly integrity: DCCCheckStatus;
    readonly keySource: 'trustedKeys' | 'embedded' | 'none';
    readonly trustedKeyIndex?: number | undefined;
    readonly error?: string | undefined;
    readonly errorCode?: DCCErrorCode | undefined;
}

/** Independent evidence for the signed payload, signer keys and enabled DCC checks. */
export interface DCCSignatureResult {
    /** Compatibility verdict for the requested checks. Embedded keys alone cannot authenticate a signer. */
    readonly allValid: boolean;
    /** True only when every signature verified using a caller-supplied trusted key. */
    readonly authenticated: boolean;
    readonly integrity: DCCCheckStatus | 'unsigned';
    readonly keyTrust: 'trusted' | 'untrusted' | 'notEstablished';
    readonly policyStatus: DCCCheckStatus;
    readonly schema: DCCCheckStatus;
    readonly schematron: DCCCheckStatus;
    /** Valid requires both XSD and Schematron. A failed XSD alone is conclusive. */
    readonly domainValidity: DCCCheckStatus;
    /** Strict document acceptance requires authentication, policy and full domain validation. */
    readonly accepted: boolean;
    readonly validation?: DCCValidationResult | undefined;
    readonly signers: readonly DCCSignerResult[];
    readonly isHybridProtected: boolean;
    readonly isQuantumResistant: boolean;
    readonly signatures: readonly DCCSignatureAlgorithm[];
    readonly errors: readonly string[];
    readonly errorCodes: readonly DCCErrorCode[];
}

/** Keep the version 1 audit encoding stable by deriving the verdict from recorded evidence. */
export function verdict(result: Pick<DCCSignatureResult, 'schema' | 'schematron' | 'allValid' | 'authenticated'>):
    Pick<DCCSignatureResult, 'domainValidity' | 'accepted'> {
    const domainValidity = result.schema === 'valid' ? result.schematron : result.schema;
    return { domainValidity, accepted: result.allValid && result.authenticated && domainValidity === 'valid' };
}
