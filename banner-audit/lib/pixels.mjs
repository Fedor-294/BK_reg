/**
 * Читаемость заголовка: текст делается прозрачным, снимается то, что под ним,
 * и по пикселям считается доля светлых участков и «пёстрость» фона.
 */
import { THRESHOLDS } from '../config.mjs';

/**
 * @param {import('playwright').Page} page
 * @param {string} titleSelector
 * @param {{ lightLuma:number }} thresholds
 */
export async function analyzeBackground(page, titleSelector, thresholds = THRESHOLDS) {
  const title = page.locator(titleSelector).first();
  if ((await title.count().catch(() => 0)) === 0) return { ok: false, reason: 'заголовок не найден' };

  const restore = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const previous = el.getAttribute('style');
    el.style.setProperty('color', 'transparent', 'important');
    el.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
    el.style.setProperty('text-shadow', 'none', 'important');
    return previous;
  }, titleSelector);

  let shot;
  try {
    shot = await title.screenshot({ timeout: 15_000, scale: 'css' });
  } catch (err) {
    return { ok: false, reason: `не удалось снять фон: ${String(err.message).slice(0, 80)}` };
  } finally {
    await page.evaluate(({ sel, previous }) => {
      const el = document.querySelector(sel);
      if (!el) return;
      if (previous === null) el.removeAttribute('style');
      else el.setAttribute('style', previous);
    }, { sel: titleSelector, previous: restore });
  }

  const stats = await page.evaluate(async ({ b64, lightLuma }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return null;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, w, h);

    const luma = new Float32Array(w * h);
    let light = 0;
    let sum = 0;
    for (let i = 0, p = 0; p < w * h; i += 4, p++) {
      const l = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 2.55;
      luma[p] = l;
      sum += l;
      if (l > lightLuma) light++;
    }

    // «пёстрость» — средний перепад яркости между соседними по горизонтали пикселями
    let gradient = 0;
    let pairs = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 1; x < w; x++) {
        gradient += Math.abs(luma[y * w + x] - luma[y * w + x - 1]);
        pairs++;
      }
    }

    return {
      width: w,
      height: h,
      lightShare: +((light / (w * h)) * 100).toFixed(1),
      busyness: pairs ? +(gradient / pairs).toFixed(2) : 0,
      meanLuma: +(sum / (w * h)).toFixed(1),
    };
  }, { b64: shot.toString('base64'), lightLuma: thresholds.lightLuma });

  return stats ? { ok: true, ...stats } : { ok: false, reason: 'пустой снимок фона' };
}
