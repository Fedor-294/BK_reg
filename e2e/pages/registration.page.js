/**
 * Page Object страницы регистрации /sign-up.
 *
 * Шаги: данные → капча → SMS-код. Форма управляется React-маской, поэтому
 * телефон вводится посимвольно, остальные поля — обычным fill.
 */
import { expect } from '@playwright/test';

import { ACCOUNT_API } from '../support/env.js';
import { solveCaptchaOnPage } from '../support/captcha.js';

export class RegistrationPage {
  constructor(page) {
    this.page = page;
  }

  get heading() {
    return this.page.getByRole('heading', { name: 'Регистрация', level: 1 });
  }

  get phoneInput() {
    return this.page.locator('input[name="phoneNumber"]').first();
  }

  get emailInput() {
    return this.page.locator('input[name="email"]').first();
  }

  get passwordInput() {
    return this.page.locator('input[name="password"]').first();
  }

  get submitButton() {
    return this.page.getByRole('button', { name: 'Продолжить' }).first();
  }

  get captchaSvg() {
    return this.page.locator('.captcha-container svg').first();
  }

  get codeInput() {
    return this.page.locator('input[name="code"], input[autocomplete="one-time-code"]').first();
  }

  get smsStepText() {
    return this.page.getByText(/Код подтверждения был отправлен/).first();
  }

  get registerButton() {
    return this.page.getByRole('button', { name: 'Зарегистрироваться' }).first();
  }

  consentBox(text) {
    return this.page
      .locator('div[data-slot="container"]', { hasText: text })
      .locator('[role="checkbox"]')
      .first();
  }

  async open(redirect = '/account') {
    await this.page.goto(`/sign-up?redirect=${encodeURIComponent(redirect)}`);
    await expect(this.heading).toBeVisible();
    await this.acceptCookies();
  }

  async acceptCookies() {
    const button = this.page.getByRole('button', { name: 'Принять' }).first();
    if (await button.isVisible().catch(() => false)) {
      await button.click();
      await expect(button).toBeHidden();
    }
  }

  async fillCredentials({ phone, email, password }) {
    await this.phoneInput.click();
    await this.page.keyboard.press('Control+A');
    await this.page.keyboard.press('Delete');
    await this.phoneInput.pressSequentially(phone, { delay: 30 });

    await this.emailInput.fill(email);
    await this.passwordInput.fill(password);
  }

  /** Обязательные согласия: обработка ПД и 18+. */
  async acceptRequiredConsents() {
    for (const text of ['обработку моих персональных данных', 'мне исполнилось 18 лет']) {
      const box = this.consentBox(text);
      await box.scrollIntoViewIfNeeded();
      if ((await box.getAttribute('aria-checked')) !== 'true') await box.click();
      await expect(box).toHaveAttribute('aria-checked', 'true');
    }
  }

  isMarketingEnabled() {
    return this.consentBox('выгодные').getAttribute('aria-checked');
  }

  async solveCaptcha() {
    const solved = await solveCaptchaOnPage(this.page);
    expect(
      solved.unknown,
      `Не распознаны глифы капчи: ${JSON.stringify(solved.unknown)}`,
    ).toHaveLength(0);
    expect(solved.code, 'код капчи должен состоять из 4 цифр').toMatch(/^\d{4}$/);
    return solved.code;
  }

  async enterCode(code) {
    await this.codeInput.click();
    await this.page.keyboard.press('Control+A');
    await this.page.keyboard.press('Delete');
    await this.codeInput.pressSequentially(code, { delay: 40 });
    await expect(this.codeInput).toHaveValue(code);
  }

  /** Вернуться с шага капчи к данным (после 409 или по ходу теста). */
  async editData() {
    await this.page.getByRole('button', { name: 'Изменить данные' }).click();
    await expect(this.phoneInput).toBeVisible();
  }

  /** Отправка капчи: именно этот клик вызывает POST /auth/register/start. */
  async submitStart() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        (candidate) => candidate.url().includes('/auth/register/start')
          && candidate.request().method() === 'POST',
        { timeout: 60_000 },
      ),
      this.submitButton.click(),
    ]);
    const body = await response.json().catch(() => null);
    return { status: response.status(), body };
  }

  async sessionInfo() {
    return this.page.evaluate(async () => {
      const response = await fetch('/api/session', { credentials: 'include' });
      if (!response.ok) return { ok: false, status: response.status };
      return response.json();
    });
  }

  async expectAuthorized() {
    await expect
      .poll(async () => (await this.sessionInfo())?.hasSession, { timeout: 30_000 })
      .toBe(true);
  }

  async logout() {
    await this.page.evaluate(async (accountApi) => {
      await fetch(`${accountApi}/auth/logout`, { method: 'POST', credentials: 'include' });
    }, ACCOUNT_API);
    await this.expectGuest();
  }

  async expectGuest() {
    await expect
      .poll(async () => (await this.sessionInfo())?.hasSession, { timeout: 30_000 })
      .toBe(false);
  }

  /** Вход тестовыми данными созданного аккаунта (десктоп — модалка, мобайл — /sign-in). */
  async login({ phone, password }) {
    await this.page.goto('/');
    await this.page.getByRole('button', { name: 'Войти' }).first().click();

    const phoneInput = this.page.locator('input[name="phoneNumber"]').first();
    await phoneInput.waitFor({ state: 'visible' });
    await phoneInput.click();
    await this.page.keyboard.press('Control+A');
    await this.page.keyboard.press('Delete');
    await phoneInput.pressSequentially(phone, { delay: 30 });

    await this.page.locator('input[name="password"]').first().fill(password);
    await this.page.getByRole('button', { name: 'Войти' }).last().click();
    await this.expectAuthorized();
  }
}
