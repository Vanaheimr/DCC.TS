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
    METROLOGICAL_VALUE_TAG,
    cbor,
    type CborValue,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
import {
    DCCByteData,
    DCCContact,
    DCCContactNotStrict,
    DCCEquipmentClass,
    DCCFormula,
    DCCHash,
    DCCIdentification,
    DCCLocation,
    DCCPositionCoordinates,
    DCCPrimitiveQuantity,
    DCCRefList,
    DCCRichContent,
    DCCSoftware,
    DCCText,
    DCCVariable,
    DCCXml,
    type DCCFormulaCodomain,
    type DCCFormulaExpression,
    type DCCIdentificationIssuer,
    type DCCLocationField,
    type DCCPrimitiveQuantityValue,
    type DCCRefEntry,
    type DCCRichContentItem,
    type DCCSoftwareType,
    type DCCStringWithLang,
    type DCCVariableDomain,
} from '../dcc/common.js';
import type { DCCQuantityValue } from '../dcc/measurementResults.js';
import {
    decodeDSIListFromMap,
    decodeDSIQuantity,
    decodeDSIReal,
    encodeDSIList,
    encodeDSIQuantity,
    encodeDSIReal,
} from './dsi.js';
import {
    decodeAttributedList,
    decodeXmlAstNode,
    encodeAttributedList,
    encodeXmlAstNode,
    expectBytes,
    expectMap,
    expectText,
    hasAnyRefAttr,
    invalidMcbor,
    optArray,
    optBool,
    optNonNegSafeInt,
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

// ---------------------------------------------------------------------------
// §4.2 Common DCC Types
// ---------------------------------------------------------------------------

function encodeLocalizedString(s: DCCStringWithLang): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('value'), cbor.text(s.value)],
    ];
    pushOptText(entries, 'lang', s.lang);
    pushRefAttrs(entries, s);
    return cbor.map(entries);
}

function decodeLocalizedString(val: CborValue): DCCStringWithLang {
    const map  = expectMap(val, 'DccLocalizedString');
    const text = reqText(map, 'value', 'DccLocalizedString');
    const lang = optText(map, 'lang', 'DccLocalizedString');
    const refs = readRefAttrs(map, 'DccLocalizedString');
    return Object.freeze({
        value: text,
        ...(lang !== undefined ? { lang } : {}),
        ...refs,
    });
}

export function encodeDCCText(text: DCCText): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('contents'), cbor.array(text.contents.map(encodeLocalizedString))],
    ];
    pushOptText(entries, 'id', text.id);
    pushOptArray(entries, 'refId', text.refId, cbor.text);
    return cbor.map(entries);
}

export function decodeDCCText(val: CborValue): DCCText {
    const map      = expectMap(val, 'DccText');
    const contents = reqArray(map, 'contents', 'DccText', decodeLocalizedString);
    const id       = optText(map, 'id', 'DccText');
    const refId    = optArray(map, 'refId', 'DccText', i => expectText(i, 'DccText.refId[]'));
    return new DCCText(contents, {
        ...(id !== undefined    ? { id }    : {}),
        ...(refId !== undefined ? { refId } : {}),
    });
}

export function encodeDCCByteData(bd: DCCByteData, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('fileName'), cbor.text(bd.fileName)],
        [cbor.text('mimeType'), cbor.text(bd.mimeType)],
        [cbor.text('data'), cbor.bytes(bd.toBytes())],
    ];
    if (bd.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(bd.name)]);
    }
    if (bd.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(bd.description, registry)]);
    }
    pushRefAttrs(entries, bd);
    return cbor.map(entries);
}

export function decodeDCCByteData(val: CborValue, registry?: UnitRegistry): DCCByteData {
    const map    = expectMap(val, 'DccByteData');
    const nameV  = map.get('name');
    const descV  = map.get('description');
    const bytes  = expectBytes(reqField(map, 'data', 'DccByteData'), 'DccByteData.data');
    return DCCByteData.fromBytes(bytes, {
        fileName:    reqText(map, 'fileName', 'DccByteData'),
        mimeType:    reqText(map, 'mimeType', 'DccByteData'),
        name:        nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccByteData'),
    });
}

export function encodeDCCCustomXml(custom: DCCXml): CborMap {
    const entries: CborEntry[] = [];
    if (custom.element !== undefined) {
        entries.push([cbor.text('element'), encodeXmlAstNode(custom.element)]);
    }
    pushRefAttrs(entries, custom);
    return cbor.map(entries);
}

export function decodeDCCCustomXml(val: CborValue): DCCXml {
    const map    = expectMap(val, 'DccCustomXml');
    const elemV  = map.get('element');
    return new DCCXml({
        element: elemV !== undefined ? decodeXmlAstNode(elemV) : undefined,
        ...readRefAttrs(map, 'DccCustomXml'),
    });
}

function encodeDCCRichContentItem(item: DCCRichContentItem, registry?: UnitRegistry): CborMap {
    switch (item.kind) {
        case 'content':
            return cbor.map([
                [cbor.text('kind'), cbor.text('content')],
                [cbor.text('content'), encodeLocalizedString(item.content)],
            ]);
        case 'file':
            return cbor.map([
                [cbor.text('kind'), cbor.text('file')],
                [cbor.text('file'), encodeDCCByteData(item.file, registry)],
            ]);
        case 'formula':
            return cbor.map([
                [cbor.text('kind'), cbor.text('formula')],
                [cbor.text('formula'), encodeDCCFormula(item.formula, registry)],
            ]);
    }
}

function decodeDCCRichContentItem(val: CborValue, registry?: UnitRegistry): DCCRichContentItem {
    const map  = expectMap(val, 'DccRichContentItem');
    const kind = reqText(map, 'kind', 'DccRichContentItem');
    switch (kind) {
        case 'content':
            return Object.freeze({
                kind:    'content',
                content: decodeLocalizedString(reqField(map, 'content', 'DccRichContentItem')),
            });
        case 'file':
            return Object.freeze({
                kind: 'file',
                file: decodeDCCByteData(reqField(map, 'file', 'DccRichContentItem'), registry),
            });
        case 'formula':
            return Object.freeze({
                kind:    'formula',
                formula: decodeDCCFormula(reqField(map, 'formula', 'DccRichContentItem'), registry),
            });
        default:
            throw invalidMcbor(`Unknown DccRichContentItem kind '${kind}'.`);
    }
}

export function encodeDCCRichContent(rc: DCCRichContent, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(rc.items.map(i => encodeDCCRichContentItem(i, registry)))],
    ];
    if (rc.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(rc.name)]);
    }
    pushRefAttrs(entries, rc);
    return cbor.map(entries);
}

export function decodeDCCRichContent(val: CborValue, registry?: UnitRegistry): DCCRichContent {
    const map   = expectMap(val, 'DccRichContent');
    const nameV = map.get('name');
    const items = reqArray(map, 'items', 'DccRichContent', i => decodeDCCRichContentItem(i, registry), true);
    return new DCCRichContent({
        name: nameV !== undefined ? decodeDCCText(nameV) : undefined,
        items,
        ...readRefAttrs(map, 'DccRichContent'),
    });
}

function encodeDCCPositionCoordinates(coords: DCCPositionCoordinates, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('positionCoordinateSystem'), cbor.text(coords.positionCoordinateSystem)],
        [cbor.text('positionCoordinate1'), encodeDSIReal(coords.positionCoordinate1, registry)],
        [cbor.text('positionCoordinate2'), encodeDSIReal(coords.positionCoordinate2, registry)],
    ];
    if (coords.positionCoordinate3 !== undefined) {
        entries.push([cbor.text('positionCoordinate3'), encodeDSIReal(coords.positionCoordinate3, registry)]);
    }
    pushOptText(entries, 'reference', coords.reference);
    if (coords.declaration !== undefined) {
        entries.push([cbor.text('declaration'), encodeDCCRichContent(coords.declaration, registry)]);
    }
    pushOptText(entries, 'link', coords.link);
    pushRefAttrs(entries, coords);
    return cbor.map(entries);
}

function decodeDCCPositionCoordinates(val: CborValue, registry?: UnitRegistry): DCCPositionCoordinates {
    const map   = expectMap(val, 'DccPositionCoordinates');
    const c3Val = map.get('positionCoordinate3');
    const declV = map.get('declaration');
    return new DCCPositionCoordinates({
        positionCoordinateSystem: reqText(map, 'positionCoordinateSystem', 'DccPositionCoordinates'),
        positionCoordinate1:      decodeDSIReal(reqField(map, 'positionCoordinate1', 'DccPositionCoordinates'), registry),
        positionCoordinate2:      decodeDSIReal(reqField(map, 'positionCoordinate2', 'DccPositionCoordinates'), registry),
        positionCoordinate3:      c3Val !== undefined ? decodeDSIReal(c3Val, registry)        : undefined,
        reference:                optText(map, 'reference', 'DccPositionCoordinates'),
        declaration:              declV !== undefined ? decodeDCCRichContent(declV, registry) : undefined,
        link:                     optText(map, 'link', 'DccPositionCoordinates'),
        ...readRefAttrs(map, 'DccPositionCoordinates'),
    });
}

function encodeDCCLocationField(field: DCCLocationField, registry?: UnitRegistry): CborMap {
    switch (field.kind) {
        case 'further':
            return cbor.map([
                [cbor.text('kind'), cbor.text('further')],
                [cbor.text('further'), encodeDCCRichContent(field.value, registry)],
            ]);
        case 'positionCoordinates':
            return cbor.map([
                [cbor.text('kind'), cbor.text('positionCoordinates')],
                [cbor.text('positionCoordinates'), encodeDCCPositionCoordinates(field.value, registry)],
            ]);
        case 'city':
        case 'countryCode':
        case 'postCode':
        case 'postOfficeBox':
        case 'state':
        case 'street':
        case 'streetNo':
            return cbor.map([
                [cbor.text('kind'), cbor.text(field.kind)],
                [cbor.text('value'), cbor.text(field.value)],
            ]);
    }
}

function decodeDCCLocationField(val: CborValue, registry?: UnitRegistry): DCCLocationField {
    const map  = expectMap(val, 'DccLocationField');
    const kind = reqText(map, 'kind', 'DccLocationField');
    switch (kind) {
        case 'further':
            return { kind: 'further', value: decodeDCCRichContent(reqField(map, 'further', 'DccLocationField'), registry) };
        case 'positionCoordinates':
            return {
                kind:  'positionCoordinates',
                value: decodeDCCPositionCoordinates(reqField(map, 'positionCoordinates', 'DccLocationField'), registry),
            };
        case 'city':
        case 'countryCode':
        case 'postCode':
        case 'postOfficeBox':
        case 'state':
        case 'street':
        case 'streetNo':
            return { kind, value: reqText(map, 'value', 'DccLocationField') };
        default:
            throw invalidMcbor(`Unknown DccLocationField kind '${kind}'.`);
    }
}

export function encodeDCCLocation(loc: DCCLocation, registry?: UnitRegistry): CborMap {
    return cbor.map([
        [cbor.text('fields'), cbor.array(loc.fields.map(f => encodeDCCLocationField(f, registry)))],
    ]);
}

export function decodeDCCLocation(val: CborValue, registry?: UnitRegistry): DCCLocation {
    const map = expectMap(val, 'DccLocation');
    return new DCCLocation({
        fields: reqArray(map, 'fields', 'DccLocation', i => decodeDCCLocationField(i, registry)),
    });
}

export function encodeDCCContactLike(
    contact: DCCContact | DCCContactNotStrict,
    registry?: UnitRegistry,
): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(contact.name)],
    ];
    pushOptText(entries, 'eMail', contact.eMail);
    pushOptText(entries, 'phone', contact.phone);
    pushOptText(entries, 'fax', contact.fax);
    pushOptText(entries, 'link', contact.link);
    if (contact.location !== undefined) {
        entries.push([cbor.text('location'), encodeDCCLocation(contact.location, registry)]);
    }
    if (contact.descriptionData !== undefined) {
        entries.push([cbor.text('descriptionData'), encodeDCCByteData(contact.descriptionData, registry)]);
    }
    pushRefAttrs(entries, contact);
    return cbor.map(entries);
}

export function decodeDCCContact(val: CborValue, registry?: UnitRegistry): DCCContact {
    const map   = expectMap(val, 'DccContact');
    const descV = map.get('descriptionData');
    return new DCCContact({
        name:            decodeDCCText(reqField(map, 'name', 'DccContact')),
        eMail:           optText(map, 'eMail', 'DccContact'),
        phone:           optText(map, 'phone', 'DccContact'),
        fax:             optText(map, 'fax', 'DccContact'),
        link:            optText(map, 'link', 'DccContact'),
        location:        decodeDCCLocation(reqField(map, 'location', 'DccContact'), registry),
        descriptionData: descV !== undefined ? decodeDCCByteData(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccContact'),
    });
}

export function decodeDCCContactNotStrict(val: CborValue, registry?: UnitRegistry): DCCContactNotStrict {
    const map   = expectMap(val, 'DccContactNotStrict');
    const locV  = map.get('location');
    const descV = map.get('descriptionData');
    return new DCCContactNotStrict({
        name:            decodeDCCText(reqField(map, 'name', 'DccContactNotStrict')),
        eMail:           optText(map, 'eMail', 'DccContactNotStrict'),
        phone:           optText(map, 'phone', 'DccContactNotStrict'),
        fax:             optText(map, 'fax', 'DccContactNotStrict'),
        link:            optText(map, 'link', 'DccContactNotStrict'),
        location:        locV !== undefined  ? decodeDCCLocation(locV, registry)  : undefined,
        descriptionData: descV !== undefined ? decodeDCCByteData(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccContactNotStrict'),
    });
}

export function encodeDCCSoftware(sw: DCCSoftware, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(sw.name)],
        [cbor.text('release'), cbor.text(sw.release)],
    ];
    pushOptText(entries, 'type', sw.type);
    if (sw.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(sw.description, registry)]);
    }
    pushRefAttrs(entries, sw);
    return cbor.map(entries);
}

export function decodeDCCSoftware(val: CborValue, registry?: UnitRegistry): DCCSoftware {
    const map   = expectMap(val, 'DccSoftware');
    const typeV = optText(map, 'type', 'DccSoftware');
    const descV = map.get('description');
    return new DCCSoftware({
        name:        decodeDCCText(reqField(map, 'name', 'DccSoftware')),
        release:     reqText(map, 'release', 'DccSoftware'),
        type:        typeV !== undefined ? (typeV as DCCSoftwareType)             : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry)  : undefined,
        ...readRefAttrs(map, 'DccSoftware'),
    });
}

export function encodeDCCIdentification(id: DCCIdentification): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('issuer'), cbor.text(id.issuer)],
        [cbor.text('value'), cbor.text(id.value)],
    ];
    if (id.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(id.name)]);
    }
    pushRefAttrs(entries, id);
    return cbor.map(entries);
}

export function decodeDCCIdentification(val: CborValue): DCCIdentification {
    const map   = expectMap(val, 'DccIdentification');
    const nameV = map.get('name');
    return new DCCIdentification({
        issuer: reqText(map, 'issuer', 'DccIdentification') as DCCIdentificationIssuer,
        value:  reqText(map, 'value', 'DccIdentification'),
        name:   nameV !== undefined ? decodeDCCText(nameV) : undefined,
        ...readRefAttrs(map, 'DccIdentification'),
    });
}

export function encodeDCCEquipmentClass(ec: DCCEquipmentClass): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('reference'), cbor.text(ec.reference)],
        [cbor.text('classID'), cbor.text(ec.classID)],
    ];
    pushOptText(entries, 'link', ec.link);
    pushRefAttrs(entries, ec);
    return cbor.map(entries);
}

export function decodeDCCEquipmentClass(val: CborValue): DCCEquipmentClass {
    const map = expectMap(val, 'DccEquipmentClass');
    return new DCCEquipmentClass({
        reference: reqText(map, 'reference', 'DccEquipmentClass'),
        classID:   reqText(map, 'classID', 'DccEquipmentClass'),
        link:      optText(map, 'link', 'DccEquipmentClass'),
        ...readRefAttrs(map, 'DccEquipmentClass'),
    });
}

export function encodeDCCHash(hash: DCCHash, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('referral'), encodeDCCText(hash.referral)],
        [cbor.text('referralID'), cbor.text(hash.referralID)],
        [cbor.text('procedure'), cbor.text(hash.procedure)],
        [cbor.text('value'), cbor.text(hash.value)],
    ];
    if (hash.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(hash.description, registry)]);
    }
    pushOptBool(entries, 'inValidityRange', hash.inValidityRange);
    pushOptBool(entries, 'traceable', hash.traceable);
    if (hash.linkedReport !== undefined) {
        entries.push([cbor.text('linkedReport'), encodeDCCHash(hash.linkedReport, registry)]);
    }
    pushRefAttrs(entries, hash);
    return cbor.map(entries);
}

export function decodeDCCHash(val: CborValue, registry?: UnitRegistry): DCCHash {
    const map     = expectMap(val, 'DccHash');
    const descV   = map.get('description');
    const linkedV = map.get('linkedReport');
    return new DCCHash({
        referral:        decodeDCCText(reqField(map, 'referral', 'DccHash')),
        referralID:      reqText(map, 'referralID', 'DccHash'),
        procedure:       reqText(map, 'procedure', 'DccHash'),
        value:           reqText(map, 'value', 'DccHash'),
        description:     descV !== undefined   ? decodeDCCRichContent(descV, registry) : undefined,
        inValidityRange: optBool(map, 'inValidityRange', 'DccHash'),
        traceable:       optBool(map, 'traceable', 'DccHash'),
        linkedReport:    linkedV !== undefined ? decodeDCCHash(linkedV, registry)      : undefined,
        ...readRefAttrs(map, 'DccHash'),
    });
}

export function encodeDCCRefList(rl: DCCRefList, registry?: UnitRegistry): CborMap {
    const encodedRefs: CborValue[] = rl.refs.map(r =>
        r.refId !== undefined ? cbor.text(r.refId) : cbor.nullValue,
    );
    const entries: CborEntry[] = [
        [cbor.text('refs'), cbor.array(encodedRefs)],
    ];
    if (rl.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(rl.name)]);
    }
    if (rl.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(rl.description, registry)]);
    }
    pushRefAttrs(entries, { id: rl.id, refType: rl.refType }, { index: rl.index });
    return cbor.map(entries);
}

export function decodeDCCRefList(val: CborValue, registry?: UnitRegistry): DCCRefList {
    const map   = expectMap(val, 'DccRefList');
    const nameV = map.get('name');
    const descV = map.get('description');
    const refs: DCCRefEntry[] = reqArray(map, 'refs', 'DccRefList', item => {
        if (item.type === 'null') {
            return {};
        }
        return { refId: expectText(item, 'DccRefList.refs[]') };
    });
    const refAttrs = readRefAttrs(map, 'DccRefList');
    return new DCCRefList({
        refs,
        name:        nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        id:          refAttrs.id,
        refType:     refAttrs.refType,
        index:       optNonNegSafeInt(map, 'index', 'DccRefList'),
    });
}

export function encodeQuantityValue(val: DCCQuantityValue | DCCPrimitiveQuantityValue, registry?: UnitRegistry): CborValue {
    switch (val.kind) {
        case 'noQuantity':
            return cbor.map([
                [cbor.text('kind'), cbor.text('noQuantity')],
                [cbor.text('content'), encodeDCCRichContent(val.content, registry)],
            ]);
        case 'charsXMLList':
            return cbor.map([
                [cbor.text('kind'), cbor.text('charsXMLList')],
                [cbor.text('values'), cbor.array(val.values.map(cbor.text))],
            ]);
        case 'dsi':
            return encodeDSIQuantity(val.quantity, registry);
        case 'dsiList':
            return encodeDSIList(val.list, registry);
    }
}

export function decodePrimitiveQuantityValue(val: CborValue, registry?: UnitRegistry): DCCPrimitiveQuantityValue {
    if (cbor.isTagged(val, METROLOGICAL_VALUE_TAG)) {
        return Object.freeze({ kind: 'dsi', quantity: decodeDSIReal(val, registry) });
    }
    const map  = expectMap(val, 'DccPrimitiveQuantityValue');
    const kind = optText(map, 'kind', 'DccPrimitiveQuantityValue');
    if (kind === 'noQuantity') {
        return Object.freeze({
            kind:    'noQuantity',
            content: decodeDCCRichContent(reqField(map, 'content', 'noQuantity'), registry),
        });
    }
    if (kind === 'charsXMLList') {
        return Object.freeze({
            kind:   'charsXMLList',
            values: Object.freeze(reqArray(map, 'values', 'charsXMLList', i => expectText(i, 'charsXMLList.values[]'), true)),
        });
    }
    const dsi = decodeDSIQuantity(val, registry);
    if (dsi.kind === 'real' ||
        dsi.kind === 'realInterval' ||
        dsi.kind === 'hybrid' ||
        dsi.kind === 'complex' ||
        dsi.kind === 'constant' ||
        dsi.kind === 'realListXMLList' ||
        dsi.kind === 'complexListXMLList') {
        return Object.freeze({ kind: 'dsi', quantity: dsi });
    }
    throw invalidMcbor(`D-SI quantity '${dsi.kind}' is not valid in primitiveQuantity.`);
}

export function decodeQuantityValue(val: CborValue, registry?: UnitRegistry): DCCQuantityValue {
    if (!cbor.isTagged(val, METROLOGICAL_VALUE_TAG)) {
        const map = expectMap(val, 'DccQuantityValue');
        if (optText(map, 'dsi', 'DccQuantityValue') === 'list') {
            return Object.freeze({ kind: 'dsiList', list: decodeDSIListFromMap(map, registry) });
        }
    }
    return decodePrimitiveQuantityValue(val, registry);
}

export function encodeDCCPrimitiveQuantity(pq: DCCPrimitiveQuantity, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('value'), encodeQuantityValue(pq.value, registry)],
    ];
    if (pq.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(pq.name)]);
    }
    if (pq.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(pq.description, registry)]);
    }
    pushRefAttrs(entries, pq, { index: pq.index });
    return cbor.map(entries);
}

export function decodeDCCPrimitiveQuantity(val: CborValue, registry?: UnitRegistry): DCCPrimitiveQuantity {
    const map   = expectMap(val, 'DccPrimitiveQuantity');
    const nameV = map.get('name');
    const descV = map.get('description');
    return new DCCPrimitiveQuantity({
        value:       decodePrimitiveQuantityValue(reqField(map, 'value', 'DccPrimitiveQuantity'), registry),
        name:        nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        index:       optNonNegSafeInt(map, 'index', 'DccPrimitiveQuantity'),
        ...readRefAttrs(map, 'DccPrimitiveQuantity'),
    });
}

export function encodeDCCVariable(v: DCCVariable, registry?: UnitRegistry): CborMap {
    const domVal: CborMap = v.domain.kind === 'unit'
        ? cbor.map([
              [cbor.text('kind'), cbor.text('unit')],
              [cbor.text('unit'), cbor.text(v.domain.unit.text)],
          ])
        : cbor.map([
              [cbor.text('kind'), cbor.text('domain')],
              [
                  cbor.text('quantities'),
                  encodeAttributedList(
                      v.domain.quantities,
                      v.domain.attributes,
                      q => encodeDCCPrimitiveQuantity(q, registry),
                  ),
              ],
          ]);

    const entries: CborEntry[] = [
        [cbor.text('domain'), domVal],
    ];
    if (v.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(v.name)]);
    }
    if (v.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(v.description, registry)]);
    }
    if (v.inputQuantityRefList !== undefined) {
        entries.push([cbor.text('inputQuantityRefList'), encodeDCCRefList(v.inputQuantityRefList, registry)]);
    }
    pushRefAttrs(entries, v);
    return cbor.map(entries);
}

export function decodeDCCVariable(val: CborValue, registry?: UnitRegistry): DCCVariable {
    const map      = expectMap(val, 'DccVariable');
    const domMap   = expectMap(reqField(map, 'domain', 'DccVariable'), 'DccVariable.domain');
    const domKind  = reqText(domMap, 'kind', 'DccVariable.domain');
    let domain: DCCVariableDomain | string;
    if (domKind === 'unit') {
        domain = reqText(domMap, 'unit', 'DccVariable.domain');
    } else if (domKind === 'domain') {
        const list = decodeAttributedList(
            reqField(domMap, 'quantities', 'DccVariable.domain'),
            'DccVariable.domain.quantities',
            i => decodeDCCPrimitiveQuantity(i, registry),
        );
        domain = {
            kind:       'domain',
            quantities: list.items,
            attributes: hasAnyRefAttr(list) ? { id: list.id, refId: list.refId, refType: list.refType } : undefined,
        };
    } else {
        throw invalidMcbor(`Unknown DccVariable.domain kind '${domKind}'.`);
    }

    const nameV = map.get('name');
    const descV = map.get('description');
    const refLV = map.get('inputQuantityRefList');
    return new DCCVariable({
        domain,
        name:                 nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description:          descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        inputQuantityRefList: refLV !== undefined ? decodeDCCRefList(refLV, registry)     : undefined,
        ...readRefAttrs(map, 'DccVariable'),
    });
}

export function encodeDCCFormula(f: DCCFormula, registry?: UnitRegistry): CborMap {
    const exprVal: CborMap = f.expression.kind === 'latex'
        ? cbor.map([
              [cbor.text('kind'), cbor.text('latex')],
              [cbor.text('latex'), cbor.text(f.expression.latex)],
          ])
        : cbor.map([
              [cbor.text('kind'), cbor.text('mathml')],
              [cbor.text('mathml'), encodeDCCCustomXml(f.expression.mathml)],
          ]);

    const entries: CborEntry[] = [
        [cbor.text('expression'), exprVal],
    ];
    if (f.parameters !== undefined && f.parameters.length > 0) {
        entries.push([
            cbor.text('parameters'),
            encodeAttributedList(f.parameters, f.parametersAttributes, p => encodeDCCPrimitiveQuantity(p, registry)),
        ]);
    }
    pushOptArray(entries, 'variables', f.variables, v => encodeDCCVariable(v, registry));
    if (f.codomain !== undefined) {
        const codVal: CborMap = f.codomain.kind === 'unit'
            ? cbor.map([
                  [cbor.text('kind'), cbor.text('unit')],
                  [cbor.text('unit'), cbor.text(f.codomain.unit.text)],
              ])
            : cbor.map([
                  [cbor.text('kind'), cbor.text('codomain')],
                  [
                      cbor.text('quantities'),
                      encodeAttributedList(
                          f.codomain.quantities,
                          f.codomain.attributes,
                          q => encodeDCCPrimitiveQuantity(q, registry),
                      ),
                  ],
              ]);
        entries.push([cbor.text('codomain'), codVal]);
    }
    pushRefAttrs(entries, f);
    return cbor.map(entries);
}

export function decodeDCCFormula(val: CborValue, registry?: UnitRegistry): DCCFormula {
    const map      = expectMap(val, 'DccFormula');
    const exprMap  = expectMap(reqField(map, 'expression', 'DccFormula'), 'DccFormula.expression');
    const exprKind = reqText(exprMap, 'kind', 'DccFormula.expression');
    let expression: DCCFormulaExpression;
    if (exprKind === 'latex') {
        expression = { kind: 'latex', latex: reqText(exprMap, 'latex', 'DccFormula.expression') };
    } else if (exprKind === 'mathml') {
        expression = { kind: 'mathml', mathml: decodeDCCCustomXml(reqField(exprMap, 'mathml', 'DccFormula.expression')) };
    } else {
        throw invalidMcbor(`Unknown DccFormula.expression kind '${exprKind}'.`);
    }

    const paramsV = map.get('parameters');
    const paramsList = paramsV !== undefined
        ? decodeAttributedList(paramsV, 'DccFormula.parameters', i => decodeDCCPrimitiveQuantity(i, registry))
        : undefined;

    let codomain: DCCFormulaCodomain | string | undefined;
    const codV = map.get('codomain');
    if (codV !== undefined) {
        const codMap  = expectMap(codV, 'DccFormula.codomain');
        const codKind = reqText(codMap, 'kind', 'DccFormula.codomain');
        if (codKind === 'unit') {
            codomain = reqText(codMap, 'unit', 'DccFormula.codomain');
        } else if (codKind === 'codomain') {
            const list = decodeAttributedList(
                reqField(codMap, 'quantities', 'DccFormula.codomain'),
                'DccFormula.codomain.quantities',
                i => decodeDCCPrimitiveQuantity(i, registry),
            );
            codomain = {
                kind:       'codomain',
                quantities: list.items,
                attributes: hasAnyRefAttr(list) ? { id: list.id, refId: list.refId, refType: list.refType } : undefined,
            };
        } else {
            throw invalidMcbor(`Unknown DccFormula.codomain kind '${codKind}'.`);
        }
    }

    return new DCCFormula({
        expression,
        parameters:           paramsList?.items,
        parametersAttributes: paramsList !== undefined && hasAnyRefAttr(paramsList)
            ? { id: paramsList.id, refId: paramsList.refId, refType: paramsList.refType }
            : undefined,
        variables:            optArray(map, 'variables', 'DccFormula', i => decodeDCCVariable(i, registry)),
        codomain,
        ...readRefAttrs(map, 'DccFormula'),
    });
}
