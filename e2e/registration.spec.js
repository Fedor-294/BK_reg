/**
 * E2E-регистрация нового клиента на sprtbt.tech.
 *
 * Один прогон = один реальный аккаунт, поэтому номер берётся из диапазона
 * E2E_PHONE_RANGE. Часть номеров блока уже занята прошлыми регистрациями:
 * на 409 PHONE_ALREADY_IN_USE тест меняет номер и повторяет старт (до 3 попыток).
 */
import { expect, test } from '@playwright/test';

import { RegistrationPage } from './pages/registration.page.js';
import {
  allocatePhone, buildEmail, buildPassword, formatPhone, phoneInputValue,
} from './support/phones.js';
import { createSmsClient } from './support/sms.js';

const MAX_PHONE_ATTEMPTS = 3;

/** +7 (988) 555-00-28 — формат телефона на странице «Мои данные». */
function accountPhoneLabel(phone) {
  const national = phone.replace(/\D/g, '').slice(1);
  return `+7 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6, 8)}-${national.slice(8, 10)}`;
}

test.describe('Регистрация нового клиента', () => {
  test('TC-REG-E2E-01: форма → капча → SMS → аккаунт → вход', async ({ page }, testInfo) => {
    const password = buildPassword();
    const sms = await createSmsClient();
    const registration = new RegistrationPage(page);

    let phone = null;
    let email = null;
    let start = null;
    let baselineCodes = [];

    try {
      await test.step('Форма регистрации: пустая, кнопка «Продолжить» заблокирована', async () => {
        await registration.open('/account');
        await expect(registration.submitButton).toBeDisabled();
      });

      for (let attempt = 1; attempt <= MAX_PHONE_ATTEMPTS; attempt += 1) {
        phone = allocatePhone();
        email = buildEmail(phone);
        testInfo.annotations.push({
          type: 'phone',
          description: `${formatPhone(phone)} — попытка ${attempt}`,
        });

        await test.step(`Данные и обязательные согласия (попытка ${attempt}: ${formatPhone(phone)})`, async () => {
          if (attempt > 1) await registration.editData();
          await registration.fillCredentials({
            phone: phoneInputValue(phone),
            email,
            password,
          });
          await registration.acceptRequiredConsents();
          await expect(registration.submitButton).toBeEnabled();
        });

        await test.step(`Капча: 4 цифры, ввод верного кода (попытка ${attempt})`, async () => {
          await registration.submitButton.click();
          await expect(registration.captchaSvg).toBeVisible();

          const code = await registration.solveCaptcha();
          await registration.enterCode(code);
        });

        baselineCodes = await sms.knownCodes(phone).catch(() => []);

        start = await test.step(`Старт регистрации (попытка ${attempt})`, async () => (
          registration.submitStart()
        ));

        if (start.status === 201) break;

        testInfo.annotations.push({
          type: 'start-failed',
          description: `${formatPhone(phone)}: ${start.status} ${start.body?.message || ''}`,
        });
        if (start.status !== 409) {
          throw new Error(`register/start → ${start.status} ${JSON.stringify(start.body)}`);
        }
      }

      await test.step('Проверка, что старт регистрации принят', () => {
        expect(start?.status, 'все номера из диапазона оказались заняты').toBe(201);
      });

      await test.step('Шаг SMS: код забран из эмулятора и подтверждён', async () => {
        await expect(registration.smsStepText).toBeVisible();

        const { code, text, attempts } = await sms.waitForCode(phone, { exclude: baselineCodes });
        testInfo.annotations.push({
          type: 'sms',
          description: `${text} (попыток опроса: ${attempts})`,
        });

        await registration.enterCode(code);
        await registration.registerButton.click();
      });

      await test.step('Аккаунт создан: редирект по redirect, сессия и данные профиля', async () => {
        await expect(page).toHaveURL(/\/account/);
        await registration.expectAuthorized();

        await expect(page.getByText(accountPhoneLabel(phone)).first()).toBeVisible();
        await expect(page.getByText(email).first()).toBeVisible();
      });

      await test.step('TC-REG-E2E-02: выход и повторный вход созданным паролем', async () => {
        await registration.logout();
        await registration.login({ phone: phoneInputValue(phone), password });
        await expect(page.getByRole('button', { name: 'Войти' }).first()).toBeHidden();
      });
    } finally {
      await sms.dispose();
    }
  });
});
