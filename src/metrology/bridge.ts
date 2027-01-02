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
    decimal,
    integer,
    metrologicalValue,
    uncertainty,
    unitById,
    type DecimalNumber,
    type MetrologicalValue,
    type Uncertainty,
    type UnitRef,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import type { DSIConstant } from '../dsi/constant.js';
import { DSIHybrid } from '../dsi/hybrid.js';
import {
    DSIRealListXmlList,
    type DSIRealList,
    type DSIRealListXmlListOptions,
} from '../dsi/lists.js';
import {
    multiplyPreservingScale,
    scaleDecimalByPowerOfTen,
} from '../dsi/number.js';
import { DSIQuantityKindPid, DSIUnitPid } from '../dsi/pids.js';
import { DSIQuantity, type AnyDSIQuantity } from '../dsi/quantity.js';
import { DSIReal, type DSIRealMetadata } from '../dsi/real.js';
import type { DSIUnivariateUncertainty } from '../dsi/uncertainty.js';
import { DSIUnit } from '../dsi/unit.js';
import type { XmlDocument, XmlElement } from '../xml/ast.js';
import { parseXml } from '../xml/parser.js';

const FACTOR_3_6: DecimalNumber   = decimal(36n, -1);
const FACTOR_60: DecimalNumber    = integer(60n);
const FACTOR_1000: DecimalNumber  = integer(1000n);
const FACTOR_3600: DecimalNumber  = integer(3600n);
const FACTOR_86400: DecimalNumber = integer(86400n);

function isMetrologicalValue(v: MetrologicalValue | UnitRef): v is MetrologicalValue {
    return 'value' in v && 'unit' in v && 'prefix' in v;
}

/**
 * Converts a {@link MetrologicalValue} or {@link UnitRef} into a PTB D-SI v2.3.0 {@link DSIUnit}.
 */
export function metrologicalToDSIUnit(
    valueOrUnit: MetrologicalValue | UnitRef,
    prefix: number = SIPrefix.None,
): DSIUnit {
    if (isMetrologicalValue(valueOrUnit)) {
        return DSIUnit.fromMetrological(valueOrUnit.unit, valueOrUnit.prefix);
    }
    return DSIUnit.fromMetrological(valueOrUnit, prefix);
}

/**
 * Formats a {@link MetrologicalValue} or {@link UnitRef} directly into its canonical PTB D-SI v2.3.0 unit string (e.g. `"\\kilo\\watt\\hour"`).
 */
export function metrologicalToDSIUnitString(
    valueOrUnit: MetrologicalValue | UnitRef,
    prefix: number = SIPrefix.None,
): string {
    return metrologicalToDSIUnit(valueOrUnit, prefix).text;
}

/**
 * Converts a {@link MetrologicalValue} into a PTB D-SI v2.3.0 {@link DSIReal},
 * preserving exact decimal scale, SI prefix, unit, and GUM measurement uncertainty.
 */
export function toDSIReal(value: MetrologicalValue, metadata?: DSIRealMetadata): DSIReal {
    return DSIReal.fromMetrologicalValue(value, metadata);
}

/**
 * Converts a {@link MetrologicalValue} directly into a schema-valid `<si:real>` {@link XmlElement}.
 */
export function toDSIRealElement(value: MetrologicalValue, metadata?: DSIRealMetadata): XmlElement {
    return DSIReal.fromMetrologicalValue(value, metadata).toXml();
}

/**
 * Parses an XML string, {@link XmlDocument}, {@link XmlElement}, {@link DSIReal}, {@link DSIHybrid}, or {@link DSIConstant}
 * and attempts to extract a {@link MetrologicalValue}.
 */
export function tryParseDSIRealToMetrologicalValue(
    input: string | XmlDocument | XmlElement | DSIReal | DSIHybrid<AnyDSIQuantity> | DSIConstant,
    options?: {
        readonly allowStandardUncertaintyFallback?: boolean | undefined;
        readonly registry?:                         UnitRegistry | undefined;
        readonly preferredUnit?:                    UnitRef | undefined;
        readonly preferredPrefix?:                  number | undefined;
    },
): MetrologicalValue | undefined {
    if (typeof input === 'string') {
        try {
            const doc  = parseXml(input);
            const real = DSIReal.tryParse(doc.root);
            return real?.tryToMetrologicalValue(options);
        } catch {
            return undefined;
        }
    }

    if ('root' in input) {
        const real = DSIReal.tryParse(input.root);
        return real?.tryToMetrologicalValue(options);
    }

    if (input.kind === 'element') {
        const parsed = DSIQuantity.tryParse(input);
        if (parsed === undefined) {
            return undefined;
        }
        if (parsed.kind === 'real' || parsed.kind === 'constant') {
            return parsed.tryToMetrologicalValue(options);
        }
        if (parsed.kind === 'hybrid') {
            return parsed.tryGetMetrologicalValue(options?.preferredUnit);
        }
        return undefined;
    }

    if (input.kind === 'real' || input.kind === 'constant') {
        return input.tryToMetrologicalValue(options);
    }

    return input.tryGetMetrologicalValue(options?.preferredUnit);
}

/**
 * Packs a non-empty list of {@link MetrologicalValue} readings into a compact D-SI v2.3.0
 * {@link DSIRealListXmlList} (`<si:realListXMLList>`), automatically collapsing identical units
 * into a single shared `<si:unitXMLList>` entry when all readings share the same D-SI unit.
 */
export function toDSIRealListXmlList(
    values: readonly MetrologicalValue[],
    metadata?: Omit<DSIRealListXmlListOptions, 'values' | 'units' | 'univariateUncertainties'>,
): DSIRealListXmlList {
    if (values.length === 0) {
        throw new DSIError('ERR_DSI_LIST_INVALID', 'toDSIRealListXmlList requires at least one MetrologicalValue.');
    }

    const reals     = values.map(v => DSIReal.fromMetrologicalValue(v));
    const unitTexts = reals.map(r => r.unit.text);
    const firstUnit = unitTexts[0];
    const allSame   = unitTexts.every(u => u === firstUnit);
    const anyUnc    = reals.some(r => r.uncertainty !== undefined);

    let univariateUncertainties: DSIUnivariateUncertainty[] | undefined;
    if (anyUnc) {
        if (!reals.every(r => r.uncertainty !== undefined)) {
            throw new DSIError(
                'ERR_DSI_LIST_INVALID',
                'D-SI <si:realListXMLList> requires either all readings or no readings to carry univariate uncertainty; use DSIRealList for mixed uncertainty entries.',
            );
        }
        univariateUncertainties = [];
        for (const r of reals) {
            if (r.uncertainty !== undefined) {
                univariateUncertainties.push(r.uncertainty);
            }
        }
    }

    return new DSIRealListXmlList({
        ...metadata,
        values:                  reals.map(r => r.value),
        units:                   allSame && firstUnit !== undefined ? [firstUnit] : reals.map(r => r.unit),
        univariateUncertainties,
    });
}

/**
 * Expands a {@link DSIRealListXmlList} or {@link DSIRealList} into an array of {@link MetrologicalValue}s,
 * returning `undefined` if any entry cannot be represented as a {@link MetrologicalValue}.
 */
export function tryToMetrologicalValues(
    list: DSIRealListXmlList | DSIRealList,
    options?: {
        readonly allowStandardUncertaintyFallback?: boolean | undefined;
        readonly registry?:                         UnitRegistry | undefined;
    },
): readonly MetrologicalValue[] | undefined {
    const reals = list instanceof DSIRealListXmlList ? list.expandToReals() : list.items;
    const out: MetrologicalValue[] = [];
    for (const r of reals) {
        const mv = r.tryToMetrologicalValue(options);
        if (mv === undefined) {
            return undefined;
        }
        out.push(mv);
    }
    return Object.freeze(out);
}

function scaleUncertainty(
    unc: Uncertainty | undefined,
    factorValue: DecimalNumber,
    powerOfTen = 0,
): Uncertainty | undefined {
    if (unc === undefined) {
        return undefined;
    }
    const mag = scaleDecimalByPowerOfTen(multiplyPreservingScale(unc.magnitude, factorValue), powerOfTen);
    return uncertainty({
        magnitude:           mag,
        coverageFactor:      unc.coverageFactor,
        coverageProbability: unc.coverageProbability,
        distribution:        unc.distribution,
        degreesOfFreedom:    unc.degreesOfFreedom,
    });
}

/**
 * Builds a PTB D-SI v2.3.0 `<si:hybrid>` pairing the coherent SI representation first with the
 * legal-metrology / Eichrecht representation second (e.g. `1.10 kWh` -> `[3.96 MJ, 1.10 kWh]`,
 * `500 Wh` -> `[1800000 J, 500 Wh]`, `100 Ah` -> `[360000 C, 100 Ah]`, `2.5 t` -> `[2500 kg, 2.5 t]`,
 * `50 l` -> `[0.050 m³, 50 l]`, `1.5 h` -> `[5400 s, 1.5 h]`).
 *
 * All conversions execute in **exact `bigint` decimal arithmetic** without binary floating-point rounding.
 */
export function toDSIHybridWithCoherentSI(
    value: MetrologicalValue,
    metadata?: DSIRealMetadata,
): DSIHybrid<DSIReal> {
    if (value.unit.kind !== 'named') {
        throw new DSIError(
            'ERR_DSI_HYBRID_INVALID',
            'toDSIHybridWithCoherentSI requires a named non-SI unit (such as Wh, Ah, t, l, min, h, d).',
        );
    }

    const unitId = value.unit.unit.id;
    const prefix = value.prefix;

    // 1. Electrical / thermal energy: Wh -> J (or MJ for kWh, GJ for MWh)
    if (unitId === Units.WattHour) {
        const qk = metadata?.quantityKind ?? DSIQuantityKindPid.QUDTEnergy;
        let coherentMv: MetrologicalValue;
        let coherentUnitPid: DSIUnitPid | undefined;
        let legalUnitPid: DSIUnitPid | undefined;

        if (prefix === SIPrefix.Kilo) {
            coherentMv = metrologicalValue({
                value:       multiplyPreservingScale(value.value, FACTOR_3_6),
                unit:        unitById(Units.Joule),
                prefix:      SIPrefix.Mega,
                uncertainty: scaleUncertainty(value.uncertainty, FACTOR_3_6),
            });
            legalUnitPid = DSIUnitPid.QUDTKilowattHour;
        } else if (prefix === SIPrefix.Mega) {
            coherentMv = metrologicalValue({
                value:       multiplyPreservingScale(value.value, FACTOR_3_6),
                unit:        unitById(Units.Joule),
                prefix:      SIPrefix.Giga,
                uncertainty: scaleUncertainty(value.uncertainty, FACTOR_3_6),
            });
        } else {
            coherentMv = metrologicalValue({
                value:       scaleDecimalByPowerOfTen(multiplyPreservingScale(value.value, FACTOR_3600), prefix),
                unit:        unitById(Units.Joule),
                prefix:      SIPrefix.None,
                uncertainty: scaleUncertainty(value.uncertainty, FACTOR_3600, prefix),
            });
            coherentUnitPid = DSIUnitPid.SIDFJoule;
            if (prefix === SIPrefix.None) {
                legalUnitPid = DSIUnitPid.QUDTWattHour;
            }
        }

        const coherentReal = DSIReal.fromMetrologicalValue(coherentMv, {
            ...metadata,
            uniqueId:     undefined,
            quantityKind: qk,
            unitPid:      coherentUnitPid,
        });
        const legalReal = DSIReal.fromMetrologicalValue(value, {
            ...metadata,
            quantityKind: qk,
            unitPid:      metadata?.unitPid ?? legalUnitPid,
        });
        return new DSIHybrid([coherentReal, legalReal]);
    }

    // 2. Electric charge: Ah -> C
    if (unitId === Units.AmpereHour) {
        const qk = metadata?.quantityKind ?? DSIQuantityKindPid.QUDTElectricCharge;
        const coherentMv = prefix === SIPrefix.Milli
            ? metrologicalValue({
                  value:       multiplyPreservingScale(value.value, FACTOR_3_6),
                  unit:        unitById(Units.Coulomb),
                  prefix:      SIPrefix.None,
                  uncertainty: scaleUncertainty(value.uncertainty, FACTOR_3_6),
              })
            : metrologicalValue({
                  value:       scaleDecimalByPowerOfTen(multiplyPreservingScale(value.value, FACTOR_3600), prefix),
                  unit:        unitById(Units.Coulomb),
                  prefix:      SIPrefix.None,
                  uncertainty: scaleUncertainty(value.uncertainty, FACTOR_3600, prefix),
              });

        const coherentReal = DSIReal.fromMetrologicalValue(coherentMv, {
            ...metadata,
            uniqueId:     undefined,
            quantityKind: qk,
            unitPid:      DSIUnitPid.SIDFCoulomb,
        });
        const legalReal = DSIReal.fromMetrologicalValue(value, {
            ...metadata,
            quantityKind: qk,
            unitPid:      metadata?.unitPid ?? (prefix === SIPrefix.None ? DSIUnitPid.QUDTAmpereHour : undefined),
        });
        return new DSIHybrid([coherentReal, legalReal]);
    }

    // 3. Mass: t (tonne) -> kg (\kilogram)
    if (unitId === Units.Tonne) {
        const qk = metadata?.quantityKind ?? DSIQuantityKindPid.QUDTMass;
        const kgVal = scaleDecimalByPowerOfTen(multiplyPreservingScale(value.value, FACTOR_1000), prefix);
        const kgUnc = scaleUncertainty(value.uncertainty, FACTOR_1000, prefix);
        const coherentMv = metrologicalValue({
            value:       kgVal,
            unit:        unitById(Units.Gram),
            prefix:      SIPrefix.Kilo,
            uncertainty: kgUnc,
        });

        const coherentReal = DSIReal.fromMetrologicalValue(coherentMv, {
            ...metadata,
            uniqueId:     undefined,
            quantityKind: qk,
            unitPid:      DSIUnitPid.SIDFKilogram,
        });
        const legalReal = DSIReal.fromMetrologicalValue(value, {
            ...metadata,
            quantityKind: qk,
        });
        return new DSIHybrid([coherentReal, legalReal]);
    }

    // 4. Volume: l (litre) -> m³ (\metre\tothe{3}, 1 l = 10^-3 m³)
    if (unitId === Units.Litre) {
        const m3Mv = metrologicalValue({
            value:       scaleDecimalByPowerOfTen(value.value, prefix - 3),
            unit:        unitById(Units.CubicMeter),
            prefix:      SIPrefix.None,
            uncertainty: scaleUncertainty(value.uncertainty, integer(1n), prefix - 3),
        });
        const coherentReal = DSIReal.fromMetrologicalValue(m3Mv, {
            ...metadata,
            uniqueId: undefined,
            unitPid:  DSIUnitPid.SIDFCubicMetre,
        });
        const legalReal = DSIReal.fromMetrologicalValue(value, metadata);
        return new DSIHybrid([coherentReal, legalReal]);
    }

    // 5. Time: min / h / d -> s (\second)
    if (unitId === Units.Minute || unitId === Units.Hour || unitId === Units.Day) {
        const qk     = metadata?.quantityKind ?? DSIQuantityKindPid.QUDTTime;
        const factor = unitId === Units.Minute ? FACTOR_60 : (unitId === Units.Hour ? FACTOR_3600 : FACTOR_86400);
        const secMv  = metrologicalValue({
            value:       scaleDecimalByPowerOfTen(multiplyPreservingScale(value.value, factor), prefix),
            unit:        unitById(Units.Second),
            prefix:      SIPrefix.None,
            uncertainty: scaleUncertainty(value.uncertainty, factor, prefix),
        });
        const coherentReal = DSIReal.fromMetrologicalValue(secMv, {
            ...metadata,
            uniqueId:     undefined,
            quantityKind: qk,
            unitPid:      DSIUnitPid.SIDFSecond,
        });
        const legalReal = DSIReal.fromMetrologicalValue(value, {
            ...metadata,
            quantityKind: qk,
        });
        return new DSIHybrid([coherentReal, legalReal]);
    }

    throw new DSIError(
        'ERR_DSI_HYBRID_INVALID',
        `Unit '${value.unit.unit.symbol}' does not require or have a non-SI-to-coherent-SI <si:hybrid> pairing rule.`,
    );
}
