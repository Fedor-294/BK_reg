/**
 * Окружение E2E-прогонов регистрации.
 *
 * Значения по умолчанию соответствуют тест-контуру SportBet и эмулятору SMS
 * из demo.1cupis.ru. Всё переопределяется переменными окружения.
 */

export const BASE_URL = process.env.E2E_BASE_URL || 'https://sprtbt.tech';

/** Хост account-API: капча и регистрация. */
export const ACCOUNT_API = process.env.E2E_ACCOUNT_API || 'https://account.nhm.sprtbt.tech';

/** Эмулятор SMS: отдаёт последнее сообщение по номеру. */
export const SMS_URL = process.env.E2E_SMS_URL
  || 'https://demo.1cupis.ru/emul-push-sms-notifier/last_sent_messages';

/** Прокси, через который доступны эмулятор и account-API (нужен VPN «Сервер 1»). */
export const PROXY = process.env.E2E_PROXY ?? 'http://10.20.10.201:7777';

/** Диапазон номеров для регистрации; каждый прогон забирает следующий свободный. */
export const PHONE_RANGE = process.env.E2E_PHONE_RANGE || '79885550001-79885550099';

/** Явный номер для отладки — отключает автовыдачу из диапазона. */
export const FIXED_PHONE = process.env.E2E_PHONE || '';

export const EMAIL_DOMAIN = process.env.E2E_EMAIL_DOMAIN || 'example.com';

export const SMS_TIMEOUT_MS = Number(process.env.E2E_SMS_TIMEOUT_MS || 120_000);

export const CAPTCHA_TEMPLATES_PATH = new URL('./captcha-templates.json', import.meta.url);

export const STATE_DIR = 'e2e/.state';
