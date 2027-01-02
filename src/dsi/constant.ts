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
    isNegative,
    isZero,
    uncertainty,
    type DecimalNumber,
    type MetrologicalValue,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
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
    formatDSIDof,
    isValidXsdDateTime,
    toDecimalNumber,
    tryParseDSIDecimal,
    tryParseDSIDof,
    type DSIDegreesOfFreedom,
    type DecimalInput,
} from './number.js';
import { DSIQuantityKindPid, DSIUnitPid } from './pids.js';
import {
    DSICorrelations,
    assertDSIUniqueId,
    parseDSIDistribution,
} from './uncertainty.js';
import { toDSIUnit, type DSIUnit, type DSIUnitInput } from './unit.js';

/**
 * Options for constructing a {@link DSIConstant}.
 */
export interface DSIConstantOptions {
    readonly value:                  DecimalInput;
    readonly unit:                   DSIUnitInput;
    readonly uniqueId?:              string | undefined;
    readonly label?:                 string | undefined;
    readonly quantityKind?:          DSIQuantityKindPid | undefined;
    readonly unitPid?:               DSIUnitPid | undefined;
    readonly significantDigit?:      number | undefined;
    readonly dateTime?:              string | undefined;
    readonly legacyUncertainty?: DecimalInput | undefined;
    readonly valueStandardMU?:       DecimalInput | undefined;
    readonly distribution?:          string | undefined;
    readonly distributionParameter1?: DecimalInput | undefined;
    readonly distributionParameter2?: DecimalInput | undefined;
    readonly degreesOfFreedom?:      DecimalInput | undefined;
    readonly correlations?:          DSICorrelations | undefined;
}

/**
 * Represents a PTB D-SI v2.3.0 fundamental physical or mathematical constant (`si:constant` / `si:constantQuantityType`).
 */
export class DSIConstant {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'constant', 'si');

    readonly kind = 'constant' as const;
    readonly value:                  DecimalNumber;
    readonly unit:                   DSIUnit;
    readonly uniqueId:               string | undefined;
    readonly label:                  string | undefined;
    readonly quantityKind:           DSIQuantityKindPid | undefined;
    readonly unitPid:                DSIUnitPid | undefined;
    readonly significantDigit:       number | undefined;
    readonly dateTime:               string | undefined;
    readonly legacyUncertainty: DecimalNumber | undefined;
    readonly valueStandardMU:        DecimalNumber | undefined;
    readonly distribution:           string | undefined;
    readonly distributionParameter1: DecimalNumber | undefined;
    readonly distributionParameter2: DecimalNumber | undefined;
    readonly degreesOfFreedom:       DSIDegreesOfFreedom | undefined;
    readonly correlations:           DSICorrelations | undefined;

    constructor(options: DSIConstantOptions) {
        if (options.significantDigit !== undefined && !Number.isSafeInteger(options.significantDigit)) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', 'significantDigit must be an integer.');
        }
        if (options.dateTime !== undefined && !isValidXsdDateTime(options.dateTime)) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', `'${options.dateTime}' is not a valid XSD xs:dateTime.`);
        }

        this.legacyUncertainty = options.legacyUncertainty === undefined ? undefined : toDecimalNumber(options.legacyUncertainty);
        if (this.legacyUncertainty !== undefined && isNegative(this.legacyUncertainty)) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'uncertainty must not be negative.');
        }
        const uStd = options.valueStandardMU !== undefined ? toDecimalNumber(options.valueStandardMU) : undefined;
        if (uStd !== undefined && isNegative(uStd)) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'valueStandardMU must not be negative.');
        }

        const dof = options.degreesOfFreedom === undefined ||
                    options.degreesOfFreedom === 'INF' ||
                    options.degreesOfFreedom === 'NaN'
            ? options.degreesOfFreedom
            : toDecimalNumber(options.degreesOfFreedom);

        this.value                  = toDecimalNumber(options.value);
        this.unit                   = toDSIUnit(options.unit);
        this.uniqueId               = options.uniqueId !== undefined ? assertDSIUniqueId(options.uniqueId) : undefined;
        this.label                  = options.label;
        this.quantityKind           = options.quantityKind;
        this.unitPid                = options.unitPid;
        this.significantDigit       = options.significantDigit;
        this.dateTime               = options.dateTime?.trim();
        this.valueStandardMU        = uStd;
        this.distribution           = options.distribution;
        this.distributionParameter1 = options.distributionParameter1 !== undefined ? toDecimalNumber(options.distributionParameter1) : undefined;
        this.distributionParameter2 = options.distributionParameter2 !== undefined ? toDecimalNumber(options.distributionParameter2) : undefined;
        this.degreesOfFreedom       = dof;
        this.correlations           = options.correlations;
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIConstant.XML_NAME;
    }

    tryToMetrologicalValue(options?: { readonly registry?: UnitRegistry | undefined }): MetrologicalValue | undefined {
        let mu = undefined;
        const standard = this.valueStandardMU ?? this.legacyUncertainty;
        if (standard !== undefined) {
            const dof = this.degreesOfFreedom !== undefined &&
                        this.degreesOfFreedom !== 'INF' &&
                        this.degreesOfFreedom !== 'NaN' &&
                        !isNegative(this.degreesOfFreedom) &&
                        !isZero(this.degreesOfFreedom)
                ? this.degreesOfFreedom
                : undefined;
            mu = uncertainty({
                magnitude:        standard,
                distribution:     parseDSIDistribution(this.distribution),
                degreesOfFreedom: dof,
            });
        }
        return this.unit.tryCreateMetrologicalValue(this.value, mu, {
            quantityKind: this.quantityKind,
            registry:     options?.registry,
        });
    }

    toXml(): XmlElement {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const children: XmlElement[] = [];

        if (this.uniqueId !== undefined) {
            children.push(textElement(si, 'uniqueID', 'si', this.uniqueId));
        }
        if (this.label !== undefined && this.label.length > 0) {
            children.push(textElement(si, 'label', 'si', this.label));
        }
        if (this.quantityKind !== undefined) {
            children.push(this.quantityKind.toXml('quantityType'));
        }
        children.push(textElement(si, 'value', 'si', formatDSIDecimal(this.value)));
        children.push(textElement(si, 'unit', 'si', this.unit.text));

        if (this.unitPid !== undefined) {
            children.push(this.unitPid.toXml('unitPid'));
        }
        if (this.significantDigit !== undefined) {
            children.push(textElement(si, 'significantDigit', 'si', String(this.significantDigit)));
        }
        if (this.dateTime !== undefined) {
            children.push(textElement(si, 'dateTime', 'si', this.dateTime));
        }
        if (this.legacyUncertainty !== undefined) {
            children.push(textElement(si, 'uncertainty', 'si', formatDSIDecimal(this.legacyUncertainty)));
        }
        if (this.valueStandardMU !== undefined) {
            children.push(textElement(si, 'valueStandardMU', 'si', formatDSIDecimal(this.valueStandardMU)));
        }
        if (this.distribution !== undefined && this.distribution.trim().length > 0) {
            children.push(textElement(si, 'distribution', 'si', this.distribution.trim()));
        }
        if (this.distributionParameter1 !== undefined) {
            children.push(textElement(si, 'distrParameter1', 'si', formatDSIDecimal(this.distributionParameter1)));
        }
        if (this.distributionParameter2 !== undefined) {
            children.push(textElement(si, 'distrParameter2', 'si', formatDSIDecimal(this.distributionParameter2)));
        }
        if (this.degreesOfFreedom !== undefined) {
            children.push(textElement(si, 'degreesOfFreedom', 'si', formatDSIDof(this.degreesOfFreedom)));
        }
        if (this.correlations !== undefined) {
            children.push(this.correlations.toXml());
        }

        return createXmlElement(DSIConstant.XML_NAME, { children });
    }

    static parse(element: XmlElement): DSIConstant {
        const parsed = DSIConstant.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', 'Invalid D-SI v2.3.0 <si:constant> element.', element.location);
        }
        return parsed;
    }

    static tryParse(element: XmlElement): DSIConstant | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'constant') {
            return undefined;
        }

        const unitText = childText(element, si, 'unit');
        const val      = tryParseDSIDecimal(childText(element, si, 'value'));
        if (unitText === undefined || unitText.trim().length === 0 || val === undefined) {
            return undefined;
        }

        let sigDigit: number | undefined;
        const sigText = childText(element, si, 'significantDigit');
        if (sigText !== undefined) {
            if (!/^[-+]?\d+$/.test(sigText.trim())) {
                return undefined;
            }
            sigDigit = Number.parseInt(sigText.trim(), 10);
            if (!Number.isSafeInteger(sigDigit)) {
                return undefined;
            }
        }

        const dtText = childText(element, si, 'dateTime');
        if (dtText !== undefined && !isValidXsdDateTime(dtText)) {
            return undefined;
        }

        const legacy = childElement(element, si, 'uncertainty');
        const legacyUncertainty = tryParseDSIDecimal(childText(element, si, 'uncertainty'));
        if (legacy !== undefined && legacyUncertainty === undefined) {
            return undefined;
        }

        let uStd: DecimalNumber | undefined;
        if (childElement(element, si, 'valueStandardMU') !== undefined) {
            uStd = tryParseDSIDecimal(childText(element, si, 'valueStandardMU'));
            if (uStd === undefined || isNegative(uStd)) {
                return undefined;
            }
        }

        const dofRes = tryParseDSIDof(childText(element, si, 'degreesOfFreedom'));
        if (!dofRes.ok) {
            return undefined;
        }

        let p1: DecimalNumber | undefined;
        if (childElement(element, si, 'distrParameter1') !== undefined) {
            p1 = tryParseDSIDecimal(childText(element, si, 'distrParameter1'));
            if (p1 === undefined) {
                return undefined;
            }
        }

        let p2: DecimalNumber | undefined;
        if (childElement(element, si, 'distrParameter2') !== undefined) {
            p2 = tryParseDSIDecimal(childText(element, si, 'distrParameter2'));
            if (p2 === undefined) {
                return undefined;
            }
        }

        let corr: DSICorrelations | undefined;
        const corrEl = childElement(element, si, 'correlations');
        if (corrEl !== undefined) {
            corr = DSICorrelations.tryParse(corrEl);
            if (corr === undefined) {
                return undefined;
            }
        }

        try {
            return new DSIConstant({
                value:                  val,
                unit:                   unitText,
                uniqueId:               childText(element, si, 'uniqueID'),
                label:                  childText(element, si, 'label'),
                quantityKind:           DSIQuantityKindPid.tryReadFrom(element, 'quantityType'),
                unitPid:                DSIUnitPid.tryReadFrom(element, 'unitPid'),
                significantDigit:       sigDigit,
                dateTime:               dtText?.trim(),
                legacyUncertainty,
                valueStandardMU:        uStd,
                distribution:           childText(element, si, 'distribution'),
                distributionParameter1: p1,
                distributionParameter2: p2,
                degreesOfFreedom:       dofRes.value,
                correlations:           corr,
            });
        } catch {
            return undefined;
        }
    }

}
