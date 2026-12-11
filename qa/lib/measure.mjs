/**
 * Сбор геометрии страницы и модального окна внутри браузера.
 * Все функции выполняются в контексте страницы (page.evaluate) и не зависят от Node.
 */

/** Имена кнопок закрытия/навигации в шапке модалки. */
const CLOSE_NAMES = /^(закрыть|close|×|✕|✖)$/i;
const BACK_NAMES = /^(назад|back)$/i;

/**
 * Полный снимок состояния страницы: viewport, overflow, ориентиры, модалка, cookie-баннер.
 * @returns {Promise<object>}
 */
export async function collectPageState(page) {
  return page.evaluate(({ closeNames, backNames }) => {
    const CLOSE = new RegExp(closeNames, 'i');
    const BACK = new RegExp(backNames, 'i');
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const de = document.documentElement;

    const textOf = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const shortText = (el, n = 60) => textOf(el).slice(0, n);

    const inDoc = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
    };

    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) };
    };

    const cssPath = (el) => {
      if (!el || el.nodeType !== 1) return '?';
      const parts = [];
      let cur = el;
      for (let i = 0; i < 3 && cur && cur.nodeType === 1; i++) {
        let part = cur.tagName.toLowerCase();
        const cls = typeof cur.className === 'string' ? cur.className.trim().split(/\s+/).filter(Boolean) : [];
        if (cls.length) {
          // классы вида "sb:flex" неинформативны для отчёта — берём первые два «смысловых»
          const meaningful = cls.filter((c) => c.length > 3 && !/^(sb:)?(flex|grid|block|hidden|relative|absolute|fixed|static)$/.test(c));
          if (meaningful.length) part += '.' + meaningful.slice(0, 2).join('.');
        }
        if (cur.parentElement) {
          const sameTag = [...cur.parentElement.children].filter((c) => c.tagName === cur.tagName);
          if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
        }
        parts.unshift(part);
        cur = cur.parentElement;
      }
      return parts.join(' > ').slice(0, 140);
    };

    const hitTest = (el) => {
      const r = el.getBoundingClientRect();
      const x = Math.min(Math.max(r.x + r.width / 2, 0), vw - 1);
      const y = Math.min(Math.max(r.y + r.height / 2, 0), vh - 1);
      const top = document.elementFromPoint(x, y);
      if (!top) return { ok: false, by: null };
      const ok = top === el || el.contains(top) || top.contains(el);
      return { ok, by: ok ? null : `${top.tagName.toLowerCase()}.${(typeof top.className === 'string' ? top.className : '').slice(0, 60)} «${shortText(top, 40)}»` };
    };

    const fullyInside = (r) => r.x >= -1 && r.y >= -1 && r.right <= vw + 1 && r.bottom <= vh + 1;

    // --- горизонтальный overflow документа
    const offenders = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!inDoc(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const overRight = r.right - vw;
      const overLeft = -r.left;
      if (overRight > 1 || overLeft > 1) {
        // игнорируем элементы, у которых предок сам обрезает overflow (карусели, слайдеры)
        let p = el.parentElement;
        let clippedByParent = false;
        while (p && p !== document.body) {
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowX === 'auto' || cs.overflowX === 'scroll') { clippedByParent = true; break; }
          p = p.parentElement;
        }
        if (clippedByParent) continue;
        offenders.push({
          path: cssPath(el),
          text: shortText(el, 50),
          rect: rectOf(el),
          excess: Math.round(Math.max(overRight, overLeft)),
        });
        if (offenders.length >= 12) break;
      }
    }

    // --- обрезанный текст
    const clippedText = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!inDoc(el)) continue;
      const box = el.getBoundingClientRect();
      // sr-only и прочие «однопиксельные» элементы скрыты визуально — не считаем обрезкой
      if (box.width <= 2 || box.height <= 2) continue;
      if (el.children.length > 3) continue;
      // проверяем только элементы, которые сами рендерят текст (карусели/треки — не текст)
      const hasOwnText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
      if (!hasOwnText) continue;
      const cs = getComputedStyle(el);
      const hidesX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
      if (!hidesX) continue;
      // ellipsis — штатный трюнкейт, не считаем дефектом вёрстки
      if (cs.textOverflow === 'ellipsis') continue;
      if (el.scrollWidth - el.clientWidth > 2 && el.clientWidth > 0) {
        clippedText.push({ path: cssPath(el), text: shortText(el, 70), scrollW: el.scrollWidth, clientW: el.clientWidth });
        if (clippedText.length >= 10) break;
      }
    }

    // --- битые изображения
    const brokenImages = [];
    for (const img of document.querySelectorAll('img')) {
      if (img.complete && img.naturalWidth === 0 && img.currentSrc) {
        brokenImages.push({ src: img.currentSrc.slice(0, 120), path: cssPath(img) });
        if (brokenImages.length >= 8) break;
      }
    }

    // --- ориентиры
    const firstRect = (sel) => { const el = document.querySelector(sel); return el && inDoc(el) ? rectOf(el) : null; };
    const landmarks = {
      header: firstRect('header, [role="banner"]'),
      nav: firstRect('header nav, [role="banner"] nav, nav'),
      hero: firstRect('main section, [class*="swiper"], [class*="carousel"]'),
      footer: firstRect('footer'),
    };

    // --- фиксированные слои (cookie-баннер и прочие оверлеи)
    const fixedLayers = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!inDoc(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed') continue;
      const r = rectOf(el);
      if (r.w < 40 || r.h < 20) continue;
      fixedLayers.push({ path: cssPath(el), z: cs.zIndex, rect: r, text: shortText(el, 50) });
      if (fixedLayers.length >= 12) break;
    }
    const cookieEl = [...document.querySelectorAll('body *')].find((el) => {
      if (!inDoc(el)) return false;
      if (getComputedStyle(el).position !== 'fixed') return false;
      return /используем файлы cookie/i.test(textOf(el));
    });
    const cookieBanner = cookieEl ? { rect: rectOf(cookieEl), path: cssPath(cookieEl) } : null;

    // --- модальное окно
    const dialog = document.querySelector('[role="dialog"]');
    let modal = null;
    if (dialog) {
      const dRect = rectOf(dialog);
      const buttons = [];
      const ctaCandidates = [];
      for (const el of dialog.querySelectorAll('button, a[href], [role="button"]')) {
        if (!inDoc(el)) continue;
        const label = (el.getAttribute('aria-label') || textOf(el) || '').trim();
        const r = rectOf(el);
        const info = { label: label.slice(0, 40), rect: r, inside: fullyInside(r), hit: hitTest(el), disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true' };
        buttons.push(info);
        if (/принять участие|участвовать|крутить|играть|получить/i.test(label) && r.w > 40) ctaCandidates.push(info);
      }
      const tabs = [...dialog.querySelectorAll('[role="tab"], button')]
        .filter((el) => inDoc(el) && el.closest('[role="tablist"]'))
        .map((el) => ({ label: shortText(el, 30), selected: el.getAttribute('aria-selected') === 'true', rect: rectOf(el) }));

      // скролл-контейнер контента
      let scroller = null;
      for (const el of dialog.querySelectorAll('*')) {
        if (!inDoc(el)) continue;
        const cs = getComputedStyle(el);
        if (!/(auto|scroll)/.test(cs.overflowY)) continue;
        if (el.scrollHeight - el.clientHeight > 4) { scroller = { path: cssPath(el), rect: rectOf(el), scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }; break; }
      }

      const smallTargets = buttons
        .filter((b) => b.rect.w > 0 && (b.rect.h < 24 || b.rect.w < 24))
        .map((b) => ({ label: b.label, w: b.rect.w, h: b.rect.h }));

      const modalClipped = [];
      for (const el of dialog.querySelectorAll('*')) {
        if (!inDoc(el)) continue;
        if (el.children.length > 3) continue;
        const hasOwnText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
        if (!hasOwnText) continue;
        const cs = getComputedStyle(el);
        if (!(cs.overflowX === 'hidden' || cs.overflowX === 'clip')) continue;
        if (cs.textOverflow === 'ellipsis') continue;
        if (el.scrollWidth - el.clientWidth > 2 && el.clientWidth > 0) {
          modalClipped.push({ path: cssPath(el), text: shortText(el, 60), scrollW: el.scrollWidth, clientW: el.clientWidth });
          if (modalClipped.length >= 8) break;
        }
      }

      // приоритет: видимая и кликабельная копия (в модалке бывает sticky-дубль и копия в конце контента)
      const cta = ctaCandidates.find((c) => c.inside && c.hit.ok && !c.disabled)
        || ctaCandidates.find((c) => c.inside)
        || ctaCandidates.find((c) => c.hit.ok)
        || ctaCandidates[0]
        || null;
      const ctaOverlaps = [];
      if (cta && cookieBanner) {
        const a = cta.rect, b = cookieBanner.rect;
        const overlapX = Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x));
        const overlapY = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));
        if (overlapX > 0 && overlapY > 0) ctaOverlaps.push({ what: 'cookie-banner', overlapX, overlapY, coverage: Math.round((overlapX * overlapY) / (a.w * a.h) * 100) });
      }

      const closeBtn = buttons.find((b) => CLOSE.test(b.label));
      const backBtn = buttons.find((b) => BACK.test(b.label));

      modal = {
        rect: dRect,
        insideViewport: fullyInside(dRect),
        fillsViewport: Math.abs(dRect.w - vw) <= 2 && Math.abs(dRect.h - vh) <= 2,
        headerRect: firstDialogRect(dialog, 'header'),
        footerRect: firstDialogRect(dialog, '[class*="bottom"], [class*="footer"], [class*="sticky"]'),
        buttons,
        tabs,
        scroller,
        smallTargets,
        clippedText: modalClipped,
        cta,
        ctas: ctaCandidates,
        ctaCandidates: ctaCandidates.length,
        ctaOverlaps,
        closeBtn: closeBtn || null,
        backBtn: backBtn || null,
        unnamedButtons: buttons.filter((b) => !b.label).length,
        textSample: textOf(dialog).slice(0, 500),
        textLength: textOf(dialog).length,
        docScrollAfterOpen: { scrollY: window.scrollY, bodyOverflow: getComputedStyle(document.body).overflow, htmlOverflow: getComputedStyle(de).overflow },
      };

      function firstDialogRect(root, sel) {
        const el = root.querySelector(sel);
        return el && inDoc(el) ? rectOf(el) : null;
      }
    }

    // --- доступность: кнопки без имени
    const unnamedButtons = [];
    for (const el of document.querySelectorAll('button, [role="button"]')) {
      if (!inDoc(el)) continue;
      const label = (el.getAttribute('aria-label') || el.getAttribute('title') || textOf(el) || '').trim();
      if (!label) {
        const r = rectOf(el);
        unnamedButtons.push({ path: cssPath(el), testid: el.getAttribute('data-testid'), w: r.w, h: r.h });
        if (unnamedButtons.length >= 8) break;
      }
    }

    return {
      viewport: { w: vw, h: vh, dpr: window.devicePixelRatio, scrollbar: window.innerWidth - de.clientWidth },
      doc: {
        scrollWidth: de.scrollWidth,
        clientWidth: de.clientWidth,
        scrollHeight: de.scrollHeight,
        overflowXExcess: Math.max(0, de.scrollWidth - de.clientWidth),
      },
      horizontalOverflow: { excess: Math.max(0, Math.round(de.scrollWidth - de.clientWidth)), offenders },
      clippedText,
      brokenImages,
      landmarks,
      fixedLayers,
      cookieBanner,
      modal,
      unnamedButtons,
      url: location.href,
      title: document.title,
      bodyTextLength: textOf(document.body).length,
    };
  }, { closeNames: CLOSE_NAMES.source, backNames: BACK_NAMES.source });
}

/** Прочитать состояние первого внутреннего скролл-контейнера модалки. */
export async function readModalScroll(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return null;
    for (const el of dialog.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (!/(auto|scroll)/.test(cs.overflowY)) continue;
      if (el.scrollHeight - el.clientHeight > 4) {
        return { top: Math.round(el.scrollTop), max: Math.round(el.scrollHeight - el.clientHeight), method: 'found' };
      }
    }
    return { top: 0, max: 0, method: 'none' };
  });
}

/**
 * Прокрутить контент модалки до конца так, как это делает пользователь (колесо),
 * и дождаться пересчёта sticky-футера.
 */
export async function scrollModalToBottom(page) {
  const center = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return null;
    const r = dialog.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  });
  if (!center) return { ok: false, reason: 'no dialog' };

  let wheelSupported = true;
  try {
    await page.mouse.move(center.x, center.y);
    let prev = await readModalScroll(page);
    for (let i = 0; i < 14; i++) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(120);
      const cur = await readModalScroll(page);
      if (!cur) break;
      if (cur.max === 0) break;
      if (cur.top >= cur.max && prev && cur.top === prev.top) break;
      prev = cur;
    }
  } catch (err) {
    // mobile WebKit не поддерживает mouse.wheel — уходим в программный скролл
    wheelSupported = false;
  }

  let after = await readModalScroll(page);
  const needFallback = !wheelSupported || (after && after.max > 0 && after.top === 0);
  if (needFallback) {
    await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog) return;
      for (const el of dialog.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if (!/(auto|scroll)/.test(cs.overflowY)) continue;
        if (el.scrollHeight - el.clientHeight > 4) { el.scrollTop = el.scrollHeight; break; }
      }
    });
    after = await readModalScroll(page);
  }

  // sticky-футер пересчитывает позицию после скролла — даём ему устояться
  // (при программном скролле пересчёт дольше, чем при колесе)
  await page.waitForTimeout(needFallback ? 2200 : 1200);
  return { ok: true, ...(await readModalScroll(page)), wheelSupported, fellBack: needFallback };
}

/** Прокрутить страницу на заданное число пикселей (проверка scroll-lock под модалкой). */
export async function tryScrollPage(page, deltaY = 800) {
  return page.evaluate((dy) => {
    window.scrollBy(0, dy);
    const de = document.documentElement;
    return { scrollY: Math.round(window.scrollY), bodyScrollTop: Math.round(document.body.scrollTop), docScrollTop: Math.round(de.scrollTop) };
  }, deltaY);
}
