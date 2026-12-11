/**
 * Превращение замеров в проверки.
 *
 * severity: fail — дефект вёрстки, warn — замечание (нужна оценка дизайнера),
 * info — справочная метрика, которая не влияет на итог.
 */
import { THRESHOLDS } from '../config.mjs';

const round = (n) => Math.round(n);

/** Итоговый статус проверки: info — вне зачёта, иначе pass/fail. */
export function checkStatus(check) {
  if (check.severity === 'info') return 'info';
  return check.ok ? 'pass' : check.severity;
}

const RANK = { pass: 0, info: 0, warn: 1, fail: 2 };
export const STATUS_RANK = RANK;

/** Худший статус из набора проверок. */
export function worstStatus(checks) {
  let worst = 'pass';
  for (const c of checks) {
    const s = checkStatus(c);
    if (RANK[s] > RANK[worst]) worst = s;
  }
  return worst;
}

/**
 * @param {object} m — замер блока (lib/measure.mjs)
 * @param {object} ctx — { background, runtime }
 */
export function buildChecks(m, { background, runtime = { pageErrors: [], failed: [] } } = {}, thresholds = THRESHOLDS) {
  const checks = [];
  const push = (id, title, severity, ok, detail) => checks.push({ id, title, severity, ok, detail });

  const vw = m.viewport.w;

  // 1. горизонтальный скролл страницы
  const overflow = m.doc.overflowX;
  push(
    'scroll',
    'Горизонтальный скролл страницы',
    'warn',
    overflow === 0,
    overflow === 0
      ? 'Горизонтального скролла нет'
      : `Страница шире экрана на ${overflow}px${m.shell.minWidth ? ` — у оболочки приложения min-width: ${m.shell.minWidth}px (поведение всего сайта, не только баннера)` : ''}`,
  );

  // 2. блок целиком в экране
  const section = m.section;
  const exceed = section ? round(section.right - vw) : 0;
  const fits = Boolean(section) && section.right <= vw + 1 && section.x >= -1;
  push(
    'fits',
    'Блок «Акции» целиком в экране',
    'fail',
    fits,
    fits
      ? 'Блок полностью помещается по ширине'
      : `Блок шире экрана на ${exceed}px (${round(section.w)} против ${vw}) — правый край виден только после горизонтальной прокрутки`,
  );

  // 3. обрезка заголовка карточкой
  const title = m.title;
  if (!title) {
    push('clip', 'Заголовок не обрезается карточкой', 'fail', false, 'заголовок (h3) в карточке не найден');
  } else {
    push(
      'clip',
      'Заголовок не обрезается карточкой',
      'fail',
      title.clipped <= 0,
      title.clipped <= 0
        ? 'Заголовок полностью внутри карточки'
        : `текст выходит за правый край карточки на ${title.clipped}px (правый край текста ${title.rightMost}, карточка кончается на ${m.card.right}) — край обрезан`,
    );

    // 4. количество строк
    const n = title.lines.length;
    push(
      'lines',
      'Количество строк заголовка',
      n > 3 ? 'warn' : 'fail',
      n >= 1 && n <= 3,
      `Заголовок занимает ${n} стр.: ${title.lines.map((l) => `«${l}»`).join(' / ')}`,
    );

    // 5. перенос числа
    const number = title.numbers[0];
    push(
      'number',
      number ? `Число «${number.text}» не разрывается переносом` : 'Число в заголовке не разрывается переносом',
      'warn',
      number ? !number.split : true,
      number
        ? (number.split
          ? `Число разорвано переносом строки — сумму сложно прочитать. Нужен неразрывный пробел (30 000) или перенос числа целиком`
          : 'Число не разрывается')
        : 'числа в заголовке нет',
    );

    // 6. разрывы слов
    push(
      'words',
      'Слова не разрываются посередине',
      'warn',
      title.wordBreaks.length === 0,
      title.wordBreaks.length
        ? `перенос внутри слова: ${title.wordBreaks.map((w) => `«…${w.left} / ${w.right}…»`).join(', ')} — сработал word-break: break-word`
        : 'Разрывов слов нет',
    );
  }

  // 7. читаемость заголовка на фоне
  if (!background || !background.ok) {
    push('contrast', 'Читаемость заголовка на фоне', 'info', true, `не измерено: ${background?.reason || 'нет данных'}`);
  } else {
    const busy = (background.lightShare >= thresholds.busyLightShare && background.busyness >= thresholds.busyness)
      || background.lightShare >= thresholds.lightShare;
    push(
      'contrast',
      'Читаемость заголовка на фоне',
      'warn',
      !busy,
      busy
        ? `Под заголовком ${background.lightShare}% светлых пикселей (пёстрость ${background.busyness}) — белый текст ложится на светлые детали иллюстрации`
        : `Фон под заголовком спокойный: светлых пикселей ${background.lightShare}%, пёстрость ${background.busyness}`,
    );
  }

  // 8. пересечение заголовка и иллюстрации (справочно)
  if (title?.bbox && m.image?.loaded) {
    const t = title.bbox;
    const d = m.image.drawn;
    const ix = Math.max(0, Math.min(t.right, d.x + d.w) - Math.max(t.x, d.x));
    const iy = Math.max(0, Math.min(t.bottom, d.y + d.h) - Math.max(t.y, d.y));
    const area = (t.right - t.x) * (t.bottom - t.y);
    const share = area > 0 ? Math.round((ix * iy) / area * 100) : 0;
    push(
      'overlap',
      'Заголовок и иллюстрация',
      'info',
      true,
      `Геометрическое пересечение заголовка с областью картинки: ${share}% (часть иллюстрации прозрачная, итоговая читаемость — в пункте «Читаемость заголовка на фоне»)`,
    );
  }

  // 9. кликабельность карточки
  const misses = m.clickPoints.filter((p) => !p.ok);
  push(
    'click',
    'Клик по баннеру доступен',
    'fail',
    m.clickPoints.every((p) => p.ok),
    misses.length
      ? `в точках ${misses.map((p) => `${p.f}%`).join(', ')} сверху не ссылка, а <${misses[0].hit}> — часть баннера не кликабельна`
      : 'Вся площадь карточки кликабельна (ссылка поверх контента)',
  );

  // 10. иллюстрация
  if (!m.image) {
    push('image', 'Иллюстрация загружена', 'fail', false, 'изображение в карточке не найдено');
  } else {
    push(
      'image',
      'Иллюстрация загружена',
      'fail',
      m.image.loaded,
      m.image.loaded
        ? `Загружена, натуральный размер ${m.image.naturalWidth}×${m.image.naturalHeight}`
        : 'битая картинка: naturalWidth = 0',
    );
  }

  // 11. плейсхолдер «Следите за обновлениями»
  if (!m.placeholder) {
    push('placeholder', 'Плейсхолдер «Следите за обновлениями»', 'info', true, 'не применимо: в этой раскладке плейсхолдера нет');
  } else {
    const ok = m.placeholder.textInside;
    push(
      'placeholder',
      'Плейсхолдер «Следите за обновлениями»',
      'warn',
      ok,
      ok ? 'Текст плейсхолдера в границах карточки' : 'текст плейсхолдера выходит за границы своей карточки',
    );
  }

  // 12. шапка блока
  if (!m.lead) {
    push('lead', 'Шапка «Акции / Посмотреть все»', 'warn', false, 'шапка блока не найдена');
  } else {
    const ok = m.lead.inside && m.lead.overlap === 0;
    push(
      'lead',
      'Шапка «Акции / Посмотреть все»',
      'warn',
      ok,
      ok
        ? 'Элементы не пересекаются и помещаются в блок'
        : [
          m.lead.inside ? null : 'шапка выходит за границы блока',
          m.lead.overlap ? `«${m.lead.text}» и «${m.lead.moreText}» пересекаются на ${m.lead.overlap}px²` : null,
        ].filter(Boolean).join('; '),
    );
  }

  // 13–15. справочные метрики
  push(
    'size',
    'Размер карточки',
    'info',
    true,
    `${round(m.card.w)}×${round(m.card.h)} px, радиус ${m.card.radius}; вариант разметки: ${m.variant}`,
  );

  if (title) {
    const lines = title.lines.length;
    push(
      'font',
      'Шрифт заголовка',
      'info',
      true,
      `${round(title.font.size)}px / line-height ${round(title.font.lineHeight)}px, ширина текстового блока ${round(title.box.w)}px (${title.blockShare}% карточки)`,
    );
  }

  if (m.image) {
    push(
      'image-geometry',
      'Геометрия иллюстрации',
      'info',
      true,
      `object-fit: ${m.image.fit}, object-position: ${m.image.position}, natural ${m.image.naturalWidth}×${m.image.naturalHeight}, контейнер ${round(m.image.box.w)}×${round(m.image.box.h)} px`,
    );
  }

  // 16. ошибки загрузки страницы
  push(
    'runtime',
    'Ошибки загрузки страницы',
    'info',
    true,
    `${runtime.pageErrors.length} JS-ошибок, ${runtime.failed.length} неудачных запросов`,
  );

  return checks;
}
