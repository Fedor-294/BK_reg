/**
 * Открытие страницы, прокрутка к блоку «Акции» и замер геометрии баннера.
 * Всё, что зависит от страницы, выполняется через page.evaluate.
 */
import { SELECTORS, TARGET, TIMEOUTS } from '../config.mjs';

/** Закрыть cookie-баннер, если он показан: он висит поверх блока и попадёт в кадр. */
async function acceptCookies(page) {
  const btn = page.getByRole('button', { name: /^\s*Принять\s*$/ }).first();
  if ((await btn.count().catch(() => 0)) === 0) return false;
  if (!(await btn.isVisible().catch(() => false))) return false;
  await btn.click({ timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(500);
  return true;
}

/** Открыть главную, дождаться карточки акции и загрузки шрифтов. */
export async function openPage(page) {
  await page.goto(TARGET.url, { waitUntil: 'domcontentloaded', timeout: TIMEOUTS.navigation });
  await page.waitForFunction(
    (sel) => Boolean(document.querySelector(sel)),
    SELECTORS.card,
    { timeout: TIMEOUTS.appReady, polling: 200 },
  );
  // шрифт заголовка — display-начертание, без него метрики строк «плывут»
  await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {});
  await acceptCookies(page);
  await page.waitForTimeout(TIMEOUTS.settle);
}

/**
 * Прокрутить блок к центру экрана и дождаться анимации входа:
 * секция появляется с opacity 0 → 1 и translateY(50px), снимать раньше нельзя.
 */
export async function focusBlock(page, cardSelector = SELECTORS.card) {
  const center = (sel) => {
    const card = document.querySelector(sel);
    if (card) card.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  };

  await page.evaluate(center, cardSelector);
  await page.waitForFunction(
    (sel) => {
      const card = document.querySelector(sel);
      const section = card && card.closest('article');
      return Boolean(section) && Number(getComputedStyle(section).opacity) > 0.99;
    },
    cardSelector,
    { timeout: TIMEOUTS.animation, polling: 200 },
  ).catch(() => {});
  await page.waitForTimeout(400);
  // повторно: подгрузка картинки и шрифта могла сдвинуть поток
  await page.evaluate(center, cardSelector);
  await page.waitForTimeout(250);
}

/** Снимок состояния страницы и баннера в текущей прокрутке. */
export async function measureBlock(page, { numberPattern }) {
  return page.evaluate(({ numberPattern, selectors }) => {
    const card = document.querySelector(selectors.card);
    if (!card) return { found: false };

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const de = document.documentElement;

    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const rnd = (b) => (b ? {
      x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h),
      right: Math.round(b.right), bottom: Math.round(b.bottom),
    } : null);
    const textOf = (el) => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
    const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x))
      * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));

    /** Разбиение текста заголовка на визуальные строки по глифам. */
    const splitLines = (root) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const chars = [];
      let node;
      while ((node = walker.nextNode())) {
        const t = node.textContent;
        for (let i = 0; i < t.length; i++) {
          const ch = t[i];
          let r = null;
          if (!/\s/.test(ch)) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const g = range.getBoundingClientRect();
            if (g.width > 0 || g.height > 0) r = g;
          }
          chars.push({ ch, r });
        }
      }
      const flat = chars.map((c) => c.ch).join('');

      const lines = [];
      chars.forEach((c, i) => {
        if (!c.r) return;
        const h = c.r.height;
        let line = lines.find((l) => Math.abs(l.top - c.r.top) < Math.max(4, h * 0.5));
        if (!line) {
          line = { top: c.r.top, left: Infinity, right: -Infinity, bottom: -Infinity, indices: [] };
          lines.push(line);
        }
        line.indices.push(i);
        line.left = Math.min(line.left, c.r.left);
        line.right = Math.max(line.right, c.r.right);
        line.bottom = Math.max(line.bottom, c.r.bottom);
      });
      lines.sort((a, b) => a.top - b.top);

      const lineOf = new Map();
      lines.forEach((l, li) => l.indices.forEach((i) => lineOf.set(i, li)));

      return {
        flat,
        lines: lines.map((l) => {
          const first = l.indices[0];
          const last = l.indices[l.indices.length - 1];
          return {
            text: flat.slice(first, last + 1).replace(/\s+/g, ' ').trim(),
            first, last,
            left: Math.round(l.left), right: Math.round(l.right),
            top: Math.round(l.top), bottom: Math.round(l.bottom),
          };
        }),
        lineOf,
      };
    };

    const title = card.querySelector('h3');
    let titleInfo = null;
    if (title) {
      const cs = getComputedStyle(title);
      const tBox = box(title);
      const { flat, lines, lineOf } = splitLines(title);

      // обрезка: любой глиф за пределами карточки (у неё overflow: hidden)
      const cardBox = box(card);
      let clipped = 0;
      let rightMost = 0;
      for (const line of lines) {
        clipped += Math.max(0, Math.round(line.right - cardBox.right));
        rightMost = Math.max(rightMost, Math.round(line.right));
      }

      // перенос числа
      const numbers = [];
      const re = new RegExp(numberPattern, 'g');
      let match;
      while ((match = re.exec(flat)) !== null) {
        const digits = [];
        for (let i = 0; i < match[0].length; i++) {
          if (/\d/.test(match[0][i])) digits.push(match.index + i);
        }
        const lineSet = new Set(digits.map((i) => lineOf.get(i)).filter((v) => v !== undefined));
        numbers.push({ text: match[0].replace(/\s+/g, ' ').trim(), split: lineSet.size > 1 });
      }

      // разрыв слова посередине (разрыв числа — отдельная проверка)
      const wordBreaks = [];
      for (let i = 0; i < lines.length - 1; i++) {
        const a = lines[i];
        const b = lines[i + 1];
        const gap = flat.slice(a.last + 1, b.first);
        if (/\s/.test(gap)) continue;
        const left = flat[a.last];
        const right = flat[b.first];
        if (!left || !right || /\d/.test(left) && /\d/.test(right)) continue;
        wordBreaks.push({ left, right, at: `${left}|${right}` });
      }

      const bbox = lines.reduce((acc, l) => ({
        x: Math.min(acc.x, l.left), y: Math.min(acc.y, l.top),
        right: Math.max(acc.right, l.right), bottom: Math.max(acc.bottom, l.bottom),
      }), { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity });

      titleInfo = {
        text: textOf(title),
        font: { size: parseFloat(cs.fontSize), lineHeight: parseFloat(cs.lineHeight), weight: cs.fontWeight, family: cs.fontFamily.split(',')[0].replace(/["']/g, '') },
        box: rnd(tBox),
        lines: lines.map((l) => l.text),
        lineRects: lines.map((l) => ({ text: l.text, right: l.right, top: l.top, bottom: l.bottom })),
        bbox: Number.isFinite(bbox.x) ? { x: Math.round(bbox.x), y: Math.round(bbox.y), right: Math.round(bbox.right), bottom: Math.round(bbox.bottom) } : null,
        numbers,
        wordBreaks,
        clipped,
        rightMost,
        blockShare: Math.round((tBox.w / cardBox.w) * 100),
      };
    }

    // иллюстрация: фактическая область отрисовки при object-fit: contain
    const img = card.querySelector('img');
    let imageInfo = null;
    if (img) {
      const cs = getComputedStyle(img);
      const ib = box(img);
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      const scale = nw && nh ? Math.min(ib.w / nw, ib.h / nh) : 0;
      const drawW = nw * scale;
      const drawH = nh * scale;
      const pos = cs.objectPosition;
      const drawX = /right/.test(pos) ? ib.right - drawW : /left/.test(pos) ? ib.x : ib.x + (ib.w - drawW) / 2;
      const drawY = /bottom/.test(pos) ? ib.bottom - drawH : /top/.test(pos) ? ib.y : ib.y + (ib.h - drawH) / 2;
      imageInfo = {
        loaded: img.complete && nw > 0,
        naturalWidth: nw,
        naturalHeight: nh,
        fit: cs.objectFit,
        position: pos,
        box: rnd(ib),
        container: img.parentElement ? { ...rnd(box(img.parentElement)), overflow: getComputedStyle(img.parentElement).overflow } : null,
        drawn: { x: Math.round(drawX), y: Math.round(drawY), w: Math.round(drawW), h: Math.round(drawH) },
      };
    }

    // кликабельность: три точки по ширине карточки
    const link = card.querySelector(':scope > a') || card.closest('a');
    const cardBox = box(card);
    const clickPoints = [0.2, 0.5, 0.8].map((f) => {
      const x = cardBox.x + cardBox.w * f;
      const y = cardBox.y + cardBox.h / 2;
      const top = document.elementFromPoint(x, y);
      const ok = Boolean(top && link && (top === link || link.contains(top) || (top.contains && top.contains(link))));
      return { f: Math.round(f * 100), ok, hit: top ? top.tagName.toLowerCase() : null };
    });

    // плейсхолдер «Следите за обновлениями»
    const ph = document.querySelector(selectors.placeholder);
    let placeholder = null;
    if (ph) {
      const pBox = box(ph);
      const inner = ph.firstElementChild ? box(ph.firstElementChild) : null;
      placeholder = {
        present: true,
        text: textOf(ph).slice(0, 80),
        rect: rnd(pBox),
        inside: pBox.x >= -1 && pBox.right <= vw + 1,
        textInside: !inner || (inner.x >= pBox.x - 1 && inner.right <= pBox.right + 1 && inner.bottom <= pBox.bottom + 1),
      };
    }

    // шапка блока: «Акции» и «Посмотреть все»
    const section = card.closest('article');
    const lead = section ? section.querySelector('[data-slot="lead"]') : null;
    const leadTitle = lead ? lead.querySelector('[data-slot="subtitles"]') : null;
    const moreLink = lead ? lead.querySelector('[data-slot="moreLink"]') : null;
    let leadInfo = null;
    if (lead && leadTitle) {
      const lb = box(lead);
      const sb = section ? box(section) : lb;
      const tb = box(leadTitle);
      const mb = moreLink ? box(moreLink) : null;
      // шапка живёт внутри блока: её ширина не должна зависеть от оболочки приложения
      const withinBlock = (b) => b.x >= sb.x - 1 && b.right <= sb.right + 1;
      leadInfo = {
        text: textOf(leadTitle),
        moreText: moreLink ? textOf(moreLink) : null,
        rect: rnd(lb),
        titleRect: rnd(tb),
        moreRect: rnd(mb),
        overlap: mb ? Math.round(overlap(tb, mb)) : 0,
        inside: withinBlock(tb) && (!mb || withinBlock(mb)),
      };
    }

    // вариант разметки: десктопная сетка на три колонки или мобильная карусель
    const boundary = document.querySelector(selectors.boundary);
    const boundaryHost = boundary ? boundary.firstElementChild : null;
    const variant = boundaryHost && /grid-cols-3/.test(boundaryHost.className || '') ? 'сетка 3 колонки' : 'карусель';

    // min-width оболочки приложения — причина горизонтального скролла на узких окнах
    let shellMinWidth = 0;
    for (let el = card.parentElement; el && el !== de; el = el.parentElement) {
      const mw = parseFloat(getComputedStyle(el).minWidth);
      if (Number.isFinite(mw) && mw > shellMinWidth) shellMinWidth = mw;
    }

    return {
      found: true,
      viewport: { w: vw, h: vh, dpr: window.devicePixelRatio },
      doc: {
        scrollWidth: de.scrollWidth,
        clientWidth: de.clientWidth,
        overflowX: Math.max(0, Math.round(Math.max(de.scrollWidth, document.body.scrollWidth) - de.clientWidth)),
      },
      shell: { minWidth: Math.round(shellMinWidth) },
      section: section ? rnd(box(section)) : null,
      card: { ...rnd(cardBox), radius: getComputedStyle(card).borderRadius, background: getComputedStyle(card).backgroundImage.slice(0, 120) },
      variant,
      title: titleInfo,
      image: imageInfo,
      link: link ? { href: link.getAttribute('href'), rect: rnd(box(link)) } : null,
      clickPoints,
      placeholder,
      lead: leadInfo,
    };
  }, { numberPattern, selectors: SELECTORS });
}
