'use strict';
// Lint for this repository's own code. The plugins stay free of npm dependencies: these tools are
// development-only and are never loaded by a plugin.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  // The templates are TypeScript starter files copied into the user's project, and belong to it.
  { ignores: ['node_modules/', 'plugins/*/templates/', 'examples/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: globals.node },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none', ignoreRestSiblings: true }],
      'prefer-const': 'error',
      'no-var': 'error',
      eqeqeq: 'error',
      'no-shadow': 'error',
      'no-nested-ternary': 'error',
      'no-else-return': 'error',
      'no-useless-return': 'error',
      'no-lonely-if': 'error',
      'object-shorthand': 'error',
      'prefer-template': 'error',
      strict: ['error', 'global'],
      // A function that has grown past these is doing several jobs.
      complexity: ['error', 20],
      'max-depth': ['error', 4],
      'max-statements-per-line': ['error', { max: 1 }],
    },
  },
];
