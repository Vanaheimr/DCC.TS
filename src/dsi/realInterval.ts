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
    MetrologicalValue,
    compareDecimal,
    sameUnitQuantity,
    type DecimalNumber,
} from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import {
    childElement,
    childText,
    createXmlElement,
    elementText,
    qname,
    textElement,
    type QName,
    type XmlElement,
} from '../xml/ast.js';
import {
    formatDSIDecimal,
    isValidXsdDateTime,
    toDecimalNumber,
    tryParseDSIDecimal,
    type DecimalInput,
} from './number.js';
import { DSIQuantityKindPid, DSIUnitPid } from './pids.js';
import { toDSIUnit, type DSIUnit, type DSIUnitInput } from './unit.js';

/**
 * Options for constructing a {@link DSIRealInterval}.
 */
export interface DSIRealIntervalOptions {
    readonly lowerBound:           DecimalInput;
    readonly upperBound:           DecimalInput;
    readonly unit:                 DSIUnitInput;
    readonly lowerBoundInclusive?: boolean | undefined;
    readonly upperBoundInclusive?: boolean | undefined;
    readonly label?:               string | undefined;
    readonly unitPid?:             DSIUnitPid | undefined;
    readonly quantityKind?:        DSIQuantityKindPid | undefined;
    readonly dateTime?:            string | undefined;
}

/**
 * Represents a PTB D-SI v2.3.0 real-valued interval (`si:realInterval` / `si:realIntervalType`),
 * supporting inclusive and exclusive lower and upper boundaries.
 */
export class DSIRealInterval {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'realInterval', 'si');

    readonly kind = 'realInterval' as const;
    readonly lowerBound:          DecimalNumber;
    readonly upperBound:          DecimalNumber;
    readonly unit:                DSIUnit;
    readonly lowerBoundInclusive: boolean;
    readonly upperBoundInclusive: boolean;
    readonly label:               string | undefined;
    readonly unitPid:             DSIUnitPid | undefined;
    readonly quantityKind:        DSIQuantityKindPid | undefined;
    readonly dateTime:            string | undefined;

    constructor(options: DSIRealIntervalOptions) {
        if (options.dateTime !== undefined && !isValidXsdDateTime(options.dateTime)) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', `'${options.dateTime}' is not a valid XSD xs:dateTime.`);
        }

        const lower   = toDecimalNumber(options.lowerBound);
        const upper   = toDecimalNumber(options.upperBound);
        const lowInc  = options.lowerBoundInclusive ?? true;
        const highInc = options.upperBoundInclusive ?? true;

        const cmp = compareDecimal(lower, upper);
        if (cmp > 0 || (cmp === 0 && (!lowInc || !highInc))) {
            throw new DSIError(
                'ERR_DSI_QUANTITY_INVALID',
                `Invalid D-SI interval ${lowInc ? '[' : '('}${formatDSIDecimal(lower)}, ${formatDSIDecimal(upper)}${highInc ? ']' : ')'}: lower bound exceeds upper bound.`,
            );
        }

        this.lowerBound          = lower;
        this.upperBound          = upper;
        this.unit                = toDSIUnit(options.unit);
        this.lowerBoundInclusive = lowInc;
        this.upperBoundInclusive = highInc;
        this.label               = options.label;
        this.unitPid             = options.unitPid;
        this.quantityKind        = options.quantityKind;
        this.dateTime            = options.dateTime?.trim();
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIRealInterval.XML_NAME;
    }

    /**
     * Determines whether a numeric value (in the same {@link unit}) or a `@vanaheimr/metrological-cbor`
     * {@link MetrologicalValue} lies within this interval (comparing across SI prefixes automatically).
     */
    contains(candidate: MetrologicalValue | DecimalInput): boolean {
        if (candidate instanceof MetrologicalValue) {
            const lowerMv = this.unit.tryCreateMetrologicalValue(this.lowerBound, undefined, { quantityKind: this.quantityKind });
            const upperMv = this.unit.tryCreateMetrologicalValue(this.upperBound, undefined, { quantityKind: this.quantityKind });
            if (lowerMv === undefined || upperMv === undefined) {
                return false;
            }
            if (!sameUnitQuantity(candidate.unit, lowerMv.unit)) {
                return false;
            }
            if (candidate.affine && (candidate.prefix !== lowerMv.prefix || candidate.prefix !== upperMv.prefix)) {
                return false;
            }
            const cmpLow  = candidate.compareQuantity(lowerMv);
            const cmpHigh = candidate.compareQuantity(upperMv);
            const lowOk   = this.lowerBoundInclusive ? cmpLow >= 0 : cmpLow > 0;
            const highOk  = this.upperBoundInclusive ? cmpHigh <= 0 : cmpHigh < 0;
            return lowOk && highOk;
        }

        const dec     = toDecimalNumber(candidate);
        const cmpLow  = compareDecimal(dec, this.lowerBound);
        const cmpHigh = compareDecimal(dec, this.upperBound);
        const lowOk   = this.lowerBoundInclusive ? cmpLow >= 0 : cmpLow > 0;
        const highOk  = this.upperBoundInclusive ? cmpHigh <= 0 : cmpHigh < 0;
        return lowOk && highOk;
    }

    toXml(): XmlElement {
        const si      = DCCSchema.SI_NAMESPACE_URI;
        const minName = this.lowerBoundInclusive ? 'valueLowerBoundIncluded' : 'valueLowerBoundExcluded';
        const maxName = this.upperBoundInclusive ? 'valueUpperBoundIncluded' : 'valueUpperBoundExcluded';
        const children: XmlElement[] = [];

        if (this.label !== undefined && this.label.length > 0) {
            children.push(textElement(si, 'label', 'si', this.label));
        }
        children.push(textElement(si, minName, 'si', formatDSIDecimal(this.lowerBound)));
        children.push(textElement(si, maxName, 'si', formatDSIDecimal(this.upperBound)));
        children.push(textElement(si, 'unit', 'si', this.unit.text));

        if (this.unitPid !== undefined) {
            children.push(this.unitPid.toXml('unitPid'));
        }
        if (this.quantityKind !== undefined) {
            children.push(this.quantityKind.toXml('quantityType'));
        }
        if (this.dateTime !== undefined) {
            children.push(textElement(si, 'dateTime', 'si', this.dateTime));
        }

        return createXmlElement(DSIRealInterval.XML_NAME, { children });
    }

    static parse(element: XmlElement): DSIRealInterval {
        const parsed = DSIRealInterval.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', 'Invalid D-SI v2.3.0 <si:realInterval> element.', element.location);
        }
        return parsed;
    }

    static tryParse(element: XmlElement): DSIRealInterval | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'realInterval') {
            return undefined;
        }

        const minIncEl = childElement(element, si, 'valueLowerBoundIncluded');
        const minExcEl = childElement(element, si, 'valueLowerBoundExcluded');
        const minEl    = minIncEl ?? minExcEl;

        const maxIncEl = childElement(element, si, 'valueUpperBoundIncluded');
        const maxExcEl = childElement(element, si, 'valueUpperBoundExcluded');
        const maxEl    = maxIncEl ?? maxExcEl;

        const unitText = childText(element, si, 'unit');
        if (minEl === undefined || maxEl === undefined || unitText === undefined || unitText.trim().length === 0) {
            return undefined;
        }

        const lower = tryParseDSIDecimal(elementText(minEl));
        const upper = tryParseDSIDecimal(elementText(maxEl));
        if (lower === undefined || upper === undefined) {
            return undefined;
        }

        const dtText = childText(element, si, 'dateTime');
        if (dtText !== undefined && !isValidXsdDateTime(dtText)) {
            return undefined;
        }

        try {
            return new DSIRealInterval({
                lowerBound:          lower,
                upperBound:          upper,
                unit:                unitText,
                lowerBoundInclusive: minIncEl !== undefined,
                upperBoundInclusive: maxIncEl !== undefined,
                label:               childText(element, si, 'label'),
                unitPid:             DSIUnitPid.tryReadFrom(element, 'unitPid'),
                quantityKind:        DSIQuantityKindPid.tryReadFrom(element, 'quantityType'),
                dateTime:            dtText?.trim(),
            });
        } catch {
            return undefined;
        }
    }

}
