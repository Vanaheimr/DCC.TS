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
    cbor,
    type CborValue,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
import {
    DCCAdministrativeData,
    DCCCalibrationLaboratory,
    DCCCoreData,
    DCCItem,
    DCCItemList,
    DCCPerformanceLocation,
    DCCRefTypeDefinition,
    DCCReportAmendedSubstituted,
    DCCRespPerson,
    type DCCPerformanceLocationValue,
    type DCCReportChangeType,
} from '../dcc/administrativeData.js';
import {
    decodeDCCContact,
    decodeDCCContactNotStrict,
    decodeDCCEquipmentClass,
    decodeDCCHash,
    decodeDCCIdentification,
    decodeDCCRichContent,
    decodeDCCSoftware,
    decodeDCCText,
    encodeDCCContactLike,
    encodeDCCEquipmentClass,
    encodeDCCHash,
    encodeDCCIdentification,
    encodeDCCRichContent,
    encodeDCCSoftware,
    encodeDCCText,
} from './common.js';
import {
    expectMap,
    expectText,
    optArray,
    optBool,
    optText,
    pushOptArray,
    pushOptBool,
    pushOptText,
    pushRefAttrs,
    readRefAttrs,
    reqArray,
    reqField,
    reqText,
    type CborEntry,
    type CborMap,
} from './helpers.js';
import {
    decodeDCCInstrumentQuantity,
    decodeDCCStatementMetaData,
    encodeDCCInstrumentQuantity,
    encodeDCCStatementMetaData,
} from './measurementResults.js';

// ---------------------------------------------------------------------------
// §4.3 Administrative Data
// ---------------------------------------------------------------------------

function encodeDCCRefTypeDefinition(def: DCCRefTypeDefinition, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(def.name)],
        [cbor.text('namespace'), cbor.text(def.namespace)],
        [cbor.text('link'), cbor.text(def.link)],
    ];
    if (def.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(def.description, registry)]);
    }
    pushOptText(entries, 'release', def.release);
    pushOptText(entries, 'value', def.value);
    pushOptText(entries, 'procedure', def.procedure);
    pushOptArray(entries, 'refType', def.refType, cbor.text);
    return cbor.map(entries);
}

function decodeDCCRefTypeDefinition(val: CborValue, registry?: UnitRegistry): DCCRefTypeDefinition {
    const map   = expectMap(val, 'DccRefTypeDefinition');
    const descV = map.get('description');
    return new DCCRefTypeDefinition({
        name:        decodeDCCText(reqField(map, 'name', 'DccRefTypeDefinition')),
        namespace:   reqText(map, 'namespace', 'DccRefTypeDefinition'),
        link:        reqText(map, 'link', 'DccRefTypeDefinition'),
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        release:     optText(map, 'release', 'DccRefTypeDefinition'),
        value:       optText(map, 'value', 'DccRefTypeDefinition'),
        procedure:   optText(map, 'procedure', 'DccRefTypeDefinition'),
        refType:     optArray(map, 'refType', 'DccRefTypeDefinition', i => expectText(i, 'DccRefTypeDefinition.refType[]')),
    });
}

function encodeDCCCoreData(core: DCCCoreData, registry?: UnitRegistry): CborMap {
    const perfEntries: CborEntry[] = [
        [cbor.text('value'), cbor.text(core.performanceLocation.value)],
    ];
    pushRefAttrs(perfEntries, core.performanceLocation);

    const entries: CborEntry[] = [
        [cbor.text('countryCodeISO3166_1'), cbor.text(core.countryCodeISO3166_1)],
        [cbor.text('usedLangCodeISO639_1'), cbor.array(core.usedLangCodeISO639_1.map(cbor.text))],
        [cbor.text('mandatoryLangCodeISO639_1'), cbor.array(core.mandatoryLangCodeISO639_1.map(cbor.text))],
        [cbor.text('uniqueIdentifier'), cbor.text(core.uniqueIdentifier)],
        [cbor.text('beginPerformanceDate'), cbor.text(core.beginPerformanceDate)],
        [cbor.text('endPerformanceDate'), cbor.text(core.endPerformanceDate)],
        [cbor.text('performanceLocation'), cbor.map(perfEntries)],
    ];
    pushOptArray(entries, 'identifications', core.identifications, encodeDCCIdentification);
    pushOptText(entries, 'receiptDate', core.receiptDate);
    pushOptText(entries, 'issueDate', core.issueDate);
    if (core.reportAmendedSubstituted !== undefined) {
        const amendEntries: CborEntry[] = [
            [cbor.text('typeOfChange'), cbor.text(core.reportAmendedSubstituted.typeOfChange)],
            [cbor.text('replacedUniqueIdentifier'), cbor.text(core.reportAmendedSubstituted.replacedUniqueIdentifier)],
        ];
        pushRefAttrs(amendEntries, core.reportAmendedSubstituted);
        entries.push([cbor.text('reportAmendedSubstituted'), cbor.map(amendEntries)]);
    }
    if (core.previousReport !== undefined) {
        entries.push([cbor.text('previousReport'), encodeDCCHash(core.previousReport, registry)]);
    }
    return cbor.map(entries);
}

function decodeDCCCoreData(val: CborValue, registry?: UnitRegistry): DCCCoreData {
    const map     = expectMap(val, 'DccCoreData');
    const perfMap = expectMap(reqField(map, 'performanceLocation', 'DccCoreData'), 'DccCoreData.performanceLocation');
    const perfLoc = new DCCPerformanceLocation({
        value: reqText(perfMap, 'value', 'DccPerformanceLocation') as DCCPerformanceLocationValue,
        ...readRefAttrs(perfMap, 'DccPerformanceLocation'),
    });

    let amend: DCCReportAmendedSubstituted | undefined;
    const amendV = map.get('reportAmendedSubstituted');
    if (amendV !== undefined) {
        const amendMap = expectMap(amendV, 'DccReportAmendedSubstituted');
        amend = new DCCReportAmendedSubstituted({
            typeOfChange:             reqText(amendMap, 'typeOfChange', 'DccReportAmendedSubstituted') as DCCReportChangeType,
            replacedUniqueIdentifier: reqText(amendMap, 'replacedUniqueIdentifier', 'DccReportAmendedSubstituted'),
            ...readRefAttrs(amendMap, 'DccReportAmendedSubstituted'),
        });
    }

    const prevV = map.get('previousReport');
    return new DCCCoreData({
        countryCodeISO3166_1:      reqText(map, 'countryCodeISO3166_1', 'DccCoreData'),
        usedLangCodeISO639_1:      reqArray(map, 'usedLangCodeISO639_1', 'DccCoreData', i => expectText(i, 'usedLangCodeISO639_1[]')),
        mandatoryLangCodeISO639_1: reqArray(map, 'mandatoryLangCodeISO639_1', 'DccCoreData', i => expectText(i, 'mandatoryLangCodeISO639_1[]')),
        uniqueIdentifier:          reqText(map, 'uniqueIdentifier', 'DccCoreData'),
        identifications:           optArray(map, 'identifications', 'DccCoreData', decodeDCCIdentification),
        receiptDate:               optText(map, 'receiptDate', 'DccCoreData'),
        beginPerformanceDate:      reqText(map, 'beginPerformanceDate', 'DccCoreData'),
        endPerformanceDate:        reqText(map, 'endPerformanceDate', 'DccCoreData'),
        performanceLocation:       perfLoc,
        issueDate:                 optText(map, 'issueDate', 'DccCoreData'),
        reportAmendedSubstituted:  amend,
        previousReport:            prevV !== undefined ? decodeDCCHash(prevV, registry) : undefined,
    });
}

function encodeDCCItem(item: DCCItem, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(item.name)],
        [cbor.text('identifications'), cbor.array(item.identifications.map(encodeDCCIdentification))],
    ];
    pushOptArray(entries, 'equipmentClasses', item.equipmentClasses, encodeDCCEquipmentClass);
    if (item.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(item.description, registry)]);
    }
    if (item.owner !== undefined) {
        entries.push([cbor.text('owner'), encodeDCCContactLike(item.owner, registry)]);
    }
    pushOptArray(entries, 'installedSoftwares', item.installedSoftwares, s => encodeDCCSoftware(s, registry));
    if (item.manufacturer !== undefined) {
        entries.push([cbor.text('manufacturer'), encodeDCCContactLike(item.manufacturer, registry)]);
    }
    pushOptText(entries, 'model', item.model);
    pushOptArray(entries, 'itemQuantities', item.itemQuantities, q => encodeDCCInstrumentQuantity(q, registry));
    if (item.subItems !== undefined) {
        entries.push([cbor.text('subItems'), encodeDCCItemList(item.subItems, registry)]);
    }
    pushRefAttrs(entries, item);
    return cbor.map(entries);
}

function decodeDCCItem(val: CborValue, registry?: UnitRegistry): DCCItem {
    const map    = expectMap(val, 'DccItem');
    const descV  = map.get('description');
    const ownerV = map.get('owner');
    const mfgV   = map.get('manufacturer');
    const subV   = map.get('subItems');
    return new DCCItem({
        name:               decodeDCCText(reqField(map, 'name', 'DccItem')),
        equipmentClasses:   optArray(map, 'equipmentClasses', 'DccItem', decodeDCCEquipmentClass),
        description:        descV !== undefined  ? decodeDCCRichContent(descV, registry)    : undefined,
        owner:              ownerV !== undefined ? decodeDCCContact(ownerV, registry)       : undefined,
        installedSoftwares: optArray(map, 'installedSoftwares', 'DccItem', i => decodeDCCSoftware(i, registry)),
        manufacturer:       mfgV !== undefined   ? decodeDCCContactNotStrict(mfgV, registry) : undefined,
        model:              optText(map, 'model', 'DccItem'),
        identifications:    reqArray(map, 'identifications', 'DccItem', decodeDCCIdentification),
        itemQuantities:     optArray(map, 'itemQuantities', 'DccItem', i => decodeDCCInstrumentQuantity(i, registry)),
        subItems:           subV !== undefined   ? decodeDCCItemList(subV, registry)        : undefined,
        ...readRefAttrs(map, 'DccItem'),
    });
}

function encodeDCCItemList(list: DCCItemList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(list.items.map(i => encodeDCCItem(i, registry)))],
    ];
    if (list.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(list.name)]);
    }
    pushOptArray(entries, 'equipmentClasses', list.equipmentClasses, encodeDCCEquipmentClass);
    if (list.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(list.description, registry)]);
    }
    if (list.owner !== undefined) {
        entries.push([cbor.text('owner'), encodeDCCContactLike(list.owner, registry)]);
    }
    if (list.manufacturer !== undefined) {
        entries.push([cbor.text('manufacturer'), encodeDCCContactLike(list.manufacturer, registry)]);
    }
    pushOptArray(entries, 'identifications', list.identifications, encodeDCCIdentification);
    pushOptText(entries, 'id', list.id);
    pushOptArray(entries, 'refId', list.refId, cbor.text);
    return cbor.map(entries);
}

function decodeDCCItemList(val: CborValue, registry?: UnitRegistry): DCCItemList {
    const map    = expectMap(val, 'DccItemList');
    const nameV  = map.get('name');
    const descV  = map.get('description');
    const ownerV = map.get('owner');
    const mfgV   = map.get('manufacturer');
    const refs   = readRefAttrs(map, 'DccItemList');
    return new DCCItemList({
        items:            reqArray(map, 'items', 'DccItemList', i => decodeDCCItem(i, registry)),
        name:             nameV !== undefined  ? decodeDCCText(nameV)                      : undefined,
        equipmentClasses: optArray(map, 'equipmentClasses', 'DccItemList', decodeDCCEquipmentClass),
        description:      descV !== undefined  ? decodeDCCRichContent(descV, registry)     : undefined,
        owner:            ownerV !== undefined ? decodeDCCContact(ownerV, registry)        : undefined,
        manufacturer:     mfgV !== undefined   ? decodeDCCContactNotStrict(mfgV, registry) : undefined,
        identifications:  optArray(map, 'identifications', 'DccItemList', decodeDCCIdentification),
        id:               refs.id,
        refId:            refs.refId,
    });
}

function encodeDCCCalibrationLaboratory(lab: DCCCalibrationLaboratory, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('contact'), encodeDCCContactLike(lab.contact, registry)],
    ];
    pushOptText(entries, 'calibrationLaboratoryCode', lab.calibrationLaboratoryCode);
    pushOptBool(entries, 'cryptElectronicSeal', lab.cryptElectronicSeal);
    pushOptBool(entries, 'cryptElectronicSignature', lab.cryptElectronicSignature);
    pushOptBool(entries, 'cryptElectronicTimeStamp', lab.cryptElectronicTimeStamp);
    return cbor.map(entries);
}

function decodeDCCCalibrationLaboratory(val: CborValue, registry?: UnitRegistry): DCCCalibrationLaboratory {
    const map = expectMap(val, 'DccCalibrationLaboratory');
    return new DCCCalibrationLaboratory({
        contact:                   decodeDCCContact(reqField(map, 'contact', 'DccCalibrationLaboratory'), registry),
        calibrationLaboratoryCode: optText(map, 'calibrationLaboratoryCode', 'DccCalibrationLaboratory'),
        cryptElectronicSeal:       optBool(map, 'cryptElectronicSeal', 'DccCalibrationLaboratory'),
        cryptElectronicSignature:  optBool(map, 'cryptElectronicSignature', 'DccCalibrationLaboratory'),
        cryptElectronicTimeStamp:  optBool(map, 'cryptElectronicTimeStamp', 'DccCalibrationLaboratory'),
    });
}

function encodeDCCRespPerson(rp: DCCRespPerson, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('person'), encodeDCCContactLike(rp.person, registry)],
    ];
    if (rp.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(rp.description, registry)]);
    }
    pushOptText(entries, 'role', rp.role);
    pushOptBool(entries, 'mainSigner', rp.mainSigner);
    pushOptBool(entries, 'cryptElectronicSeal', rp.cryptElectronicSeal);
    pushOptBool(entries, 'cryptElectronicSignature', rp.cryptElectronicSignature);
    pushOptBool(entries, 'cryptElectronicTimeStamp', rp.cryptElectronicTimeStamp);
    pushRefAttrs(entries, rp);
    return cbor.map(entries);
}

function decodeDCCRespPerson(val: CborValue, registry?: UnitRegistry): DCCRespPerson {
    const map   = expectMap(val, 'DccRespPerson');
    const descV = map.get('description');
    return new DCCRespPerson({
        person:                   decodeDCCContactNotStrict(reqField(map, 'person', 'DccRespPerson'), registry),
        description:              descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        role:                     optText(map, 'role', 'DccRespPerson'),
        mainSigner:               optBool(map, 'mainSigner', 'DccRespPerson'),
        cryptElectronicSeal:      optBool(map, 'cryptElectronicSeal', 'DccRespPerson'),
        cryptElectronicSignature: optBool(map, 'cryptElectronicSignature', 'DccRespPerson'),
        cryptElectronicTimeStamp: optBool(map, 'cryptElectronicTimeStamp', 'DccRespPerson'),
        ...readRefAttrs(map, 'DccRespPerson'),
    });
}

export function encodeDCCAdministrativeData(admin: DCCAdministrativeData, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dccSoftware'), cbor.array(admin.dccSoftware.map(s => encodeDCCSoftware(s, registry)))],
        [cbor.text('coreData'), encodeDCCCoreData(admin.coreData, registry)],
        [cbor.text('items'), encodeDCCItemList(admin.items, registry)],
        [cbor.text('calibrationLaboratory'), encodeDCCCalibrationLaboratory(admin.calibrationLaboratory, registry)],
        [cbor.text('respPersons'), cbor.array(admin.respPersons.map(p => encodeDCCRespPerson(p, registry)))],
        [cbor.text('customer'), encodeDCCContactLike(admin.customer, registry)],
    ];
    pushOptArray(entries, 'refTypeDefinitions', admin.refTypeDefinitions, d => encodeDCCRefTypeDefinition(d, registry));
    pushOptArray(entries, 'statements', admin.statements, s => encodeDCCStatementMetaData(s, registry));
    return cbor.map(entries);
}

export function decodeDCCAdministrativeData(val: CborValue, registry?: UnitRegistry): DCCAdministrativeData {
    const map = expectMap(val, 'DccAdministrativeData');
    return new DCCAdministrativeData({
        dccSoftware:           reqArray(map, 'dccSoftware', 'DccAdministrativeData', i => decodeDCCSoftware(i, registry)),
        refTypeDefinitions:    optArray(map, 'refTypeDefinitions', 'DccAdministrativeData', i => decodeDCCRefTypeDefinition(i, registry)),
        coreData:              decodeDCCCoreData(reqField(map, 'coreData', 'DccAdministrativeData'), registry),
        items:                 decodeDCCItemList(reqField(map, 'items', 'DccAdministrativeData'), registry),
        calibrationLaboratory: decodeDCCCalibrationLaboratory(reqField(map, 'calibrationLaboratory', 'DccAdministrativeData'), registry),
        respPersons:           reqArray(map, 'respPersons', 'DccAdministrativeData', i => decodeDCCRespPerson(i, registry)),
        customer:              decodeDCCContact(reqField(map, 'customer', 'DccAdministrativeData'), registry),
        statements:            optArray(map, 'statements', 'DccAdministrativeData', i => decodeDCCStatementMetaData(i, registry)),
    });
}
