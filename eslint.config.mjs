import { defineConfig } from 'eslint/config'
import tseslint from '@electron-toolkit/eslint-config-ts'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'

export default defineConfig(
  {
    ignores: [
      '**/node_modules',
      '**/dist',
      '**/out',
      '**/coverage',
      'playwright-report',
      'test-results'
    ]
  },
  tseslint.configs.recommended,
  {
    // Test code leans on inferred types for fixtures and helpers.
    files: ['**/*.test.ts', 'src/test/**', 'src/renderer/src/test-api.ts', 'e2e/**'],
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off'
    }
  },
  eslintConfigPrettier
)
