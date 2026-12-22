import js       from '@eslint/js';
import globals  from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    {
        ignores: [
            'dist/**',
            'docs/api/**',
            'coverage/**',
            '**/node_modules/**',
            'src/schemas/*.generated.ts',
            '*.tgz',
        ],
    },
    js.configs.recommended,
    ...tseslint.configs.strictTypeChecked.map(config => ({
        ...config,
        files: ['**/*.ts'],
    })),
    {
        files: ['**/*.ts'],
        languageOptions: {
            globals: {
                ...globals.node,
            },
            parserOptions: {
                projectService:  true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            'prefer-const':                                         'error',
            'eqeqeq':                                               ['error', 'always'],
            'no-console':                                           ['error', { allow: ['error', 'warn'] }],
            '@typescript-eslint/no-explicit-any':                   'error',
            '@typescript-eslint/consistent-type-imports':           ['error', { fixStyle: 'inline-type-imports' }],
            '@typescript-eslint/no-unnecessary-condition':          'error',
            '@typescript-eslint/switch-exhaustiveness-check':       ['error', { considerDefaultExhaustiveForUnions: true }],
            '@typescript-eslint/explicit-function-return-type':     'error',
            '@typescript-eslint/explicit-module-boundary-types':    'error',
            '@typescript-eslint/no-non-null-assertion':             'error',
            '@typescript-eslint/prefer-nullish-coalescing':         'error',
            '@typescript-eslint/prefer-optional-chain':             'error',
            '@typescript-eslint/restrict-template-expressions':     ['error', { allowNumber: true }],
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern:         '^_',
                    varsIgnorePattern:         '^_',
                    caughtErrorsIgnorePattern: '^_',
                },
            ],
        },
    },
    {
        files: ['scripts/**/*.ts', 'examples/**/*.ts'],
        rules: {
            'no-console': 'off',
            '@typescript-eslint/no-non-null-assertion': 'off',
        },
    },
    {
        // Enforce typed DCCError subclasses across the entire library runtime.
        files: ['src/**/*.ts'],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector: "ThrowStatement > :matches(NewExpression, CallExpression)[callee.name=/^(Error|RangeError|TypeError)$/]",
                    message:  'Throw a typed DCCError subclass (DCCXmlError, DCCSchemaError, DSIError, DCCModelError, DCCMcborError, DCCSignatureError, DCCAuditError, DCCMetrologyError) instead of a bare Error.',
                },
            ],
        },
    },
    {
        // Ban IEEE-754 floating-point magnitude conversions inside exact D-SI, metrology, and Schematron modules.
        files: ['src/dsi/**/*.ts', 'src/metrology/**/*.ts', 'src/schemas/schematron*.ts'],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector: "ThrowStatement > :matches(NewExpression, CallExpression)[callee.name=/^(Error|RangeError|TypeError)$/]",
                    message:  'Throw a typed DCCError subclass instead of a bare Error.',
                },
                {
                    selector: "CallExpression[callee.name='parseFloat']",
                    message:  'Binary floating point loses decimal scale. Use DecimalNumber and exact bigint arithmetic.',
                },
                {
                    selector: "MemberExpression[object.name='Math']",
                    message:  'Math operates on binary floating point. Use exact bigint arithmetic.',
                },
                {
                    selector: "MemberExpression[object.name='Number'][property.name=/^(parseFloat|EPSILON)$/]",
                    message:  'Binary floating point loses decimal scale. Use DecimalNumber and exact bigint arithmetic.',
                },
            ],
        },
    },
    {
        files: ['**/*.js'],
        ...tseslint.configs.disableTypeChecked,
    },
);
