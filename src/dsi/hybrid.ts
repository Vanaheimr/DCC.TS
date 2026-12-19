/*
 * Copyright (c) 2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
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
    Units,
    compareDecimal,
    factor,
    integer,
    isZero,
    namedUnit,
    sameUnitQuantity,
    unitById,
    unitExponent,
    unitProduct,
    type DecimalNumber,
    type MetrologicalValue,
    type UnitDefinition,
    type UnitRef,
} from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import {
    createXmlElement,
    equalsQName,
    qname,
    type QName,
    type XmlElement,
} from '../xml/ast.js';
import {
    absDecimal,
    multiplyDecimal,
    scaleDecimalByPowerOfTen,
    subtractDecimal,
    toDecimalNumber,
    type DecimalInput,
} from './number.js';
import { DSIReal } from './real.js';

/**
 * Common structural contract for all PTB D-SI v2.3.0 quantity and list types.
 */
export interface IDSIQuantityNode {
    readonly kind:        string;
    readonly elementName: QName;
    toXml(): XmlElement;
}

const CUBIC_METER_PRODUCT: UnitRef = unitProduct([factor(unitById(Units.Meter), unitExponent(3))]);

/**
 * Converts a {@link MetrologicalValue} into a coherent SI physical family key and magnitude
 * (in exact {@link DecimalNumber} arithmetic) for cross-unit consistency checks inside `<si:hybrid>`
 * (`J ⇄ Wh`, `C ⇄ Ah`, `g ⇄ t`, `m³ ⇄ l`, `s ⇄ min/h/d`).
 */
export function getCoherentSIFamilyAndMagnitude(mv: MetrologicalValue): {
    readonly family:            string;
    readonly coherentMagnitude: DecimalNumber;
} {
    const unprefixed = scaleDecimalByPowerOfTen(mv.value, mv.prefix);
    const u          = mv.unit;

    if (u.kind === 'named') {
        switch (u.unit.id) {
            case Units.Joule:
                return { family: 'energy_J', coherentMagnitude: unprefixed };
            case Units.WattHour:
                return { family: 'energy_J', coherentMagnitude: multiplyDecimal(unprefixed, integer(3600n)) };
            case Units.Coulomb:
                return { family: 'charge_C', coherentMagnitude: unprefixed };
            case Units.AmpereHour:
                return { family: 'charge_C', coherentMagnitude: multiplyDecimal(unprefixed, integer(3600n)) };
            case Units.Gram:
                return { family: 'mass_kg', coherentMagnitude: scaleDecimalByPowerOfTen(unprefixed, -3) };
            case Units.Tonne:
                return { family: 'mass_kg', coherentMagnitude: scaleDecimalByPowerOfTen(unprefixed, 3) };
            case Units.Second:
                return { family: 'time_s', coherentMagnitude: unprefixed };
            case Units.Minute:
                return { family: 'time_s', coherentMagnitude: multiplyDecimal(unprefixed, integer(60n)) };
            case Units.Hour:
                return { family: 'time_s', coherentMagnitude: multiplyDecimal(unprefixed, integer(3600n)) };
            case Units.Day:
                return { family: 'time_s', coherentMagnitude: multiplyDecimal(unprefixed, integer(86400n)) };
            case Units.CubicMeter:
                return { family: 'volume_m3', coherentMagnitude: unprefixed };
            case Units.Litre:
                return { family: 'volume_m3', coherentMagnitude: scaleDecimalByPowerOfTen(unprefixed, -3) };
            default:
                return { family: `named:${String(u.unit.id)}`, coherentMagnitude: unprefixed };
        }
    }

    if (sameUnitQuantity(u, CUBIC_METER_PRODUCT)) {
        return { family: 'volume_m3', coherentMagnitude: unprefixed };
    }

    const signature = [...u.factors]
        .map(f => `${String(f.unit.unit.id)}^${f.exponent.kind === 'integer' ? String(f.exponent.value) : `${String(f.exponent.numerator)}/${String(f.exponent.denominator)}`}`)
        .sort()
        .join('*');
    return { family: `product:${signature}`, coherentMagnitude: unprefixed };
}

/**
 * Represents a PTB D-SI v2.3.0 hybrid quantity (`si:hybrid` / `si:hybridType`),
 * which expresses one and the same physical quantity simultaneously in at least one coherent SI unit
 * and one or more additional legal/customary units (e.g. `\mega\joule` alongside `\kilo\watt\hour`).
 */
export class DSIHybrid<T extends IDSIQuantityNode = IDSIQuantityNode> {

    static readonly XML_NAME: QName = qname(DCCSchema.SI_NAMESPACE_URI, 'hybrid', 'si');

    readonly kind = 'hybrid' as const;
    readonly representations: readonly T[];

    constructor(representations: readonly T[]) {
        const first = representations[0];
        if (first === undefined) {
            throw new DSIError('ERR_DSI_QUANTITY_INVALID', 'A D-SI <si:hybrid> element must contain at least one representation.');
        }
        if (equalsQName(first.elementName, DSIHybrid.XML_NAME) ||
            representations.some(r => !equalsQName(r.elementName, first.elementName))) {
            throw new DSIError(
                'ERR_DSI_QUANTITY_INVALID',
                'All representations inside <si:hybrid> must share the exact same non-hybrid D-SI element type.',
            );
        }
        this.representations = Object.freeze([...representations]);
        Object.freeze(this);
    }

    get elementName(): QName {
        return DSIHybrid.XML_NAME;
    }

    static fromReals(...reals: readonly DSIReal[]): DSIHybrid<DSIReal> {
        return new DSIHybrid(reals);
    }

    /**
     * Attempts to extract a {@link MetrologicalValue} from this hybrid element,
     * preferring `preferredUnit` (e.g. `Units.WattHour` for EV charging energy) when present.
     */
    tryGetMetrologicalValue(preferredUnit?: number | UnitDefinition | UnitRef): MetrologicalValue | undefined {
        const targetRef: UnitRef | undefined = preferredUnit === undefined
            ? undefined
            : (typeof preferredUnit === 'number'
                ? unitById(preferredUnit)
                : ('kind' in preferredUnit ? preferredUnit : namedUnit(preferredUnit)));

        let fallback: MetrologicalValue | undefined;
        for (const item of this.representations) {
            if (!(item instanceof DSIReal)) {
                continue;
            }
            const mv = item.tryToMetrologicalValue({ allowStandardUncertaintyFallback: true });
            if (mv === undefined) {
                continue;
            }
            if (targetRef !== undefined && sameUnitQuantity(mv.unit, targetRef)) {
                return mv;
            }
            fallback ??= mv;
        }
        return fallback;
    }

    /**
     * Verifies that all recognized SI / E-Mobility {@link DSIReal} entries inside this `<si:hybrid>`
     * denote the same physical quantity within `relativeTolerance` (default `"0.000001"`),
     * evaluated in exact `bigint` decimal arithmetic (e.g. verifying `180.000 MJ` and `50.000 kWh` satisfy `1 kWh = 3.6 MJ`).
     */
    areRealsPhysicallyConsistent(relativeTolerance: DecimalInput = '0.000001'): boolean {
        const tol = toDecimalNumber(relativeTolerance);
        let referenceFamily: string | undefined;
        let referenceMagnitude: DecimalNumber | undefined;
        let checkedCount = 0;

        for (const item of this.representations) {
            if (!(item instanceof DSIReal)) {
                continue;
            }
            const mv = item.tryToMetrologicalValue({ allowStandardUncertaintyFallback: true });
            if (mv === undefined) {
                continue;
            }
            const { family, coherentMagnitude } = getCoherentSIFamilyAndMagnitude(mv);
            checkedCount += 1;

            if (referenceFamily === undefined || referenceMagnitude === undefined) {
                referenceFamily    = family;
                referenceMagnitude = coherentMagnitude;
                continue;
            }

            if (referenceFamily !== family) {
                return false;
            }

            const absRef = absDecimal(referenceMagnitude);
            const absMag = absDecimal(coherentMagnitude);
            const diff   = absDecimal(subtractDecimal(coherentMagnitude, referenceMagnitude));
            const scale  = compareDecimal(absRef, absMag) >= 0 ? absRef : absMag;

            if (isZero(scale)) {
                if (!isZero(diff)) {
                    return false;
                }
            } else if (compareDecimal(diff, multiplyDecimal(scale, tol)) > 0) {
                return false;
            }
        }

        return checkedCount >= 1;
    }

    toXml(): XmlElement {
        return createXmlElement(DSIHybrid.XML_NAME, {
            children: this.representations.map(r => r.toXml()),
        });
    }

}
