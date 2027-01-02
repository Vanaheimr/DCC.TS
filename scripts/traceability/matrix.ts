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

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import ts from 'typescript';
import { attributeValue, childElements, descendantElements, elementText, parseXml } from '../../src/xml/index.js';
import {
    EMBEDDED_DCC_XSD, EMBEDDED_SCHEMATRON, EMBEDDED_SI_FORMAT_XSD, EMBEDDED_XMLDSIG_XSD,
} from '../../src/schemas/v3.4.0.generated.js';

export const matrixFile = 'docs/audit/traceability.json';
const suite = 'tests/schemas/schematronReference.test.ts#';
const corpus = 'tests/assets/schematron-reference.json.gz';
const profile = 'schemas/v3.4.0/dcc-3.4.0-rc.4.sch';
const namespace = 'http://purl.oclc.org/dsdl/schematron';

export interface Requirement {
    id: string;
    source: string;
    requirement: string;
    support: 'full' | 'partial' | 'unsupported';
    limitation?: string;
    implementation: string[];
    tests: string[];
}

interface Reference {
    profileSha256: string;
    vectors: { key: string; active: string[]; findings: { id: string }[] }[];
}

function hash(data: string | Buffer): string {
    return createHash('sha256').update(data).digest('hex');
}

// Index declarations, not mentions in comments, imports or string literals.
function declarations(file: string): Set<string> {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
    const names = new Set<string>();
    for (const statement of source.statements) {
        if (ts.isClassDeclaration(statement) || ts.isFunctionDeclaration(statement)) {
            if (statement.name) names.add(statement.name.text);
        } else if (ts.isVariableStatement(statement)) {
            for (const item of statement.declarationList.declarations) {
                if (ts.isIdentifier(item.name)) names.add(item.name.text);
            }
        }
    }
    return names;
}

function titles(file: string): Set<string> {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
    const names = new Set<string>();
    function visit(node: ts.Node): void {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ['it', 'test'].includes(node.expression.text)) {
            const title = node.arguments[0];
            if (title && ts.isStringLiteralLike(title)) names.add(title.text);
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    return names;
}

export function validate(rows: readonly Requirement[], vectors: Set<string>): void {
    const ids = new Set<string>();
    const indexes = new Map<string, Set<string>>();
    if (!rows.length) throw new Error('Empty requirement list');
    for (const row of rows) {
        if (!/^[A-Z][A-Z0-9-]+$/.test(row.id) || ids.has(row.id)) throw new Error('Invalid or duplicate ID: ' + row.id);
        ids.add(row.id);
        if (!row.source.trim() || !row.requirement.trim() || !['full', 'partial', 'unsupported'].includes(row.support) ||
            (row.support !== 'full' && !row.limitation?.trim())) throw new Error('Incomplete requirement: ' + row.id);
        for (const kind of ['implementation', 'tests'] as const) {
            const refs = row[kind];
            if (!refs.length || new Set(refs).size !== refs.length) throw new Error(row.id + ': missing or duplicate ' + kind);
            for (const ref of refs) {
                const [file, name] = ref.split('#');
                const code = kind === 'implementation';
                const path = code
                    ? /^(?:src\/(?:\w+\/)*\w+\.ts|(?:bin|scripts\/bench)\/[a-z-]+\.mjs)$/
                    : /^tests\/(?:\w+\/)*\w+\.test\.ts$/;
                if (!file || !name || !path.test(file) || ref !== file + '#' + name) throw new Error(row.id + ': invalid ' + ref);
                if (!code && ref.startsWith(suite) && vectors.has(name)) continue;
                const index = indexes.get(file) ?? (code ? declarations(file) : titles(file));
                indexes.set(file, index);
                const title = code || index.has(name) ? name : name.split(' :: ').at(-1);
                if (!title || !index.has(title)) throw new Error(row.id + ': unresolved ' + ref);
            }
        }
    }
}

function evaluator(id: string): string {
    if (/^(COMPLEX|CORR|COV|DEP|HYBRID|LIST|POLAR|RANGE|REGION|SERIES)-|^MU-(ORDER|OUTSIDE)$/.test(id)) {
        return 'src/schemas/schematronMetrology.ts#metrology';
    }
    if (/^(CONDITION|METHOD|SOFTWARE)-/.test(id)) return 'src/schemas/schematron.ts#measurementContext';
    return 'src/schemas/schematron.ts#evaluate';
}

export function buildMatrix(): string {
    const requirements = JSON.parse(readFileSync('scripts/traceability/requirements.json', 'utf8')) as Requirement[];
    const bytes = readFileSync(corpus);
    const reference = JSON.parse(gunzipSync(bytes).toString('utf8')) as Reference;
    if (reference.profileSha256 !== hash(EMBEDDED_SCHEMATRON)) throw new Error('Saxon/C profile digest mismatch');
    const vectors = new Set<string>();
    const outcomes = reference.vectors.map(({ key, active, findings }) => {
        if (!key || vectors.has(key)) throw new Error('Invalid or duplicate vector: ' + key);
        vectors.add(key);
        return { key, active: new Set(active), reported: new Set(findings.map(f => f.id)) };
    });
    const root = parseXml(EMBEDDED_SCHEMATRON).root;
    const rules = descendantElements(root, namespace, 'rule').flatMap(rule =>
        childElements(rule, namespace).filter(node => ['assert', 'report'].includes(node.name.localName)).map(node => {
            const id = attributeValue(node, 'id');
            const context = attributeValue(rule, 'context');
            const role = attributeValue(node, 'role');
            const predicate = attributeValue(node, 'test');
            if (!id || !role || !context || !predicate) throw new Error('Incomplete Schematron rule');
            const active = outcomes.filter(v => v.active.has(id));
            const withFinding = active.find(v => v.reported.has(id))?.key;
            const withoutFinding = active.find(v => !v.reported.has(id))?.key;
            if (!withFinding || !withoutFinding) throw new Error('Missing active outcome: ' + id);
            return {
                id, source: profile + '#' + id, requirement: elementText(node).trim().replace(/\s+/g, ' '),
                support: 'full' as const, kind: node.name.localName, role, context, predicate,
                implementation: [evaluator(id)], tests: [suite + withFinding, suite + withoutFinding],
                withFinding, withoutFinding,
            };
        }));
    const ids = new Set(rules.map(rule => rule.id));
    if (ids.size !== 98 || rules.length !== ids.size) throw new Error('Expected 98 distinct profile checks');
    for (const row of outcomes) {
        for (const id of [...row.active, ...row.reported]) {
            if (!ids.has(id)) throw new Error(row.key + ': unknown rule ' + id);
        }
    }
    validate([...requirements, ...rules], vectors);
    return JSON.stringify({
        version: 1,
        scope: 'Selected DCC.TS requirements and the bundled Schematron profile. Full applies only to the stated behavior. ' +
            'For profile rules it means agreement with the reference corpus, not general XPath support.',
        schemas: {
            'dcc.xsd': hash(EMBEDDED_DCC_XSD), 'SI_Format.xsd': hash(EMBEDDED_SI_FORMAT_XSD),
            'xmldsig-core-schema.xsd': hash(EMBEDDED_XMLDSIG_XSD), [profile]: reference.profileSha256,
        },
        reference: { file: corpus, sha256: hash(bytes), vectors: vectors.size },
        requirements, rules,
    }, null, 2) + '\n';
}
