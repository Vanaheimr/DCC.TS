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

import { DCCSchemaError } from '../errors.js';

/** One diagnostic. XML uses parser codes, XSD uses XSD_* codes and Schematron uses profile IDs. */
export interface DCCValidationFinding {
    readonly source:   'XML' | 'XSD' | 'Schematron';
    readonly code:     string;
    readonly severity: 'error' | 'warning' | 'information';
    readonly message:  string;
    /** Prefix-independent XPath with one-based sibling indexes when a node is available. */
    readonly path?:     string | undefined;
    readonly line?:     number | undefined;
    readonly column?:   number | undefined;
    readonly expected?: string | undefined;
    readonly actual?:   string | undefined;
}

/** Immutable validation diagnostics with backwards-compatible message lists. */
export class DCCValidationResult {
    readonly errors:   readonly string[];
    readonly warnings: readonly string[];
    readonly findings: readonly DCCValidationFinding[];

    constructor(input: readonly string[] | { readonly findings: readonly DCCValidationFinding[] },
                warnings: readonly string[] = []) {
        const findings: readonly DCCValidationFinding[] = 'findings' in input ? input.findings : [
            ...input.map(message => ({ source: 'XSD', severity: 'error', code: 'XSD_ERROR', message } as const)),
            ...warnings.map(message => ({ source: 'XSD', severity: 'warning', code: 'XSD_WARNING', message } as const)),
        ];
        this.findings = Object.freeze(findings.map(f => Object.freeze({ ...f })));
        this.errors   = Object.freeze(findings.filter(f => f.severity === 'error').map(f => f.message));
        this.warnings = Object.freeze(findings.filter(f => f.severity === 'warning').map(f => f.message));
        Object.freeze(this);
    }

    /** Warnings and informational reports do not invalidate the document. */
    get isValid(): boolean {
        return this.errors.length === 0;
    }
}

/** Thrown by strict certificate parsing when the original document fails validation. */
export class DCCValidationError extends DCCSchemaError {
    readonly result: DCCValidationResult;

    constructor(result: DCCValidationResult) {
        const first = result.findings.find(f => f.severity === 'error');
        super('ERR_SCHEMA_VALIDATION', first?.message ?? 'Invalid DCC document.', first);
        this.result = result;
    }
}
