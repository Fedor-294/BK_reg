/**
 * Выдача номеров под регистрацию.
 *
 * Номер нельзя использовать дважды: повторный старт вернёт 409 PHONE_ALREADY_IN_USE.
 * Поэтому номер резервируется в файле до отправки формы — упавший прогон не
 * «освобождает» его, и следующий запуск возьмёт следующий свободный.
 */
import fs from 'node:fs';
import path from 'node:path';

import { EMAIL_DOMAIN, FIXED_PHONE, PHONE_RANGE, STATE_DIR } from './env.js';

const USED_PHONES_PATH = path.join(STATE_DIR, 'used-phones.json');

/** '79885550001-79885550099' → ['79885550001', ...] */
function expandRange(range) {
  const [from, to] = range.split('-').map((value) => value.trim());
  if (!from || !to) throw new Error(`Некорректный E2E_PHONE_RANGE: ${range}`);
  const start = Number(from);
  const end = Number(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    throw new Error(`Некорректный E2E_PHONE_RANGE: ${range}`);
  }
  const phones = [];
  for (let value = start; value <= end; value += 1) phones.push(String(value));
  return phones;
}

function readUsed() {
  try {
    return new Set(JSON.parse(fs.readFileSync(USED_PHONES_PATH, 'utf8')));
  } catch {
    return new Set();
  }
}

function writeUsed(used) {
  fs.mkdirSync(path.dirname(USED_PHONES_PATH), { recursive: true });
  fs.writeFileSync(USED_PHONES_PATH, JSON.stringify([...used].sort(), null, 2), 'utf8');
}

/** Следующий свободный номер диапазона, помеченный как использованный. */
export function allocatePhone() {
  if (FIXED_PHONE) return FIXED_PHONE;

  const used = readUsed();
  const free = expandRange(PHONE_RANGE).filter((phone) => !used.has(phone));
  if (!free.length) throw new Error(`Свободные номера в диапазоне ${PHONE_RANGE} закончились`);

  // Случайный выбор: часть номеров диапазона могла быть занята прошлыми прогонами.
  const next = free[Math.floor(Math.random() * free.length)];
  used.add(next);
  writeUsed(used);
  return next;
}

/** 79885550028 → +7 988 555 00 28 */
export function formatPhone(phone) {
  const digits = phone.replace(/\D/g, '');
  const local = digits.length === 11 ? digits.slice(1) : digits;
  return `+7 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6, 8)} ${local.slice(8, 10)}`;
}

/** Значение для поля с маской: 9 цифр после литеральной «9» (+7 9XX XXX XX XX). */
export function phoneInputValue(phone) {
  const digits = phone.replace(/\D/g, '');
  const national = digits.length === 11 ? digits.slice(1) : digits;
  return national.slice(1);
}

export function buildEmail(phone) {
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  return `qa.reg.${phone.slice(-4)}.${stamp}@${EMAIL_DOMAIN}`;
}

export function buildPassword() {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 10; i += 1) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `Qa${suffix}`;
}
