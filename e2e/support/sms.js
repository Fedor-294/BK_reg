/**
 * Клиент эмулятора SMS (demo.1cupis.ru).
 *
 * Эндпоинт отдаёт последние сообщения по номеру:
 *   {"success":true,"messages":{"79885550027":"Введите код 3984, чтобы ..."}}
 * Формат значения — либо строка, либо массив строк/объектов, поэтому парсим
 * терпимо и достаём код шаблоном «код … 1234».
 */
import { request } from 'playwright';

import { PROXY, SMS_TIMEOUT_MS, SMS_URL } from './env.js';

const POLL_INTERVAL_MS = 3_000;

function asTexts(value) {
  if (value == null) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(asTexts);
  if (typeof value === 'object') {
    return ['text', 'body', 'message', 'msg', 'content']
      .flatMap((key) => asTexts(value[key]));
  }
  return [];
}

export function extractCode(text) {
  const scoped = String(text).match(/(?:код|code)\D{0,24}(\d{4,6})/i);
  if (scoped) return scoped[1];
  const generic = String(text).match(/(?<!\d)(\d{4,6})(?!\d)/);
  return generic ? generic[1] : null;
}

export async function createSmsClient() {
  const context = await request.newContext({
    ignoreHTTPSErrors: true,
    ...(PROXY ? { proxy: { server: PROXY, bypass: '<local>' } } : {}),
  });

  async function readMessages(phone) {
    const url = `${SMS_URL}?phone=${encodeURIComponent(phone)}`;
    const response = await context.get(url, { timeout: 40_000 });
    if (!response.ok()) {
      throw new Error(`Эмулятор SMS ответил ${response.status()} на ${url}`);
    }
    const payload = await response.json();
    const texts = asTexts(payload?.messages?.[phone] ?? payload?.messages);
    return texts.map((text) => ({ text, code: extractCode(text) }));
  }

  return {
    readMessages,

    /** Коды, уже висевшие в ящике — их нельзя принимать за свежие. */
    async knownCodes(phone) {
      const messages = await readMessages(phone);
      return messages.map((m) => m.code).filter(Boolean);
    },

    /**
     * Ждёт появления кода, которого не было до старта регистрации.
     * Возвращает { code, text, attempts }.
     */
    async waitForCode(phone, { exclude = [], timeoutMs = SMS_TIMEOUT_MS } = {}) {
      const deadline = Date.now() + timeoutMs;
      const skip = new Set(exclude);
      let attempts = 0;
      while (Date.now() < deadline) {
        attempts += 1;
        const messages = await readMessages(phone);
        const fresh = messages.find((m) => m.code && !skip.has(m.code));
        if (fresh) return { code: fresh.code, text: fresh.text, attempts };
        const wait = Math.min(POLL_INTERVAL_MS, Math.max(0, deadline - Date.now()));
        await new Promise((resolve) => { setTimeout(resolve, wait); });
      }
      const messages = await readMessages(phone).catch(() => []);
      const seen = messages.map((m) => m.code).filter(Boolean);
      throw new Error(
        `SMS для ${phone} не пришло за ${Math.round(timeoutMs / 1000)} с. `
        + `В ящике коды: ${seen.length ? seen.join(', ') : 'нет'}`,
      );
    },

    async dispose() {
      await context.dispose();
    },
  };
}
