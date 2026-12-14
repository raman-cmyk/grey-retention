import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTypeScript from 'eslint-config-next/typescript'

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  globalIgnores([
    '.next/**',
    '.audit/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'supabase/.temp/**',
    'graphify-out/**',
    // SITE-001: static marketing website files (plain browser script)
    'public/**'
  ])
])
