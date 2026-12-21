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

/**
 * Deduplicates generated schema text and trailing sourceMappingURL comments.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve }            from 'node:path';
import { fileURLToPath }               from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TRAILING_MAP_COMMENTS = /(?:\s*\/\/# sourceMappingURL=[^\n]*)+\s*$/;

for (const file of ['index.js', 'index.cjs']) {
    // Both bundles embed the schemas and the package ships the actual files.
    // Keep mappings and handwritten sources, omit only the generated literals.
    const mapPath = resolve(dist, file + '.map');
    const map = JSON.parse(readFileSync(mapPath, 'utf8')) as {
        sources: string[];
        sourcesContent: (string | null)[];
    };
    const generated = map.sources.findIndex(s => s.endsWith('/schemas/v3.4.0.generated.ts'));
    if (generated >= 0) {
        map.sourcesContent[generated] = null;
        writeFileSync(mapPath, JSON.stringify(map), 'utf8');
    }

    const path   = resolve(dist, file);
    const source = readFileSync(path, 'utf8');
    const match  = TRAILING_MAP_COMMENTS.exec(source);

    if (match === null) {
        console.log(`${file}: no source map comment`);
        continue;
    }

    const comments = match[0].trim().split(/\s*\n\s*/);
    const kept     = comments.at(-1) ?? '';
    const tidied   = `${source.slice(0, match.index)}\n${kept}\n`;

    if (tidied === source) {
        console.log(`${file}: one source map comment`);
        continue;
    }

    writeFileSync(path, tidied, 'utf8');
    console.log(`${file}: ${String(comments.length)} source map comments, kept one`);
}
