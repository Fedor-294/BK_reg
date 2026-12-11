/**
 * Одностраничный HTML-отчёт: сводка, найденные проблемы, матрица проверок,
 * карточки по разрешениям со скриншотами и методика.
 */
import { STATUS_RANK, checkStatus as statusOf, worstStatus } from './checks.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ICON = { pass: '✓', warn: '!', fail: '✕', info: 'i' };
const BADGE = { pass: 'OK', warn: 'Замечание', fail: 'Дефект', info: 'Справка' };

const fmtDate = (date) => {
  const d = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  const t = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(date);
  return `${d} г. в ${t}`;
};

const viewportStatus = worstStatus;

const CSS = `
  :root{
    --bg:#0f1420; --panel:#151c2b; --panel2:#1a2334; --text:#e8edf7; --muted:#93a0b8;
    --line:#26324a; --pass:#35c48b; --warn:#f2b23c; --fail:#f4655f; --info:#5b9cf5; --accent:#78a9ff;
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,Arial,sans-serif}
  .wrap{max-width:1500px;margin:0 auto;padding:40px 28px 72px}
  h1{font-size:30px;line-height:1.2;margin:0 0 8px}
  h2{font-size:21px;margin:44px 0 16px}
  h3{font-size:17px;margin:0}
  p{margin:0}
  a{color:var(--accent)}
  .sub{color:var(--muted);font-size:14px}
  .meta{margin:18px 0 0;display:flex;flex-wrap:wrap;gap:8px 18px;color:var(--muted);font-size:13px}
  .meta b{color:var(--text);font-weight:600}
  .summary{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:26px 0 8px}
  .sum{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
  .sum span{display:block;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
  .sum b{font-size:28px;line-height:1.2}
  .sum.fail b{color:var(--fail)} .sum.warn b{color:var(--warn)} .sum.pass b{color:var(--pass)}
  .defects{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px}
  .defect{background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--warn);border-radius:10px;padding:12px 14px}
  .defect.st-fail{border-left-color:var(--fail)}
  .defect.st-pass{border-left-color:var(--pass)}
  .defect.st-pass .dot{background:rgba(53,196,139,.15);color:var(--pass)}
  .defect-head{display:flex;gap:8px;align-items:center}
  .defect .dot{width:20px;height:20px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;background:rgba(242,178,60,.15);color:var(--warn)}
  .defect.st-fail .dot{background:rgba(244,101,95,.15);color:var(--fail)}
  .defect-vps{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
  .defect-vps span{font-size:12px;color:var(--muted);background:var(--panel2);border:1px solid var(--line);border-radius:6px;padding:2px 7px}
  .legend{display:flex;flex-wrap:wrap;gap:14px;color:var(--muted);font-size:13px;margin:10px 0 0}
  .legend span{display:flex;align-items:center;gap:6px}
  .legend i{width:20px;height:20px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-style:normal;font-size:12px;font-weight:700}
  .matrix-wrap{overflow:auto;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
  table{border-collapse:collapse;width:100%;min-width:900px}
  th,td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:center;font-size:13px}
  th{color:var(--muted);font-weight:500;font-size:12px;white-space:nowrap;background:var(--panel2)}
  th:first-child,td:first-child{text-align:left;position:sticky;left:0;background:var(--panel)}
  th:first-child{background:var(--panel2)}
  td.vp b{display:block;font-size:13px;font-weight:600}
  td.vp span{color:var(--muted);font-size:11px}
  td span{display:inline-flex;width:22px;height:22px;border-radius:50%;align-items:center;justify-content:center;font-weight:700;font-size:12px;background:rgba(255,255,255,.05)}
  .st-pass span,.st-pass.total{color:var(--pass)}
  .st-warn span,.st-warn.total{color:var(--warn)}
  .st-fail span,.st-fail.total{color:var(--fail)}
  .st-info span{color:var(--info)}
  td.st-pass span{background:rgba(53,196,139,.13)} td.st-warn span{background:rgba(242,178,60,.14)} td.st-fail span{background:rgba(244,101,95,.14)}
  td.na{color:#5a6780} td.total{font-weight:700}
  .cards{display:flex;flex-direction:column;gap:18px}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden}
  .card.st-fail{border-color:rgba(244,101,95,.45)} .card.st-warn{border-color:rgba(242,178,60,.35)}
  .card-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid var(--line);background:var(--panel2)}
  .card-head p{color:var(--muted);font-size:12px;margin-top:2px}
  .badge{font-size:12px;padding:3px 10px;border-radius:999px;font-weight:600;white-space:nowrap}
  .badge.st-pass{background:rgba(53,196,139,.14);color:var(--pass)}
  .badge.st-warn{background:rgba(242,178,60,.14);color:var(--warn)}
  .badge.st-fail{background:rgba(244,101,95,.14);color:var(--fail)}
  .badge.st-info{background:rgba(91,156,245,.14);color:var(--info)}
  .card-body{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:20px;padding:18px}
  .shots{display:flex;flex-direction:column;gap:12px;min-width:0}
  figure{margin:0;background:#0b1019;border:1px solid var(--line);border-radius:10px;overflow:hidden;width:fit-content;max-width:100%;align-self:center}
  figure img{display:block;width:auto;max-width:100%;height:auto;max-height:420px;object-fit:contain;object-position:left top;background:#0b1019;margin:0 auto}
  figcaption{font-size:11px;color:var(--muted);padding:6px 10px;border-top:1px solid var(--line)}
  .metrics{display:grid;grid-template-columns:1fr;gap:0;margin:0 0 12px;border-top:1px solid var(--line)}
  .metrics > div{display:flex;justify-content:space-between;gap:14px;padding:6px 0;border-bottom:1px solid var(--line);font-size:13px}
  .metrics dt{color:var(--muted);white-space:nowrap} .metrics dd{margin:0;text-align:right;word-break:break-word}
  .checks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:7px}
  .check{display:flex;gap:9px;align-items:flex-start;background:var(--panel2);border-radius:9px;padding:8px 10px}
  .check .ico{flex:0 0 20px;width:20px;height:20px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;margin-top:1px}
  .check.st-pass .ico{background:rgba(53,196,139,.15);color:var(--pass)}
  .check.st-warn .ico{background:rgba(242,178,60,.16);color:var(--warn)}
  .check.st-fail .ico{background:rgba(244,101,95,.16);color:var(--fail)}
  .check.st-info .ico{background:rgba(91,156,245,.14);color:var(--info)}
  .check b{font-size:13px;font-weight:600}
  .check p{color:var(--muted);font-size:12px;margin-top:2px}
  .err{color:var(--fail);padding:12px 18px}
  .method{color:var(--muted);font-size:13px;max-width:1000px}
  .method ul{margin:8px 0 0;padding-left:20px}
  .method li{margin:3px 0}
  .method code{background:var(--panel2);border:1px solid var(--line);border-radius:4px;padding:0 4px;font-size:12px}
  .foot{margin-top:44px;color:#6d7b93;font-size:12px;border-top:1px solid var(--line);padding-top:14px}
  @media (max-width:1000px){
    .summary{grid-template-columns:repeat(2,1fr)}
    .card-body{grid-template-columns:1fr}
    .wrap{padding:26px 16px 56px}
  }
`;

function figure(shot, alt, caption) {
  if (!shot?.dataUrl) return `<figure><div class="err">скриншот не снят${shot?.error ? `: ${esc(shot.error)}` : ''}</div></figure>`;
  return `<figure><img src="${shot.dataUrl}" alt="${esc(alt)}"><figcaption>${esc(caption)}</figcaption></figure>`;
}

function metricsList(m, background) {
  if (!m) return '';
  const rows = [];
  const scroll = m.doc.overflowX ? ` · скролл ${m.doc.overflowX}px` : ' · скролл 0px';
  rows.push(['Страница', `${m.viewport.w}px${scroll}${m.shell.minWidth ? ` · min-width ${m.shell.minWidth}px` : ''}`]);
  rows.push(['Вариант', m.variant]);
  rows.push(['Карточка', `${Math.round(m.card.w)}×${Math.round(m.card.h)}px, radius ${m.card.radius}`]);
  if (m.title) {
    rows.push(['Заголовок', `${Math.round(m.title.font.size)}px · ${m.title.lines.length} стр. · блок ${Math.round(m.title.box.w)}px (${m.title.blockShare}%)`]);
  }
  if (m.image) {
    rows.push(['Иллюстрация', `${Math.round(m.image.box.w)}×${Math.round(m.image.box.h)}px · ${m.image.fit}`]);
  }
  if (background?.ok) {
    rows.push(['Фон под текстом', `${background.lightShare}% светлых · пёстрость ${background.busyness}`]);
  }
  if (m.title) {
    rows.push(['Строки', m.title.lines.map((l) => `«${l}»`).join(' / ')]);
  }
  return `<dl class="metrics">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}

function checksList(checks) {
  return `<ul class="checks">${checks.map((c) => {
    const s = statusOf(c);
    return `<li class="check st-${s}">
        <span class="ico">${ICON[s]}</span>
        <div><b>${esc(c.title)}</b><p>${esc(c.detail)}</p></div>
      </li>`;
  }).join('')}</ul>`;
}

function summaryBlock(viewports) {
  const counts = { pass: 0, warn: 0, fail: 0 };
  for (const vp of viewports) counts[viewportStatus(vp.checks)]++;
  const total = viewports.length;
  return `<div class="summary">
    <div class="sum pass"><span>Без замечаний</span><b>${counts.pass}</b></div>
    <div class="sum warn"><span>С замечаниями</span><b>${counts.warn}</b></div>
    <div class="sum fail"><span>С дефектами</span><b>${counts.fail}</b></div>
    <div class="sum"><span>Всего</span><b>${total}</b></div>
  </div>
  <div class="legend">
    <span><i class="st-pass">✓</i> соответствует ожидаемому</span>
    <span><i class="st-warn">!</i> замечание, нужна оценка дизайнера</span>
    <span><i class="st-fail">✕</i> дефект вёрстки</span>
    <span><i class="st-info">i</i> справочная метрика</span>
  </div>`;
}

/** Сводка проблем: одна карточка на проверку, внутри — затронутые разрешения. */
function problemsBlock(viewports, columns) {
  const byCheck = new Map();
  for (const vp of viewports) {
    for (const c of vp.checks) {
      const s = statusOf(c);
      if (s !== 'warn' && s !== 'fail') continue;
      const entry = byCheck.get(c.id) || { id: c.id, title: c.title, severity: s, viewports: [], order: columns.findIndex((col) => col.id === c.id) };
      if (STATUS_RANK[s] > STATUS_RANK[entry.severity]) {
        entry.severity = s;
        entry.title = c.title;
      }
      entry.viewports.push(vp.label);
      byCheck.set(c.id, entry);
    }
  }

  const items = [...byCheck.values()].sort((a, b) => STATUS_RANK[b.severity] - STATUS_RANK[a.severity] || a.order - b.order);
  if (!items.length) return '<ul class="defects"><li class="defect st-pass"><div class="defect-head"><span class="dot">✓</span><b>Проблем не найдено</b></div></li></ul>';

  return `<ul class="defects">${items.map((item) => `<li class="defect st-${item.severity}">
        <div class="defect-head"><span class="dot">${ICON[item.severity]}</span><b>${esc(item.title)}</b></div>
        <div class="defect-vps">${item.viewports.map((v) => `<span>${esc(v)}</span>`).join('')}</div>
      </li>`).join('')}</ul>`;
}

function matrixBlock(viewports, columns) {
  const head = `<thead><tr><th>Вьюпорт</th>${columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}<th>Итог</th></tr></thead>`;
  const body = viewports.map((vp) => {
    if (vp.error) {
      return `<tr>
      <td class="vp"><b>${esc(vp.label)}</b><span>${esc(vp.kind)}</span></td>
      <td class="st-fail" colspan="${columns.length + 1}" title="${esc(vp.error)}">прогон не выполнен</td>
    </tr>`;
    }
    const byId = new Map(vp.checks.map((c) => [c.id, c]));
    const cells = columns.map((col) => {
      const c = byId.get(col.id);
      if (!c) return '<td class="na" title="Не применимо">—</td>';
      const s = statusOf(c);
      return `<td class="st-${s}" title="${esc(c.detail)}"><span>${ICON[s]}</span></td>`;
    }).join('');
    const total = viewportStatus(vp.checks);
    return `<tr>
      <td class="vp"><b>${esc(vp.label)}</b><span>${esc(vp.kind)}</span></td>
      ${cells}
      <td class="st-${total} total" title="${esc(BADGE[total])}">${ICON[total]}</td>
    </tr>`;
  }).join('');

  return `<div class="matrix-wrap"><table>${head}<tbody>${body}</tbody></table></div>`;
}

function cardsBlock(viewports) {
  return `<div class="cards">${viewports.map((vp) => {
    if (vp.error) {
      return `<section class="card st-fail" id="vp-${esc(vp.id)}">
      <header class="card-head">
        <div><h3>${esc(vp.label)}</h3><p>${esc(vp.kind)} · ${vp.width}×${vp.height}</p></div>
        <span class="badge st-fail">Не выполнено</span>
      </header>
      <div class="err">${esc(vp.error)}</div>
    </section>`;
    }

    const total = viewportStatus(vp.checks);
    const sectionCaption = vp.metrics?.section
      ? `Блок «Акции» целиком · ${Math.round(vp.metrics.section.w)}×${Math.round(vp.metrics.section.h)}`
      : 'Блок «Акции» целиком';
    const cardCaption = vp.metrics?.card
      ? `Промо-карточка · ${Math.round(vp.metrics.card.w)}×${Math.round(vp.metrics.card.h)}`
      : 'Промо-карточка';
    return `<section class="card st-${total}" id="vp-${esc(vp.id)}">
      <header class="card-head">
        <div><h3>${esc(vp.label)}</h3><p>${esc(vp.kind)} · ${vp.width}×${vp.height}</p></div>
        <span class="badge st-${total}">${BADGE[total]}</span>
      </header>
      <div class="card-body">
        <div class="shots">${figure(vp.shots.section, `Блок Акции ${vp.label}`, sectionCaption)}${figure(vp.shots.card, `Карточка ${vp.label}`, cardCaption)}</div>
        <div class="info">${metricsList(vp.metrics, vp.background)}${checksList(vp.checks)}</div>
      </div>
    </section>`;
  }).join('')}</div>`;
}

const METHOD = `<div class="method">
    <p>Скрипт открывает главную страницу в Chromium на каждом разрешении с реальным User-Agent и touch-эмуляцией для планшетов и смартфонов, закрывает cookie-баннер, дожидается загрузки шрифтов и анимации появления блока, прокручивает блок «Акции» к центру экрана и снимает метрики DOM до пикселя.</p>
    <ul>
      <li><b>Скролл страницы</b> — сравнение <code>document.scrollWidth</code> с шириной экрана; отдельно фиксируется причина (min-width оболочки приложения).</li>
      <li><b>Блок в экране</b> — правый край блока «Акции» не должен выходить за вьюпорт.</li>
      <li><b>Обрезка заголовка</b> — глифы заголовка не должны выходить за карточку с <code>overflow: hidden</code>.</li>
      <li><b>Строки и переносы</b> — посимвольное разбиение заголовка на визуальные строки по координатам глифов, поиск разорванных чисел и слов (в разметке стоит <code>word-break: break-word</code>).</li>
      <li><b>Читаемость</b> — текст заголовка делается прозрачным, снимается слой под ним и считается доля светлых пикселей и «пёстрость» (средний перепад яркости соседних пикселей). Белый текст на светлых деталях иллюстрации читается хуже.</li>
      <li><b>Клик</b> — три точки карточки (20/50/80% ширины) проверяются через <code>elementFromPoint</code>: сверху должна быть ссылка.</li>
      <li><b>Иллюстрация</b> — загрузка (naturalWidth), object-fit/object-position и фактическая область отрисовки с учётом прозрачных полей.</li>
      <li><b>Плейсхолдер</b> — «Следите за обновлениями» не выходит за границы своей карточки.</li>
      <li><b>Шапка</b> — «Акции» и «Посмотреть все» не пересекаются и помещаются в экран.</li>
    </ul>
    <p style="margin-top:10px">Порог «пёстрого фона»: ≥5% светлых пикселей при пёстрости ≥3 либо ≥8% светлых пикселей. Справочные метрики (размер карточки, шрифт, геометрия картинки) не влияют на итоговый статус.</p>
  </div>`;

/**
 * @param {{ viewports: object[], target: object, browser: string, startedAt: Date }} run
 */
export function renderReport(run, columns) {
  const viewports = run.viewports;
  const json = JSON.stringify({
    target: run.target.url,
    startedAt: run.startedAt.toISOString(),
    browser: run.browser,
    viewports: viewports.map((vp) => ({
      id: vp.id, label: vp.label, kind: vp.kind, width: vp.width, height: vp.height,
      status: vp.error ? 'error' : viewportStatus(vp.checks),
      error: vp.error ?? null,
      metrics: vp.metrics ?? null,
      background: vp.background ?? null,
      checks: (vp.checks ?? []).map((c) => ({ id: c.id, title: c.title, status: statusOf(c), detail: c.detail })),
    })),
  }, null, 2);
  const jsonHref = `data:application/json;base64,${Buffer.from(json, 'utf8').toString('base64')}`;

  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Аудит вёрстки баннера «Акции» — ${esc(run.target.host)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
  <h1>Аудит вёрстки баннера «Акции»</h1>
  <p class="sub">Проверка адаптивности промо-карточки «${esc(run.target.cardTitle)}» на популярных разрешениях</p>
  <div class="meta">
    <span>Страница: <a href="${esc(run.target.url)}">${esc(run.target.url)}</a></span>
    <span>Дата: <b>${esc(fmtDate(run.startedAt))}</b></span>
    <span>Вьюпортов: <b>${viewports.length}</b></span>
    <span>Браузер: <b>${esc(run.browser)}</b></span>
    <span>Скрипт: <b>banner-audit/audit.mjs</b></span>
    <span>Файл: <b>автономный, изображения встроены</b></span>
  </div>

  ${summaryBlock(viewports)}

  <h2>Найденные проблемы</h2>
  ${problemsBlock(viewports, columns)}

  <h2>Матрица проверок</h2>
  ${matrixBlock(viewports, columns)}

  <h2>Детали по разрешениям</h2>
  ${cardsBlock(viewports)}

  <h2>Что и как проверялось</h2>
  ${METHOD}

  <div class="foot">Отчёт сгенерирован автоматически. JSON с машинными метриками: <a href="${jsonHref}" download="banner-layout-report.json">banner-layout-report.json</a>. Все изображения и JSON встроены в этот файл — его можно пересылать одним вложением.</div>
</div>
</body>
</html>
`;
}
