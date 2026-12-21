import { defineConfig, type Options } from 'tsup';

const shared: Options = {
    format:     ['esm', 'cjs'],
    target:     'es2023',
    platform:   'neutral',
    dts:        false,
    sourcemap:  true,
    clean:      false,
    treeshake:  true,
    splitting:  false,
    tsconfig:   'tsconfig.build.json',
    outExtension({ format }) {
        return { js: format === 'esm' ? '.js' : '.cjs' };
    },
};

export default defineConfig([
    { ...shared, entry: ['src/index.ts'], minifyWhitespace: true },
    { ...shared, entry: ['src/crypto.ts'], noExternal: [/^@noble\//], minify: true, sourcemap: false },
]);
