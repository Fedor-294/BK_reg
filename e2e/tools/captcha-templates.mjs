/**
 * Сборка шаблонов капчи из разметки кластеров + проверка на свежих выдачах.
 *
 *   node e2e/tools/captcha-templates.mjs [--verify=12]
 *
 * Читает e2e/.state/captcha-clusters.json и e2e/.state/captcha-labels.json,
 * пишет e2e/support/captcha-templates.json и проверяет, что все глифы свежих
 * капч распознаются (иначе E2E упрётся в лимит попыток капчи).
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { chromium, request } from 'playwright';

import { ACCOUNT_API, CAPTCHA_TEMPLATES_PATH, PROXY, STATE_DIR } from '../support/env.js';
import { extractGlyphs } from '../support/captcha-svg.js';
import { classifyInPage, RASTER_SIZE } from '../support/captcha-raster.js';

const verifyArg = process.argv.find((arg) => arg.startsWith('--verify='));
const VERIFY_COUNT = Number(verifyArg ? verifyArg.split('=')[1] : 12);

/** Максимальная доля различий для принятия цифры: внутри класса ≤0.012, между классами ≥0.073. */
const MAX_DISTANCE = 0.04;

const CLUSTERS_PATH = path.join(STATE_DIR, 'captcha-clusters.json');
const LABELS_PATH = path.join(STATE_DIR, 'captcha-labels.json');

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

async function fetchCaptchaSvgs(count) {
  const api = await request.newContext({
    ignoreHTTPSErrors: true,
    ...(PROXY ? { proxy: { server: PROXY, bypass: '<local>' } } : {}),
  });
  const svgs = [];
  try {
    for (let i = 0; i < count; i += 1) {
      const response = await api.get(`${ACCOUNT_API}/captcha/get`);
      const payload = await response.json();
      svgs.push(payload.data.captcha.data);
    }
  } finally {
    await api.dispose();
  }
  return svgs;
}

async function main() {
  const clusters = await readJson(CLUSTERS_PATH);
  const labels = await readJson(LABELS_PATH);

  const missing = clusters.clusters
    .map((cluster) => cluster.id)
    .filter((id) => labels[String(id)] == null);
  if (missing.length) throw new Error(`Не размечены кластеры: ${missing.join(', ')}`);

  const templates = clusters.clusters.map((cluster) => ({
    digit: String(labels[String(cluster.id)]),
    vector: cluster.centroid,
  }));

  const digits = new Set(templates.map((template) => template.digit));
  if (digits.size !== 10) {
    throw new Error(`Размечено ${digits.size} различных цифр вместо 10: ${[...digits].join('')}`);
  }

  await fs.writeFile(CAPTCHA_TEMPLATES_PATH, JSON.stringify({
    version: 2,
    builtAt: new Date().toISOString(),
    size: RASTER_SIZE,
    maxDistance: MAX_DISTANCE,
    templates,
  }, null, 2), 'utf8');
  console.log(`▸ Шаблоны записаны: ${CAPTCHA_TEMPLATES_PATH} (${templates.length} цифр)`);

  const samples = await fetchCaptchaSvgs(VERIFY_COUNT);
  const browser = await chromium.launch({ headless: true });
  let unknown = 0;
  let solved = 0;
  try {
    const page = await browser.newPage();
    for (const svg of samples) {
      const glyphs = extractGlyphs(svg).map((glyph) => ({ d: glyph.d, box: glyph.box }));
      const result = await page.evaluate(classifyInPage, {
        glyphs,
        templates,
        size: RASTER_SIZE,
        maxDistance: MAX_DISTANCE,
      });
      if (result.code) solved += 1;
      else {
        unknown += 1;
        console.log(`  ! не распознано: ${result.details.map((d) => (d ? `${d.digit}@${d.distance.toFixed(3)}` : 'null')).join(', ')}`);
      }
    }
  } finally {
    await browser.close();
  }

  console.log(`▸ Проверка на ${samples.length} свежих капчах: распознано ${solved}/${samples.length}, провалов ${unknown}`);
  if (unknown > 0) throw new Error('Есть нераспознанные капчи: дополните шаблоны');
  console.log('▸ Точность шаблонов: 100% на выборке');
}

main().catch((error) => {
  console.error('Сборка шаблонов не удалась:', error.message);
  process.exitCode = 1;
});
