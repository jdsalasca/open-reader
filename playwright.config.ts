import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 90_000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE ?? 'http://127.0.0.1:5199',
    trace: 'off',
  },
  // con E2E_BASE apuntando al sitio publicado no se levanta nada local
  webServer: process.env.E2E_BASE
    ? undefined
    : {
        command: 'npm run build && npm run preview -- --port 5199 --strictPort --host 127.0.0.1',
        url: 'http://127.0.0.1:5199',
        reuseExistingServer: false,
        timeout: 180_000,
      },
})
