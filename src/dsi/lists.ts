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
    type MetrologicalValue,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import {
    childElement,
    childElements,
    childText,
    createXmlElement,
    elementText,
    qname,
    textElement,
    type QName,
    type XmlElement,
} from '../xml/ast.js';
import { DSIComplex, type DSIComplexForm } from './complex.js';
import {
    DECIMAL_ONE,
    formatDSIDecimal,
    formatDSIDof,
    formatDSIProbability,
    isValidXsdDateTime,
    joinXmlList,
    splitXmlList,
    toDecimalNumber,
    tryParseDSIDecimalList,
    tryParseDSIDof,
    tryParseDSIProbability,
    tryParseDateTimeList,
    tryParseIntList,
    type DSIDegreesOfFreedom,
    type DSIProbability,
    type DecimalInput,
} from './number.js';
import { DSIQuantityKindPid, DSIUnitPid, type DSIPidFramework } from './pids.js';
import { DSIReal } from './real.js';
import { DSIRealInterval } from './realInterval.js';
import {
    DSICoverageIntervalMU,
    DSIDependenciesMU,
    DSIExpandedMU,
    DSIRegionMU,
    DSIStandardMU,
    assertDSIUniqueId,
    tryParseBivariateUncertaintyContainer,
    tryParseMultivariateUncertaintyContainer,
    tryParseUnivariateUncertaintyContainer,
    type DSIBivariateUncertainty,
    type DSIMultivariateUncertainty,
    type DSIUnivariateUncertainty,
} from './uncertainty.js';
import { DSIUnit, toDSIUnit, type DSIUnitInput } from './unit.js';

function pickItem<T>(list: readonly T[], index: number): T {
    const val = list.length === 1 ? list[0] : list[index];
    if (val === undefined) {
        throw new DSIError('ERR_DSI_LIST_INVALID', `Index ${String(index)} out of bounds for D-SI list of length ${String(list.length)}.`);
    }
    return val;
}

function collapseIfUniform(items: readonly string[]): readonly string[] {
    const first = items[0];
    if (items.length > 1 && first !== undefined && items.every(x => x === first)) {
        return [first];
    }
    return items;
}

function normalizeOptionalList<T>(
    source: readonly T[] | undefined,
    expectedCount: number,
    paramName: string,
    allowSingleShared = false,
): readonly T[] | undefined {
    if (source === undefined || source.length === 0) {
        return undefined;
    }
    if (source.length !== expectedCount && (!allowSingleShared || source.length !== 1)) {
        throw new DSIError(
            'ERR_DSI_LIST_INVALID',
            `D-SI list '${paramName}' must have count ${String(expectedCount)}${allowSingleShared ? ' or 1' : ''}, got ${String(source.length)}.`,
        );
    }
    return Object.freeze([...source]);
}

function tryReadQuantityKindXmlList(
    parent: XmlElement,
    expectedCount: number,
): { readonly ok: true; readonly value: readonly DSIQuantityKindPid[] | undefined } | { readonly ok: false } {
    const si   = DCCSchema.SI_NAMESPACE_URI;
    const sidf = childElement(parent, si, 'quantityTypeSIDFXMLList');
    const qudt = childElement(parent, si, 'quantityTypeQUDTXMLList');
    const el   = sidf ?? qudt;
    if (el === undefined) {
        return { ok: true, value: undefined };
    }
    const fw: DSIPidFramework = sidf !== undefined ? 'SIDF' : 'QUDT';
    const tokens              = splitXmlList(elementText(el));
    if (tokens.length !== 1 && tokens.length !== expectedCount) {
        return { ok: false };
    }
    return {
        ok:    true,
        value: Object.freeze(tokens.map(t => new DSIQuantityKindPid(fw, t))),
    };
}

function tryReadUnitPidXmlList(
    parent: XmlElement,
    baseName: string,
    expectedCount: number,
): { readonly ok: true; readonly value: readonly DSIUnitPid[] | undefined } | { readonly ok: false } {
    const si   = DCCSchema.SI_NAMESPACE_URI;
    const sidf = childElement(parent, si, `${baseName}SIDFXMLList`);
    const qudt = childElement(parent, si, `${baseName}QUDTXMLList`);
    const el   = sidf ?? qudt;
    if (el === undefined) {
        return { ok: true, value: undefined };
    }
    const fw: DSIPidFramework = sidf !== undefined ? 'SIDF' : 'QUDT';
    const tokens              = splitXmlList(elementText(el));
    if (tokens.length !== 1 && tokens.length !== expectedCount) {
        return { ok: false };
    }
    return {
        ok:    true,
        value: Object.freeze(tokens.map(t => new DSIUnitPid(fw, t))),
    };
}

// ---------------------------------------------------------------------------
// 1. DSIRealList (<si:realList>)
// ---------------------------------------------------------------------------

/** Remove inherited real-list fields only for the XML and mCBOR representations. */
export function realListRowForWire(list: DSIRealList, item: DSIReal): DSIReal {
    const sameKind = list.listQuantityKind?.equals(item.quantityKind);
    const sameUnit = list.listUnitPid?.equals(item.unitPid);
    const sameDigit = list.listSignificantDigit !== undefined && item.significantDigit === list.listSignificantDigit;
    const sameUncertainty = list.listUnivariateUncertainty !== undefined && item.uncertainty === list.listUnivariateUncertainty;
    if (!sameKind && !sameUnit && !sameDigit && !sameUncertainty) return item;
    return item.with({
        quantityKind:     sameKind ? undefined : item.quantityKind,
        unitPid:          sameUnit ? undefined : item.unitPid,
        significantDigit: sameDigit ? undefined : item.significantDigit,
        uncertainty:      sameUncertainty ? undefined : item.uncertainty,
    });
}

export interface DSIRealListOptions {
    readonly items:                      readonly DSIReal[];
    readonly label?:                     string | undefined;
    readonly dateTime?:                  string | undefined;
    readonly listQuantityKind?:          DSIQuantityKindPid | undefined;
    readonly listUnit?:                  DSIUnitInput | undefined;
    readonly listUnitPid?:               DSIUnitPid | undefined;
    readonly listSignificantDigit?:      number | undefined;
    readonly legacyDigit?: boolean | undefined;
    readonly legacyListUncertainty?: boolean | undefined;
    readonly listUnivariateUncertainty?: DSIUnivariateUncertainty | undefined;
    readonly multivariateUncertainty?:   DSIRegionMU | undefined;
}

/**
 * Represents a PTB D-SI v2.3.0 structured list of {@link DSIReal} quantities (`si:realList` / `si:realListType`).
 */
export class DSIRealList {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'realList', 'si');

    readonly kind = 'realList' as const;
    readonly items:                     readonly DSIReal[];
    readonly label:                     string | undefined;
    readonly dateTime:                  string | undefined;
    readonly listQuantityKind:          DSIQuantityKindPid | undefined;
    readonly listUnit:                  DSIUnit | undefined;
    readonly listUnitPid:               DSIUnitPid | undefined;
    readonly listSignificantDigit:      number | undefined;
    readonly legacyDigit: boolean;
    readonly legacyListUncertainty: boolean;
    readonly listUnivariateUncertainty: DSIUnivariateUncertainty | undefined;
    readonly multivariateUncertainty:   DSIRegionMU | undefined;

    constructor(options: DSIRealListOptions) {
        if (options.items.length === 0) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'A D-SI <si:realList> must contain at least one <si:real> item.');
        }
        if (options.dateTime !== undefined && !isValidXsdDateTime(options.dateTime)) {
            throw new DSIError('ERR_DSI_LIST_INVALID', `'${options.dateTime}' is not a valid XSD xs:dateTime.`);
        }
        if (options.listSignificantDigit !== undefined && !Number.isSafeInteger(options.listSignificantDigit)) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'listSignificantDigit must be an integer.');
        }

        this.items                     = Object.freeze([...options.items]);
        this.label                     = options.label;
        this.dateTime                  = options.dateTime?.trim();
        this.listQuantityKind          = options.listQuantityKind;
        this.listUnit                  = options.listUnit !== undefined ? toDSIUnit(options.listUnit) : undefined;
        this.listUnitPid               = options.listUnitPid;
        this.listSignificantDigit      = options.listSignificantDigit;
        this.legacyDigit = options.legacyDigit ?? false;
        this.legacyListUncertainty = options.legacyListUncertainty ?? false;
        this.listUnivariateUncertainty = options.listUnivariateUncertainty;
        this.multivariateUncertainty   = options.multivariateUncertainty;
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIRealList.XML_NAME;
    }

    toXml(): XmlElement {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const children: XmlElement[] = [];

        if (this.label !== undefined && this.label.length > 0) {
            children.push(textElement(si, 'label', 'si', this.label));
        }
        if (this.dateTime !== undefined) {
            children.push(textElement(si, 'dateTime', 'si', this.dateTime));
        }
        if (this.listQuantityKind !== undefined) {
            children.push(this.listQuantityKind.toXml('listQuantityType'));
        }
        if (this.listUnit !== undefined) {
            children.push(textElement(si, 'listUnit', 'si', this.listUnit.text));
        }
        if (this.listUnitPid !== undefined) {
            children.push(this.listUnitPid.toXml('listUnitPid'));
        }
        if (this.listSignificantDigit !== undefined) {
            children.push(textElement(si, this.legacyDigit ? 'listsignificantDigit' : 'listSignificantDigit', 'si', String(this.listSignificantDigit)));
        }
        if (this.listUnivariateUncertainty !== undefined) {
            children.push(this.listUnivariateUncertainty.toContainerElement(
                this.legacyListUncertainty ? 'listUnivariateUnc' : 'listMeasurementUncertaintyUnivariate'));
        }

        for (const item of this.items) {
            const includeLocalUnit = this.listUnit === undefined || !item.unit.equals(this.listUnit);
            const itemToWrite = realListRowForWire(this, item);
            children.push(itemToWrite.toXml({ includeUnit: includeLocalUnit }));
        }

        if (this.multivariateUncertainty !== undefined) {
            children.push(this.multivariateUncertainty.toContainerXml('measurementUncertaintyMultivariate'));
        }

        return createXmlElement(DSIRealList.XML_NAME, { children });
    }

    static parse(element: XmlElement): DSIRealList {
        const parsed = DSIRealList.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid D-SI v2.3.0 <si:realList> element.', element.location);
        }
        return parsed;
    }

    static tryParse(element: XmlElement): DSIRealList | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'realList') {
            return undefined;
        }

        const dtText = childText(element, si, 'dateTime');
        if (dtText !== undefined && !isValidXsdDateTime(dtText)) {
            return undefined;
        }

        const listUnitText = childText(element, si, 'listUnit');
        const listUnit     = listUnitText !== undefined && listUnitText.trim().length > 0 ? new DSIUnit(listUnitText) : undefined;
        const listQk       = DSIQuantityKindPid.tryReadFrom(element, 'listQuantityType');
        const listUpid     = DSIUnitPid.tryReadFrom(element, 'listUnitPid');

        let listSig: number | undefined;
        const sigText = childText(element, si, 'listSignificantDigit') ?? childText(element, si, 'listsignificantDigit');
        if (sigText !== undefined) {
            if (!/^[-+]?\d+$/.test(sigText.trim())) {
                return undefined;
            }
            listSig = Number.parseInt(sigText.trim(), 10);
            if (!Number.isSafeInteger(listSig)) {
                return undefined;
            }
        }

        let listUnc: DSIUnivariateUncertainty | undefined;
        const luEl = childElement(element, si, 'listMeasurementUncertaintyUnivariate') ?? childElement(element, si, 'listUnivariateUnc');
        if (luEl !== undefined) {
            listUnc = tryParseUnivariateUncertaintyContainer(luEl);
            if (listUnc === undefined) {
                return undefined;
            }
        }

        let multiUnc: DSIRegionMU | undefined;
        const muEl = childElement(element, si, 'measurementUncertaintyMultivariate') ?? DSIRegionMU.legacyContainer(element);
        if (muEl !== undefined) {
            multiUnc = DSIRegionMU.tryParseContainer(muEl);
            if (multiUnc === undefined) {
                return undefined;
            }
        }

        const realElements = childElements(element, si, 'real');
        if (realElements.length === 0) {
            return undefined;
        }

        const items: DSIReal[] = [];
        for (const realEl of realElements) {
            const parsedReal = DSIReal.tryParse(realEl, {
                listUnit,
                listUncertainty:      listUnc,
                listQuantityKind:     listQk,
                listUnitPid:          listUpid,
                listSignificantDigit: listSig,
            });
            if (parsedReal === undefined) {
                return undefined;
            }
            items.push(parsedReal);
        }

        try {
            return new DSIRealList({
                items,
                label:                     childText(element, si, 'label'),
                dateTime:                  dtText?.trim(),
                listQuantityKind:          listQk,
                listUnit,
                listUnitPid:               listUpid,
                listSignificantDigit:      listSig,
                legacyDigit:               childElement(element, si, 'listsignificantDigit') !== undefined,
                legacyListUncertainty:     luEl?.name.localName === 'listUnivariateUnc',
                listUnivariateUncertainty: listUnc,
                multivariateUncertainty:   multiUnc,
            });
        } catch {
            return undefined;
        }
    }

}

// ---------------------------------------------------------------------------
// 2. DSIRealListXmlList (<si:realListXMLList>)
// ---------------------------------------------------------------------------

export interface DSIRealListXmlListOptions {
    readonly values:                   readonly DecimalInput[];
    readonly units:                    readonly DSIUnitInput[];
    readonly uniqueIds?:               readonly string[] | undefined;
    readonly labels?:                  readonly string[] | undefined;
    readonly quantityKinds?:           readonly DSIQuantityKindPid[] | undefined;
    readonly unitPids?:                readonly DSIUnitPid[] | undefined;
    readonly significantDigits?:       readonly number[] | undefined;
    readonly dateTimes?:               readonly string[] | undefined;
    readonly univariateUncertainties?: readonly DSIUnivariateUncertainty[] | undefined;
    readonly multivariateUncertainty?: DSIMultivariateUncertainty | undefined;
}

/**
 * Represents a compact space-separated PTB D-SI v2.3.0 vector/table of real measurement quantities
 * (`si:realListXMLList` / `si:realListXMLListType`) — the primary representation for multi-point
 * calibration curves in Digital Calibration Certificates.
 */
export class DSIRealListXmlList {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'realListXMLList', 'si');

    readonly kind = 'realListXMLList' as const;
    readonly values:                  readonly DecimalNumber[];
    readonly units:                   readonly DSIUnit[];
    readonly uniqueIds:               readonly string[] | undefined;
    readonly labels:                  readonly string[] | undefined;
    readonly quantityKinds:           readonly DSIQuantityKindPid[] | undefined;
    readonly unitPids:                readonly DSIUnitPid[] | undefined;
    readonly significantDigits:       readonly number[] | undefined;
    readonly dateTimes:               readonly string[] | undefined;
    readonly univariateUncertainties: readonly DSIUnivariateUncertainty[] | undefined;
    readonly multivariateUncertainty: DSIMultivariateUncertainty | undefined;

    constructor(options: DSIRealListXmlListOptions) {
        if (options.values.length === 0) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'valueXMLList must contain at least one value.');
        }
        if (options.units.length !== 1 && options.units.length !== options.values.length) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'unitXMLList must contain either 1 shared unit or values.length units.');
        }

        const vals  = Object.freeze(options.values.map(toDecimalNumber));
        const units = Object.freeze(options.units.map(toDSIUnit));

        const uniqueIds = options.uniqueIds !== undefined
            ? normalizeOptionalList(options.uniqueIds.map(id => assertDSIUniqueId(id)), vals.length, 'uniqueIds')
            : undefined;
        const labels = normalizeOptionalList(options.labels, vals.length, 'labels');
        const qks    = normalizeOptionalList(options.quantityKinds, vals.length, 'quantityKinds', true);
        const upids  = normalizeOptionalList(options.unitPids, vals.length, 'unitPids', true);
        const sigs   = normalizeOptionalList(options.significantDigits, vals.length, 'significantDigits', true);
        const dts    = normalizeOptionalList(options.dateTimes, vals.length, 'dateTimes', true);
        const uncs   = normalizeOptionalList(options.univariateUncertainties, vals.length, 'univariateUncertainties', true);

        if (dts?.some(dt => !isValidXsdDateTime(dt)) === true) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid xs:dateTime inside dateTimeXMLList.');
        }
        if (sigs?.some(s => !Number.isSafeInteger(s)) === true) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid integer inside significantDigitXMLList.');
        }
        if (uncs !== undefined && uncs.length > 1) {
            const first = uncs[0];
            const legacy = first !== undefined && 'legacy' in first && first.legacy;
            if (uncs.some(u => u.kind !== first?.kind || ('legacy' in u && u.legacy) !== legacy)) {
                throw new DSIError(
                    'ERR_DSI_LIST_INVALID',
                    'All entries in measurementUncertaintyUnivariateXMLList must share the same uncertainty model type.',
                );
            }
        }
        if (qks !== undefined && qks.length > 1) {
            const firstFw = qks[0]?.framework;
            if (qks.some(q => q.framework !== firstFw)) {
                throw new DSIError('ERR_DSI_LIST_INVALID', 'All entries in quantityType*XMLList must share the same PID framework.');
            }
        }
        if (upids !== undefined && upids.length > 1) {
            const firstFw = upids[0]?.framework;
            if (upids.some(p => p.framework !== firstFw)) {
                throw new DSIError('ERR_DSI_LIST_INVALID', 'All entries in unitPid*XMLList must share the same PID framework.');
            }
        }

        this.values                  = vals;
        this.units                   = units;
        this.uniqueIds               = uniqueIds;
        this.labels                  = labels;
        this.quantityKinds           = qks;
        this.unitPids                = upids;
        this.significantDigits       = sigs;
        this.dateTimes               = dts;
        this.univariateUncertainties = uncs;
        this.multivariateUncertainty = options.multivariateUncertainty;
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIRealListXmlList.XML_NAME;
    }

    get count(): number {
        return this.values.length;
    }

    /**
     * Creates a compact {@link DSIRealListXmlList} from a sequence of {@link MetrologicalValue} points.
     */
    static fromMetrologicalValues(
        values: readonly MetrologicalValue[],
        options?: { readonly compactSharedUnit?: boolean | undefined },
    ): DSIRealListXmlList {
        return DSIRealListXmlList.fromReals(
            values.map(v => DSIReal.fromMetrologicalValue(v)),
            options,
        );
    }

    /**
     * Creates a compact {@link DSIRealListXmlList} from a sequence of {@link DSIReal} points.
     */
    static fromReals(
        reals: readonly DSIReal[],
        options?: { readonly compactSharedUnit?: boolean | undefined },
    ): DSIRealListXmlList {
        const firstReal = reals[0];
        if (firstReal === undefined) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'At least one DSIReal is required.');
        }

        const compactSharedUnit = options?.compactSharedUnit ?? true;
        const vals              = reals.map(r => r.value);
        const allUnits          = reals.map(r => r.unit);
        const firstUnit         = firstReal.unit;
        const units             = compactSharedUnit && allUnits.every(u => u.equals(firstUnit))
            ? [firstUnit]
            : allUnits;

        let uncertainties: readonly DSIUnivariateUncertainty[] | undefined;
        if (reals.every(r => r.uncertainty !== undefined)) {
            uncertainties = reals.map(r => r.uncertainty as DSIUnivariateUncertainty);
        }

        let qks: readonly DSIQuantityKindPid[] | undefined;
        if (reals.every(r => r.quantityKind !== undefined)) {
            const allQks = reals.map(r => r.quantityKind as DSIQuantityKindPid);
            const q0     = allQks[0];
            qks = compactSharedUnit && q0 !== undefined && allQks.every(q => q.equals(q0)) ? [q0] : allQks;
        }

        let upids: readonly DSIUnitPid[] | undefined;
        if (reals.every(r => r.unitPid !== undefined)) {
            const allPids = reals.map(r => r.unitPid as DSIUnitPid);
            const p0      = allPids[0];
            upids = compactSharedUnit && p0 !== undefined && allPids.every(p => p.equals(p0)) ? [p0] : allPids;
        }

        return new DSIRealListXmlList({
            values:                  vals,
            units,
            uniqueIds:               reals.every(r => r.uniqueId !== undefined)         ? reals.map(r => r.uniqueId as string)         : undefined,
            labels:                  reals.every(r => r.label !== undefined && !/\s/.test(r.label)) ? reals.map(r => r.label as string) : undefined,
            quantityKinds:           qks,
            unitPids:                upids,
            significantDigits:       reals.every(r => r.significantDigit !== undefined) ? reals.map(r => r.significantDigit as number) : undefined,
            dateTimes:               reals.every(r => r.dateTime !== undefined)         ? reals.map(r => r.dateTime as string)         : undefined,
            univariateUncertainties: uncertainties,
        });
    }

    /**
     * Expands this vector into {@link count} individual {@link DSIReal} items.
     */
    expandToReals(): readonly DSIReal[] {
        const list: DSIReal[] = [];
        for (let i = 0; i < this.values.length; i++) {
            list.push(new DSIReal({
                value:            pickItem(this.values, i),
                unit:             pickItem(this.units, i),
                uniqueId:         this.uniqueIds !== undefined               ? pickItem(this.uniqueIds, i)               : undefined,
                label:            this.labels !== undefined                  ? pickItem(this.labels, i)                  : undefined,
                quantityKind:     this.quantityKinds !== undefined           ? pickItem(this.quantityKinds, i)           : undefined,
                unitPid:          this.unitPids !== undefined                ? pickItem(this.unitPids, i)                : undefined,
                significantDigit: this.significantDigits !== undefined       ? pickItem(this.significantDigits, i)       : undefined,
                dateTime:         this.dateTimes !== undefined               ? pickItem(this.dateTimes, i)               : undefined,
                uncertainty:      this.univariateUncertainties !== undefined ? pickItem(this.univariateUncertainties, i) : undefined,
            }));
        }
        return Object.freeze(list);
    }

    /**
     * Attempts to project all items in this vector into `@vanaheimr/metrological-cbor` {@link MetrologicalValue} points.
     */
    tryToMetrologicalValues(options?: {
        readonly allowStandardUncertaintyFallback?: boolean | undefined;
        readonly registry?:                         UnitRegistry | undefined;
    }): readonly MetrologicalValue[] | undefined {
        const reals  = this.expandToReals();
        const result: MetrologicalValue[] = [];
        for (const r of reals) {
            const mv = r.tryToMetrologicalValue(options);
            if (mv === undefined) {
                return undefined;
            }
            result.push(mv);
        }
        return Object.freeze(result);
    }

    toMetrologicalValues(options?: {
        readonly allowStandardUncertaintyFallback?: boolean | undefined;
        readonly registry?:                         UnitRegistry | undefined;
    }): readonly MetrologicalValue[] {
        const mvs = this.tryToMetrologicalValues(options);
        if (mvs === undefined) {
            throw new DSIError('ERR_DSI_CONVERSION_FAILED', 'Unable to convert all elements of <si:realListXMLList> into MetrologicalValue instances.');
        }
        return mvs;
    }

    toXml(): XmlElement {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const children: XmlElement[] = [];

        if (this.uniqueIds !== undefined && this.uniqueIds.length > 0) {
            children.push(textElement(si, 'uniqueIDXMLList', 'si', joinXmlList(this.uniqueIds)));
        }
        if (this.labels !== undefined && this.labels.length > 0) {
            children.push(textElement(si, 'labelXMLList', 'si', joinXmlList(this.labels)));
        }
        const firstQk = this.quantityKinds?.[0];
        if (this.quantityKinds !== undefined && firstQk !== undefined) {
            children.push(textElement(si, `quantityType${firstQk.framework}XMLList`, 'si', joinXmlList(this.quantityKinds.map(q => q.pid))));
        }

        children.push(textElement(si, 'valueXMLList', 'si', joinXmlList(this.values.map(formatDSIDecimal))));
        children.push(textElement(si, 'unitXMLList', 'si', joinXmlList(this.units.map(u => u.text))));

        const firstUpid = this.unitPids?.[0];
        if (this.unitPids !== undefined && firstUpid !== undefined) {
            children.push(textElement(si, `unitPid${firstUpid.framework}XMLList`, 'si', joinXmlList(this.unitPids.map(p => p.pid))));
        }
        if (this.significantDigits !== undefined && this.significantDigits.length > 0) {
            children.push(textElement(si, 'significantDigitXMLList', 'si', joinXmlList(this.significantDigits.map(String))));
        }
        if (this.dateTimes !== undefined && this.dateTimes.length > 0) {
            children.push(textElement(si, 'dateTimeXMLList', 'si', joinXmlList(this.dateTimes)));
        }
        if (this.univariateUncertainties !== undefined && this.univariateUncertainties.length > 0) {
            children.push(serializeUnivariateUncertaintyXmlList(this.univariateUncertainties));
        }
        if (this.multivariateUncertainty !== undefined) {
            if (this.multivariateUncertainty.kind === 'regionMU') {
                children.push(this.multivariateUncertainty.toXmlListContainerXml('measurementUncertaintyMultivariateXMLList'));
            } else {
                children.push(this.multivariateUncertainty.toContainerXml('measurementUncertaintyMultivariateXMLList', 'multiDependenciesMUXMLList'));
            }
        }

        return createXmlElement(DSIRealListXmlList.XML_NAME, { children });
    }

    static parse(element: XmlElement): DSIRealListXmlList {
        const parsed = DSIRealListXmlList.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid D-SI v2.3.0 <si:realListXMLList> element.', element.location);
        }
        return parsed;
    }

    static tryParse(element: XmlElement): DSIRealListXmlList | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'realListXMLList') {
            return undefined;
        }

        const vals = tryParseDSIDecimalList(childText(element, si, 'valueXMLList'));
        if (vals === undefined) {
            return undefined;
        }

        const unitTokens = splitXmlList(childText(element, si, 'unitXMLList'));
        if (unitTokens.length !== 1 && unitTokens.length !== vals.length) {
            return undefined;
        }

        let uniqueIds: string[] | undefined;
        if (childElement(element, si, 'uniqueIDXMLList') !== undefined) {
            uniqueIds = splitXmlList(childText(element, si, 'uniqueIDXMLList'));
            if (uniqueIds.length !== vals.length) {
                return undefined;
            }
        }

        let labels: string[] | undefined;
        if (childElement(element, si, 'labelXMLList') !== undefined) {
            labels = splitXmlList(childText(element, si, 'labelXMLList'));
            if (labels.length !== vals.length) {
                return undefined;
            }
        }

        const qkRes   = tryReadQuantityKindXmlList(element, vals.length);
        const upidRes = tryReadUnitPidXmlList(element, 'unitPid', vals.length);
        if (!qkRes.ok || !upidRes.ok) {
            return undefined;
        }

        let sigDigits: number[] | undefined;
        if (childElement(element, si, 'significantDigitXMLList') !== undefined) {
            sigDigits = tryParseIntList(childText(element, si, 'significantDigitXMLList'));
            if (sigDigits === undefined || (sigDigits.length !== 1 && sigDigits.length !== vals.length)) {
                return undefined;
            }
        }

        let dts: string[] | undefined;
        if (childElement(element, si, 'dateTimeXMLList') !== undefined) {
            dts = tryParseDateTimeList(childText(element, si, 'dateTimeXMLList'));
            if (dts === undefined || (dts.length !== 1 && dts.length !== vals.length)) {
                return undefined;
            }
        }

        let univUncs: readonly DSIUnivariateUncertainty[] | undefined;
        const choices = childElements(element, si).filter(e =>
            e.name.localName === 'measurementUncertaintyUnivariateXMLList' ||
            e.name.localName === 'expandedUncXMLList' || e.name.localName === 'coverageIntervalXMLList');
        if (choices.length > 1) {
            return undefined;
        }
        const uEl = choices[0];
        if (uEl !== undefined) {
            univUncs = tryParseUnivariateUncertaintyXmlList(uEl, vals.length);
            if (univUncs === undefined) {
                return undefined;
            }
        }

        let multiUnc: DSIMultivariateUncertainty | undefined;
        const mEl = childElement(element, si, 'measurementUncertaintyMultivariateXMLList') ?? DSIRegionMU.legacyContainer(element);
        if (mEl !== undefined) {
            multiUnc = mEl === element ? DSIRegionMU.tryParseContainer(mEl) : tryParseMultivariateUncertaintyContainer(mEl, true);
            if (multiUnc === undefined) {
                return undefined;
            }
        }

        try {
            return new DSIRealListXmlList({
                values:                  vals,
                units:                   unitTokens.map(u => new DSIUnit(u)),
                uniqueIds,
                labels,
                quantityKinds:           qkRes.value,
                unitPids:                upidRes.value,
                significantDigits:       sigDigits,
                dateTimes:               dts,
                univariateUncertainties: univUncs,
                multivariateUncertainty: multiUnc,
            });
        } catch {
            return undefined;
        }
    }

}

function appendUncertaintyColumns(
    children: XmlElement[],
    items: readonly (DSIExpandedMU | DSIStandardMU | DSICoverageIntervalMU)[],
): void {
    const si = DCCSchema.SI_NAMESPACE_URI;
    if (items.every(x => x.distribution !== undefined && x.distribution.trim().length > 0)) {
        children.push(textElement(si, 'distributionXMLList', 'si', joinXmlList(collapseIfUniform(items.map(x => (x.distribution ?? '').trim())))));
    }
    if (items.every(x => x.distributionParameter1 !== undefined)) {
        children.push(textElement(si, 'distrParameter1XMLList', 'si', joinXmlList(collapseIfUniform(items.map(x => formatDSIDecimal(x.distributionParameter1 as DecimalNumber))))));
    }
    if (items.every(x => x.distributionParameter2 !== undefined)) {
        children.push(textElement(si, 'distrParameter2XMLList', 'si', joinXmlList(collapseIfUniform(items.map(x => formatDSIDecimal(x.distributionParameter2 as DecimalNumber))))));
    }
    if (items.every(x => x.degreesOfFreedom !== undefined)) {
        children.push(textElement(si, 'degreesOfFreedomXMLList', 'si', joinXmlList(collapseIfUniform(items.map(x => formatDSIDof(x.degreesOfFreedom as DSIDegreesOfFreedom))))));
    }
}

function serializeUnivariateUncertaintyXmlList(list: readonly DSIUnivariateUncertainty[]): XmlElement {
    const si    = DCCSchema.SI_NAMESPACE_URI;
    const first = list[0];
    if (first === undefined) {
        throw new DSIError('ERR_DSI_LIST_INVALID', 'Empty uncertainty XMLList.');
    }

    switch (first.kind) {
        case 'expandedMU': {
            const items = list as readonly DSIExpandedMU[];
            const children: XmlElement[] = [
                textElement(si, first.legacy ? 'uncertaintyXMLList' : 'valueExpandedMUXMLList', 'si', joinXmlList(items.map(x => formatDSIDecimal(x.valueExpandedMU)))),
                textElement(si, 'coverageFactorXMLList', 'si', joinXmlList(collapseIfUniform(items.map(x => formatDSIDecimal(x.coverageFactor))))),
                textElement(si, 'coverageProbabilityXMLList', 'si', joinXmlList(collapseIfUniform(items.map(x => formatDSIProbability(x.coverageProbability))))),
            ];
            appendUncertaintyColumns(children, items);
            if (first.legacy) {
                return createXmlElement(qname(si, 'expandedUncXMLList', 'si'), { children });
            }
            return createXmlElement(qname(si, 'measurementUncertaintyUnivariateXMLList', 'si'), {
                children: [createXmlElement(qname(si, 'expandedMUXMLList', 'si'), { children })],
            });
        }

        case 'standardMU': {
            const items = list as readonly DSIStandardMU[];
            const children: XmlElement[] = [
                textElement(si, 'valueStandardMUXMLList', 'si', joinXmlList(items.map(x => formatDSIDecimal(x.valueStandardMU)))),
            ];
            appendUncertaintyColumns(children, items);
            return createXmlElement(qname(si, 'measurementUncertaintyUnivariateXMLList', 'si'), {
                children: [createXmlElement(qname(si, 'standardMUXMLList', 'si'), { children })],
            });
        }

        case 'coverageIntervalMU': {
            const items = list as readonly DSICoverageIntervalMU[];
            const children: XmlElement[] = [
                textElement(si, first.legacy ? 'standardUncXMLList' : 'valueStandardMUXMLList', 'si', joinXmlList(items.map(x => formatDSIDecimal(x.valueStandardMU)))),
                textElement(si, 'intervalMinXMLList', 'si', joinXmlList(items.map(x => formatDSIDecimal(x.intervalMin)))),
                textElement(si, 'intervalMaxXMLList', 'si', joinXmlList(items.map(x => formatDSIDecimal(x.intervalMax)))),
                textElement(si, 'coverageProbabilityXMLList', 'si', joinXmlList(collapseIfUniform(items.map(x => formatDSIProbability(x.coverageProbability))))),
            ];
            appendUncertaintyColumns(children, items);
            if (first.legacy) {
                return createXmlElement(qname(si, 'coverageIntervalXMLList', 'si'), { children });
            }
            return createXmlElement(qname(si, 'measurementUncertaintyUnivariateXMLList', 'si'), {
                children: [createXmlElement(qname(si, 'coverageIntervalMUXMLList', 'si'), { children })],
            });
        }

        case 'dependenciesMU': {
            const items = list as readonly DSIDependenciesMU[];
            return createXmlElement(qname(si, 'measurementUncertaintyUnivariateXMLList', 'si'), {
                children: [
                    createXmlElement(qname(si, 'dependenciesMUXMLList', 'si'), {
                        children: items.map(x => x.toChoiceElement()),
                    }),
                ],
            });
        }
    }
}

function tryParseUnivariateUncertaintyXmlList(
    container: XmlElement,
    expectedCount: number,
): readonly DSIUnivariateUncertainty[] | undefined {
    const si = DCCSchema.SI_NAMESPACE_URI;

    const legacy = container.name.localName !== 'measurementUncertaintyUnivariateXMLList';
    const choices = legacy ? [container] : childElements(container);
    const choice = choices[0];
    if (choices.length !== 1 || choice?.name.namespaceUri !== si) {
        return undefined;
    }

    const expanded = choice.name.localName === (legacy ? 'expandedUncXMLList' : 'expandedMUXMLList');
    const interval = choice.name.localName === (legacy ? 'coverageIntervalXMLList' : 'coverageIntervalMUXMLList');
    if (expanded || interval || choice.name.localName === 'standardMUXMLList') {
        // A shared magnitude does not imply shared bounds, distribution or other parameters.
        let count = 1;
        const validLength = (length: number): boolean => {
            if (length === expectedCount) {
                count = expectedCount;
            }
            return length === 1 || length === expectedCount;
        };
        const decimals = (name: string): DecimalNumber[] | undefined => {
            const values = tryParseDSIDecimalList(childText(choice, si, name));
            return values !== undefined && validLength(values.length) ? values : undefined;
        };

        const magnitude = expanded ? (legacy ? 'uncertaintyXMLList' : 'valueExpandedMUXMLList')
                                   : (legacy ? 'standardUncXMLList' : 'valueStandardMUXMLList');
        const values = decimals(magnitude);
        const factors = expanded ? decimals('coverageFactorXMLList') : [];
        const mins = interval ? decimals('intervalMinXMLList') : [];
        const maxs = interval ? decimals('intervalMaxXMLList') : [];
        if (values === undefined || values.some(isNegative) || mins === undefined || maxs === undefined ||
            factors === undefined || factors.some(k => compareDecimal(k, DECIMAL_ONE) < 0)) {
            return undefined;
        }

        const probabilities: DSIProbability[] = [];
        if (expanded || interval) {
            const tokens = splitXmlList(childText(choice, si, 'coverageProbabilityXMLList'));
            if (!validLength(tokens.length)) {
                return undefined;
            }
            for (const token of tokens) {
                const probability = tryParseDSIProbability(token);
                if (probability === undefined) {
                    return undefined;
                }
                probabilities.push(probability);
            }
        }

        const distribution = childText(choice, si, 'distributionXMLList');
        const names = splitXmlList(distribution);
        if (distribution !== undefined && !validLength(names.length)) {
            return undefined;
        }
        const p1 = childElement(choice, si, 'distrParameter1XMLList') === undefined ? [] : decimals('distrParameter1XMLList');
        const p2 = childElement(choice, si, 'distrParameter2XMLList') === undefined ? [] : decimals('distrParameter2XMLList');
        if (p1 === undefined || p2 === undefined || (legacy && (p1.length > 0 || p2.length > 0))) {
            return undefined;
        }

        const dofs: DSIDegreesOfFreedom[] = [];
        const degrees = childText(choice, si, 'degreesOfFreedomXMLList');
        if (degrees !== undefined) {
            const tokens = splitXmlList(degrees);
            if (legacy || !validLength(tokens.length)) {
                return undefined;
            }
            for (const token of tokens) {
                const dof = tryParseDSIDof(token);
                if (!dof.ok || dof.value === undefined ||
                    (typeof dof.value !== 'string' && compareDecimal(dof.value, DECIMAL_ONE) < 0)) {
                    return undefined;
                }
                dofs.push(dof.value);
            }
        }

        const list: DSIUnivariateUncertainty[] = [];
        for (let i = 0; i < count; i++) {
            const value = pickItem(values, i);
            const common = {
                distribution: names.length > 0 ? pickItem(names, i) : undefined,
                distributionParameter1: p1.length > 0 ? pickItem(p1, i) : undefined,
                distributionParameter2: p2.length > 0 ? pickItem(p2, i) : undefined,
                degreesOfFreedom: dofs.length > 0 ? pickItem(dofs, i) : undefined,
            };
            if (expanded) {
                list.push(new DSIExpandedMU({
                    ...common, legacy, valueExpandedMU: value,
                    coverageFactor: pickItem(factors, i),
                    coverageProbability: pickItem(probabilities, i),
                }));
            } else if (interval) {
                list.push(new DSICoverageIntervalMU({
                    ...common, legacy, valueStandardMU: value,
                    intervalMin: pickItem(mins, i),
                    intervalMax: pickItem(maxs, i),
                    coverageProbability: pickItem(probabilities, i),
                }));
            } else {
                list.push(new DSIStandardMU({ ...common, valueStandardMU: value }));
            }
        }
        return Object.freeze(list);
    }

    const depList = childElement(container, si, 'dependenciesMUXMLList');
    if (depList !== undefined) {
        const depEls = childElements(depList, si, 'dependenciesMU');
        if (depEls.length !== 1 && depEls.length !== expectedCount) {
            return undefined;
        }
        const list: DSIDependenciesMU[] = [];
        for (const depEl of depEls) {
            const parsedDep = DSIDependenciesMU.tryParse(depEl);
            if (parsedDep === undefined) {
                return undefined;
            }
            list.push(parsedDep);
        }
        return Object.freeze(list);
    }

    return undefined;
}

// ---------------------------------------------------------------------------
// 3. DSIRealIntervalXmlList (<si:realIntervalXMLList>)
// ---------------------------------------------------------------------------

export interface DSIRealIntervalXmlListOptions {
    readonly lowerBounds:           readonly DecimalInput[];
    readonly upperBounds:           readonly DecimalInput[];
    readonly units:                 readonly DSIUnitInput[];
    readonly lowerBoundsInclusive?: boolean | undefined;
    readonly upperBoundsInclusive?: boolean | undefined;
    readonly labels?:               readonly string[] | undefined;
    readonly unitPids?:             readonly DSIUnitPid[] | undefined;
    readonly quantityKinds?:        readonly DSIQuantityKindPid[] | undefined;
    readonly dateTimes?:            readonly string[] | undefined;
}

/**
 * Represents a space-separated PTB D-SI v2.3.0 list of real intervals (`si:realIntervalXMLList`).
 */
export class DSIRealIntervalXmlList {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'realIntervalXMLList', 'si');

    readonly kind = 'realIntervalXMLList' as const;
    readonly lowerBounds:          readonly DecimalNumber[];
    readonly upperBounds:          readonly DecimalNumber[];
    readonly units:                readonly DSIUnit[];
    readonly lowerBoundsInclusive: boolean;
    readonly upperBoundsInclusive: boolean;
    readonly labels:               readonly string[] | undefined;
    readonly unitPids:             readonly DSIUnitPid[] | undefined;
    readonly quantityKinds:        readonly DSIQuantityKindPid[] | undefined;
    readonly dateTimes:            readonly string[] | undefined;

    constructor(options: DSIRealIntervalXmlListOptions) {
        if (options.lowerBounds.length === 0 || options.lowerBounds.length !== options.upperBounds.length) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'lowerBounds and upperBounds must be non-empty and have matching counts.');
        }
        if (options.units.length !== 1 && options.units.length !== options.lowerBounds.length) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'units must contain 1 shared unit or lowerBounds.length units.');
        }

        const lowers = Object.freeze(options.lowerBounds.map(toDecimalNumber));
        const uppers = Object.freeze(options.upperBounds.map(toDecimalNumber));
        const units  = Object.freeze(options.units.map(toDSIUnit));
        const dts    = normalizeOptionalList(options.dateTimes, lowers.length, 'dateTimes', true);
        if (dts?.some(dt => !isValidXsdDateTime(dt)) === true) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid xs:dateTime inside dateTimeXMLList.');
        }

        this.lowerBounds          = lowers;
        this.upperBounds          = uppers;
        this.units                = units;
        this.lowerBoundsInclusive = options.lowerBoundsInclusive ?? true;
        this.upperBoundsInclusive = options.upperBoundsInclusive ?? true;
        this.labels               = normalizeOptionalList(options.labels, lowers.length, 'labels');
        this.unitPids             = normalizeOptionalList(options.unitPids, lowers.length, 'unitPids', true);
        this.quantityKinds        = normalizeOptionalList(options.quantityKinds, lowers.length, 'quantityKinds', true);
        this.dateTimes            = dts;
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIRealIntervalXmlList.XML_NAME;
    }

    expandToIntervals(): readonly DSIRealInterval[] {
        const out: DSIRealInterval[] = [];
        for (let i = 0; i < this.lowerBounds.length; i++) {
            out.push(new DSIRealInterval({
                lowerBound:          pickItem(this.lowerBounds, i),
                upperBound:          pickItem(this.upperBounds, i),
                unit:                pickItem(this.units, i),
                lowerBoundInclusive: this.lowerBoundsInclusive,
                upperBoundInclusive: this.upperBoundsInclusive,
                label:               this.labels !== undefined        ? pickItem(this.labels, i)        : undefined,
                unitPid:             this.unitPids !== undefined      ? pickItem(this.unitPids, i)      : undefined,
                quantityKind:        this.quantityKinds !== undefined ? pickItem(this.quantityKinds, i) : undefined,
                dateTime:            this.dateTimes !== undefined     ? pickItem(this.dateTimes, i)     : undefined,
            }));
        }
        return Object.freeze(out);
    }

    toXml(): XmlElement {
        const si      = DCCSchema.SI_NAMESPACE_URI;
        const minName = this.lowerBoundsInclusive ? 'valueLowerBoundIncludedXMLList' : 'valueLowerBoundExcludedXMLList';
        const maxName = this.upperBoundsInclusive ? 'valueUpperBoundIncludedXMLList' : 'valueUpperBoundExcludedXMLList';
        const children: XmlElement[] = [];

        if (this.labels !== undefined && this.labels.length > 0) {
            children.push(textElement(si, 'labelXMLList', 'si', joinXmlList(this.labels)));
        }
        children.push(textElement(si, minName, 'si', joinXmlList(this.lowerBounds.map(formatDSIDecimal))));
        children.push(textElement(si, maxName, 'si', joinXmlList(this.upperBounds.map(formatDSIDecimal))));
        children.push(textElement(si, 'unitXMLList', 'si', joinXmlList(this.units.map(u => u.text))));

        const firstUpid = this.unitPids?.[0];
        if (this.unitPids !== undefined && firstUpid !== undefined) {
            children.push(textElement(si, `unitPid${firstUpid.framework}XMLList`, 'si', joinXmlList(this.unitPids.map(p => p.pid))));
        }
        const firstQk = this.quantityKinds?.[0];
        if (this.quantityKinds !== undefined && firstQk !== undefined) {
            children.push(textElement(si, `quantityType${firstQk.framework}XMLList`, 'si', joinXmlList(this.quantityKinds.map(q => q.pid))));
        }
        if (this.dateTimes !== undefined && this.dateTimes.length > 0) {
            children.push(textElement(si, 'dateTimeXMLList', 'si', joinXmlList(this.dateTimes)));
        }

        return createXmlElement(DSIRealIntervalXmlList.XML_NAME, { children });
    }

    static parse(element: XmlElement): DSIRealIntervalXmlList {
        const parsed = DSIRealIntervalXmlList.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid D-SI v2.3.0 <si:realIntervalXMLList> element.', element.location);
        }
        return parsed;
    }

    static tryParse(element: XmlElement): DSIRealIntervalXmlList | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'realIntervalXMLList') {
            return undefined;
        }

        const minInc = childElement(element, si, 'valueLowerBoundIncludedXMLList');
        const minExc = childElement(element, si, 'valueLowerBoundExcludedXMLList');
        const maxInc = childElement(element, si, 'valueUpperBoundIncludedXMLList');
        const maxExc = childElement(element, si, 'valueUpperBoundExcludedXMLList');
        const minEl  = minInc ?? minExc;
        const maxEl  = maxInc ?? maxExc;

        if (minEl === undefined || maxEl === undefined) {
            return undefined;
        }
        const lowers = tryParseDSIDecimalList(elementText(minEl));
        const uppers = tryParseDSIDecimalList(elementText(maxEl));
        if (lowers === undefined || lowers.length !== uppers?.length) {
            return undefined;
        }

        const unitTokens = splitXmlList(childText(element, si, 'unitXMLList'));
        if (unitTokens.length !== 1 && unitTokens.length !== lowers.length) {
            return undefined;
        }

        const upidRes = tryReadUnitPidXmlList(element, 'unitPid', lowers.length);
        const qkRes   = tryReadQuantityKindXmlList(element, lowers.length);
        if (!upidRes.ok || !qkRes.ok) {
            return undefined;
        }

        let labels: string[] | undefined;
        if (childElement(element, si, 'labelXMLList') !== undefined) {
            labels = splitXmlList(childText(element, si, 'labelXMLList'));
            if (labels.length !== lowers.length) {
                return undefined;
            }
        }

        let dts: string[] | undefined;
        if (childElement(element, si, 'dateTimeXMLList') !== undefined) {
            dts = tryParseDateTimeList(childText(element, si, 'dateTimeXMLList'));
            if (dts === undefined || (dts.length !== 1 && dts.length !== lowers.length)) {
                return undefined;
            }
        }

        try {
            return new DSIRealIntervalXmlList({
                lowerBounds:          lowers,
                upperBounds:          uppers,
                units:                unitTokens.map(u => new DSIUnit(u)),
                lowerBoundsInclusive: minInc !== undefined,
                upperBoundsInclusive: maxInc !== undefined,
                labels,
                unitPids:             upidRes.value,
                quantityKinds:        qkRes.value,
                dateTimes:            dts,
            });
        } catch {
            return undefined;
        }
    }

}

// ---------------------------------------------------------------------------
// 4. DSIComplexList (<si:complexList>)
// ---------------------------------------------------------------------------

export interface DSIComplexListOptions {
    readonly items:                     readonly DSIComplex[];
    readonly label?:                    string | undefined;
    readonly dateTime?:                 string | undefined;
    readonly listQuantityKind?:         DSIQuantityKindPid | undefined;
    readonly listUnit?:                 DSIUnitInput | undefined;
    readonly listUnitPhase?:            DSIUnitInput | undefined;
    readonly listUnitPid?:              DSIUnitPid | undefined;
    readonly listUnitPhasePid?:         DSIUnitPid | undefined;
    readonly emptyListBivariateUnc?: boolean | undefined;
    readonly listBivariateUncertainty?: DSIBivariateUncertainty | undefined;
    readonly multivariateUncertainty?:  DSIRegionMU | undefined;
}

/**
 * Represents a structured PTB D-SI v2.3.0 list of {@link DSIComplex} quantities (`si:complexList`).
 */
export class DSIComplexList {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'complexList', 'si');

    readonly kind = 'complexList' as const;
    readonly items:                    readonly DSIComplex[];
    readonly label:                    string | undefined;
    readonly dateTime:                 string | undefined;
    readonly listQuantityKind:         DSIQuantityKindPid | undefined;
    readonly listUnit:                 DSIUnit | undefined;
    readonly listUnitPhase:            DSIUnit | undefined;
    readonly listUnitPid:              DSIUnitPid | undefined;
    readonly listUnitPhasePid:         DSIUnitPid | undefined;
    readonly emptyListBivariateUnc: boolean;
    readonly listBivariateUncertainty: DSIBivariateUncertainty | undefined;
    readonly multivariateUncertainty:  DSIRegionMU | undefined;

    constructor(options: DSIComplexListOptions) {
        if (options.items.length === 0) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'A <si:complexList> must contain at least one <si:complex> element.');
        }
        if (options.dateTime !== undefined && !isValidXsdDateTime(options.dateTime)) {
            throw new DSIError('ERR_DSI_LIST_INVALID', `'${options.dateTime}' is not a valid XSD xs:dateTime.`);
        }

        this.items                    = Object.freeze([...options.items]);
        this.label                    = options.label;
        this.dateTime                 = options.dateTime?.trim();
        this.listQuantityKind         = options.listQuantityKind;
        this.listUnit                 = options.listUnit !== undefined      ? toDSIUnit(options.listUnit)      : undefined;
        this.listUnitPhase            = options.listUnitPhase !== undefined ? toDSIUnit(options.listUnitPhase) : undefined;
        this.listUnitPid              = options.listUnitPid;
        this.listUnitPhasePid         = options.listUnitPhasePid;
        this.emptyListBivariateUnc    = options.emptyListBivariateUnc ?? false;
        this.listBivariateUncertainty = options.listBivariateUncertainty;
        this.multivariateUncertainty  = options.multivariateUncertainty;
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIComplexList.XML_NAME;
    }

    toXml(): XmlElement {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const children: XmlElement[] = [];

        if (this.label !== undefined && this.label.length > 0) {
            children.push(textElement(si, 'label', 'si', this.label));
        }
        if (this.dateTime !== undefined) {
            children.push(textElement(si, 'dateTime', 'si', this.dateTime));
        }
        if (this.listQuantityKind !== undefined) {
            children.push(this.listQuantityKind.toXml('listQuantityType'));
        }
        if (this.listUnit !== undefined) {
            children.push(textElement(si, 'listUnit', 'si', this.listUnit.text));
        }
        if (this.listUnitPhase !== undefined) {
            children.push(textElement(si, 'listUnitPhase', 'si', this.listUnitPhase.text));
        }
        if (this.listUnitPid !== undefined) {
            children.push(this.listUnitPid.toXml('listUnitPid'));
        }
        if (this.listUnitPhasePid !== undefined) {
            children.push(this.listUnitPhasePid.toXml('listUnitPhPid'));
        }
        if (this.emptyListBivariateUnc) {
            children.push(createXmlElement(qname(si, 'listBivariateUnc', 'si'), { children: [] }));
        } else if (this.listBivariateUncertainty !== undefined) {
            if (this.listBivariateUncertainty.kind === 'regionMU') {
                children.push(this.listBivariateUncertainty.toContainerXml('listMeasurementUncertaintyBivariate'));
            } else {
                children.push(this.listBivariateUncertainty.toContainerXml('listMeasurementUncertaintyBivariate', 'bivariateDependenciesMU'));
            }
        }

        for (const item of this.items) {
            const canOmitUnits = this.listUnit !== undefined && item.unit.equals(this.listUnit) &&
                (item.form === 'cartesian' || (this.listUnitPhase !== undefined && item.unitPhase?.equals(this.listUnitPhase) === true));
            children.push(item.toXml({
                includeUnits: !canOmitUnits,
                includeUncertainty: item.bivariateUncertainty !== this.listBivariateUncertainty,
            }));
        }

        if (this.multivariateUncertainty !== undefined) {
            children.push(this.multivariateUncertainty.toContainerXml('measurementUncertaintyMultivariate'));
        }

        return createXmlElement(DSIComplexList.XML_NAME, { children });
    }

    static parse(element: XmlElement): DSIComplexList {
        const parsed = DSIComplexList.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid D-SI v2.3.0 <si:complexList> element.', element.location);
        }
        return parsed;
    }

    static tryParse(element: XmlElement): DSIComplexList | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'complexList') {
            return undefined;
        }

        const dtText = childText(element, si, 'dateTime');
        if (dtText !== undefined && !isValidXsdDateTime(dtText)) {
            return undefined;
        }

        const listUnitText      = childText(element, si, 'listUnit');
        const listUnitPhaseText = childText(element, si, 'listUnitPhase');
        const listUnit          = listUnitText !== undefined && listUnitText.trim().length > 0           ? new DSIUnit(listUnitText)      : undefined;
        const listUnitPhase     = listUnitPhaseText !== undefined && listUnitPhaseText.trim().length > 0 ? new DSIUnit(listUnitPhaseText) : undefined;

        let listBiv: DSIBivariateUncertainty | undefined;
        const lbEl = childElement(element, si, 'listMeasurementUncertaintyBivariate') ?? childElement(element, si, 'listBivariateUnc');
        const emptyListBivariateUnc = lbEl?.name.localName === 'listBivariateUnc' && childElements(lbEl).length === 0;
        if (lbEl !== undefined && !emptyListBivariateUnc) {
            listBiv = tryParseBivariateUncertaintyContainer(lbEl, false);
            if (listBiv === undefined) {
                return undefined;
            }
        }

        let multiUnc: DSIRegionMU | undefined;
        const mEl = childElement(element, si, 'measurementUncertaintyMultivariate') ?? DSIRegionMU.legacyContainer(element);
        if (mEl !== undefined) {
            multiUnc = DSIRegionMU.tryParseContainer(mEl);
            if (multiUnc === undefined) {
                return undefined;
            }
        }

        const complexEls = childElements(element, si, 'complex');
        if (complexEls.length === 0) {
            return undefined;
        }

        const items: DSIComplex[] = [];
        for (const cEl of complexEls) {
            const parsedComplex = DSIComplex.tryParse(cEl, {
                listUnit,
                listUnitPhase,
                listBivariateUnc: listBiv,
            });
            if (parsedComplex === undefined) {
                return undefined;
            }
            items.push(parsedComplex);
        }

        try {
            return new DSIComplexList({
                items,
                label:                    childText(element, si, 'label'),
                dateTime:                 dtText?.trim(),
                listQuantityKind:         DSIQuantityKindPid.tryReadFrom(element, 'listQuantityType'),
                listUnit,
                listUnitPhase,
                listUnitPid:              DSIUnitPid.tryReadFrom(element, 'listUnitPid'),
                listUnitPhasePid:         DSIUnitPid.tryReadFrom(element, 'listUnitPhPid'),
                emptyListBivariateUnc,
                listBivariateUncertainty: listBiv,
                multivariateUncertainty:  multiUnc,
            });
        } catch {
            return undefined;
        }
    }

}

// ---------------------------------------------------------------------------
// 5. DSIComplexListXmlList (<si:complexListXMLList>)
// ---------------------------------------------------------------------------

export interface DSIComplexListXmlListCartesianOptions {
    readonly realValues:              readonly DecimalInput[];
    readonly imagValues:              readonly DecimalInput[];
    readonly units:                   readonly DSIUnitInput[];
    readonly labels?:                 readonly string[] | undefined;
    readonly quantityKinds?:          readonly DSIQuantityKindPid[] | undefined;
    readonly unitPids?:               readonly DSIUnitPid[] | undefined;
    readonly dateTimes?:              readonly string[] | undefined;
    readonly bivariateUncertainty?:   DSIBivariateUncertainty | undefined;
    readonly multivariateUncertainty?: DSIMultivariateUncertainty | undefined;
}

export interface DSIComplexListXmlListPolarOptions {
    readonly magnitudes:              readonly DecimalInput[];
    readonly phases:                  readonly DecimalInput[];
    readonly units:                   readonly DSIUnitInput[];
    readonly phaseUnits:              readonly DSIUnitInput[];
    readonly labels?:                 readonly string[] | undefined;
    readonly quantityKinds?:          readonly DSIQuantityKindPid[] | undefined;
    readonly unitPids?:               readonly DSIUnitPid[] | undefined;
    readonly phaseUnitPids?:          readonly DSIUnitPid[] | undefined;
    readonly dateTimes?:              readonly string[] | undefined;
    readonly bivariateUncertainty?:   DSIBivariateUncertainty | undefined;
    readonly multivariateUncertainty?: DSIMultivariateUncertainty | undefined;
}

/**
 * Represents a space-separated PTB D-SI v2.3.0 vector of complex quantities (`si:complexListXMLList`).
 */
export class DSIComplexListXmlList {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'complexListXMLList', 'si');

    readonly kind = 'complexListXMLList' as const;
    readonly form:                    DSIComplexForm;
    readonly firstComponents:         readonly DecimalNumber[];
    readonly secondComponents:        readonly DecimalNumber[];
    readonly units:                   readonly DSIUnit[];
    readonly phaseUnits:              readonly DSIUnit[] | undefined;
    readonly labels:                  readonly string[] | undefined;
    readonly quantityKinds:           readonly DSIQuantityKindPid[] | undefined;
    readonly unitPids:                readonly DSIUnitPid[] | undefined;
    readonly phaseUnitPids:           readonly DSIUnitPid[] | undefined;
    readonly dateTimes:               readonly string[] | undefined;
    readonly bivariateUncertainty:    DSIBivariateUncertainty | undefined;
    readonly multivariateUncertainty: DSIMultivariateUncertainty | undefined;

    private constructor(init: {
        readonly form:                    DSIComplexForm;
        readonly firstComponents:         readonly DecimalNumber[];
        readonly secondComponents:        readonly DecimalNumber[];
        readonly units:                   readonly DSIUnit[];
        readonly phaseUnits?:             readonly DSIUnit[] | undefined;
        readonly labels?:                 readonly string[] | undefined;
        readonly quantityKinds?:          readonly DSIQuantityKindPid[] | undefined;
        readonly unitPids?:               readonly DSIUnitPid[] | undefined;
        readonly phaseUnitPids?:          readonly DSIUnitPid[] | undefined;
        readonly dateTimes?:              readonly string[] | undefined;
        readonly bivariateUncertainty?:   DSIBivariateUncertainty | undefined;
        readonly multivariateUncertainty?: DSIMultivariateUncertainty | undefined;
    }) {
        if (init.dateTimes?.some(dt => !isValidXsdDateTime(dt)) === true) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid xs:dateTime inside dateTimeXMLList.');
        }

        this.form                    = init.form;
        this.firstComponents         = init.firstComponents;
        this.secondComponents        = init.secondComponents;
        this.units                   = init.units;
        this.phaseUnits              = init.phaseUnits;
        this.labels                  = init.labels;
        this.quantityKinds           = init.quantityKinds;
        this.unitPids                = init.unitPids;
        this.phaseUnitPids           = init.phaseUnitPids;
        this.dateTimes               = init.dateTimes;
        this.bivariateUncertainty    = init.bivariateUncertainty;
        this.multivariateUncertainty = init.multivariateUncertainty;
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIComplexListXmlList.XML_NAME;
    }

    static fromCartesian(options: DSIComplexListXmlListCartesianOptions): DSIComplexListXmlList {
        const r = Object.freeze(options.realValues.map(toDecimalNumber));
        const i = Object.freeze(options.imagValues.map(toDecimalNumber));
        const u = Object.freeze(options.units.map(toDSIUnit));

        if (r.length === 0 || r.length !== i.length || (u.length !== 1 && u.length !== r.length)) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Cartesian complex XMLList requires non-empty matching real/imag counts and 1 or N units.');
        }

        return new DSIComplexListXmlList({
            form:                    'cartesian',
            firstComponents:         r,
            secondComponents:        i,
            units:                   u,
            labels:                  normalizeOptionalList(options.labels, r.length, 'labels'),
            quantityKinds:           normalizeOptionalList(options.quantityKinds, r.length, 'quantityKinds', true),
            unitPids:                normalizeOptionalList(options.unitPids, r.length, 'unitPids', true),
            dateTimes:               normalizeOptionalList(options.dateTimes, r.length, 'dateTimes', true),
            bivariateUncertainty:    options.bivariateUncertainty,
            multivariateUncertainty: options.multivariateUncertainty,
        });
    }

    static fromPolar(options: DSIComplexListXmlListPolarOptions): DSIComplexListXmlList {
        const m  = Object.freeze(options.magnitudes.map(toDecimalNumber));
        const p  = Object.freeze(options.phases.map(toDecimalNumber));
        const u  = Object.freeze(options.units.map(toDSIUnit));
        const pu = Object.freeze(options.phaseUnits.map(toDSIUnit));

        if (m.length === 0 || m.length !== p.length || (u.length !== 1 && u.length !== m.length) || (pu.length !== 1 && pu.length !== m.length)) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Polar complex XMLList requires non-empty matching magnitude/phase counts and 1 or N units.');
        }

        return new DSIComplexListXmlList({
            form:                    'polar',
            firstComponents:         m,
            secondComponents:        p,
            units:                   u,
            phaseUnits:              pu,
            labels:                  normalizeOptionalList(options.labels, m.length, 'labels'),
            quantityKinds:           normalizeOptionalList(options.quantityKinds, m.length, 'quantityKinds', true),
            unitPids:                normalizeOptionalList(options.unitPids, m.length, 'unitPids', true),
            phaseUnitPids:           normalizeOptionalList(options.phaseUnitPids, m.length, 'phaseUnitPids', true),
            dateTimes:               normalizeOptionalList(options.dateTimes, m.length, 'dateTimes', true),
            bivariateUncertainty:    options.bivariateUncertainty,
            multivariateUncertainty: options.multivariateUncertainty,
        });
    }

    expandToComplexes(): readonly DSIComplex[] {
        const out: DSIComplex[] = [];
        for (let i = 0; i < this.firstComponents.length; i++) {
            const label = this.labels !== undefined        ? pickItem(this.labels, i)        : undefined;
            const qk    = this.quantityKinds !== undefined ? pickItem(this.quantityKinds, i) : undefined;
            const upid  = this.unitPids !== undefined      ? pickItem(this.unitPids, i)      : undefined;
            const dt    = this.dateTimes !== undefined     ? pickItem(this.dateTimes, i)     : undefined;

            if (this.form === 'cartesian') {
                out.push(DSIComplex.fromCartesian({
                    valueReal:            pickItem(this.firstComponents, i),
                    valueImag:            pickItem(this.secondComponents, i),
                    unit:                 pickItem(this.units, i),
                    label,
                    quantityKind:         qk,
                    unitPid:              upid,
                    dateTime:             dt,
                    bivariateUncertainty: this.bivariateUncertainty,
                }));
            } else {
                out.push(DSIComplex.fromPolar({
                    valueMagnitude:       pickItem(this.firstComponents, i),
                    valuePhase:           pickItem(this.secondComponents, i),
                    unit:                 pickItem(this.units, i),
                    unitPhase:            pickItem(this.phaseUnits ?? [], i),
                    label,
                    quantityKind:         qk,
                    unitPid:              upid,
                    unitPhasePid:         this.phaseUnitPids !== undefined ? pickItem(this.phaseUnitPids, i) : undefined,
                    dateTime:             dt,
                    bivariateUncertainty: this.bivariateUncertainty,
                }));
            }
        }
        return Object.freeze(out);
    }

    toXml(): XmlElement {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const children: XmlElement[] = [];

        if (this.labels !== undefined && this.labels.length > 0) {
            children.push(textElement(si, 'labelXMLList', 'si', joinXmlList(this.labels)));
        }
        const firstQk = this.quantityKinds?.[0];
        if (this.quantityKinds !== undefined && firstQk !== undefined) {
            children.push(textElement(si, `quantityType${firstQk.framework}XMLList`, 'si', joinXmlList(this.quantityKinds.map(q => q.pid))));
        }

        if (this.form === 'cartesian') {
            children.push(textElement(si, 'valueRealXMLList', 'si', joinXmlList(this.firstComponents.map(formatDSIDecimal))));
            children.push(textElement(si, 'valueImagXMLList', 'si', joinXmlList(this.secondComponents.map(formatDSIDecimal))));
            children.push(textElement(si, 'unitXMLList', 'si', joinXmlList(this.units.map(u => u.text))));

            const firstUpid = this.unitPids?.[0];
            if (this.unitPids !== undefined && firstUpid !== undefined) {
                children.push(textElement(si, `unitPid${firstUpid.framework}XMLList`, 'si', joinXmlList(this.unitPids.map(p => p.pid))));
            }
        } else {
            children.push(textElement(si, 'valueMagnitudeXMLList', 'si', joinXmlList(this.firstComponents.map(formatDSIDecimal))));
            children.push(textElement(si, 'valuePhaseXMLList', 'si', joinXmlList(this.secondComponents.map(formatDSIDecimal))));
            children.push(textElement(si, 'unitXMLList', 'si', joinXmlList(this.units.map(u => u.text))));
            children.push(textElement(si, 'unitPhaseXMLList', 'si', joinXmlList((this.phaseUnits ?? []).map(u => u.text))));

            const firstUpid = this.unitPids?.[0];
            if (this.unitPids !== undefined && firstUpid !== undefined) {
                children.push(textElement(si, `unitPid${firstUpid.framework}XMLList`, 'si', joinXmlList(this.unitPids.map(p => p.pid))));
            }
            const firstPhPid = this.phaseUnitPids?.[0];
            if (this.phaseUnitPids !== undefined && firstPhPid !== undefined) {
                children.push(textElement(si, `unitPhPid${firstPhPid.framework}XMLList`, 'si', joinXmlList(this.phaseUnitPids.map(p => p.pid))));
            }
        }

        if (this.dateTimes !== undefined && this.dateTimes.length > 0) {
            children.push(textElement(si, 'dateTimeXMLList', 'si', joinXmlList(this.dateTimes)));
        }
        if (this.bivariateUncertainty !== undefined) {
            if (this.bivariateUncertainty.kind === 'regionMU') {
                children.push(this.bivariateUncertainty.toXmlListContainerXml('measurementUncertaintyBivariateXMLList'));
            } else {
                children.push(this.bivariateUncertainty.toContainerXml('measurementUncertaintyBivariateXMLList', 'bivariateDependenciesMUXMLList'));
            }
        }
        if (this.multivariateUncertainty !== undefined) {
            if (this.multivariateUncertainty.kind === 'regionMU') {
                children.push(this.multivariateUncertainty.toXmlListContainerXml('measurementUncertaintyMultivariateXMLList'));
            } else {
                children.push(this.multivariateUncertainty.toContainerXml('measurementUncertaintyMultivariateXMLList', 'multiDependenciesMUXMLList'));
            }
        }

        return createXmlElement(DSIComplexListXmlList.XML_NAME, { children });
    }

    static parse(element: XmlElement): DSIComplexListXmlList {
        const parsed = DSIComplexListXmlList.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid D-SI v2.3.0 <si:complexListXMLList> element.', element.location);
        }
        return parsed;
    }

    static tryParse(element: XmlElement): DSIComplexListXmlList | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'complexListXMLList') {
            return undefined;
        }

        const unitTokens = splitXmlList(childText(element, si, 'unitXMLList'));
        if (unitTokens.length === 0) {
            return undefined;
        }

        let biv: DSIBivariateUncertainty | undefined;
        const bEl = childElement(element, si, 'measurementUncertaintyBivariateXMLList');
        if (bEl !== undefined) {
            biv = tryParseBivariateUncertaintyContainer(bEl, true);
            if (biv === undefined) {
                return undefined;
            }
        }

        let multi: DSIMultivariateUncertainty | undefined;
        const mEl = childElement(element, si, 'measurementUncertaintyMultivariateXMLList');
        if (mEl !== undefined) {
            multi = tryParseMultivariateUncertaintyContainer(mEl, true);
            if (multi === undefined) {
                return undefined;
            }
        }

        if (childElement(element, si, 'valueRealXMLList') !== undefined && childElement(element, si, 'valueImagXMLList') !== undefined) {
            const rVals = tryParseDSIDecimalList(childText(element, si, 'valueRealXMLList'));
            const iVals = tryParseDSIDecimalList(childText(element, si, 'valueImagXMLList'));
            if (rVals === undefined || rVals.length !== iVals?.length ||
                (unitTokens.length !== 1 && unitTokens.length !== rVals.length)) {
                return undefined;
            }

            const qkRes   = tryReadQuantityKindXmlList(element, rVals.length);
            const upidRes = tryReadUnitPidXmlList(element, 'unitPid', rVals.length);
            if (!qkRes.ok || !upidRes.ok) {
                return undefined;
            }

            let dts: string[] | undefined;
            if (childElement(element, si, 'dateTimeXMLList') !== undefined) {
                dts = tryParseDateTimeList(childText(element, si, 'dateTimeXMLList'));
                if (dts === undefined || (dts.length !== 1 && dts.length !== rVals.length)) {
                    return undefined;
                }
            }

            const labels = childElement(element, si, 'labelXMLList') !== undefined
                ? splitXmlList(childText(element, si, 'labelXMLList'))
                : undefined;
            if (labels !== undefined && labels.length !== rVals.length) {
                return undefined;
            }

            try {
                return DSIComplexListXmlList.fromCartesian({
                    realValues:              rVals,
                    imagValues:              iVals,
                    units:                   unitTokens.map(u => new DSIUnit(u)),
                    labels,
                    quantityKinds:           qkRes.value,
                    unitPids:                upidRes.value,
                    dateTimes:               dts,
                    bivariateUncertainty:    biv,
                    multivariateUncertainty: multi,
                });
            } catch {
                return undefined;
            }
        }

        if (childElement(element, si, 'valueMagnitudeXMLList') !== undefined && childElement(element, si, 'valuePhaseXMLList') !== undefined) {
            const phaseUnitTokens = splitXmlList(childText(element, si, 'unitPhaseXMLList'));
            const mVals           = tryParseDSIDecimalList(childText(element, si, 'valueMagnitudeXMLList'));
            const pVals           = tryParseDSIDecimalList(childText(element, si, 'valuePhaseXMLList'));

            if (mVals === undefined || mVals.length !== pVals?.length ||
                (unitTokens.length !== 1 && unitTokens.length !== mVals.length) ||
                (phaseUnitTokens.length !== 1 && phaseUnitTokens.length !== mVals.length)) {
                return undefined;
            }

            const qkRes    = tryReadQuantityKindXmlList(element, mVals.length);
            const upidRes  = tryReadUnitPidXmlList(element, 'unitPid', mVals.length);
            const phPidRes = tryReadUnitPidXmlList(element, 'unitPhPid', mVals.length);
            if (!qkRes.ok || !upidRes.ok || !phPidRes.ok) {
                return undefined;
            }

            let dts: string[] | undefined;
            if (childElement(element, si, 'dateTimeXMLList') !== undefined) {
                dts = tryParseDateTimeList(childText(element, si, 'dateTimeXMLList'));
                if (dts === undefined || (dts.length !== 1 && dts.length !== mVals.length)) {
                    return undefined;
                }
            }

            const labels = childElement(element, si, 'labelXMLList') !== undefined
                ? splitXmlList(childText(element, si, 'labelXMLList'))
                : undefined;
            if (labels !== undefined && labels.length !== mVals.length) {
                return undefined;
            }

            try {
                return DSIComplexListXmlList.fromPolar({
                    magnitudes:              mVals,
                    phases:                  pVals,
                    units:                   unitTokens.map(u => new DSIUnit(u)),
                    phaseUnits:              phaseUnitTokens.map(u => new DSIUnit(u)),
                    labels,
                    quantityKinds:           qkRes.value,
                    unitPids:                upidRes.value,
                    phaseUnitPids:           phPidRes.value,
                    dateTimes:               dts,
                    bivariateUncertainty:    biv,
                    multivariateUncertainty: multi,
                });
            } catch {
                return undefined;
            }
        }

        return undefined;
    }

}

// ---------------------------------------------------------------------------
// 6. DSIList (<si:list>)
// ---------------------------------------------------------------------------

/**
 * Union of D-SI list types allowed inside a recursive `<si:list>` container.
 */
export type DSIListMember =
    | DSIRealList
    | DSIRealListXmlList
    | DSIComplexList
    | DSIComplexListXmlList
    | DSIList;

export interface DSIListOptions {
    readonly children:  readonly DSIListMember[];
    readonly label?:    string | undefined;
    readonly dateTime?: string | undefined;
}

/**
 * Represents a recursive PTB D-SI v2.3.0 composite list (`si:list` / `si:listType`)
 * capable of holding multi-column tables, matrices, and higher-dimensional measurement structures.
 */
export class DSIList {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'list', 'si');

    readonly kind = 'list' as const;
    readonly children: readonly DSIListMember[];
    readonly label:    string | undefined;
    readonly dateTime: string | undefined;

    constructor(options: DSIListOptions) {
        if (options.children.length === 0) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'A D-SI <si:list> must contain at least one child list element.');
        }
        if (options.dateTime !== undefined && !isValidXsdDateTime(options.dateTime)) {
            throw new DSIError('ERR_DSI_LIST_INVALID', `'${options.dateTime}' is not a valid XSD xs:dateTime.`);
        }

        this.children = Object.freeze([...options.children]);
        this.label    = options.label;
        this.dateTime = options.dateTime?.trim();
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIList.XML_NAME;
    }

    toXml(): XmlElement {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const xmlNodes: XmlElement[] = [];

        if (this.label !== undefined && this.label.length > 0) {
            xmlNodes.push(textElement(si, 'label', 'si', this.label));
        }
        if (this.dateTime !== undefined) {
            xmlNodes.push(textElement(si, 'dateTime', 'si', this.dateTime));
        }
        for (const child of this.children) {
            xmlNodes.push(child.toXml());
        }

        return createXmlElement(DSIList.XML_NAME, { children: xmlNodes });
    }

    static parse(element: XmlElement): DSIList {
        const parsed = DSIList.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_LIST_INVALID', 'Invalid D-SI v2.3.0 <si:list> element.', element.location);
        }
        return parsed;
    }

    static tryParse(element: XmlElement): DSIList | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'list') {
            return undefined;
        }

        const dtText = childText(element, si, 'dateTime');
        if (dtText !== undefined && !isValidXsdDateTime(dtText)) {
            return undefined;
        }

        const members: DSIListMember[] = [];
        for (const childEl of childElements(element)) {
            if (childEl.name.namespaceUri !== si) {
                return undefined;
            }
            if (childEl.name.localName === 'label' || childEl.name.localName === 'dateTime') {
                continue;
            }
            let parsedMember: DSIListMember | undefined;
            switch (childEl.name.localName) {
                case 'realList':
                    parsedMember = DSIRealList.tryParse(childEl);
                    break;
                case 'realListXMLList':
                    parsedMember = DSIRealListXmlList.tryParse(childEl);
                    break;
                case 'complexList':
                    parsedMember = DSIComplexList.tryParse(childEl);
                    break;
                case 'complexListXMLList':
                    parsedMember = DSIComplexListXmlList.tryParse(childEl);
                    break;
                case 'list':
                    parsedMember = DSIList.tryParse(childEl);
                    break;
                default:
                    return undefined;
            }
            if (parsedMember === undefined) {
                return undefined;
            }
            members.push(parsedMember);
        }

        if (members.length === 0) {
            return undefined;
        }

        try {
            return new DSIList({
                children: members,
                label:    childText(element, si, 'label'),
                dateTime: dtText?.trim(),
            });
        } catch {
            return undefined;
        }
    }

}
