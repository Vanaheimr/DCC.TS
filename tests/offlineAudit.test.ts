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

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const hashes = {
    'xml.report.json': '96b6c71637c35209209790e94b5221251bea69a12c022d8048d957a21629540a',
    'xml.report.cbor': '9f250c86c6af768291845f93687ec848cd48fa2ba8ffbed07968cdc074be65a6',
    'cbor.report.json': '2b00be282c67bf03e88ed58000989184cb050a249380a687b7e985dc10a978c8',
    'cbor.report.cbor': '1e36c9514806388f735c2f294955cf9a355ad3a7e32c7a84bf8a7d11126df48b',
};

describe.runIf(existsSync('dist/index.js'))('offline audit with the public bundles', () => {
    it('replays both signed readings and rejects modified reports without overwriting evidence', () => {
        const root = mkdtempSync(join(tmpdir(), 'dcc-replay-'));
        const directory = join(root, 'reports');
        const run = (mode: string): string => execFileSync(process.execPath, ['scripts/audit-offline.mjs', mode, directory],
            { encoding: 'utf8', stdio: 'pipe' });
        try {
            expect(run('--write').match(/conditionalPass/g)).toHaveLength(2);
            const replay = run('--check');
            expect(replay).toContain('authenticated');
            expect(replay.match(/"accepted":true/g)).toHaveLength(2);
            expect(replay.match(/reviewer signatures and package replay verified/g)).toHaveLength(2);
            expect(() => run('--write')).toThrow('EEXIST');
            for (const [file, hash] of Object.entries(hashes)) {
                const path = join(directory, file);
                const bytes = readFileSync(path);
                expect(createHash('sha256').update(bytes).digest('hex')).toBe(hash);
                appendFileSync(path, ' ');
                expect(() => run('--check')).toThrow('Report mismatch: ' + file);
                writeFileSync(path, bytes);
            }
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});
