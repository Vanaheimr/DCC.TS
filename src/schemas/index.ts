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

export { DCCValidationResult, DCCValidationError, type DCCValidationFinding } from './validationResult.js';
export { DCCSchematron, type DCCSchematronFinding, type DCCSchematronResult,
         type DCCSchematronRole } from './schematron.js';

export {
    CompiledXsdSchemaSet,
    XSI_NAMESPACE_URI,
    XS_NAMESPACE_URI,
    compileXsdSchemaSet,
    validateDocumentWithXsd,
    type XsdValidateOptions,
} from './xsdValidator.js';

export {
    DCCSchema,
    type DCCValidateOptions,
} from './dccSchema.js';
