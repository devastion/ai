import { defineConfig } from 'oxfmt';

export default defineConfig({
  printWidth: 100,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: true,
  jsxSingleQuote: true,
  quoteProps: 'as-needed',
  trailingComma: 'all',
  bracketSpacing: true,
  bracketSameLine: false,
  arrowParens: 'always',
  singleAttributePerLine: false,
  objectWrap: 'preserve',
  proseWrap: 'preserve',
  embeddedLanguageFormatting: 'auto',
  endOfLine: 'lf',
  insertFinalNewline: true,

  ignorePatterns: [
    'dist/**',
    'coverage/**',
    'node_modules/**',
    'package-lock.json',
    '*.md',
    'flake.lock',
  ],

  sortImports: {
    order: 'asc',
    ignoreCase: true,
    newlinesBetween: true,
    partitionByComment: false,
    internalPattern: ['~/', '@/', '#'],
    groups: [
      'builtin',
      'external',
      ['internal', 'subpath'],
      ['parent', 'sibling', 'index'],
      'style',
      'unknown',
    ],
  },

  sortPackageJson: {
    sortScripts: true,
  },

  overrides: [
    {
      files: ['**/*.test.ts'],
      options: {
        printWidth: 120,
      },
    },
  ],
});
