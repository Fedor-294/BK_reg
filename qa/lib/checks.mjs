/**
 * Проверки: превращают замеры в результаты с уровнем критичности.
 * severity: bug — ломает функционал/вёрстку, warn — отклонение, info — наблюдение.
 */
import { TYPO_RULE_LABELS } from './typography.mjs';

const r = (id, title, severity, ok, detail = '') => ({ id, title, severity, ok, detail });

const listOr = (arr, map = (x) => x, limit = 4) => arr.slice(0, limit).map(map).join('; ') || '—';

/** Проверки уровня страницы (главная). */
export function pageChecks(state) {
  const out = [];

  out.push(r(
    'page.overflow-x',
    'Нет горизонтального скролла страницы',
    'bug',
    state.horizontalOverflow.excess === 0,
    state.horizontalOverflow.excess === 0
      ? 'scrollWidth == clientWidth'
      : `лишние ${state.horizontalOverflow.excess}px; элементы: ${listOr(state.horizontalOverflow.offenders, (o) => `${o.path} (+${o.excess}px) «${o.text}»`, 5)}`,
  ));

  out.push(r(
    'page.header',
    'Шапка отрисована',
    'bug',
    Boolean(state.landmarks.header && state.landmarks.header.h > 20),
    state.landmarks.header ? `header ${state.landmarks.header.w}×${state.landmarks.header.h} @ y=${state.landmarks.header.y}` : 'шапка не найдена',
  ));

  out.push(r(
    'page.hero',
    'Первый промо-баннер виден',
    'warn',
    Boolean(state.landmarks.hero && state.landmarks.hero.h > 40),
    state.landmarks.hero ? `баннер ${state.landmarks.hero.w}×${state.landmarks.hero.h} @ y=${state.landmarks.hero.y}` : 'баннер не найден',
  ));

  out.push(r(
    'page.footer',
    'Футер присутствует',
    'info',
    Boolean(state.landmarks.footer),
    state.landmarks.footer ? `footer @ y=${state.landmarks.footer.y}` : 'футер не найден в DOM',
  ));

  out.push(r(
    'page.clipped-text',
    'Нет обрезанного текста на странице',
    'warn',
    state.clippedText.length === 0,
    state.clippedText.length ? listOr(state.clippedText, (c) => `${c.path} (${c.scrollW}>${c.clientW})`, 5) : 'обрезаний не найдено',
  ));

  out.push(r(
    'page.images',
    'Все изображения загрузились',
    'warn',
    state.brokenImages.length === 0,
    state.brokenImages.length ? listOr(state.brokenImages, (i) => i.src, 4) : 'битых img нет',
  ));

  out.push(r(
    'page.a11y-button-names',
    'У всех кнопок есть доступное имя',
    'warn',
    state.unnamedButtons.length === 0,
    state.unnamedButtons.length
      ? listOr(state.unnamedButtons, (b) => `${b.testid ? `[${b.testid}] ` : ''}${b.path} (${b.w}×${b.h})`, 4)
      : 'безымянных кнопок нет',
  ));

  return out;
}

/** Проверки консоли/сети по собранной инструментации. */
export function runtimeChecks(summary) {
  const out = [];
  const ownConsoleErrors = summary.consoleErrors
    .filter((m) => !/yandex|google|gstatic|sentry/i.test(m.location || ''))
    // «Failed to load resource» дублирует сетевые проверки http-4xx/5xx — не считаем JS-ошибкой
    .filter((m) => !/Failed to load resource/i.test(m.text));
  const own5xx = summary.ownHttpErrors.filter((e) => e.status >= 500);
  const own4xx = summary.ownHttpErrors.filter((e) => e.status < 500);

  out.push(r(
    'runtime.page-errors',
    'Нет необработанных JS-ошибок',
    'bug',
    summary.pageErrors.length === 0,
    summary.pageErrors.length ? listOr(summary.pageErrors, (e) => e.message, 3) : 'pageerror не зафиксирован',
  ));

  out.push(r(
    'runtime.console-errors',
    'Нет ошибок в консоли (свой домен)',
    'bug',
    ownConsoleErrors.length === 0,
    ownConsoleErrors.length ? listOr(ownConsoleErrors, (m) => `${m.text} @ ${m.location}`, 5) : `${summary.consoleErrors.length} сторонних`,
  ));

  out.push(r(
    'runtime.http-5xx',
    'Нет ответов 5xx от бэкенда',
    'bug',
    own5xx.length === 0,
    own5xx.length ? listOr(own5xx, (e) => `${e.status} ${e.url}`, 5) : '5xx не зафиксировано',
  ));

  out.push(r(
    'runtime.http-4xx',
    'Нет ответов 4xx',
    'warn',
    own4xx.length === 0,
    own4xx.length ? listOr(own4xx, (e) => `${e.status} ${e.url}`, 5) : '4xx не зафиксировано',
  ));

  out.push(r(
    'runtime.failed-requests',
    'Нет оборванных запросов',
    'warn',
    summary.ownFailed.length === 0,
    summary.ownFailed.length ? listOr(summary.ownFailed, (e) => `${e.reason} ${e.url}`, 4) : 'сбоев сети нет',
  ));

  return out;
}

/** Проверки модального окна акции. */
export function modalChecks(state, extra = {}) {
  const out = [];
  const m = state.modal;

  if (!m) {
    return [r('modal.opened', 'Модалка акции открывается', 'bug', false, extra.reason || 'элемент [role="dialog"] не найден')];
  }

  out.push(r('modal.opened', 'Модалка акции открывается', 'bug', true,
    `${m.rect.w}×${m.rect.h} @ (${m.rect.x},${m.rect.y})${m.fillsViewport ? ' — на весь экран' : ''}`));

  out.push(r(
    'modal.in-viewport',
    'Модалка целиком в пределах вьюпорта',
    'bug',
    m.insideViewport,
    m.insideViewport
      ? `правый край ${m.rect.right} ≤ ${state.viewport.w}, низ ${m.rect.bottom} ≤ ${state.viewport.h}`
      : `выходит за экран: right=${m.rect.right}/${state.viewport.w}, bottom=${m.rect.bottom}/${state.viewport.h}`,
  ));

  const ctas = m.ctas?.length ? m.ctas : (m.cta ? [m.cta] : []);
  const usableCta = ctas.find((c) => c.inside && c.hit?.ok && !c.disabled);
  out.push(r(
    'modal.cta-visible',
    'Кнопка действия («Принять участие») видна и кликабельна',
    'bug',
    Boolean(usableCta),
    usableCta
      ? `«${usableCta.label}» ${usableCta.rect.w}×${usableCta.rect.h} @ y=${usableCta.rect.y}`
      : ctas.length
        ? listOr(ctas, (c) => `«${c.label}» ${c.rect.w}×${c.rect.h} @ y=${c.rect.y}; в вьюпорте=${c.inside}; hit=${c.hit?.ok ? 'ok' : `перекрыта: ${c.hit?.by}`}; disabled=${c.disabled}`, 4)
        : 'кнопка не найдена',
  ));

  out.push(r(
    'modal.cta-not-covered',
    'CTA не перекрыт cookie-баннером/оверлеем',
    'bug',
    m.ctaOverlaps.length === 0,
    m.ctaOverlaps.length
      ? listOr(m.ctaOverlaps, (o) => `${o.what}: перекрытие ${o.coverage}% площади кнопки`)
      : 'перекрытий нет',
  ));

  out.push(r(
    'modal.close-reachable',
    'Кнопка закрытия доступна',
    'bug',
    Boolean(m.closeBtn && m.closeBtn.hit && m.closeBtn.hit.ok),
    m.closeBtn ? `«${m.closeBtn.label}» ${m.closeBtn.rect.w}×${m.closeBtn.rect.h} hit=${m.closeBtn.hit?.ok ? 'ok' : m.closeBtn.hit?.by}` : 'кнопка закрытия не найдена',
  ));

  out.push(r(
    'modal.tabs',
    'Табы «Об акции» / «Полные правила» есть',
    'warn',
    m.tabs.length >= 2,
    m.tabs.length ? listOr(m.tabs, (t) => `${t.label}${t.selected ? '*' : ''}`, 4) : 'табы не найдены',
  ));

  const fits = !m.scroller ? true : false;
  out.push(r(
    'modal.content-scrollable',
    'Контент модалки доступен (скролл или полное размещение)',
    'bug',
    Boolean(m.scroller) || fits,
    m.scroller
      ? `скролл-контейнер ${m.scroller.clientHeight}/${m.scroller.scrollHeight}px`
      : 'контент помещается без скролла',
  ));

  out.push(r(
    'modal.clipped-text',
    'Нет обрезанного текста в модалке',
    'warn',
    m.clippedText.length === 0,
    m.clippedText.length ? listOr(m.clippedText, (c) => `${c.path} (${c.scrollW}>${c.clientW}) «${c.text}»`, 4) : 'обрезаний нет',
  ));

  out.push(r(
    'modal.tap-targets',
    'Тап-таргеты ≥ 24px (WCAG 2.5.8)',
    'warn',
    m.smallTargets.length === 0,
    m.smallTargets.length ? listOr(m.smallTargets, (t) => `${t.label || 'без имени'} ${t.w}×${t.h}`, 5) : 'все элементы достаточно крупные',
  ));

  out.push(r(
    'modal.unnamed-buttons',
    'У всех кнопок модалки есть имя',
    'warn',
    m.unnamedButtons === 0,
    `${m.unnamedButtons} безымянных из ${m.buttons.length}`,
  ));

  if (extra.scrollLock) {
    out.push(r(
      'modal.scroll-lock',
      'Фон не прокручивается под модалкой',
      'warn',
      extra.scrollLock.scrollY === 0,
      `после scrollBy(0,800) window.scrollY=${extra.scrollLock.scrollY} (html overflow=${m.docScrollAfterOpen.htmlOverflow}, body overflow=${m.docScrollAfterOpen.bodyOverflow})`,
    ));
  }

  out.push(r(
    'modal.text',
    'Контент акции отрисован',
    'info',
    m.textLength > 200,
    `${m.textLength} символов; ${m.buttons.length} кнопок; CTA-кандидатов: ${m.ctaCandidates}`,
  ));

  return out;
}

/** Проверка cookie-баннера на первом визите (до согласия). */
export function cookieBannerCheck(state) {
  const b = state.cookieBanner;
  if (!b) return r('page.cookie-banner', 'Cookie-баннер на первом визите', 'info', true, 'баннер не показан (согласие уже сохранено)');
  const insideX = b.rect.x >= -1 && b.rect.right <= state.viewport.w + 1;
  const insideY = b.rect.bottom <= state.viewport.h + 1;
  return r(
    'page.cookie-banner',
    'Cookie-баннер в пределах вьюпорта',
    'bug',
    insideX && insideY,
    `${b.rect.w}×${b.rect.h} @ (${b.rect.x},${b.rect.y}); right=${b.rect.right}/${state.viewport.w}, bottom=${b.rect.bottom}/${state.viewport.h}`,
  );
}

/** Проверка CTA после прокрутки контента модалки вниз (sticky-футер). */
export function modalAfterScrollCheck(state) {
  const m = state.modal;
  if (!m) return r('modal.cta-after-scroll', 'CTA после прокрутки контента', 'bug', false, 'модалка отсутствует');
  const ctas = m.ctas?.length ? m.ctas : (m.cta ? [m.cta] : []);
  const usable = ctas.find((c) => c.inside && c.hit?.ok && !c.disabled);
  return r(
    'modal.cta-after-scroll',
    'CTA остаётся доступным после прокрутки контента',
    'bug',
    Boolean(usable),
    usable
      ? `«${usable.label}» @ y=${usable.rect.y}..${usable.rect.bottom} (вьюпорт ${state.viewport.h}px)`
      : ctas.length
        ? listOr(ctas, (c) => `«${c.label}» @ y=${c.rect.y}..${c.rect.bottom} hit=${c.hit?.ok ? 'ok' : `перекрыта: ${c.hit?.by}`}`, 4)
        : 'кнопка не найдена',
  );
}

/** Перекрытие CTA cookie-баннером на первом визите (до согласия). */
export function firstVisitOverlapCheck(state) {
  const m = state?.modal;
  if (!m?.ctaOverlaps?.length) {
    return r('modal.cookie-overlap', 'Cookie-баннер не перекрывает CTA на первом визите', 'warn', true, 'перекрытий нет');
  }
  return r(
    'modal.cookie-overlap',
    'Cookie-баннер не перекрывает CTA на первом визите',
    'bug',
    false,
    listOr(m.ctaOverlaps, (o) => `${o.what}: перекрыто ${o.coverage}% кнопки «${m.cta?.label || '—'}» (баннер выше модалки по z-index)`),
  );
}

/** После закрытия модалки deep-link не должен оставаться в адресе (иначе модалка откроется на F5). */
export function modalUrlCleanupCheck(url) {
  const dirty = /promo-modal=/.test(url);
  return r(
    'modal.url-cleanup',
    'После закрытия модалки URL очищается',
    'warn',
    !dirty,
    dirty ? `остался deep-link: ${url}` : 'параметр promo-modal убран',
  );
}

/** Проверки интеракций (табы, закрытие). */
export function interactionChecks({ tabSwitch, close }) {
  const out = [];
  if (tabSwitch) {
    out.push(r(
      'modal.tab-switch',
      'Переключение на «Полные правила» работает',
      'bug',
      tabSwitch.ok && tabSwitch.hasRulesHeading,
      tabSwitch.ok ? (tabSwitch.hasRulesHeading ? 'правила отрисованы' : 'после клика правила не найдены') : tabSwitch.reason,
    ));
  }
  if (close) {
    out.push(r(
      'modal.close',
      'Модалка закрывается',
      'bug',
      close.ok,
      close.ok ? `закрыта через ${close.method}` : 'после клика/ Esc модалка осталась на экране',
    ));
  }
  return out;
}

/** Проверка состояния сессии под сценарий. */
export function sessionCheck({ auth, actual }) {
  return r(
    'auth.session',
    auth ? 'Пользователь авторизован' : 'Пользователь — гость',
    auth ? 'bug' : 'warn',
    auth ? actual === true : actual === false,
    `/api/session → hasSession=${actual}`,
  );
}

const TYPO_RULE_ORDER = ['hanging-preposition', 'number-unit', 'number-month', 'year-word', 'digit-groups'];

/** Детализация одного экрана: нарушения по правилам + первый пример каждого правила. */
function typoScreenDetail(screen) {
  const total = screen.total ?? 0;
  const head = total ? `нарушений ${total}` : 'нарушений нет';
  const parts = TYPO_RULE_ORDER
    .filter((rule) => screen.counts?.[rule])
    .map((rule) => {
      const sample = (screen.violations ?? []).find((v) => v.rule === rule);
      return `${TYPO_RULE_LABELS[rule]} ×${screen.counts[rule]}${sample ? ` («${sample.snippet}» в ${sample.selector})` : ''}`;
    });
  const ticket = screen.ticket?.length ? `BTNX-1970 п.${screen.ticket.join(', ')}; ` : '';
  const shared = screen.shared ? `; общих ещё ${screen.shared} (повторяются на других экранах)` : '';
  return `${ticket}${head}; NBSP ${screen.stats?.nbsp ?? 0}${parts.length ? ` — ${parts.join('; ')}` : ''}${shared}`.slice(0, 600);
}

/**
 * Проверки типографики: сводка по прогону, общие места (футер/сайдбар)
 * и отдельная проверка на каждый экран.
 * Нарушения — warn: это дефект типографики, а не сломанный функционал.
 */
export function typographyChecks({ screens, unique = [], shared = [] }) {
  const out = [];
  const scanned = screens.filter((s) => s.status === 'ok');
  const blocked = screens.filter((s) => s.status === 'blocked');
  const skipped = screens.filter((s) => s.status === 'skipped');
  const total = scanned.reduce((sum, s) => sum + (s.total ?? 0), 0);
  const nbsp = scanned.reduce((sum, s) => sum + (s.stats?.nbsp ?? 0), 0);
  const byRule = TYPO_RULE_ORDER
    .map((rule) => [rule, unique.filter((v) => v.rule === rule).length])
    .filter(([, n]) => n > 0)
    .map(([rule, n]) => `${TYPO_RULE_LABELS[rule]} ${n}`)
    .join(', ');

  out.push(r(
    'typo.summary',
    'Типографика: сводка по экранам',
    'info',
    true,
    `экранов ${scanned.length}${blocked.length ? `, недоступно ${blocked.length}` : ''}${skipped.length ? `, пропущено ${skipped.length}` : ''}; `
      + `уникальных мест ${unique.length}${shared.length ? ` (из них ${shared.length} общих для нескольких экранов)` : ''}`
      + `${byRule ? ` — ${byRule}` : ''}; неразрывных пробелов в тексте ${nbsp}`,
  ));

  if (shared.length) {
    out.push(r(
      'typo.shared',
      'Типографика — общие места (повторяются на нескольких экранах)',
      'warn',
      false,
      `${shared.length} мест повторяются на нескольких экранах: `
        + shared.slice(0, 3).map((v) => `«${v.snippet}» (${v.screens.length} экр.)`).join('; '),
    ));
  }

  for (const screen of scanned) {
    out.push(r(
      `typo.screen.${screen.id}`,
      `Типографика — ${screen.label}`,
      screen.total ? 'warn' : 'info',
      !screen.total,
      typoScreenDetail(screen),
    ));
  }
  for (const screen of blocked) {
    out.push(r(
      `typo.blocked.${screen.id}`,
      `Типографика — ${screen.label}: экран недоступен`,
      'info',
      true,
      `${screen.blockedReason || 'экран недоступен роли'}${screen.ticket?.length ? `; BTNX-1970 п.${screen.ticket.join(', ')}` : ''}`,
    ));
  }
  for (const screen of skipped) {
    out.push(r(
      `typo.skipped.${screen.id}`,
      `Типографика — ${screen.label}: экран пропущен`,
      'info',
      true,
      `${screen.reason || 'шаг сценария не выполнился'}${screen.ticket?.length ? `; BTNX-1970 п.${screen.ticket.join(', ')}` : ''}`,
    ));
  }

  return out;
}
