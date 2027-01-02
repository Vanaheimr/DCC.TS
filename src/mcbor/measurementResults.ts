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
import type { DCCSoftware } from '../dcc/common.js';
import {
    DCCData,
    DCCFormulaUncertainty,
    DCCInfluenceCondition,
    DCCInformationSource,
    DCCInstrumentQuantity,
    DCCList,
    DCCMeasurand,
    DCCMeasurandSpecification,
    DCCMeasurementResult,
    DCCMeasurementResultList,
    DCCMeasuringEquipment,
    DCCMeasuringEquipmentList,
    DCCQuantity,
    DCCRelativeUncertainty,
    DCCResult,
    DCCStatementMetaData,
    DCCUncertainty,
    DCCUsedMethod,
    type DCCAttributedList,
    type DCCConformityStatus,
    type DCCDataItem,
    type DCCItemStatus,
    type DCCListItem,
    type DCCRelativeUncertaintyDeprecated,
    type DCCRelativeUncertaintyUnit,
    type DCCUncertaintyContent,
} from '../dcc/measurementResults.js';
import {
    decodeDCCByteData,
    decodeDCCContact,
    decodeDCCContactNotStrict,
    decodeDCCCustomXml,
    decodeDCCEquipmentClass,
    decodeDCCFormula,
    decodeDCCHash,
    decodeDCCIdentification,
    decodeDCCLocation,
    decodeDCCPrimitiveQuantity,
    decodeDCCRefList,
    decodeDCCRichContent,
    decodeDCCSoftware,
    decodeDCCText,
    decodePrimitiveQuantityValue,
    decodeQuantityValue,
    encodeDCCByteData,
    encodeDCCContactLike,
    encodeDCCCustomXml,
    encodeDCCEquipmentClass,
    encodeDCCFormula,
    encodeDCCHash,
    encodeDCCIdentification,
    encodeDCCLocation,
    encodeDCCPrimitiveQuantity,
    encodeDCCRefList,
    encodeDCCRichContent,
    encodeDCCSoftware,
    encodeDCCText,
    encodeQuantityValue,
} from './common.js';
import {
    decodeDSIReal,
    decodeDSIRealListXmlList,
    encodeDSIReal,
    encodeDSIRealListXmlList,
} from './dsi.js';
import {
    decodeAttributedList,
    decodeDsiDecimal,
    decodeDsiProbability,
    encodeAttributedList,
    encodeDsiDecimal,
    encodeDsiProbability,
    expectBool,
    expectMap,
    expectText,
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
// §4.4 Measurement Results & Statement Metadata
// ---------------------------------------------------------------------------

export function encodeDCCStatementMetaData(stmt: DCCStatementMetaData, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [];
    if (stmt.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(stmt.name)]);
    }
    if (stmt.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(stmt.description, registry)]);
    }
    pushOptArray(entries, 'countryCodesISO3166', stmt.countryCodesISO3166, cbor.text);
    pushOptText(entries, 'convention', stmt.convention);
    pushOptBool(entries, 'traceable', stmt.traceable);
    pushOptArray(entries, 'norms', stmt.norms, cbor.text);
    pushOptArray(entries, 'references', stmt.references, cbor.text);
    pushOptArray(entries, 'links', stmt.links, cbor.text);
    if (stmt.declaration !== undefined) {
        entries.push([cbor.text('declaration'), encodeDCCRichContent(stmt.declaration, registry)]);
    }
    pushOptBool(entries, 'valid', stmt.valid);
    pushOptArray(entries, 'validXMLList', stmt.validXMLList, cbor.bool);
    pushOptText(entries, 'date', stmt.date);
    pushOptText(entries, 'period', stmt.period);
    if (stmt.respAuthority !== undefined) {
        entries.push([cbor.text('respAuthority'), encodeDCCContactLike(stmt.respAuthority, registry)]);
    }
    pushOptText(entries, 'conformity', stmt.conformity);
    pushOptArray(entries, 'conformityXMLList', stmt.conformityXMLList, cbor.text);
    if (stmt.data !== undefined) {
        entries.push([cbor.text('data'), encodeDCCData(stmt.data, registry)]);
    }
    pushOptText(entries, 'nonSIDefinition', stmt.nonSIDefinition);
    pushOptText(entries, 'nonSIUnit', stmt.nonSIUnit);
    if (stmt.location !== undefined) {
        entries.push([cbor.text('location'), encodeDCCLocation(stmt.location, registry)]);
    }
    pushRefAttrs(entries, stmt);
    return cbor.map(entries);
}

export function decodeDCCStatementMetaData(val: CborValue, registry?: UnitRegistry): DCCStatementMetaData {
    const map   = expectMap(val, 'DccStatementMetaData');
    const nameV = map.get('name');
    const descV = map.get('description');
    const declV = map.get('declaration');
    const authV = map.get('respAuthority');
    const dataV = map.get('data');
    const locV  = map.get('location');
    const confV = optText(map, 'conformity', 'DccStatementMetaData');
    return new DCCStatementMetaData({
        name:                nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description:         descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        countryCodesISO3166: optArray(map, 'countryCodesISO3166', 'DccStatementMetaData', i => expectText(i, 'countryCodesISO3166[]')),
        convention:          optText(map, 'convention', 'DccStatementMetaData'),
        traceable:           optBool(map, 'traceable', 'DccStatementMetaData'),
        norms:               optArray(map, 'norms', 'DccStatementMetaData', i => expectText(i, 'norms[]')),
        references:          optArray(map, 'references', 'DccStatementMetaData', i => expectText(i, 'references[]')),
        links:               optArray(map, 'links', 'DccStatementMetaData', i => expectText(i, 'links[]')),
        declaration:         declV !== undefined ? decodeDCCRichContent(declV, registry) : undefined,
        valid:               optBool(map, 'valid', 'DccStatementMetaData'),
        validXMLList:        optArray(map, 'validXMLList', 'DccStatementMetaData', i => expectBool(i, 'validXMLList[]')),
        date:                optText(map, 'date', 'DccStatementMetaData'),
        period:              optText(map, 'period', 'DccStatementMetaData'),
        respAuthority:       authV !== undefined ? decodeDCCContact(authV, registry)     : undefined,
        conformity:          confV !== undefined ? (confV as DCCConformityStatus)        : undefined,
        conformityXMLList:   optArray(map, 'conformityXMLList', 'DccStatementMetaData', i => expectText(i, 'conformityXMLList[]') as DCCConformityStatus),
        data:                dataV !== undefined ? decodeDCCData(dataV, registry)        : undefined,
        nonSIDefinition:     optText(map, 'nonSIDefinition', 'DccStatementMetaData'),
        nonSIUnit:           optText(map, 'nonSIUnit', 'DccStatementMetaData'),
        location:            locV !== undefined  ? decodeDCCLocation(locV, registry)     : undefined,
        ...readRefAttrs(map, 'DccStatementMetaData'),
    });
}

export function encodeDCCInstrumentQuantity(iq: DCCInstrumentQuantity, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('value'), encodeQuantityValue(iq.value, registry)],
    ];
    if (iq.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(iq.name)]);
    }
    if (iq.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(iq.description, registry)]);
    }
    pushOptArray(entries, 'metaDataList', iq.metaDataList, m => encodeDCCStatementMetaData(m, registry));
    pushRefAttrs(entries, iq, { index: iq.index });
    return cbor.map(entries);
}

export function decodeDCCInstrumentQuantity(val: CborValue, registry?: UnitRegistry): DCCInstrumentQuantity {
    const map   = expectMap(val, 'DccInstrumentQuantity');
    const nameV = map.get('name');
    const descV = map.get('description');
    return new DCCInstrumentQuantity({
        value:        decodePrimitiveQuantityValue(reqField(map, 'value', 'DccInstrumentQuantity'), registry),
        name:         nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description:  descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        metaDataList: optArray(map, 'metaDataList', 'DccInstrumentQuantity', i => decodeDCCStatementMetaData(i, registry)),
        index:        optNonNegSafeInt(map, 'index', 'DccInstrumentQuantity'),
        ...readRefAttrs(map, 'DccInstrumentQuantity'),
    });
}

function encodeDCCInformationSource(src: DCCInformationSource): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('reference'), cbor.text(src.reference)],
    ];
    pushOptText(entries, 'referenceID', src.referenceID);
    pushOptText(entries, 'link', src.link);
    pushRefAttrs(entries, src);
    return cbor.map(entries);
}

function decodeDCCInformationSource(val: CborValue): DCCInformationSource {
    const map = expectMap(val, 'DccInformationSource');
    return new DCCInformationSource({
        reference:   reqText(map, 'reference', 'DccInformationSource'),
        referenceID: optText(map, 'referenceID', 'DccInformationSource'),
        link:        optText(map, 'link', 'DccInformationSource'),
        ...readRefAttrs(map, 'DccInformationSource'),
    });
}

function encodeDCCMeasurandSpecification(spec: DCCMeasurandSpecification, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(spec.name)],
    ];
    if (spec.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(spec.description, registry)]);
    }
    if (spec.informationSources !== undefined) {
        entries.push([
            cbor.text('informationSources'),
            encodeAttributedList(spec.informationSources.items, spec.informationSources, encodeDCCInformationSource),
        ]);
    }
    pushRefAttrs(entries, spec);
    return cbor.map(entries);
}

function decodeDCCMeasurandSpecification(val: CborValue, registry?: UnitRegistry): DCCMeasurandSpecification {
    const map   = expectMap(val, 'DccMeasurandSpecification');
    const descV = map.get('description');
    const infoV = map.get('informationSources');
    return new DCCMeasurandSpecification({
        name:               decodeDCCText(reqField(map, 'name', 'DccMeasurandSpecification')),
        description:        descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        informationSources: infoV !== undefined
            ? decodeAttributedList(infoV, 'DccMeasurandSpecification.informationSources', decodeDCCInformationSource)
            : undefined,
        ...readRefAttrs(map, 'DccMeasurandSpecification'),
    });
}

function encodeDCCMeasurand(m: DCCMeasurand, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(m.name)],
    ];
    if (m.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(m.description, registry)]);
    }
    if (m.informationSources !== undefined) {
        entries.push([
            cbor.text('informationSources'),
            encodeAttributedList(m.informationSources.items, m.informationSources, encodeDCCInformationSource),
        ]);
    }
    if (m.measurandSpecifications !== undefined) {
        entries.push([
            cbor.text('measurandSpecifications'),
            encodeAttributedList(
                m.measurandSpecifications.items,
                m.measurandSpecifications,
                s => encodeDCCMeasurandSpecification(s, registry),
            ),
        ]);
    }
    pushRefAttrs(entries, m);
    return cbor.map(entries);
}

function decodeDCCMeasurand(val: CborValue, registry?: UnitRegistry): DCCMeasurand {
    const map    = expectMap(val, 'DccMeasurand');
    const descV  = map.get('description');
    const infoV  = map.get('informationSources');
    const specsV = map.get('measurandSpecifications');
    return new DCCMeasurand({
        name:                    decodeDCCText(reqField(map, 'name', 'DccMeasurand')),
        description:             descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        informationSources:      infoV !== undefined
            ? decodeAttributedList(infoV, 'DccMeasurand.informationSources', decodeDCCInformationSource)
            : undefined,
        measurandSpecifications: specsV !== undefined
            ? decodeAttributedList(specsV, 'DccMeasurand.measurandSpecifications', i => decodeDCCMeasurandSpecification(i, registry))
            : undefined,
        ...readRefAttrs(map, 'DccMeasurand'),
    });
}

function encodeDCCUsedMethod(um: DCCUsedMethod, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(um.name)],
    ];
    if (um.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(um.description, registry)]);
    }
    pushOptArray(entries, 'norms', um.norms, cbor.text);
    pushOptArray(entries, 'references', um.references, cbor.text);
    pushOptArray(entries, 'links', um.links, cbor.text);
    pushOptArray(entries, 'usedMethodQuantities', um.usedMethodQuantities, q => encodeDCCPrimitiveQuantity(q, registry));
    pushRefAttrs(entries, um);
    return cbor.map(entries);
}

function decodeDCCUsedMethod(val: CborValue, registry?: UnitRegistry): DCCUsedMethod {
    const map   = expectMap(val, 'DccUsedMethod');
    const descV = map.get('description');
    return new DCCUsedMethod({
        name:                 decodeDCCText(reqField(map, 'name', 'DccUsedMethod')),
        description:          descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        norms:                optArray(map, 'norms', 'DccUsedMethod', i => expectText(i, 'norms[]')),
        references:           optArray(map, 'references', 'DccUsedMethod', i => expectText(i, 'references[]')),
        links:                optArray(map, 'links', 'DccUsedMethod', i => expectText(i, 'links[]')),
        usedMethodQuantities: optArray(map, 'usedMethodQuantities', 'DccUsedMethod', i => decodeDCCPrimitiveQuantity(i, registry)),
        ...readRefAttrs(map, 'DccUsedMethod'),
    });
}

function encodeDCCMeasuringEquipment(eq: DCCMeasuringEquipment, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(eq.name)],
    ];
    pushOptArray(entries, 'equipmentClasses', eq.equipmentClasses, encodeDCCEquipmentClass);
    if (eq.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(eq.description, registry)]);
    }
    if (eq.certificate !== undefined) {
        entries.push([cbor.text('certificate'), encodeDCCHash(eq.certificate, registry)]);
    }
    if (eq.manufacturer !== undefined) {
        entries.push([cbor.text('manufacturer'), encodeDCCContactLike(eq.manufacturer, registry)]);
    }
    pushOptText(entries, 'model', eq.model);
    pushOptArray(entries, 'identifications', eq.identifications, encodeDCCIdentification);
    pushOptArray(entries, 'measuringEquipmentQuantities', eq.measuringEquipmentQuantities, q => encodeDCCInstrumentQuantity(q, registry));
    pushOptArray(entries, 'installedSoftware', eq.installedSoftware, s => encodeDCCSoftware(s, registry));
    pushRefAttrs(entries, eq);
    return cbor.map(entries);
}

function decodeDCCMeasuringEquipment(val: CborValue, registry?: UnitRegistry): DCCMeasuringEquipment {
    const map   = expectMap(val, 'DccMeasuringEquipment');
    const descV = map.get('description');
    const certV = map.get('certificate');
    const mfgV  = map.get('manufacturer');
    return new DCCMeasuringEquipment({
        name:                         decodeDCCText(reqField(map, 'name', 'DccMeasuringEquipment')),
        equipmentClasses:             optArray(map, 'equipmentClasses', 'DccMeasuringEquipment', decodeDCCEquipmentClass),
        description:                  descV !== undefined ? decodeDCCRichContent(descV, registry)     : undefined,
        certificate:                  certV !== undefined ? decodeDCCHash(certV, registry)            : undefined,
        manufacturer:                 mfgV !== undefined  ? decodeDCCContactNotStrict(mfgV, registry) : undefined,
        model:                        optText(map, 'model', 'DccMeasuringEquipment'),
        identifications:              optArray(map, 'identifications', 'DccMeasuringEquipment', decodeDCCIdentification),
        measuringEquipmentQuantities: optArray(map, 'measuringEquipmentQuantities', 'DccMeasuringEquipment', i => decodeDCCInstrumentQuantity(i, registry)),
        installedSoftware:            optArray(map, 'installedSoftware', 'DccMeasuringEquipment', i => decodeDCCSoftware(i, registry)),
        ...readRefAttrs(map, 'DccMeasuringEquipment'),
    });
}

function encodeDCCMeasuringEquipmentList(list: DCCMeasuringEquipmentList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(list.items.map(i => encodeDCCMeasuringEquipment(i, registry)))],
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
    pushOptArray(entries, 'identifications', list.identifications, encodeDCCIdentification);
    return cbor.map(entries);
}

function decodeDCCMeasuringEquipmentList(val: CborValue, registry?: UnitRegistry): DCCMeasuringEquipmentList {
    const map    = expectMap(val, 'DccMeasuringEquipmentList');
    const nameV  = map.get('name');
    const descV  = map.get('description');
    const ownerV = map.get('owner');
    return new DCCMeasuringEquipmentList({
        items:            reqArray(map, 'items', 'DccMeasuringEquipmentList', i => decodeDCCMeasuringEquipment(i, registry)),
        name:             nameV !== undefined  ? decodeDCCText(nameV)                  : undefined,
        equipmentClasses: optArray(map, 'equipmentClasses', 'DccMeasuringEquipmentList', decodeDCCEquipmentClass),
        description:      descV !== undefined  ? decodeDCCRichContent(descV, registry) : undefined,
        owner:            ownerV !== undefined ? decodeDCCContact(ownerV, registry)    : undefined,
        identifications:  optArray(map, 'identifications', 'DccMeasuringEquipmentList', decodeDCCIdentification),
    });
}

function encodeDCCInfluenceCondition(cond: DCCInfluenceCondition, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(cond.name)],
    ];
    if (cond.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(cond.description, registry)]);
    }
    pushOptText(entries, 'status', cond.status);
    if (cond.certificate !== undefined) {
        entries.push([cbor.text('certificate'), encodeDCCHash(cond.certificate, registry)]);
    }
    if (cond.data !== undefined) {
        entries.push([cbor.text('data'), encodeDCCData(cond.data, registry)]);
    }
    pushRefAttrs(entries, cond);
    return cbor.map(entries);
}

function decodeDCCInfluenceCondition(val: CborValue, registry?: UnitRegistry): DCCInfluenceCondition {
    const map     = expectMap(val, 'DccInfluenceCondition');
    const descV   = map.get('description');
    const statusV = optText(map, 'status', 'DccInfluenceCondition');
    const certV   = map.get('certificate');
    const dataV   = map.get('data');
    return new DCCInfluenceCondition({
        name:        decodeDCCText(reqField(map, 'name', 'DccInfluenceCondition')),
        description: descV !== undefined   ? decodeDCCRichContent(descV, registry) : undefined,
        status:      statusV !== undefined ? (statusV as DCCItemStatus)            : undefined,
        certificate: certV !== undefined   ? decodeDCCHash(certV, registry)        : undefined,
        data:        dataV !== undefined   ? decodeDCCData(dataV, registry)        : undefined,
        ...readRefAttrs(map, 'DccInfluenceCondition'),
    });
}

function encodeDCCRelativeUncertainty(rel: DCCRelativeUncertainty): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('mode'), cbor.text(rel.mode)],
        [cbor.text('values'), cbor.array(rel.values.map(encodeDsiDecimal))],
        [cbor.text('units'), cbor.array(rel.units.map(cbor.text))],
    ];
    pushOptArray(entries, 'coverageFactors', rel.coverageFactors, encodeDsiDecimal);
    pushOptArray(entries, 'coverageProbabilities', rel.coverageProbabilities, encodeDsiProbability);
    pushOptArray(entries, 'distributions', rel.distributions, cbor.text);
    pushRefAttrs(entries, rel);
    return cbor.map(entries);
}

function decodeDCCRelativeUncertainty(val: CborValue): DCCRelativeUncertainty {
    const map   = expectMap(val, 'DccRelativeUncertainty');
    const mode  = reqText(map, 'mode', 'DccRelativeUncertainty');
    const vals  = reqArray(map, 'values', 'DccRelativeUncertainty', i => decodeDsiDecimal(i, 'values[]'));
    const units = reqArray(map, 'units', 'DccRelativeUncertainty', i => expectText(i, 'units[]') as DCCRelativeUncertaintyUnit);
    const ks    = optArray(map, 'coverageFactors', 'DccRelativeUncertainty', i => decodeDsiDecimal(i, 'coverageFactors[]'));
    const probs = optArray(map, 'coverageProbabilities', 'DccRelativeUncertainty', i => decodeDsiProbability(i, 'coverageProbabilities[]'));
    const dists = optArray(map, 'distributions', 'DccRelativeUncertainty', i => expectText(i, 'distributions[]'));
    const refs  = readRefAttrs(map, 'DccRelativeUncertainty');

    if (mode === 'single') {
        const v0 = vals[0];
        const u0 = units[0];
        if (vals.length !== 1 || units.length !== 1 || v0 === undefined || u0 === undefined) {
            throw invalidMcbor('DccRelativeUncertainty mode=single requires exactly 1 value and 1 unit.');
        }
        return new DCCRelativeUncertainty({
            mode:                'single',
            value:               v0,
            unit:                u0,
            coverageFactor:      ks?.[0],
            coverageProbability: probs?.[0],
            distribution:        dists?.[0],
            ...refs,
        });
    }
    if (mode === 'xmlList') {
        return new DCCRelativeUncertainty({
            mode:                  'xmlList',
            values:                vals,
            units,
            coverageFactors:       ks,
            coverageProbabilities: probs,
            distributions:         dists,
            ...refs,
        });
    }
    throw invalidMcbor(`Invalid DccRelativeUncertainty.mode '${mode}'.`);
}

function encodeDCCFormulaUncertainty(fu: DCCFormulaUncertainty, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('formula'), encodeDCCFormula(fu.formula, registry)],
    ];
    if (fu.coverageFactor !== undefined) {
        entries.push([cbor.text('coverageFactor'), encodeDsiDecimal(fu.coverageFactor)]);
    }
    if (fu.coverageProbability !== undefined) {
        entries.push([cbor.text('coverageProbability'), encodeDsiProbability(fu.coverageProbability)]);
    }
    pushRefAttrs(entries, fu);
    return cbor.map(entries);
}

function decodeDCCFormulaUncertainty(val: CborValue, registry?: UnitRegistry): DCCFormulaUncertainty {
    const map   = expectMap(val, 'DccFormulaUncertainty');
    const kVal  = map.get('coverageFactor');
    const pVal  = map.get('coverageProbability');
    return new DCCFormulaUncertainty({
        formula:             decodeDCCFormula(reqField(map, 'formula', 'DccFormulaUncertainty'), registry),
        coverageFactor:      kVal !== undefined ? decodeDsiDecimal(kVal, 'DccFormulaUncertainty.coverageFactor')         : undefined,
        coverageProbability: pVal !== undefined ? decodeDsiProbability(pVal, 'DccFormulaUncertainty.coverageProbability') : undefined,
        ...readRefAttrs(map, 'DccFormulaUncertainty'),
    });
}

function encodeDCCUncertainty(u: DCCUncertainty, registry?: UnitRegistry): CborMap {
    const contentVal: CborMap = u.content.kind === 'relativeUncertainty'
        ? cbor.map([
              [cbor.text('kind'), cbor.text('relativeUncertainty')],
              [cbor.text('relativeUncertainty'), encodeDCCRelativeUncertainty(u.content.relativeUncertainty)],
          ])
        : cbor.map([
              [cbor.text('kind'), cbor.text('formulaUncertainty')],
              [cbor.text('formulaUncertainty'), encodeDCCFormulaUncertainty(u.content.formulaUncertainty, registry)],
          ]);

    const entries: CborEntry[] = [
        [cbor.text('content'), contentVal],
    ];
    if (u.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(u.name)]);
    }
    if (u.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(u.description, registry)]);
    }
    pushRefAttrs(entries, u);
    return cbor.map(entries);
}

function decodeDCCUncertainty(val: CborValue, registry?: UnitRegistry): DCCUncertainty {
    const map         = expectMap(val, 'DccUncertainty');
    const contentMap  = expectMap(reqField(map, 'content', 'DccUncertainty'), 'DccUncertainty.content');
    const contentKind = reqText(contentMap, 'kind', 'DccUncertainty.content');
    let content: DCCUncertaintyContent;
    if (contentKind === 'relativeUncertainty') {
        content = {
            kind:                'relativeUncertainty',
            relativeUncertainty: decodeDCCRelativeUncertainty(reqField(contentMap, 'relativeUncertainty', 'DccUncertainty.content')),
        };
    } else if (contentKind === 'formulaUncertainty') {
        content = {
            kind:               'formulaUncertainty',
            formulaUncertainty: decodeDCCFormulaUncertainty(reqField(contentMap, 'formulaUncertainty', 'DccUncertainty.content'), registry),
        };
    } else {
        throw invalidMcbor(`Unknown DccUncertainty.content kind '${contentKind}'.`);
    }

    const nameV = map.get('name');
    const descV = map.get('description');
    return new DCCUncertainty({
        content,
        name:        nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccUncertainty'),
    });
}

function encodeDeprecatedRelativeUncertainty(dep: DCCRelativeUncertaintyDeprecated, registry?: UnitRegistry): CborMap {
    if (dep.kind === 'single') {
        return cbor.map([
            [cbor.text('kind'), cbor.text('single')],
            [cbor.text('real'), encodeDSIReal(dep.real, registry)],
        ]);
    }
    return cbor.map([
        [cbor.text('kind'), cbor.text('xmlList')],
        [cbor.text('list'), encodeDSIRealListXmlList(dep.list)],
    ]);
}

function decodeDeprecatedRelativeUncertainty(val: CborValue, registry?: UnitRegistry): DCCRelativeUncertaintyDeprecated {
    const map  = expectMap(val, 'DccRelativeUncertaintyDeprecated');
    const kind = reqText(map, 'kind', 'DccRelativeUncertaintyDeprecated');
    if (kind === 'single') {
        return Object.freeze({
            kind: 'single',
            real: decodeDSIReal(reqField(map, 'real', 'DccRelativeUncertaintyDeprecated'), registry),
        });
    }
    if (kind === 'xmlList') {
        return Object.freeze({
            kind: 'xmlList',
            list: decodeDSIRealListXmlList(reqField(map, 'list', 'DccRelativeUncertaintyDeprecated')),
        });
    }
    throw invalidMcbor(`Invalid DccRelativeUncertaintyDeprecated kind '${kind}'.`);
}

interface MeasurementContextCarrier {
    readonly measurands:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData: readonly DCCStatementMetaData[] | undefined;
}

function pushMeasurementContext(entries: CborEntry[], ctx: MeasurementContextCarrier, registry?: UnitRegistry): void {
    if (ctx.measurands !== undefined) {
        entries.push([
            cbor.text('measurands'),
            encodeAttributedList(ctx.measurands.items, ctx.measurands, m => encodeDCCMeasurand(m, registry)),
        ]);
    }
    pushOptArray(entries, 'usedMethods', ctx.usedMethods, m => encodeDCCUsedMethod(m, registry));
    pushOptArray(entries, 'usedSoftware', ctx.usedSoftware, s => encodeDCCSoftware(s, registry));
    if (ctx.measuringEquipments !== undefined) {
        entries.push([cbor.text('measuringEquipments'), encodeDCCMeasuringEquipmentList(ctx.measuringEquipments, registry)]);
    }
    pushOptArray(entries, 'influenceConditions', ctx.influenceConditions, c => encodeDCCInfluenceCondition(c, registry));
    pushOptArray(entries, 'measurementMetaData', ctx.measurementMetaData, m => encodeDCCStatementMetaData(m, registry));
}

function readMeasurementContext(
    map: ReadonlyMap<string, CborValue>,
    what: string,
    registry?: UnitRegistry,
): {
    readonly measurands?:          DCCAttributedList<DCCMeasurand> | undefined;
    readonly usedMethods?:         readonly DCCUsedMethod[] | undefined;
    readonly usedSoftware?:        readonly DCCSoftware[] | undefined;
    readonly measuringEquipments?: DCCMeasuringEquipmentList | undefined;
    readonly influenceConditions?: readonly DCCInfluenceCondition[] | undefined;
    readonly measurementMetaData?: readonly DCCStatementMetaData[] | undefined;
} {
    const measV  = map.get('measurands');
    const equipV = map.get('measuringEquipments');
    return {
        measurands:          measV !== undefined
            ? decodeAttributedList(measV, `${what}.measurands`, i => decodeDCCMeasurand(i, registry))
            : undefined,
        usedMethods:         optArray(map, 'usedMethods', what, i => decodeDCCUsedMethod(i, registry)),
        usedSoftware:        optArray(map, 'usedSoftware', what, i => decodeDCCSoftware(i, registry)),
        measuringEquipments: equipV !== undefined ? decodeDCCMeasuringEquipmentList(equipV, registry) : undefined,
        influenceConditions: optArray(map, 'influenceConditions', what, i => decodeDCCInfluenceCondition(i, registry)),
        measurementMetaData: optArray(map, 'measurementMetaData', what, i => decodeDCCStatementMetaData(i, registry)),
    };
}

function encodeDCCQuantity(qty: DCCQuantity, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('value'), encodeQuantityValue(qty.value, registry)],
    ];
    if (qty.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(qty.name)]);
    }
    if (qty.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(qty.description, registry)]);
    }
    if (qty.uncertainties !== undefined) {
        entries.push([
            cbor.text('uncertainties'),
            encodeAttributedList(qty.uncertainties.items, qty.uncertainties, u => encodeDCCUncertainty(u, registry)),
        ]);
    }
    if (qty.relativeUncertainty !== undefined) {
        entries.push([cbor.text('relativeUncertainty'), encodeDeprecatedRelativeUncertainty(qty.relativeUncertainty, registry)]);
    }
    pushMeasurementContext(entries, qty, registry);
    pushRefAttrs(entries, qty, { index: qty.index });
    return cbor.map(entries);
}

function decodeDCCQuantity(val: CborValue, registry?: UnitRegistry): DCCQuantity {
    const map    = expectMap(val, 'DccQuantity');
    const nameV  = map.get('name');
    const descV  = map.get('description');
    const uncsV  = map.get('uncertainties');
    const relUV  = map.get('relativeUncertainty');
    return new DCCQuantity({
        value:               decodeQuantityValue(reqField(map, 'value', 'DccQuantity'), registry),
        name:                nameV !== undefined ? decodeDCCText(nameV)                                : undefined,
        description:         descV !== undefined ? decodeDCCRichContent(descV, registry)               : undefined,
        uncertainties:       uncsV !== undefined
            ? decodeAttributedList(uncsV, 'DccQuantity.uncertainties', i => decodeDCCUncertainty(i, registry))
            : undefined,
        relativeUncertainty: relUV !== undefined ? decodeDeprecatedRelativeUncertainty(relUV, registry) : undefined,
        ...readMeasurementContext(map, 'DccQuantity', registry),
        index:               optNonNegSafeInt(map, 'index', 'DccQuantity'),
        ...readRefAttrs(map, 'DccQuantity'),
    });
}

function encodeDCCListItem(item: DCCListItem, registry?: UnitRegistry): CborMap {
    if (item instanceof DCCQuantity) {
        return cbor.map([
            [cbor.text('itemKind'), cbor.text('quantity')],
            [cbor.text('quantity'), encodeDCCQuantity(item, registry)],
        ]);
    }
    if (item instanceof DCCList) {
        return cbor.map([
            [cbor.text('itemKind'), cbor.text('list')],
            [cbor.text('list'), encodeDCCList(item, registry)],
        ]);
    }
    return cbor.map([
        [cbor.text('itemKind'), cbor.text('refList')],
        [cbor.text('refList'), encodeDCCRefList(item, registry)],
    ]);
}

function decodeDCCListItem(val: CborValue, registry?: UnitRegistry): DCCListItem {
    const map      = expectMap(val, 'DccListItem');
    const itemKind = reqText(map, 'itemKind', 'DccListItem');
    switch (itemKind) {
        case 'quantity':
            return decodeDCCQuantity(reqField(map, 'quantity', 'DccListItem'), registry);
        case 'list':
            return decodeDCCList(reqField(map, 'list', 'DccListItem'), registry);
        case 'refList':
            return decodeDCCRefList(reqField(map, 'refList', 'DccListItem'), registry);
        default:
            throw invalidMcbor(`Unknown DccListItem itemKind '${itemKind}'.`);
    }
}

function encodeDCCList(list: DCCList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(list.items.map(i => encodeDCCListItem(i, registry)))],
    ];
    if (list.name !== undefined) {
        entries.push([cbor.text('name'), encodeDCCText(list.name)]);
    }
    if (list.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(list.description, registry)]);
    }
    pushOptText(entries, 'dateTime', list.dateTime);
    pushOptArray(entries, 'dateTimeXMLList', list.dateTimeXMLList, cbor.text);
    pushMeasurementContext(entries, list, registry);
    if (list.uncertainties !== undefined) {
        entries.push([
            cbor.text('uncertainties'),
            encodeAttributedList(list.uncertainties.items, list.uncertainties, u => encodeDCCUncertainty(u, registry)),
        ]);
    }
    pushRefAttrs(entries, list, { listDimension: list.listDimension });
    return cbor.map(entries);
}

function decodeDCCList(val: CborValue, registry?: UnitRegistry): DCCList {
    const map   = expectMap(val, 'DccList');
    const nameV = map.get('name');
    const descV = map.get('description');
    const uncsV = map.get('uncertainties');
    return new DCCList({
        items:           reqArray(map, 'items', 'DccList', i => decodeDCCListItem(i, registry)),
        name:            nameV !== undefined ? decodeDCCText(nameV)                  : undefined,
        description:     descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        dateTime:        optText(map, 'dateTime', 'DccList'),
        dateTimeXMLList: optArray(map, 'dateTimeXMLList', 'DccList', i => expectText(i, 'dateTimeXMLList[]')),
        ...readMeasurementContext(map, 'DccList', registry),
        uncertainties:   uncsV !== undefined
            ? decodeAttributedList(uncsV, 'DccList.uncertainties', i => decodeDCCUncertainty(i, registry))
            : undefined,
        listDimension:   optNonNegSafeInt(map, 'listDimension', 'DccList'),
        ...readRefAttrs(map, 'DccList'),
    });
}

function encodeDCCDataItem(item: DCCDataItem, registry?: UnitRegistry): CborMap {
    switch (item.kind) {
        case 'text':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('text')],
                [cbor.text('text'), encodeDCCRichContent(item.text, registry)],
            ]);
        case 'formula':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('formula')],
                [cbor.text('formula'), encodeDCCFormula(item.formula, registry)],
            ]);
        case 'byteData':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('byteData')],
                [cbor.text('byteData'), encodeDCCByteData(item.byteData, registry)],
            ]);
        case 'xml':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('xml')],
                [cbor.text('xml'), encodeDCCCustomXml(item.xml)],
            ]);
        case 'quantity':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('quantity')],
                [cbor.text('quantity'), encodeDCCQuantity(item.quantity, registry)],
            ]);
        case 'list':
            return cbor.map([
                [cbor.text('itemKind'), cbor.text('list')],
                [cbor.text('list'), encodeDCCList(item.list, registry)],
            ]);
    }
}

function decodeDCCDataItem(val: CborValue, registry?: UnitRegistry): DCCDataItem {
    const map      = expectMap(val, 'DccDataItem');
    const itemKind = reqText(map, 'itemKind', 'DccDataItem');
    switch (itemKind) {
        case 'text':
            return Object.freeze({ kind: 'text', text: decodeDCCRichContent(reqField(map, 'text', 'DccDataItem'), registry) });
        case 'formula':
            return Object.freeze({ kind: 'formula', formula: decodeDCCFormula(reqField(map, 'formula', 'DccDataItem'), registry) });
        case 'byteData':
            return Object.freeze({ kind: 'byteData', byteData: decodeDCCByteData(reqField(map, 'byteData', 'DccDataItem'), registry) });
        case 'xml':
            return Object.freeze({ kind: 'xml', xml: decodeDCCCustomXml(reqField(map, 'xml', 'DccDataItem')) });
        case 'quantity':
            return Object.freeze({ kind: 'quantity', quantity: decodeDCCQuantity(reqField(map, 'quantity', 'DccDataItem'), registry) });
        case 'list':
            return Object.freeze({ kind: 'list', list: decodeDCCList(reqField(map, 'list', 'DccDataItem'), registry) });
        default:
            throw invalidMcbor(`Unknown DccDataItem itemKind '${itemKind}'.`);
    }
}

function encodeDCCData(data: DCCData, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('items'), cbor.array(data.items.map(i => encodeDCCDataItem(i, registry)))],
    ];
    if (data.uncertainties !== undefined) {
        entries.push([
            cbor.text('uncertainties'),
            encodeAttributedList(data.uncertainties.items, data.uncertainties, u => encodeDCCUncertainty(u, registry)),
        ]);
    }
    pushRefAttrs(entries, data);
    return cbor.map(entries);
}

function decodeDCCData(val: CborValue, registry?: UnitRegistry): DCCData {
    const map   = expectMap(val, 'DccData');
    const uncsV = map.get('uncertainties');
    return new DCCData({
        items:         reqArray(map, 'items', 'DccData', i => decodeDCCDataItem(i, registry)),
        uncertainties: uncsV !== undefined
            ? decodeAttributedList(uncsV, 'DccData.uncertainties', i => decodeDCCUncertainty(i, registry))
            : undefined,
        ...readRefAttrs(map, 'DccData'),
    });
}

function encodeDCCResult(res: DCCResult, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(res.name)],
        [cbor.text('data'), encodeDCCData(res.data, registry)],
    ];
    if (res.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(res.description, registry)]);
    }
    pushRefAttrs(entries, res);
    return cbor.map(entries);
}

function decodeDCCResult(val: CborValue, registry?: UnitRegistry): DCCResult {
    const map   = expectMap(val, 'DccResult');
    const descV = map.get('description');
    return new DCCResult({
        name:        decodeDCCText(reqField(map, 'name', 'DccResult')),
        data:        decodeDCCData(reqField(map, 'data', 'DccResult'), registry),
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        ...readRefAttrs(map, 'DccResult'),
    });
}

function encodeDCCMeasurementResult(mr: DCCMeasurementResult, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('name'), encodeDCCText(mr.name)],
        [cbor.text('results'), cbor.array(mr.results.map(r => encodeDCCResult(r, registry)))],
    ];
    if (mr.description !== undefined) {
        entries.push([cbor.text('description'), encodeDCCRichContent(mr.description, registry)]);
    }
    pushMeasurementContext(entries, mr, registry);
    pushRefAttrs(entries, mr);
    return cbor.map(entries);
}

function decodeDCCMeasurementResult(val: CborValue, registry?: UnitRegistry): DCCMeasurementResult {
    const map   = expectMap(val, 'DccMeasurementResult');
    const descV = map.get('description');
    return new DCCMeasurementResult({
        name:        decodeDCCText(reqField(map, 'name', 'DccMeasurementResult')),
        results:     reqArray(map, 'results', 'DccMeasurementResult', i => decodeDCCResult(i, registry)),
        description: descV !== undefined ? decodeDCCRichContent(descV, registry) : undefined,
        ...readMeasurementContext(map, 'DccMeasurementResult', registry),
        ...readRefAttrs(map, 'DccMeasurementResult'),
    });
}

export function encodeDCCMeasurementResultList(list: DCCMeasurementResultList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('measurementResults'), cbor.array(list.measurementResults.map(mr => encodeDCCMeasurementResult(mr, registry)))],
    ];
    pushMeasurementContext(entries, list, registry);
    return cbor.map(entries);
}

export function decodeDCCMeasurementResultList(val: CborValue, registry?: UnitRegistry): DCCMeasurementResultList {
    const map = expectMap(val, 'DccMeasurementResultList');
    return new DCCMeasurementResultList({
        measurementResults: reqArray(map, 'measurementResults', 'DccMeasurementResultList', i => decodeDCCMeasurementResult(i, registry)),
        ...readMeasurementContext(map, 'DccMeasurementResultList', registry),
    });
}
