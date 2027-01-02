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

import type { DecimalNumber } from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import {
    childElement,
    childText,
    createXmlElement,
    qname,
    textElement,
    type QName,
    type XmlElement,
} from '../xml/ast.js';
import {
    formatDSIDecimal,
    isValidXsdDateTime,
    splitXmlList,
    toDecimalNumber,
    tryParseDSIDecimal,
    type DecimalInput,
} from './number.js';
import { DSIQuantityKindPid, DSIUnitPid } from './pids.js';
import {
    assertDSIUniqueId,
    DSIRegionMU,
    tryParseBivariateUncertaintyContainer,
    type DSIBivariateUncertainty,
} from './uncertainty.js';
import { DSIUnit, toDSIUnit, type DSIUnitInput } from './unit.js';

/**
 * Coordinate representation of a D-SI v2.3.0 complex quantity (`si:complex`).
 */
export type DSIComplexForm = 'cartesian' | 'polar';

export interface DSIComplexCartesianOptions {
    readonly valueReal:             DecimalInput;
    readonly valueImag:             DecimalInput;
    readonly unit:                  DSIUnitInput;
    readonly label?:                string | undefined;
    readonly componentUniqueIds?:   readonly [string, string] | undefined;
    readonly quantityKind?:         DSIQuantityKindPid | undefined;
    readonly unitPid?:              DSIUnitPid | undefined;
    readonly dateTime?:             string | undefined;
    readonly bivariateUncertainty?: DSIBivariateUncertainty | undefined;
}

export interface DSIComplexPolarOptions {
    readonly valueMagnitude:        DecimalInput;
    readonly valuePhase:            DecimalInput;
    readonly unit:                  DSIUnitInput;
    readonly unitPhase:             DSIUnitInput;
    readonly label?:                string | undefined;
    readonly componentUniqueIds?:   readonly [string, string] | undefined;
    readonly quantityKind?:         DSIQuantityKindPid | undefined;
    readonly unitPid?:              DSIUnitPid | undefined;
    readonly unitPhasePid?:         DSIUnitPid | undefined;
    readonly dateTime?:             string | undefined;
    readonly bivariateUncertainty?: DSIBivariateUncertainty | undefined;
}

/**
 * Represents a PTB D-SI v2.3.0 complex measurement quantity (`si:complex` / `si:complexQuantityType`),
 * supporting both Cartesian (e.g. AC impedance $R + jX$) and Polar (magnitude + phase angle) forms.
 */
export class DSIComplex {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'complex', 'si');

    readonly kind = 'complex' as const;
    readonly form:                 DSIComplexForm;
    readonly firstComponent:       DecimalNumber;
    readonly secondComponent:      DecimalNumber;
    readonly unit:                 DSIUnit;
    readonly unitPhase:            DSIUnit | undefined;
    readonly componentUniqueIds:   readonly [string, string] | undefined;
    readonly label:                string | undefined;
    readonly quantityKind:         DSIQuantityKindPid | undefined;
    readonly unitPid:              DSIUnitPid | undefined;
    readonly unitPhasePid:         DSIUnitPid | undefined;
    readonly dateTime:             string | undefined;
    readonly bivariateUncertainty: DSIBivariateUncertainty | undefined;

    private constructor(init: {
        readonly form:                 DSIComplexForm;
        readonly firstComponent:       DecimalNumber;
        readonly secondComponent:      DecimalNumber;
        readonly unit:                 DSIUnit;
        readonly unitPhase?:           DSIUnit | undefined;
        readonly componentUniqueIds?:  readonly [string, string] | undefined;
        readonly label?:               string | undefined;
        readonly quantityKind?:        DSIQuantityKindPid | undefined;
        readonly unitPid?:             DSIUnitPid | undefined;
        readonly unitPhasePid?:        DSIUnitPid | undefined;
        readonly dateTime?:            string | undefined;
        readonly bivariateUncertainty?: DSIBivariateUncertainty | undefined;
    }) {
        if (init.dateTime !== undefined && !isValidXsdDateTime(init.dateTime)) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', `'${init.dateTime}' is not a valid XSD xs:dateTime.`);
        }

        let ids: readonly [string, string] | undefined;
        if (init.componentUniqueIds !== undefined) {
            ids = Object.freeze([
                assertDSIUniqueId(init.componentUniqueIds[0], 'uniqueIDXMLList[0]'),
                assertDSIUniqueId(init.componentUniqueIds[1], 'uniqueIDXMLList[1]'),
            ]);
        }

        this.form                 = init.form;
        this.firstComponent       = init.firstComponent;
        this.secondComponent      = init.secondComponent;
        this.unit                 = init.unit;
        this.unitPhase            = init.unitPhase;
        this.componentUniqueIds   = ids;
        this.label                = init.label;
        this.quantityKind         = init.quantityKind;
        this.unitPid              = init.unitPid;
        this.unitPhasePid         = init.unitPhasePid;
        this.dateTime             = init.dateTime?.trim();
        this.bivariateUncertainty = init.bivariateUncertainty;
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIComplex.XML_NAME;
    }

    static fromCartesian(options: DSIComplexCartesianOptions): DSIComplex {
        return new DSIComplex({
            form:                 'cartesian',
            firstComponent:       toDecimalNumber(options.valueReal),
            secondComponent:      toDecimalNumber(options.valueImag),
            unit:                 toDSIUnit(options.unit),
            componentUniqueIds:   options.componentUniqueIds,
            label:                options.label,
            quantityKind:         options.quantityKind,
            unitPid:              options.unitPid,
            dateTime:             options.dateTime,
            bivariateUncertainty: options.bivariateUncertainty,
        });
    }

    static fromPolar(options: DSIComplexPolarOptions): DSIComplex {
        return new DSIComplex({
            form:                 'polar',
            firstComponent:       toDecimalNumber(options.valueMagnitude),
            secondComponent:      toDecimalNumber(options.valuePhase),
            unit:                 toDSIUnit(options.unit),
            unitPhase:            toDSIUnit(options.unitPhase),
            componentUniqueIds:   options.componentUniqueIds,
            label:                options.label,
            quantityKind:         options.quantityKind,
            unitPid:              options.unitPid,
            unitPhasePid:         options.unitPhasePid,
            dateTime:             options.dateTime,
            bivariateUncertainty: options.bivariateUncertainty,
        });
    }

    toXml(options?: { readonly includeUnits?: boolean | undefined; includeUncertainty?: boolean | undefined }): XmlElement {
        const includeUnits = options?.includeUnits ?? true;
        const si           = DCCSchema.SI_NAMESPACE_URI;
        const children: XmlElement[] = [];

        if (this.componentUniqueIds !== undefined) {
            children.push(textElement(si, 'uniqueIDXMLList', 'si', `${this.componentUniqueIds[0]} ${this.componentUniqueIds[1]}`));
        }
        if (this.label !== undefined && this.label.length > 0) {
            children.push(textElement(si, 'label', 'si', this.label));
        }
        if (this.quantityKind !== undefined) {
            children.push(this.quantityKind.toXml('quantityType'));
        }

        if (this.form === 'cartesian') {
            children.push(textElement(si, 'valueReal', 'si', formatDSIDecimal(this.firstComponent)));
            children.push(textElement(si, 'valueImag', 'si', formatDSIDecimal(this.secondComponent)));
            if (includeUnits) {
                children.push(textElement(si, 'unit', 'si', this.unit.text));
            }
            if (this.unitPid !== undefined) {
                children.push(this.unitPid.toXml('unitPid'));
            }
        } else {
            children.push(textElement(si, 'valueMagnitude', 'si', formatDSIDecimal(this.firstComponent)));
            children.push(textElement(si, 'valuePhase', 'si', formatDSIDecimal(this.secondComponent)));
            if (includeUnits && this.unitPhase !== undefined) {
                children.push(textElement(si, 'unit', 'si', this.unit.text));
                children.push(textElement(si, 'unitPhase', 'si', this.unitPhase.text));
            }
            if (this.unitPid !== undefined) {
                children.push(this.unitPid.toXml('unitPid'));
            }
            if (this.unitPhasePid !== undefined) {
                children.push(this.unitPhasePid.toXml('unitPhPid'));
            }
        }

        if (this.dateTime !== undefined) {
            children.push(textElement(si, 'dateTime', 'si', this.dateTime));
        }
        if (options?.includeUncertainty !== false && this.bivariateUncertainty !== undefined) {
            if (this.bivariateUncertainty.kind === 'regionMU') {
                children.push(this.bivariateUncertainty.toContainerXml('measurementUncertaintyBivariate'));
            } else {
                children.push(this.bivariateUncertainty.toContainerXml('measurementUncertaintyBivariate', 'bivariateDependenciesMU'));
            }
        }

        return createXmlElement(DSIComplex.XML_NAME, { children });
    }

    static parse(element: XmlElement): DSIComplex {
        const parsed = DSIComplex.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', 'Invalid D-SI v2.3.0 <si:complex> element.', element.location);
        }
        return parsed;
    }

    static tryParse(
        element: XmlElement,
        inherited?: {
            readonly listUnit?:          DSIUnit | undefined;
            readonly listUnitPhase?:     DSIUnit | undefined;
            readonly listBivariateUnc?:  DSIBivariateUncertainty | undefined;
        },
    ): DSIComplex | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'complex') {
            return undefined;
        }

        let ids: readonly [string, string] | undefined;
        if (childElement(element, si, 'uniqueIDXMLList') !== undefined) {
            const tokens = splitXmlList(childText(element, si, 'uniqueIDXMLList'));
            const id0    = tokens[0];
            const id1    = tokens[1];
            if (tokens.length !== 2 || id0 === undefined || id1 === undefined) {
                return undefined;
            }
            ids = [id0, id1];
        }

        const dtText = childText(element, si, 'dateTime');
        if (dtText !== undefined && !isValidXsdDateTime(dtText)) {
            return undefined;
        }

        let biv = inherited?.listBivariateUnc;
        const bivEl = childElement(element, si, 'measurementUncertaintyBivariate') ?? DSIRegionMU.legacyContainer(element);
        if (bivEl !== undefined) {
            const parsedBiv = tryParseBivariateUncertaintyContainer(bivEl, false);
            if (parsedBiv === undefined) {
                return undefined;
            }
            biv = parsedBiv;
        }

        const unitText = childText(element, si, 'unit');
        const unit     = unitText !== undefined && unitText.trim().length > 0
            ? new DSIUnit(unitText)
            : inherited?.listUnit;
        if (unit === undefined) {
            return undefined;
        }

        const label = childText(element, si, 'label');
        const qk    = DSIQuantityKindPid.tryReadFrom(element, 'quantityType');
        const upid  = DSIUnitPid.tryReadFrom(element, 'unitPid');

        if (childElement(element, si, 'valueReal') !== undefined && childElement(element, si, 'valueImag') !== undefined) {
            const vr = tryParseDSIDecimal(childText(element, si, 'valueReal'));
            const vi = tryParseDSIDecimal(childText(element, si, 'valueImag'));
            if (vr === undefined || vi === undefined) {
                return undefined;
            }
            try {
                return DSIComplex.fromCartesian({
                    valueReal:            vr,
                    valueImag:            vi,
                    unit,
                    label,
                    componentUniqueIds:   ids,
                    quantityKind:         qk,
                    unitPid:              upid,
                    dateTime:             dtText?.trim(),
                    bivariateUncertainty: biv,
                });
            } catch {
                return undefined;
            }
        }

        if (childElement(element, si, 'valueMagnitude') !== undefined && childElement(element, si, 'valuePhase') !== undefined) {
            const phaseText = childText(element, si, 'unitPhase');
            const phaseUnit = phaseText !== undefined && phaseText.trim().length > 0
                ? new DSIUnit(phaseText)
                : inherited?.listUnitPhase;
            const vm = tryParseDSIDecimal(childText(element, si, 'valueMagnitude'));
            const vp = tryParseDSIDecimal(childText(element, si, 'valuePhase'));

            if (phaseUnit === undefined || vm === undefined || vp === undefined) {
                return undefined;
            }
            try {
                return DSIComplex.fromPolar({
                    valueMagnitude:       vm,
                    valuePhase:           vp,
                    unit,
                    unitPhase:            phaseUnit,
                    label,
                    componentUniqueIds:   ids,
                    quantityKind:         qk,
                    unitPid:              upid,
                    unitPhasePid:         DSIUnitPid.tryReadFrom(element, 'unitPhPid'),
                    dateTime:             dtText?.trim(),
                    bivariateUncertainty: biv,
                });
            } catch {
                return undefined;
            }
        }

        return undefined;
    }

}
