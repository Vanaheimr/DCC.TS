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
    METROLOGICAL_VALUE_TAG,
    cbor,
    metrologicalValueFromCbor,
    metrologicalValueToCbor,
    type CborValue,
    type UnitRegistry,
} from '@vanaheimr/metrological-cbor';
import { DSIComplex } from '../dsi/complex.js';
import { DSIConstant } from '../dsi/constant.js';
import { DSIHybrid } from '../dsi/hybrid.js';
import {
    DSIComplexList,
    DSIComplexListXmlList,
    DSIList,
    DSIRealIntervalXmlList,
    DSIRealList,
    DSIRealListXmlList,
    realListRowForWire,
    type DSIListMember,
} from '../dsi/lists.js';
import { DSIQuantityKindPid, DSIUnitPid, type DSIPidFramework } from '../dsi/pids.js';
import type { AnyDSIQuantity } from '../dsi/quantity.js';
import { DSIReal } from '../dsi/real.js';
import { DSIRealInterval } from '../dsi/realInterval.js';
import {
    DSICorrelations,
    DSICovarianceMatrix,
    DSICoverageIntervalMU,
    DSIDependenciesMU,
    DSIExpandedMU,
    DSIMultiDependenciesMU,
    DSIRegionMU,
    DSIStandardMU,
    covarianceComponent,
    type DSIBivariateUncertainty,
    type DSICovarianceComponent,
    type DSIMultivariateUncertainty,
    type DSIUnivariateUncertainty,
} from '../dsi/uncertainty.js';
import { serializeXml } from '../xml/writer.js';
import {
    decodeDsiCorrelation,
    decodeDsiDecimal,
    decodeDsiDof,
    decodeDsiProbability,
    encodeDsiCorrelation,
    encodeDsiDecimal,
    encodeDsiDof,
    encodeDsiProbability,
    expectArray,
    expectMap,
    expectSafeInt,
    expectText,
    invalidMcbor,
    optArray,
    optSafeInt,
    optText,
    pushOptArray,
    pushOptInt,
    pushOptNonEmptyText,
    pushOptText,
    reqArray,
    reqBool,
    reqField,
    reqText,
    type CborEntry,
    type CborMap,
} from './helpers.js';

// ---------------------------------------------------------------------------
// §3.5 D-SI v2.3.0 PIDs, Uncertainties, and Quantities
// ---------------------------------------------------------------------------

function encodeDsiPid(pid: { readonly framework: DSIPidFramework; readonly pid: string }): CborMap {
    return cbor.map([
        [cbor.text('framework'), cbor.text(pid.framework)],
        [cbor.text('pid'), cbor.text(pid.pid)],
    ]);
}

function decodeDsiPidTuple(val: CborValue, what: string): { readonly framework: DSIPidFramework; readonly pid: string } {
    const map = expectMap(val, what);
    const fw  = reqText(map, 'framework', what);
    if (fw !== 'SIDF' && fw !== 'QUDT') {
        throw invalidMcbor(`Invalid D-SI PID framework '${fw}' in ${what}.`);
    }
    const pid = reqText(map, 'pid', what);
    return { framework: fw, pid };
}

function decodeQuantityKindPid(val: CborValue, what: string): DSIQuantityKindPid {
    const { framework, pid } = decodeDsiPidTuple(val, what);
    return new DSIQuantityKindPid(framework, pid);
}

function decodeUnitPid(val: CborValue, what: string): DSIUnitPid {
    const { framework, pid } = decodeDsiPidTuple(val, what);
    return new DSIUnitPid(framework, pid);
}

function encodeCorrelations(corr: DSICorrelations): CborMap {
    return cbor.map([
        [cbor.text('values'), cbor.array(corr.values.map(encodeDsiCorrelation))],
        [cbor.text('correlatedQuantityIds'), cbor.array(corr.correlatedQuantityIds.map(cbor.text))],
    ]);
}

function decodeCorrelations(val: CborValue): DSICorrelations {
    const map  = expectMap(val, 'DsiCorrelations');
    const vals = reqArray(map, 'values', 'DsiCorrelations', item => decodeDsiCorrelation(item, 'DsiCorrelations.values[]'));
    const ids  = reqArray(map, 'correlatedQuantityIds', 'DsiCorrelations', item => expectText(item, 'DsiCorrelations.correlatedQuantityIds[]'));
    return new DSICorrelations(vals, ids);
}

function encodeDependenciesMU(dep: DSIDependenciesMU): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('kind'), cbor.text('dependenciesMU')],
        [cbor.text('inputQuantityIds'), cbor.array(dep.inputQuantityIds.map(cbor.text))],
        [cbor.text('valueContributionsMU'), cbor.array(dep.valueContributionsMU.map(encodeDsiDecimal))],
    ];
    if (dep.valueStandardMU !== undefined) {
        entries.push([cbor.text('valueStandardMU'), encodeDsiDecimal(dep.valueStandardMU)]);
    }
    pushOptArray(entries, 'labels', dep.labels, cbor.text);
    if (dep.effectiveDegreesOfFreedom !== undefined) {
        entries.push([cbor.text('effectiveDegreesOfFreedom'), encodeDsiDof(dep.effectiveDegreesOfFreedom)]);
    }
    return cbor.map(entries);
}

function decodeDependenciesMU(map: ReadonlyMap<string, CborValue>): DSIDependenciesMU {
    const ids      = reqArray(map, 'inputQuantityIds', 'dependenciesMU', i => expectText(i, 'inputQuantityIds[]'));
    const contribs = reqArray(map, 'valueContributionsMU', 'dependenciesMU', i => decodeDsiDecimal(i, 'valueContributionsMU[]'));
    const stdVal   = map.get('valueStandardMU');
    const dofVal   = map.get('effectiveDegreesOfFreedom');
    const labels   = optArray(map, 'labels', 'dependenciesMU', i => expectText(i, 'labels[]'));
    return new DSIDependenciesMU({
        inputQuantityIds:          ids,
        valueContributionsMU:      contribs,
        valueStandardMU:           stdVal !== undefined ? decodeDsiDecimal(stdVal, 'dependenciesMU.valueStandardMU') : undefined,
        labels,
        effectiveDegreesOfFreedom: dofVal !== undefined ? decodeDsiDof(dofVal, 'dependenciesMU.effectiveDegreesOfFreedom') : undefined,
    });
}

function encodeUnivariateUnc(unc: DSIUnivariateUncertainty): CborMap {
    switch (unc.kind) {
        case 'standardMU': {
            const entries: CborEntry[] = [
                [cbor.text('kind'), cbor.text('standardMU')],
                [cbor.text('valueStandardMU'), encodeDsiDecimal(unc.valueStandardMU)],
            ];
            pushOptNonEmptyText(entries, 'distribution', unc.distribution?.trim());
            if (unc.distributionParameter1 !== undefined) {
                entries.push([cbor.text('distributionParameter1'), encodeDsiDecimal(unc.distributionParameter1)]);
            }
            if (unc.distributionParameter2 !== undefined) {
                entries.push([cbor.text('distributionParameter2'), encodeDsiDecimal(unc.distributionParameter2)]);
            }
            if (unc.degreesOfFreedom !== undefined) {
                entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(unc.degreesOfFreedom)]);
            }
            if (unc.correlations !== undefined) {
                entries.push([cbor.text('correlations'), encodeCorrelations(unc.correlations)]);
            }
            return cbor.map(entries);
        }

        case 'expandedMU': {
            const entries: CborEntry[] = [
                [cbor.text('kind'), cbor.text(unc.legacy ? 'expandedUnc' : 'expandedMU')],
                [cbor.text('valueExpandedMU'), encodeDsiDecimal(unc.valueExpandedMU)],
                [cbor.text('coverageFactor'), encodeDsiDecimal(unc.coverageFactor)],
            ];
            if (unc.coverageProbability !== undefined && unc.coverageProbability !== 'NaN') {
                entries.push([cbor.text('coverageProbability'), encodeDsiProbability(unc.coverageProbability)]);
            }
            pushOptNonEmptyText(entries, 'distribution', unc.distribution?.trim());
            if (unc.distributionParameter1 !== undefined) {
                entries.push([cbor.text('distributionParameter1'), encodeDsiDecimal(unc.distributionParameter1)]);
            }
            if (unc.distributionParameter2 !== undefined) {
                entries.push([cbor.text('distributionParameter2'), encodeDsiDecimal(unc.distributionParameter2)]);
            }
            if (unc.degreesOfFreedom !== undefined) {
                entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(unc.degreesOfFreedom)]);
            }
            if (unc.correlations !== undefined) {
                entries.push([cbor.text('correlations'), encodeCorrelations(unc.correlations)]);
            }
            return cbor.map(entries);
        }

        case 'coverageIntervalMU': {
            const entries: CborEntry[] = [
                [cbor.text('kind'), cbor.text(unc.legacy ? 'coverageInterval' : 'coverageIntervalMU')],
                [cbor.text('valueStandardMU'), encodeDsiDecimal(unc.valueStandardMU)],
                [cbor.text('intervalMin'), encodeDsiDecimal(unc.intervalMin)],
                [cbor.text('intervalMax'), encodeDsiDecimal(unc.intervalMax)],
            ];
            if (unc.coverageProbability !== undefined && unc.coverageProbability !== 'NaN') {
                entries.push([cbor.text('coverageProbability'), encodeDsiProbability(unc.coverageProbability)]);
            }
            pushOptNonEmptyText(entries, 'distribution', unc.distribution?.trim());
            if (unc.distributionParameter1 !== undefined) {
                entries.push([cbor.text('distributionParameter1'), encodeDsiDecimal(unc.distributionParameter1)]);
            }
            if (unc.distributionParameter2 !== undefined) {
                entries.push([cbor.text('distributionParameter2'), encodeDsiDecimal(unc.distributionParameter2)]);
            }
            if (unc.degreesOfFreedom !== undefined) {
                entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(unc.degreesOfFreedom)]);
            }
            if (unc.correlations !== undefined) {
                entries.push([cbor.text('correlations'), encodeCorrelations(unc.correlations)]);
            }
            return cbor.map(entries);
        }

        case 'dependenciesMU':
            return encodeDependenciesMU(unc);
    }
}

function decodeUnivariateUnc(val: CborValue): DSIUnivariateUncertainty {
    const map  = expectMap(val, 'DsiUnivariateUnc');
    const kind = reqText(map, 'kind', 'DsiUnivariateUnc');
    switch (kind) {
        case 'standardMU': {
            const p1   = map.get('distributionParameter1');
            const p2   = map.get('distributionParameter2');
            const dof  = map.get('degreesOfFreedom');
            const corr = map.get('correlations');
            return new DSIStandardMU({
                valueStandardMU:        decodeDsiDecimal(reqField(map, 'valueStandardMU', 'standardMU'), 'standardMU.valueStandardMU'),
                distribution:           optText(map, 'distribution', 'standardMU'),
                distributionParameter1: p1 !== undefined ? decodeDsiDecimal(p1, 'standardMU.distributionParameter1') : undefined,
                distributionParameter2: p2 !== undefined ? decodeDsiDecimal(p2, 'standardMU.distributionParameter2') : undefined,
                degreesOfFreedom:       dof !== undefined ? decodeDsiDof(dof, 'standardMU.degreesOfFreedom') : undefined,
                correlations:           corr !== undefined ? decodeCorrelations(corr) : undefined,
            });
        }

        case 'expandedUnc':
        case 'expandedMU': {
            const prob = map.get('coverageProbability');
            const p1   = map.get('distributionParameter1');
            const p2   = map.get('distributionParameter2');
            const dof  = map.get('degreesOfFreedom');
            const corr = map.get('correlations');
            const decodedProb = prob !== undefined ? decodeDsiProbability(prob, 'expandedMU.coverageProbability') : undefined;
            return new DSIExpandedMU({
                legacy: kind === 'expandedUnc',
                valueExpandedMU:        decodeDsiDecimal(reqField(map, 'valueExpandedMU', 'expandedMU'), 'expandedMU.valueExpandedMU'),
                coverageFactor:         decodeDsiDecimal(reqField(map, 'coverageFactor', 'expandedMU'), 'expandedMU.coverageFactor'),
                coverageProbability:    decodedProb === 'NaN' ? undefined : decodedProb,
                distribution:           optText(map, 'distribution', 'expandedMU'),
                distributionParameter1: p1 !== undefined ? decodeDsiDecimal(p1, 'expandedMU.distributionParameter1') : undefined,
                distributionParameter2: p2 !== undefined ? decodeDsiDecimal(p2, 'expandedMU.distributionParameter2') : undefined,
                degreesOfFreedom:       dof !== undefined ? decodeDsiDof(dof, 'expandedMU.degreesOfFreedom') : undefined,
                correlations:           corr !== undefined ? decodeCorrelations(corr) : undefined,
            });
        }

        case 'coverageInterval':
        case 'coverageIntervalMU': {
            const prob = map.get('coverageProbability');
            const p1   = map.get('distributionParameter1');
            const p2   = map.get('distributionParameter2');
            const dof  = map.get('degreesOfFreedom');
            const corr = map.get('correlations');
            const decodedProb = prob !== undefined ? decodeDsiProbability(prob, 'coverageIntervalMU.coverageProbability') : undefined;
            return new DSICoverageIntervalMU({
                legacy: kind === 'coverageInterval',
                valueStandardMU:        decodeDsiDecimal(reqField(map, 'valueStandardMU', 'coverageIntervalMU'), 'coverageIntervalMU.valueStandardMU'),
                intervalMin:            decodeDsiDecimal(reqField(map, 'intervalMin', 'coverageIntervalMU'), 'coverageIntervalMU.intervalMin'),
                intervalMax:            decodeDsiDecimal(reqField(map, 'intervalMax', 'coverageIntervalMU'), 'coverageIntervalMU.intervalMax'),
                coverageProbability:    decodedProb === 'NaN' ? undefined : decodedProb,
                distribution:           optText(map, 'distribution', 'coverageIntervalMU'),
                distributionParameter1: p1 !== undefined ? decodeDsiDecimal(p1, 'coverageIntervalMU.distributionParameter1') : undefined,
                distributionParameter2: p2 !== undefined ? decodeDsiDecimal(p2, 'coverageIntervalMU.distributionParameter2') : undefined,
                degreesOfFreedom:       dof !== undefined ? decodeDsiDof(dof, 'coverageIntervalMU.degreesOfFreedom') : undefined,
                correlations:           corr !== undefined ? decodeCorrelations(corr) : undefined,
            });
        }

        case 'dependenciesMU':
            return decodeDependenciesMU(map);

        default:
            throw invalidMcbor(`Unknown D-SI univariate uncertainty kind '${kind}'.`);
    }
}

function encodeRegionMU(region: DSIRegionMU): CborMap {
    const matrixCols = region.covarianceMatrix.columns.map(col =>
        cbor.array(col.map(comp =>
            cbor.map([
                [cbor.text('value'), encodeDsiDecimal(comp.value)],
                [cbor.text('unit'), cbor.text(comp.unit.text)],
            ]),
        )),
    );
    const entries: CborEntry[] = [
        [cbor.text('kind'), cbor.text(region.legacy ? 'legacyRegion' : 'regionMU')],
        [cbor.text('regionKind'), cbor.text(region.regionKind)],
        [cbor.text('covarianceMatrix'), cbor.array(matrixCols)],
        [cbor.text('coverageFactor'), encodeDsiDecimal(region.coverageFactor)],
    ];
    if (region.coverageProbability !== undefined && region.coverageProbability !== 'NaN') {
        entries.push([cbor.text('coverageProbability'), encodeDsiProbability(region.coverageProbability)]);
    }
    pushOptNonEmptyText(entries, 'distribution', region.distribution?.trim());
    if (region.degreesOfFreedom !== undefined) {
        entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(region.degreesOfFreedom)]);
    }
    return cbor.map(entries);
}

function decodeRegionMUFromMap(map: ReadonlyMap<string, CborValue>): DSIRegionMU {
    const rk = reqText(map, 'regionKind', 'regionMU');
    if (rk !== 'ellipsoidal' && rk !== 'rectangular') {
        throw invalidMcbor(`Invalid regionMU.regionKind '${rk}'.`);
    }
    const matrix = expectArray(reqField(map, 'covarianceMatrix', 'regionMU'), 'regionMU.covarianceMatrix');
    checkDimension(matrix.length);
    for (const column of matrix) if (column.type === 'array') checkDimension(column.items.length);
    const cols: DSICovarianceComponent[][] = matrix.map(colVal =>
        expectArray(colVal, 'regionMU.covarianceMatrix[]').map(compVal => {
            const compMap = expectMap(compVal, 'covarianceComponent');
            return covarianceComponent(
                decodeDsiDecimal(reqField(compMap, 'value', 'covarianceComponent'), 'covarianceComponent.value'),
                reqText(compMap, 'unit', 'covarianceComponent'),
            );
        }),
    );
    const prob        = map.get('coverageProbability');
    const decodedProb = prob !== undefined ? decodeDsiProbability(prob, 'regionMU.coverageProbability') : undefined;
    const dof         = map.get('degreesOfFreedom');
    return new DSIRegionMU({
        legacy: reqText(map, 'kind', 'regionMU') === 'legacyRegion',
        regionKind:          rk,
        covarianceMatrix:    new DSICovarianceMatrix(cols),
        coverageFactor:      decodeDsiDecimal(reqField(map, 'coverageFactor', 'regionMU'), 'regionMU.coverageFactor'),
        coverageProbability: decodedProb === 'NaN' ? undefined : decodedProb,
        distribution:        optText(map, 'distribution', 'regionMU'),
        degreesOfFreedom:    dof !== undefined ? decodeDsiDof(dof, 'regionMU.degreesOfFreedom') : undefined,
    });
}

function decodeRegionMU(val: CborValue): DSIRegionMU {
    const map  = expectMap(val, 'regionMU');
    const kind = reqText(map, 'kind', 'regionMU');
    if (kind !== 'regionMU' && kind !== 'legacyRegion') {
        throw invalidMcbor(`Expected 'regionMU', got '${kind}'.`);
    }
    return decodeRegionMUFromMap(map);
}

function encodeMultiUnc(unc: DSIMultivariateUncertainty | DSIBivariateUncertainty): CborMap {
    if (unc.kind === 'regionMU') {
        return encodeRegionMU(unc);
    }
    return cbor.map([
        [cbor.text('kind'), cbor.text('multiDependenciesMU')],
        [cbor.text('dependencies'), cbor.array(unc.dependencies.map(encodeDependenciesMU))],
    ]);
}

function decodeMultiUnc(val: CborValue): DSIMultivariateUncertainty {
    const map  = expectMap(val, 'DsiMultiUnc');
    const kind = reqText(map, 'kind', 'DsiMultiUnc');
    if (kind === 'regionMU' || kind === 'legacyRegion') {
        return decodeRegionMUFromMap(map);
    }
    if (kind === 'multiDependenciesMU') {
        const deps = reqArray(map, 'dependencies', 'multiDependenciesMU', item => {
            const dMap  = expectMap(item, 'dependenciesMU');
            const dKind = optText(dMap, 'kind', 'dependenciesMU');
            if (dKind !== undefined && dKind !== 'dependenciesMU') {
                throw invalidMcbor(`Expected 'dependenciesMU', got '${dKind}'.`);
            }
            return decodeDependenciesMU(dMap);
        });
        return new DSIMultiDependenciesMU(deps);
    }
    throw invalidMcbor(`Unknown multivariate uncertainty kind '${kind}'.`);
}

function tryEncodeDirectTag44252(real: DSIReal, registry?: UnitRegistry): CborValue | undefined {
    if (real.uniqueId !== undefined ||
        (real.label !== undefined && real.label.length > 0) ||
        real.quantityKind !== undefined ||
        real.unitPid !== undefined ||
        real.significantDigit !== undefined ||
        real.dateTime !== undefined) {
        return undefined;
    }
    if (real.value.kind === 'decimal' && real.value.exponent >= 0) {
        return undefined;
    }
    const mv = real.tryToMetrologicalValue({
        allowStandardUncertaintyFallback: false,
        ...(registry !== undefined ? { registry } : {}),
    });
    if (mv === undefined) {
        return undefined;
    }
    let rt: DSIReal;
    try {
        rt = DSIReal.fromMetrologicalValue(mv);
    } catch {
        return undefined;
    }
    if (serializeXml(rt.toXml(), { pretty: false }) !== serializeXml(real.toXml(), { pretty: false })) {
        return undefined;
    }
    try {
        return metrologicalValueToCbor(mv);
    } catch {
        return undefined;
    }
}

function encodeDSIRealMap(real: DSIReal): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('real')],
        [cbor.text('value'), encodeDsiDecimal(real.value)],
        [cbor.text('unit'), cbor.text(real.unit.text)],
    ];
    pushOptText(entries, 'uniqueId', real.uniqueId);
    pushOptNonEmptyText(entries, 'label', real.label);
    if (real.quantityKind !== undefined) {
        entries.push([cbor.text('quantityKind'), encodeDsiPid(real.quantityKind)]);
    }
    if (real.unitPid !== undefined) {
        entries.push([cbor.text('unitPid'), encodeDsiPid(real.unitPid)]);
    }
    pushOptInt(entries, 'significantDigit', real.significantDigit);
    pushOptText(entries, 'dateTime', real.dateTime);
    if (real.uncertainty !== undefined) {
        entries.push([cbor.text(real.legacyRowWrapper ? 'measurementUncertaintyUnivaraite' : 'uncertainty'), encodeUnivariateUnc(real.uncertainty)]);
    }
    return cbor.map(entries);
}

export function encodeDSIReal(real: DSIReal, registry?: UnitRegistry): CborValue {
    return tryEncodeDirectTag44252(real, registry) ?? encodeDSIRealMap(real);
}

function spelling(map: ReadonlyMap<string, CborValue>, current: string, historic: string): string {
    if (map.has(current) && map.has(historic)) {
        throw invalidMcbor('Conflicting D-SI spellings for ' + current);
    }
    return map.has(historic) ? historic : current;
}

function decodeDSIRealFromMap(map: ReadonlyMap<string, CborValue>): DSIReal {
    const qkVal  = map.get('quantityKind');
    const upVal  = map.get('unitPid');
    const uncVal = map.get(spelling(map, 'uncertainty', 'measurementUncertaintyUnivaraite'));
    return new DSIReal({
        value:            decodeDsiDecimal(reqField(map, 'value', 'DsiRealMap'), 'DsiRealMap.value'),
        unit:             reqText(map, 'unit', 'DsiRealMap'),
        uniqueId:         optText(map, 'uniqueId', 'DsiRealMap'),
        label:            optText(map, 'label', 'DsiRealMap'),
        quantityKind:     qkVal !== undefined  ? decodeQuantityKindPid(qkVal, 'DsiRealMap.quantityKind') : undefined,
        unitPid:          upVal !== undefined  ? decodeUnitPid(upVal, 'DsiRealMap.unitPid')              : undefined,
        significantDigit: optSafeInt(map, 'significantDigit', 'DsiRealMap'),
        dateTime:         optText(map, 'dateTime', 'DsiRealMap'),
        legacyRowWrapper: map.has('measurementUncertaintyUnivaraite'),
        uncertainty:      uncVal !== undefined ? decodeUnivariateUnc(uncVal)                             : undefined,
    });
}

export function decodeDSIReal(val: CborValue, registry?: UnitRegistry): DSIReal {
    if (cbor.isTagged(val, METROLOGICAL_VALUE_TAG)) {
        const mv = metrologicalValueFromCbor(val, {
            strict: true,
            ...(registry !== undefined ? { registry } : {}),
        });
        return DSIReal.fromMetrologicalValue(mv);
    }
    const map = expectMap(val, 'DsiReal');
    const dsi = reqText(map, 'dsi', 'DsiReal');
    if (dsi !== 'real') {
        throw invalidMcbor(`Expected D-SI 'real', got '${dsi}'.`);
    }
    return decodeDSIRealFromMap(map);
}

function encodeDSIRealInterval(interval: DSIRealInterval): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('realInterval')],
        [cbor.text('lower'), encodeDsiDecimal(interval.lowerBound)],
        [cbor.text('lowerInclusive'), cbor.bool(interval.lowerBoundInclusive)],
        [cbor.text('upper'), encodeDsiDecimal(interval.upperBound)],
        [cbor.text('upperInclusive'), cbor.bool(interval.upperBoundInclusive)],
        [cbor.text('unit'), cbor.text(interval.unit.text)],
    ];
    pushOptNonEmptyText(entries, 'label', interval.label);
    if (interval.quantityKind !== undefined) {
        entries.push([cbor.text('quantityKind'), encodeDsiPid(interval.quantityKind)]);
    }
    if (interval.unitPid !== undefined) {
        entries.push([cbor.text('unitPid'), encodeDsiPid(interval.unitPid)]);
    }
    pushOptText(entries, 'dateTime', interval.dateTime);
    return cbor.map(entries);
}

function decodeDSIRealIntervalFromMap(map: ReadonlyMap<string, CborValue>): DSIRealInterval {
    const qkVal = map.get('quantityKind');
    const upVal = map.get('unitPid');
    return new DSIRealInterval({
        lowerBound:          decodeDsiDecimal(reqField(map, 'lower', 'DsiRealInterval'), 'DsiRealInterval.lower'),
        lowerBoundInclusive: reqBool(map, 'lowerInclusive', 'DsiRealInterval'),
        upperBound:          decodeDsiDecimal(reqField(map, 'upper', 'DsiRealInterval'), 'DsiRealInterval.upper'),
        upperBoundInclusive: reqBool(map, 'upperInclusive', 'DsiRealInterval'),
        unit:                reqText(map, 'unit', 'DsiRealInterval'),
        label:               optText(map, 'label', 'DsiRealInterval'),
        quantityKind:        qkVal !== undefined ? decodeQuantityKindPid(qkVal, 'DsiRealInterval.quantityKind') : undefined,
        unitPid:             upVal !== undefined ? decodeUnitPid(upVal, 'DsiRealInterval.unitPid')              : undefined,
        dateTime:            optText(map, 'dateTime', 'DsiRealInterval'),
    });
}

function encodeDSIConstant(constant: DSIConstant): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('constant')],
        [cbor.text('value'), encodeDsiDecimal(constant.value)],
        [cbor.text('unit'), cbor.text(constant.unit.text)],
    ];
    pushOptText(entries, 'uniqueId', constant.uniqueId);
    pushOptNonEmptyText(entries, 'label', constant.label);
    if (constant.quantityKind !== undefined) {
        entries.push([cbor.text('quantityKind'), encodeDsiPid(constant.quantityKind)]);
    }
    if (constant.unitPid !== undefined) {
        entries.push([cbor.text('unitPid'), encodeDsiPid(constant.unitPid)]);
    }
    pushOptInt(entries, 'significantDigit', constant.significantDigit);
    pushOptText(entries, 'dateTime', constant.dateTime);
    if (constant.legacyUncertainty !== undefined) {
        entries.push([cbor.text('uncertainty'), encodeDsiDecimal(constant.legacyUncertainty)]);
    }
    if (constant.valueStandardMU !== undefined) {
        entries.push([cbor.text('valueStandardMU'), encodeDsiDecimal(constant.valueStandardMU)]);
    }
    pushOptNonEmptyText(entries, 'distribution', constant.distribution?.trim());
    if (constant.distributionParameter1 !== undefined) {
        entries.push([cbor.text('distributionParameter1'), encodeDsiDecimal(constant.distributionParameter1)]);
    }
    if (constant.distributionParameter2 !== undefined) {
        entries.push([cbor.text('distributionParameter2'), encodeDsiDecimal(constant.distributionParameter2)]);
    }
    if (constant.degreesOfFreedom !== undefined) {
        entries.push([cbor.text('degreesOfFreedom'), encodeDsiDof(constant.degreesOfFreedom)]);
    }
    if (constant.correlations !== undefined) {
        entries.push([cbor.text('correlations'), encodeCorrelations(constant.correlations)]);
    }
    return cbor.map(entries);
}

function decodeDSIConstantFromMap(map: ReadonlyMap<string, CborValue>): DSIConstant {
    const qkVal   = map.get('quantityKind');
    const upVal   = map.get('unitPid');
    const legacy = map.get('uncertainty');
    const uStdVal = map.get('valueStandardMU');
    const p1Val   = map.get('distributionParameter1');
    const p2Val   = map.get('distributionParameter2');
    const dofVal  = map.get('degreesOfFreedom');
    const corrVal = map.get('correlations');
    return new DSIConstant({
        value:                  decodeDsiDecimal(reqField(map, 'value', 'DsiConstant'), 'DsiConstant.value'),
        unit:                   reqText(map, 'unit', 'DsiConstant'),
        uniqueId:               optText(map, 'uniqueId', 'DsiConstant'),
        label:                  optText(map, 'label', 'DsiConstant'),
        quantityKind:           qkVal !== undefined   ? decodeQuantityKindPid(qkVal, 'DsiConstant.quantityKind') : undefined,
        unitPid:                upVal !== undefined   ? decodeUnitPid(upVal, 'DsiConstant.unitPid')              : undefined,
        significantDigit:       optSafeInt(map, 'significantDigit', 'DsiConstant'),
        dateTime:               optText(map, 'dateTime', 'DsiConstant'),
        legacyUncertainty: legacy !== undefined ? decodeDsiDecimal(legacy, 'DsiConstant.uncertainty') : undefined,
        valueStandardMU:        uStdVal !== undefined ? decodeDsiDecimal(uStdVal, 'DsiConstant.valueStandardMU') : undefined,
        distribution:           optText(map, 'distribution', 'DsiConstant'),
        distributionParameter1: p1Val !== undefined   ? decodeDsiDecimal(p1Val, 'DsiConstant.distributionParameter1') : undefined,
        distributionParameter2: p2Val !== undefined   ? decodeDsiDecimal(p2Val, 'DsiConstant.distributionParameter2') : undefined,
        degreesOfFreedom:       dofVal !== undefined  ? decodeDsiDof(dofVal, 'DsiConstant.degreesOfFreedom')     : undefined,
        correlations:           corrVal !== undefined ? decodeCorrelations(corrVal)                              : undefined,
    });
}

function encodeDSIComplex(complex: DSIComplex, inherited?: DSIBivariateUncertainty): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('complex')],
        [cbor.text('form'), cbor.text(complex.form)],
        [cbor.text('first'), encodeDsiDecimal(complex.firstComponent)],
        [cbor.text('second'), encodeDsiDecimal(complex.secondComponent)],
        [cbor.text('unit'), cbor.text(complex.unit.text)],
    ];
    if (complex.unitPhase !== undefined) {
        entries.push([cbor.text('unitPhase'), cbor.text(complex.unitPhase.text)]);
    }
    if (complex.componentUniqueIds !== undefined) {
        entries.push([
            cbor.text('componentUniqueIds'),
            cbor.array([cbor.text(complex.componentUniqueIds[0]), cbor.text(complex.componentUniqueIds[1])]),
        ]);
    }
    pushOptNonEmptyText(entries, 'label', complex.label);
    if (complex.quantityKind !== undefined) {
        entries.push([cbor.text('quantityKind'), encodeDsiPid(complex.quantityKind)]);
    }
    if (complex.unitPid !== undefined) {
        entries.push([cbor.text('unitPid'), encodeDsiPid(complex.unitPid)]);
    }
    if (complex.unitPhasePid !== undefined) {
        entries.push([cbor.text('unitPhasePid'), encodeDsiPid(complex.unitPhasePid)]);
    }
    pushOptText(entries, 'dateTime', complex.dateTime);
    if (complex.bivariateUncertainty !== undefined && complex.bivariateUncertainty !== inherited) {
        entries.push([cbor.text('bivariateUncertainty'), encodeMultiUnc(complex.bivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIComplexFromMap(map: ReadonlyMap<string, CborValue>, inherited?: DSIBivariateUncertainty): DSIComplex {
    const form  = reqText(map, 'form', 'DsiComplex');
    const first = decodeDsiDecimal(reqField(map, 'first', 'DsiComplex'), 'DsiComplex.first');
    const sec   = decodeDsiDecimal(reqField(map, 'second', 'DsiComplex'), 'DsiComplex.second');
    const unit  = reqText(map, 'unit', 'DsiComplex');
    const qkVal = map.get('quantityKind');
    const upVal = map.get('unitPid');
    const biv   = map.get('bivariateUncertainty');

    let ids: readonly [string, string] | undefined;
    const idsVal = map.get('componentUniqueIds');
    if (idsVal !== undefined) {
        const arr = expectArray(idsVal, 'DsiComplex.componentUniqueIds');
        if (arr.length !== 2) {
            throw invalidMcbor('DsiComplex.componentUniqueIds must have exactly 2 elements.');
        }
        ids = [expectText(arr[0], 'componentUniqueIds[0]'), expectText(arr[1], 'componentUniqueIds[1]')];
    }

    if (form === 'cartesian') {
        return DSIComplex.fromCartesian({
            valueReal:            first,
            valueImag:            sec,
            unit,
            componentUniqueIds:   ids,
            label:                optText(map, 'label', 'DsiComplex'),
            quantityKind:         qkVal !== undefined ? decodeQuantityKindPid(qkVal, 'DsiComplex.quantityKind') : undefined,
            unitPid:              upVal !== undefined ? decodeUnitPid(upVal, 'DsiComplex.unitPid')              : undefined,
            dateTime:             optText(map, 'dateTime', 'DsiComplex'),
            bivariateUncertainty: biv !== undefined   ? decodeMultiUnc(biv)                                     : inherited,
        });
    }
    if (form === 'polar') {
        const phPid = map.get('unitPhasePid');
        return DSIComplex.fromPolar({
            valueMagnitude:       first,
            valuePhase:           sec,
            unit,
            unitPhase:            reqText(map, 'unitPhase', 'DsiComplex'),
            componentUniqueIds:   ids,
            label:                optText(map, 'label', 'DsiComplex'),
            quantityKind:         qkVal !== undefined ? decodeQuantityKindPid(qkVal, 'DsiComplex.quantityKind') : undefined,
            unitPid:              upVal !== undefined ? decodeUnitPid(upVal, 'DsiComplex.unitPid')              : undefined,
            unitPhasePid:         phPid !== undefined ? decodeUnitPid(phPid, 'DsiComplex.unitPhasePid')         : undefined,
            dateTime:             optText(map, 'dateTime', 'DsiComplex'),
            bivariateUncertainty: biv !== undefined   ? decodeMultiUnc(biv)                                     : inherited,
        });
    }
    throw invalidMcbor(`Invalid DsiComplex.form '${form}'.`);
}

function decodeDSIComplex(val: CborValue, inherited?: DSIBivariateUncertainty): DSIComplex {
    const map = expectMap(val, 'DsiComplex');
    const dsi = reqText(map, 'dsi', 'DsiComplex');
    if (dsi !== 'complex') {
        throw invalidMcbor(`Expected D-SI 'complex', got '${dsi}'.`);
    }
    return decodeDSIComplexFromMap(map, inherited);
}

function encodeDSIRealList(list: DSIRealList, registry?: UnitRegistry): CborMap {
    const encodedItems = list.items.map(item => encodeDSIReal(realListRowForWire(list, item), registry));
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('realList')],
        [cbor.text('items'), cbor.array(encodedItems)],
    ];
    pushOptNonEmptyText(entries, 'label', list.label);
    pushOptText(entries, 'dateTime', list.dateTime);
    if (list.listQuantityKind !== undefined) {
        entries.push([cbor.text('listQuantityKind'), encodeDsiPid(list.listQuantityKind)]);
    }
    if (list.listUnit !== undefined) {
        entries.push([cbor.text('listUnit'), cbor.text(list.listUnit.text)]);
    }
    if (list.listUnitPid !== undefined) {
        entries.push([cbor.text('listUnitPid'), encodeDsiPid(list.listUnitPid)]);
    }
    pushOptInt(entries, list.legacyDigit ? 'listsignificantDigit' : 'listSignificantDigit', list.listSignificantDigit);
    if (list.listUnivariateUncertainty !== undefined) {
        entries.push([cbor.text(list.legacyListUncertainty ? 'listUnivariateUnc' : 'listUnivariateUncertainty'), encodeUnivariateUnc(list.listUnivariateUncertainty)]);
    }
    if (list.multivariateUncertainty !== undefined) {
        entries.push([cbor.text('multivariateUncertainty'), encodeRegionMU(list.multivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIRealListFromMap(map: ReadonlyMap<string, CborValue>, registry?: UnitRegistry): DSIRealList {
    const listQk   = map.get('listQuantityKind');
    const listUpid = map.get('listUnitPid');
    const listUncV = map.get(spelling(map, 'listUnivariateUncertainty', 'listUnivariateUnc'));
    const multiVal = map.get('multivariateUncertainty');
    const listUnc  = listUncV !== undefined ? decodeUnivariateUnc(listUncV) : undefined;

    const rawItems = reqArray(map, 'items', 'DsiRealList', item => decodeDSIReal(item, registry));
    const quantityKind = listQk !== undefined ? decodeQuantityKindPid(listQk, 'DsiRealList.listQuantityKind') : undefined;
    const unitPid = listUpid !== undefined ? decodeUnitPid(listUpid, 'DsiRealList.listUnitPid') : undefined;
    const digit = optSafeInt(map, spelling(map, 'listSignificantDigit', 'listsignificantDigit'), 'DsiRealList');
    const items = rawItems.map(item => item.with({
        quantityKind:     item.quantityKind ?? quantityKind,
        unitPid:          item.unitPid ?? unitPid,
        significantDigit: item.significantDigit ?? digit,
        uncertainty:      item.uncertainty ?? listUnc,
    }));

    return new DSIRealList({
        items,
        label:                     optText(map, 'label', 'DsiRealList'),
        dateTime:                  optText(map, 'dateTime', 'DsiRealList'),
        listQuantityKind:          quantityKind,
        listUnit:                  optText(map, 'listUnit', 'DsiRealList'),
        listUnitPid:               unitPid,
        listSignificantDigit:      digit,
        legacyDigit: map.has('listsignificantDigit'),
        legacyListUncertainty: map.has('listUnivariateUnc'),
        listUnivariateUncertainty: listUnc,
        multivariateUncertainty:   multiVal !== undefined ? decodeRegionMU(multiVal)                                      : undefined,
    });
}

export function encodeDSIRealListXmlList(list: DSIRealListXmlList): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('realListXMLList')],
        [cbor.text('values'), cbor.array(list.values.map(encodeDsiDecimal))],
        [cbor.text('units'), cbor.array(list.units.map(u => cbor.text(u.text)))],
    ];
    pushOptArray(entries, 'uniqueIds', list.uniqueIds, cbor.text);
    pushOptArray(entries, 'labels', list.labels, cbor.text);
    pushOptArray(entries, 'quantityKinds', list.quantityKinds, encodeDsiPid);
    pushOptArray(entries, 'unitPids', list.unitPids, encodeDsiPid);
    pushOptArray(entries, 'significantDigits', list.significantDigits, cbor.int);
    pushOptArray(entries, 'dateTimes', list.dateTimes, cbor.text);
    pushOptArray(entries, 'univariateUncertainties', list.univariateUncertainties, encodeUnivariateUnc);
    if (list.multivariateUncertainty !== undefined) {
        entries.push([cbor.text('multivariateUncertainty'), encodeMultiUnc(list.multivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIRealListXmlListFromMap(map: ReadonlyMap<string, CborValue>): DSIRealListXmlList {
    const multiVal = map.get('multivariateUncertainty');
    return new DSIRealListXmlList({
        values:                  reqArray(map, 'values', 'DsiRealListXmlList', i => decodeDsiDecimal(i, 'values[]')),
        units:                   reqArray(map, 'units', 'DsiRealListXmlList', i => expectText(i, 'units[]')),
        uniqueIds:               optArray(map, 'uniqueIds', 'DsiRealListXmlList', i => expectText(i, 'uniqueIds[]')),
        labels:                  optArray(map, 'labels', 'DsiRealListXmlList', i => expectText(i, 'labels[]')),
        quantityKinds:           optArray(map, 'quantityKinds', 'DsiRealListXmlList', i => decodeQuantityKindPid(i, 'quantityKinds[]')),
        unitPids:                optArray(map, 'unitPids', 'DsiRealListXmlList', i => decodeUnitPid(i, 'unitPids[]')),
        significantDigits:       optArray(map, 'significantDigits', 'DsiRealListXmlList', i => expectSafeInt(i, 'significantDigits[]')),
        dateTimes:               optArray(map, 'dateTimes', 'DsiRealListXmlList', i => expectText(i, 'dateTimes[]')),
        univariateUncertainties: optArray(map, 'univariateUncertainties', 'DsiRealListXmlList', decodeUnivariateUnc),
        multivariateUncertainty: multiVal !== undefined ? decodeMultiUnc(multiVal) : undefined,
    });
}

export function decodeDSIRealListXmlList(val: CborValue): DSIRealListXmlList {
    const map = expectMap(val, 'DsiRealListXmlList');
    const dsi = reqText(map, 'dsi', 'DsiRealListXmlList');
    if (dsi !== 'realListXMLList') {
        throw invalidMcbor(`Expected D-SI 'realListXMLList', got '${dsi}'.`);
    }
    return decodeDSIRealListXmlListFromMap(map);
}

function encodeDSIRealIntervalXmlList(list: DSIRealIntervalXmlList): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('realIntervalXMLList')],
        [cbor.text('lowerBounds'), cbor.array(list.lowerBounds.map(encodeDsiDecimal))],
        [cbor.text('upperBounds'), cbor.array(list.upperBounds.map(encodeDsiDecimal))],
        [cbor.text('lowerBoundsInclusive'), cbor.bool(list.lowerBoundsInclusive)],
        [cbor.text('upperBoundsInclusive'), cbor.bool(list.upperBoundsInclusive)],
        [cbor.text('units'), cbor.array(list.units.map(u => cbor.text(u.text)))],
    ];
    pushOptArray(entries, 'labels', list.labels, cbor.text);
    pushOptArray(entries, 'unitPids', list.unitPids, encodeDsiPid);
    pushOptArray(entries, 'quantityKinds', list.quantityKinds, encodeDsiPid);
    pushOptArray(entries, 'dateTimes', list.dateTimes, cbor.text);
    return cbor.map(entries);
}

function decodeDSIRealIntervalXmlListFromMap(map: ReadonlyMap<string, CborValue>): DSIRealIntervalXmlList {
    return new DSIRealIntervalXmlList({
        lowerBounds:          reqArray(map, 'lowerBounds', 'DsiRealIntervalXmlList', i => decodeDsiDecimal(i, 'lowerBounds[]')),
        upperBounds:          reqArray(map, 'upperBounds', 'DsiRealIntervalXmlList', i => decodeDsiDecimal(i, 'upperBounds[]')),
        lowerBoundsInclusive: reqBool(map, 'lowerBoundsInclusive', 'DsiRealIntervalXmlList'),
        upperBoundsInclusive: reqBool(map, 'upperBoundsInclusive', 'DsiRealIntervalXmlList'),
        units:                reqArray(map, 'units', 'DsiRealIntervalXmlList', i => expectText(i, 'units[]')),
        labels:               optArray(map, 'labels', 'DsiRealIntervalXmlList', i => expectText(i, 'labels[]')),
        unitPids:             optArray(map, 'unitPids', 'DsiRealIntervalXmlList', i => decodeUnitPid(i, 'unitPids[]')),
        quantityKinds:        optArray(map, 'quantityKinds', 'DsiRealIntervalXmlList', i => decodeQuantityKindPid(i, 'quantityKinds[]')),
        dateTimes:            optArray(map, 'dateTimes', 'DsiRealIntervalXmlList', i => expectText(i, 'dateTimes[]')),
    });
}

function encodeDSIComplexList(list: DSIComplexList): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('complexList')],
        [cbor.text('items'), cbor.array(list.items.map(item => encodeDSIComplex(item, list.listBivariateUncertainty)))],
    ];
    pushOptNonEmptyText(entries, 'label', list.label);
    pushOptText(entries, 'dateTime', list.dateTime);
    if (list.listQuantityKind !== undefined) {
        entries.push([cbor.text('listQuantityKind'), encodeDsiPid(list.listQuantityKind)]);
    }
    if (list.listUnit !== undefined) {
        entries.push([cbor.text('listUnit'), cbor.text(list.listUnit.text)]);
    }
    if (list.listUnitPhase !== undefined) {
        entries.push([cbor.text('listUnitPhase'), cbor.text(list.listUnitPhase.text)]);
    }
    if (list.listUnitPid !== undefined) {
        entries.push([cbor.text('listUnitPid'), encodeDsiPid(list.listUnitPid)]);
    }
    if (list.listUnitPhasePid !== undefined) {
        entries.push([cbor.text('listUnitPhasePid'), encodeDsiPid(list.listUnitPhasePid)]);
    }
    if (list.emptyListBivariateUnc) {
        entries.push([cbor.text('emptyListBivariateUnc'), cbor.bool(true)]);
    } else if (list.listBivariateUncertainty !== undefined) {
        entries.push([cbor.text('listBivariateUncertainty'), encodeMultiUnc(list.listBivariateUncertainty)]);
    }
    if (list.multivariateUncertainty !== undefined) {
        entries.push([cbor.text('multivariateUncertainty'), encodeRegionMU(list.multivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIComplexListFromMap(map: ReadonlyMap<string, CborValue>): DSIComplexList {
    const listQk   = map.get('listQuantityKind');
    const listUpid = map.get('listUnitPid');
    const listPhP  = map.get('listUnitPhasePid');
    const listBiv  = map.get('listBivariateUncertainty');
    const multiVal = map.get('multivariateUncertainty');
    const emptyListBivariateUnc = map.has('emptyListBivariateUnc');
    if (emptyListBivariateUnc && (listBiv !== undefined || !reqBool(map, 'emptyListBivariateUnc', 'DsiComplexList'))) {
        throw invalidMcbor('Invalid empty listBivariateUnc marker.');
    }
    const inherited = listBiv !== undefined ? decodeMultiUnc(listBiv) : undefined;
    return new DSIComplexList({
        items:                    reqArray(map, 'items', 'DsiComplexList', item => decodeDSIComplex(item, inherited)),
        label:                    optText(map, 'label', 'DsiComplexList'),
        dateTime:                 optText(map, 'dateTime', 'DsiComplexList'),
        listQuantityKind:         listQk !== undefined   ? decodeQuantityKindPid(listQk, 'DsiComplexList.listQuantityKind') : undefined,
        listUnit:                 optText(map, 'listUnit', 'DsiComplexList'),
        listUnitPhase:            optText(map, 'listUnitPhase', 'DsiComplexList'),
        listUnitPid:              listUpid !== undefined ? decodeUnitPid(listUpid, 'DsiComplexList.listUnitPid')            : undefined,
        listUnitPhasePid:         listPhP !== undefined  ? decodeUnitPid(listPhP, 'DsiComplexList.listUnitPhasePid')        : undefined,
        emptyListBivariateUnc,
        listBivariateUncertainty: inherited,
        multivariateUncertainty:  multiVal !== undefined ? decodeRegionMU(multiVal)                                         : undefined,
    });
}

function encodeDSIComplexListXmlList(list: DSIComplexListXmlList): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('complexListXMLList')],
        [cbor.text('form'), cbor.text(list.form)],
        [cbor.text('firstComponents'), cbor.array(list.firstComponents.map(encodeDsiDecimal))],
        [cbor.text('secondComponents'), cbor.array(list.secondComponents.map(encodeDsiDecimal))],
        [cbor.text('units'), cbor.array(list.units.map(u => cbor.text(u.text)))],
    ];
    if (list.phaseUnits !== undefined && list.phaseUnits.length > 0) {
        entries.push([cbor.text('phaseUnits'), cbor.array(list.phaseUnits.map(u => cbor.text(u.text)))]);
    }
    pushOptArray(entries, 'labels', list.labels, cbor.text);
    pushOptArray(entries, 'quantityKinds', list.quantityKinds, encodeDsiPid);
    pushOptArray(entries, 'unitPids', list.unitPids, encodeDsiPid);
    pushOptArray(entries, 'phaseUnitPids', list.phaseUnitPids, encodeDsiPid);
    pushOptArray(entries, 'dateTimes', list.dateTimes, cbor.text);
    if (list.bivariateUncertainty !== undefined) {
        entries.push([cbor.text('bivariateUncertainty'), encodeMultiUnc(list.bivariateUncertainty)]);
    }
    if (list.multivariateUncertainty !== undefined) {
        entries.push([cbor.text('multivariateUncertainty'), encodeMultiUnc(list.multivariateUncertainty)]);
    }
    return cbor.map(entries);
}

function decodeDSIComplexListXmlListFromMap(map: ReadonlyMap<string, CborValue>): DSIComplexListXmlList {
    const form  = reqText(map, 'form', 'DsiComplexListXmlList');
    const first = reqArray(map, 'firstComponents', 'DsiComplexListXmlList', i => decodeDsiDecimal(i, 'firstComponents[]'));
    const sec   = reqArray(map, 'secondComponents', 'DsiComplexListXmlList', i => decodeDsiDecimal(i, 'secondComponents[]'));
    const units = reqArray(map, 'units', 'DsiComplexListXmlList', i => expectText(i, 'units[]'));
    const biv   = map.get('bivariateUncertainty');
    const multi = map.get('multivariateUncertainty');

    if (form === 'cartesian') {
        return DSIComplexListXmlList.fromCartesian({
            realValues:              first,
            imagValues:              sec,
            units,
            labels:                  optArray(map, 'labels', 'DsiComplexListXmlList', i => expectText(i, 'labels[]')),
            quantityKinds:           optArray(map, 'quantityKinds', 'DsiComplexListXmlList', i => decodeQuantityKindPid(i, 'quantityKinds[]')),
            unitPids:                optArray(map, 'unitPids', 'DsiComplexListXmlList', i => decodeUnitPid(i, 'unitPids[]')),
            dateTimes:               optArray(map, 'dateTimes', 'DsiComplexListXmlList', i => expectText(i, 'dateTimes[]')),
            bivariateUncertainty:    biv !== undefined   ? decodeMultiUnc(biv)   : undefined,
            multivariateUncertainty: multi !== undefined ? decodeMultiUnc(multi) : undefined,
        });
    }
    if (form === 'polar') {
        return DSIComplexListXmlList.fromPolar({
            magnitudes:              first,
            phases:                  sec,
            units,
            phaseUnits:              reqArray(map, 'phaseUnits', 'DsiComplexListXmlList', i => expectText(i, 'phaseUnits[]')),
            labels:                  optArray(map, 'labels', 'DsiComplexListXmlList', i => expectText(i, 'labels[]')),
            quantityKinds:           optArray(map, 'quantityKinds', 'DsiComplexListXmlList', i => decodeQuantityKindPid(i, 'quantityKinds[]')),
            unitPids:                optArray(map, 'unitPids', 'DsiComplexListXmlList', i => decodeUnitPid(i, 'unitPids[]')),
            phaseUnitPids:           optArray(map, 'phaseUnitPids', 'DsiComplexListXmlList', i => decodeUnitPid(i, 'phaseUnitPids[]')),
            dateTimes:               optArray(map, 'dateTimes', 'DsiComplexListXmlList', i => expectText(i, 'dateTimes[]')),
            bivariateUncertainty:    biv !== undefined   ? decodeMultiUnc(biv)   : undefined,
            multivariateUncertainty: multi !== undefined ? decodeMultiUnc(multi) : undefined,
        });
    }
    throw invalidMcbor(`Invalid DsiComplexListXmlList.form '${form}'.`);
}

export function encodeDSIList(list: DSIList, registry?: UnitRegistry): CborMap {
    const entries: CborEntry[] = [
        [cbor.text('dsi'), cbor.text('list')],
        [cbor.text('children'), cbor.array(list.children.map(c => encodeDSIQuantity(c, registry)))],
    ];
    pushOptNonEmptyText(entries, 'label', list.label);
    pushOptText(entries, 'dateTime', list.dateTime);
    return cbor.map(entries);
}

function decodeDSIListMember(val: CborValue, registry?: UnitRegistry): DSIListMember {
    const qty = decodeDSIQuantity(val, registry);
    switch (qty.kind) {
        case 'realList':
        case 'realListXMLList':
        case 'complexList':
        case 'complexListXMLList':
        case 'list':
            return qty;
        default:
            throw invalidMcbor(`D-SI quantity '${qty.kind}' is not a valid <si:list> child member.`);
    }
}

export function decodeDSIListFromMap(map: ReadonlyMap<string, CborValue>, registry?: UnitRegistry): DSIList {
    return new DSIList({
        children: reqArray(map, 'children', 'DsiList', item => decodeDSIListMember(item, registry)),
        label:    optText(map, 'label', 'DsiList'),
        dateTime: optText(map, 'dateTime', 'DsiList'),
    });
}

export function encodeDSIQuantity(qty: AnyDSIQuantity, registry?: UnitRegistry): CborValue {
    switch (qty.kind) {
        case 'real':
            return encodeDSIReal(qty, registry);
        case 'realInterval':
            return encodeDSIRealInterval(qty);
        case 'constant':
            return encodeDSIConstant(qty);
        case 'complex':
            return encodeDSIComplex(qty);
        case 'hybrid':
            return cbor.map([
                [cbor.text('dsi'), cbor.text('hybrid')],
                [cbor.text('representations'), cbor.array(qty.representations.map(r => encodeDSIQuantity(r, registry)))],
            ]);
        case 'realList':
            return encodeDSIRealList(qty, registry);
        case 'realListXMLList':
            return encodeDSIRealListXmlList(qty);
        case 'realIntervalXMLList':
            return encodeDSIRealIntervalXmlList(qty);
        case 'complexList':
            return encodeDSIComplexList(qty);
        case 'complexListXMLList':
            return encodeDSIComplexListXmlList(qty);
        case 'list':
            return encodeDSIList(qty, registry);
    }
}

export function decodeDSIQuantity(val: CborValue, registry?: UnitRegistry): AnyDSIQuantity {
    if (cbor.isTagged(val, METROLOGICAL_VALUE_TAG)) {
        const mv = metrologicalValueFromCbor(val, {
            strict: true,
            ...(registry !== undefined ? { registry } : {}),
        });
        return DSIReal.fromMetrologicalValue(mv);
    }
    const map = expectMap(val, 'DsiQuantity');
    const dsi = reqText(map, 'dsi', 'DsiQuantity');
    switch (dsi) {
        case 'real':
            return decodeDSIRealFromMap(map);
        case 'realInterval':
            return decodeDSIRealIntervalFromMap(map);
        case 'constant':
            return decodeDSIConstantFromMap(map);
        case 'complex':
            return decodeDSIComplexFromMap(map);
        case 'hybrid':
            return new DSIHybrid(
                reqArray(map, 'representations', 'DsiHybrid', item => decodeDSIQuantity(item, registry)),
            );
        case 'realList':
            return decodeDSIRealListFromMap(map, registry);
        case 'realListXMLList':
            return decodeDSIRealListXmlListFromMap(map);
        case 'realIntervalXMLList':
            return decodeDSIRealIntervalXmlListFromMap(map);
        case 'complexList':
            return decodeDSIComplexListFromMap(map);
        case 'complexListXMLList':
            return decodeDSIComplexListXmlListFromMap(map);
        case 'list':
            return decodeDSIListFromMap(map, registry);
        default:
            throw invalidMcbor(`Unknown D-SI quantity kind '${dsi}'.`);
    }
}
