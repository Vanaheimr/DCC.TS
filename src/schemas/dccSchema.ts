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

import { DCCMetrologyError, DCCXmlError } from '../errors.js';
import type { XmlDocument } from '../xml/ast.js';
import { DCC_NAMESPACE, SI_NAMESPACE, DCC_ROOT, DCC_VERSION } from './profile.js';
import { DCCSchematron } from './schematron.js';
import { checkXmlTree, parseXml, type XmlParseLimits } from '../xml/parser.js';
import { EMBEDDED_DCC_XSD, EMBEDDED_SI_FORMAT_XSD, EMBEDDED_XMLDSIG_XSD } from './v3.4.0.generated.js';
import { DCCValidationResult } from './validationResult.js';
import {
    XSI_NAMESPACE_URI,
    XS_NAMESPACE_URI,
    compileXsdSchemaSet,
    validateDocumentWithXsd,
    type CompiledXsdSchemaSet,
    type XsdValidateOptions,
} from './xsdValidator.js';

/**
 * Options for {@link DCCSchema.validate}.
 */
export interface DCCValidateOptions extends XsdValidateOptions {
    /** Also evaluate the bundled rc.4 Schematron profile after successful XSD validation. */
    readonly schematron?: boolean | undefined;
    /** Optional resource limits applied when parsing raw XML text. */
    readonly xmlLimits?: XmlParseLimits | undefined;
}

let cachedDccDoc:       XmlDocument | undefined;
let cachedSiDoc:        XmlDocument | undefined;
let cachedXmlDsigDoc:   XmlDocument | undefined;
let cachedSchemaSet:    CompiledXsdSchemaSet | undefined;

/**
 * Provides XML namespaces, version metadata, embedded XSD access, and deterministic
 * offline XSD validation for the PTB Digital Calibration Certificate (DCC v3.4.0 + D-SI v2.3.0),
 * analogous to `DCCSchema` in `DCC.NET`.
 *
 * @namespace
 */
export const DCCSchema = Object.freeze({

    /** Official XML target namespace URI for PTB Digital Calibration Certificates (`https://ptb.de/dcc`). */
    NAMESPACE_URI: DCC_NAMESPACE,

    /** Official XML namespace URI for the Digital System of Units (`https://ptb.de/si`). */
    SI_NAMESPACE_URI: SI_NAMESPACE,

    /** W3C XML Digital Signature namespace URI referenced by DCC documents (`http://www.w3.org/2000/09/xmldsig#`). */
    XMLDSIG_NAMESPACE_URI: 'http://www.w3.org/2000/09/xmldsig#',

    /** W3C XML Schema namespace URI (`http://www.w3.org/2001/XMLSchema`). */
    XS_NAMESPACE_URI,

    /** W3C XML Schema-instance namespace URI (`http://www.w3.org/2001/XMLSchema-instance`). */
    XSI_NAMESPACE_URI,

    /** Target PTB DCC minor schema line supported by this library (`3.4.0`). */
    SCHEMA_FAMILY_VERSION: '3.4.0',

    /** Exact `schemaVersion` string enforced by the bundled PTB DCC v3.4.0 XSD (`3.4.0-rc.4`). */
    SCHEMA_VERSION: DCC_VERSION,

    /** Bundled Digital System of Units (D-SI) XML Schema version (`2.3.0`). */
    SI_SCHEMA_VERSION: '2.3.0',

    /** Recommended `xsi:schemaLocation` attribute value for DCC v3.4.0 documents. */
    DEFAULT_SCHEMA_LOCATION: 'https://ptb.de/dcc https://ptb.de/dcc/v3.4.0-rc.4/dcc.xsd',

    /** Qualified root element name of a Digital Calibration Certificate (`dcc:digitalCalibrationCertificate`). */
    ROOT_ELEMENT_NAME: DCC_ROOT,

    /** Returns the raw embedded PTB DCC v3.4.0 XSD (`dcc.xsd`) source text. */
    getSchemaSource(): string {
        return EMBEDDED_DCC_XSD;
    },

    /** Returns the raw embedded PTB D-SI v2.3.0 XSD (`SI_Format.xsd`) source text. */
    getSISchemaSource(): string {
        return EMBEDDED_SI_FORMAT_XSD;
    },

    /** Returns the raw embedded DTD-free PTB XMLDSig XSD (`xmldsig-core-schema.xsd`) source text. */
    getXmlDSigSchemaSource(): string {
        return EMBEDDED_XMLDSIG_XSD;
    },

    /** Parses and returns the embedded PTB DCC v3.4.0 XSD (`dcc.xsd`) as an immutable {@link XmlDocument}. */
    loadSchemaDocument(): XmlDocument {
        cachedDccDoc ??= parseXml(EMBEDDED_DCC_XSD);
        return cachedDccDoc;
    },

    /** Parses and returns the embedded PTB D-SI v2.3.0 XSD (`SI_Format.xsd`) as an immutable {@link XmlDocument}. */
    loadSISchemaDocument(): XmlDocument {
        cachedSiDoc ??= parseXml(EMBEDDED_SI_FORMAT_XSD);
        return cachedSiDoc;
    },

    /** Parses and returns the embedded DTD-free PTB XMLDSig XSD (`xmldsig-core-schema.xsd`) as an immutable {@link XmlDocument}. */
    loadXmlDSigSchemaDocument(): XmlDocument {
        cachedXmlDsigDoc ??= parseXml(EMBEDDED_XMLDSIG_XSD);
        return cachedXmlDsigDoc;
    },

    /**
     * Returns the compiled, cached, offline {@link CompiledXsdSchemaSet} containing
     * `dcc.xsd` (v3.4.0-rc.4), `SI_Format.xsd` (v2.3.0), and `xmldsig-core-schema.xsd`.
     */
    getCompiledSchemaSet(): CompiledXsdSchemaSet {
        cachedSchemaSet ??= compileXsdSchemaSet([
            DCCSchema.loadXmlDSigSchemaDocument(),
            DCCSchema.loadSISchemaDocument(),
            DCCSchema.loadSchemaDocument(),
        ]);
        return cachedSchemaSet;
    },

    /**
     * Validates a DCC XML string or parsed {@link XmlDocument} offline against the bundled
     * PTB DCC v3.4.0 + D-SI v2.3.0 + XMLDSig XSD schemas with DTD processing and external
     * network resolution strictly prohibited.
     */
    validate(xmlOrDocument: string | XmlDocument, options?: DCCValidateOptions): DCCValidationResult {
        let doc: XmlDocument;
        try {
            if (typeof xmlOrDocument === 'string') {
                doc = parseXml(xmlOrDocument, { limits: options?.xmlLimits });
            } else {
                checkXmlTree(xmlOrDocument.root, options?.xmlLimits);
                doc = xmlOrDocument;
            }
        } catch (err) {
            if (err instanceof DCCXmlError) {
                return new DCCValidationResult({ findings: [{
                    source: 'XML', severity: 'error', code: err.code, message: err.message,
                    line: err.line, column: err.column, path: err.path,
                }] });
            }
            throw err;
        }

        const outcome = validateDocumentWithXsd(
            doc,
            DCCSchema.getCompiledSchemaSet(),
            DCCSchema.ROOT_ELEMENT_NAME,
            options,
        );
        if (!options?.schematron || !outcome.isValid) return outcome;
        let semantic;
        try {
            semantic = DCCSchematron.validate(doc, options.xmlLimits);
        } catch (error) {
            if (!(error instanceof DCCMetrologyError) || error.code !== 'ERR_METROLOGY_LIMIT_EXCEEDED') throw error;
            return new DCCValidationResult({ findings: [
                ...outcome.findings,
                { source: 'Schematron', severity: 'error', code: error.code, message: error.message },
            ] });
        }
        return new DCCValidationResult({ findings: [
            ...outcome.findings,
            ...semantic.findings.map(f => ({
                source: 'Schematron' as const, severity: f.role, code: f.id, message: f.message, path: f.location,
            })),
        ] });
    },

});
