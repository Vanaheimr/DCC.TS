import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include:     ['tests/**/*.test.ts'],
        environment: 'node',
        testTimeout: 120_000,
        hookTimeout: 120_000,
        coverage: {
            provider: 'v8',
            reporter: ['text', 'lcov'],
            include:  ['src/**/*.ts'],
            exclude:  ['src/**/*.generated.ts', 'src/index.ts', 'src/**/index.ts'],
        },
    },
});
