import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Things the simulation must never use, because they differ from machine to
 * machine or from run to run. See "Determinism" in CLAUDE.md.
 */
const UNSAFE_MATH = [
  'random',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'exp',
  'expm1',
  'log',
  'log2',
  'log10',
  'log1p',
  'pow',
  'cbrt',
  'hypot',
  'fround',
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'docs/design/**',
      'apps/client/public/draco/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [tseslint.configs.recommendedTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // Identifier types such as UnitTypeId and ParagonTypeId are all strings
      // underneath. Unions of them say what is meant, so they stay.
      '@typescript-eslint/no-duplicate-type-constituents': 'off',
      // Tests index into lists they have just checked the length of.
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
    },
  },
  {
    // Plain JavaScript that Node runs: config files and one-off scripts.
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/client/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  {
    // The simulation and what it is built on must be deterministic.
    files: [
      'packages/sim/src/**/*.ts',
      'packages/protocol/src/**/*.ts',
      'packages/data/src/**/*.ts',
    ],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'The simulation has no clock. Count ticks instead.' },
        { name: 'performance', message: 'The simulation has no clock. Count ticks instead.' },
        { name: 'setTimeout', message: 'The simulation does nothing later. Count ticks instead.' },
        { name: 'setInterval', message: 'The simulation does nothing later. Count ticks instead.' },
        { name: 'crypto', message: 'Use the seeded generator in rng.ts.' },
      ],
      'no-restricted-properties': [
        'error',
        ...UNSAFE_MATH.map((property) => ({
          object: 'Math',
          property,
          message:
            property === 'random'
              ? 'Use the seeded generator in rng.ts.'
              : 'Its last digits differ between machines. Use the fixed-point maths in fx.ts.',
        })),
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ForInStatement',
          message: 'for...in visits keys in an order that is easy to get wrong. Use a list.',
        },
      ],
    },
  },
  {
    // Conversions for drawing and for player input, outside the simulation.
    files: ['packages/protocol/src/space.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
);
