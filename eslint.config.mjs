import globals from 'globals'
import css from '@eslint/css'
import pluginVue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'
import stylistic from '@stylistic/eslint-plugin'
import local from './resources/web/eslint-rules/no-hardcoded-color.mjs'

const codeFiles = ['**/*.{ts,mts,mjs,vue}']

export default tseslint.config(
    {
        ignores: [
            'node_modules/**',
            'vendor/**',
            'public/**',
            'electron/**',
            'docker/**',
            'resources/app/**',
            'resources/assets/statics/**',
            // 打包好的第三方代码（Playwright ariaSnapshot 子集），不按项目规范检查
            'resources/web/src/ai/operation/aria/aria-bundle.js',
        ],
    },
    {
        files: codeFiles,
        extends: [
            ...tseslint.configs.recommended,
            ...pluginVue.configs['flat/recommended'],
            // 统一代码格式：4 空格缩进、单引号、不加分号
            stylistic.configs.customize({
                indent: 4,
                quotes: 'single',
                semi: false,
                braceStyle: '1tbs',
            }),
        ],
        languageOptions: {
            // eslint-plugin-vue 会把 vue-eslint-parser 设到所有文件上，脚本部分统一交给 TS 解析
            parserOptions: {
                parser: tseslint.parser,
                extraFileExtensions: ['.vue'],
            },
        },
        rules: {
            '@stylistic/object-curly-spacing': ['error', 'never'],
            '@stylistic/arrow-parens': ['error', 'as-needed'],
            'vue/html-indent': ['error', 4],
            'vue/max-attributes-per-line': 'off',
            'vue/singleline-html-element-content-newline': 'off',
            'vue/multi-word-component-names': 'off',
            // TS 可选 prop 不传就是 undefined，不需要默认值
            'vue/require-default-prop': 'off',
        },
    },
    {
        files: ['resources/web/**/*.{ts,vue}'],
        languageOptions: {
            globals: globals.browser,
        },
        plugins: {local},
        rules: {
            'local/no-hardcoded-color': 'error',
        },
    },
    {
        files: ['resources/web/**/*.css'],
        ignores: ['resources/web/src/styles/tokens.css'],
        language: 'css/css',
        languageOptions: {
            tolerant: true,
        },
        plugins: {css, local},
        rules: {
            'local/no-hardcoded-color-css': 'error',
        },
    },
    {
        files: ['*.config.{mts,mjs}', 'resources/web/eslint-rules/**'],
        languageOptions: {
            globals: globals.node,
        },
    },
)
