/**
 * Шаги сценариев: навигация, cookie-баннер, авторизация, модальное окно акции.
 */
import { CREDENTIALS, TARGET, TIMEOUTS } from '../config.mjs';

/** Навигация с ретраями: сетевые таймауты на длинном прогоне не должны превращаться в «дефект». */
async function gotoWithRetry(page, url, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: TIMEOUTS.navigation });
      return;
    } catch (err) {
      lastErr = err;
      const message = String(err.message || err);
      const retriable = /net::|TIMED_OUT|CONNECTION|ERR_/i.test(message);
      if (!retriable || i === attempts) break;
      await page.waitForTimeout(2000 * i);
    }
  }
  throw lastErr;
}

/** Дождаться, пока приложение отрисует каркас (шапка) и уйдёт со стартового сплэша. */
export async function waitAppReady(page) {
  await page.waitForFunction(
    () => {
      const header = document.querySelector('header, [role="banner"]');
      return Boolean(header) && document.body.innerText.trim().length > 300;
    },
    undefined,
    { timeout: TIMEOUTS.appReady, polling: 250 },
  );
  await page.waitForTimeout(TIMEOUTS.settle);
}

export async function gotoHome(page) {
  await gotoWithRetry(page, `${TARGET.baseURL}/`);
  await waitAppReady(page);
}

/** Принять cookie, если баннер показан. Возвращает true, если клик состоялся и баннер ушёл. */
export async function acceptCookies(page) {
  if (!(await isCookieBannerVisible(page))) return false;
  const btn = page.locator('button', { hasText: /^\s*Принять\s*$/ }).first();
  await btn.click({ timeout: 8000 }).catch(async () => {
    // если кнопку перекрывает оверлей модалки — пробуем ещё раз с force
    await btn.click({ timeout: 5000, force: true }).catch(() => {});
  });
  await page.waitForTimeout(700);
  return !(await isCookieBannerVisible(page));
}

export async function isCookieBannerVisible(page) {
  const btn = page.locator('button', { hasText: /^\s*Принять\s*$/ }).first();
  if ((await btn.count().catch(() => 0)) === 0) return false;
  return btn.isVisible().catch(() => false);
}

/** Проверка активной сессии через внутренний API. */
export async function isAuthorized(page) {
  try {
    const has = await page.evaluate(async () => {
      const res = await fetch('/api/session', { credentials: 'include' });
      if (!res.ok) return null;
      const json = await res.json();
      return json.hasSession === true;
    });
    return has === true;
  } catch {
    return false;
  }
}

/**
 * Авторизация тестовым аккаунтом.
 * На десктопе вход открывается модалкой, на мобильном — страницей /sign-in.
 */
export async function login(page) {
  await page.getByRole('button', { name: 'Войти' }).first().click({ timeout: 15_000 });
  await page.waitForTimeout(1500);

  const phoneInput = page.locator('input[name="phoneNumber"]').first();
  await phoneInput.waitFor({ state: 'visible', timeout: 20_000 });
  await phoneInput.click();
  await phoneInput.fill('');
  await phoneInput.pressSequentially(CREDENTIALS.phoneInput, { delay: 45 });

  const passwordInput = page.locator('input[name="password"]').first();
  await passwordInput.click();
  await passwordInput.pressSequentially(CREDENTIALS.password, { delay: 35 });

  const submit = page.getByRole('button', { name: 'Войти' }).last();
  await submit.click({ timeout: 10_000 });

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (await isAuthorized(page)) {
      await page.waitForTimeout(800);
      return { ok: true };
    }
    await page.waitForTimeout(1000);
  }
  const feedback = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300));
  return { ok: false, feedback };
}

/** Открыть главную с модалкой акции «Колесо фрибетов» (deep-link, как по баннеру). */
export async function openWheel(page) {
  await gotoWithRetry(page, `${TARGET.baseURL}/?promo-modal=${TARGET.promoId}`);
  await waitAppReady(page);
  const dialog = page.locator('[role="dialog"]').first();
  try {
    await dialog.waitFor({ state: 'visible', timeout: TIMEOUTS.dialog });
  } catch {
    return { opened: false };
  }
  // ждём стабилизации анимации открытия
  await page.waitForTimeout(900);
  return { opened: await dialog.isVisible().catch(() => false) };
}

export async function dialogCount(page) {
  return page.locator('[role="dialog"]').count();
}

/** Переключить таб внутри модалки («Об акции» / «Полные правила»). */
export async function switchModalTab(page, name) {
  const dialog = page.locator('[role="dialog"]').first();
  const tab = dialog.getByRole('tab', { name }).first();
  const fallback = dialog.getByRole('button', { name }).first();
  const target = (await tab.count()) > 0 ? tab : fallback;
  if ((await target.count()) === 0) return { ok: false, reason: `таб «${name}» не найден` };
  await target.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(800);
  const text = await dialog.innerText().catch(() => '');
  const selected = await target.getAttribute('aria-selected').catch(() => null);
  return { ok: true, textLength: text.length, hasRulesHeading: /Правила проведения акции/i.test(text), selected };
}

/** Закрыть модалку (кнопка «Закрыть» или Esc как резерв). */
export async function closeModal(page) {
  const dialog = page.locator('[role="dialog"]').first();
  if ((await dialog.count()) === 0) return { ok: true, method: 'none' };
  const closeBtn = dialog.getByRole('button', { name: /закрыть|close/i }).first();
  if ((await closeBtn.count()) > 0 && (await closeBtn.isVisible().catch(() => false))) {
    await closeBtn.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(700);
    if ((await dialogCount(page)) === 0) return { ok: true, method: 'button' };
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  return { ok: (await dialogCount(page)) === 0, method: 'escape' };
}

/** Готовность экрана для обхода: каркас есть — уже достаточно, густой текст не требуем. */
async function waitSurfaceReady(page) {
  await page.waitForFunction(
    () => Boolean(document.querySelector('header, [role="banner"], main, [role="dialog"]')),
    undefined,
    { timeout: TIMEOUTS.appReady, polling: 250 },
  ).catch(() => {});
  await page.waitForTimeout(TIMEOUTS.settle);
}

/** Нажать по роли из списка (кнопка на десктопе, ссылка на мобильном и наоборот). */
async function clickByRoles(page, roles, name, settle = 1200) {
  for (const role of roles) {
    const target = page.getByRole(role, { name }).first();
    if ((await target.count()) === 0) continue;
    await target.click({ timeout: 8000 });
    await page.waitForTimeout(settle);
    return role;
  }
  throw new Error(`не найден элемент «${name}» с ролью ${roles.join('/')}`);
}

/**
 * Пройти экран сценария «типографика» по декларативным шагам.
 * Обязательный шаг, который не выполнился, помечает экран пропущенным;
 * необязательный (optional) — просто пропускается с записью в notes.
 */
export async function visitSurface(page, surface, { onCollect } = {}) {
  const notes = [];
  const fail = (reason) => ({ ok: false, reason, notes });

  for (const step of surface.steps) {
    try {
      switch (step.type) {
        case 'goto':
          await gotoWithRetry(page, `${TARGET.baseURL}${step.path}`);
          await waitSurfaceReady(page);
          break;
        case 'waitDialog':
          await page.locator('[role="dialog"]').first().waitFor({ state: 'visible', timeout: step.timeout ?? TIMEOUTS.dialog });
          await page.waitForTimeout(900);
          break;
        case 'waitSelector':
          await page.locator(step.selector).first().waitFor({ state: 'visible', timeout: TIMEOUTS.dialog });
          break;
        case 'click': {
          const roles = step.roles ?? [step.role ?? 'button'];
          await clickByRoles(page, roles, step.name, step.settle ?? 1200);
          break;
        }
        case 'clickTestid': {
          const target = page.locator(`[data-testid="${step.testid}"]`).first();
          if ((await target.count()) === 0) throw new Error(`[data-testid="${step.testid}"] не найден`);
          await target.click({ timeout: 8000 });
          await page.waitForTimeout(step.settle ?? 1200);
          break;
        }
        case 'modalTab': {
          const res = await switchModalTab(page, step.name);
          if (!res.ok) throw new Error(res.reason);
          break;
        }
        case 'wait':
          await page.waitForTimeout(step.ms ?? 500);
          break;
        case 'escape':
          await page.keyboard.press('Escape');
          await page.waitForTimeout(600);
          break;
        case 'collect':
          if (onCollect) await onCollect(step);
          break;
        default:
          throw new Error(`неизвестный шаг «${step.type}»`);
      }
    } catch (err) {
      const message = String(err.message || err).split('\n')[0].slice(0, 180);
      if (step.optional) {
        notes.push(`${step.type} «${step.name || step.id || ''}»: ${message}`);
        continue;
      }
      return fail(`шаг ${step.type}: ${message}`);
    }
  }

  return { ok: true, notes };
}
