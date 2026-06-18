import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';

export default [
  // 全局忽略
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '*.crx',
      '*.pem',
      '*.zip',
    ],
  },

  // 基础推荐规则
  js.configs.recommended,

  // Prettier 集成（关闭与 Prettier 冲突的规则）
  prettierConfig,

  // src/ — ESM Web 应用
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.es2022,
      },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'no-console': 'off',
      'prefer-const': 'warn',
      'no-var': 'error',
    },
  },

  // public/ — Chrome 扩展 IIFE
  {
    files: ['public/**/*.js'],
    languageOptions: {
      ecmaVersion: 2020,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        chrome: 'readonly',
        AINoteRenderers: 'readonly',
        AINotePipeline: 'readonly',
        markdownit: 'readonly',
        mermaid: 'readonly',
        katex: 'readonly',
        hljs: 'readonly',
        pako: 'readonly',
        Viz: 'readonly',
        WaveDrom: 'readonly',
        nomnoml: 'readonly',
        vegaEmbed: 'readonly',
        Asciidoctor: 'readonly',
        L: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'no-console': 'off',
      // Chrome 扩展兼容性要求使用 var
      'no-var': 'off',
    },
  },

  // 配置文件
  {
    files: ['*.config.js', '*.config.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
  },
];
