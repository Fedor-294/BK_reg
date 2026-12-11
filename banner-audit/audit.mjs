/**
 * Аудит вёрстки баннера «Акции» на sprtbt.tech.
 *
 * Запуск:
 *   node banner-audit/audit.mjs                    # вся матрица разрешений
 *   node banner-audit/audit.mjs --only=macbook,iphone-13
 *   node banner-audit/audit.mjs --out=artifacts/my-run
 *
 * На выходе — автономный HTML-отчёт со встроенными скриншотами и JSON.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

import { ARTIFACTS_DIR, MATRIX_COLUMNS, NUMBER_PATTERN, SELECTORS, TARGET, THRESHOLDS, VIEWPORTS } from './config.mjs';
import { focusBlock, measureBlock, openPage } from './lib/measure.mjs';
import { analyzeBackground } from './lib/pixels.mjs';
import { buildChecks } from './lib/checks.mjs';
import { renderReport } from './lib/report.mjs';

function parseArgs(argv) {
  const args = { only: null, out: null };
  for (const raw of argv) {
    const [key, value] = raw.replace(/^--/, '').split('=');
    if (key === 'only' && value) args.only = value.split(',').map((s) => s.trim()).filter(Boolean);
    if (key === 'out' && value) args.out = value;
  }
  return args;
}

/** Счётчики JS-ошибок и сетевых сбоев для справочной метрики. */
function attachRuntime(page) {
  const pageErrors = [];
  const failed = [];
  page.on('pageerror', (err) => pageErrors.push(String(err.message || err).slice(0, 200)));
  page.on('requestfailed', (req) => {
    if (failed.length >= 20) return;
    failed.push(`${req.failure()?.errorText || 'failed'} ${req.url().slice(0, 140)}`);
  });
  return { summary: () => ({ pageErrors, failed }) };
}

function contextOptions(viewport) {
  return {
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.dpr ?? 1,
    isMobile: viewport.mobile ?? false,
    hasTouch: viewport.mobile ?? false,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    colorScheme: 'light',
    ignoreHTTPSErrors: true,
    ...(viewport.userAgent ? { userAgent: viewport.userAgent } : {}),
  };
}

/** Скриншот элемента как data URL: в отчёт встраивается как есть. */
async function shotDataUrl(locator) {
  try {
    const buffer = await locator.screenshot({ timeout: 20_000, scale: 'css', type: 'jpeg', quality: 88 });
    return { ok: true, dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}` };
  } catch (err) {
    return { ok: false, error: String(err.message || err).split('\n')[0].slice(0, 140) };
  }
}

async function runViewport(browser, viewport) {
  const context = await browser.newContext(contextOptions(viewport));
  const page = await context.newPage();
  page.setDefaultTimeout(25_000);
  const runtime = attachRuntime(page);

  try {
    await openPage(page);
    await focusBlock(page);

    const metrics = await measureBlock(page, { numberPattern: NUMBER_PATTERN });
    if (!metrics.found) throw new Error('промо-карточка «Акции» не найдена на странице');

    const sectionShot = await shotDataUrl(page.locator(SELECTORS.section).first());
    const cardShot = await shotDataUrl(page.locator(SELECTORS.card).first());
    const background = await analyzeBackground(page, SELECTORS.cardTitle, THRESHOLDS);
    const runtimeSummary = runtime.summary();

    const checks = buildChecks(metrics, { background, runtime: runtimeSummary }, THRESHOLDS);

    return {
      ...viewport,
      status: 'ok',
      metrics,
      background,
      runtime: runtimeSummary,
      checks,
      shots: { section: sectionShot, card: cardShot },
    };
  } catch (err) {
    return {
      ...viewport,
      status: 'error',
      error: String(err.message || err).split('\n')[0].slice(0, 300),
      checks: [],
      shots: {},
    };
  } finally {
    await context.close().catch(() => {});
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const viewports = args.only?.length
    ? VIEWPORTS.filter((v) => args.only.includes(v.id))
    : VIEWPORTS;

  if (!viewports.length) throw new Error(`Не выбрано ни одного вьюпорта. Доступные id: ${VIEWPORTS.map((v) => v.id).join(', ')}`);

  const startedAt = new Date();
  const runId = `banner-${startedAt.toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
  const outDir = args.out || path.join(ARTIFACTS_DIR, runId);
  await fs.mkdir(outDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const browserLabel = `Chromium ${browser.version()}`;

  console.log(`▸ Аудит баннера «${TARGET.cardTitle}»`);
  console.log(`  цель: ${TARGET.url}`);
  console.log(`  вьюпортов: ${viewports.length}`);

  const results = [];
  try {
    for (const viewport of viewports) {
      process.stdout.write(`  ${viewport.label.padEnd(42)} `);
      let result = await runViewport(browser, viewport);
      // одиночный сетевой сбой или медленный бэкенд не должен превращаться в «дефект»
      if (result.status === 'error' && /Timeout|net::|ERR_|ECONN/i.test(result.error)) {
        process.stdout.write('retry → ');
        result = await runViewport(browser, viewport);
      }
      if (result.status === 'error') {
        console.log(`ERR — ${result.error}`);
      } else {
        const bad = result.checks.filter((c) => c.severity !== 'info' && !c.ok);
        const fails = bad.filter((c) => c.severity === 'fail').length;
        const warns = bad.length - fails;
        console.log(fails ? `fail:${fails}${warns ? ` warn:${warns}` : ''}` : warns ? `warn:${warns}` : 'ok');
      }
      results.push(result);
    }

    // второй проход по вьюпортам, которые не открылись из-за сети
    for (let i = 0; i < results.length; i++) {
      if (results[i].status !== 'error') continue;
      console.log(`  ↻ ${results[i].label} — повторный прогон`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
      results[i] = await runViewport(browser, results[i]);
      console.log(`    ${results[i].status === 'error' ? `ERR — ${results[i].error}` : 'ok'}`);
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const run = {
    runId,
    startedAt,
    target: TARGET,
    browser: browserLabel,
    viewports: results,
  };

  const html = renderReport(run, MATRIX_COLUMNS);
  await fs.writeFile(path.join(outDir, 'report.html'), html, 'utf8');
  await fs.writeFile(path.join(outDir, 'raw.json'), JSON.stringify(run, (key, value) => (key === 'dataUrl' ? '[встроено в report.html]' : value), 2), 'utf8');

  const failed = results.filter((r) => r.status === 'error').length;
  const fails = results.flatMap((r) => r.checks ?? []).filter((c) => c.severity === 'fail' && !c.ok).length;
  const warns = results.flatMap((r) => r.checks ?? []).filter((c) => c.severity === 'warn' && !c.ok).length;

  console.log(`\n▸ Готово: ${results.length} вьюпортов, дефектов ${fails}, замечаний ${warns}${failed ? `, прогонов не выполнено ${failed}` : ''}`);
  console.log(`  отчёт: ${path.join(outDir, 'report.html')} (${(html.length / 1e6).toFixed(1)} МБ)`);
}

main().catch((err) => {
  console.error('Аудит прерван:', err);
  process.exitCode = 1;
});
