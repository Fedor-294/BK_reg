/**
 * Решение капчи на странице регистрации.
 *
 * Капча рисуется в DOM как SVG, а id капчи живёт во внутреннем состоянии формы:
 * поэтому тест читает именно показанный SVG, распознаёт глифы по шаблонам и
 * вводит код в OTP-поле — id подставит само приложение.
 */
import fs from 'node:fs';

import { CAPTCHA_TEMPLATES_PATH } from './env.js';
import { extractGlyphs } from './captcha-svg.js';
import { classifyInPage } from './captcha-raster.js';

let cached = null;

export function loadTemplates() {
  if (cached) return cached;
  const parsed = JSON.parse(fs.readFileSync(CAPTCHA_TEMPLATES_PATH, 'utf8'));
  if (!Array.isArray(parsed.templates) || parsed.templates.length < 10) {
    throw new Error(
      'Шаблоны капчи не собраны. Запустите: npm run captcha:cluster → разметка → npm run captcha:templates',
    );
  }
  cached = parsed;
  return cached;
}

export async function readCaptchaSvg(page) {
  return page.locator('.captcha-container svg').first()
    .evaluate((element) => element.outerHTML);
}

/** Возвращает { code, details } — code === null, если глиф не опознан. */
export async function solveCaptchaOnPage(page) {
  const templates = loadTemplates();
  const svg = await readCaptchaSvg(page);
  const glyphs = extractGlyphs(svg).map((glyph) => ({ d: glyph.d, box: glyph.box }));

  const result = await page.evaluate(classifyInPage, {
    glyphs,
    templates: templates.templates,
    size: templates.size,
    maxDistance: templates.maxDistance,
  });

  const unknown = result.details
    .map((detail, index) => ({ index, ...detail }))
    .filter((detail) => !detail.digit || detail.distance > templates.maxDistance);

  return { ...result, glyphCount: glyphs.length, unknown };
}
