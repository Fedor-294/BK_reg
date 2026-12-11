/**
 * Оркестратор прогона: матрица «устройство × сценарий», артефакты и отчёт.
 *
 * Запуск:
 *   node qa/run.mjs                       # полный прогон (все устройства, главная + модалка акции)
 *   node qa/run.mjs --profile=smoke       # быстрый набор
 *   node qa/run.mjs --profile=typo        # типографика: обход экранов, гость + авторизованный
 *   node qa/run.mjs --devices=desktop-1440,iphone-12
 *   node qa/run.mjs --scenarios=wheel-anon,wheel-auth
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, webkit } from 'playwright';

import {
  ARTIFACTS_DIR, AUTH_STATE_PATH, DESKTOP_DEVICES, MOBILE_DEVICES, PROFILES, SCENARIOS, TARGET, TIMEOUTS,
} from './config.mjs';
import { attachInstrumentation } from './lib/instrument.mjs';
import {
  acceptCookies, closeModal, dialogCount, gotoHome, isAuthorized, isCookieBannerVisible, login, openWheel, switchModalTab, visitSurface,
} from './lib/flows.mjs';
import { collectPageState, scrollModalToBottom, tryScrollPage } from './lib/measure.mjs';
import {
  cookieBannerCheck, firstVisitOverlapCheck, interactionChecks, modalAfterScrollCheck, modalChecks, modalUrlCleanupCheck, pageChecks, runtimeChecks, sessionCheck, typographyChecks,
} from './lib/checks.mjs';
import { collectTypography } from './lib/typography.mjs';
import { TICKET_GAPS, TICKET_ITEMS, TYPOGRAPHY_SURFACES } from './lib/surfaces.mjs';
import { writeReports } from './lib/report.mjs';

const ENGINES = { chromium, webkit };
const ALL_DEVICES = [...DESKTOP_DEVICES, ...MOBILE_DEVICES];

function parseArgs(argv) {
  const args = { profile: 'full', devices: null, scenarios: null };
  for (const raw of argv) {
    const [key, value] = raw.replace(/^--/, '').split('=');
    if (key === 'profile') args.profile = value;
    if (key === 'devices') args.devices = value.split(',').map((s) => s.trim()).filter(Boolean);
    if (key === 'scenarios') args.scenarios = value.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return args;
}

function resolveDevices(args) {
  let devices = ALL_DEVICES;
  const profile = PROFILES[args.profile];
  if (profile && profile.devices !== 'all') {
    devices = ALL_DEVICES.filter((d) => profile.devices.includes(d.id));
  }
  if (args.devices?.length) devices = ALL_DEVICES.filter((d) => args.devices.includes(d.id));
  if (!devices.length) throw new Error('Не выбрано ни одного устройства');
  return devices;
}

function resolveScenarios(args) {
  if (args.scenarios?.length) {
    const picked = SCENARIOS.filter((s) => args.scenarios.includes(s.id));
    if (!picked.length) throw new Error('Не выбрано ни одного сценария');
    return picked;
  }
  const profile = PROFILES[args.profile];
  const ids = profile?.scenarios?.length ? profile.scenarios : SCENARIOS.map((s) => s.id);
  return SCENARIOS.filter((s) => ids.includes(s.id));
}

function contextOptions(device, storageState) {
  return {
    viewport: device.viewport,
    deviceScaleFactor: device.deviceScaleFactor ?? 1,
    isMobile: device.isMobile ?? false,
    hasTouch: device.hasTouch ?? false,
    userAgent: device.userAgent,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    ignoreHTTPSErrors: true,
    colorScheme: 'light',
    ...(storageState ? { storageState } : {}),
  };
}

async function shot(page, dir, name, opts = {}) {
  const file = path.join(dir, name);
  try {
    await page.screenshot({ path: file, timeout: 20_000, ...opts });
    return path.basename(file);
  } catch (err) {
    return `!screenshot failed: ${name} (${String(err.message).slice(0, 80)})`;
  }
}

async function safeFullPageShot(page, dir, name, device) {
  const dims = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth }));
  const dpr = device.deviceScaleFactor ?? 1;
  const mp = (dims.h * dpr * dims.w * dpr) / 1e6;
  if (mp > 16 || dims.h * dpr > 16000) {
    return `!skipped full-page (${dims.w}×${dims.h} @${dpr}x = ${mp.toFixed(1)} MP)`;
  }
  return shot(page, dir, name, { fullPage: true });
}

/** Логин один раз за прогон: состояние сохраняется и переиспользуется всеми авторизованными контекстами. */
async function ensureAuthState(log) {
  await fs.mkdir(path.dirname(AUTH_STATE_PATH), { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext(contextOptions({ viewport: { width: 1440, height: 900 } }, null));
  const page = await ctx.newPage();
  try {
    await gotoHome(page);
    if (await isCookieBannerVisible(page)) log('  cookie-баннер закрыт перед логином');
    const res = await login(page);
    if (!res.ok) throw new Error(`логин не удался: ${res.feedback || 'нет ответа'}`);
    await ctx.storageState({ path: AUTH_STATE_PATH });
    log(`  авторизация ок (${TARGET.baseURL}/api/session → hasSession=true)`);
    return true;
  } finally {
    await ctx.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

async function runHomeScenario(page, ctx) {
  const { device, outDir, checks, shots, inst, scenarioId } = ctx;
  const snap = (name) => shot(page, outDir, `${scenarioId}-${name}`);
  await gotoHome(page);

  const bannerBefore = await collectPageState(page);
  shots.push(await snap('01-first-visit.png'));
  if (bannerBefore.cookieBanner) checks.push(cookieBannerCheck(bannerBefore));

  const hadBanner = await isCookieBannerVisible(page);
  if (hadBanner) await acceptCookies(page);
  await page.waitForTimeout(700);

  const state = await collectPageState(page);
  shots.push(await snap('02-viewport.png'));
  shots.push(await safeFullPageShot(page, outDir, `${scenarioId}-03-fullpage.png`, device));

  checks.push(...pageChecks(state));
  checks.push(...runtimeChecks(inst.summary()));

  const authorized = await isAuthorized(page);
  return { state, authorized, meta: { cookieBannerOnFirstVisit: Boolean(bannerBefore.cookieBanner), hadBanner } };
}

async function runWheelScenario(page, ctx) {
  const { device, outDir, checks, shots, inst, scenarioId } = ctx;
  const snap = (name) => shot(page, outDir, `${scenarioId}-${name}`);
  const open = await openWheel(page);
  if (!open.opened) {
    shots.push(await snap('01-not-opened.png'));
    checks.push(...modalChecks(null, { reason: 'модалка не открылась за 15с по deep-link ?promo-modal=<id>' }));
    checks.push(...runtimeChecks(inst.summary()));
    return { state: null, authorized: await isAuthorized(page), meta: { opened: false } };
  }

  const first = await collectPageState(page);
  shots.push(await snap('01-first-visit.png'));

  const hadBanner = await isCookieBannerVisible(page);
  if (hadBanner) await acceptCookies(page);
  await page.waitForTimeout(700);

  const state = await collectPageState(page);
  shots.push(await snap('02-open.png'));

  checks.push(...modalChecks(state, { scrollLock: null }));
  checks.push(firstVisitOverlapCheck(first));
  if (first.cookieBanner) checks.push(cookieBannerCheck(first));
  checks.push(...pageChecks(state));

  const scrolled = await scrollModalToBottom(page);
  await page.waitForTimeout(500);
  const stateScrolled = await collectPageState(page);
  shots.push(await snap('03-scrolled.png'));
  checks.push(modalAfterScrollCheck(stateScrolled));

  const scrollLock = await tryScrollPage(page, 800);
  await page.waitForTimeout(300);
  checks.push(...modalChecks(state, { scrollLock }).filter((c) => c.id === 'modal.scroll-lock'));

  const tabSwitch = await switchModalTab(page, 'Полные правила');
  shots.push(await snap('04-rules.png'));
  const stateRules = await collectPageState(page);
  shots.push(await snap('05-rules-full.png'));

  const close = await closeModal(page);
  await page.waitForTimeout(500);
  const openedAfterClose = await dialogCount(page);
  const urlAfterClose = page.url();
  shots.push(await snap('06-after-close.png'));

  checks.push(...interactionChecks({ tabSwitch, close: { ok: close.ok && openedAfterClose === 0, method: close.method } }));
  checks.push(modalUrlCleanupCheck(urlAfterClose));
  checks.push(...runtimeChecks(inst.summary()));

  return {
    state,
    authorized: await isAuthorized(page),
    meta: {
      opened: true,
      hadBanner,
      modalRect: state.modal?.rect,
      modalFillsViewport: state.modal?.fillsViewport,
      ctaLabel: state.modal?.cta?.label,
      buttons: state.modal?.buttons.map((b) => b.label),
      tabs: state.modal?.tabs.map((t) => t.label),
      scroll: scrolled,
      rulesTextLength: stateRules.modal?.textLength ?? null,
      closedBy: close.method,
      urlAfterClose,
      textSample: state.modal?.textSample,
    },
  };
}

/**
 * Сценарий «типографика»: последовательный обход экранов из TYPOGRAPHY_SURFACES.
 * На каждом шаге collect снимается срез текста; нарушения группируются по правилам.
 */
async function runTypographyScenario(page, ctx) {
  const { device, outDir, checks, shots, inst, scenarioId, scenario } = ctx;
  const isMobile = device.isMobile === true;
  const surfaces = TYPOGRAPHY_SURFACES
    .filter((s) => (scenario.auth ? s.role !== 'anon' : s.role !== 'auth'));
  const screens = [];

  await gotoHome(page);
  if (await isCookieBannerVisible(page)) await acceptCookies(page);

  for (const surface of surfaces) {
    if (isMobile && surface.desktopOnly) {
      screens.push({
        id: surface.id, label: surface.label, surface: surface.id, ticket: surface.ticket,
        status: 'skipped', reason: surface.desktopOnly,
      });
      continue;
    }
    const own = [];
    const res = await visitSurface(page, surface, {
      onCollect: async (step) => {
        // контентные блоки (клубы, правила, списки) догружаются после каркаса — даём им устояться
        await page.waitForTimeout(700);
        let data = await collectTypography(page, { scope: step.scope ?? 'body' });
        let note;
        // На мобильном форма входа — отдельная страница, а не модалка: снимаем весь экран.
        if (!data.ok && step.scope) {
          data = await collectTypography(page, { scope: 'body' });
          note = `контейнер «${step.scope}» не найден, снят весь экран`;
        }
        const screen = data.ok
          ? { id: step.id, label: step.label, surface: surface.id, ticket: surface.ticket, status: 'ok', ...data, notes: note ? [note] : [] }
          : { id: step.id, label: step.label, surface: surface.id, ticket: surface.ticket, status: 'skipped', reason: data.reason };
        own.push(screen);
        shots.push(await shot(page, outDir, `${scenarioId}-${step.id}.png`));
      },
    });

    if (!res.ok) {
      screens.push({ id: surface.id, label: surface.label, surface: surface.id, ticket: surface.ticket, status: 'skipped', reason: res.reason });
      continue;
    }

    // Экран отрисовался, но роль его не видит: раздел закрыт до идентификации и т.п.
    // NBSP внутри текста («Раздел находится в\u00A0разработке») требует нормализации перед сравнением.
    const blocked = surface.blockMarker
      ? await page.evaluate((src) => {
        const text = document.body.innerText.replace(/[\u00A0\u202F]/g, ' ').replace(/\s+/g, ' ');
        return new RegExp(src, 'i').test(text);
      }, surface.blockMarker.source).catch(() => false)
      : false;
    for (const screen of own) {
      if (blocked) screens.push({ ...screen, status: 'blocked', blockedReason: surface.blockReason });
      else screens.push({ ...screen, notes: res.notes });
    }
  }

  const uniqueIndex = new Map();
  for (const screen of screens.filter((s) => s.status === 'ok')) {
    for (const v of screen.violations ?? []) {
      const key = `${v.rule}|${v.snippet}`;
      const entry = uniqueIndex.get(key) || { rule: v.rule, snippet: v.snippet, selector: v.selector, screens: [] };
      if (!entry.screens.includes(screen.id)) entry.screens.push(screen.id);
      uniqueIndex.set(key, entry);
    }
  }
  const unique = [...uniqueIndex.values()];

  // Место, найденное на двух и более экранах, — общий элемент (футер, сайдбар):
  // выносим его отдельной проверкой, чтобы не дублировать в каждом экране.
  const shared = unique.filter((v) => v.screens.length > 1);
  const sharedKeys = new Set(shared.map((v) => `${v.rule}|${v.snippet}`));
  const screensForChecks = screens.map((s) => {
    if (s.status !== 'ok') return s;
    const specific = (s.violations ?? []).filter((v) => !sharedKeys.has(`${v.rule}|${v.snippet}`));
    const counts = {};
    for (const v of specific) counts[v.rule] = (counts[v.rule] || 0) + 1;
    return { ...s, violations: specific, counts, total: specific.length, shared: (s.violations?.length ?? 0) - specific.length };
  });

  checks.push(...typographyChecks({ screens: screensForChecks, unique, shared }));
  // Сетевые 4xx/оборванные картинки к типографике не относятся — следим только за падениями JS.
  checks.push(...runtimeChecks(inst.summary()).filter((c) => c.id === 'runtime.page-errors'));

  const covered = [...new Set(screens.filter((s) => s.status === 'ok').flatMap((s) => s.ticket ?? []))].sort((a, b) => a - b);
  const uncovered = TICKET_ITEMS.filter((n) => !covered.includes(n)).map((n) => ({ n, reason: TICKET_GAPS[n] || 'экран вне сценария' }));

  return {
    state: null,
    authorized: await isAuthorized(page),
    meta: {
      typography: {
        screens: screens.map((s) => ({
          id: s.id, label: s.label, status: s.status, ticket: s.ticket,
          total: s.total ?? 0, nbsp: s.stats?.nbsp ?? 0, reason: s.reason || s.blockedReason || null,
        })),
        violations: unique.slice(0, 200),
        covered,
        total: TICKET_ITEMS.length,
        uncovered,
      },
    },
  };
}

async function runOne(browser, device, scenario, outDir) {
  const dir = path.join(outDir, device.id);
  await fs.mkdir(dir, { recursive: true });

  const ctx = await browser.newContext(contextOptions(device, scenario.auth ? AUTH_STATE_PATH : null));
  const page = await ctx.newPage();
  page.setDefaultTimeout(20_000);
  const inst = attachInstrumentation(page);
  const checks = [];
  const shots = [];
  const started = Date.now();

  try {
    const runner = scenario.kind === 'wheel' ? runWheelScenario
      : scenario.kind === 'typography' ? runTypographyScenario
        : runHomeScenario;
    const out = await runner(page, { device, outDir: dir, checks, shots, inst, scenario, scenarioId: scenario.id });
    if (out.authorized !== undefined) checks.push(sessionCheck({ auth: scenario.auth, actual: out.authorized }));
    return {
      deviceId: device.id,
      deviceLabel: device.label,
      engine: device.engine,
      viewport: device.viewport,
      dpr: device.deviceScaleFactor ?? 1,
      scenarioId: scenario.id,
      scenarioLabel: scenario.label,
      durationMs: Date.now() - started,
      checks,
      shots,
      meta: out.meta,
      status: 'ok',
    };
  } catch (err) {
    shots.push(await shot(page, dir, `${scenario.id}-error.png`).catch(() => ''));
    checks.push(...runtimeChecks(inst.summary()));
    return {
      deviceId: device.id,
      deviceLabel: device.label,
      engine: device.engine,
      viewport: device.viewport,
      dpr: device.deviceScaleFactor ?? 1,
      scenarioId: scenario.id,
      scenarioLabel: scenario.label,
      durationMs: Date.now() - started,
      checks,
      shots,
      status: 'error',
      error: String(err.message || err).slice(0, 500),
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

const stats = (checks) => ({
  bugs: checks.filter((c) => c.severity === 'bug' && !c.ok).length,
  warns: checks.filter((c) => c.severity === 'warn' && !c.ok).length,
  passed: checks.filter((c) => c.ok).length,
});

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const devices = resolveDevices(args);
  const scenarios = resolveScenarios(args);
  const runId = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.join(ARTIFACTS_DIR, runId);
  await fs.mkdir(outDir, { recursive: true });

  console.log(`▸ Прогон ${runId}\n  цель: ${TARGET.baseURL}\n  устройств: ${devices.length}, сценариев: ${scenarios.length}, прогонов: ${devices.length * scenarios.length}`);

  const needsAuth = scenarios.some((s) => s.auth);
  if (needsAuth) {
    console.log('▸ Авторизация тестовым аккаунтом');
    await ensureAuthState((m) => console.log(m));
  }

  const browsers = new Map();
  const results = [];
  try {
    for (const device of devices) {
      if (!browsers.has(device.engine)) {
        browsers.set(device.engine, await ENGINES[device.engine].launch({ headless: true }));
      }
      const browser = browsers.get(device.engine);
      for (const scenario of scenarios) {
        process.stdout.write(`  ${device.label.padEnd(36)} ${scenario.label.padEnd(50)} `);
        const res = await runOne(browser, device, scenario, outDir);
        const s = stats(res.checks);
        console.log(`${res.status === 'error' ? 'ERR' : `${s.bugs ? `bug:${s.bugs}` : 'ok'}${s.warns ? ` warn:${s.warns}` : ''}`} (${(res.durationMs / 1000).toFixed(1)}s)`);
        if (res.error) console.log(`      ! ${res.error.split('\n')[0]}`);
        results.push(res);
      }
    }
  } finally {
    for (const b of browsers.values()) await b.close().catch(() => {});
  }

  const payload = {
    runId,
    target: TARGET,
    startedAt: new Date().toISOString(),
    devices,
    scenarios,
    results,
  };
  await fs.writeFile(path.join(outDir, 'raw.json'), JSON.stringify(payload, null, 2), 'utf8');
  await writeReports({ ...payload, outDir });

  const all = results.flatMap((r) => r.checks);
  const s = stats(all);
  console.log(`\n▸ Готово: ${results.length} прогонов, проверок ${all.length}, bug ${s.bugs}, warn ${s.warns}`);
  console.log(`  отчёт: ${path.join(outDir, 'report.md')}`);
  console.log(`  галерея: ${path.join(outDir, 'index.html')}`);
}

main().catch((err) => {
  console.error('Прогон прерван:', err);
  process.exitCode = 1;
});
