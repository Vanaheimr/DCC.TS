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

import { DCCModelError } from '../errors.js';
import { joinXmlList } from '../dsi/number.js';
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
    xmlAttribute,
    xmlText,
    type XmlElement,
} from '../xml/ast.js';
import {
    DCCContact,
    DCCContactNotStrict,
    DCCEquipmentClass,
    DCCHash,
    DCCIdentification,
    DCCRichContent,
    DCCSoftware,
    DCCText,
    assertISO3166,
    assertISO639,
    assertNotEmptyString,
    assertXsdDate,
    buildReferenceXmlAttributes,
    normalizeRefTokens,
    parseOptionalXmlBoolean,
    readReferenceAttributes,
    type DCCContactNotStrictOptions,
    type DCCContactOptions,
    type DCCIdRefAttributes,
    type DCCReferenceAttributesInput,
    type DCCRichContentInput,
    type DCCSoftwareOptions,
    type DCCTextInput,
} from './common.js';
import {
    DCCInstrumentQuantity,
    DCCStatementMetaData,
} from './measurementResults.js';

const DCC = DCCSchema.NAMESPACE_URI;

// ---------------------------------------------------------------------------
// DCCRefTypeDefinition (dcc:refTypeDefinitionType)
// ---------------------------------------------------------------------------

export interface DCCRefTypeDefinitionOptions {
    readonly name:         DCCTextInput;
    readonly description?: DCCRichContentInput | undefined;
    readonly namespace:    string;
    readonly link:         string;
    readonly release?:     string | undefined;
    readonly value?:       string | undefined;
    readonly procedure?:   string | undefined;
    readonly refType?:     readonly string[] | string | undefined;
}

/**
 * Definition of a semantic `refType` namespace used inside a DCC (`dcc:refTypeDefinitionType`,
 * including the DCC v3.4.0 `<dcc:release>` field).
 */
export class DCCRefTypeDefinition {

    readonly name:        DCCText;
    readonly description: DCCRichContent | undefined;
    readonly namespace:   string;
    readonly link:        string;
    readonly release:     string | undefined;
    readonly value:       string | undefined;
    readonly procedure:   string | undefined;
    readonly refType:     readonly string[] | undefined;

    constructor(options: DCCRefTypeDefinitionOptions) {
        this.name        = DCCText.of(options.name);
        this.description = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.namespace   = assertNotEmptyString(options.namespace, 'refTypeDefinition.namespace');
        this.link        = options.link;
        this.release     = options.release !== undefined   ? assertNotEmptyString(options.release, 'refTypeDefinition.release')     : undefined;
        this.value       = options.value !== undefined     ? assertNotEmptyString(options.value, 'refTypeDefinition.value')         : undefined;
        this.procedure   = options.procedure !== undefined ? assertNotEmptyString(options.procedure, 'refTypeDefinition.procedure') : undefined;
        this.refType     = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'refTypeDefinition'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        children.push(textElement(DCC, 'namespace', 'dcc', this.namespace));
        children.push(textElement(DCC, 'link', 'dcc', this.link));
        if (this.release !== undefined) {
            children.push(textElement(DCC, 'release', 'dcc', this.release));
        }
        if (this.value !== undefined) {
            children.push(textElement(DCC, 'value', 'dcc', this.value));
        }
        if (this.procedure !== undefined) {
            children.push(textElement(DCC, 'procedure', 'dcc', this.procedure));
        }

        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: this.refType !== undefined && this.refType.length > 0
                ? [xmlAttribute('refType', joinXmlList(this.refType))]
                : [],
            children,
        });
    }

    static parse(element: XmlElement): DCCRefTypeDefinition {
        const nameEl    = childElement(element, DCC, 'name');
        const descEl    = childElement(element, DCC, 'description');
        const namespace = childText(element, DCC, 'namespace');
        const link      = childText(element, DCC, 'link');

        if (nameEl === undefined || namespace === undefined || link === undefined) {
            throw new DCCModelError(
                'ERR_DCC_MISSING_REQUIRED',
                'dcc:refTypeDefinition requires name, namespace, and link.',
                element.location,
            );
        }

        return new DCCRefTypeDefinition({
            name:        DCCText.parse(nameEl),
            description: descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            namespace,
            link,
            release:     childText(element, DCC, 'release'),
            value:       childText(element, DCC, 'value'),
            procedure:   childText(element, DCC, 'procedure'),
            refType:     attributeValue(element, 'refType'),
        });
    }

}

// ---------------------------------------------------------------------------
// DCCPerformanceLocation, DCCReportAmendedSubstituted, DCCCoreData
// ---------------------------------------------------------------------------

export const DCC_PERFORMANCE_LOCATIONS = [
    'laboratory',
    'customer',
    'laboratoryBranch',
    'customerBranch',
    'other',
] as const;

export type DCCPerformanceLocationValue = (typeof DCC_PERFORMANCE_LOCATIONS)[number];

export interface DCCPerformanceLocationOptions extends DCCReferenceAttributesInput {
    readonly value: DCCPerformanceLocationValue;
}

/**
 * Location category where calibration was performed (`dcc:performanceLocationType`).
 */
export class DCCPerformanceLocation {

    readonly value:   DCCPerformanceLocationValue;
    readonly id:      string | undefined;
    readonly refId:   readonly string[] | undefined;
    readonly refType: readonly string[] | undefined;

    constructor(options: DCCPerformanceLocationOptions | DCCPerformanceLocationValue) {
        const opts: DCCPerformanceLocationOptions = typeof options === 'string'
            ? { value: options }
            : options;

        if (!DCC_PERFORMANCE_LOCATIONS.includes(opts.value)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid dcc:performanceLocation '${opts.value}'.`);
        }

        this.value   = opts.value;
        this.id      = opts.id;
        this.refId   = normalizeRefTokens(opts.refId, 'refId');
        this.refType = normalizeRefTokens(opts.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'performanceLocation'): XmlElement {
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children:   [xmlText(this.value)],
        });
    }

    static parse(element: XmlElement): DCCPerformanceLocation {
        return new DCCPerformanceLocation({
            value: elementText(element).trim() as DCCPerformanceLocationValue,
            ...readReferenceAttributes(element),
        });
    }

}

export const DCC_REPORT_CHANGE_TYPES = ['amended', 'substituted'] as const;

export type DCCReportChangeType = (typeof DCC_REPORT_CHANGE_TYPES)[number];

export interface DCCReportAmendedSubstitutedOptions extends DCCReferenceAttributesInput {
    readonly typeOfChange:             DCCReportChangeType;
    readonly replacedUniqueIdentifier: string;
}

/**
 * Metadata about a previously issued DCC that this DCC amends or substitutes
 * (`dcc:reportAmendedSubstitutedType`, ISO/IEC 17025:2017 7.8.8.3 a).
 */
export class DCCReportAmendedSubstituted {

    readonly typeOfChange:             DCCReportChangeType;
    readonly replacedUniqueIdentifier: string;
    readonly id:                       string | undefined;
    readonly refId:                    readonly string[] | undefined;
    readonly refType:                  readonly string[] | undefined;

    constructor(options: DCCReportAmendedSubstitutedOptions) {
        if (!DCC_REPORT_CHANGE_TYPES.includes(options.typeOfChange)) {
            throw new DCCModelError('ERR_DCC_INVALID_VALUE', `Invalid dcc:typeOfChange '${options.typeOfChange}'.`);
        }
        this.typeOfChange             = options.typeOfChange;
        this.replacedUniqueIdentifier = assertNotEmptyString(options.replacedUniqueIdentifier, 'replacedUniqueIdentifier');
        this.id                       = options.id;
        this.refId                    = normalizeRefTokens(options.refId, 'refId');
        this.refType                  = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'reportAmendedSubstituted'): XmlElement {
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children:   [
                textElement(DCC, 'typeOfChange', 'dcc', this.typeOfChange),
                textElement(DCC, 'replacedUniqueIdentifier', 'dcc', this.replacedUniqueIdentifier),
            ],
        });
    }

    static parse(element: XmlElement): DCCReportAmendedSubstituted {
        const typeRaw  = childText(element, DCC, 'typeOfChange');
        const replaced = childText(element, DCC, 'replacedUniqueIdentifier');
        if (typeRaw === undefined || replaced === undefined) {
            throw new DCCModelError(
                'ERR_DCC_MISSING_REQUIRED',
                'dcc:reportAmendedSubstituted requires typeOfChange and replacedUniqueIdentifier.',
                element.location,
            );
        }
        return new DCCReportAmendedSubstituted({
            typeOfChange:             typeRaw.trim() as DCCReportChangeType,
            replacedUniqueIdentifier: replaced,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCCoreDataOptions {
    readonly countryCodeISO3166_1:      string;
    readonly usedLangCodeISO639_1:      readonly string[];
    readonly mandatoryLangCodeISO639_1: readonly string[];
    readonly uniqueIdentifier:          string;
    readonly identifications?:          readonly DCCIdentification[] | undefined;
    readonly receiptDate?:              string | undefined;
    readonly beginPerformanceDate:      string;
    readonly endPerformanceDate:        string;
    readonly performanceLocation:       DCCPerformanceLocation | DCCPerformanceLocationOptions | DCCPerformanceLocationValue;
    readonly issueDate?:                string | undefined;
    readonly reportAmendedSubstituted?: DCCReportAmendedSubstituted | undefined;
    readonly previousReport?:           DCCHash | undefined;
}

/**
 * Essential certificate identification and calibration date metadata (`dcc:coreDataType`).
 */
export class DCCCoreData {

    readonly countryCodeISO3166_1:      string;
    readonly usedLangCodeISO639_1:      readonly string[];
    readonly mandatoryLangCodeISO639_1: readonly string[];
    readonly uniqueIdentifier:          string;
    readonly identifications:           readonly DCCIdentification[] | undefined;
    readonly receiptDate:               string | undefined;
    readonly beginPerformanceDate:      string;
    readonly endPerformanceDate:        string;
    readonly performanceLocation:       DCCPerformanceLocation;
    readonly issueDate:                 string | undefined;
    readonly reportAmendedSubstituted:  DCCReportAmendedSubstituted | undefined;
    readonly previousReport:            DCCHash | undefined;

    constructor(options: DCCCoreDataOptions) {
        if (options.usedLangCodeISO639_1.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:coreData requires at least one usedLangCodeISO639_1.');
        }
        if (options.mandatoryLangCodeISO639_1.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:coreData requires at least one mandatoryLangCodeISO639_1.');
        }

        this.countryCodeISO3166_1      = assertISO3166(options.countryCodeISO3166_1);
        this.usedLangCodeISO639_1      = Object.freeze(options.usedLangCodeISO639_1.map(c => assertISO639(c, 'usedLangCodeISO639_1')));
        this.mandatoryLangCodeISO639_1 = Object.freeze(options.mandatoryLangCodeISO639_1.map(c => assertISO639(c, 'mandatoryLangCodeISO639_1')));
        this.uniqueIdentifier          = assertNotEmptyString(options.uniqueIdentifier, 'coreData.uniqueIdentifier');
        this.identifications           = options.identifications !== undefined && options.identifications.length > 0
            ? Object.freeze([...options.identifications])
            : undefined;
        this.receiptDate               = options.receiptDate !== undefined ? assertXsdDate(options.receiptDate, 'receiptDate') : undefined;
        this.beginPerformanceDate      = assertXsdDate(options.beginPerformanceDate, 'beginPerformanceDate');
        this.endPerformanceDate        = assertXsdDate(options.endPerformanceDate, 'endPerformanceDate');
        this.performanceLocation       = options.performanceLocation instanceof DCCPerformanceLocation
            ? options.performanceLocation
            : new DCCPerformanceLocation(options.performanceLocation);
        this.issueDate                 = options.issueDate !== undefined ? assertXsdDate(options.issueDate, 'issueDate') : undefined;
        this.reportAmendedSubstituted  = options.reportAmendedSubstituted;
        this.previousReport            = options.previousReport;
        Object.freeze(this);
    }

    toXml(localName = 'coreData'): XmlElement {
        const children: XmlElement[] = [
            textElement(DCC, 'countryCodeISO3166_1', 'dcc', this.countryCodeISO3166_1),
            ...this.usedLangCodeISO639_1.map(l => textElement(DCC, 'usedLangCodeISO639_1', 'dcc', l)),
            ...this.mandatoryLangCodeISO639_1.map(l => textElement(DCC, 'mandatoryLangCodeISO639_1', 'dcc', l)),
            textElement(DCC, 'uniqueIdentifier', 'dcc', this.uniqueIdentifier),
        ];

        if (this.identifications !== undefined && this.identifications.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'identifications', 'dcc'), {
                    children: this.identifications.map(i => i.toXml('identification')),
                }),
            );
        }
        if (this.receiptDate !== undefined) {
            children.push(textElement(DCC, 'receiptDate', 'dcc', this.receiptDate));
        }
        children.push(textElement(DCC, 'beginPerformanceDate', 'dcc', this.beginPerformanceDate));
        children.push(textElement(DCC, 'endPerformanceDate', 'dcc', this.endPerformanceDate));
        children.push(this.performanceLocation.toXml('performanceLocation'));

        if (this.issueDate !== undefined) {
            children.push(textElement(DCC, 'issueDate', 'dcc', this.issueDate));
        }
        if (this.reportAmendedSubstituted !== undefined) {
            children.push(this.reportAmendedSubstituted.toXml('reportAmendedSubstituted'));
        }
        if (this.previousReport !== undefined) {
            children.push(this.previousReport.toXml('previousReport'));
        }

        return createXmlElement(qname(DCC, localName, 'dcc'), { children });
    }

    static parse(element: XmlElement): DCCCoreData {
        const country  = childText(element, DCC, 'countryCodeISO3166_1')?.trim();
        const usedLang = childElements(element, DCC, 'usedLangCodeISO639_1').map(el => elementText(el).trim());
        const mandLang = childElements(element, DCC, 'mandatoryLangCodeISO639_1').map(el => elementText(el).trim());
        const uid      = childText(element, DCC, 'uniqueIdentifier');
        const idsEl    = childElement(element, DCC, 'identifications');
        const begin    = childText(element, DCC, 'beginPerformanceDate')?.trim();
        const end      = childText(element, DCC, 'endPerformanceDate')?.trim();
        const locEl    = childElement(element, DCC, 'performanceLocation');
        const amendEl  = childElement(element, DCC, 'reportAmendedSubstituted');
        const prevEl   = childElement(element, DCC, 'previousReport');

        if (country === undefined || uid === undefined || begin === undefined || end === undefined || locEl === undefined) {
            throw new DCCModelError(
                'ERR_DCC_MISSING_REQUIRED',
                'dcc:coreData is missing required identification, date, or performanceLocation fields.',
                element.location,
            );
        }

        return new DCCCoreData({
            countryCodeISO3166_1:      country,
            usedLangCodeISO639_1:      usedLang,
            mandatoryLangCodeISO639_1: mandLang,
            uniqueIdentifier:          uid,
            identifications:           idsEl !== undefined
                ? childElements(idsEl, DCC, 'identification').map(el => DCCIdentification.parse(el))
                : undefined,
            receiptDate:               childText(element, DCC, 'receiptDate')?.trim(),
            beginPerformanceDate:      begin,
            endPerformanceDate:        end,
            performanceLocation:       DCCPerformanceLocation.parse(locEl),
            issueDate:                 childText(element, DCC, 'issueDate')?.trim(),
            reportAmendedSubstituted:  amendEl !== undefined ? DCCReportAmendedSubstituted.parse(amendEl) : undefined,
            previousReport:            prevEl !== undefined  ? DCCHash.parse(prevEl)                      : undefined,
        });
    }

}

// ---------------------------------------------------------------------------
// DCCItem & DCCItemList (dcc:itemType / dcc:itemListType)
// ---------------------------------------------------------------------------

export interface DCCItemOptions extends DCCReferenceAttributesInput {
    readonly name:                DCCTextInput;
    readonly equipmentClasses?:   readonly DCCEquipmentClass[] | undefined;
    readonly description?:        DCCRichContentInput | undefined;
    readonly owner?:              DCCContact | DCCContactOptions | undefined;
    readonly installedSoftwares?: readonly DCCSoftware[] | undefined;
    readonly manufacturer?:       DCCContactNotStrict | DCCContactNotStrictOptions | undefined;
    readonly model?:              string | undefined;
    readonly identifications:     readonly DCCIdentification[];
    readonly itemQuantities?:     readonly DCCInstrumentQuantity[] | undefined;
    readonly subItems?:           DCCItemListInput | undefined;
}

/**
 * Calibrated device or sub-component under test (`dcc:itemType`).
 */
export class DCCItem {

    readonly name:               DCCText;
    readonly equipmentClasses:   readonly DCCEquipmentClass[] | undefined;
    readonly description:        DCCRichContent | undefined;
    readonly owner:              DCCContact | undefined;
    readonly installedSoftwares: readonly DCCSoftware[] | undefined;
    readonly manufacturer:       DCCContactNotStrict | undefined;
    readonly model:              string | undefined;
    readonly identifications:    readonly DCCIdentification[];
    readonly itemQuantities:     readonly DCCInstrumentQuantity[] | undefined;
    readonly subItems:           DCCItemList | undefined;
    readonly id:                 string | undefined;
    readonly refId:              readonly string[] | undefined;
    readonly refType:            readonly string[] | undefined;

    constructor(options: DCCItemOptions) {
        if (options.identifications.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:item requires at least one <dcc:identification>.');
        }
        this.name               = DCCText.of(options.name);
        this.equipmentClasses   = options.equipmentClasses !== undefined && options.equipmentClasses.length > 0
            ? Object.freeze([...options.equipmentClasses])
            : undefined;
        this.description        = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.owner              = options.owner === undefined
            ? undefined
            : (options.owner instanceof DCCContact ? options.owner : new DCCContact(options.owner));
        this.installedSoftwares = options.installedSoftwares !== undefined && options.installedSoftwares.length > 0
            ? Object.freeze([...options.installedSoftwares])
            : undefined;
        this.manufacturer       = options.manufacturer === undefined
            ? undefined
            : (options.manufacturer instanceof DCCContactNotStrict ? options.manufacturer : new DCCContactNotStrict(options.manufacturer));
        this.model              = options.model !== undefined ? assertNotEmptyString(options.model, 'item.model') : undefined;
        this.identifications    = Object.freeze([...options.identifications]);
        this.itemQuantities     = options.itemQuantities !== undefined && options.itemQuantities.length > 0
            ? Object.freeze([...options.itemQuantities])
            : undefined;
        this.subItems           = options.subItems !== undefined ? DCCItemList.of(options.subItems) : undefined;
        this.id                 = options.id;
        this.refId              = normalizeRefTokens(options.refId, 'refId');
        this.refType            = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'item'): XmlElement {
        const children: XmlElement[] = [this.name.toXml('name')];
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
        if (this.installedSoftwares !== undefined && this.installedSoftwares.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'installedSoftwares', 'dcc'), {
                    children: this.installedSoftwares.map(s => s.toXml('software')),
                }),
            );
        }
        if (this.manufacturer !== undefined) {
            children.push(this.manufacturer.toXml('manufacturer'));
        }
        if (this.model !== undefined) {
            children.push(textElement(DCC, 'model', 'dcc', this.model));
        }
        children.push(
            createXmlElement(qname(DCC, 'identifications', 'dcc'), {
                children: this.identifications.map(i => i.toXml('identification')),
            }),
        );
        if (this.itemQuantities !== undefined && this.itemQuantities.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'itemQuantities', 'dcc'), {
                    children: this.itemQuantities.map(q => q.toXml('itemQuantity')),
                }),
            );
        }
        if (this.subItems !== undefined) {
            children.push(this.subItems.toXml('subItems'));
        }

        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCItem {
        const nameEl  = childElement(element, DCC, 'name');
        const descEl  = childElement(element, DCC, 'description');
        const ownerEl = childElement(element, DCC, 'owner');
        const swEl    = childElement(element, DCC, 'installedSoftwares');
        const mfgEl   = childElement(element, DCC, 'manufacturer');
        const idsEl   = childElement(element, DCC, 'identifications');
        const qtysEl  = childElement(element, DCC, 'itemQuantities');
        const subEl   = childElement(element, DCC, 'subItems');

        if (nameEl === undefined || idsEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:item requires name and identifications.', element.location);
        }

        return new DCCItem({
            name:               DCCText.parse(nameEl),
            equipmentClasses:   childElements(element, DCC, 'equipmentClass').map(el => DCCEquipmentClass.parse(el)),
            description:        descEl !== undefined  ? DCCRichContent.parse(descEl)     : undefined,
            owner:              ownerEl !== undefined ? DCCContact.parse(ownerEl)        : undefined,
            installedSoftwares: swEl !== undefined
                ? childElements(swEl, DCC, 'software').map(el => DCCSoftware.parse(el))
                : undefined,
            manufacturer:       mfgEl !== undefined   ? DCCContactNotStrict.parse(mfgEl) : undefined,
            model:              childText(element, DCC, 'model'),
            identifications:    childElements(idsEl, DCC, 'identification').map(el => DCCIdentification.parse(el)),
            itemQuantities:     qtysEl !== undefined
                ? childElements(qtysEl, DCC, 'itemQuantity').map(el => DCCInstrumentQuantity.parse(el))
                : undefined,
            subItems:           subEl !== undefined   ? DCCItemList.parse(subEl)         : undefined,
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCItemListOptions extends DCCIdRefAttributes {
    readonly name?:             DCCTextInput | undefined;
    readonly equipmentClasses?: readonly DCCEquipmentClass[] | undefined;
    readonly description?:      DCCRichContentInput | undefined;
    readonly owner?:            DCCContact | DCCContactOptions | undefined;
    readonly manufacturer?:     DCCContactNotStrict | DCCContactNotStrictOptions | undefined;
    readonly identifications?:  readonly DCCIdentification[] | undefined;
    readonly items:             readonly DCCItem[];
}

export type DCCItemListInput =
    | DCCItemList
    | DCCItemListOptions
    | readonly DCCItem[];

/**
 * List of calibrated items (`dcc:itemListType`, used for `<dcc:items>` and recursive `<dcc:subItems>`).
 */
export class DCCItemList {

    readonly name:             DCCText | undefined;
    readonly equipmentClasses: readonly DCCEquipmentClass[] | undefined;
    readonly description:      DCCRichContent | undefined;
    readonly owner:            DCCContact | undefined;
    readonly manufacturer:     DCCContactNotStrict | undefined;
    readonly identifications:  readonly DCCIdentification[] | undefined;
    readonly items:            readonly DCCItem[];
    readonly id:               string | undefined;
    readonly refId:            readonly string[] | undefined;

    constructor(options: DCCItemListOptions) {
        if (options.items.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:itemListType requires at least one <dcc:item>.');
        }
        this.name             = options.name !== undefined ? DCCText.of(options.name) : undefined;
        this.equipmentClasses = options.equipmentClasses !== undefined && options.equipmentClasses.length > 0
            ? Object.freeze([...options.equipmentClasses])
            : undefined;
        this.description      = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.owner            = options.owner === undefined
            ? undefined
            : (options.owner instanceof DCCContact ? options.owner : new DCCContact(options.owner));
        this.manufacturer     = options.manufacturer === undefined
            ? undefined
            : (options.manufacturer instanceof DCCContactNotStrict ? options.manufacturer : new DCCContactNotStrict(options.manufacturer));
        this.identifications  = options.identifications !== undefined && options.identifications.length > 0
            ? Object.freeze([...options.identifications])
            : undefined;
        this.items            = Object.freeze([...options.items]);
        this.id               = options.id;
        this.refId            = normalizeRefTokens(options.refId, 'refId');
        Object.freeze(this);
    }

    static of(input: DCCItemListInput): DCCItemList {
        if (input instanceof DCCItemList) {
            return input;
        }
        if (Array.isArray(input)) {
            return new DCCItemList({ items: input as readonly DCCItem[] });
        }
        return new DCCItemList(input as DCCItemListOptions);
    }

    toXml(localName: 'items' | 'subItems' = 'items'): XmlElement {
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
        if (this.manufacturer !== undefined) {
            children.push(this.manufacturer.toXml('manufacturer'));
        }
        if (this.identifications !== undefined && this.identifications.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'identifications', 'dcc'), {
                    children: this.identifications.map(i => i.toXml('identification')),
                }),
            );
        }
        for (const item of this.items) {
            children.push(item.toXml('item'));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes({ id: this.id, refId: this.refId }),
            children,
        });
    }

    static parse(element: XmlElement): DCCItemList {
        const nameEl  = childElement(element, DCC, 'name');
        const descEl  = childElement(element, DCC, 'description');
        const ownerEl = childElement(element, DCC, 'owner');
        const mfgEl   = childElement(element, DCC, 'manufacturer');
        const idsEl   = childElement(element, DCC, 'identifications');
        const refs    = readReferenceAttributes(element);

        return new DCCItemList({
            name:             nameEl !== undefined  ? DCCText.parse(nameEl)            : undefined,
            equipmentClasses: childElements(element, DCC, 'equipmentClass').map(el => DCCEquipmentClass.parse(el)),
            description:      descEl !== undefined  ? DCCRichContent.parse(descEl)     : undefined,
            owner:            ownerEl !== undefined ? DCCContact.parse(ownerEl)        : undefined,
            manufacturer:     mfgEl !== undefined   ? DCCContactNotStrict.parse(mfgEl) : undefined,
            identifications:  idsEl !== undefined
                ? childElements(idsEl, DCC, 'identification').map(el => DCCIdentification.parse(el))
                : undefined,
            items:            childElements(element, DCC, 'item').map(el => DCCItem.parse(el)),
            id:               refs.id,
            refId:            refs.refId,
        });
    }

}

// ---------------------------------------------------------------------------
// DCCCalibrationLaboratory, DCCRespPerson, DCCAdministrativeData
// ---------------------------------------------------------------------------

export interface DCCCalibrationLaboratoryOptions {
    readonly calibrationLaboratoryCode?: string | undefined;
    readonly contact:                    DCCContact | DCCContactOptions;
    readonly cryptElectronicSeal?:       boolean | undefined;
    readonly cryptElectronicSignature?:  boolean | undefined;
    readonly cryptElectronicTimeStamp?:  boolean | undefined;
}

/**
 * Calibration laboratory identity and cryptographic seal/signature flags (`dcc:calibrationLaboratoryType`).
 */
export class DCCCalibrationLaboratory {

    readonly calibrationLaboratoryCode: string | undefined;
    readonly contact:                   DCCContact;
    readonly cryptElectronicSeal:       boolean | undefined;
    readonly cryptElectronicSignature:  boolean | undefined;
    readonly cryptElectronicTimeStamp:  boolean | undefined;

    constructor(options: DCCCalibrationLaboratoryOptions) {
        this.calibrationLaboratoryCode = options.calibrationLaboratoryCode !== undefined
            ? assertNotEmptyString(options.calibrationLaboratoryCode, 'calibrationLaboratoryCode')
            : undefined;
        this.contact                   = options.contact instanceof DCCContact ? options.contact : new DCCContact(options.contact);
        this.cryptElectronicSeal       = options.cryptElectronicSeal;
        this.cryptElectronicSignature  = options.cryptElectronicSignature;
        this.cryptElectronicTimeStamp  = options.cryptElectronicTimeStamp;
        Object.freeze(this);
    }

    toXml(localName = 'calibrationLaboratory'): XmlElement {
        const children: XmlElement[] = [];
        if (this.calibrationLaboratoryCode !== undefined) {
            children.push(textElement(DCC, 'calibrationLaboratoryCode', 'dcc', this.calibrationLaboratoryCode));
        }
        children.push(this.contact.toXml('contact'));
        if (this.cryptElectronicSeal !== undefined) {
            children.push(textElement(DCC, 'cryptElectronicSeal', 'dcc', String(this.cryptElectronicSeal)));
        }
        if (this.cryptElectronicSignature !== undefined) {
            children.push(textElement(DCC, 'cryptElectronicSignature', 'dcc', String(this.cryptElectronicSignature)));
        }
        if (this.cryptElectronicTimeStamp !== undefined) {
            children.push(textElement(DCC, 'cryptElectronicTimeStamp', 'dcc', String(this.cryptElectronicTimeStamp)));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), { children });
    }

    static parse(element: XmlElement): DCCCalibrationLaboratory {
        const contactEl = childElement(element, DCC, 'contact');
        if (contactEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:calibrationLaboratory requires contact.', element.location);
        }
        return new DCCCalibrationLaboratory({
            calibrationLaboratoryCode: childText(element, DCC, 'calibrationLaboratoryCode'),
            contact:                   DCCContact.parse(contactEl),
            cryptElectronicSeal:       parseOptionalXmlBoolean(childText(element, DCC, 'cryptElectronicSeal')),
            cryptElectronicSignature:  parseOptionalXmlBoolean(childText(element, DCC, 'cryptElectronicSignature')),
            cryptElectronicTimeStamp:  parseOptionalXmlBoolean(childText(element, DCC, 'cryptElectronicTimeStamp')),
        });
    }

}

export interface DCCRespPersonOptions extends DCCReferenceAttributesInput {
    readonly person:                    DCCContactNotStrict | DCCContactNotStrictOptions;
    readonly description?:              DCCRichContentInput | undefined;
    readonly role?:                     string | undefined;
    readonly mainSigner?:               boolean | undefined;
    readonly cryptElectronicSeal?:      boolean | undefined;
    readonly cryptElectronicSignature?: boolean | undefined;
    readonly cryptElectronicTimeStamp?: boolean | undefined;
}

/**
 * Person responsible for the DCC (`dcc:respPersonType`).
 */
export class DCCRespPerson {

    readonly person:                   DCCContactNotStrict;
    readonly description:              DCCRichContent | undefined;
    readonly role:                     string | undefined;
    readonly mainSigner:               boolean | undefined;
    readonly cryptElectronicSeal:      boolean | undefined;
    readonly cryptElectronicSignature: boolean | undefined;
    readonly cryptElectronicTimeStamp: boolean | undefined;
    readonly id:                       string | undefined;
    readonly refId:                    readonly string[] | undefined;
    readonly refType:                  readonly string[] | undefined;

    constructor(options: DCCRespPersonOptions) {
        this.person                   = options.person instanceof DCCContactNotStrict
            ? options.person
            : new DCCContactNotStrict(options.person);
        this.description              = options.description !== undefined ? DCCRichContent.of(options.description) : undefined;
        this.role                     = options.role !== undefined ? assertNotEmptyString(options.role, 'respPerson.role') : undefined;
        this.mainSigner               = options.mainSigner;
        this.cryptElectronicSeal      = options.cryptElectronicSeal;
        this.cryptElectronicSignature = options.cryptElectronicSignature;
        this.cryptElectronicTimeStamp = options.cryptElectronicTimeStamp;
        this.id                       = options.id;
        this.refId                    = normalizeRefTokens(options.refId, 'refId');
        this.refType                  = normalizeRefTokens(options.refType, 'refType');
        Object.freeze(this);
    }

    toXml(localName = 'respPerson'): XmlElement {
        const children: XmlElement[] = [this.person.toXml('person')];
        if (this.description !== undefined) {
            children.push(this.description.toXml('description'));
        }
        if (this.role !== undefined) {
            children.push(textElement(DCC, 'role', 'dcc', this.role));
        }
        if (this.mainSigner !== undefined) {
            children.push(textElement(DCC, 'mainSigner', 'dcc', String(this.mainSigner)));
        }
        if (this.cryptElectronicSeal !== undefined) {
            children.push(textElement(DCC, 'cryptElectronicSeal', 'dcc', String(this.cryptElectronicSeal)));
        }
        if (this.cryptElectronicSignature !== undefined) {
            children.push(textElement(DCC, 'cryptElectronicSignature', 'dcc', String(this.cryptElectronicSignature)));
        }
        if (this.cryptElectronicTimeStamp !== undefined) {
            children.push(textElement(DCC, 'cryptElectronicTimeStamp', 'dcc', String(this.cryptElectronicTimeStamp)));
        }
        return createXmlElement(qname(DCC, localName, 'dcc'), {
            attributes: buildReferenceXmlAttributes(this),
            children,
        });
    }

    static parse(element: XmlElement): DCCRespPerson {
        const personEl = childElement(element, DCC, 'person');
        const descEl   = childElement(element, DCC, 'description');
        if (personEl === undefined) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:respPerson requires person.', element.location);
        }
        return new DCCRespPerson({
            person:                   DCCContactNotStrict.parse(personEl),
            description:              descEl !== undefined ? DCCRichContent.parse(descEl) : undefined,
            role:                     childText(element, DCC, 'role'),
            mainSigner:               parseOptionalXmlBoolean(childText(element, DCC, 'mainSigner')),
            cryptElectronicSeal:      parseOptionalXmlBoolean(childText(element, DCC, 'cryptElectronicSeal')),
            cryptElectronicSignature: parseOptionalXmlBoolean(childText(element, DCC, 'cryptElectronicSignature')),
            cryptElectronicTimeStamp: parseOptionalXmlBoolean(childText(element, DCC, 'cryptElectronicTimeStamp')),
            ...readReferenceAttributes(element),
        });
    }

}

export interface DCCAdministrativeDataOptions {
    readonly dccSoftware:           readonly (DCCSoftware | DCCSoftwareOptions)[];
    readonly refTypeDefinitions?:   readonly DCCRefTypeDefinition[] | undefined;
    readonly coreData:              DCCCoreData | DCCCoreDataOptions;
    readonly items:                 DCCItemListInput;
    readonly calibrationLaboratory: DCCCalibrationLaboratory | DCCCalibrationLaboratoryOptions;
    readonly respPersons:           readonly (DCCRespPerson | DCCRespPersonOptions)[];
    readonly customer:              DCCContact | DCCContactOptions;
    readonly statements?:           readonly DCCStatementMetaData[] | undefined;
}

/**
 * Root `<dcc:administrativeData>` section (`dcc:administrativeDataType`).
 *
 * Parses child sections in any order (`xs:all`) and emits them in canonical PTB documentation order.
 */
export class DCCAdministrativeData {

    readonly dccSoftware:           readonly DCCSoftware[];
    readonly refTypeDefinitions:    readonly DCCRefTypeDefinition[] | undefined;
    readonly coreData:              DCCCoreData;
    readonly items:                 DCCItemList;
    readonly calibrationLaboratory: DCCCalibrationLaboratory;
    readonly respPersons:           readonly DCCRespPerson[];
    readonly customer:              DCCContact;
    readonly statements:            readonly DCCStatementMetaData[] | undefined;

    constructor(options: DCCAdministrativeDataOptions) {
        if (options.dccSoftware.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:administrativeData requires at least one <dcc:software> in dccSoftware.');
        }
        if (options.respPersons.length === 0) {
            throw new DCCModelError('ERR_DCC_MISSING_REQUIRED', 'dcc:administrativeData requires at least one <dcc:respPerson> in respPersons.');
        }

        this.dccSoftware           = Object.freeze(
            options.dccSoftware.map(s => (s instanceof DCCSoftware ? s : new DCCSoftware(s))),
        );
        this.refTypeDefinitions    = options.refTypeDefinitions !== undefined && options.refTypeDefinitions.length > 0
            ? Object.freeze([...options.refTypeDefinitions])
            : undefined;
        this.coreData              = options.coreData instanceof DCCCoreData
            ? options.coreData
            : new DCCCoreData(options.coreData);
        this.items                 = DCCItemList.of(options.items);
        this.calibrationLaboratory = options.calibrationLaboratory instanceof DCCCalibrationLaboratory
            ? options.calibrationLaboratory
            : new DCCCalibrationLaboratory(options.calibrationLaboratory);
        this.respPersons           = Object.freeze(
            options.respPersons.map(p => (p instanceof DCCRespPerson ? p : new DCCRespPerson(p))),
        );
        this.customer              = options.customer instanceof DCCContact
            ? options.customer
            : new DCCContact(options.customer);
        this.statements            = options.statements !== undefined && options.statements.length > 0
            ? Object.freeze([...options.statements])
            : undefined;
        Object.freeze(this);
    }

    toXml(localName = 'administrativeData'): XmlElement {
        const children: XmlElement[] = [
            createXmlElement(qname(DCC, 'dccSoftware', 'dcc'), {
                children: this.dccSoftware.map(s => s.toXml('software')),
            }),
        ];

        if (this.refTypeDefinitions !== undefined && this.refTypeDefinitions.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'refTypeDefinitions', 'dcc'), {
                    children: this.refTypeDefinitions.map(d => d.toXml('refTypeDefinition')),
                }),
            );
        }

        children.push(this.coreData.toXml('coreData'));
        children.push(this.items.toXml('items'));
        children.push(this.calibrationLaboratory.toXml('calibrationLaboratory'));
        children.push(
            createXmlElement(qname(DCC, 'respPersons', 'dcc'), {
                children: this.respPersons.map(p => p.toXml('respPerson')),
            }),
        );
        children.push(this.customer.toXml('customer'));

        if (this.statements !== undefined && this.statements.length > 0) {
            children.push(
                createXmlElement(qname(DCC, 'statements', 'dcc'), {
                    children: this.statements.map(s => s.toXml('statement')),
                }),
            );
        }

        return createXmlElement(qname(DCC, localName, 'dcc'), { children });
    }

    static parse(element: XmlElement): DCCAdministrativeData {
        const swEl    = childElement(element, DCC, 'dccSoftware');
        const refEl   = childElement(element, DCC, 'refTypeDefinitions');
        const coreEl  = childElement(element, DCC, 'coreData');
        const itemsEl = childElement(element, DCC, 'items');
        const labEl   = childElement(element, DCC, 'calibrationLaboratory');
        const respEl  = childElement(element, DCC, 'respPersons');
        const custEl  = childElement(element, DCC, 'customer');
        const stmtEl  = childElement(element, DCC, 'statements');

        if (swEl === undefined || coreEl === undefined || itemsEl === undefined ||
            labEl === undefined || respEl === undefined || custEl === undefined) {
            throw new DCCModelError(
                'ERR_DCC_MISSING_REQUIRED',
                'dcc:administrativeData is missing one or more mandatory sections (dccSoftware, coreData, items, calibrationLaboratory, respPersons, customer).',
                element.location,
            );
        }

        return new DCCAdministrativeData({
            dccSoftware:           childElements(swEl, DCC, 'software').map(el => DCCSoftware.parse(el)),
            refTypeDefinitions:    refEl !== undefined
                ? childElements(refEl, DCC, 'refTypeDefinition').map(el => DCCRefTypeDefinition.parse(el))
                : undefined,
            coreData:              DCCCoreData.parse(coreEl),
            items:                 DCCItemList.parse(itemsEl),
            calibrationLaboratory: DCCCalibrationLaboratory.parse(labEl),
            respPersons:           childElements(respEl, DCC, 'respPerson').map(el => DCCRespPerson.parse(el)),
            customer:              DCCContact.parse(custEl),
            statements:            stmtEl !== undefined
                ? childElements(stmtEl, DCC, 'statement').map(el => DCCStatementMetaData.parse(el))
                : undefined,
        });
    }

}
