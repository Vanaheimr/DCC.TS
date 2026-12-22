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
 * Browser-VM & npm tarball verification for `@vanaheimr/dcc`.
 *
 * Evaluates both `@vanaheimr/metrological-cbor` and `dist/index.js` inside a sterile V8 VM
 * context exposing **only** standard Web/ECMAScript globals (no `process`, no `Buffer`,
 * no `__dirname`, no Node built-ins), then exercises offline XSD 1.0 validation,
 * DCC v3.4.0 construction/parsing, CBOR Tag 44252 round-tripping, and 24-digit `bigint` precision.
 */

import { execFileSync, execSync }                 from 'node:child_process';
import { existsSync, readFileSync, rmSync }       from 'node:fs';
import { dirname, posix, resolve }                from 'node:path';
import { fileURLToPath }                          from 'node:url';
import { createContext, runInContext }            from 'node:vm';
import type { DCCSchema, DCCSchematron, DigitalCalibrationCertificate }                     from '../src/index.js';
import ts, { preProcessFile }                     from 'typescript';
import { beforeAll, describe, expect, it }        from 'vitest';

const root        = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const esmBundle   = resolve(root, 'dist', 'index.js');
const mcborBundle = resolve(root, 'node_modules', '@vanaheimr', 'metrological-cbor', 'dist', 'index.js');
const built       = existsSync(esmBundle) && existsSync(mcborBundle);

function createBrowserGlobals(): Record<string, unknown> {
    const globals: Record<string, unknown> = {
        TextEncoder,
        TextDecoder,
        Uint8Array,
        DataView,
        ArrayBuffer,
        BigInt,
        Math,
        JSON,
        Object,
        Array,
        String,
        Number,
        Boolean,
        Date,
        Error,
        TypeError,
        RangeError,
        SyntaxError,
        Map,
        Set,
        WeakMap,
        WeakSet,
        Symbol,
        Reflect,
        Proxy,
        RegExp,
        Function,
        Promise,
        Intl,
        globalThis: undefined,
    };
    globals['globalThis'] = globals;
    return globals;
}

/** Rewrites the exports of a published ES module, so that a VM context can load it without a module loader. */
function asCommonJs(path: string): string {
    return ts.transpileModule(readFileSync(path, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
    }).outputText;
}

function loadInBrowserSandbox(): {
    readonly dccLib: Record<string, unknown>;
    readonly mcbor:  Record<string, unknown>;
} {
    // 1. Load @vanaheimr/metrological-cbor in its own zero-Node-global browser VM
    const mcborSandbox: Record<string, unknown> = {
        ...createBrowserGlobals(),
        module:  { exports: {} },
        exports: {},
    };
    mcborSandbox['globalThis'] = mcborSandbox;
    runInContext(asCommonJs(mcborBundle), createContext(mcborSandbox), {
        filename: 'metrological-cbor.js',
    });
    const mcborExports: Record<string, unknown> = {
        ...(mcborSandbox['exports'] as Record<string, unknown>),
        ...((mcborSandbox['module'] as { exports: Record<string, unknown> }).exports),
    };

    // 2. Load @vanaheimr/dcc in a zero-Node-global browser VM whose `require`
    //    can ONLY resolve its single declared runtime dependency `@vanaheimr/metrological-cbor`.
    const dccSandbox: Record<string, unknown> = {
        ...createBrowserGlobals(),
        module:  { exports: {} },
        exports: {},
        require(specifier: string): unknown {
            if (specifier === '@vanaheimr/metrological-cbor') {
                return mcborExports;
            }
            throw new Error(`Forbidden runtime require('${specifier}') inside browser bundle.`);
        },
    };
    dccSandbox['globalThis'] = dccSandbox;
    runInContext(asCommonJs(esmBundle), createContext(dccSandbox), {
        filename: 'dcc.js',
    });

    const dccExports: Record<string, unknown> = {
        ...(dccSandbox['exports'] as Record<string, unknown>),
        ...((dccSandbox['module'] as { exports: Record<string, unknown> }).exports),
    };

    return { dccLib: dccExports, mcbor: mcborExports };
}

describe.runIf(built)('built bundle inside a pure browser VM (zero Node globals)', () => {

    let dccLib: Record<string, unknown>;
    const minimalXml = readFileSync(resolve(root, 'tests', 'assets', 'minimal_v3.4.0.xml'), 'utf8');

    beforeAll(() => {
        const loaded = loadInBrowserSandbox();
        dccLib = loaded.dccLib;
    });

    it('loads without touching process, Buffer, __dirname, or any Node built-in', () => {
        expect(typeof dccLib['DigitalCalibrationCertificate']).toBe('function');
        expect(typeof dccLib['DCCSchema']).toBe('object');
        expect(typeof (dccLib['DCCSchema'] as Record<string, unknown>)['validate']).toBe('function');
        expect(typeof dccLib['toDSIHybridWithCoherentSI']).toBe('function');
    });

    it('rejects invalid source XML and returns structured findings inside the browser VM', () => {
        const certificate = dccLib['DigitalCalibrationCertificate'] as typeof DigitalCalibrationCertificate;
        const schema = dccLib['DCCSchema'] as typeof DCCSchema;
        const invalid = minimalXml.replace('2026-01-01', '0000-01-01');
        expect(schema.validate(invalid).findings[0]).toMatchObject({ source: 'XSD', actual: '0000-01-01' });
        expect(() => certificate.parseValidated(invalid)).toThrow();
        expect(certificate.parseValidated(minimalXml).validate().isValid).toBe(true);
        expect(schema.validate(minimalXml, { schematron: true }).findings[0]?.code).toBe('RELEASE');
    });

    it('evaluates the embedded Schematron profile without a DOM or Node globals', () => {
        const profile = dccLib['DCCSchematron'] as typeof DCCSchematron;
        const result = profile.validate(minimalXml);
        expect(result.isValid).toBe(false);
        expect(result.findings.some(f => f.id === 'RELEASE' && f.role === 'error')).toBe(true);
        expect(profile.validate(minimalXml.replace('>1.0.0<', '>v1.0.0<')).isValid).toBe(true);
    });

    it('validates minimal_v3.4.0.xml offline against bundled PTB XSDs inside the browser VM', () => {
        const DCCSchema = dccLib['DCCSchema'] as {
            validate(xml: string): { isValid: boolean; errors: readonly string[] };
        };
        const result = DCCSchema.validate(minimalXml);
        expect(result.errors).toEqual([]);
        expect(result.isValid).toBe(true);
    });

    it('round-trips a 24-digit precision Eichrecht reading through DSIReal, XML, and CBOR Tag 44252 in the browser VM', () => {
        const kilowattHours          = dccLib['kilowattHours'] as (val: string) => unknown;
        const toDSIReal              = dccLib['toDSIReal'] as (mv: unknown) => { toXml(): unknown };
        const formatDSIDecimal       = dccLib['formatDSIDecimal'] as (d: unknown) => string;
        const encodeDSIRealToMcbor   = dccLib['encodeDSIRealToMcbor'] as (r: unknown) => Uint8Array;
        const decodeDSIRealFromMcbor = dccLib['decodeDSIRealFromMcbor'] as (b: Uint8Array) => { value: unknown; unit: { text: string } };

        // 24 significant digits — impossible to preserve in IEEE-754 float64
        const exact24 = '12345678901234567890.1234';
        const mv      = kilowattHours(exact24);
        const real    = toDSIReal(mv);
        const cbor    = encodeDSIRealToMcbor(real);
        const decoded = decodeDSIRealFromMcbor(cbor);

        expect(formatDSIDecimal(decoded.value)).toBe(exact24);
        expect(decoded.unit.text).toBe('\\kilo\\watt\\hour');
    });

    it('round-trips a full DigitalCalibrationCertificate through mCBOR-DCC inside the browser VM', () => {
        const DCC = dccLib['DigitalCalibrationCertificate'] as {
            parse(xml: string): { toCanonicalXmlString(): string; toMcborBytes(): Uint8Array };
            fromMcborBytes(bytes: Uint8Array): { toCanonicalXmlString(): string };
            parseAuto(input: string | Uint8Array): { toCanonicalXmlString(): string };
        };
        const cert      = DCC.parse(minimalXml);
        const canonical = cert.toCanonicalXmlString();
        const mcbor     = cert.toMcborBytes();
        expect(DCC.fromMcborBytes(mcbor).toCanonicalXmlString()).toBe(canonical);
        expect(DCC.parseAuto(mcbor).toCanonicalXmlString()).toBe(canonical);
    });

    it('throws typed DCCError codes on prohibited DTD/XXE payloads in the browser VM', () => {
        const parseXml = dccLib['parseXml'] as (xml: string) => unknown;
        try {
            parseXml('<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "boom">]><foo>&xxe;</foo>');
            expect.unreachable('DTD payload must be rejected');
        } catch (err) {
            expect((err as { code?: string }).code).toBe('ERR_XML_DTD_PROHIBITED');
        }
    });

});

describe.runIf(built)('bundle source hygiene', () => {

    let esmSource: string;

    beforeAll(() => {
        esmSource = readFileSync(esmBundle, 'utf8');
    });

    it.each([
        ['process.<prop>', /(?<![.#\w$])process\s*\.[A-Za-z_$]/],
        ['Buffer',         /(?<![.#\w$])Buffer\b/],
        ['__dirname',      /\b__dirname\b/],
        ['node: imports',  /["']node:/],
    ])('contains no %s in the output', (_label, pattern) => {
        expect(pattern.test(esmSource)).toBe(false);
    });

    it('only externalizes @vanaheimr/metrological-cbor', () => {
        expect(/(?<![.#\w$])require\s*\(/.test(esmSource)).toBe(false);
        const esmImports = [...esmSource.matchAll(/\bfrom\s*["']([^"']+)["']/g)].map(m => m[1]);
        expect(esmImports).toEqual(['@vanaheimr/metrological-cbor']);
    });

    it('carries exactly one sourceMappingURL comment', () => {
        expect(esmSource.match(/\/\/# sourceMappingURL=/g)?.length).toBe(1);
    });

});

// The package resolves its own name through `exports`, as an installed copy would.
describe.runIf(built)('published TypeScript declarations', () => {

    const importing = `
        import { DCCSchema, DigitalCalibrationCertificate, type DCCValidationResult } from '@vanaheimr/dcc';
        import { DCCKey } from '@vanaheimr/dcc/crypto';
        export const result: DCCValidationResult = DCCSchema.validate('');
        export const sign = async (c: DigitalCalibrationCertificate): Promise<string> =>
            c.signToXmlString({ signingKey: await DCCKey.generateKey('ed25519') });
        // @ts-expect-error proves that the declarations are not resolved as any
        export const wrong: number = result.isValid;
    `;
    const requiring = `
        import dcc = require('@vanaheimr/dcc');
        import crypto = require('@vanaheimr/dcc/crypto');
        export const text: string = new dcc.DSIReal({ value: '1.0', unit: '\\\\metre' }).unit.text;
        export const key: Promise<crypto.DCCKey> = crypto.DCCKey.generateKey('ed25519');
    `;

    it.each([
        ['Node16',   'consumer.mts', importing],
        ['Node20',   'consumer.cts', importing],
        ['Node20',   'required.cts', requiring],
        ['NodeNext', 'consumer.cts', importing],
        ['NodeNext', 'consumer.mts', importing],
        ['ESNext',   'consumer.ts',  importing],
    ] as const)('type-check with module %s from %s without skipLibCheck', (module, name, source) => {
        const file = resolve(root, 'tests', name).replace(/\\/g, '/');
        const options: ts.CompilerOptions = {
            module: ts.ModuleKind[module], target: ts.ScriptTarget.ES2023, strict: true, noEmit: true, types: [],
            lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'], skipLibCheck: false,
            ...(module === 'ESNext' ? { moduleResolution: ts.ModuleResolutionKind.Bundler } : {}),
        };
        const disk = ts.createCompilerHost(options);
        const host: ts.CompilerHost = {
            ...disk,
            fileExists:    path => path === file || disk.fileExists(path),
            readFile:      path => path === file ? source : disk.readFile(path),
            getSourceFile: (path, languageVersion) => path === file
                ? ts.createSourceFile(path, source, languageVersion) : disk.getSourceFile(path, languageVersion),
        };
        const program = ts.createProgram([file], options, host);
        expect(ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n'))).toEqual([]);

        const used = program.getSourceFiles().map(f => f.fileName);
        for (const entry of ['index', 'crypto']) {
            expect(used.some(path => path.endsWith(`/dist/${entry}.d.ts`) && !path.includes('node_modules'))).toBe(true);
        }
    });

    it('loads as one module through import and require', () => {
        // In a Node.js process of its own, since Vitest loads modules its own way.
        const code = `
            import { createRequire } from 'node:module';
            import { DCCError } from '@vanaheimr/dcc';
            import { DCCKey } from '@vanaheimr/dcc/crypto';
            const require = createRequire(process.cwd() + '/');
            process.stdout.write(String(require('@vanaheimr/dcc').DCCError === DCCError && require('@vanaheimr/dcc/crypto').DCCKey === DCCKey));
        `;
        expect(execFileSync(process.execPath, ['--input-type=module', '--eval', code], { cwd: root, encoding: 'utf8' })).toBe('true');
    });

});

describe.runIf(built)('npm pack --dry-run publishable tarball contents', () => {

    interface PackedFile { readonly path: string }
    interface PackReport { readonly files: readonly PackedFile[]; readonly unpackedSize: number }

    let report: PackReport;
    let paths:  string[];

    beforeAll(() => {
        const localCacheDir = resolve(root, 'node_modules', '.cache', 'npm-pack-test');
        try {
            const packed = JSON.parse(
                execSync('npm pack --dry-run --json --cache node_modules/.cache/npm-pack-test', {
                    cwd:      root,
                    encoding: 'utf8',
                    stdio:    ['ignore', 'pipe', 'ignore'],
                }),
            ) as PackReport[] | Record<string, PackReport>;

            const first = Array.isArray(packed) ? packed[0] : Object.values(packed)[0];
            if (first === undefined) {
                throw new Error('npm pack --dry-run --json returned no package report.');
            }
            report = first;
            paths  = report.files.map(f => f.path.replace(/\\/g, '/'));
        } finally {
            rmSync(localCacheDir, { recursive: true, force: true });
        }
    });

    it('includes ESM bundles, TypeScript declarations, bundled PTB XSDs, and license/docs', () => {
        expect(paths).toContain('dist/index.js');
        expect(paths).toContain('dist/index.d.ts');
        expect(paths).toContain('dist/crypto.js');
        expect(paths).toContain('dist/crypto.d.ts');
        expect(paths).toContain('schemas/v3.4.0/dcc.xsd');
        expect(paths).toContain('schemas/v3.4.0/dcc-3.4.0-rc.4.sch');
        expect(paths).toContain('schemas/v3.4.0/SI_Format.xsd');
        expect(paths).toContain('schemas/v3.4.0/xmldsig-core-schema.xsd');
        expect(paths).toContain('schemas/v3.4.0/COPYING.LESSER');
        expect(paths).toContain('LICENSE');
        expect(paths).toContain('NOTICE');
        expect(paths).toContain('README.md');
        expect(paths).toContain('bin/dcc-audit.mjs');
        expect(paths).toContain('bin/audit-io.mjs');
        expect(paths).toContain('CHANGELOG.md');
    });

    it('excludes tests, examples, build scripts, governance files, API docs, and raw TypeScript sources', () => {
        for (const excluded of ['tests/', 'examples/', 'scripts/', 'src/', 'docs/', '.github/']) {
            expect(paths.filter(p => p.startsWith(excluded))).toStrictEqual([]);
        }
        for (const rootOnly of ['AGENTS.md', 'CODE_OF_CONDUCT.md', 'CONTRIBUTING.md', 'SECURITY.md', 'typedoc.json']) {
            expect(paths).not.toContain(rootOnly);
        }
    });

    it('ships exact declaration closure from public entry points without leaking internal .d.ts files', () => {
        const packagedDts = new Set(paths.filter(path => path.endsWith('.d.ts')));
        const reachable   = new Set<string>();
        const queue       = ['dist/index.d.ts', 'dist/crypto.d.ts'];

        for (const file of queue) {
            if (reachable.has(file)) continue;
            expect(packagedDts.has(file), `missing public declaration ${file}`).toBe(true);
            reachable.add(file);
            const source = readFileSync(resolve(root, file), 'utf8');
            for (const { fileName } of preProcessFile(source).importedFiles) {
                if (!fileName.startsWith('.')) continue;
                const target = posix.join(posix.dirname(file), fileName.replace(/\.js$/, '.d.ts'));
                expect(packagedDts.has(target), `${file} imports ${target}`).toBe(true);
                if (!reachable.has(target)) {
                    queue.push(target);
                }
            }
        }

        expect(packagedDts).toStrictEqual(reachable);
    });

    it('keeps source-map line/column mappings while omitting duplicated inline sourcesContent', () => {
        for (const mapRel of ['dist/index.js.map']) {
            expect(paths).toContain(mapRel);
            const parsed = JSON.parse(readFileSync(resolve(root, mapRel), 'utf8')) as {
                sources?: unknown[];
                mappings?: string;
                sourcesContent?: unknown;
            };
            expect(Array.isArray(parsed.sources) && parsed.sources.length > 0).toBe(true);
            expect(typeof parsed.mappings === 'string' && parsed.mappings.length > 0).toBe(true);
            expect(parsed.sourcesContent).toBeUndefined();
        }
    });

    it('stays within a generous accident-detection package budget', () => {
        // Guardrail against accidental packaging mishaps (e.g. bundling docs/api, test fixtures,
        // or unexpected dependencies) — not a tight cap to work around with minification hacks.
        expect(report.unpackedSize).toBeLessThan(10_000_000);
        expect(paths.length).toBeLessThan(150);
    });

});
