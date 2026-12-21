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

import { attributeValue as attr, childElement, childElements, descendantElements, elementText,
         equalsQName, parseXml, type XmlDocument, type XmlElement, type XmlParseLimits } from '../xml/index.js';
import { DCCSchema } from './dccSchema.js';
import { DCCSchemaError } from '../errors.js';
import { EMBEDDED_SCHEMATRON } from './v3.4.0.generated.js';
import { metrology, tokens } from './schematronMetrology.js';

/** Severity of a failed assertion or successful report. */
export type DCCSchematronRole = 'error' | 'warning' | 'information';

/** One finding from the fixed Vanaheimr DCC 3.4.0-rc.4 profile. */
export interface DCCSchematronFinding {
    readonly id:       string;
    readonly role:     DCCSchematronRole;
    /** Prefix-independent XPath with one-based sibling indexes, as in SVRL. */
    readonly location: string;
    readonly message:  string;
}

/** Semantic verdict, independent of XSD validation. Only errors invalidate the profile. */
export interface DCCSchematronResult {
    readonly isValid:  boolean;
    readonly findings: readonly DCCSchematronFinding[];
}

const D = DCCSchema.NAMESPACE_URI;
const S = DCCSchema.SI_NAMESPACE_URI;
const SCH = 'http://purl.oclc.org/dsdl/schematron';
const fields = [['METHOD', 'usedMethods'], ['SOFTWARE', 'usedSoftware'], ['CONDITION', 'influenceConditions']] as const;

function normalized(value: string): string {
    return tokens(value).join(' ');
}

// Only the bundled profile supplies metadata. No XPath supplied by an input document is evaluated.
function loadProfile(): {
    rules: Map<string, Omit<DCCSchematronFinding, 'location'>>;
    spacing: Map<string, string>;
    countries: Set<string>;
    languages: Set<string>;
} {
    const root = parseXml(EMBEDDED_SCHEMATRON).root;
    const rules = new Map<string, Omit<DCCSchematronFinding, 'location'>>();
    const spacing = new Map<string, string>();
    for (const rule of descendantElements(root, SCH, 'rule')) {
        for (const test of childElements(rule, SCH)) {
            if (test.name.localName === 'let') continue;
            const id = attr(test, 'id');
            const role = attr(test, 'role');
            if (!id || rules.has(id) || !(role === 'error' || role === 'warning' || role === 'information')) {
                throw new DCCSchemaError('ERR_SCHEMA_COMPILE', 'Invalid embedded Schematron rule.');
            }
            rules.set(id, { id, role, message: normalized(elementText(test)) });
            if (id.startsWith('SPACE-')) {
                for (const selector of (attr(rule, 'context') ?? '').split(' | ')) {
                    if (!selector.includes('/@')) spacing.set(selector, id);
                }
            }
        }
    }
    function codes(name: string): Set<string> {
        const node = descendantElements(root, SCH, 'let').find(el => attr(el, 'name') === name);
        const list = node && attr(node, 'value')?.split("'")[1];
        if (!list) throw new DCCSchemaError('ERR_SCHEMA_COMPILE', 'Missing Schematron code list.');
        return new Set(tokens(list));
    }
    return { rules, spacing, countries: codes('countries'), languages: codes('languages') };
}

let cachedProfile: ReturnType<typeof loadProfile> | undefined;
type Element = XmlElement;
type Report = (id: string, attribute?: string) => void;

function is(el: Element | undefined, ns: string, name: string): boolean {
    return el?.name.namespaceUri === ns && el.name.localName === name;
}

function child(el: Element | undefined, ns: string, name: string): Element | undefined {
    return el && childElement(el, ns, name);
}

function text(el: Element | undefined): string {
    return el ? elementText(el) : '';
}

// Gregorian day number and explicit offset in minutes. Unzoned dates use UTC.
function dateMinutes(value: string): bigint | undefined {
    const m = /^(-?[0-9]{4,})-([0-9]{2})-([0-9]{2})(?:Z|([+-])([0-9]{2}):([0-9]{2}))?$/.exec(normalized(value));
    if (!m) return undefined;
    const month = Number(m[2]);
    const year = BigInt(m[1] ?? '') - (month < 3 ? 1n : 0n);
    const era = (year < 0n ? year - 399n : year) / 400n;
    const y = year - era * 400n;
    const marchMonth = BigInt(month < 3 ? month + 9 : month - 3);
    const days = era * 146097n + y * 365n + y / 4n - y / 100n + (153n * marchMonth + 2n) / 5n + BigInt(m[3] ?? '');
    const offset = (Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) * (m[4] === '-' ? -1 : 1);
    return days * 1440n - BigInt(offset);
}

function decimal(value: string): { n: bigint, scale: number } | undefined {
    const v = normalized(value);
    if (!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(v)) return undefined;
    const dot = v.indexOf('.');
    return { n: BigInt(v.replace('.', '')), scale: dot < 0 ? 0 : v.length - dot - 1 };
}

function checkRatio(single: Element, real: Element | undefined, absolute: Element | undefined, report: Report): void {
    const unit = text(child(single, S, 'unit'));
    if (!['\\one', '\\percent', '\\ppm'].includes(unit)) return;
    const x = decimal(text(child(real, S, 'value')));
    const r = decimal(text(child(single, S, 'value')));
    const a = decimal(text(absolute));
    if (!x || !r || !a) return;
    const factor = unit === '\\percent' ? 100n : unit === '\\ppm' ? 1000000n : 1n;
    const left = r.n * (x.n < 0n ? -x.n : x.n);
    const right = a.n * factor;
    const delta = x.scale + r.scale - a.scale;
    if (x.n === 0n || (delta > 0 ? left !== right * 10n ** BigInt(delta) : left * 10n ** BigInt(-delta) !== right)) {
        report('REL-RATIO');
    }
}

function wrongLength(el: Element, size: number): boolean {
    const length = tokens(elementText(el)).length;
    return length !== 1 && length !== size;
}

function relative(el: Element, quantity: Element, report: Report): void {
    const real = child(quantity, S, 'real');
    const list = child(quantity, S, 'realListXMLList');
    const size = tokens(text(child(list, S, 'valueXMLList'))).length;
    const single = child(el, D, 'relativeUncertaintySingle');
    const legacy = child(el, D, 'relativeUncertaintyXmlList');
    const current = child(el, D, 'relativeUncertaintyValue');
    const series = child(legacy, S, 'valueXMLList') ?? child(el, D, 'relativeUncertaintyValueXMLList');
    const absolute = child(child(real, S, 'expandedUnc'), S, 'uncertainty') ??
        child(child(child(real, S, 'measurementUncertaintyUnivariate'), S, 'expandedMU'), S, 'valueExpandedMU');
    if (legacy && !child(list, S, 'expandedUncXMLList') &&
        !child(child(list, S, 'measurementUncertaintyUnivariateXMLList'), S, 'expandedMUXMLList')) report('REL-LIST-BASE');
    if (child(single, S, 'value') && !absolute) report('REL-BASE');
    if ((single ?? current) && !real) report('REL-SCALAR');
    if (series && !list) report('REL-LIST');
    if (single) checkRatio(single, real, absolute, report);
    if (series && size && wrongLength(series, size)) report('REL-COUNT');
    const parameters = ['unitRelativeUncertaintyXMLList', 'coverageFactorXMLList', 'coverageProbabilityXMLList', 'distributionXMLList'];
    if (childElements(el, S).some(p => parameters.includes(p.name.localName) && wrongLength(p, size))) report('REL-PARAMETERS');
    const values = [text(current), text(child(single, S, 'value')), ...tokens(text(series))];
    if (values.some(v => /^-[0.]*[1-9]/.test(normalized(v)))) report('REL-SIGN');
}

function uncertainties(list: Element, report: Report): void {
    const size = tokens(text(child(list, S, 'valueXMLList'))).length;
    const magnitudes = ['uncertaintyXMLList', 'standardUncXMLList', 'valueExpandedMUXMLList', 'valueStandardMUXMLList'];
    const parameters = ['coverageFactorXMLList', 'coverageProbabilityXMLList', 'distributionXMLList',
                        'distrParameter1XMLList', 'distrParameter2XMLList', 'degreesOfFreedomXMLList',
                        'intervalMinXMLList', 'intervalMaxXMLList'];
    const containers = childElements(list, S).flatMap(el => {
        if (el.name.localName === 'measurementUncertaintyUnivariateXMLList') return childElements(el);
        return ['expandedUncXMLList', 'coverageIntervalXMLList'].includes(el.name.localName) ? [el] : [];
    });
    const mismatches = containers.flatMap(el => childElements(el, S)).filter(v => wrongLength(v, size));
    if (mismatches.some(v => magnitudes.includes(v.name.localName))) report('MU-COUNT');
    if (mismatches.some(v => parameters.includes(v.name.localName))) report('MU-PARAMETERS');
}

function measurementContext(el: Element, ancestors: Element[], report: Report): void {
    const parent = ancestors.at(-1);
    const global = is(el, D, 'measurementResults') || is(el, D, 'measurementResult');
    const local = is(el, D, 'quantity') && is(parent, D, 'data') && is(ancestors.at(-2), D, 'result');
    const inResults = ancestors.some(a => is(a, D, 'measurementResults')) && !ancestors.some(a => is(a, D, 'metaData'));
    const list = is(el, D, 'list') && inResults;
    const item = is(el, D, 'quantity') && is(parent, D, 'list') && inResults;
    if (!global && !local && !list && !item) return;
    for (const [id, field] of fields) {
        if (child(el, D, field)) {
            report(id + (global ? '-GLOBAL' : list ? '-LIST' : local ? '-LOCAL' : '-ITEM'));
        } else if (local || list) {
            const inherited = ancestors.some(a =>
                (is(a, D, 'measurementResults') || is(a, D, 'measurementResult') || (list && is(a, D, 'list'))) &&
                child(a, D, field));
            if (!inherited && (local || childElements(el, D, 'quantity').some(q => !child(q, D, field)))) {
                report(id + (list ? '-LIST-MISSING' : '-MISSING'));
            }
        }
    }
}

function evaluate(root: Element): DCCSchematronResult {
    if (!equalsQName(root.name, DCCSchema.ROOT_ELEMENT_NAME)) {
        throw new DCCSchemaError('ERR_SCHEMA_VALIDATION', 'Expected a DCC digitalCalibrationCertificate root.');
    }
    const profile = cachedProfile ??= loadProfile();
    const findings: DCCSchematronFinding[] = [];
    const ids = new Set<string>();
    const references = new Set<string>();
    const languages = new Set<string>();
    const units = new Set<string>();
    const identifiers = new Set<string>();
    for (const el of [root, ...descendantElements(root)]) {
        if (is(el, S, 'uniqueID') || is(el, S, 'uniqueIDXMLList')) {
            for (const value of tokens(elementText(el))) identifiers.add(value);
        }
        if (el.name.namespaceUri !== D) continue;
        const id = attr(el, 'id');
        if (id !== undefined) ids.add(normalized(id));
        for (const ref of tokens(attr(el, 'refId') ?? '')) references.add(ref);
        if (is(el, D, 'coreData')) {
            for (const lang of childElements(el, D, 'usedLangCodeISO639_1')) languages.add(elementText(lang));
        }
        if (is(el, D, 'statement')) {
            for (const unit of childElements(el, D, 'nonSIUnit')) units.add(elementText(unit));
        }
    }

    const ancestors: Element[] = [];
    function visit(el: Element, path: string, siblingLanguages: Set<string>): void {
        const parent = ancestors.at(-1);
        const grand = ancestors.at(-2);
        const { namespaceUri: ns, localName: name } = el.name;
        const report: Report = (id, attribute) => {
            const rule = profile.rules.get(id);
            if (!rule) throw new DCCSchemaError('ERR_SCHEMA_COMPILE', 'Unknown Schematron rule ' + id);
            const location = attribute ? path + '/@Q{}' + attribute : path;
            findings.push(Object.freeze({ ...rule, location }));
        };
        if (el === root && attr(el, 'schemaVersion') !== DCCSchema.SCHEMA_VERSION) report('VERSION');
        if (ns === D) {
            if (['measurementResults', 'measurementResult', 'list', 'quantity'].includes(name)) {
                measurementContext(el, ancestors, report);
            }
            const id = attr(el, 'id');
            if (id !== undefined && !references.has(normalized(id))) report('ID-UNUSED', 'id');
            for (const key of ['refId', 'refType']) {
                const value = attr(el, key);
                if (value === undefined) continue;
                if (key === 'refId' && tokens(value).some(ref => !ids.has(ref))) report('REF-UNKNOWN', key);
                if (!value || value !== normalized(value)) report(key === 'refId' ? 'SPACE-REFID' : 'SPACE-REFTYPE', key);
            }
            if (name === 'usedLangCodeISO639_1') {
                const lang = elementText(el);
                if (!profile.languages.has(lang)) report('LANG-USED');
                if (siblingLanguages.has(lang)) report('LANG-DUPLICATE');
                siblingLanguages.add(lang);
            }
            if (name === 'mandatoryLangCodeISO639_1' && !profile.languages.has(elementText(el))) report('LANG-MANDATORY');
            if (name === 'countryCodeISO3166_1' && !profile.countries.has(elementText(el))) report('COUNTRY');
            if (name === 'content') {
                const lang = attr(el, 'lang');
                if (lang !== undefined && !languages.has(lang)) report('LANG-UNKNOWN');
                if (lang === undefined && !['name', 'further', 'referral'].some(n => child(grand, D, n))) report('LANG-ABSENT');
            } else {
                const translated = childElements(el, D, 'content').map(c => attr(c, 'lang')).filter(v => v !== undefined);
                if (translated.length) {
                    const present = new Set(translated);
                    if ([...languages].some(lang => !present.has(lang))) report('LANG-INCOMPLETE');
                    if (present.size !== translated.length) report('LANG-REPEATED');
                }
            }
            if (name === 'endPerformanceDate' && is(parent, D, 'coreData')) {
                const begin = dateMinutes(text(child(parent, D, 'beginPerformanceDate')));
                const end = dateMinutes(elementText(el));
                if (begin === undefined || end === undefined || end < begin) report('DATE-ORDER');
            }
            if (name === 'release' && !/^[A-Za-z] ?[0-9]{1,3}(\.[0-9]{1,3}){0,3}$/.test(elementText(el))) report('RELEASE');
            if (name === 'nonSIUnit' && !child(parent, D, 'nonSIDefinition')) report('UNIT-DEFINITION');
            if (name === 'nonSIDefinition' && !child(parent, D, 'nonSIUnit')) report('UNIT-NAME');
            if (name === 'relativeUncertainty') {
                if (is(parent, D, 'uncertainty')) {
                    const count = childElements(el, S).filter(e =>
                        /^(coverageFactor|coverageProbability|distribution)(XMLList)?$/.test(e.name.localName)).length;
                    if (count !== 0 && count !== 3) report('REL-COVERAGE');
                }
                const q = is(parent, D, 'uncertainty') && is(grand, D, 'uncertainties') ? ancestors.at(-3) : parent;
                if (q && is(q, D, 'quantity')) relative(el, q, report);
            }
        } else if (ns === S) {
            metrology(el, ancestors, identifiers, report);
            if (name === 'realListXMLList') uncertainties(el, report);
            if (name === 'unit' && is(parent, S, 'real')) {
                const value = elementText(el);
                if (!value || /[ \t\r\n]/.test(value)) report('UNIT-SCALAR');
                if (is(grand, S, 'hybrid') && value.startsWith('|') && !units.has(value)) report('UNIT-UNDECLARED');
            }
            const values = name === 'unitXMLList' && child(parent, S, 'valueXMLList');
            if (values) {
                const symbols = tokens(elementText(el));
                if (symbols.length !== 1 && symbols.length !== tokens(elementText(values)).length) report('UNIT-COUNT');
                if (symbols.length > 1 && new Set(symbols).size === 1) report('UNIT-REPEATED');
            }
        }
        const spacing = profile.spacing.get((ns === D ? 'dcc:' : ns === S ? 'si:' : '') + name);
        if (spacing) {
            const value = elementText(el);
            if (!value || value !== normalized(value)) report(spacing);
        }

        ancestors.push(el);
        const positions = new Map<string, number>();
        const seenLanguages = new Set<string>();
        for (const c of childElements(el)) {
            const key = `Q{${c.name.namespaceUri}}${c.name.localName}`;
            const index = (positions.get(key) ?? 0) + 1;
            positions.set(key, index);
            visit(c, `${path}/${key}[${index}]`, seenLanguages);
        }
        ancestors.pop();
    }
    visit(root, `/Q{${D}}${root.name.localName}[1]`, new Set());
    return Object.freeze({ isValid: !findings.some(f => f.role === 'error'), findings: Object.freeze(findings) });
}

/** Offline native implementation of the fixed Vanaheimr Schematron profile. */
export const DCCSchematron = Object.freeze({
    /** Return the bundled .sch source for independent XSLT 2.0 validation. */
    getProfileSource(): string {
        return EMBEDDED_SCHEMATRON;
    },

    /**
     * Evaluate the profile on the original XML or a parsed document. Run DCCSchema.validate
     * separately for XSD conformance. Malformed XML, DTDs and foreign roots throw.
     */
    validate(input: string | XmlDocument, limits?: XmlParseLimits): DCCSchematronResult {
        return evaluate(typeof input === 'string' ? parseXml(input, { limits, preserveWhitespace: true }).root : input.root);
    },
});
