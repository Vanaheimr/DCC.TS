/*
 * Copyright (c) 2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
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
 * Outcome of validating an XML document against the bundled PTB Digital Calibration Certificate (DCC v3.4.0)
 * and Digital System of Units (D-SI v2.3.0) XSD schemas.
 */
export class DCCValidationResult {

    /** Validation errors reported during schema validation. */
    readonly errors: readonly string[];

    /** Validation warnings reported during schema validation. */
    readonly warnings: readonly string[];

    constructor(errors: readonly string[], warnings: readonly string[] = []) {
        this.errors   = Object.freeze([...errors]);
        this.warnings = Object.freeze([...warnings]);
        Object.freeze(this);
    }

    /** Whether the XML document passed XSD validation without errors. */
    get isValid(): boolean {
        return this.errors.length === 0;
    }

}
