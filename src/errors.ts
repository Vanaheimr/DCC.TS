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

/**
 * Machine-readable error codes thrown by `@vanaheimr/dcc`.
 */
export type DCCErrorCode =
    | 'ERR_XML_EMPTY'
    | 'ERR_XML_SYNTAX'
    | 'ERR_XML_DTD_PROHIBITED'
    | 'ERR_XML_ENTITY_UNKNOWN'
    | 'ERR_XML_NAMESPACE_UNBOUND'
    | 'ERR_XML_TAG_MISMATCH'
    | 'ERR_XML_DUPLICATE_ATTRIBUTE'
    | 'ERR_XML_LIMIT_EXCEEDED'
    | 'ERR_SCHEMA_COMPILE'
    | 'ERR_SCHEMA_VALIDATION'
    | 'ERR_DSI_UNIT_EMPTY'
    | 'ERR_DSI_UNIT_SYNTAX'
    | 'ERR_DSI_UNIT_UNSUPPORTED'
    | 'ERR_DSI_NUMBER_SYNTAX'
    | 'ERR_DSI_UNCERTAINTY_INVALID'
    | 'ERR_DSI_QUANTITY_INVALID'
    | 'ERR_DSI_HYBRID_INVALID'
    | 'ERR_DSI_LIST_INVALID'
    | 'ERR_DSI_CONVERSION_FAILED'
    | 'ERR_DCC_INVALID_ELEMENT'
    | 'ERR_DCC_MISSING_REQUIRED'
    | 'ERR_DCC_INVALID_VALUE'
    | 'ERR_DCC_DUPLICATE_ID'
    | 'ERR_DCC_UNRESOLVED_REF'
    | 'ERR_NON_CANONICAL_SIGNED_XML'
    | 'ERR_MCBOR_INVALID'
    | 'ERR_MCBOR_UNSUPPORTED_VERSION'
    | 'ERR_MCBOR_SIGNATURE'
    | 'ERR_AUDIT_INVALID'
    | 'ERR_AUDIT_POLICY_INVALID'
    | 'ERR_AUDIT_SIGNATURE'
    | 'ERR_AUDIT_REPLAY_MISMATCH'
    | 'ERR_AUDIT_LIMIT_EXCEEDED'
    | 'ERR_TRUST_PROFILE_INVALID'
    | 'ERR_SIGNATURE_LIMIT_EXCEEDED'
    | 'ERR_MCBOR_LIMIT_EXCEEDED'
    | 'ERR_METROLOGY_LIMIT_EXCEEDED'
    | 'ERR_SIGNATURE_INVALID'
    | 'ERR_SIGNATURE_ALGORITHM'
    | 'ERR_KEY_INVALID'
    | 'ERR_METROLOGY_RANGE'
    | 'ERR_METROLOGY_UNIT_MISMATCH'
    | 'ERR_METROLOGY_INVALID_INPUT';

/**
 * Optional diagnostic metadata attached to a {@link DCCError}.
 */
export interface DCCErrorOptions {
    readonly line?:   number | undefined;
    readonly column?: number | undefined;
    readonly path?:   string | undefined;
    readonly cause?:  unknown;
}

/**
 * Base error class for all XML, XSD schema, D-SI v2.3.0, and DCC v3.4.0 errors.
 */
export class DCCError extends Error {

    readonly code:   DCCErrorCode;
    readonly line:   number | undefined;
    readonly column: number | undefined;
    readonly path:   string | undefined;

    constructor(code: DCCErrorCode, message: string, options?: DCCErrorOptions) {
        super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
        this.name   = new.target.name;
        this.code   = code;
        this.line   = options?.line;
        this.column = options?.column;
        this.path   = options?.path;
        Object.setPrototypeOf(this, new.target.prototype);
    }

}

/**
 * Thrown when parsing or serializing XML fails or violates security bounds (e.g. prohibited DTD/XXE).
 */
export class DCCXmlError extends DCCError {}

/**
 * Thrown when compiling an XSD schema or enforcing strict schema validation fails.
 */
export class DCCSchemaError extends DCCError {}

/**
 * Thrown when constructing, parsing, or converting a PTB D-SI v2.3.0 unit, uncertainty, or quantity fails.
 */
export class DSIError extends DCCError {}

/**
 * Thrown when constructing or parsing a PTB DCC v3.4.0 certificate model element fails.
 */
export class DCCModelError extends DCCError {}

/**
 * Thrown when encoding, decoding, or verifying a binary mCBOR-DCC document fails.
 */
export class DCCMcborError extends DCCError {}

/**
 * Thrown when creating, canonicalizing, parsing, or verifying a DCC XMLDSig signature or cryptographic key fails.
 */
export class DCCSignatureError extends DCCError {}

/** Invalid evidence, exhausted report budget or inconsistent trust configuration. */
export class DCCAuditError extends DCCError {}

/**
 * Thrown when GUM propagation, Monte Carlo simulation, calibration curve evaluation, JCGM 106 conformity
 * assessment, or ILAC-G8 decision-rule evaluation receives out-of-range parameters or incompatible quantities.
 */
export class DCCMetrologyError extends DCCError {}
