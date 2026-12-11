/**
 * Растеризация глифов капчи и сравнение по бинарным маскам.
 *
 * Глифы приходят как SVG-path с субпиксельным шумом, поэтому точное сравнение
 * контуров не работает: каждый глиф рисуется в канвас 32×32 (масштаб — по
 * bounding box) и сравнивается с эталонами по доле различающихся пикселей.
 *
 * Экспортируемые функции выполняются В БРАУЗЕРЕ через page.evaluate, поэтому
 * они самодостаточны: без импортов, замыканий и eval (CSP сайта).
 */

export const RASTER_SIZE = 32;

/** Выполняется в браузере: { glyphs, size } → бинарные векторы. */
export async function rasterizeGlyphsInPage({ glyphs, size }) {
  const renderGlyph = (glyph) => {
    const pad = Math.max(glyph.box.width, glyph.box.height) * 0.1;
    const viewBox = [
      glyph.box.minX - pad,
      glyph.box.minY - pad,
      glyph.box.width + pad * 2,
      glyph.box.height + pad * 2,
    ].join(' ');
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="128" height="128" preserveAspectRatio="xMidYMid meet"><path d="${glyph.d}" fill="#000"/></svg>`;

    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const big = document.createElement('canvas');
        big.width = 128;
        big.height = 128;
        const bigCtx = big.getContext('2d');
        bigCtx.fillStyle = '#fff';
        bigCtx.fillRect(0, 0, 128, 128);
        bigCtx.drawImage(image, 0, 0, 128, 128);

        const small = document.createElement('canvas');
        small.width = size;
        small.height = size;
        const ctx = small.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(big, 0, 0, size, size);

        const data = ctx.getImageData(0, 0, size, size).data;
        const vector = new Array(size * size);
        for (let i = 0; i < vector.length; i += 1) vector[i] = data[i * 4] < 128 ? 1 : 0;
        resolve(vector);
      };
      image.onerror = () => reject(new Error('не удалось отрисовать глиф капчи'));
      image.src = `data:image/svg+xml;base64,${btoa(markup)}`;
    });
  };

  const vectors = [];
  for (const glyph of glyphs) vectors.push(await renderGlyph(glyph));
  return vectors;
}

/** Выполняется в браузере: классификация глифов по эталонам. */
export async function classifyInPage({ glyphs, templates, size, maxDistance }) {
  const renderGlyph = (glyph) => {
    const pad = Math.max(glyph.box.width, glyph.box.height) * 0.1;
    const viewBox = [
      glyph.box.minX - pad,
      glyph.box.minY - pad,
      glyph.box.width + pad * 2,
      glyph.box.height + pad * 2,
    ].join(' ');
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="128" height="128" preserveAspectRatio="xMidYMid meet"><path d="${glyph.d}" fill="#000"/></svg>`;

    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const big = document.createElement('canvas');
        big.width = 128;
        big.height = 128;
        const bigCtx = big.getContext('2d');
        bigCtx.fillStyle = '#fff';
        bigCtx.fillRect(0, 0, 128, 128);
        bigCtx.drawImage(image, 0, 0, 128, 128);

        const small = document.createElement('canvas');
        small.width = size;
        small.height = size;
        const ctx = small.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(big, 0, 0, size, size);

        const data = ctx.getImageData(0, 0, size, size).data;
        const vector = new Array(size * size);
        for (let i = 0; i < vector.length; i += 1) vector[i] = data[i * 4] < 128 ? 1 : 0;
        resolve(vector);
      };
      image.onerror = () => reject(new Error('не удалось отрисовать глиф капчи'));
      image.src = `data:image/svg+xml;base64,${btoa(markup)}`;
    });
  };

  const distance = (a, b) => {
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) diff += 1;
    return diff / a.length;
  };

  const digits = [];
  const details = [];
  for (const glyph of glyphs) {
    const vector = await renderGlyph(glyph);
    let best = null;
    for (const template of templates) {
      const d = distance(vector, template.vector);
      if (!best || d < best.distance) best = { digit: template.digit, distance: d };
    }
    details.push(best);
    digits.push(best && best.distance <= maxDistance ? best.digit : null);
  }

  return {
    code: digits.every((digit) => digit != null) ? digits.join('') : null,
    details,
  };
}

/** Выполняется в браузере: жадная кластеризация векторов, центроид — мажоритарный. */
export function clusterVectorsInPage({ vectors, threshold }) {
  const distance = (a, b) => {
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) diff += 1;
    return diff / a.length;
  };

  const groups = [];
  for (const [index, vector] of vectors.entries()) {
    let best = null;
    for (const group of groups) {
      const d = distance(vector, group.centroid);
      if (!best || d < best.distance) best = { group, distance: d };
    }
    if (best && best.distance <= threshold) {
      best.group.members.push(index);
      best.group.vectors.push(vector);
    } else {
      groups.push({ members: [index], vectors: [vector], centroid: vector });
    }
  }

  for (const group of groups) {
    const centroid = new Array(vectors[0].length).fill(0);
    for (const vector of group.vectors) {
      for (let i = 0; i < centroid.length; i += 1) centroid[i] += vector[i];
    }
    for (let i = 0; i < centroid.length; i += 1) {
      centroid[i] = centroid[i] > group.vectors.length / 2 ? 1 : 0;
    }
    group.centroid = centroid;
  }

  return groups.map((group, id) => {
    let maxDistance = 0;
    for (const vector of group.vectors) {
      maxDistance = Math.max(maxDistance, distance(vector, group.centroid));
    }
    let closestOther = 1;
    for (const other of groups) {
      if (other === group) continue;
      closestOther = Math.min(closestOther, distance(group.centroid, other.centroid));
    }
    return {
      id,
      size: group.members.length,
      members: group.members,
      maxDistance,
      closestOther,
      centroid: group.centroid,
    };
  });
}
