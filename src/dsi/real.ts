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
    SIPrefix,
    Units,
    compareDecimal,
    effectiveCoverageFactor,
    integer,
    isNegative,
    isZero,
    sameUnitQuantity,
    uncertainty,
    type DecimalNumber,
    type MetrologicalValue,
    type UnitRef,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import {
    childElements,
    childText,
    createXmlElement,
    qname,
    textElement,
    type QName,
    type XmlElement,
} from '../xml/ast.js';
import {
    DECIMAL_ZERO,
    absDecimal,
    formatDSIDecimal,
    isDSINegativeZero,
    isValidXsdDateTime,
    multiplyDecimal,
    scaleDecimalByPowerOfTen,
    subtractDecimal,
    toDecimalNumber,
    tryParseDSIDecimal,
    type DecimalInput,
} from './number.js';
import { DSIQuantityKindPid, DSIUnitPid } from './pids.js';
import {
    assertDSIUniqueId,
    tryParseUnivariateUncertaintyContainer,
    univariateUncertaintyFromMetrological,
    type DSIUnivariateUncertainty,
} from './uncertainty.js';
import { DSIUnit, canFoldDSIPrefix, toDSIUnit, type DSIUnitInput } from './unit.js';

function addExactDecimals(left: DecimalNumber, right: DecimalNumber): DecimalNumber {
    return subtractDecimal(left, scaleSign(right));
}

function scaleSign(v: DecimalNumber): DecimalNumber {
    return multiplyDecimal(v, integer(-1n));
}

function inferQuantityKind(unit: UnitRef): DSIQuantityKindPid | undefined {
    if (unit.kind !== 'named') {
        return undefined;
    }
    if (unit.unit.id === Units.VoltAmpere) {
        return DSIQuantityKindPid.QUDTApparentPower;
    }
    if (unit.unit.id === Units.VoltAmpereReactive) {
        return DSIQuantityKindPid.QUDTReactivePower;
    }
    return undefined;
}

/**
 * Options for constructing a {@link DSIReal}.
 */
export interface DSIRealOptions {
    readonly value:            DecimalInput;
    readonly unit:             DSIUnitInput;
    readonly uniqueId?:        string | undefined;
    readonly label?:           string | undefined;
    readonly quantityKind?:    DSIQuantityKindPid | undefined;
    readonly unitPid?:         DSIUnitPid | undefined;
    readonly significantDigit?: number | undefined;
    readonly dateTime?:        string | undefined;
    /** Preserve the SI_Format.xsd row spelling measurementUncertaintyUnivaraite. */
    readonly legacyRowWrapper?: boolean | undefined;
    readonly uncertainty?:     DSIUnivariateUncertainty | undefined;
}

/**
 * Optional metadata attached when converting a {@link MetrologicalValue} into a {@link DSIReal}.
 */
export interface DSIRealMetadata {
    readonly uniqueId?:        string | undefined;
    readonly label?:           string | undefined;
    readonly quantityKind?:    DSIQuantityKindPid | undefined;
    readonly unitPid?:         DSIUnitPid | undefined;
    readonly significantDigit?: number | undefined;
    readonly dateTime?:        string | undefined;
}

/**
 * Represents a PTB D-SI v2.3.0 scalar real measurement quantity (`si:real` / `si:realQuantityType`).
 */
export class DSIReal {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'real', 'si');

    readonly kind = 'real' as const;
    readonly value:            DecimalNumber;
    readonly unit:             DSIUnit;
    readonly uniqueId:         string | undefined;
    readonly label:            string | undefined;
    readonly quantityKind:     DSIQuantityKindPid | undefined;
    readonly unitPid:          DSIUnitPid | undefined;
    readonly significantDigit: number | undefined;
    readonly dateTime:         string | undefined;
    readonly legacyRowWrapper: boolean;
    readonly uncertainty:      DSIUnivariateUncertainty | undefined;

    constructor(options: DSIRealOptions) {
        if (options.significantDigit !== undefined && !Number.isSafeInteger(options.significantDigit)) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', 'significantDigit must be an integer.');
        }
        if (options.dateTime !== undefined && !isValidXsdDateTime(options.dateTime)) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', `'${options.dateTime}' is not a valid XSD xs:dateTime.`);
        }

        this.value            = toDecimalNumber(options.value);
        this.unit             = toDSIUnit(options.unit);
        this.uniqueId         = options.uniqueId !== undefined ? assertDSIUniqueId(options.uniqueId) : undefined;
        this.label            = options.label;
        this.quantityKind     = options.quantityKind;
        this.unitPid          = options.unitPid;
        this.significantDigit = options.significantDigit;
        this.dateTime         = options.dateTime?.trim();
        this.legacyRowWrapper = options.legacyRowWrapper ?? false;
        this.uncertainty      = options.uncertainty;
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIReal.XML_NAME;
    }

    /**
     * Returns a shallow copy of this {@link DSIReal} with selected properties updated.
     */
    with(changes: Partial<DSIRealOptions>): DSIReal {
        return new DSIReal({
            value:            changes.value            ?? this.value,
            unit:             changes.unit             ?? this.unit,
            uniqueId:         'uniqueId' in changes         ? changes.uniqueId         : this.uniqueId,
            label:            'label' in changes            ? changes.label            : this.label,
            quantityKind:     'quantityKind' in changes     ? changes.quantityKind     : this.quantityKind,
            unitPid:          'unitPid' in changes          ? changes.unitPid          : this.unitPid,
            significantDigit: 'significantDigit' in changes ? changes.significantDigit : this.significantDigit,
            dateTime:         'dateTime' in changes         ? changes.dateTime         : this.dateTime,
            legacyRowWrapper: changes.legacyRowWrapper ?? this.legacyRowWrapper,
            uncertainty:      'uncertainty' in changes      ? changes.uncertainty      : this.uncertainty,
        });
    }

    /**
     * Serializes this quantity as a schema-valid `<si:real>` {@link XmlElement}.
     */
    toXml(options?: { readonly includeUnit?: boolean | undefined }): XmlElement {
        const includeUnit = options?.includeUnit ?? true;
        const si          = DCCSchema.SI_NAMESPACE_URI;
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
        if (includeUnit) {
            children.push(textElement(si, 'unit', 'si', this.unit.text));
        }
        if (this.unitPid !== undefined) {
            children.push(this.unitPid.toXml('unitPid'));
        }
        if (this.significantDigit !== undefined) {
            children.push(textElement(si, 'significantDigit', 'si', String(this.significantDigit)));
        }
        if (this.dateTime !== undefined) {
            children.push(textElement(si, 'dateTime', 'si', this.dateTime));
        }
        if (this.uncertainty !== undefined) {
            children.push('legacy' in this.uncertainty && this.uncertainty.legacy
                ? this.uncertainty.toChoiceElement()
                : this.uncertainty.toContainerElement(
                    this.legacyRowWrapper ? 'measurementUncertaintyUnivaraite' : 'measurementUncertaintyUnivariate'));
        }

        return createXmlElement(DSIReal.XML_NAME, { children });
    }

    /**
     * Creates a {@link DSIReal} from a `@vanaheimr/metrological-cbor` {@link MetrologicalValue},
     * preserving exact decimal scale, SI prefix, unit, and GUM measurement uncertainty.
     */
    static fromMetrologicalValue(value: MetrologicalValue, metadata?: DSIRealMetadata): DSIReal {
        const effectiveQuantityKind = metadata?.quantityKind ?? inferQuantityKind(value.unit);

        let effectiveVal = value.value;
        let effectiveUnc = value.uncertainty;
        let dsiUnit: DSIUnit;

        if (value.prefix !== SIPrefix.None && !canFoldDSIPrefix(value.unit)) {
            effectiveVal = scaleDecimalByPowerOfTen(value.value, value.prefix);
            if (value.uncertainty !== undefined) {
                effectiveUnc = uncertainty({
                    magnitude:           scaleDecimalByPowerOfTen(value.uncertainty.magnitude, value.prefix),
                    coverageFactor:      value.uncertainty.coverageFactor,
                    coverageProbability: value.uncertainty.coverageProbability,
                    distribution:        value.uncertainty.distribution,
                    degreesOfFreedom:    value.uncertainty.degreesOfFreedom,
                });
            }
            dsiUnit = DSIUnit.fromMetrological(value.unit, SIPrefix.None);
        } else {
            dsiUnit = DSIUnit.fromMetrological(value.unit, value.prefix);
        }

        const dsiUncertainty = effectiveUnc !== undefined
            ? univariateUncertaintyFromMetrological(effectiveUnc)
            : undefined;

        return new DSIReal({
            value:            effectiveVal,
            unit:             dsiUnit,
            uniqueId:         metadata?.uniqueId,
            label:            metadata?.label,
            quantityKind:     effectiveQuantityKind,
            unitPid:          metadata?.unitPid,
            significantDigit: metadata?.significantDigit,
            dateTime:         metadata?.dateTime,
            uncertainty:      dsiUncertainty,
        });
    }

    /**
     * Attempts to convert this {@link DSIReal} into a `@vanaheimr/metrological-cbor` {@link MetrologicalValue}.
     */
    tryToMetrologicalValue(options?: {
        readonly allowStandardUncertaintyFallback?: boolean | undefined;
        readonly registry?:                         UnitRegistry | undefined;
    }): MetrologicalValue | undefined {
        if (isDSINegativeZero(this.value)) return undefined;
        const projected = this.project(options);
        if (projected?.uncertainty && isDSINegativeZero(projected.uncertainty.magnitude)) return undefined;
        return projected;
    }

    private project(options?: {
        readonly allowStandardUncertaintyFallback?: boolean | undefined;
        readonly registry?: UnitRegistry | undefined;
    }): MetrologicalValue | undefined {
        let mu = undefined;
        if (this.uncertainty !== undefined) {
            mu = this.uncertainty.tryToMetrologicalUncertainty(options?.allowStandardUncertaintyFallback ?? false);
            if (mu === undefined) {
                return undefined;
            }
        }
        return this.unit.tryCreateMetrologicalValue(this.value, mu, {
            quantityKind: this.quantityKind,
            registry:     options?.registry,
        });
    }

    /**
     * Converts this {@link DSIReal} into a {@link MetrologicalValue}, throwing {@link DSIError} if conversion is not possible.
     */
    toMetrologicalValue(options?: {
        readonly allowStandardUncertaintyFallback?: boolean | undefined;
        readonly registry?:                         UnitRegistry | undefined;
    }): MetrologicalValue {
        const mv = this.tryToMetrologicalValue(options);
        if (mv === undefined) {
            throw new DSIError(
                'ERR_DSI_CONVERSION_FAILED',
                `Cannot convert <si:real> with unit '${this.unit.text}' and uncertainty '${this.uncertainty?.kind ?? 'none'}' to MetrologicalValue.`,
            );
        }
        return mv;
    }

    /**
     * Evaluates metrological compatibility between this certified {@link DSIReal} quantity and a live
     * {@link MetrologicalValue} reading (e.g. decoded from CBOR Tag 44252), taking SI prefixes and
     * GUM standard/expanded uncertainties into account in **exact arbitrary-precision `bigint` arithmetic**:
     *
     * $$|x_{\text{live}} - x_{\text{cert}}| \le k \cdot \sqrt{u_{\text{cert}}^2 + u_{\text{live}}^2}$$
     */
    isCompatibleWith(
        liveReading: MetrologicalValue,
        options?: { readonly coverageFactor?: DecimalInput | undefined },
    ): boolean {
        const explicitK = options?.coverageFactor !== undefined ? toDecimalNumber(options.coverageFactor) : undefined;
        const k         = explicitK ?? integer(2n);
        if (isNegative(k) || isZero(k)) {
            return false;
        }

        const certMv = this.project({ allowStandardUncertaintyFallback: true });
        if (certMv === undefined) {
            return false;
        }

        if (!sameUnitQuantity(certMv.unit, liveReading.unit)) {
            return false;
        }
        if (certMv.affine && certMv.prefix !== liveReading.prefix) {
            return false;
        }

        const xCert = scaleDecimalByPowerOfTen(certMv.value, certMv.prefix);
        const xLive = scaleDecimalByPowerOfTen(liveReading.value, liveReading.prefix);
        const diff  = absDecimal(subtractDecimal(xLive, xCert));

        const uCertObj = certMv.uncertainty;
        const uLiveObj = liveReading.uncertainty;

        const uCertMag = uCertObj !== undefined ? scaleDecimalByPowerOfTen(uCertObj.magnitude, certMv.prefix) : DECIMAL_ZERO;
        const uLiveMag = uLiveObj !== undefined ? scaleDecimalByPowerOfTen(uLiveObj.magnitude, liveReading.prefix) : DECIMAL_ZERO;

        if (isZero(uCertMag) && isZero(uLiveMag)) {
            return isZero(diff);
        }

        // When live reading states no uncertainty, certificate carries explicit expanded uncertainty,
        // and caller did not override coverageFactor, compare directly against U_cert
        if (isZero(uLiveMag) && explicitK === undefined && uCertObj?.coverageFactor !== undefined) {
            return compareDecimal(diff, uCertMag) <= 0;
        }

        const kCert = uCertObj !== undefined ? effectiveCoverageFactor(uCertObj) : integer(1n);
        const kLive = uLiveObj !== undefined ? effectiveCoverageFactor(uLiveObj) : integer(1n);

        // Exact integer/decimal inequality clearing denominators kCert and kLive:
        // (diff * kCert * kLive)^2 <= k^2 * ((uCertMag * kLive)^2 + (uLiveMag * kCert)^2)
        const lhsRoot = multiplyDecimal(multiplyDecimal(diff, kCert), kLive);
        const lhs     = multiplyDecimal(lhsRoot, lhsRoot);

        const termCert = multiplyDecimal(uCertMag, kLive);
        const termLive = multiplyDecimal(uLiveMag, kCert);
        const sumSq    = addExactDecimals(multiplyDecimal(termCert, termCert), multiplyDecimal(termLive, termLive));
        const rhs      = multiplyDecimal(multiplyDecimal(k, k), sumSq);

        return compareDecimal(lhs, rhs) <= 0;
    }

    /**
     * Parses a `<si:real>` XML element, throwing {@link DSIError} if invalid.
     */
    static parse(element: XmlElement): DSIReal {
        const parsed = DSIReal.tryParse(element);
        if (parsed === undefined) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', 'Invalid D-SI v2.3.0 <si:real> element.', element.location);
        }
        return parsed;
    }

    /**
     * Attempts to parse a `<si:real>` element (optionally inheriting list-level defaults inside `<si:realList>`).
     */
    static tryParse(
        element: XmlElement,
        inherited?: {
            readonly listUnit?:             DSIUnit | undefined;
            readonly listUncertainty?:      DSIUnivariateUncertainty | undefined;
            readonly listQuantityKind?:     DSIQuantityKindPid | undefined;
            readonly listUnitPid?:          DSIUnitPid | undefined;
            readonly listSignificantDigit?: number | undefined;
        },
    ): DSIReal | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        if (element.name.namespaceUri !== si || element.name.localName !== 'real') {
            return undefined;
        }

        const val = tryParseDSIDecimal(childText(element, si, 'value'));
        if (val === undefined) {
            return undefined;
        }

        const unitText = childText(element, si, 'unit');
        const unit     = unitText !== undefined && unitText.trim().length > 0
            ? new DSIUnit(unitText)
            : inherited?.listUnit;
        if (unit === undefined) {
            return undefined;
        }

        let sigDigit = inherited?.listSignificantDigit;
        const sigText = childText(element, si, 'significantDigit');
        if (sigText !== undefined) {
            const trimmedSig = sigText.trim();
            if (!/^[-+]?\d+$/.test(trimmedSig)) {
                return undefined;
            }
            const parsedSig = Number.parseInt(trimmedSig, 10);
            if (!Number.isSafeInteger(parsedSig)) {
                return undefined;
            }
            sigDigit = parsedSig;
        }

        let dt: string | undefined;
        const dtText = childText(element, si, 'dateTime');
        if (dtText !== undefined) {
            if (!isValidXsdDateTime(dtText)) {
                return undefined;
            }
            dt = dtText.trim();
        }

        let uncertaintyVal = inherited?.listUncertainty;
        const choices = childElements(element, si).filter(e =>
            e.name.localName === 'measurementUncertaintyUnivariate' ||
            e.name.localName === 'measurementUncertaintyUnivaraite' ||
            e.name.localName === 'expandedUnc' || e.name.localName === 'coverageInterval');
        if (choices.length > 1) {
            return undefined;
        }
        const muEl = choices[0];
        if (muEl !== undefined) {
            const parsedMu = tryParseUnivariateUncertaintyContainer(
                muEl.name.localName === 'expandedUnc' || muEl.name.localName === 'coverageInterval' ? element : muEl,
            );
            if (parsedMu === undefined) {
                return undefined;
            }
            uncertaintyVal = parsedMu;
        }

        try {
            return new DSIReal({
                value:            val,
                unit,
                uniqueId:         childText(element, si, 'uniqueID'),
                label:            childText(element, si, 'label'),
                quantityKind:     DSIQuantityKindPid.tryReadFrom(element, 'quantityType') ?? inherited?.listQuantityKind,
                unitPid:          DSIUnitPid.tryReadFrom(element, 'unitPid') ?? inherited?.listUnitPid,
                significantDigit: sigDigit,
                dateTime:         dt,
                legacyRowWrapper: muEl?.name.localName === 'measurementUncertaintyUnivaraite',
                uncertainty:      uncertaintyVal,
            });
        } catch {
            return undefined;
        }
    }

}
