/**
 * Сбор капч, растеризация глифов и кластеризация под шаблоны.
 *
 *   node e2e/tools/captcha-cluster.mjs --count=40 [--threshold=0.05] [--reuse]
 *
 * Пишет:
 *   e2e/.state/captcha-clusters.json   — кластеры с центроидами (32×32)
 *   e2e/.state/captcha-reps.png        — эталоны для визуальной разметки
 *   e2e/.state/captcha-samples/*.svg   — исходные капчи
 *
 * Разметка: проставить кластерам цифры в e2e/.state/captcha-labels.json
 * вида { "0": "7", ... } и запустить captcha-templates.mjs.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { chromium, request } from 'playwright';

import { ACCOUNT_API, PROXY, STATE_DIR } from '../support/env.js';
import { extractGlyphs } from '../support/captcha-svg.js';
import { clusterVectorsInPage, RASTER_SIZE, rasterizeGlyphsInPage } from '../support/captcha-raster.js';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const found = args.find((arg) => arg.startsWith(`--${name}=`));
  return found ? found.split('=')[1] : fallback;
};

const COUNT = Number(argValue('count', 40));
const THRESHOLD = Number(argValue('threshold', 0.05));
const REUSE = args.includes('--reuse');

const SAMPLES_DIR = path.join(STATE_DIR, 'captcha-samples');
const CLUSTERS_PATH = path.join(STATE_DIR, 'captcha-clusters.json');
const REPS_PNG = path.join(STATE_DIR, 'captcha-reps.png');

async function fetchCaptchas() {
  const api = await request.newContext({
    ignoreHTTPSErrors: true,
    ...(PROXY ? { proxy: { server: PROXY, bypass: '<local>' } } : {}),
  });
  const captchas = [];
  try {
    for (let i = 0; i < COUNT; i += 1) {
      const response = await api.get(`${ACCOUNT_API}/captcha/get`);
      if (!response.ok()) throw new Error(`captcha/get → ${response.status()}`);
      const payload = await response.json();
      const captcha = payload?.data?.captcha;
      if (!captcha?.data) throw new Error('В ответе captcha/get нет SVG');
      captchas.push({ id: captcha.id, svg: captcha.data });
    }
  } finally {
    await api.dispose();
  }
  return captchas;
}

async function loadSamples() {
  const files = (await fs.readdir(SAMPLES_DIR)).filter((file) => file.endsWith('.svg')).sort();
  const captchas = [];
  for (const file of files) {
    captchas.push({ id: file.replace(/^\d+-|\.svg$/g, ''), svg: await fs.readFile(path.join(SAMPLES_DIR, file), 'utf8') });
  }
  return captchas;
}

function repsHtml(clusters) {
  const cells = clusters.map((cluster) => `
    <figure>
      <canvas data-cluster="${cluster.id}" width="64" height="64"></canvas>
      <figcaption>#${cluster.id} · ${cluster.size}× · max ${cluster.maxDistance.toFixed(3)} · next ${cluster.closestOther.toFixed(3)}</figcaption>
    </figure>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { font: 13px/1.3 system-ui, sans-serif; margin: 16px; background: #fff; }
    .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; }
    figure { margin: 0; padding: 8px; border: 1px solid #ddd; border-radius: 8px; text-align: center; }
    figcaption { margin-top: 6px; color: #555; }
    canvas { width: 96px; height: 96px; image-rendering: pixelated; border: 1px solid #eee; background: #fff; }
  </style></head><body><div class="grid">${cells}</div></body></html>`;
}

async function renderReps(browser, clusters) {
  const page = await browser.newPage({ viewport: { width: 720, height: 900 }, deviceScaleFactor: 2 });
  await page.setContent(repsHtml(clusters), { waitUntil: 'load' });
  await page.evaluate((items) => {
    for (const item of items) {
      const canvas = document.querySelector(`canvas[data-cluster="${item.id}"]`);
      const ctx = canvas.getContext('2d');
      const size = Math.sqrt(item.centroid.length);
      const image = ctx.createImageData(size, size);
      for (let i = 0; i < item.centroid.length; i += 1) {
        const ink = item.centroid[i];
        image.data[i * 4] = ink ? 0 : 255;
        image.data[i * 4 + 1] = ink ? 0 : 255;
        image.data[i * 4 + 2] = ink ? 0 : 255;
        image.data[i * 4 + 3] = 255;
      }
      const offscreen = document.createElement('canvas');
      offscreen.width = size;
      offscreen.height = size;
      offscreen.getContext('2d').putImageData(image, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(offscreen, 0, 0, canvas.width, canvas.height);
    }
  }, clusters);
  await page.screenshot({ path: REPS_PNG, fullPage: true });
  await page.close();
}

async function main() {
  await fs.mkdir(SAMPLES_DIR, { recursive: true });

  let captchas;
  if (REUSE) {
    captchas = await loadSamples();
    console.log(`▸ Использую ${captchas.length} сохранённых капч`);
  } else {
    console.log(`▸ Запрашиваю ${COUNT} капч у ${ACCOUNT_API}`);
    captchas = await fetchCaptchas();
    for (const [index, captcha] of captchas.entries()) {
      await fs.writeFile(
        path.join(SAMPLES_DIR, `${String(index).padStart(3, '0')}-${captcha.id}.svg`),
        captcha.svg,
        'utf8',
      );
    }
  }

  const glyphs = [];
  for (const [captchaIndex, captcha] of captchas.entries()) {
    for (const glyph of extractGlyphs(captcha.svg)) {
      glyphs.push({ d: glyph.d, box: glyph.box, captchaIndex });
    }
  }
  console.log(`▸ Глифов: ${glyphs.length} из ${captchas.length} капч`);

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const vectors = await page.evaluate(rasterizeGlyphsInPage, { glyphs, size: RASTER_SIZE });

    for (const threshold of [0.02, 0.03, 0.04, 0.05, 0.07, 0.1]) {
      const probe = await page.evaluate(clusterVectorsInPage, { vectors, threshold });
      const sizes = probe.map((cluster) => cluster.size).sort((a, b) => b - a);
      console.log(`  threshold ${threshold.toFixed(2)} → кластеров ${probe.length}, размеры [${sizes.join(', ')}]`);
    }

    const clusters = await page.evaluate(clusterVectorsInPage, { vectors, threshold: THRESHOLD });
    clusters.sort((a, b) => b.size - a.size);

    console.log(`\n▸ Итог при threshold ${THRESHOLD}: ${clusters.length} кластеров`);
    for (const cluster of clusters) {
      console.log(`  #${cluster.id}\t${cluster.size}×\tmax ${cluster.maxDistance.toFixed(3)}\tnext ${cluster.closestOther.toFixed(3)}`);
    }

    await fs.writeFile(CLUSTERS_PATH, JSON.stringify({
      threshold: THRESHOLD,
      size: RASTER_SIZE,
      clusters,
    }, null, 2), 'utf8');

    await renderReps(browser, clusters);
  } finally {
    await browser.close();
  }

  console.log(`\n▸ Кластеры: ${CLUSTERS_PATH}`);
  console.log(`▸ Эталоны:  ${REPS_PNG}`);
  console.log('  Сохраните e2e/.state/captcha-labels.json вида { "0": "7", ... } и запустите npm run captcha:templates');
}

main().catch((error) => {
  console.error('Сбор капч не удался:', error.message);
  process.exitCode = 1;
});
