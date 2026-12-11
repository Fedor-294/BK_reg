/**
 * Preflight перед прогоном: без VPN «Сервер 1» и прокси тесты бессмысленны.
 * Падаем один раз с понятным сообщением вместо пяти «таймаутов» в каждом проекте.
 */
import { request } from '@playwright/test';

import { ACCOUNT_API, PROXY, SMS_URL } from './support/env.js';

export default async function globalSetup() {
  const context = await request.newContext({
    ignoreHTTPSErrors: true,
    ...(PROXY ? { proxy: { server: PROXY, bypass: '<local>' } } : {}),
  });

  const targets = [
    { name: 'account-API (капча)', url: `${ACCOUNT_API}/captcha/get` },
    { name: 'эмулятор SMS', url: `${SMS_URL}?phone=79990000000` },
  ];

  try {
    for (const target of targets) {
      try {
        const response = await context.get(target.url, { timeout: 40_000 });
        if (!response.ok()) {
          throw new Error(`HTTP ${response.status()}`);
        }
      } catch (error) {
        throw new Error(
          `Нет доступа к ${target.name} (${target.url}): ${error.message}\n`
          + 'Включите AmneziaVPN «Сервер 1» и системный прокси: npm run env:up',
        );
      }
    }
  } finally {
    await context.dispose();
  }
}
