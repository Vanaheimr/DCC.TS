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

import { DCCModelError } from '../errors.js';
import { DCCSchema, type DCCValidateOptions } from '../schemas/dccSchema.js';
import type { DCCValidationResult } from '../schemas/validationResult.js';
import {
    attributeValue,
    childElement,
    childElements,
    createXmlDocument,
    createXmlElement,
    qname,
    xmlAttribute,
    type XmlDocument,
    type XmlElement,
    type XmlNamespaceDeclaration,
} from '../xml/ast.js';
import { parseXml, type XmlParseOptions } from '../xml/parser.js';
import { serializeXml, type XmlWriteOptions } from '../xml/writer.js';
import { DCCXmlSignature, type DCCSignOptions } from '../signatures/xml.js';
import { family, type DCCSigningKey } from '../signatures/profiles.js';
import {
    DCCAdministrativeData,
    type DCCAdministrativeDataOptions,
    type DCCRespPerson,
} from './administrativeData.js';
import {
    DCCByteData,
    DCCText,
    type DCCByteDataOptions,
    type DCCTextInput,
} from './common.js';
import {
    DCCMeasurementResultList,
    type DCCMeasurementResult,
    type DCCMeasurementResultListOptions,
    type DCCQuantity,
} from './measurementResults.js';

const DCC = DCCSchema.NAMESPACE_URI;
const SI  = DCCSchema.SI_NAMESPACE_URI;
const DS  = DCCSchema.XMLDSIG_NAMESPACE_URI;

export interface DigitalCalibrationCertificateOptions {
    /**
     * DCC schema version attribute (`@schemaVersion`).
     * Defaults to {@link DCCSchema.SCHEMA_VERSION} (`"3.4.0-rc.4"`).
     */
    readonly schemaVersion?:      string | undefined;
    /** Optional ISO/IEC 17025 report title (`<dcc:reportTitle>`, introduced in DCC v3.4.0). */
    readonly reportTitle?:        DCCTextInput | undefined;
    readonly administrativeData:  DCCAdministrativeData | DCCAdministrativeDataOptions;
    readonly measurementResults:  DCCMeasurementResultList | DCCMeasurementResultListOptions | readonly DCCMeasurementResult[];
    /** Optional unregulated `<dcc:comment>` XML child elements (`xs:any`). */
    readonly comment?:            readonly XmlElement[] | undefined;
    /** Optional embedded human-readable document (`<dcc:document>`, e.g. PDF or HTML). */
    readonly document?:           DCCByteData | DCCByteDataOptions | undefined;
    /** Optional W3C XMLDSig `<ds:Signature>` envelopes. */
    readonly signatures?:         readonly XmlElement[] | undefined;
}

/**
 * Strongly-typed PTB Digital Calibration Certificate v3.4.0 root domain object
 * (`<dcc:digitalCalibrationCertificate>`).
 */
export class DigitalCalibrationCertificate {

    static readonly XML_NAME = qname(DCC, 'digitalCalibrationCertificate', 'dcc');

    readonly schemaVersion:      string;
    readonly reportTitle:        DCCText | undefined;
    readonly administrativeData: DCCAdministrativeData;
    readonly measurementResults: DCCMeasurementResultList;
    readonly comment:            readonly XmlElement[] | undefined;
    readonly document:           DCCByteData | undefined;
    readonly signatures:         readonly XmlElement[] | undefined;

    constructor(options: DigitalCalibrationCertificateOptions) {
        const version = options.schemaVersion ?? DCCSchema.SCHEMA_VERSION;
        if (version.trim().length === 0) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'DigitalCalibrationCertificate schemaVersion must not be empty.');
        }

        if (options.signatures !== undefined) {
            for (const sig of options.signatures) {
                if (sig.name.namespaceUri !== DS || sig.name.localName !== 'Signature') {
                    throw new DCCModelError(
                        'ERR_DCC_INVALID_ELEMENT',
                        `Expected W3C XMLDSig <ds:Signature> element, got '<${sig.name.localName}>' (${sig.name.namespaceUri}).`,
                    );
                }
            }
        }

        this.schemaVersion      = version;
        this.reportTitle        = options.reportTitle !== undefined ? DCCText.of(options.reportTitle) : undefined;
        this.administrativeData = options.administrativeData instanceof DCCAdministrativeData
            ? options.administrativeData
            : new DCCAdministrativeData(options.administrativeData);
        this.measurementResults = options.measurementResults instanceof DCCMeasurementResultList
            ? options.measurementResults
            : new DCCMeasurementResultList(options.measurementResults);
        this.comment            = options.comment !== undefined ? Object.freeze([...options.comment]) : undefined;
        this.document           = options.document === undefined
            ? undefined
            : (options.document instanceof DCCByteData ? options.document : new DCCByteData(options.document));
        this.signatures         = options.signatures !== undefined && options.signatures.length > 0
            ? Object.freeze([...options.signatures])
            : undefined;
        Object.freeze(this);
    }

    /** Returns the responsible person marked with `<dcc:mainSigner>true</dcc:mainSigner>`, if any. */
    get mainSigner(): DCCRespPerson | undefined {
        return this.administrativeData.respPersons.find(p => p.mainSigner === true);
    }

    /** Collects all {@link DCCQuantity} entries across all measurement results in this certificate. */
    allQuantities(): readonly DCCQuantity[] {
        return this.measurementResults.allQuantities();
    }

    /** Returns all {@link DCCQuantity} entries whose `@refType` list contains `refType`. */
    findQuantitiesByRefType(refType: string): readonly DCCQuantity[] {
        return Object.freeze(this.allQuantities().filter(q => q.refType?.includes(refType) === true));
    }

    /** Serializes this certificate to a root `<dcc:digitalCalibrationCertificate>` AST element. */
    toXml(): XmlElement {
        const namespaces: XmlNamespaceDeclaration[] = [
            { prefix: 'dcc', namespaceUri: DCC },
            { prefix: 'si',  namespaceUri: SI  },
        ];
        if (this.signatures !== undefined && this.signatures.length > 0) {
            namespaces.push({ prefix: 'ds', namespaceUri: DS });
        }

        const children: XmlElement[] = [];
        if (this.reportTitle !== undefined) {
            children.push(this.reportTitle.toXml('reportTitle'));
        }
        children.push(this.administrativeData.toXml('administrativeData'));
        children.push(this.measurementResults.toXml('measurementResults'));

        if (this.comment !== undefined) {
            children.push(
                createXmlElement(qname(DCC, 'comment', 'dcc'), {
                    children: this.comment,
                }),
            );
        }
        if (this.document !== undefined) {
            children.push(this.document.toXml('document'));
        }
        if (this.signatures !== undefined) {
            for (const sig of this.signatures) {
                children.push(sig);
            }
        }

        return createXmlElement(DigitalCalibrationCertificate.XML_NAME, {
            namespaceDeclarations: namespaces,
            attributes:            [xmlAttribute('schemaVersion', this.schemaVersion)],
            children,
        });
    }

    /** Wraps {@link toXml} inside a complete UTF-8 {@link XmlDocument}. */
    toXmlDocument(): XmlDocument {
        return createXmlDocument(this.toXml());
    }

    /** Serializes this certificate deterministically to an XML 1.0 string. */
    toXmlString(options?: XmlWriteOptions): string {
        return serializeXml(this.toXmlDocument(), options);
    }

    /** Signs a new DCC. Co-sign existing documents directly with DCCXmlSignature.sign. */
    async signToXmlString(options: DCCSignOptions): Promise<string> {
        if (this.signatures?.length) throw Error('Co-sign the original XML to preserve existing signatures');
        return DCCXmlSignature.sign(this.toXmlString({pretty:false}),options);
    }

    /** Creates two independent root signatures bound to the same unsigned payload. */
    async signHybridDualToXmlString(classical: DCCSigningKey, pq: DCCSigningKey): Promise<string> {
        if (family(classical.algorithm) !== 'classical' || family(pq.algorithm) !== 'pq')
            throw Error('Expected a classical and a post-quantum key');
        const first = await this.signToXmlString({signingKey:classical,allowCoSigning:true});
        return DCCXmlSignature.sign(first,{signingKey:pq,allowCoSigning:true});
    }

    /** Validates this certificate against the bundled offline PTB DCC v3.4.0 + D-SI v2.3.0 + XMLDSig XSD suite. */
    validate(options?: DCCValidateOptions): DCCValidationResult {
        return DCCSchema.validate(this.toXmlDocument(), options);
    }

    /**
     * Parses a `<dcc:digitalCalibrationCertificate>` from an XML string, {@link XmlDocument}, or root {@link XmlElement}.
     */
    static parse(
        input: string | XmlDocument | XmlElement,
        parseOptions?: XmlParseOptions,
    ): DigitalCalibrationCertificate {
        const root: XmlElement = typeof input === 'string'
            ? parseXml(input, parseOptions).root
            : ('root' in input ? input.root : input);

        if (root.name.namespaceUri !== DCC || root.name.localName !== 'digitalCalibrationCertificate') {
            throw new DCCModelError(
                'ERR_DCC_INVALID_ELEMENT',
                `Expected <dcc:digitalCalibrationCertificate> root element in namespace '${DCC}', got '<${root.name.localName}>' in '${root.name.namespaceUri}'.`,
                root.location,
            );
        }

        const schemaVersion = attributeValue(root, 'schemaVersion');
        if (schemaVersion === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'Missing required @schemaVersion on <dcc:digitalCalibrationCertificate>.', root.location);
        }

        const titleEl   = childElement(root, DCC, 'reportTitle');
        const adminEl   = childElement(root, DCC, 'administrativeData');
        const resultsEl = childElement(root, DCC, 'measurementResults');
        const commentEl = childElement(root, DCC, 'comment');
        const docEl     = childElement(root, DCC, 'document');
        const sigEls    = childElements(root, DS, 'Signature');

        if (adminEl === undefined || resultsEl === undefined) {
            throw new DCCModelError(
                'ERR_DCC_MISSING_REQUIRED',
                '<dcc:digitalCalibrationCertificate> requires <dcc:administrativeData> and <dcc:measurementResults>.',
                root.location,
            );
        }

        return new DigitalCalibrationCertificate({
            schemaVersion,
            reportTitle:        titleEl !== undefined ? DCCText.parse(titleEl)            : undefined,
            administrativeData: DCCAdministrativeData.parse(adminEl),
            measurementResults: DCCMeasurementResultList.parse(resultsEl),
            comment:            commentEl !== undefined ? childElements(commentEl)        : undefined,
            document:           docEl !== undefined     ? DCCByteData.parse(docEl)        : undefined,
            signatures:         sigEls.length > 0       ? sigEls                          : undefined,
        });
    }

    /**
     * Non-throwing variant of {@link parse}. Returns `undefined` if parsing fails.
     */
    static tryParse(
        input: string | XmlDocument | XmlElement,
        parseOptions?: XmlParseOptions,
    ): DigitalCalibrationCertificate | undefined {
        try {
            return DigitalCalibrationCertificate.parse(input, parseOptions);
        } catch {
            return undefined;
        }
    }

}
