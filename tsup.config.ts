import { defineConfig, type Options } from 'tsup';

const shared: Options = {
    // ESM only. All supported Node.js versions can `require()` it, and a second build
    // would load every class twice where a project uses both.
    format:     ['esm'],
    target:     'es2023',
    platform:   'neutral',
    dts:        false,
    sourcemap:  true,
    clean:      false,
    treeshake:  true,
    splitting:  false,
    tsconfig:   'tsconfig.build.json',
};

export default defineConfig([
    { ...shared, entry: ['src/index.ts'] },
    { ...shared, entry: ['src/crypto.ts'], noExternal: [/^@noble\//], minify: true, sourcemap: false },
]);
