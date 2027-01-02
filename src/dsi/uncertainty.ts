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

import { checkDimension } from '../metrology/limits.js';
import {
    compareDecimal,
    exponentOf,
    mantissaOf,
    isNegative,
    isZero,
    uncertainty,
    type DecimalNumber,
    type Uncertainty,
    type UncertaintyDistribution,
} from '@vanaheimr/metrological-cbor';
import { DSIError } from '../errors.js';
import { positiveSemidefinite } from './exact.js';
import { DCCSchema } from '../schemas/dccSchema.js';
import {
    childElement,
    childElements,
    childText,
    createXmlElement,
    qname,
    textElement,
    type XmlElement,
} from '../xml/ast.js';
import {
    DECIMAL_ONE,
    formatDSICorrelation,
    formatDSIDecimal,
    formatDSIDof,
    formatDSIProbability,
    joinXmlList,
    splitXmlList,
    toDecimalNumber,
    tryParseDSICorrelation,
    tryParseDSIDecimal,
    tryParseDSIDecimalList,
    tryParseDSIDof,
    tryParseDSIProbability,
    type DSICorrelationValue,
    type DSIDegreesOfFreedom,
    type DSIProbability,
    type DecimalInput,
} from './number.js';
import { toDSIUnit, type DSIUnit, type DSIUnitInput } from './unit.js';

export function parseDSIDistribution(text: string | undefined): UncertaintyDistribution | undefined {
    if (text === undefined) {
        return undefined;
    }
    switch (text.trim().toLowerCase()) {
        case 'normal':
        case 'gaussian':
            return 'normal';
        case 'rectangular':
        case 'uniform':
            return 'rectangular';
        case 'triangular':
            return 'triangular';
        case 'u-shaped':
        case 'u-shape':
        case 'arcsine':
            return 'u-shaped';
        case 'student-t':
        case 't':
            return 'student-t';
        default:
            return undefined;
    }
}

function finitePositiveDof(dof: DSIDegreesOfFreedom | undefined): DecimalNumber | undefined {
    if (dof === undefined || dof === 'NaN' || dof === 'INF') {
        return undefined;
    }
    return isNegative(dof) || isZero(dof) ? undefined : dof;
}

function finitePositiveProbability(prob: DSIProbability | undefined): DecimalNumber | undefined {
    if (prob === undefined || prob === 'NaN') {
        return undefined;
    }
    return isNegative(prob) || isZero(prob) || compareDecimal(prob, DECIMAL_ONE) > 0 ? undefined : prob;
}

/**
 * D-SI v2.3.0 correlation list (`si:correlationsType`), linking a measurement uncertainty
 * to correlated input quantities via correlation coefficients in `[-1, 1]` (or `'NaN'`).
 */
export class DSICorrelations {

    readonly values:                readonly DSICorrelationValue[];
    readonly correlatedQuantityIds: readonly string[];

    constructor(values: readonly DecimalInput[], correlatedQuantityIds: readonly string[]) {
        if (values.length === 0 || values.length !== correlatedQuantityIds.length) {
            throw new DSIError(
                'ERR_DSI_UNCERTAINTY_INVALID',
                'Correlation values and correlatedQuantityIds must be non-empty and have identical counts.',
            );
        }
        const parsedValues: DSICorrelationValue[] = values.map(v => {
            if (v === 'NaN') {
                return 'NaN';
            }
            const dec = toDecimalNumber(v);
            if (compareDecimal(dec, toDecimalNumber(-1)) < 0 || compareDecimal(dec, DECIMAL_ONE) > 0) {
                throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', `Correlation coefficient '${formatDSIDecimal(dec)}' must lie in [-1, 1].`);
            }
            return dec;
        });

        for (const id of correlatedQuantityIds) {
            if (id.trim().length === 0 || /\s/.test(id.trim())) {
                throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', `Invalid correlatedQuantityID '${id}': must be non-empty without whitespace.`);
            }
        }

        this.values                = Object.freeze(parsedValues);
        this.correlatedQuantityIds = Object.freeze(correlatedQuantityIds.map(id => id.trim()));
        Object.freeze(this);
    }

    toXml(): XmlElement {
        const si = DCCSchema.SI_NAMESPACE_URI;
        return createXmlElement(qname(si, 'correlations', 'si'), {
            children: [
                textElement(si, 'valueCorrelation', 'si', joinXmlList(this.values.map(formatDSICorrelation))),
                textElement(si, 'correlatedQuantityID', 'si', joinXmlList(this.correlatedQuantityIds)),
            ],
        });
    }

    static tryParse(element: XmlElement): DSICorrelations | undefined {
        const si        = DCCSchema.SI_NAMESPACE_URI;
        const valTokens = splitXmlList(childText(element, si, 'valueCorrelation'));
        const idTokens  = splitXmlList(childText(element, si, 'correlatedQuantityID'));

        if (valTokens.length === 0 || valTokens.length !== idTokens.length) {
            return undefined;
        }

        const vals: DSICorrelationValue[] = [];
        for (const tok of valTokens) {
            const c = tryParseDSICorrelation(tok);
            if (c === undefined) {
                return undefined;
            }
            vals.push(c);
        }

        try {
            return new DSICorrelations(vals, idTokens);
        } catch {
            return undefined;
        }
    }

}

function appendCommonOptionalUncertaintyChildren(
    children: XmlElement[],
    distribution: string | undefined,
    distrParameter1: DecimalNumber | undefined,
    distrParameter2: DecimalNumber | undefined,
    degreesOfFreedom: DSIDegreesOfFreedom | undefined,
    correlations: DSICorrelations | undefined,
): void {
    const si = DCCSchema.SI_NAMESPACE_URI;
    if (distribution !== undefined && distribution.trim().length > 0) {
        children.push(textElement(si, 'distribution', 'si', distribution.trim()));
    }
    if (distrParameter1 !== undefined) {
        children.push(textElement(si, 'distrParameter1', 'si', formatDSIDecimal(distrParameter1)));
    }
    if (distrParameter2 !== undefined) {
        children.push(textElement(si, 'distrParameter2', 'si', formatDSIDecimal(distrParameter2)));
    }
    if (degreesOfFreedom !== undefined) {
        children.push(textElement(si, 'degreesOfFreedom', 'si', formatDSIDof(degreesOfFreedom)));
    }
    if (correlations !== undefined) {
        children.push(correlations.toXml());
    }
}

function tryReadCommonOptionalUncertaintyFields(element: XmlElement): {
    readonly ok: boolean;
    readonly distribution?: string | undefined;
    readonly distributionParameter1?: DecimalNumber | undefined;
    readonly distributionParameter2?: DecimalNumber | undefined;
    readonly degreesOfFreedom?: DSIDegreesOfFreedom | undefined;
    readonly correlations?: DSICorrelations | undefined;
} {
    const si = DCCSchema.SI_NAMESPACE_URI;

    const dofRes = tryParseDSIDof(childText(element, si, 'degreesOfFreedom'));
    if (!dofRes.ok) {
        return { ok: false };
    }

    let p1: DecimalNumber | undefined;
    const p1El = childElement(element, si, 'distrParameter1');
    if (p1El !== undefined) {
        p1 = tryParseDSIDecimal(childText(element, si, 'distrParameter1'));
        if (p1 === undefined) {
            return { ok: false };
        }
    }

    let p2: DecimalNumber | undefined;
    const p2El = childElement(element, si, 'distrParameter2');
    if (p2El !== undefined) {
        p2 = tryParseDSIDecimal(childText(element, si, 'distrParameter2'));
        if (p2 === undefined) {
            return { ok: false };
        }
    }

    let correlations: DSICorrelations | undefined;
    const corrEl = childElement(element, si, 'correlations');
    if (corrEl !== undefined) {
        correlations = DSICorrelations.tryParse(corrEl);
        if (correlations === undefined) {
            return { ok: false };
        }
    }

    return {
        ok:                     true,
        distribution:           childText(element, si, 'distribution'),
        distributionParameter1: p1,
        distributionParameter2: p2,
        degreesOfFreedom:       dofRes.value,
        correlations,
    };
}

/**
 * Options for constructing a {@link DSIStandardMU}.
 */
export interface DSIStandardMUOptions {
    readonly valueStandardMU:         DecimalInput;
    readonly distribution?:           string | undefined;
    readonly distributionParameter1?: DecimalInput | undefined;
    readonly distributionParameter2?: DecimalInput | undefined;
    readonly degreesOfFreedom?:       DecimalInput | undefined;
    readonly correlations?:           DSICorrelations | undefined;
}

/**
 * D-SI v2.3.0 standard measurement uncertainty (`si:standardMUType`).
 */
export class DSIStandardMU {

    readonly kind = 'standardMU' as const;
    readonly valueStandardMU:        DecimalNumber;
    readonly distribution:           string | undefined;
    readonly distributionParameter1: DecimalNumber | undefined;
    readonly distributionParameter2: DecimalNumber | undefined;
    readonly degreesOfFreedom:       DSIDegreesOfFreedom | undefined;
    readonly correlations:           DSICorrelations | undefined;

    constructor(options: DSIStandardMUOptions | DecimalInput) {
        const opts: DSIStandardMUOptions = typeof options === 'object' && 'valueStandardMU' in options
            ? options
            : { valueStandardMU: options };

        const val = toDecimalNumber(opts.valueStandardMU);
        if (isNegative(val)) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'Standard measurement uncertainty must not be negative.');
        }

        const dof = opts.degreesOfFreedom === undefined || opts.degreesOfFreedom === 'INF' || opts.degreesOfFreedom === 'NaN'
            ? opts.degreesOfFreedom
            : toDecimalNumber(opts.degreesOfFreedom);
        if (dof !== undefined && dof !== 'INF' && dof !== 'NaN' && compareDecimal(dof, DECIMAL_ONE) < 0) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'D-SI degreesOfFreedom must be >= 1.');
        }

        this.valueStandardMU        = val;
        this.distribution           = opts.distribution;
        this.distributionParameter1 = opts.distributionParameter1 !== undefined ? toDecimalNumber(opts.distributionParameter1) : undefined;
        this.distributionParameter2 = opts.distributionParameter2 !== undefined ? toDecimalNumber(opts.distributionParameter2) : undefined;
        this.degreesOfFreedom       = dof;
        this.correlations           = opts.correlations;
        Object.freeze(this);
    }

    toChoiceElement(): XmlElement {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const children = [textElement(si, 'valueStandardMU', 'si', formatDSIDecimal(this.valueStandardMU))];
        appendCommonOptionalUncertaintyChildren(
            children,
            this.distribution,
            this.distributionParameter1,
            this.distributionParameter2,
            this.degreesOfFreedom,
            this.correlations,
        );
        return createXmlElement(qname(si, 'standardMU', 'si'), { children });
    }

    toContainerElement(containerLocalName = 'measurementUncertaintyUnivariate'): XmlElement {
        return createXmlElement(qname(DCCSchema.SI_NAMESPACE_URI, containerLocalName, 'si'), {
            children: [this.toChoiceElement()],
        });
    }

    tryToMetrologicalUncertainty(_allowStandardFallback = false): Uncertainty | undefined {
        const dist = parseDSIDistribution(this.distribution);
        if (this.distribution !== undefined && this.distribution.trim().length > 0 && dist === undefined) {
            return undefined;
        }
        return uncertainty({
            magnitude:        this.valueStandardMU,
            distribution:     dist,
            degreesOfFreedom: finitePositiveDof(this.degreesOfFreedom),
        });
    }

    static tryParse(element: XmlElement): DSIStandardMU | undefined {
        const si   = DCCSchema.SI_NAMESPACE_URI;
        const uVal = tryParseDSIDecimal(childText(element, si, 'valueStandardMU'));
        if (uVal === undefined || isNegative(uVal)) {
            return undefined;
        }
        const common = tryReadCommonOptionalUncertaintyFields(element);
        if (!common.ok) {
            return undefined;
        }
        try {
            return new DSIStandardMU({
                valueStandardMU:        uVal,
                distribution:           common.distribution,
                distributionParameter1: common.distributionParameter1,
                distributionParameter2: common.distributionParameter2,
                degreesOfFreedom:       common.degreesOfFreedom,
                correlations:           common.correlations,
            });
        } catch {
            return undefined;
        }
    }

}

/**
 * Options for constructing a {@link DSIExpandedMU}.
 */
export interface DSIExpandedMUOptions {
    /** Preserve the deprecated D-SI expandedUnc representation. */
    readonly legacy?: boolean | undefined;
    readonly valueExpandedMU:         DecimalInput;
    readonly coverageFactor:          DecimalInput;
    readonly coverageProbability?:    DecimalInput | undefined;
    readonly distribution?:           string | undefined;
    readonly distributionParameter1?: DecimalInput | undefined;
    readonly distributionParameter2?: DecimalInput | undefined;
    readonly degreesOfFreedom?:       DecimalInput | undefined;
    readonly correlations?:           DSICorrelations | undefined;
}

/**
 * D-SI v2.3.0 expanded measurement uncertainty (`si:expandedMUType`).
 */
export class DSIExpandedMU {
    readonly legacy: boolean;

    readonly kind = 'expandedMU' as const;
    readonly valueExpandedMU:        DecimalNumber;
    readonly coverageFactor:         DecimalNumber;
    readonly coverageProbability:    DSIProbability | undefined;
    readonly distribution:           string | undefined;
    readonly distributionParameter1: DecimalNumber | undefined;
    readonly distributionParameter2: DecimalNumber | undefined;
    readonly degreesOfFreedom:       DSIDegreesOfFreedom | undefined;
    readonly correlations:           DSICorrelations | undefined;

    constructor(options: DSIExpandedMUOptions) {
        this.legacy = options.legacy ?? false;
        if (this.legacy && (options.distributionParameter1 !== undefined || options.distributionParameter2 !== undefined ||
            options.degreesOfFreedom !== undefined || options.correlations !== undefined)) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'Unsupported fields in deprecated D-SI uncertainty.');
        }
        const val = toDecimalNumber(options.valueExpandedMU);
        const k   = toDecimalNumber(options.coverageFactor);

        if (isNegative(val)) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'Expanded measurement uncertainty must not be negative.');
        }
        if (compareDecimal(k, DECIMAL_ONE) < 0) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'D-SI v2.3.0 expandedMU coverageFactor must be >= 1.');
        }

        let prob: DSIProbability | undefined;
        if (options.coverageProbability !== undefined) {
            if (options.coverageProbability === 'NaN') {
                prob = 'NaN';
            } else {
                const pDec = toDecimalNumber(options.coverageProbability);
                if (isNegative(pDec) || compareDecimal(pDec, DECIMAL_ONE) > 0) {
                    throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'coverageProbability must lie in [0, 1].');
                }
                prob = pDec;
            }
        }

        const dof = options.degreesOfFreedom === undefined || options.degreesOfFreedom === 'INF' || options.degreesOfFreedom === 'NaN'
            ? options.degreesOfFreedom
            : toDecimalNumber(options.degreesOfFreedom);
        if (dof !== undefined && dof !== 'INF' && dof !== 'NaN' && compareDecimal(dof, DECIMAL_ONE) < 0) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'D-SI degreesOfFreedom must be >= 1.');
        }

        this.valueExpandedMU        = val;
        this.coverageFactor         = k;
        this.coverageProbability    = prob;
        this.distribution           = options.distribution;
        this.distributionParameter1 = options.distributionParameter1 !== undefined ? toDecimalNumber(options.distributionParameter1) : undefined;
        this.distributionParameter2 = options.distributionParameter2 !== undefined ? toDecimalNumber(options.distributionParameter2) : undefined;
        this.degreesOfFreedom       = dof;
        this.correlations           = options.correlations;
        Object.freeze(this);
    }

    toChoiceElement(): XmlElement {
        const si = DCCSchema.SI_NAMESPACE_URI;
        const children = [
            textElement(si, this.legacy ? 'uncertainty' : 'valueExpandedMU', 'si', formatDSIDecimal(this.valueExpandedMU)),
            textElement(si, 'coverageFactor', 'si', formatDSIDecimal(this.coverageFactor)),
            textElement(si, 'coverageProbability', 'si', formatDSIProbability(this.coverageProbability)),
        ];
        appendCommonOptionalUncertaintyChildren(
            children,
            this.distribution,
            this.distributionParameter1,
            this.distributionParameter2,
            this.degreesOfFreedom,
            this.correlations,
        );
        return createXmlElement(qname(si, this.legacy ? 'expandedUnc' : 'expandedMU', 'si'), { children });
    }

    toContainerElement(containerLocalName = 'measurementUncertaintyUnivariate'): XmlElement {
        return createXmlElement(qname(DCCSchema.SI_NAMESPACE_URI, containerLocalName, 'si'), {
            children: [this.toChoiceElement()],
        });
    }

    tryToMetrologicalUncertainty(_allowStandardFallback = false): Uncertainty | undefined {
        const dist = parseDSIDistribution(this.distribution);
        if (this.distribution !== undefined && this.distribution.trim().length > 0 && dist === undefined) {
            return undefined;
        }
        return uncertainty({
            magnitude:           this.valueExpandedMU,
            coverageFactor:      this.coverageFactor,
            coverageProbability: finitePositiveProbability(this.coverageProbability),
            distribution:        dist,
            degreesOfFreedom:    finitePositiveDof(this.degreesOfFreedom),
        });
    }

    static tryParse(element: XmlElement): DSIExpandedMU | undefined {
        const si   = DCCSchema.SI_NAMESPACE_URI;
        const legacy = element.name.localName === 'expandedUnc';
        const uVal = tryParseDSIDecimal(childText(element, si, legacy ? 'uncertainty' : 'valueExpandedMU'));
        const kVal = tryParseDSIDecimal(childText(element, si, 'coverageFactor'));
        const prob = tryParseDSIProbability(childText(element, si, 'coverageProbability'));

        if (uVal === undefined || isNegative(uVal) ||
            kVal === undefined || compareDecimal(kVal, DECIMAL_ONE) < 0 ||
            prob === undefined) {
            return undefined;
        }

        const common = tryReadCommonOptionalUncertaintyFields(element);
        if (!common.ok) {
            return undefined;
        }

        try {
            return new DSIExpandedMU({
                legacy,
                valueExpandedMU:        uVal,
                coverageFactor:         kVal,
                coverageProbability:    prob === 'NaN' ? undefined : prob,
                distribution:           common.distribution,
                distributionParameter1: common.distributionParameter1,
                distributionParameter2: common.distributionParameter2,
                degreesOfFreedom:       common.degreesOfFreedom,
                correlations:           common.correlations,
            });
        } catch {
            return undefined;
        }
    }

}

/**
 * Options for constructing a {@link DSICoverageIntervalMU}.
 */
export interface DSICoverageIntervalMUOptions {
    /** Preserve the deprecated D-SI coverageInterval representation. */
    readonly legacy?: boolean | undefined;
    readonly valueStandardMU:         DecimalInput;
    readonly intervalMin:             DecimalInput;
    readonly intervalMax:             DecimalInput;
    readonly coverageProbability?:    DecimalInput | undefined;
    readonly distribution?:           string | undefined;
    readonly distributionParameter1?: DecimalInput | undefined;
    readonly distributionParameter2?: DecimalInput | undefined;
    readonly degreesOfFreedom?:       DecimalInput | undefined;
    readonly correlations?:           DSICorrelations | undefined;
}

/**
 * D-SI v2.3.0 coverage interval measurement uncertainty (`si:coverageIntervalMUType`),
 * supporting asymmetric coverage intervals `[intervalMin, intervalMax]`.
 */
export class DSICoverageIntervalMU {
    readonly legacy: boolean;

    readonly kind = 'coverageIntervalMU' as const;
    readonly valueStandardMU:        DecimalNumber;
    readonly intervalMin:            DecimalNumber;
    readonly intervalMax:            DecimalNumber;
    readonly coverageProbability:    DSIProbability | undefined;
    readonly distribution:           string | undefined;
    readonly distributionParameter1: DecimalNumber | undefined;
    readonly distributionParameter2: DecimalNumber | undefined;
    readonly degreesOfFreedom:       DSIDegreesOfFreedom | undefined;
    readonly correlations:           DSICorrelations | undefined;

    constructor(options: DSICoverageIntervalMUOptions) {
        this.legacy = options.legacy ?? false;
        if (this.legacy && (options.distributionParameter1 !== undefined || options.distributionParameter2 !== undefined ||
            options.degreesOfFreedom !== undefined || options.correlations !== undefined)) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'Unsupported fields in deprecated D-SI uncertainty.');
        }
        const uStd = toDecimalNumber(options.valueStandardMU);
        const min  = toDecimalNumber(options.intervalMin);
        const max  = toDecimalNumber(options.intervalMax);

        if (isNegative(uStd)) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'Standard measurement uncertainty must not be negative.');
        }

        let prob: DSIProbability | undefined;
        if (options.coverageProbability !== undefined) {
            if (options.coverageProbability === 'NaN') {
                prob = 'NaN';
            } else {
                const pDec = toDecimalNumber(options.coverageProbability);
                if (isNegative(pDec) || compareDecimal(pDec, DECIMAL_ONE) > 0) {
                    throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'coverageProbability must lie in [0, 1].');
                }
                prob = pDec;
            }
        }

        const dof = options.degreesOfFreedom === undefined || options.degreesOfFreedom === 'INF' || options.degreesOfFreedom === 'NaN'
            ? options.degreesOfFreedom
            : toDecimalNumber(options.degreesOfFreedom);

        this.valueStandardMU        = uStd;
        this.intervalMin            = min;
        this.intervalMax            = max;
        this.coverageProbability    = prob;
        this.distribution           = options.distribution;
        this.distributionParameter1 = options.distributionParameter1 !== undefined ? toDecimalNumber(options.distributionParameter1) : undefined;
        this.distributionParameter2 = options.distributionParameter2 !== undefined ? toDecimalNumber(options.distributionParameter2) : undefined;
        this.degreesOfFreedom       = dof;
        this.correlations           = options.correlations;
        Object.freeze(this);
    }

    toChoiceElement(): XmlElement {
        const si = DCCSchema.SI_NAMESPACE_URI;
        const children = [
            textElement(si, this.legacy ? 'standardUnc' : 'valueStandardMU', 'si', formatDSIDecimal(this.valueStandardMU)),
            textElement(si, 'intervalMin', 'si', formatDSIDecimal(this.intervalMin)),
            textElement(si, 'intervalMax', 'si', formatDSIDecimal(this.intervalMax)),
            textElement(si, 'coverageProbability', 'si', formatDSIProbability(this.coverageProbability)),
        ];
        appendCommonOptionalUncertaintyChildren(
            children,
            this.distribution,
            this.distributionParameter1,
            this.distributionParameter2,
            this.degreesOfFreedom,
            this.correlations,
        );
        return createXmlElement(qname(si, this.legacy ? 'coverageInterval' : 'coverageIntervalMU', 'si'), { children });
    }

    toContainerElement(containerLocalName = 'measurementUncertaintyUnivariate'): XmlElement {
        return createXmlElement(qname(DCCSchema.SI_NAMESPACE_URI, containerLocalName, 'si'), {
            children: [this.toChoiceElement()],
        });
    }

    tryToMetrologicalUncertainty(allowStandardFallback = false): Uncertainty | undefined {
        if (!allowStandardFallback) {
            return undefined;
        }
        return uncertainty({
            magnitude:        this.valueStandardMU,
            distribution:     parseDSIDistribution(this.distribution),
            degreesOfFreedom: finitePositiveDof(this.degreesOfFreedom),
        });
    }

    static tryParse(element: XmlElement): DSICoverageIntervalMU | undefined {
        const si     = DCCSchema.SI_NAMESPACE_URI;
        const legacy = element.name.localName === 'coverageInterval';
        const uVal = tryParseDSIDecimal(childText(element, si, legacy ? 'standardUnc' : 'valueStandardMU'));
        const minVal = tryParseDSIDecimal(childText(element, si, 'intervalMin'));
        const maxVal = tryParseDSIDecimal(childText(element, si, 'intervalMax'));
        const prob   = tryParseDSIProbability(childText(element, si, 'coverageProbability'));

        if (uVal === undefined || isNegative(uVal) || minVal === undefined || maxVal === undefined || prob === undefined) {
            return undefined;
        }

        const common = tryReadCommonOptionalUncertaintyFields(element);
        if (!common.ok) {
            return undefined;
        }

        try {
            return new DSICoverageIntervalMU({
                legacy,
                valueStandardMU:        uVal,
                intervalMin:            minVal,
                intervalMax:            maxVal,
                coverageProbability:    prob === 'NaN' ? undefined : prob,
                distribution:           common.distribution,
                distributionParameter1: common.distributionParameter1,
                distributionParameter2: common.distributionParameter2,
                degreesOfFreedom:       common.degreesOfFreedom,
                correlations:           common.correlations,
            });
        } catch {
            return undefined;
        }
    }

}

/**
 * Options for constructing a {@link DSIDependenciesMU}.
 */
export interface DSIDependenciesMUOptions {
    readonly inputQuantityIds:           readonly string[];
    readonly valueContributionsMU:       readonly DecimalInput[];
    readonly valueStandardMU?:           DecimalInput | undefined;
    readonly labels?:                    readonly string[] | undefined;
    readonly effectiveDegreesOfFreedom?: DecimalInput | undefined;
}

/**
 * D-SI v2.3.0 dependency-based uncertainty propagation model (`si:dependenciesMUType`),
 * expressing uncertainty contributions $c_i \cdot u_i$ linked to input quantity IDs.
 */
export class DSIDependenciesMU {

    readonly kind = 'dependenciesMU' as const;
    readonly inputQuantityIds:          readonly string[];
    readonly valueContributionsMU:      readonly DecimalNumber[];
    readonly valueStandardMU:           DecimalNumber | undefined;
    readonly labels:                    readonly string[] | undefined;
    readonly effectiveDegreesOfFreedom: DSIDegreesOfFreedom | undefined;

    constructor(options: DSIDependenciesMUOptions) {
        if (options.inputQuantityIds.length === 0 || options.inputQuantityIds.length !== options.valueContributionsMU.length) {
            throw new DSIError(
                'ERR_DSI_UNCERTAINTY_INVALID',
                'inputQuantityIds and valueContributionsMU must be non-empty and have matching counts.',
            );
        }
        for (const id of options.inputQuantityIds) {
            if (id.trim().length === 0 || /\s/.test(id.trim())) {
                throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', `Invalid inputQuantityID '${id}'.`);
            }
        }

        const uStd = options.valueStandardMU !== undefined ? toDecimalNumber(options.valueStandardMU) : undefined;
        if (uStd !== undefined && isNegative(uStd)) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'valueStandardMU must not be negative.');
        }

        const dof = options.effectiveDegreesOfFreedom === undefined ||
                    options.effectiveDegreesOfFreedom === 'INF' ||
                    options.effectiveDegreesOfFreedom === 'NaN'
            ? options.effectiveDegreesOfFreedom
            : toDecimalNumber(options.effectiveDegreesOfFreedom);

        this.inputQuantityIds          = Object.freeze(options.inputQuantityIds.map(s => s.trim()));
        this.valueContributionsMU      = Object.freeze(options.valueContributionsMU.map(toDecimalNumber));
        this.valueStandardMU           = uStd;
        this.labels                    = options.labels !== undefined ? Object.freeze([...options.labels]) : undefined;
        this.effectiveDegreesOfFreedom = dof;
        Object.freeze(this);
    }

    toChoiceElement(): XmlElement {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const children: XmlElement[] = [];

        if (this.valueStandardMU !== undefined) {
            children.push(textElement(si, 'valueStandardMU', 'si', formatDSIDecimal(this.valueStandardMU)));
        }
        if (this.labels !== undefined && this.labels.length > 0) {
            children.push(textElement(si, 'label', 'si', joinXmlList(this.labels)));
        }
        children.push(textElement(si, 'inputQuantityID', 'si', joinXmlList(this.inputQuantityIds)));
        children.push(textElement(si, 'valueContributionMU', 'si', joinXmlList(this.valueContributionsMU.map(formatDSIDecimal))));
        if (this.effectiveDegreesOfFreedom !== undefined) {
            children.push(textElement(si, 'effectiveDegreesOfFreedom', 'si', formatDSIDof(this.effectiveDegreesOfFreedom)));
        }
        return createXmlElement(qname(si, 'dependenciesMU', 'si'), { children });
    }

    toContainerElement(containerLocalName = 'measurementUncertaintyUnivariate'): XmlElement {
        return createXmlElement(qname(DCCSchema.SI_NAMESPACE_URI, containerLocalName, 'si'), {
            children: [this.toChoiceElement()],
        });
    }

    tryToMetrologicalUncertainty(allowStandardFallback = false): Uncertainty | undefined {
        if (!allowStandardFallback || this.valueStandardMU === undefined) {
            return undefined;
        }
        return uncertainty({
            magnitude:        this.valueStandardMU,
            degreesOfFreedom: finitePositiveDof(this.effectiveDegreesOfFreedom),
        });
    }

    static tryParse(element: XmlElement): DSIDependenciesMU | undefined {
        const si       = DCCSchema.SI_NAMESPACE_URI;
        const ids      = splitXmlList(childText(element, si, 'inputQuantityID'));
        const contribs = tryParseDSIDecimalList(childText(element, si, 'valueContributionMU'));

        if (contribs === undefined || ids.length === 0 || ids.length !== contribs.length) {
            return undefined;
        }

        let uStd: DecimalNumber | undefined;
        if (childElement(element, si, 'valueStandardMU') !== undefined) {
            uStd = tryParseDSIDecimal(childText(element, si, 'valueStandardMU'));
            if (uStd === undefined || isNegative(uStd)) {
                return undefined;
            }
        }

        const dofRes = tryParseDSIDof(childText(element, si, 'effectiveDegreesOfFreedom'));
        if (!dofRes.ok) {
            return undefined;
        }

        const labelEl = childElement(element, si, 'label');
        const labels  = labelEl !== undefined ? splitXmlList(childText(element, si, 'label')) : undefined;

        try {
            return new DSIDependenciesMU({
                inputQuantityIds:          ids,
                valueContributionsMU:      contribs,
                valueStandardMU:           uStd,
                labels,
                effectiveDegreesOfFreedom: dofRes.value,
            });
        } catch {
            return undefined;
        }
    }

}

/**
 * Union of all D-SI v2.3.0 univariate measurement uncertainty models (`si:measurementUncertaintyUnivariateType`).
 */
export type DSIUnivariateUncertainty =
    | DSIStandardMU
    | DSIExpandedMU
    | DSICoverageIntervalMU
    | DSIDependenciesMU;

/**
 * Converts a `@vanaheimr/metrological-cbor` {@link Uncertainty} into the matching D-SI v2.3.0
 * {@link DSIStandardMU} or {@link DSIExpandedMU}.
 */
export function univariateUncertaintyFromMetrological(u: Uncertainty): DSIStandardMU | DSIExpandedMU {
    const hasExpandedFields = u.coverageFactor !== undefined || u.coverageProbability !== undefined;
    const effectiveK        = u.coverageFactor ?? DECIMAL_ONE;

    if (hasExpandedFields && compareDecimal(effectiveK, DECIMAL_ONE) >= 0) {
        return new DSIExpandedMU({
            valueExpandedMU:     u.magnitude,
            coverageFactor:      effectiveK,
            coverageProbability: u.coverageProbability,
            distribution:        u.distribution,
            degreesOfFreedom:    u.degreesOfFreedom !== undefined && compareDecimal(u.degreesOfFreedom, DECIMAL_ONE) >= 0
                ? u.degreesOfFreedom
                : undefined,
        });
    }

    if (hasExpandedFields && compareDecimal(effectiveK, DECIMAL_ONE) < 0) {
        throw new DSIError(
            'ERR_DSI_UNCERTAINTY_INVALID',
            `MetrologicalValue coverageFactor '${formatDSIDecimal(effectiveK)}' is < 1, which is prohibited by D-SI v2.3.0 si:kValueType.`,
        );
    }

    return new DSIStandardMU({
        valueStandardMU:  u.magnitude,
        distribution:     u.distribution,
        degreesOfFreedom: u.degreesOfFreedom !== undefined && compareDecimal(u.degreesOfFreedom, DECIMAL_ONE) >= 0
            ? u.degreesOfFreedom
            : undefined,
    });
}

/**
 * Parses a `<si:measurementUncertaintyUnivariate>` or `<si:listMeasurementUncertaintyUnivariate>` wrapper element.
 */
export function tryParseUnivariateUncertaintyContainer(container: XmlElement): DSIUnivariateUncertainty | undefined {
    const si = DCCSchema.SI_NAMESPACE_URI;

    const expanded = childElement(container, si, 'expandedMU') ?? childElement(container, si, 'expandedUnc');
    if (expanded !== undefined) {
        return DSIExpandedMU.tryParse(expanded);
    }

    const standard = childElement(container, si, 'standardMU');
    if (standard !== undefined) {
        return DSIStandardMU.tryParse(standard);
    }

    const interval = childElement(container, si, 'coverageIntervalMU') ?? childElement(container, si, 'coverageInterval');
    if (interval !== undefined) {
        return DSICoverageIntervalMU.tryParse(interval);
    }

    const deps = childElement(container, si, 'dependenciesMU');
    if (deps !== undefined) {
        return DSIDependenciesMU.tryParse(deps);
    }

    return undefined;
}

// ---------------------------------------------------------------------------
// Multivariate & Bivariate Coverage Regions / Covariance Matrices / Multi-Deps
// ---------------------------------------------------------------------------

/**
 * Single `(value, unit)` component inside a D-SI v2.3.0 {@link DSICovarianceMatrix}.
 */
export interface DSICovarianceComponent {
    readonly value: DecimalNumber;
    readonly unit:  DSIUnit;
}

/**
 * Creates a frozen {@link DSICovarianceComponent}.
 */
export function covarianceComponent(value: DecimalInput, unit: DSIUnitInput): DSICovarianceComponent {
    return Object.freeze({
        value: toDecimalNumber(value),
        unit:  toDSIUnit(unit),
    });
}

/**
 * Represents a D-SI v2.3.0 $n \times n$ covariance matrix (`si:covarianceMatrixType` and `si:covarianceMatrixXMLListType`).
 */
export class DSICovarianceMatrix {

    /** Matrix columns (left-to-right), each containing `dimension` row entries (top-to-bottom). */
    readonly columns: readonly (readonly DSICovarianceComponent[])[];

    constructor(columns: readonly (readonly { readonly value: DecimalInput; readonly unit: DSIUnitInput }[])[]) {
        checkDimension(columns.length);
        if (columns.length === 0 || columns.some(col => col.length !== columns.length)) {
            throw new DSIError(
                'ERR_DSI_UNCERTAINTY_INVALID',
                'A D-SI covariance matrix must be non-empty and square (n columns of n components).',
            );
        }
        this.columns = Object.freeze(
            columns.map(col => Object.freeze(col.map(c => covarianceComponent(c.value, c.unit)))),
        );
        Object.freeze(this);
    }

    /** Matrix dimension $n$. */
    get dimension(): number {
        return this.columns.length;
    }

    /**
     * Checks symmetry and positive semidefiniteness exactly, including singular matrices.
     * Returns undefined for incompatible component units or excessive decimal scaling.
     */
    isPositiveSemidefinite(): boolean | undefined {
        checkDimension(this.dimension);
        return positiveSemidefinite(this.columns.map(col => col.map(c => ({
            value: { n: mantissaOf(c.value), exponent: BigInt(exponentOf(c.value)) },
            unit: c.unit.text,
        }))));
    }

    /** Serializes as `<si:covarianceMatrix>`. */
    toXml(): XmlElement {
        const si = DCCSchema.SI_NAMESPACE_URI;
        return createXmlElement(qname(si, 'covarianceMatrix', 'si'), {
            children: this.columns.map(col =>
                createXmlElement(qname(si, 'column', 'si'), {
                    children: col.map(comp =>
                        createXmlElement(qname(si, 'covariance', 'si'), {
                            children: [
                                textElement(si, 'value', 'si', formatDSIDecimal(comp.value)),
                                textElement(si, 'unit', 'si', comp.unit.text),
                            ],
                        }),
                    ),
                }),
            ),
        });
    }

    /** Serializes as `<si:covarianceMatrixXMLList>`. */
    toXmlList(): XmlElement {
        const si = DCCSchema.SI_NAMESPACE_URI;
        function units(col: readonly DSICovarianceComponent[]): string {
            const first = col[0]?.unit.text;
            return first !== undefined && col.every(c => c.unit.text === first)
                ? first : joinXmlList(col.map(c => c.unit.text));
        }
        return createXmlElement(qname(si, 'covarianceMatrixXMLList', 'si'), {
            children: this.columns.map(col =>
                createXmlElement(qname(si, 'columnXMLList', 'si'), {
                    children: [
                        createXmlElement(qname(si, 'covarianceXMLList', 'si'), {
                            children: [
                                textElement(si, 'valueXMLList', 'si', joinXmlList(col.map(c => formatDSIDecimal(c.value)))),
                                textElement(si, 'unitXMLList', 'si', units(col)),
                            ],
                        }),
                    ],
                }),
            ),
        });
    }

    static tryParse(element: XmlElement): DSICovarianceMatrix | undefined {
        const si          = DCCSchema.SI_NAMESPACE_URI;
        const colElements = childElements(element, si, 'column');
        checkDimension(colElements.length);
        if (colElements.length === 0) {
            return undefined;
        }

        const cols: DSICovarianceComponent[][] = [];
        for (const colEl of colElements) {
            const covElements = childElements(colEl, si, 'covariance');
            if (covElements.length !== colElements.length) {
                return undefined;
            }
            const rowList: DSICovarianceComponent[] = [];
            for (const covEl of covElements) {
                const val      = tryParseDSIDecimal(childText(covEl, si, 'value'));
                const unitText = childText(covEl, si, 'unit');
                if (val === undefined || unitText === undefined || unitText.trim().length === 0) {
                    return undefined;
                }
                rowList.push(covarianceComponent(val, unitText));
            }
            cols.push(rowList);
        }

        try {
            return new DSICovarianceMatrix(cols);
        } catch {
            return undefined;
        }
    }

    static tryParseXmlList(element: XmlElement): DSICovarianceMatrix | undefined {
        const si          = DCCSchema.SI_NAMESPACE_URI;
        const colElements = childElements(element, si, 'columnXMLList');
        checkDimension(colElements.length);
        if (colElements.length === 0) {
            return undefined;
        }

        const cols: DSICovarianceComponent[][] = [];
        for (const colEl of colElements) {
            const rowList: DSICovarianceComponent[] = [];
            for (const covXmlList of childElements(colEl, si, 'covarianceXMLList')) {
                const vals  = tryParseDSIDecimalList(childText(covXmlList, si, 'valueXMLList'));
                if (vals) checkDimension(rowList.length + vals.length);
                const units = splitXmlList(childText(covXmlList, si, 'unitXMLList'));
                if (vals === undefined || (units.length !== vals.length && units.length !== 1)) {
                    return undefined;
                }
                for (let i = 0; i < vals.length; i++) {
                    const v = vals[i];
                    const u = units.length === 1 ? units[0] : units[i];
                    if (v === undefined || u === undefined) {
                        return undefined;
                    }
                    rowList.push(covarianceComponent(v, u));
                }
            }
            if (rowList.length !== colElements.length) {
                return undefined;
            }
            cols.push(rowList);
        }

        try {
            return new DSICovarianceMatrix(cols);
        } catch {
            return undefined;
        }
    }

}

/**
 * Coverage region geometry for bivariate/multivariate D-SI v2.3.0 uncertainty statements.
 */
export type DSIRegionKind = 'ellipsoidal' | 'rectangular';

/**
 * Options for constructing a {@link DSIRegionMU}.
 */
export interface DSIRegionMUOptions {
    /** Preserve a pre-MU region with scalar covariance fields. */
    readonly legacy?: boolean | undefined;
    readonly regionKind:           DSIRegionKind;
    readonly covarianceMatrix:     DSICovarianceMatrix;
    readonly coverageFactor:       DecimalInput;
    readonly coverageProbability?: DecimalInput | undefined;
    readonly distribution?:        string | undefined;
    readonly degreesOfFreedom?:    DecimalInput | undefined;
}

/**
 * Represents a bivariate or multivariate D-SI v2.3.0 coverage region uncertainty
 * (`si:ellipsoidalRegionMUType` / `si:rectangularRegionMUType` and their `*XMLList` forms).
 */
export class DSIRegionMU {

    readonly kind = 'regionMU' as const;
    readonly legacy: boolean;
    readonly regionKind:          DSIRegionKind;
    readonly covarianceMatrix:    DSICovarianceMatrix;
    readonly coverageFactor:      DecimalNumber;
    readonly coverageProbability: DSIProbability | undefined;
    readonly distribution:        string | undefined;
    readonly degreesOfFreedom:    DSIDegreesOfFreedom | undefined;

    constructor(options: DSIRegionMUOptions) {
        this.legacy = options.legacy ?? false;
        if (this.legacy && options.degreesOfFreedom !== undefined) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'Legacy regions cannot carry degreesOfFreedom.');
        }
        const k = toDecimalNumber(options.coverageFactor);
        if (compareDecimal(k, DECIMAL_ONE) < 0) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'D-SI v2.3.0 region coverageFactor must be >= 1.');
        }

        let prob: DSIProbability | undefined;
        if (options.coverageProbability !== undefined) {
            if (options.coverageProbability === 'NaN') {
                prob = 'NaN';
            } else {
                const pDec = toDecimalNumber(options.coverageProbability);
                if (isNegative(pDec) || compareDecimal(pDec, DECIMAL_ONE) > 0) {
                    throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'coverageProbability must lie in [0, 1].');
                }
                prob = pDec;
            }
        }

        const dof = options.degreesOfFreedom === undefined || options.degreesOfFreedom === 'INF' || options.degreesOfFreedom === 'NaN'
            ? options.degreesOfFreedom
            : toDecimalNumber(options.degreesOfFreedom);

        this.regionKind          = options.regionKind;
        this.covarianceMatrix    = options.covarianceMatrix;
        this.coverageFactor      = k;
        this.coverageProbability = prob;
        this.distribution        = options.distribution;
        this.degreesOfFreedom    = dof;
        Object.freeze(this);
    }

    toContainerXml(containerLocalName: string): XmlElement {
        const si         = DCCSchema.SI_NAMESPACE_URI;
        const suffix = containerLocalName.endsWith('XMLList') ? 'XMLList' : '';
        const regionName = this.regionKind + 'Region' + (this.legacy ? suffix : 'MU');
        const children: XmlElement[] = [
            this.covarianceMatrix.toXml(),
            textElement(si, 'coverageFactor', 'si', formatDSIDecimal(this.coverageFactor)),
            textElement(si, 'coverageProbability', 'si', formatDSIProbability(this.coverageProbability)),
        ];
        if (this.distribution !== undefined && this.distribution.trim().length > 0) {
            children.push(textElement(si, 'distribution', 'si', this.distribution.trim()));
        }
        if (this.degreesOfFreedom !== undefined) {
            children.push(textElement(si, 'degreesOfFreedom', 'si', formatDSIDof(this.degreesOfFreedom)));
        }
        const region = createXmlElement(qname(si, regionName, 'si'), { children });
        if (this.legacy && containerLocalName !== 'listMeasurementUncertaintyBivariate') {
            return region;
        }
        const wrapper = this.legacy ? 'listBivariateUnc' : containerLocalName;
        return createXmlElement(qname(si, wrapper, 'si'), { children: [region] });
    }

    toXmlListContainerXml(containerLocalName: string): XmlElement {
        // A historic *RegionXMLList still uses scalar children.
        if (this.legacy) {
            return this.toContainerXml(containerLocalName);
        }
        const si         = DCCSchema.SI_NAMESPACE_URI;
        const regionName = this.regionKind === 'ellipsoidal' ? 'ellipsoidalRegionMUXMLList' : 'rectangularRegionMUXMLList';
        const children: XmlElement[] = [
            this.covarianceMatrix.toXmlList(),
            textElement(si, 'coverageFactorXMLList', 'si', formatDSIDecimal(this.coverageFactor)),
            textElement(si, 'coverageProbabilityXMLList', 'si', formatDSIProbability(this.coverageProbability)),
        ];
        if (this.distribution !== undefined && this.distribution.trim().length > 0) {
            children.push(textElement(si, 'distributionXMLList', 'si', this.distribution.trim()));
        }
        if (this.degreesOfFreedom !== undefined) {
            children.push(textElement(si, 'degreesOfFreedomXMLList', 'si', formatDSIDof(this.degreesOfFreedom)));
        }
        return createXmlElement(qname(si, containerLocalName, 'si'), {
            children: [createXmlElement(qname(si, regionName, 'si'), { children })],
        });
    }

    static legacyContainer(owner: XmlElement): XmlElement | undefined {
        const si = DCCSchema.SI_NAMESPACE_URI;
        const suffix = owner.name.localName === 'realListXMLList' ? 'XMLList' : '';
        return childElement(owner, si, 'ellipsoidalRegion' + suffix) !== undefined ||
            childElement(owner, si, 'rectangularRegion' + suffix) !== undefined ? owner : undefined;
    }

    static tryParseContainer(container: XmlElement): DSIRegionMU | undefined {
        const si  = DCCSchema.SI_NAMESPACE_URI;
        const legacy = DSIRegionMU.legacyContainer(container) !== undefined;
        const suffix = legacy ? (container.name.localName === 'realListXMLList' ? 'XMLList' : '') : 'MU';
        const ell = childElement(container, si, 'ellipsoidalRegion' + suffix);
        const rec = childElement(container, si, 'rectangularRegion' + suffix);
        const el  = ell ?? rec;
        if (el === undefined) {
            return undefined;
        }

        const covEl  = childElement(el, si, 'covarianceMatrix');
        const matrix = covEl !== undefined ? DSICovarianceMatrix.tryParse(covEl) : undefined;
        const kVal   = tryParseDSIDecimal(childText(el, si, 'coverageFactor'));
        const prob   = tryParseDSIProbability(childText(el, si, 'coverageProbability'));
        const dofRes = tryParseDSIDof(childText(el, si, 'degreesOfFreedom'));

        if (matrix === undefined || kVal === undefined || compareDecimal(kVal, DECIMAL_ONE) < 0 || prob === undefined || !dofRes.ok) {
            return undefined;
        }

        try {
            return new DSIRegionMU({
                legacy,
                regionKind:          ell !== undefined ? 'ellipsoidal' : 'rectangular',
                covarianceMatrix:    matrix,
                coverageFactor:      kVal,
                coverageProbability: prob === 'NaN' ? undefined : prob,
                distribution:        childText(el, si, 'distribution'),
                degreesOfFreedom:    dofRes.value,
            });
        } catch {
            return undefined;
        }
    }

    static tryParseXmlListContainer(container: XmlElement): DSIRegionMU | undefined {
        const si  = DCCSchema.SI_NAMESPACE_URI;
        const ell = childElement(container, si, 'ellipsoidalRegionMUXMLList');
        const rec = childElement(container, si, 'rectangularRegionMUXMLList');
        const el  = ell ?? rec;
        if (el === undefined) {
            return undefined;
        }

        const covEl  = childElement(el, si, 'covarianceMatrixXMLList');
        const matrix = covEl !== undefined ? DSICovarianceMatrix.tryParseXmlList(covEl) : undefined;
        const kVal   = tryParseDSIDecimal(childText(el, si, 'coverageFactorXMLList'));
        const prob   = tryParseDSIProbability(childText(el, si, 'coverageProbabilityXMLList'));
        const dofRes = tryParseDSIDof(childText(el, si, 'degreesOfFreedomXMLList'));

        if (matrix === undefined || kVal === undefined || compareDecimal(kVal, DECIMAL_ONE) < 0 || prob === undefined || !dofRes.ok) {
            return undefined;
        }

        try {
            return new DSIRegionMU({
                regionKind:          ell !== undefined ? 'ellipsoidal' : 'rectangular',
                covarianceMatrix:    matrix,
                coverageFactor:      kVal,
                coverageProbability: prob === 'NaN' ? undefined : prob,
                distribution:        childText(el, si, 'distributionXMLList'),
                degreesOfFreedom:    dofRes.value,
            });
        } catch {
            return undefined;
        }
    }

}

/**
 * D-SI v2.3.0 multivariate/bivariate dependency listing (`si:multiDependenciesMUXMLListType`),
 * used for `<si:bivariateDependenciesMU>`, `<si:bivariateDependenciesMUXMLList>`, and `<si:multiDependenciesMUXMLList>`.
 */
export class DSIMultiDependenciesMU {

    readonly kind = 'multiDependenciesMU' as const;
    readonly dependencies: readonly DSIDependenciesMU[];

    constructor(dependencies: readonly DSIDependenciesMU[]) {
        if (dependencies.length === 0) {
            throw new DSIError('ERR_DSI_UNCERTAINTY_INVALID', 'DSIMultiDependenciesMU requires at least one DSIDependenciesMU item.');
        }
        this.dependencies = Object.freeze([...dependencies]);
        Object.freeze(this);
    }

    toContainerXml(containerLocalName: string, innerElementName: string): XmlElement {
        const si = DCCSchema.SI_NAMESPACE_URI;
        return createXmlElement(qname(si, containerLocalName, 'si'), {
            children: [
                createXmlElement(qname(si, innerElementName, 'si'), {
                    children: this.dependencies.map(d => d.toChoiceElement()),
                }),
            ],
        });
    }

    static tryParseInner(element: XmlElement): DSIMultiDependenciesMU | undefined {
        const si    = DCCSchema.SI_NAMESPACE_URI;
        const items = childElements(element, si, 'dependenciesMU');
        if (items.length === 0) {
            return undefined;
        }
        const parsed: DSIDependenciesMU[] = [];
        for (const item of items) {
            const d = DSIDependenciesMU.tryParse(item);
            if (d === undefined) {
                return undefined;
            }
            parsed.push(d);
        }
        return new DSIMultiDependenciesMU(parsed);
    }

}

export type DSIBivariateUncertainty    = DSIRegionMU | DSIMultiDependenciesMU;
export type DSIMultivariateUncertainty = DSIRegionMU | DSIMultiDependenciesMU;

export function tryParseBivariateUncertaintyContainer(container: XmlElement, xmlListForm = false): DSIBivariateUncertainty | undefined {
    const si = DCCSchema.SI_NAMESPACE_URI;
    if (xmlListForm) {
        const depEl = childElement(container, si, 'bivariateDependenciesMUXMLList');
        if (depEl !== undefined) {
            return DSIMultiDependenciesMU.tryParseInner(depEl);
        }
        return DSIRegionMU.tryParseXmlListContainer(container);
    }
    const depEl = childElement(container, si, 'bivariateDependenciesMU');
    if (depEl !== undefined) {
        return DSIMultiDependenciesMU.tryParseInner(depEl);
    }
    return DSIRegionMU.tryParseContainer(container);
}

export function tryParseMultivariateUncertaintyContainer(container: XmlElement, xmlListForm = false): DSIMultivariateUncertainty | undefined {
    const si = DCCSchema.SI_NAMESPACE_URI;
    if (xmlListForm) {
        const depEl = childElement(container, si, 'multiDependenciesMUXMLList');
        if (depEl !== undefined) {
            return DSIMultiDependenciesMU.tryParseInner(depEl);
        }
        return DSIRegionMU.tryParseXmlListContainer(container);
    }
    return DSIRegionMU.tryParseContainer(container);
}

/**
 * Validates a D-SI `si:uniqueIdentifierType` (`\S+`, non-empty without whitespace).
 */
export function assertDSIUniqueId(id: string, fieldName = 'uniqueID'): string {
    const trimmed = id.trim();
    if (trimmed.length === 0 || /\s/.test(trimmed)) {
        throw new DSIError('ERR_DSI_QUANTITY_INVALID', `D-SI ${fieldName} '${id}' must be non-empty without whitespace.`);
    }
    return trimmed;
}
