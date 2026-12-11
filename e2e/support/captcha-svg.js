/**
 * Разбор SVG-капчи регистрации.
 *
 * Капча приходит как SVG, где каждая цифра — отдельный <path fill="#000">,
 * а поверх идут тонкие линии-помехи (stroke, fill="none"). Модуль достаёт
 * контуры цифр и их bounding box — дальше их сравнивает captcha-raster.js.
 */

const TOKEN_RE = /([MmLlHhVvCcSsQqTtAaZz])|(-?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;

/** Токенизация path: команды + их числовые аргументы. */
function tokenize(d) {
  const segments = [];
  let current = null;
  for (const match of d.matchAll(TOKEN_RE)) {
    if (match[1]) {
      current = { cmd: match[1], nums: [] };
      segments.push(current);
    } else if (current) {
      current.nums.push(Number(match[0]));
    }
  }
  return segments;
}

/** Все точки контура в абсолютных координатах (включая контрольные). */
export function parsePathPoints(d) {
  const points = [];
  let x = 0;
  let y = 0;
  let subX = 0;
  let subY = 0;

  const pushPair = (a, b, rel) => {
    x = rel ? x + a : a;
    y = rel ? y + b : b;
    points.push([x, y]);
  };

  for (const { cmd, nums } of tokenize(d)) {
    const rel = cmd === cmd.toLowerCase();
    const op = cmd.toUpperCase();
    const n = [...nums];

    if (op === 'Z') {
      x = subX;
      y = subY;
      continue;
    }

    if (op === 'H') {
      while (n.length >= 1) {
        x = rel ? x + n.shift() : n.shift();
        points.push([x, y]);
      }
      continue;
    }

    if (op === 'V') {
      while (n.length >= 1) {
        y = rel ? y + n.shift() : n.shift();
        points.push([x, y]);
      }
      continue;
    }

    if (op === 'A') {
      while (n.length >= 7) {
        const values = n.splice(0, 7);
        pushPair(values[5], values[6], rel);
      }
      continue;
    }

    const pairsPerStep = { M: 1, L: 1, T: 1, C: 3, S: 2, Q: 2 }[op] ?? 1;
    let first = true;
    while (n.length >= pairsPerStep * 2) {
      for (let step = 0; step < pairsPerStep; step += 1) {
        const a = n.shift();
        const b = n.shift();
        pushPair(a, b, rel);
      }
      if (op === 'M' && first) {
        subX = x;
        subY = y;
        first = false;
      }
    }
  }

  return points;
}

function bboxOf(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    minX,
    minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  };
}

/**
 * Глифы капчи слева направо.
 * Возвращает [{ d, hash, points, box }].
 */
export function extractGlyphs(svg) {
  const glyphs = [];
  for (const match of String(svg).matchAll(/<path\b([^>]*?)\/?>/g)) {
    const attrs = match[1];
    const fill = (attrs.match(/\bfill="([^"]*)"/) || [])[1] || '';
    if (fill.toLowerCase() !== '#000') continue;
    if (/\bstroke=/.test(attrs)) continue;

    const d = (attrs.match(/\bd="([^"]+)"/) || [])[1];
    if (!d || d.length < 200) continue;

    const points = parsePathPoints(d);
    if (points.length < 4) continue;

    glyphs.push({
      d,
      points: points.length,
      box: bboxOf(points),
    });
  }

  return glyphs.sort((a, b) => a.box.minX - b.box.minX);
}
