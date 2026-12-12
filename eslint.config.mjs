import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import stylistic from '@stylistic/eslint-plugin';

const controlStatements = ['if', 'for', 'while', 'do', 'switch', 'try'];
const variableStatements = ['const', 'let', 'var'];

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', '.build/**', '.catalog/**', '.package-test-*/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,js,mjs}'],
    languageOptions: { globals: globals.node },
    rules: { 'no-var': 'error', 'prefer-const': 'error' },
  },
  prettier,

  // Code readability and vertical spacing.
  {
    files: ['**/*.{js,mjs,cjs,ts}'],
    plugins: {
      '@stylistic': stylistic,
    },
    rules: {
      '@stylistic/padding-line-between-statements': [
        'error',

        // Blank lines before control statements; consecutive single-line ifs may stay together.
        { blankLine: 'always', prev: '*', next: controlStatements },
        { blankLine: 'any', prev: 'if', next: 'if' },

        // Blank lines after braced ifs and other control statements.
        {
          blankLine: 'always',
          prev: [{ selector: 'IfStatement[consequent.type="BlockStatement"]' }, 'for', 'while', 'do', 'switch', 'try'],
          next: '*',
        },

        // Blank lines before return and throw statements.
        { blankLine: 'always', prev: '*', next: ['return', 'throw'] },

        // Blank lines after variable declarations.
        { blankLine: 'always', prev: variableStatements, next: '*' },

        // Allow consecutive variable declarations.
        {
          blankLine: 'any',
          prev: variableStatements,
          next: variableStatements,
        },

        // Blank lines after imports.
        { blankLine: 'always', prev: 'import', next: '*' },
        { blankLine: 'any', prev: 'import', next: 'import' },

        // Blank lines before and after structural declarations.
        {
          blankLine: 'always',
          prev: '*',
          next: ['class', 'function', 'interface', 'type', 'enum'],
        },
        {
          blankLine: 'always',
          prev: ['class', 'function', 'interface', 'type', 'enum'],
          next: '*',
        },
      ],

      // Separate class methods while allowing grouped fields.
      '@stylistic/lines-between-class-members': [
        'error',
        {
          enforce: [
            { blankLine: 'always', prev: '*', next: 'method' },
            { blankLine: 'always', prev: 'method', next: '*' },
          ],
        },
        {
          exceptAfterOverload: true,
        },
      ],

      // Prevent excessive vertical spacing.
      '@stylistic/no-multiple-empty-lines': [
        'error',
        {
          max: 1,
          maxBOF: 0,
          maxEOF: 0,
        },
      ],

      // Allow brace-less control statements only when the body fits on a single line.
      curly: ['error', 'multi-line'],

      // Enforce consistent brace placement and multiline blocks.
      '@stylistic/brace-style': [
        'error',
        '1tbs',
        {
          allowSingleLine: false,
        },
      ],

      // Require spacing inside inline blocks.
      '@stylistic/block-spacing': ['error', 'always'],
    },
  },
);
