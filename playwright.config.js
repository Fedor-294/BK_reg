/**
 * E2E-набор «регистрация на сайте».
 *
 * Матрица устройств переиспользуется из основного харнесса (qa/config.mjs),
 * чтобы визуальные и функциональные прогоны не расходились. Все прогоны
 * последовательные: регистрация создаёт реальный аккаунт и тратит номер из пула.
 */
import { defineConfig } from '@playwright/test';

import { DESKTOP_DEVICES, MOBILE_DEVICES, TARGET } from './qa/config.mjs';
import { BASE_URL, PROXY } from './e2e/support/env.js';

const ALL_DEVICES = [...DESKTOP_DEVICES, ...MOBILE_DEVICES];

/** Полная матрица харнесса: десктоп + мобильные + Safari/WebKit. */
const DEVICE_IDS = (process.env.E2E_DEVICES
  || 'desktop-1440,desktop-1366,iphone-12,galaxy-s8,safari-iphone-12')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

const projects = DEVICE_IDS.map((id) => {
  const device = ALL_DEVICES.find((d) => d.id === id);
  if (!device) throw new Error(`Неизвестное устройство в E2E_DEVICES: ${id}`);
  return {
    name: `reg-${device.id}`,
    use: {
      browserName: device.engine,
      viewport: device.viewport,
      deviceScaleFactor: device.deviceScaleFactor ?? 1,
      isMobile: device.isMobile ?? false,
      hasTouch: device.hasTouch ?? false,
      userAgent: device.userAgent,
    },
  };
});

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.js',
  outputDir: './test-results',
  globalSetup: './e2e/global-setup.js',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL: BASE_URL,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    colorScheme: 'light',
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(PROXY ? { proxy: { server: PROXY, bypass: '<local>' } } : {}),
  },
  projects,
  metadata: { target: TARGET.baseURL, proxy: PROXY },
});
