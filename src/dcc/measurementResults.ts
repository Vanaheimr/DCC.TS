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

import {
    compareDecimal,
    isNegative,
    type DecimalNumber,
} from '@vanaheimr/metrological-cbor';
import { DCCModelError } from '../errors.js';
import { DSIList, DSIRealListXmlList } from '../dsi/lists.js';
import {
    DECIMAL_ONE,
    formatDSIDecimal,
    formatDSIProbability,
    isValidXsdDateTime,
    joinXmlList,
    splitXmlList,
    toDecimalNumber,
    tryParseDSIDecimal,
    tryParseDSIDecimalList,
    tryParseDSIProbability,
    type DSIProbability,
    type DecimalInput,
} from '../dsi/number.js';
import type { AnyDSIQuantity } from '../dsi/quantity.js';
import { DSIReal } from '../dsi/real.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import {
    attributeValue,
    childElement,
    childElements,
    childText,
    createXmlElement,
    elementText,
    qname,
    textElement,
    type XmlElement,
} from '../xml/ast.js';
import {
    DCCByteData,
    DCCContact,
    DCCContactNotStrict,
    DCCEquipmentClass,
    DCCFormula,
    DCCHash,
    DCCIdentification,
    DCCLocation,
    DCCPrimitiveQuantity,
    DCCRefList,
    DCCRichContent,
    DCCSoftware,
    DCCText,
    DCCXml,
    assertISO3166,
    assertNotEmptyString,
    assertXsdDate,
    buildReferenceXmlAttributes,
    normalizePrimitiveQuantityValue,
    normalizeRefTokens,
    parseOptionalXmlBoolean,
    parsePrimitiveQuantityValueFromChildren,
    parseXmlBoolean,
    readOptionalIndex,
    readReferenceAttributes,
    serializePrimitiveQuantityValue,
    type DCCContactNotStrictOptions,
    type DCCContactOptions,
    type DCCLocationOptions,
    type DCCPrimitiveQuantityValue,
    type DCCPrimitiveQuantityValueInput,
    type DCCReferenceAttributes,
    type DCCReferenceAttributesInput,
    type DCCRichContentInput,
    type DCCTextInput,
} from './common.js';

const DCC = DCCSchema.NAMESPACE_URI;
const SI  = DCCSchema.SI_NAMESPACE_URI;

// ---------------------------------------------------------------------------
// Reference-attributed list container helper
// ---------------------------------------------------------------------------

export interface DCCAttributedList<T> extends DCCReferenceAttributes {
    readonly items: readonly T[];
}

export interface DCCAttributedListObjectInput<T> extends DCCReferenceAttributesInput {
    readonly items: readonly T[];
}

export type DCCAttributedListInput<T> = readonly T[] | DCCAttributedListObjectInput<T>;

function normalizeAttributedList<T>(input: DCCAttributedListInput<T>, elementName: string): DCCAttributedList<T>;
function normalizeAttributedList<T>(input: DCCAttributedListInput<T> | undefined, elementName: string): DCCAttributedList<T> | undefined;
function normalizeAttributedList<T>(
    input: DCCAttributedListInput<T> | undefined,
    elementName: string,
): DCCAttributedList<T> | undefined {
    if (input === undefined) {
        return undefined;
    }
    if (Array.isArray(input)) {
        const arr = input as readonly T[];
        if (arr.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', `${elementName} requires at least one child item.`);
        }
        return Object.freeze({ items: Object.freeze([...arr]) });
    }
    const obj = input as DCCAttributedListObjectInput<T>;
    if (obj.items.length === 0) {
        throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', `${elementName} requires at least one child item.`);
    }
    return Object.freeze({
        items: Object.freeze([...obj.items]),
        ...(obj.id !== undefined      ? { id: obj.id }                                          : {}),
        ...(obj.refId !== undefined   ? { refId: normalizeRefTokens(obj.refId, 'refId') }       : {}),
        ...(obj.refType !== undefined ? { refType: normalizeRefTokens(obj.refType, 'refType') } : {}),
    });
}

// ---------------------------------------------------------------------------
// DCCInformationSource, DCCMeasurandSpecification, DCCMeasurand (v3.4.0)
// ---------------------------------------------------------------------------

export interface DCCInformationSourceOptions extends DCCReferenceAttributesInput {
    readonly reference:    string;
    readonly referenceID?: string | undefined;
    readonly link?:        string | undefined;
}

/**
 * Reference source defining a measurand or measurand specification (`dcc:informationSourceType`).
 */
export class DCCInformationSource {

    readonly reference:   string;
    readonly referenceID: string | undefined;
    readonly link:        string | undefined;
    readonly id:          string | undefined;
    readonly refId:       readonly string[] | undefined;
    readonly refType:     readonly string[] | undefined;

    constructor(options: DCCInformationSourceOptions) {
        this.reference   = assertNotEmptyString(options.reference, 'informationSource.reference');
        this.referenceID = options.referenceID !== undefined
            ? assertNotEmptyString(options.referenceID, 'informationSource.referenceID')
            : undefined;
        this.link        = options.link;
        this.id          = options.id;
        this.refId       = normalizeRefTokens(options.refId, 'refId');
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'informationSource'): XmlElement {
        const children: XmlElement[] = [
            textElement(DCC, 'reference', 'dcc', this.reference),
        ];
        if (this.referenceID !== undefined) {
            children.push(textElement(DCC, 'referenceID', 'dcc', this.referenceID));
        }
        if (this.link !== undefined) {
            children.push(textElement(DCC, 'link', 'dcc', this.link));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCInformationSource {
        const reference = childText(element, DCC, 'reference');
        if (reference === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:informationSource requires reference.', element.location);
        }
        return new DCCInformationSource({
            reference,
            referenceID: childText(element, DCC, 'referenceID'),
            link:        childText(element, DCC, 'link'),
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCMeasurandSpecificationOptions extends DCCReferenceAttributesInput {
    readonly name:                DCCTextInput;
    readonly description?:        DCCRichContentInput | undefined;
    readonly informationSources?: DCCAttributedListInput<DCCInformationSource> | undefined;
}

/**
 * Measurand sub-component specification (`dcc:measurandSpecificationType`).
 */
export class DCCMeasurandSpecification {

    readonly name:               DCCText;
    readonly description:        DCCRichContent | undefined;
    readonly informationSources: DCCAttributedList<DCCInformationSource> | undefined;
    readonly id:                 string | undefined;
    readonly refId:              readonly string[] | undefined;
    readonly refType:            readonly string[] | undefined;

    constructor(options: DCCMeasurandSpecificationOptions) {
        this.name               = DCCText.of(options.name);
        this.description        = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.informationSources = normalizeAttributedList(options.informationSources, 'dcc:informationSources');
        this.id                 = options.id;
        this.refId              = normalizeRefTokens(options.refId, 'refId');
        this.refType            = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'measurandSpecification'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.informationSources !== undefined) {
            children.push(
                createXmlElement(qname(DCC, 'informationSources', 'dcc'), {
                    attributes: buildReferenceXmlAttributes(this.informationSources),
                    children:   this.informationSources.items.map(s => s.toXml('informationSource')),
                }),
            );
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCMeasurandSpecification {
        const nameEl = childElement(element, DCC, 'name');
        const descEl = childElement(element, DCC, 'description');
        const infoEl = childElement(element, DCC, 'informationSources');
        if (nameEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:measurandSpecification requires name.', element.location);
        }
        return new DCCMeasurandSpecification({
            name:               DCCText.parse(nameEl),
            description:        descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            informationSources: infoEl !== undefined
                ? {
                      items: childElements(infoEl, DCC, 'informationSource').map(el => DCCInformationSource.parse(el)),
                      ...readReferenceAttributes(infoEl),
                  }
                : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCMeasurandOptions extends DCCReferenceAttributesInput {
    readonly name:                     DCCTextInput;
    readonly description?:             DCCRichContentInput | undefined;
    readonly informationSources?:      DCCAttributedListInput<DCCInformationSource> | undefined;
    readonly measurandSpecifications?: DCCAttributedListInput<DCCMeasurandSpecification> | undefined;
}

/**
 * Measurand definition specifying what quantity is calibrated (`dcc:measurandType`, introduced in DCC v3.4.0).
 */
export class DCCMeasurand {

    readonly name:                    DCCText;
    readonly description:             DCCRichContent | undefined;
    readonly informationSources:      DCCAttributedList<DCCInformationSource> | undefined;
    readonly measurandSpecifications: DCCAttributedList<DCCMeasurandSpecification> | undefined;
    readonly id:                      string | undefined;
    readonly refId:                   readonly string[] | undefined;
    readonly refType:                 readonly string[] | undefined;

    constructor(options: DCCMeasurandOptions) {
        this.name                    = DCCText.of(options.name);
        this.description             = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.informationSources      = normalizeAttributedList(options.informationSources, 'dcc:informationSources');
        this.measurandSpecifications = normalizeAttributedList(options.measurandSpecifications, 'dcc:measurandSpecifications');
        this.id                      = options.id;
        this.refId                   = normalizeRefTokens(options.refId, 'refId');
        this.refType                 = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'measurand'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.informationSources !== undefined) {
            children.push(
                createXmlElement(qname(DCC, 'informationSources', 'dcc'), {
                    attributes: buildReferenceXmlAttributes(this.informationSources),
                    children:   this.informationSources.items.map(s => s.toXml('informationSource')),
                }),
            );
        }
        if (this.measurandSpecifications !== undefined) {
            children.push(
                createXmlElement(qname(DCC, 'measurandSpecifications', 'dcc'), {
                    attributes: buildReferenceXmlAttributes(this.measurandSpecifications),
                    children:   this.measurandSpecifications.items.map(s => s.toXml('measurandSpecification')),
                }),
            );
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCMeasurand {
        const nameEl  = childElement(element, DCC, 'name');
        const descEl  = childElement(element, DCC, 'description');
        const infoEl  = childElement(element, DCC, 'informationSources');
        const specsEl = childElement(element, DCC, 'measurandSpecifications');
        if (nameEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:measurand requires name.', element.location);
        }
        return new DCCMeasurand({
            name:               DCCText.parse(nameEl),
            description:        descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            informationSources: infoEl !== undefined
                ? {
                      items: childElements(infoEl, DCC, 'informationSource').map(el => DCCInformationSource.parse(el)),
                      ...readReferenceAttributes(infoEl),
                  }
                : undefined,
            measurandSpecifications: specsEl !== undefined
                ? {
                      items: childElements(specsEl, DCC, 'measurandSpecification').map(el => DCCMeasurandSpecification.parse(el)),
                      ...readReferenceAttributes(specsEl),
                  }
                : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

function renderMeasurandList(list: DCCAttributedList<DCCMeasurand>): XmlElement {
    return createXmlElement(qname(DCC, 'measurands', 'dcc'), {
        attributes: buildReferenceXmlAttributes(list),
        children:   list.items.map(m => m.toXml('measurand')),
    });
}

function parseMeasurandList(element: XmlElement): DCCAttributedList<DCCMeasurand> {
    return normalizeAttributedList(
        {
            items: childElements(element, DCC, 'measurand').map(el => DCCMeasurand.parse(el)),
            ...readReferenceAttributes(element),
        },
        'dcc:measurands',
    );
}

// ---------------------------------------------------------------------------
// DCCUsedMethod (dcc:usedMethodType)
// ---------------------------------------------------------------------------

export interface DCCUsedMethodOptions extends DCCReferenceAttributesInput {
    readonly name:                  DCCTextInput;
    readonly description?:          DCCRichContentInput | undefined;
    readonly norms?:                readonly string[] | undefined;
    readonly references?:           readonly string[] | undefined;
    readonly links?:                readonly string[] | undefined;
    readonly usedMethodQuantities?: readonly DCCPrimitiveQuantity[] | undefined;
}

/**
 * Calibration or measurement method metadata (`dcc:usedMethodType`).
 */
export class DCCUsedMethod {

    readonly name:                 DCCText;
    readonly description:          DCCRichContent | undefined;
    readonly norms:                readonly string[] | undefined;
    readonly references:           readonly string[] | undefined;
    readonly links:                readonly string[] | undefined;
    readonly usedMethodQuantities: readonly DCCPrimitiveQuantity[] | undefined;
    readonly id:                   string | undefined;
    readonly refId:                readonly string[] | undefined;
    readonly refType:              readonly string[] | undefined;

    constructor(options: DCCUsedMethodOptions) {
        this.name        = DCCText.of(options.name);
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.norms       = options.norms !== undefined && options.norms.length > 0
            ? Object.freeze(options.norms.map(n => assertNotEmptyString(n, 'usedMethod.norm')))
            : undefined;
        this.references  = options.references !== undefined && options.references.length > 0
            ? Object.freeze(options.references.map(r => assertNotEmptyString(r, 'usedMethod.reference')))
            : undefined;
        this.links       = options.links !== undefined && options.links.length > 0
            ? Object.freeze([...options.links])
            : undefined;
        this.usedMethodQuantities = options.usedMethodQuantities !== undefined && options.usedMethodQuantities.length > 0
            ? Object.freeze([...options.usedMethodQuantities])
            : undefined;
        this.id          = options.id;
        this.refId       = normalizeRefTokens(options.refId, 'refId');
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'usedMethod'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.norms !== undefined) {
            for (const n of this.norms) {
                children.push(textElement(DCC, 'norm', 'dcc', n));
            }
        }
        if (this.references !== undefined) {
            for (const r of this.references) {
                children.push(textElement(DCC, 'reference', 'dcc', r));
            }
        }
        if (this.links !== undefined) {
            for (const l of this.links) {
                children.push(textElement(DCC, 'link', 'dcc', l));
            }
        }
        if (this.usedMethodQuantities !== undefined && this.usedMethodQuantities.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'usedMethodQuantities', 'dcc'), {
                    children: this.usedMethodQuantities.map(q => q.toXml('usedMethodQuantity')),
                }),
            );
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCUsedMethod {
        const nameEl  = childElement(element, DCC, 'name');
        const descEl  = childElement(element, DCC, 'description');
        const qtysEl  = childElement(element, DCC, 'usedMethodQuantities');
        if (nameEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:usedMethod requires name.', element.location);
        }
        return new DCCUsedMethod({
            name:                 DCCText.parse(nameEl),
            description:          descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            norms:                childElements(element, DCC, 'norm').map(elementText),
            references:           childElements(element, DCC, 'reference').map(elementText),
            links:                childElements(element, DCC, 'link').map(elementText),
            usedMethodQuantities: qtysEl !== undefined
                ? childElements(qtysEl, DCC, 'usedMethodQuantity').map(el => DCCPrimitiveQuantity.parse(el))
                : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCStatementMetaData & DCCInstrumentQuantity
// ---------------------------------------------------------------------------

export const DCC_CONFORMITY_STATUSES = [
    'pass',
    'fail',
    'conditionalPass',
    'conditionalFail',
    'noPass',
    'noFail',
] as const;

export type DCCConformityStatus = (typeof DCC_CONFORMITY_STATUSES)[number];

export interface DCCStatementMetaDataOptions extends DCCReferenceAttributesInput {
    readonly name?:                 DCCTextInput | undefined;
    readonly description?:          DCCRichContentInput | undefined;
    readonly countryCodesISO3166?:  readonly string[] | undefined;
    readonly convention?:           string | undefined;
    readonly traceable?:            boolean | undefined;
    readonly norms?:                readonly string[] | undefined;
    readonly references?:           readonly string[] | undefined;
    readonly links?:                readonly string[] | undefined;
    readonly declaration?:          DCCRichContentInput | undefined;
    readonly valid?:                boolean | undefined;
    readonly validXMLList?:         readonly boolean[] | undefined;
    readonly date?:                 string | undefined;
    readonly period?:               string | undefined;
    readonly respAuthority?:        DCCContact | DCCContactOptions | undefined;
    readonly conformity?:           DCCConformityStatus | undefined;
    readonly conformityXMLList?:    readonly DCCConformityStatus[] | undefined;
    readonly data?:                 DCCData | undefined;
    readonly nonSIDefinition?:      string | undefined;
    readonly nonSIUnit?:            string | undefined;
    readonly location?:             DCCLocation | DCCLocationOptions | undefined;
}

/**
 * Statement or metadata block (`dcc:statementMetaDataType`), used for both `<dcc:statement>`
 * in `administrativeData` and `<dcc:metaData>` in measurement results and instrument quantities.
 */
export class DCCStatementMetaData {

    readonly name:                DCCText | undefined;
    readonly description:         DCCRichContent | undefined;
    readonly countryCodesISO3166: readonly string[] | undefined;
    readonly convention:          string | undefined;
    readonly traceable:           boolean | undefined;
    readonly norms:               readonly string[] | undefined;
    readonly references:          readonly string[] | undefined;
    readonly links:               readonly string[] | undefined;
    readonly declaration:         DCCRichContent | undefined;
    readonly valid:               boolean | undefined;
    readonly validXMLList:        readonly boolean[] | undefined;
    readonly date:                string | undefined;
    readonly period:              string | undefined;
    readonly respAuthority:       DCCContact | undefined;
    readonly conformity:          DCCConformityStatus | undefined;
    readonly conformityXMLList:   readonly DCCConformityStatus[] | undefined;
    readonly data:                DCCData | undefined;
    readonly nonSIDefinition:     string | undefined;
    readonly nonSIUnit:           string | undefined;
    readonly location:            DCCLocation | undefined;
    readonly id:                  string | undefined;
    readonly refId:               readonly string[] | undefined;
    readonly refType:             readonly string[] | undefined;

    constructor(options?: DCCStatementMetaDataOptions) {
        if (options?.valid !== undefined && options.validXMLList !== undefined) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'dcc:statementMetaDataType cannot specify both valid and validXMLList.');
        }
        if (options?.conformity !== undefined && options.conformityXMLList !== undefined) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'dcc:statementMetaDataType cannot specify both conformity and conformityXMLList.');
        }
        if (options?.conformity !== undefined && !DCC_CONFORMITY_STATUSES.includes(options.conformity)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid conformity status '${options.conformity}'.`);
        }
        if (options?.conformityXMLList !== undefined) {
            for (const c of options.conformityXMLList) {
                if (!DCC_CONFORMITY_STATUSES.includes(c)) {
                    throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid conformity status '${c}' in conformityXMLList.`);
                }
            }
        }

        this.name                = options?.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description         = options?.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.countryCodesISO3166 = options?.countryCodesISO3166 !== undefined && options.countryCodesISO3166.length > 0
            ? Object.freeze(options.countryCodesISO3166.map(c => assertISO3166(c)))
            : undefined;
        this.convention          = options?.convention !== undefined ? assertNotEmptyString(options.convention, 'statement.convention') : undefined;
        this.traceable           = options?.traceable;
        this.norms               = options?.norms !== undefined && options.norms.length > 0
            ? Object.freeze(options.norms.map(n => assertNotEmptyString(n, 'statement.norm')))
            : undefined;
        this.references          = options?.references !== undefined && options.references.length > 0
            ? Object.freeze(options.references.map(r => assertNotEmptyString(r, 'statement.reference')))
            : undefined;
        this.links               = options?.links !== undefined && options.links.length > 0
            ? Object.freeze([...options.links])
            : undefined;
        this.declaration         = options?.declaration !== undefined ? DCCRichContent.of(options.declaration) : undefined;
        this.valid               = options?.valid;
        this.validXMLList        = options?.validXMLList !== undefined ? Object.freeze([...options.validXMLList]) : undefined;
        this.date                = options?.date !== undefined ? assertXsdDate(options.date, 'statement.date') : undefined;
        this.period              = options?.period;
        this.respAuthority       = options?.respAuthority === undefined
            ? undefined
            : (options.respAuthority instanceof DCCContact ? options.respAuthority : new DCCContact(options.respAuthority));
        this.conformity          = options?.conformity;
        this.conformityXMLList   = options?.conformityXMLList !== undefined ? Object.freeze([...options.conformityXMLList]) : undefined;
        this.data                = options?.data;
        this.nonSIDefinition     = options?.nonSIDefinition !== undefined
            ? assertNotEmptyString(options.nonSIDefinition, 'statement.nonSIDefinition')
            : undefined;
        this.nonSIUnit           = options?.nonSIUnit !== undefined
            ? assertNotEmptyString(options.nonSIUnit, 'statement.nonSIUnit')
            : undefined;
        this.location            = options?.location === undefined
            ? undefined
            : (options.location instanceof DCCLocation ? options.location : new DCCLocation(options.location));
        this.id                  = options?.id;
        this.refId               = normalizeRefTokens(options?.refId, 'refId');
        this.refType             = normalizeRefTokens(options?.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName: 'statement' | 'metaData' = 'statement'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.countryCodesISO3166 !== undefined) {
            for (const c of this.countryCodesISO3166) {
                children.push(textElement(DCC, 'countryCodeISO3166_1', 'dcc', c));
            }
        }
        if (this.convention !== undefined) {
            children.push(textElement(DCC, 'convention', 'dcc', this.convention));
        }
        if (this.traceable !== undefined) {
            children.push(textElement(DCC, 'traceable', 'dcc', String(this.traceable)));
        }
        if (this.norms !== undefined) {
            for (const n of this.norms) {
                children.push(textElement(DCC, 'norm', 'dcc', n));
            }
        }
        if (this.references !== undefined) {
            for (const r of this.references) {
                children.push(textElement(DCC, 'reference', 'dcc', r));
            }
        }
        if (this.links !== undefined) {
            for (const l of this.links) {
                children.push(textElement(DCC, 'link', 'dcc', l));
            }
        }
        if (this.declaration !== undefined) {
            children.push(this.declaration.toXml('declaration'));
        }
        if (this.valid !== undefined) {
            children.push(textElement(DCC, 'valid', 'dcc', String(this.valid)));
        } else if (this.validXMLList !== undefined) {
            children.push(textElement(DCC, 'validXMLList', 'dcc', joinXmlList(this.validXMLList.map(String))));
        }
        if (this.date !== undefined) {
            children.push(textElement(DCC, 'date', 'dcc', this.date));
        }
        if (this.period !== undefined) {
            children.push(textElement(DCC, 'period', 'dcc', this.period));
        }
        if (this.respAuthority !== undefined) {
            children.push(this.respAuthority.toXml('respAuthority'));
        }
        if (this.conformity !== undefined) {
            children.push(textElement(DCC, 'conformity', 'dcc', this.conformity));
        } else if (this.conformityXMLList !== undefined) {
            children.push(textElement(DCC, 'conformityXMLList', 'dcc', joinXmlList(this.conformityXMLList)));
        }
        if (this.data !== undefined) {
            children.push(this.data.toXml('data'));
        }
        if (this.nonSIDefinition !== undefined) {
            children.push(textElement(DCC, 'nonSIDefinition', 'dcc', this.nonSIDefinition));
        }
        if (this.nonSIUnit !== undefined) {
            children.push(textElement(DCC, 'nonSIUnit', 'dcc', this.nonSIUnit));
        }
        if (this.location !== undefined) {
            children.push(this.location.toXml('location'));
        }

        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCStatementMetaData {
        const nameEl      = childElement(element, DCC, 'name');
        const descEl      = childElement(element, DCC, 'description');
        const declEl      = childElement(element, DCC, 'declaration');
        const validListEl = childElement(element, DCC, 'validXMLList');
        const authEl      = childElement(element, DCC, 'respAuthority');
        const confRaw     = childText(element, DCC, 'conformity');
        const confListEl  = childElement(element, DCC, 'conformityXMLList');
        const dataEl      = childElement(element, DCC, 'data');
        const locEl       = childElement(element, DCC, 'location');

        return new DCCStatementMetaData({
            name:                nameEl !== undefined ? DCCText.parse(nameEl)        : undefined,
            description:         descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            countryCodesISO3166: childElements(element, DCC, 'countryCodeISO3166_1').map(el => elementText(el).trim()),
            convention:          childText(element, DCC, 'convention'),
            traceable:           parseOptionalXmlBoolean(childText(element, DCC, 'traceable')),
            norms:               childElements(element, DCC, 'norm').map(elementText),
            references:          childElements(element, DCC, 'reference').map(elementText),
            links:               childElements(element, DCC, 'link').map(elementText),
            declaration:         declEl !== undefined ? DCCRichContent.parse(declEl) : undefined,
            valid:               parseOptionalXmlBoolean(childText(element, DCC, 'valid')),
            validXMLList:        validListEl !== undefined
                ? splitXmlList(elementText(validListEl)).map(parseXmlBoolean)
                : undefined,
            date:                childText(element, DCC, 'date')?.trim(),
            period:              childText(element, DCC, 'period')?.trim(),
            respAuthority:       authEl !== undefined ? DCCContact.parse(authEl) : undefined,
            conformity:          confRaw !== undefined ? (confRaw.trim() as DCCConformityStatus) : undefined,
            conformityXMLList:   confListEl !== undefined
                ? (splitXmlList(elementText(confListEl)) as DCCConformityStatus[])
                : undefined,
            data:                dataEl !== undefined ? DCCData.parse(dataEl)    : undefined,
            nonSIDefinition:     childText(element, DCC, 'nonSIDefinition'),
            nonSIUnit:           childText(element, DCC, 'nonSIUnit'),
            location:            locEl !== undefined  ? DCCLocation.parse(locEl) : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCInstrumentQuantityOptions extends DCCReferenceAttributesInput {
    readonly name?:         DCCTextInput | undefined;
    readonly description?:  DCCRichContentInput | undefined;
    readonly value:         DCCPrimitiveQuantityValueInput;
    readonly metaDataList?: readonly DCCStatementMetaData[] | undefined;
    readonly index?:        number | undefined;
}

/**
 * Instrument quantity (`dcc:instrumentQuantityType`), used for calibration item quantities
 * (`<dcc:itemQuantity>`) and measuring equipment quantities (`<dcc:measuringEquipmentQuantity>`).
 */
export class DCCInstrumentQuantity {

    readonly name:         DCCText | undefined;
    readonly description:  DCCRichContent | undefined;
    readonly value:        DCCPrimitiveQuantityValue;
    readonly metaDataList: readonly DCCStatementMetaData[] | undefined;
    readonly index:        number | undefined;
    readonly id:           string | undefined;
    readonly refId:        readonly string[] | undefined;
    readonly refType:      readonly string[] | undefined;

    constructor(options: DCCInstrumentQuantityOptions) {
        this.name         = options.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description  = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.value        = normalizePrimitiveQuantityValue(options.value);
        this.metaDataList = options.metaDataList !== undefined && options.metaDataList.length > 0
            ? Object.freeze([...options.metaDataList])
            : undefined;
        this.index        = options.index;
        this.id           = options.id;
        this.refId        = normalizeRefTokens(options.refId, 'refId');
        this.refType      = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName: 'itemQuantity' | 'measuringEquipmentQuantity'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        children.push(serializePrimitiveQuantityValue(this.value));
        if (this.metaDataList !== undefined && this.metaDataList.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'metaDataList', 'dcc'), {
                    children: this.metaDataList.map(m => m.toXml('metaData')),
                }),
            );
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this, { index: this.index }),
            children,
        });
    }

    static parse(element: XmlElement): DCCInstrumentQuantity {
        const nameEl = childElement(element, DCC, 'name');
        const descEl = childElement(element, DCC, 'description');
        const metaEl = childElement(element, DCC, 'metaDataList');
        return new DCCInstrumentQuantity({
            name:         nameEl !== undefined ? DCCText.parse(nameEl)        : undefined,
            description:  descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            value:        parsePrimitiveQuantityValueFromChildren(element),
            metaDataList: metaEl !== undefined
                ? childElements(metaEl, DCC, 'metaData').map(el => DCCStatementMetaData.parse(el))
                : undefined,
            index:        readOptionalIndex(element),
            ...readReferenceAttributes(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCMeasuringEquipment & DCCMeasuringEquipmentList
// ---------------------------------------------------------------------------

export interface DCCMeasuringEquipmentOptions extends DCCReferenceAttributesInput {
    readonly name:                          DCCTextInput;
    readonly equipmentClasses?:             readonly DCCEquipmentClass[] | undefined;
    readonly description?:                  DCCRichContentInput | undefined;
    readonly certificate?:                  DCCHash | undefined;
    readonly manufacturer?:                 DCCContactNotStrict | DCCContactNotStrictOptions | undefined;
    readonly model?:                        string | undefined;
    readonly identifications?:              readonly DCCIdentification[] | undefined;
    readonly measuringEquipmentQuantities?: readonly DCCInstrumentQuantity[] | undefined;
    readonly installedSoftware?:            readonly DCCSoftware[] | undefined;
}

/**
 * Measuring equipment or reference standard used during calibration (`dcc:measuringEquipmentType`).
 */
export class DCCMeasuringEquipment {

    readonly name:                         DCCText;
    readonly equipmentClasses:             readonly DCCEquipmentClass[] | undefined;
    readonly description:                  DCCRichContent | undefined;
    readonly certificate:                  DCCHash | undefined;
    readonly manufacturer:                 DCCContactNotStrict | undefined;
    readonly model:                        string | undefined;
    readonly identifications:              readonly DCCIdentification[] | undefined;
    readonly measuringEquipmentQuantities: readonly DCCInstrumentQuantity[] | undefined;
    readonly installedSoftware:            readonly DCCSoftware[] | undefined;
    readonly id:                           string | undefined;
    readonly refId:                        readonly string[] | undefined;
    readonly refType:                      readonly string[] | undefined;

    constructor(options: DCCMeasuringEquipmentOptions) {
        this.name             = DCCText.of(options.name);
        this.equipmentClasses = options.equipmentClasses !== undefined && options.equipmentClasses.length > 0
            ? Object.freeze([...options.equipmentClasses])
            : undefined;
        this.description      = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.certificate      = options.certificate;
        this.manufacturer     = options.manufacturer === undefined
            ? undefined
            : (options.manufacturer instanceof DCCContactNotStrict ? options.manufacturer : new DCCContactNotStrict(options.manufacturer));
        this.model            = options.model !== undefined ? assertNotEmptyString(options.model, 'measuringEquipment.model') : undefined;
        this.identifications  = options.identifications !== undefined && options.identifications.length > 0
            ? Object.freeze([...options.identifications])
            : undefined;
        this.measuringEquipmentQuantities = options.measuringEquipmentQuantities !== undefined && options.measuringEquipmentQuantities.length > 0
            ? Object.freeze([...options.measuringEquipmentQuantities])
            : undefined;
        this.installedSoftware = options.installedSoftware !== undefined && options.installedSoftware.length > 0
            ? Object.freeze([...options.installedSoftware])
            : undefined;
        this.id      = options.id;
        this.refId   = normalizeRefTokens(options.refId, 'refId');
        this.refType = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'measuringEquipment'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.equipmentClasses !== undefined) {
            for (const ec of this.equipmentClasses) {
                children.push(ec.toXml('equipmentClass'));
            }
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.certificate !== undefined) {
            children.push(this.certificate.toXml('certificate'));
        }
        if (this.manufacturer !== undefined) {
            children.push(this.manufacturer.toXml('manufacturer'));
        }
        if (this.model !== undefined) {
            children.push(textElement(DCC, 'model', 'dcc', this.model));
        }
        if (this.identifications !== undefined && this.identifications.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'identifications', 'dcc'), {
                    children: this.identifications.map(i => i.toXml('identification')),
                }),
            );
        }
        if (this.measuringEquipmentQuantities !== undefined && this.measuringEquipmentQuantities.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'measuringEquipmentQuantities', 'dcc'), {
                    children: this.measuringEquipmentQuantities.map(q => q.toXml('measuringEquipmentQuantity')),
                }),
            );
        }
        if (this.installedSoftware !== undefined && this.installedSoftware.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'installedSoftware', 'dcc'), {
                    children: this.installedSoftware.map(s => s.toXml('software')),
                }),
            );
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCMeasuringEquipment {
        const nameEl  = childElement(element, DCC, 'name');
        const descEl  = childElement(element, DCC, 'description');
        const certEl  = childElement(element, DCC, 'certificate');
        const mfgEl   = childElement(element, DCC, 'manufacturer');
        const idsEl   = childElement(element, DCC, 'identifications');
        const qtysEl  = childElement(element, DCC, 'measuringEquipmentQuantities');
        const swEl    = childElement(element, DCC, 'installedSoftware');

        if (nameEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:measuringEquipment requires name.', element.location);
        }

        return new DCCMeasuringEquipment({
            name:             DCCText.parse(nameEl),
            equipmentClasses: childElements(element, DCC, 'equipmentClass').map(el => DCCEquipmentClass.parse(el)),
            description:      descEl !== undefined ? DCCRichContent.parse(descEl)      : undefined,
            certificate:      certEl !== undefined ? DCCHash.parse(certEl)             : undefined,
            manufacturer:     mfgEl !== undefined  ? DCCContactNotStrict.parse(mfgEl)  : undefined,
            model:            childText(element, DCC, 'model'),
            identifications:  idsEl !== undefined
                ? childElements(idsEl, DCC, 'identification').map(el => DCCIdentification.parse(el))
                : undefined,
            measuringEquipmentQuantities: qtysEl !== undefined
                ? childElements(qtysEl, DCC, 'measuringEquipmentQuantity').map(el => DCCInstrumentQuantity.parse(el))
                : undefined,
            installedSoftware: swEl !== undefined
                ? childElements(swEl, DCC, 'software').map(el => DCCSoftware.parse(el))
                : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCMeasuringEquipmentListOptions {
    readonly name?:             DCCTextInput | undefined;
    readonly equipmentClasses?: readonly DCCEquipmentClass[] | undefined;
    readonly description?:      DCCRichContentInput | undefined;
    readonly owner?:            DCCContact | DCCContactOptions | undefined;
    readonly identifications?:  readonly DCCIdentification[] | undefined;
    readonly items:             readonly DCCMeasuringEquipment[];
}

export type DCCMeasuringEquipmentListInput =
    | DCCMeasuringEquipmentList
    | DCCMeasuringEquipmentListOptions
    | readonly DCCMeasuringEquipment[];

/**
 * Measuring equipment list (`dcc:measuringEquipmentListType`).
 */
export class DCCMeasuringEquipmentList {

    readonly name:             DCCText | undefined;
    readonly equipmentClasses: readonly DCCEquipmentClass[] | undefined;
    readonly description:      DCCRichContent | undefined;
    readonly owner:            DCCContact | undefined;
    readonly identifications:  readonly DCCIdentification[] | undefined;
    readonly items:            readonly DCCMeasuringEquipment[];

    constructor(options: DCCMeasuringEquipmentListOptions) {
        if (options.items.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:measuringEquipments requires at least one <dcc:measuringEquipment>.');
        }
        this.name             = options.name !== undefined ? DCCText.of(options.name) : undefined;
        this.equipmentClasses = options.equipmentClasses !== undefined && options.equipmentClasses.length > 0
            ? Object.freeze([...options.equipmentClasses])
            : undefined;
        this.description      = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.owner            = options.owner === undefined
            ? undefined
            : (options.owner instanceof DCCContact ? options.owner : new DCCContact(options.owner));
        this.identifications  = options.identifications !== undefined && options.identifications.length > 0
            ? Object.freeze([...options.identifications])
            : undefined;
        this.items            = Object.freeze([...options.items]);
        Object.freeze(this);
    }

    static of(input: DCCMeasuringEquipmentListInput): DCCMeasuringEquipmentList {
        if (input instanceof DCCMeasuringEquipmentList) {
            return input;
        }
        if (Array.isArray(input)) {
            return new DCCMeasuringEquipmentList({ items: input as readonly DCCMeasuringEquipment[] });
        }
        return new DCCMeasuringEquipmentList(input as DCCMeasuringEquipmentListOptions);
    }

    toXml(localName = 'measuringEquipments'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.equipmentClasses !== undefined) {
            for (const ec of this.equipmentClasses) {
                children.push(ec.toXml('equipmentClass'));
            }
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.owner !== undefined) {
            children.push(this.owner.toXml('owner'));
        }
        if (this.identifications !== undefined && this.identifications.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'identifications', 'dcc'), {
                    children: this.identifications.map(i => i.toXml('identification')),
                }),
            );
        }
        for (const item of this.items) {
            children.push(item.toXml('measuringEquipment'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), { children });
    }

    static parse(element: XmlElement): DCCMeasuringEquipmentList {
        const nameEl  = childElement(element, DCC, 'name');
        const descEl  = childElement(element, DCC, 'description');
        const ownerEl = childElement(element, DCC, 'owner');
        const idsEl   = childElement(element, DCC, 'identifications');
        return new DCCMeasuringEquipmentList({
            name:             nameEl !== undefined  ? DCCText.parse(nameEl)        : undefined,
            equipmentClasses: childElements(element, DCC, 'equipmentClass').map(el => DCCEquipmentClass.parse(el)),
            description:      descEl !== undefined  ? DCCRichContent.parse(descEl) : undefined,
            owner:            ownerEl !== undefined ? DCCContact.parse(ownerEl)    : undefined,
            identifications:  idsEl !== undefined
                ? childElements(idsEl, DCC, 'identification').map(el => DCCIdentification.parse(el))
                : undefined,
            items:            childElements(element, DCC, 'measuringEquipment').map(el => DCCMeasuringEquipment.parse(el)),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCInfluenceCondition (dcc:conditionType)
// ---------------------------------------------------------------------------

export const DCC_ITEM_STATUSES = [
    'beforeAdjustment',
    'afterAdjustment',
    'beforeRepair',
    'afterRepair',
] as const;

export type DCCItemStatus = (typeof DCC_ITEM_STATUSES)[number];

export interface DCCInfluenceConditionOptions extends DCCReferenceAttributesInput {
    readonly name:         DCCTextInput;
    readonly description?: DCCRichContentInput | undefined;
    readonly status?:      DCCItemStatus | undefined;
    readonly certificate?: DCCHash | undefined;
    readonly data?:        DCCData | undefined;
}

/**
 * Environmental or operational influence condition during calibration (`dcc:conditionType`).
 */
export class DCCInfluenceCondition {

    readonly name:        DCCText;
    readonly description: DCCRichContent | undefined;
    readonly status:      DCCItemStatus | undefined;
    readonly certificate: DCCHash | undefined;
    readonly data:        DCCData | undefined;
    readonly id:          string | undefined;
    readonly refId:       readonly string[] | undefined;
    readonly refType:     readonly string[] | undefined;

    constructor(options: DCCInfluenceConditionOptions) {
        if (options.status !== undefined && !DCC_ITEM_STATUSES.includes(options.status)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid influenceCondition status '${options.status}'.`);
        }
        this.name        = DCCText.of(options.name);
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.status      = options.status;
        this.certificate = options.certificate;
        this.data        = options.data;
        this.id          = options.id;
        this.refId       = normalizeRefTokens(options.refId, 'refId');
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'influenceCondition'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.status !== undefined) {
            children.push(textElement(DCC, 'status', 'dcc', this.status));
        }
        if (this.certificate !== undefined) {
            children.push(this.certificate.toXml('certificate'));
        }
        if (this.data !== undefined) {
            children.push(this.data.toXml('data'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCInfluenceCondition {
        const nameEl    = childElement(element, DCC, 'name');
        const descEl    = childElement(element, DCC, 'description');
        const statusRaw = childText(element, DCC, 'status');
        const certEl    = childElement(element, DCC, 'certificate');
        const dataEl    = childElement(element, DCC, 'data');

        if (nameEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:influenceCondition requires name.', element.location);
        }

        return new DCCInfluenceCondition({
            name:        DCCText.parse(nameEl),
            description: descEl !== undefined    ? DCCRichContent.parse(descEl)       : undefined,
            status:      statusRaw !== undefined ? (statusRaw.trim() as DCCItemStatus) : undefined,
            certificate: certEl !== undefined    ? DCCHash.parse(certEl)              : undefined,
            data:        dataEl !== undefined    ? DCCData.parse(dataEl)              : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

// ---------------------------------------------------------------------------
// DCC Uncertainties (v3.4.0 dcc:uncertainties + deprecated relativeUncertainty)
// ---------------------------------------------------------------------------

export const DCC_RELATIVE_UNCERTAINTY_UNITS = ['\\one', '\\percent', '\\ppm'] as const;

export type DCCRelativeUncertaintyUnit = (typeof DCC_RELATIVE_UNCERTAINTY_UNITS)[number];

function assertRelativeUncertaintyUnit(unit: string): DCCRelativeUncertaintyUnit {
    if (!DCC_RELATIVE_UNCERTAINTY_UNITS.includes(unit as DCCRelativeUncertaintyUnit)) {
        throw new DCCModelError(
            'ERR_DCC_INVALID_VALUE',
            `si:unitRelativeUncertainty must be '\\one', '\\percent', or '\\ppm' (got '${unit}').`,
        );
    }
    return unit as DCCRelativeUncertaintyUnit;
}

function requireCoverageProbabilityInput(input: DecimalInput): DSIProbability {
    if (input === 'NaN') {
        return 'NaN';
    }
    const dec = toDecimalNumber(input);
    if (isNegative(dec) || compareDecimal(dec, DECIMAL_ONE) > 0) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'si:coverageProbability must lie in [0, 1].');
    }
    return dec;
}

function parseCoverageProbabilityInput(input: DecimalInput | undefined): DSIProbability | undefined {
    return input !== undefined ? requireCoverageProbabilityInput(input) : undefined;
}

function requireCoverageFactorInput(input: DecimalInput): DecimalNumber {
    const dec = toDecimalNumber(input);
    if (compareDecimal(dec, DECIMAL_ONE) < 0) {
        throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'si:coverageFactor must be >= 1.');
    }
    return dec;
}

function parseCoverageFactorInput(input: DecimalInput | undefined): DecimalNumber | undefined {
    return input !== undefined ? requireCoverageFactorInput(input) : undefined;
}

export interface DCCRelativeUncertaintySingleOptions extends DCCReferenceAttributesInput {
    readonly mode?:                'single' | undefined;
    readonly value:                DecimalInput;
    readonly unit:                 DCCRelativeUncertaintyUnit;
    readonly coverageFactor?:      DecimalInput | undefined;
    readonly coverageProbability?: DecimalInput | undefined;
    readonly distribution?:        string | undefined;
}

export interface DCCRelativeUncertaintyXmlListOptions extends DCCReferenceAttributesInput {
    readonly mode:                  'xmlList';
    readonly values:                readonly DecimalInput[];
    readonly units:                 readonly DCCRelativeUncertaintyUnit[];
    readonly coverageFactors?:      readonly DecimalInput[] | undefined;
    readonly coverageProbabilities?: readonly DecimalInput[] | undefined;
    readonly distributions?:        readonly string[] | undefined;
}

/**
 * DCC v3.4.0 relative uncertainty (`dcc:relativeUncertaintyType`), supporting both scalar (`si:real`)
 * and `XMLList` (`si:realListXMLList`) relative uncertainties with exact `DecimalNumber` precision.
 */
export class DCCRelativeUncertainty {

    readonly mode:                  'single' | 'xmlList';
    readonly values:                readonly DecimalNumber[];
    readonly units:                 readonly DCCRelativeUncertaintyUnit[];
    readonly coverageFactors:       readonly DecimalNumber[] | undefined;
    readonly coverageProbabilities: readonly DSIProbability[] | undefined;
    readonly distributions:         readonly string[] | undefined;
    readonly id:                    string | undefined;
    readonly refId:                 readonly string[] | undefined;
    readonly refType:               readonly string[] | undefined;

    constructor(options: DCCRelativeUncertaintySingleOptions | DCCRelativeUncertaintyXmlListOptions) {
        if (options.mode === 'xmlList') {
            if (options.values.length === 0 || options.units.length === 0) {
                throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'dcc:relativeUncertainty XMLList requires non-empty values and units.');
            }
            this.mode                  = 'xmlList';
            this.values                = Object.freeze(options.values.map(toDecimalNumber));
            this.units                 = Object.freeze(options.units.map(assertRelativeUncertaintyUnit));
            this.coverageFactors       = options.coverageFactors !== undefined && options.coverageFactors.length > 0
                ? Object.freeze(options.coverageFactors.map(requireCoverageFactorInput))
                : undefined;
            this.coverageProbabilities = options.coverageProbabilities !== undefined && options.coverageProbabilities.length > 0
                ? Object.freeze(options.coverageProbabilities.map(requireCoverageProbabilityInput))
                : undefined;
            this.distributions         = options.distributions !== undefined && options.distributions.length > 0
                ? Object.freeze([...options.distributions])
                : undefined;
        } else {
            this.mode   = 'single';
            this.values = Object.freeze([toDecimalNumber(options.value)]);
            this.units  = Object.freeze([assertRelativeUncertaintyUnit(options.unit)]);
            const k     = parseCoverageFactorInput(options.coverageFactor);
            const p     = parseCoverageProbabilityInput(options.coverageProbability);
            this.coverageFactors       = k !== undefined ? Object.freeze([k]) : undefined;
            this.coverageProbabilities = p !== undefined ? Object.freeze([p]) : undefined;
            this.distributions         = options.distribution !== undefined ? Object.freeze([options.distribution]) : undefined;
        }
        this.id      = options.id;
        this.refId   = normalizeRefTokens(options.refId, 'refId');
        this.refType = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'relativeUncertainty'): XmlElement {
        const children: XmlElement[] = [];
        if (this.mode === 'single') {
            const v0 = this.values[0];
            const u0 = this.units[0];
            if (v0 !== undefined) {
                children.push(textElement(DCC, 'relativeUncertaintyValue', 'dcc', formatDSIDecimal(v0)));
            }
            if (u0 !== undefined) {
                children.push(textElement(SI, 'unitRelativeUncertainty', 'si', u0));
            }
            if (this.coverageFactors?.[0] !== undefined) {
                children.push(textElement(SI, 'coverageFactor', 'si', formatDSIDecimal(this.coverageFactors[0])));
            }
            if (this.coverageProbabilities?.[0] !== undefined) {
                children.push(textElement(SI, 'coverageProbability', 'si', formatDSIProbability(this.coverageProbabilities[0])));
            }
            if (this.distributions?.[0] !== undefined) {
                children.push(textElement(SI, 'distribution', 'si', this.distributions[0]));
            }
        } else {
            children.push(textElement(DCC, 'relativeUncertaintyValueXMLList', 'dcc', joinXmlList(this.values.map(formatDSIDecimal))));
            children.push(textElement(SI, 'unitRelativeUncertaintyXMLList', 'si', joinXmlList(this.units)));
            if (this.coverageFactors !== undefined && this.coverageFactors.length > 0) {
                children.push(textElement(SI, 'coverageFactorXMLList', 'si', joinXmlList(this.coverageFactors.map(formatDSIDecimal))));
            }
            if (this.coverageProbabilities !== undefined && this.coverageProbabilities.length > 0) {
                children.push(textElement(SI, 'coverageProbabilityXMLList', 'si', joinXmlList(this.coverageProbabilities.map(formatDSIProbability))));
            }
            if (this.distributions !== undefined && this.distributions.length > 0) {
                children.push(textElement(SI, 'distributionXMLList', 'si', joinXmlList(this.distributions)));
            }
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCRelativeUncertainty {
        const singleVal = childText(element, DCC, 'relativeUncertaintyValue');
        if (singleVal !== undefined) {
            const val  = tryParseDSIDecimal(singleVal);
            const unit = childText(element, SI, 'unitRelativeUncertainty')?.trim();
            if (val === undefined || unit === undefined) {
                throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'Invalid dcc:relativeUncertainty scalar value or unit.', element.location);
            }
            const kRaw = childText(element, SI, 'coverageFactor');
            const pRaw = childText(element, SI, 'coverageProbability');
            return new DCCRelativeUncertainty({
                mode:                'single',
                value:               val,
                unit:                assertRelativeUncertaintyUnit(unit),
                coverageFactor:      kRaw !== undefined ? tryParseDSIDecimal(kRaw) : undefined,
                coverageProbability: pRaw !== undefined
                    ? (tryParseDSIProbability(pRaw) === 'NaN' ? 'NaN' : tryParseDSIProbability(pRaw))
                    : undefined,
                distribution:        childText(element, SI, 'distribution'),
                ...readReferenceAttributes(element),
            });
        }

        const listValText = childText(element, DCC, 'relativeUncertaintyValueXMLList');
        const listUnitTxt = childText(element, SI, 'unitRelativeUncertaintyXMLList');
        const vals        = tryParseDSIDecimalList(listValText);
        if (vals === undefined || listUnitTxt === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:relativeUncertainty requires scalar or XMLList values and units.', element.location);
        }
        const kListTxt = childText(element, SI, 'coverageFactorXMLList');
        const pListTxt = childText(element, SI, 'coverageProbabilityXMLList');
        const dListTxt = childText(element, SI, 'distributionXMLList');

        return new DCCRelativeUncertainty({
            mode:                  'xmlList',
            values:                vals,
            units:                 splitXmlList(listUnitTxt).map(assertRelativeUncertaintyUnit),
            coverageFactors:       kListTxt !== undefined ? tryParseDSIDecimalList(kListTxt) : undefined,
            coverageProbabilities: pListTxt !== undefined
                ? splitXmlList(pListTxt).map(t => {
                      const p = tryParseDSIProbability(t);
                      if (p === undefined) {
                          throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid coverageProbability '${t}'.`, element.location);
                      }
                      return p;
                  })
                : undefined,
            distributions:         dListTxt !== undefined ? splitXmlList(dListTxt) : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCFormulaUncertaintyOptions extends DCCReferenceAttributesInput {
    readonly formula:              DCCFormula;
    readonly coverageFactor?:      DecimalInput | undefined;
    readonly coverageProbability?: DecimalInput | undefined;
}

/**
 * DCC v3.4.0 formula-based uncertainty (`dcc:formulaUncertaintyType`).
 */
export class DCCFormulaUncertainty {

    readonly formula:             DCCFormula;
    readonly coverageFactor:      DecimalNumber | undefined;
    readonly coverageProbability: DSIProbability | undefined;
    readonly id:                  string | undefined;
    readonly refId:               readonly string[] | undefined;
    readonly refType:             readonly string[] | undefined;

    constructor(options: DCCFormulaUncertaintyOptions) {
        this.formula             = options.formula;
        this.coverageFactor      = parseCoverageFactorInput(options.coverageFactor);
        this.coverageProbability = parseCoverageProbabilityInput(options.coverageProbability);
        this.id                  = options.id;
        this.refId               = normalizeRefTokens(options.refId, 'refId');
        this.refType             = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'formulaUncertainty'): XmlElement {
        const children: XmlElement[] = [this.formula.toXml('formula')];
        if (this.coverageFactor !== undefined) {
            children.push(textElement(SI, 'coverageFactor', 'si', formatDSIDecimal(this.coverageFactor)));
        }
        if (this.coverageProbability !== undefined) {
            children.push(textElement(SI, 'coverageProbability', 'si', formatDSIProbability(this.coverageProbability)));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCFormulaUncertainty {
        const formulaEl = childElement(element, DCC, 'formula');
        if (formulaEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:formulaUncertainty requires dcc:formula.', element.location);
        }
        const kRaw = childText(element, SI, 'coverageFactor');
        const pRaw = childText(element, SI, 'coverageProbability');
        return new DCCFormulaUncertainty({
            formula:             DCCFormula.parse(formulaEl),
            coverageFactor:      kRaw !== undefined ? tryParseDSIDecimal(kRaw)     : undefined,
            coverageProbability: pRaw !== undefined ? tryParseDSIProbability(pRaw) : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export type DCCUncertaintyContent =
    | { readonly kind: 'relativeUncertainty'; readonly relativeUncertainty: DCCRelativeUncertainty }
    | { readonly kind: 'formulaUncertainty';  readonly formulaUncertainty: DCCFormulaUncertainty };

export interface DCCUncertaintyOptions extends DCCReferenceAttributesInput {
    readonly name?:        DCCTextInput | undefined;
    readonly description?: DCCRichContentInput | undefined;
    readonly content:      DCCUncertaintyContent | DCCRelativeUncertainty | DCCFormulaUncertainty;
}

/**
 * DCC v3.4.0 uncertainty entry (`dcc:uncertaintyType`) inside `<dcc:uncertainties>`.
 */
export class DCCUncertainty {

    readonly name:        DCCText | undefined;
    readonly description: DCCRichContent | undefined;
    readonly content:     DCCUncertaintyContent;
    readonly id:          string | undefined;
    readonly refId:       readonly string[] | undefined;
    readonly refType:     readonly string[] | undefined;

    constructor(options: DCCUncertaintyOptions) {
        let normalized: DCCUncertaintyContent;
        if (options.content instanceof DCCRelativeUncertainty) {
            normalized = Object.freeze({ kind: 'relativeUncertainty', relativeUncertainty: options.content });
        } else if (options.content instanceof DCCFormulaUncertainty) {
            normalized = Object.freeze({ kind: 'formulaUncertainty', formulaUncertainty: options.content });
        } else {
            normalized = options.content;
        }
        this.name        = options.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.content     = normalized;
        this.id          = options.id;
        this.refId       = normalizeRefTokens(options.refId, 'refId');
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'uncertainty'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.content.kind === 'relativeUncertainty') {
            children.push(this.content.relativeUncertainty.toXml('relativeUncertainty'));
        } else {
            children.push(this.content.formulaUncertainty.toXml('formulaUncertainty'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCUncertainty {
        const nameEl = childElement(element, DCC, 'name');
        const descEl = childElement(element, DCC, 'description');
        const relEl  = childElement(element, DCC, 'relativeUncertainty');
        const fmlEl  = childElement(element, DCC, 'formulaUncertainty');

        let content: DCCUncertaintyContent;
        if (relEl !== undefined) {
            content = Object.freeze({ kind: 'relativeUncertainty', relativeUncertainty: DCCRelativeUncertainty.parse(relEl) });
        } else if (fmlEl !== undefined) {
            content = Object.freeze({ kind: 'formulaUncertainty', formulaUncertainty: DCCFormulaUncertainty.parse(fmlEl) });
        } else {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:uncertainty requires relativeUncertainty or formulaUncertainty.', element.location);
        }

        return new DCCUncertainty({
            name:        nameEl !== undefined ? DCCText.parse(nameEl)        : undefined,
            description: descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            content,
            ...readReferenceAttributes(element),
        });
    }

}

function renderUncertaintyList(list: DCCAttributedList<DCCUncertainty>): XmlElement {
    return createXmlElement(qname(DCC, 'uncertainties', 'dcc'), {
        attributes: buildReferenceXmlAttributes(list),
        children:   list.items.map(u => u.toXml('uncertainty')),
    });
}

function parseUncertaintyList(element: XmlElement): DCCAttributedList<DCCUncertainty> {
    return normalizeAttributedList(
        {
            items: childElements(element, DCC, 'uncertainty').map(el => DCCUncertainty.parse(el)),
            ...readReferenceAttributes(element),
        },
        'dcc:uncertainties',
    );
}

/**
 * Lossless representation of deprecated `dcc:relativeUncertaintyDeprecatedType` on `dcc:quantity`.
 */
export type DCCRelativeUncertaintyDeprecated =
    | { readonly kind: 'single';  readonly real: DSIReal }
    | { readonly kind: 'xmlList'; readonly list: DSIRealListXmlList };

function renderDeprecatedRelativeUncertainty(dep: DCCRelativeUncertaintyDeprecated): XmlElement {
    if (dep.kind === 'single') {
        const siEl = dep.real.toXml();
        return createXmlElement(qname(DCC, 'relativeUncertainty', 'dcc'), {
            children: [createXmlElement(qname(DCC, 'relativeUncertaintySingle', 'dcc'), { children: siEl.children })],
        });
    }
    const siListEl = dep.list.toXml();
    return createXmlElement(qname(DCC, 'relativeUncertainty', 'dcc'), {
        children: [createXmlElement(qname(DCC, 'relativeUncertaintyXmlList', 'dcc'), { children: siListEl.children })],
    });
}

function parseDeprecatedRelativeUncertainty(element: XmlElement): DCCRelativeUncertaintyDeprecated {
    const singleEl = childElement(element, DCC, 'relativeUncertaintySingle');
    if (singleEl !== undefined) {
        const real = DSIReal.parse(createXmlElement(DSIReal.XML_NAME, { children: singleEl.children }));
        return Object.freeze({ kind: 'single', real });
    }
    const listEl = childElement(element, DCC, 'relativeUncertaintyXmlList');
    if (listEl !== undefined) {
        const list = DSIRealListXmlList.parse(createXmlElement(DSIRealListXmlList.XML_NAME, { children: listEl.children }));
        return Object.freeze({ kind: 'xmlList', list });
    }
    throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'Invalid deprecated dcc:relativeUncertainty element.', element.location);
}

// ---------------------------------------------------------------------------
// DCCQuantity, DCCList, DCCData, DCCResult, DCCMeasurementResult(List)
// ---------------------------------------------------------------------------

export type DCCQuantityValue =
    | DCCPrimitiveQuantityValue
    | { readonly kind: 'dsiList'; readonly list: DSIList };

export type DCCQuantityValueInput =
    | DCCPrimitiveQuantityValueInput
    | DSIList
    | { readonly kind: 'dsiList'; readonly list: DSIList };

function normalizeQuantityValue(input: DCCQuantityValueInput): DCCQuantityValue {
    if (input instanceof DSIList) {
        return Object.freeze({ kind: 'dsiList', list: input });
    }
    if (input.kind === 'dsiList') {
        return input;
    }
    return normalizePrimitiveQuantityValue(input);
}

export interface DCCQuantityOptions extends DCCReferenceAttributesInput {
    readonly name?:                DCCTextInput | undefined;
    readonly description?:         DCCRichContentInput | undefined;
    readonly value:                DCCQuantityValueInput;
    readonly uncertainties?:       DCCAttributedListInput<DCCUncertainty> | undefined;
    readonly relativeUncertainty?: DCCRelativeUncertaintyDeprecated | undefined;
    readonly measurands?:          DCCAttributedListInput<DCCMeasurand> | undefined;
    readonly usedMethods?:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware?:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments?: DCCMeasuringEquipmentListInput | undefined;
    readonly influenceConditions?: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData?: readonly DCCStatementMetaData[] | undefined;
    readonly index?:               number | undefined;
}

/**
 * Measurement quantity (`dcc:quantityType`), holding a D-SI quantity (or `noQuantity` / `charsXMLList`)
 * together with optional uncertainties, measurands, methods, equipment, conditions, and metadata.
 */
export class DCCQuantity {

    readonly name:                DCCText | undefined;
    readonly description:         DCCRichContent | undefined;
    readonly value:               DCCQuantityValue;
    readonly uncertainties:       DCCAttributedList<DCCUncertainty> | undefined;
    readonly relativeUncertainty: DCCRelativeUncertaintyDeprecated | undefined;
    readonly measurands:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData: readonly DCCStatementMetaData[] | undefined;
    readonly index:               number | undefined;
    readonly id:                  string | undefined;
    readonly refId:               readonly string[] | undefined;
    readonly refType:             readonly string[] | undefined;

    constructor(options: DCCQuantityOptions) {
        if (options.uncertainties !== undefined && options.relativeUncertainty !== undefined) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'dcc:quantity cannot specify both uncertainties and deprecated relativeUncertainty.');
        }

        this.name                = options.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description         = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.value               = normalizeQuantityValue(options.value);
        this.uncertainties       = normalizeAttributedList(options.uncertainties, 'dcc:uncertainties');
        this.relativeUncertainty = options.relativeUncertainty;
        this.measurands          = normalizeAttributedList(options.measurands, 'dcc:measurands');
        this.usedMethods         = options.usedMethods !== undefined && options.usedMethods.length > 0
            ? Object.freeze([...options.usedMethods])
            : undefined;
        this.usedSoftware        = options.usedSoftware !== undefined && options.usedSoftware.length > 0
            ? Object.freeze([...options.usedSoftware])
            : undefined;
        this.measuringEquipments = options.measuringEquipments !== undefined
            ? DCCMeasuringEquipmentList.of(options.measuringEquipments)
            : undefined;
        this.influenceConditions = options.influenceConditions !== undefined && options.influenceConditions.length > 0
            ? Object.freeze([...options.influenceConditions])
            : undefined;
        this.measurementMetaData = options.measurementMetaData !== undefined && options.measurementMetaData.length > 0
            ? Object.freeze([...options.measurementMetaData])
            : undefined;
        this.index               = options.index;
        this.id                  = options.id;
        this.refId               = normalizeRefTokens(options.refId, 'refId');
        this.refType             = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    /** Returns the underlying D-SI quantity if this `DCCQuantity` wraps a D-SI value, or `undefined` otherwise. */
    get dsiQuantity(): AnyDSIQuantity | undefined {
        if (this.value.kind === 'dsi') {
            return this.value.quantity;
        }
        if (this.value.kind === 'dsiList') {
            return this.value.list;
        }
        return undefined;
    }

    toXml(localName = 'quantity'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.value.kind === 'dsiList') {
            children.push(this.value.list.toXml());
        } else {
            children.push(serializePrimitiveQuantityValue(this.value));
        }

        if (this.relativeUncertainty !== undefined) {
            children.push(renderDeprecatedRelativeUncertainty(this.relativeUncertainty));
        } else if (this.uncertainties !== undefined) {
            children.push(renderUncertaintyList(this.uncertainties));
        }

        appendCommonContextElements(children, this);

        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this, { index: this.index }),
            children,
        });
    }

    static parse(element: XmlElement): DCCQuantity {
        const nameEl   = childElement(element, DCC, 'name');
        const descEl   = childElement(element, DCC, 'description');
        const siListEl = childElement(element, SI, 'list');
        const relUncEl = childElement(element, DCC, 'relativeUncertainty');
        const uncsEl   = childElement(element, DCC, 'uncertainties');

        const value: DCCQuantityValue = siListEl !== undefined
            ? Object.freeze({ kind: 'dsiList', list: DSIList.parse(siListEl) })
            : parsePrimitiveQuantityValueFromChildren(element);

        const ctx = parseCommonContextElements(element);

        return new DCCQuantity({
            name:                nameEl !== undefined   ? DCCText.parse(nameEl)                       : undefined,
            description:         descEl !== undefined   ? DCCRichContent.parse(descEl)                : undefined,
            value,
            relativeUncertainty: relUncEl !== undefined ? parseDeprecatedRelativeUncertainty(relUncEl) : undefined,
            uncertainties:       uncsEl !== undefined   ? parseUncertaintyList(uncsEl)                : undefined,
            ...ctx,
            index:               readOptionalIndex(element),
            ...readReferenceAttributes(element),
        });
    }

}

export type DCCListItem = DCCList | DCCQuantity | DCCRefList;

export interface DCCListOptions extends DCCReferenceAttributesInput {
    readonly name?:                DCCTextInput | undefined;
    readonly description?:         DCCRichContentInput | undefined;
    readonly dateTime?:            string | undefined;
    readonly dateTimeXMLList?:     readonly string[] | undefined;
    readonly items:                readonly DCCListItem[];
    readonly measurands?:          DCCAttributedListInput<DCCMeasurand> | undefined;
    readonly usedMethods?:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware?:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments?: DCCMeasuringEquipmentListInput | undefined;
    readonly influenceConditions?: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData?: readonly DCCStatementMetaData[] | undefined;
    readonly uncertainties?:       DCCAttributedListInput<DCCUncertainty> | undefined;
    readonly listDimension?:       number | undefined;
}

/**
 * Recursive structure for tables, matrices, and higher-dimensional tensors of quantities (`dcc:listType`).
 */
export class DCCList {

    readonly name:                DCCText | undefined;
    readonly description:         DCCRichContent | undefined;
    readonly dateTime:            string | undefined;
    readonly dateTimeXMLList:     readonly string[] | undefined;
    readonly items:               readonly DCCListItem[];
    readonly measurands:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData: readonly DCCStatementMetaData[] | undefined;
    readonly uncertainties:       DCCAttributedList<DCCUncertainty> | undefined;
    readonly listDimension:       number | undefined;
    readonly id:                  string | undefined;
    readonly refId:               readonly string[] | undefined;
    readonly refType:             readonly string[] | undefined;

    constructor(options: DCCListOptions) {
        if (options.items.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:listType requires at least one list, quantity, or refList child.');
        }
        if (options.dateTime !== undefined && options.dateTimeXMLList !== undefined) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'dcc:listType cannot specify both dateTime and dateTimeXMLList.');
        }
        if (options.dateTime !== undefined && !isValidXsdDateTime(options.dateTime)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid xs:dateTime '${options.dateTime}' in dcc:listType.`);
        }
        if (options.dateTimeXMLList?.some(dt => !isValidXsdDateTime(dt)) === true) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', 'Invalid xs:dateTime inside dcc:listType dateTimeXMLList.');
        }
        if (options.listDimension !== undefined && (!Number.isSafeInteger(options.listDimension) || options.listDimension < 1)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `dcc:list @listDimension (${String(options.listDimension)}) must be a positive integer.`);
        }

        this.name                = options.name !== undefined        ? DCCText.of(options.name)               : undefined;
        this.description         = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.dateTime            = options.dateTime;
        this.dateTimeXMLList     = options.dateTimeXMLList !== undefined ? Object.freeze([...options.dateTimeXMLList]) : undefined;
        this.items               = Object.freeze([...options.items]);
        this.measurands          = normalizeAttributedList(options.measurands, 'dcc:measurands');
        this.usedMethods         = options.usedMethods !== undefined && options.usedMethods.length > 0
            ? Object.freeze([...options.usedMethods])
            : undefined;
        this.usedSoftware        = options.usedSoftware !== undefined && options.usedSoftware.length > 0
            ? Object.freeze([...options.usedSoftware])
            : undefined;
        this.measuringEquipments = options.measuringEquipments !== undefined
            ? DCCMeasuringEquipmentList.of(options.measuringEquipments)
            : undefined;
        this.influenceConditions = options.influenceConditions !== undefined && options.influenceConditions.length > 0
            ? Object.freeze([...options.influenceConditions])
            : undefined;
        this.measurementMetaData = options.measurementMetaData !== undefined && options.measurementMetaData.length > 0
            ? Object.freeze([...options.measurementMetaData])
            : undefined;
        this.uncertainties       = normalizeAttributedList(options.uncertainties, 'dcc:uncertainties');
        this.listDimension       = options.listDimension;
        this.id                  = options.id;
        this.refId               = normalizeRefTokens(options.refId, 'refId');
        this.refType             = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    /** Recursively collects all {@link DCCQuantity} entries inside this list. */
    allQuantities(): readonly DCCQuantity[] {
        const out: DCCQuantity[] = [];
        for (const item of this.items) {
            if (item instanceof DCCQuantity) {
                out.push(item);
            } else if (item instanceof DCCList) {
                out.push(...item.allQuantities());
            }
        }
        return Object.freeze(out);
    }

    toXml(localName = 'list'): XmlElement {
        const children: XmlElement[] = [];
        if (this.name !== undefined) {
            children.push(this.name.toXml('name'));
        }
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.dateTime !== undefined) {
            children.push(textElement(DCC, 'dateTime', 'dcc', this.dateTime));
        } else if (this.dateTimeXMLList !== undefined) {
            children.push(textElement(DCC, 'dateTimeXMLList', 'dcc', joinXmlList(this.dateTimeXMLList)));
        }
        for (const item of this.items) {
            if (item instanceof DCCQuantity) {
                children.push(item.toXml('quantity'));
            } else if (item instanceof DCCList) {
                children.push(item.toXml('list'));
            } else {
                children.push(item.toXml('refList'));
            }
        }

        appendCommonContextElements(children, this);

        if (this.uncertainties !== undefined) {
            children.push(renderUncertaintyList(this.uncertainties));
        }

        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this, { listDimension: this.listDimension }),
            children,
        });
    }

    static parse(element: XmlElement): DCCList {
        const nameEl   = childElement(element, DCC, 'name');
        const descEl   = childElement(element, DCC, 'description');
        const dt       = childText(element, DCC, 'dateTime')?.trim();
        const dtListEl = childElement(element, DCC, 'dateTimeXMLList');
        const uncsEl   = childElement(element, DCC, 'uncertainties');
        const dimRaw   = attributeValue(element, 'listDimension');

        let listDimension: number | undefined;
        if (dimRaw !== undefined) {
            const trimmed = dimRaw.trim();
            if (!/^\+?[1-9]\d*$/.test(trimmed)) {
                throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid @listDimension '${dimRaw}'.`, element.location);
            }
            listDimension = Number.parseInt(trimmed, 10);
        }

        const items: DCCListItem[] = [];
        for (const child of childElements(element, DCC)) {
            switch (child.name.localName) {
                case 'list':
                    items.push(DCCList.parse(child));
                    break;
                case 'quantity':
                    items.push(DCCQuantity.parse(child));
                    break;
                case 'refList':
                    items.push(DCCRefList.parse(child));
                    break;
                default:
                    break;
            }
        }

        const ctx = parseCommonContextElements(element);

        return new DCCList({
            name:            nameEl !== undefined   ? DCCText.parse(nameEl)                       : undefined,
            description:     descEl !== undefined   ? DCCRichContent.parse(descEl)                : undefined,
            dateTime:        dt,
            dateTimeXMLList: dtListEl !== undefined ? splitXmlList(elementText(dtListEl))         : undefined,
            items,
            ...ctx,
            uncertainties:   uncsEl !== undefined   ? parseUncertaintyList(uncsEl)                : undefined,
            listDimension,
            ...readReferenceAttributes(element),
        });
    }

}

export type DCCDataItem =
    | { readonly kind: 'text';     readonly text: DCCRichContent }
    | { readonly kind: 'formula';  readonly formula: DCCFormula }
    | { readonly kind: 'byteData'; readonly byteData: DCCByteData }
    | { readonly kind: 'xml';      readonly xml: DCCXml }
    | { readonly kind: 'quantity'; readonly quantity: DCCQuantity }
    | { readonly kind: 'list';     readonly list: DCCList };

export type DCCDataItemInput =
    | DCCDataItem
    | DCCQuantity
    | DCCList
    | DCCFormula
    | DCCByteData
    | DCCXml
    | DCCRichContent;

function normalizeDataItem(input: DCCDataItemInput): DCCDataItem {
    if (input instanceof DCCQuantity) {
        return Object.freeze({ kind: 'quantity', quantity: input });
    }
    if (input instanceof DCCList) {
        return Object.freeze({ kind: 'list', list: input });
    }
    if (input instanceof DCCFormula) {
        return Object.freeze({ kind: 'formula', formula: input });
    }
    if (input instanceof DCCByteData) {
        return Object.freeze({ kind: 'byteData', byteData: input });
    }
    if (input instanceof DCCXml) {
        return Object.freeze({ kind: 'xml', xml: input });
    }
    if (input instanceof DCCRichContent) {
        return Object.freeze({ kind: 'text', text: input });
    }
    return input;
}

export interface DCCDataOptions extends DCCReferenceAttributesInput {
    readonly items:          readonly DCCDataItemInput[];
    readonly uncertainties?: DCCAttributedListInput<DCCUncertainty> | undefined;
}

/**
 * Polymorphic data container (`dcc:dataType`) holding ordered text, formulas, binary files,
 * XML blocks, quantities, and/or multi-dimensional lists.
 */
export class DCCData {

    readonly items:         readonly DCCDataItem[];
    readonly uncertainties: DCCAttributedList<DCCUncertainty> | undefined;
    readonly id:            string | undefined;
    readonly refId:         readonly string[] | undefined;
    readonly refType:       readonly string[] | undefined;

    constructor(options: DCCDataOptions | readonly DCCDataItemInput[]) {
        const opts: DCCDataOptions = Array.isArray(options)
            ? { items: options as readonly DCCDataItemInput[] }
            : (options as DCCDataOptions);

        if (opts.items.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:dataType requires at least one child item.');
        }

        this.items         = Object.freeze(opts.items.map(normalizeDataItem));
        this.uncertainties = normalizeAttributedList(opts.uncertainties, 'dcc:uncertainties');
        this.id            = opts.id;
        this.refId         = normalizeRefTokens(opts.refId, 'refId');
        this.refType       = normalizeRefTokens(opts.refType, 'refType');
        Object.freeze(this);
    }

    /** Collects all {@link DCCQuantity} instances directly or recursively inside this data block. */
    allQuantities(): readonly DCCQuantity[] {
        const out: DCCQuantity[] = [];
        for (const item of this.items) {
            if (item.kind === 'quantity') {
                out.push(item.quantity);
            } else if (item.kind === 'list') {
                out.push(...item.list.allQuantities());
            }
        }
        return Object.freeze(out);
    }

    toXml(localName = 'data'): XmlElement {
        const children: XmlElement[] = [];
        for (const item of this.items) {
            switch (item.kind) {
                case 'text':
                    children.push(item.text.toXml('text'));
                    break;
                case 'formula':
                    children.push(item.formula.toXml('formula'));
                    break;
                case 'byteData':
                    children.push(item.byteData.toXml('byteData'));
                    break;
                case 'xml':
                    children.push(item.xml.toXml('xml'));
                    break;
                case 'quantity':
                    children.push(item.quantity.toXml('quantity'));
                    break;
                case 'list':
                    children.push(item.list.toXml('list'));
                    break;
            }
        }
        if (this.uncertainties !== undefined) {
            children.push(renderUncertaintyList(this.uncertainties));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCData {
        const items: DCCDataItem[] = [];
        let uncertainties: DCCAttributedList<DCCUncertainty> | undefined;

        for (const child of childElements(element, DCC)) {
            switch (child.name.localName) {
                case 'text':
                    items.push(Object.freeze({ kind: 'text', text: DCCRichContent.parse(child) }));
                    break;
                case 'formula':
                    items.push(Object.freeze({ kind: 'formula', formula: DCCFormula.parse(child) }));
                    break;
                case 'byteData':
                    items.push(Object.freeze({ kind: 'byteData', byteData: DCCByteData.parse(child) }));
                    break;
                case 'xml':
                    items.push(Object.freeze({ kind: 'xml', xml: DCCXml.parse(child) }));
                    break;
                case 'quantity':
                    items.push(Object.freeze({ kind: 'quantity', quantity: DCCQuantity.parse(child) }));
                    break;
                case 'list':
                    items.push(Object.freeze({ kind: 'list', list: DCCList.parse(child) }));
                    break;
                case 'uncertainties':
                    uncertainties = parseUncertaintyList(child);
                    break;
                default:
                    throw new DCCModelError('ERR_DCC_INVALID_ELEMENT', `Unexpected child '<dcc:${child.name.localName}>' in dcc:dataType.`, child.location);
            }
        }

        return new DCCData({
            items,
            uncertainties,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCResultOptions extends DCCReferenceAttributesInput {
    readonly name:         DCCTextInput;
    readonly description?: DCCRichContentInput | undefined;
    readonly data:         DCCData | readonly DCCDataItemInput[];
}

/**
 * Calibration result entry (`dcc:resultType`).
 */
export class DCCResult {

    readonly name:        DCCText;
    readonly description: DCCRichContent | undefined;
    readonly data:        DCCData;
    readonly id:          string | undefined;
    readonly refId:       readonly string[] | undefined;
    readonly refType:     readonly string[] | undefined;

    constructor(options: DCCResultOptions) {
        this.name        = DCCText.of(options.name);
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.data        = options.data instanceof DCCData ? options.data : new DCCData(options.data);
        this.id          = options.id;
        this.refId       = normalizeRefTokens(options.refId, 'refId');
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'result'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        children.push(this.data.toXml('data'));
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCResult {
        const nameEl = childElement(element, DCC, 'name');
        const descEl = childElement(element, DCC, 'description');
        const dataEl = childElement(element, DCC, 'data');
        if (nameEl === undefined || dataEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:result requires name and data.', element.location);
        }
        return new DCCResult({
            name:        DCCText.parse(nameEl),
            description: descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            data:        DCCData.parse(dataEl),
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCMeasurementResultOptions extends DCCReferenceAttributesInput {
    readonly name:                 DCCTextInput;
    readonly description?:         DCCRichContentInput | undefined;
    readonly measurands?:          DCCAttributedListInput<DCCMeasurand> | undefined;
    readonly usedMethods?:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware?:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments?: DCCMeasuringEquipmentListInput | undefined;
    readonly influenceConditions?: readonly DCCInfluenceCondition[] | undefined;
    readonly results:              readonly DCCResult[];
    readonly measurementMetaData?: readonly DCCStatementMetaData[] | undefined;
}

/**
 * Measurement result section (`dcc:measurementResultType`).
 */
export class DCCMeasurementResult {

    readonly name:                DCCText;
    readonly description:         DCCRichContent | undefined;
    readonly measurands:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions: readonly DCCInfluenceCondition[] | undefined;
    readonly results:             readonly DCCResult[];
    readonly measurementMetaData: readonly DCCStatementMetaData[] | undefined;
    readonly id:                  string | undefined;
    readonly refId:               readonly string[] | undefined;
    readonly refType:             readonly string[] | undefined;

    constructor(options: DCCMeasurementResultOptions) {
        if (options.results.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:measurementResult requires at least one <dcc:result>.');
        }
        this.name                = DCCText.of(options.name);
        this.description         = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.measurands          = normalizeAttributedList(options.measurands, 'dcc:measurands');
        this.usedMethods         = options.usedMethods !== undefined && options.usedMethods.length > 0
            ? Object.freeze([...options.usedMethods])
            : undefined;
        this.usedSoftware        = options.usedSoftware !== undefined && options.usedSoftware.length > 0
            ? Object.freeze([...options.usedSoftware])
            : undefined;
        this.measuringEquipments = options.measuringEquipments !== undefined
            ? DCCMeasuringEquipmentList.of(options.measuringEquipments)
            : undefined;
        this.influenceConditions = options.influenceConditions !== undefined && options.influenceConditions.length > 0
            ? Object.freeze([...options.influenceConditions])
            : undefined;
        this.results             = Object.freeze([...options.results]);
        this.measurementMetaData = options.measurementMetaData !== undefined && options.measurementMetaData.length > 0
            ? Object.freeze([...options.measurementMetaData])
            : undefined;
        this.id                  = options.id;
        this.refId               = normalizeRefTokens(options.refId, 'refId');
        this.refType             = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    /** Collects all {@link DCCQuantity} instances across all results in this measurement result. */
    allQuantities(): readonly DCCQuantity[] {
        const out: DCCQuantity[] = [];
        for (const res of this.results) {
            out.push(...res.data.allQuantities());
        }
        return Object.freeze(out);
    }

    toXml(localName = 'measurementResult'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.measurands !== undefined) {
            children.push(renderMeasurandList(this.measurands));
        }
        if (this.usedMethods !== undefined && this.usedMethods.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'usedMethods', 'dcc'), {
                    children: this.usedMethods.map(m => m.toXml('usedMethod')),
                }),
            );
        }
        if (this.usedSoftware !== undefined && this.usedSoftware.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'usedSoftware', 'dcc'), {
                    children: this.usedSoftware.map(s => s.toXml('software')),
                }),
            );
        }
        if (this.measuringEquipments !== undefined) {
            children.push(this.measuringEquipments.toXml('measuringEquipments'));
        }
        if (this.influenceConditions !== undefined && this.influenceConditions.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'influenceConditions', 'dcc'), {
                    children: this.influenceConditions.map(c => c.toXml('influenceCondition')),
                }),
            );
        }
        children.push(
            createXmlElement(qname(DCC, 'results', 'dcc'), {
                children: this.results.map(r => r.toXml('result')),
            }),
        );
        if (this.measurementMetaData !== undefined && this.measurementMetaData.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'measurementMetaData', 'dcc'), {
                    children: this.measurementMetaData.map(m => m.toXml('metaData')),
                }),
            );
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCMeasurementResult {
        const nameEl    = childElement(element, DCC, 'name');
        const descEl    = childElement(element, DCC, 'description');
        const resultsEl = childElement(element, DCC, 'results');
        if (nameEl === undefined || resultsEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:measurementResult requires name and results.', element.location);
        }
        const ctx = parseCommonContextElements(element);
        return new DCCMeasurementResult({
            name:        DCCText.parse(nameEl),
            description: descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            ...ctx,
            results:     childElements(resultsEl, DCC, 'result').map(el => DCCResult.parse(el)),
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCMeasurementResultListOptions {
    readonly measurands?:          DCCAttributedListInput<DCCMeasurand> | undefined;
    readonly usedMethods?:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware?:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments?: DCCMeasuringEquipmentListInput | undefined;
    readonly influenceConditions?: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData?: readonly DCCStatementMetaData[] | undefined;
    readonly measurementResults:   readonly DCCMeasurementResult[];
}

/**
 * Root `<dcc:measurementResults>` section (`dcc:measurementResultListType`).
 */
export class DCCMeasurementResultList {

    readonly measurands:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData: readonly DCCStatementMetaData[] | undefined;
    readonly measurementResults:  readonly DCCMeasurementResult[];

    constructor(options: DCCMeasurementResultListOptions | readonly DCCMeasurementResult[]) {
        const opts: DCCMeasurementResultListOptions = Array.isArray(options)
            ? { measurementResults: options as readonly DCCMeasurementResult[] }
            : (options as DCCMeasurementResultListOptions);

        if (opts.measurementResults.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:measurementResults requires at least one <dcc:measurementResult>.');
        }

        this.measurands          = normalizeAttributedList(opts.measurands, 'dcc:measurands');
        this.usedMethods         = opts.usedMethods !== undefined && opts.usedMethods.length > 0
            ? Object.freeze([...opts.usedMethods])
            : undefined;
        this.usedSoftware        = opts.usedSoftware !== undefined && opts.usedSoftware.length > 0
            ? Object.freeze([...opts.usedSoftware])
            : undefined;
        this.measuringEquipments = opts.measuringEquipments !== undefined
            ? DCCMeasuringEquipmentList.of(opts.measuringEquipments)
            : undefined;
        this.influenceConditions = opts.influenceConditions !== undefined && opts.influenceConditions.length > 0
            ? Object.freeze([...opts.influenceConditions])
            : undefined;
        this.measurementMetaData = opts.measurementMetaData !== undefined && opts.measurementMetaData.length > 0
            ? Object.freeze([...opts.measurementMetaData])
            : undefined;
        this.measurementResults  = Object.freeze([...opts.measurementResults]);
        Object.freeze(this);
    }

    /** Collects all {@link DCCQuantity} entries across all measurement results. */
    allQuantities(): readonly DCCQuantity[] {
        const out: DCCQuantity[] = [];
        for (const mr of this.measurementResults) {
            out.push(...mr.allQuantities());
        }
        return Object.freeze(out);
    }

    toXml(localName = 'measurementResults'): XmlElement {
        const children: XmlElement[] = [];
        appendCommonContextElements(children, this);
        for (const mr of this.measurementResults) {
            children.push(mr.toXml('measurementResult'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), { children });
    }

    static parse(element: XmlElement): DCCMeasurementResultList {
        const ctx = parseCommonContextElements(element);
        return new DCCMeasurementResultList({
            ...ctx,
            measurementResults: childElements(element, DCC, 'measurementResult').map(el => DCCMeasurementResult.parse(el)),
        });
    }

}

// ---------------------------------------------------------------------------
// Internal helpers for shared context blocks (measurands..measurementMetaData)
// ---------------------------------------------------------------------------

interface CommonMeasurementContext {
    readonly measurands:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData: readonly DCCStatementMetaData[] | undefined;
}

function appendCommonContextElements(children: XmlElement[], ctx: CommonMeasurementContext): void {
    if (ctx.measurands !== undefined) {
        children.push(renderMeasurandList(ctx.measurands));
    }
    if (ctx.usedMethods !== undefined && ctx.usedMethods.length > 0) {
        children.push(
            createXmlElement(qname(DCC, 'usedMethods', 'dcc'), {
                children: ctx.usedMethods.map(m => m.toXml('usedMethod')),
            }),
        );
    }
    if (ctx.usedSoftware !== undefined && ctx.usedSoftware.length > 0) {
        children.push(
            createXmlElement(qname(DCC, 'usedSoftware', 'dcc'), {
                children: ctx.usedSoftware.map(s => s.toXml('software')),
            }),
        );
    }
    if (ctx.measuringEquipments !== undefined) {
        children.push(ctx.measuringEquipments.toXml('measuringEquipments'));
    }
    if (ctx.influenceConditions !== undefined && ctx.influenceConditions.length > 0) {
        children.push(
            createXmlElement(qname(DCC, 'influenceConditions', 'dcc'), {
                children: ctx.influenceConditions.map(c => c.toXml('influenceCondition')),
            }),
        );
    }
    if (ctx.measurementMetaData !== undefined && ctx.measurementMetaData.length > 0) {
        children.push(
            createXmlElement(qname(DCC, 'measurementMetaData', 'dcc'), {
                children: ctx.measurementMetaData.map(m => m.toXml('metaData')),
            }),
        );
    }
}

function parseCommonContextElements(element: XmlElement): {
    readonly measurands?:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods?:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware?:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments?: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions?: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData?: readonly DCCStatementMetaData[] | undefined;
} {
    const measEl  = childElement(element, DCC, 'measurands');
    const methEl  = childElement(element, DCC, 'usedMethods');
    const swEl    = childElement(element, DCC, 'usedSoftware');
    const equipEl = childElement(element, DCC, 'measuringEquipments');
    const condEl  = childElement(element, DCC, 'influenceConditions');
    const metaEl  = childElement(element, DCC, 'measurementMetaData');

    return {
        measurands:          measEl !== undefined ? parseMeasurandList(measEl) : undefined,
        usedMethods:         methEl !== undefined
            ? childElements(methEl, DCC, 'usedMethod').map(el => DCCUsedMethod.parse(el))
            : undefined,
        usedSoftware:        swEl !== undefined
            ? childElements(swEl, DCC, 'software').map(el => DCCSoftware.parse(el))
            : undefined,
        measuringEquipments: equipEl !== undefined ? DCCMeasuringEquipmentList.parse(equipEl) : undefined,
        influenceConditions: condEl !== undefined
            ? childElements(condEl, DCC, 'influenceCondition').map(el => DCCInfluenceCondition.parse(el))
            : undefined,
        measurementMetaData: metaEl !== undefined
            ? childElements(metaEl, DCC, 'metaData').map(el => DCCStatementMetaData.parse(el))
            : undefined,
    };
}
