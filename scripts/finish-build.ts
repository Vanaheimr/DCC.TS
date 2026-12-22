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
 * Post-build hygiene for `dist/`:
 *  1. Strips inline `sourcesContent` from `index.{js,cjs}.map` while keeping full
 *     file/line/column `mappings` and `sources` (avoids shipping >2 MB of duplicated
 *     TypeScript source text across ESM and CJS sourcemaps).
 *  2. Deduplicates trailing `//# sourceMappingURL=` comments emitted by tsup.
 *  3. Prunes internal `.d.ts` (and `.d.ts.map`) files that are not reachable from
 *     the package's public declaration entry points (`dist/index.d.ts`, `dist/crypto.d.ts`).
 *  4. Writes a `.d.cts` twin of every kept declaration, because TypeScript treats `.d.ts`
 *     files of a `"type": "module"` package as ESM and rejects them for CommonJS (TS1479).
 */

import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve }                                                     from 'node:path';
import { fileURLToPath }                                                                     from 'node:url';
import { preProcessFile }                                                                    from 'typescript';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TRAILING_MAP_COMMENTS = /(?:\s*\/\/# sourceMappingURL=[^\n]*)+\s*$/;
const PUBLIC_DTS_ENTRIES = ['index.d.ts', 'crypto.d.ts'];

for (const file of ['index.js', 'index.cjs']) {
    const mapPath = resolve(dist, file + '.map');
    const map = JSON.parse(readFileSync(mapPath, 'utf8')) as {
        sourcesContent?: (string | null)[];
    };
    if ('sourcesContent' in map) {
        delete map.sourcesContent;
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

// Compute the transitive closure of `.d.ts` files reachable from public entry points.
const reachable = new Set<string>();
const queue     = [...PUBLIC_DTS_ENTRIES];

while (queue.length > 0) {
    const rel = queue.shift()!;
    if (reachable.has(rel)) {
        continue;
    }
    const fullPath = resolve(dist, rel);
    if (!existsSync(fullPath)) {
        continue;
    }
    reachable.add(rel);
    const source = readFileSync(fullPath, 'utf8');
    for (const { fileName } of preProcessFile(source).importedFiles) {
        if (!fileName.startsWith('.')) {
            continue;
        }
        const target = posix.join(posix.dirname(rel), fileName.replace(/\.js$/, '.d.ts'));
        if (!reachable.has(target)) {
            queue.push(target);
        }
    }
}

let prunedCount = 0;
for (const entry of readdirSync(dist, { recursive: true })) {
    const rel = String(entry).replace(/\\/g, '/');
    if (rel.endsWith('.d.ts') && !reachable.has(rel)) {
        rmSync(resolve(dist, rel), { force: true });
        rmSync(resolve(dist, rel + '.map'), { force: true });
        prunedCount++;
    }
}

function removeEmptyDirs(dir: string): void {
    for (const name of readdirSync(dir)) {
        const child = join(dir, name);
        if (statSync(child).isDirectory()) {
            removeEmptyDirs(child);
            if (readdirSync(child).length === 0) {
                rmdirSync(child);
            }
        }
    }
}
removeEmptyDirs(dist);

// `@vanaheimr/metrological-cbor` ships ESM declarations only. A CommonJS declaration file may
// refer to them if the whole import is type-only and names the resolution mode (TypeScript 5.3+).
const EXTERNAL_TYPES = /^import (?:type )?\{([^}]*)\} from '(@vanaheimr\/metrological-cbor)';$/gm;

function toCommonJsDeclaration(rel: string): string {
    let source = readFileSync(resolve(dist, rel), 'utf8');
    // `pos` is the opening quote and `end` the last character before the closing one.
    for (const { fileName, pos, end } of [...preProcessFile(source).importedFiles].sort((a, b) => b.pos - a.pos)) {
        if (fileName.startsWith('.')) {
            source = source.slice(0, pos) + `'${fileName.replace(/\.js$/, '.cjs')}'` + source.slice(end + 2);
        }
    }
    source = source.replace(EXTERNAL_TYPES, (_, names: string, specifier: string) =>
        `import type {${names.replace(/\btype /g, '')}} from '${specifier}' with { 'resolution-mode': 'import' };`);

    const { importedFiles } = preProcessFile(source);
    const external = importedFiles.filter(f => !f.fileName.startsWith('.')).length;
    if (importedFiles.some(f => f.fileName.startsWith('.') && !f.fileName.endsWith('.cjs')) ||
        external !== (source.match(/ with \{ 'resolution-mode': 'import' \};$/gm)?.length ?? 0)) {
        throw new Error(`${rel}: unsupported import in the CommonJS declaration.`);
    }
    return source;
}

for (const rel of reachable) {
    writeFileSync(resolve(dist, rel.replace(/\.d\.ts$/, '.d.cts')), toCommonJsDeclaration(rel), 'utf8');
}

console.log(`declarations: kept ${String(reachable.size)} reachable .d.ts files, pruned ${String(prunedCount)} internal .d.ts files, wrote ${String(reachable.size)} .d.cts files`);
