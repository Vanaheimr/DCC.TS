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

import { childElement, childElements, elementText, type XmlElement } from '../xml/ast.js';
import { DCCSchema } from './dccSchema.js';

const S = DCCSchema.SI_NAMESPACE_URI;
type Report = (id: string) => void;

export function tokens(value: string): string[] {
    return value.split(/[ \t\r\n]+/).filter(Boolean);
}

function fields(el: XmlElement | undefined, ...names: string[]): string[] {
    if (!el) return [];
    return childElements(el, S).filter(e => names.includes(e.name.localName)).flatMap(e => tokens(elementText(e)));
}

function has(el: XmlElement | undefined, name: string): boolean {
    return el !== undefined && childElement(el, S, name) !== undefined;
}

function named(el: XmlElement | undefined, name: string): boolean {
    return el?.name.namespaceUri === S && el.name.localName === name;
}

// An unbounded decimal exponent is kept separate even for products. A large
// difference of orders never requires allocating the intervening zeroes.
interface Exact { n: bigint; exponent: bigint }

function exact(value: string | undefined, shift = 0n): Exact | undefined {
    if (!value || !/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value)) return undefined;
    const [digits = '', power = '0'] = value.split(/[eE]/);
    const dot = digits.indexOf('.');
    return {
        n: BigInt(digits.replace('.', '')),
        exponent: BigInt(power) + shift - BigInt(dot < 0 ? 0 : digits.length - dot - 1),
    };
}

function compare(a: Exact | undefined, b: Exact | undefined): number | undefined {
    if (!a || !b) return undefined;
    if (a.n === 0n || b.n === 0n || (a.n < 0n) !== (b.n < 0n)) return a.n === b.n ? 0 : a.n < b.n ? -1 : 1;
    const sign = a.n < 0n ? -1 : 1;
    const x = (a.n < 0n ? -a.n : a.n).toString();
    const y = (b.n < 0n ? -b.n : b.n).toString();
    const delta = a.exponent + BigInt(x.length) - b.exponent - BigInt(y.length);
    if (delta !== 0n) return delta < 0n ? -sign : sign;
    const l = x.padEnd(y.length, '0');
    const r = y.padEnd(x.length, '0');
    return l === r ? 0 : l < r ? -sign : sign;
}

function product(a: Exact, b: Exact): Exact {
    return { n: a.n * b.n, exponent: a.exponent + b.exponent };
}

function at(values: string[], i: number): string | undefined {
    return values[values.length === 1 ? 0 : i];
}

function range(el: XmlElement, report: Report): void {
    const suffix = named(el, 'realInterval') ? '' : 'XMLList';
    const lo = fields(el, 'valueLowerBoundIncluded' + suffix, 'valueLowerBoundExcluded' + suffix);
    const hi = fields(el, 'valueUpperBoundIncluded' + suffix, 'valueUpperBoundExcluded' + suffix);
    if (!lo.length || lo.length !== hi.length) report('RANGE-COUNT');
    else {
        const orders = lo.map((v, i) => compare(exact(v), exact(hi[i])));
        if (orders.includes(1)) report('RANGE-ORDER');
        if (orders.includes(0) && (has(el, 'valueLowerBoundExcluded' + suffix) ||
            has(el, 'valueUpperBoundExcluded' + suffix))) report('RANGE-EMPTY');
    }
    const units = fields(el, 'unitXMLList').length;
    if (has(el, 'unitXMLList') && units !== 1 && units !== lo.length) report('RANGE-UNITS');
}

function coverage(el: XmlElement, ancestors: XmlElement[], report: Report): void {
    const owner = ancestors.findLast(a => named(a, 'real') || named(a, 'realList') || named(a, 'realListXMLList'));
    const readings = owner && named(owner, 'realList')
        ? childElements(owner, S, 'real').flatMap(real => fields(real, 'value')) : fields(owner, 'value', 'valueXMLList');
    const lo = fields(el, 'intervalMin', 'intervalMinXMLList');
    const hi = fields(el, 'intervalMax', 'intervalMaxXMLList');
    const size = readings.length || 1;
    if ([lo, hi].some(v => v.length !== 1 && v.length !== size)) return;
    let reversed = false;
    let outside = false;
    for (let i = 0; i < size; i++) {
        const a = exact(at(lo, i));
        const b = exact(at(hi, i));
        const x = exact(readings[i]);
        const order = compare(a, b);
        if (order === 1) reversed = true;
        else if (order !== undefined && (compare(x, a) === -1 || compare(x, b) === 1)) outside = true;
    }
    if (reversed) report('MU-ORDER');
    if (outside) report('MU-OUTSIDE');
}

const metadata = new Set(['labelXMLList', 'significantDigitXMLList', 'dateTimeXMLList',
    'unitPidSIDFXMLList', 'unitPidQUDTXMLList', 'quantityTypeSIDFXMLList', 'quantityTypeQUDTXMLList']);

function series(el: XmlElement, report: Report): void {
    const size = fields(el, 'valueXMLList', 'valueRealXMLList', 'valueMagnitudeXMLList').length;
    const wrong = (v: XmlElement): boolean => {
        const count = tokens(elementText(v)).length;
        return count !== 1 && count !== size;
    };
    const children = childElements(el, S);
    if (children.some(v => metadata.has(v.name.localName) && wrong(v))) report('SERIES-METADATA');
    const ids = fields(el, 'uniqueIDXMLList');
    if (has(el, 'uniqueIDXMLList') && (ids.length !== size || new Set(ids).size !== size)) report('SERIES-IDS');
    if (named(el, 'complexListXMLList')) {
        if (!size || fields(el, 'valueImagXMLList', 'valuePhaseXMLList').length !== size) report('COMPLEX-COUNT');
        if (children.some(v => (named(v, 'unitXMLList') || named(v, 'unitPhaseXMLList')) && wrong(v))) report('COMPLEX-UNITS');
    }
}

interface Cell { value: Exact | undefined; unit: string | undefined }

function matrix(el: XmlElement, ancestors: XmlElement[], report: Report): void {
    const columns = childElements(el, S).map(col => childElements(col, S).flatMap(chunk => {
        const units = fields(chunk, 'unit', 'unitXMLList');
        return fields(chunk, 'value', 'valueXMLList').map((v, i): Cell => ({ value: exact(v), unit: at(units, i) }));
    }));
    const n = columns.length;
    const owner = ancestors.findLast(a => named(a, 'complex') || named(a, 'realList') || named(a, 'realListXMLList'));
    const dimension = !owner ? n : named(owner, 'complex') ? 2 : named(owner, 'realList')
        ? childElements(owner, S, 'real').length : fields(owner, 'valueXMLList').length;
    if (dimension !== n) report('COV-DIMENSION');
    if (!n || columns.some(c => c.length !== n)) {
        report('COV-SQUARE');
        return;
    }

    const issues = new Set<string>();
    for (const [i, col] of columns.entries()) {
        const a = col[i];
        if (!a?.value) continue;
        if (a.value.n < 0n) issues.add('COV-DIAGONAL');
        for (const [j, cell] of col.entries()) {
            const b = columns[j]?.[j];
            if (i === j || !cell.value || !b?.value || a.value.n < 0n || b.value.n < 0n) continue;
            if (cell.unit === a.unit && cell.unit === b.unit &&
                compare(product(cell.value, cell.value), product(a.value, b.value)) === 1) issues.add('COV-BOUND');
        }
    }
    for (const [i, col] of columns.entries()) {
        for (const [j, cell] of col.entries()) {
            if (j >= i) break;
            const mirror = columns[j]?.[i];
            if (mirror && cell.unit === mirror.unit && cell.value && mirror.value &&
                compare(cell.value, mirror.value) !== 0) issues.add('COV-SYMMETRY');
        }
    }
    for (const id of issues) report(id);
}

const shifts = new Map<string, bigint>([
    ['quecto', -30n], ['ronto', -27n], ['yocto', -24n], ['zepto', -21n], ['atto', -18n], ['femto', -15n],
    ['pico', -12n], ['nano', -9n], ['micro', -6n], ['milli', -3n], ['centi', -2n], ['deci', -1n],
    ['deca', 1n], ['hecto', 2n], ['kilo', 3n], ['mega', 6n], ['giga', 9n], ['tera', 12n],
    ['peta', 15n], ['exa', 18n], ['zetta', 21n], ['yotta', 24n], ['ronna', 27n], ['quetta', 30n],
]);
const bases = new Set(['volt', 'ampere', 'watt', 'ohm', 'metre', 'second', 'hertz', 'gram', 'kelvin', 'pascal', 'joule', 'newton']);

function hybrid(el: XmlElement, report: Report): void {
    const items = childElements(el, S).filter(e => named(e, 'real') || named(e, 'constant'));
    if (!items.length) {
        const sizes = childElements(el, S).filter(e => named(e, 'realList') || named(e, 'realListXMLList'))
            .map(e => childElements(e, S, 'real').length + fields(e, 'valueXMLList').length);
        if (new Set(sizes).size > 1) report('HYBRID-COUNT');
        return;
    }
    const units = new Set<string>();
    const dimensions = new Set<string>();
    const values: Exact[] = [];
    for (const item of items) {
        const node = childElement(item, S, 'unit');
        if (!node) continue;
        const unit = elementText(node);
        units.add(unit);
        const parts = unit.split('\\');
        const base = parts.at(-1);
        const shift = parts.length === 2 ? 0n : parts.length === 3 ? shifts.get(parts[1] ?? '') : undefined;
        if (parts[0] !== '' || !base || !bases.has(base) || shift === undefined) continue;
        dimensions.add(base);
        const value = exact(fields(item, 'value')[0], shift);
        if (value) values.push(value);
    }
    if (![...units].some(u => u.startsWith('\\'))) report('HYBRID-SI');
    if (units.size !== items.length) report('HYBRID-UNITS');
    if (dimensions.size > 1) report('HYBRID-DIMENSION');
    else if (values.some(v => compare(v, values[0]) !== 0)) report('HYBRID-VALUE');
}

/** D-SI predicates of the embedded profile, evaluated on the original XML nodes. */
export function metrology(el: XmlElement, ancestors: XmlElement[], identifiers: Set<string>, report: Report): void {
    const parent = ancestors.at(-1);
    switch (el.name.localName) {
        case 'realInterval': case 'realIntervalXMLList':
            range(el, report);
            break;
        case 'coverageInterval': case 'coverageIntervalMU': case 'coverageIntervalXMLList': case 'coverageIntervalMUXMLList':
            coverage(el, ancestors, report);
            break;
        case 'real': case 'complex':
            if ((named(el, 'real') && named(parent, 'realList')) || (named(el, 'complex') && named(parent, 'complexList'))) {
                if (has(el, 'unit') === has(parent, 'listUnit')) report('LIST-UNIT');
                if (has(el, 'valuePhase') && has(el, 'unitPhase') === has(parent, 'listUnitPhase')) report('LIST-PHASE');
            }
            break;
        case 'complexListXMLList': case 'realListXMLList':
            series(el, report);
            break;
        case 'uniqueIDXMLList': {
            const ids = tokens(elementText(el));
            if (named(parent, 'complex') && (ids.length !== 2 || new Set(ids).size !== 2)) report('COMPLEX-IDS');
            break;
        }
        case 'valueMagnitude': case 'valueMagnitudeXMLList':
            if (tokens(elementText(el)).some(v => (exact(v)?.n ?? 0n) < 0n)) report('POLAR-SIGN');
            break;
        case 'dependenciesMU': case 'correlations': {
            const dep = named(el, 'dependenciesMU');
            const code = dep ? 'DEP-' : 'CORR-';
            const ids = fields(el, dep ? 'inputQuantityID' : 'correlatedQuantityID');
            const values = fields(el, dep ? 'valueContributionMU' : 'valueCorrelation');
            if (!ids.length || ids.length !== values.length) report(code + 'COUNT');
            if (new Set(ids).size !== ids.length) report(code + 'DUPLICATE');
            if (ids.some(id => !identifiers.has(id))) report(code + 'EXTERNAL');
            if (dep && fields(ancestors.findLast(a => named(a, 'real')), 'uniqueID').some(id => ids.includes(id))) report('DEP-SELF');
            break;
        }
        case 'covarianceMatrix': case 'covarianceMatrixXMLList':
            matrix(el, ancestors, report);
            break;
        case 'ellipsoidalRegionMUXMLList': case 'rectangularRegionMUXMLList':
            if (named(parent, 'measurementUncertaintyMultivariateXMLList') &&
                childElements(el, S).some(p => !named(p, 'covarianceMatrixXMLList') && tokens(elementText(p)).length !== 1)) {
                report('REGION-PARAMETERS');
            }
            break;
        case 'hybrid':
            hybrid(el, report);
            break;
    }
}
