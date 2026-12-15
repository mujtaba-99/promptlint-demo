import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/study-browser',
  workers: 1,
  use: { channel: process.env.STUDY_BROWSER_CHANNEL || 'msedge', headless: true },
})

