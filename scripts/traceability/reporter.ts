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

import { readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Reporter, TestModule } from 'vitest/node';
import type { Requirement } from './matrix.js';

export function checkResults(required: Set<string>, results: Iterable<{ ref: string; passed: boolean }>): void {
    const seen = new Set<string>();
    for (const { ref, passed } of results) {
        if (!required.has(ref)) continue;
        if (seen.has(ref)) throw new Error('Ambiguous test reference: ' + ref);
        if (!passed) throw new Error('Required test did not pass: ' + ref);
        seen.add(ref);
    }
    const missing = [...required].filter(ref => !seen.has(ref));
    if (missing.length) throw new Error('Missing required tests (' + String(missing.length) + '): ' + missing.slice(0, 5).join(', '));
}

// Enabled only for the full verification run. Focused test runs remain independent.
export default class TraceabilityReporter implements Reporter {
    onTestRunEnd(modules: readonly TestModule[]): void {
        const matrix = JSON.parse(readFileSync('docs/audit/traceability.json', 'utf8')) as {
            requirements: Requirement[];
            rules: Requirement[];
            reference: { file: string };
        };
        const required = new Set([...matrix.requirements, ...matrix.rules].flatMap(row => row.tests));
        const reference = JSON.parse(gunzipSync(readFileSync(matrix.reference.file)).toString('utf8')) as {
            vectors: { key: string }[];
        };
        for (const vector of reference.vectors) required.add('tests/schemas/schematronReference.test.ts#' + vector.key);
        checkResults(required, modules.flatMap(module => {
            const file = relative(process.cwd(), module.moduleId).split(sep).join('/');
            return [...module.children.allTests()].map(test => {
                const suite = 'name' in test.parent ? test.parent.name : '';
                const qualified = file + '#' + suite + ' :: ' + test.name;
                const ref = required.has(qualified) ? qualified : file + '#' + test.name;
                return { ref, passed: test.result().state === 'passed' };
            });
        }));
        process.stdout.write('Traceability: ' + String(required.size) + ' distinct required tests passed.\n');
    }
}
