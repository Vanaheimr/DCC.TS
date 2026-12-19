import { defineConfig } from 'tsup';

export default defineConfig({
    entry:      ['src/index.ts'],
    format:     ['esm', 'cjs'],
    target:     'es2023',
    platform:   'neutral',
    dts:        false,
    sourcemap:  true,
    clean:      true,
    treeshake:  true,
    splitting:  false,
    tsconfig:   'tsconfig.build.json',
    outExtension({ format }) {
        return { js: format === 'esm' ? '.js' : '.cjs' };
    },
});
