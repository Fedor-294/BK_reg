/**
 * Генерация report.md и index.html по результатам прогона.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const SEVERITY_RANK = { bug: 0, warn: 1, info: 2 };
const SEVERITY_LABEL = { bug: 'BUG', warn: 'WARN', info: 'INFO' };

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mdCell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

const stats = (checks) => ({
  bugs: checks.filter((c) => c.severity === 'bug' && !c.ok).length,
  warns: checks.filter((c) => c.severity === 'warn' && !c.ok).length,
  passed: checks.filter((c) => c.ok).length,
});

/** Сгруппировать проваленные проверки по id. */
function groupIssues(results) {
  const map = new Map();
  for (const res of results) {
    for (const chk of res.checks) {
      if (chk.ok) continue;
      if (chk.severity === 'info') continue;
      const key = chk.id;
      if (!map.has(key)) map.set(key, { id: chk.id, title: chk.title, severity: chk.severity, hits: [] });
      map.get(key).hits.push({ device: res.deviceLabel, engine: res.engine, scenario: res.scenarioLabel, detail: chk.detail, shots: res.shots });
    }
  }
  return [...map.values()].sort((a, b) => (SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]) || (b.hits.length - a.hits.length));
}

async function writeMarkdown({ runId, target, results, devices, scenarios, outDir }) {
  const all = results.flatMap((r) => r.checks);
  const total = stats(all);
  const issues = groupIssues(results);
  const engines = [...new Set(devices.map((d) => d.engine))].join(', ');
  const errors = results.filter((r) => r.status === 'error');

  const lines = [];
  const kinds = new Set(scenarios.map((s) => s.kind));
  const goals = [];
  if (kinds.has('home') || kinds.has('wheel')) goals.push(`главная страница и модальное окно акции «Колесо фрибетов» (\`promo-modal=${target.promoId}\`)`);
  if (kinds.has('typography')) goals.push('обход экранов для проверки типографики (BTNX-1970)');
  lines.push(`# Прогон ${target.baseURL} — ${runId}`);
  lines.push('');
  lines.push(`Цель: ${goals.join('; ')}.`);
  lines.push('Роли: гость и авторизованный пользователь.');
  lines.push('');
  lines.push(`- Движки: ${engines}`);
  lines.push(`- Устройств: ${devices.length} (десктоп + мобильные + планшет)`);
  lines.push(`- Сценариев: ${scenarios.length} → прогонов: ${results.length}`);
  lines.push(`- Проверок: ${all.length}: **bug ${total.bugs}**, warn ${total.warns}, pass ${total.passed}`);
  if (errors.length) lines.push(`- Прогонов с исключением: ${errors.length}`);
  lines.push('');

  // матрица
  lines.push('## Матрица результатов');
  lines.push('');
  lines.push(`| Устройство | Движок | ${scenarios.map((s) => mdCell(s.label)).join(' | ')} |`);
  lines.push(`|---|---|${scenarios.map(() => '---').join('|')}|`);
  for (const d of devices) {
    const cells = scenarios.map((s) => {
      const res = results.find((x) => x.deviceId === d.id && x.scenarioId === s.id);
      if (!res) return '—';
      if (res.status === 'error') return '🛠 ошибка прогона';
      const st = stats(res.checks);
      if (st.bugs) return `❌ bug ${st.bugs}${st.warns ? ` / warn ${st.warns}` : ''}`;
      if (st.warns) return `⚠️ warn ${st.warns}`;
      return `✅ ${st.passed}`;
    });
    lines.push(`| ${mdCell(d.label)} | ${d.engine} | ${cells.join(' | ')} |`);
  }
  lines.push('');

  // проблемы
  lines.push('## Найденные проблемы');
  lines.push('');
  if (!issues.length) {
    lines.push('Проблем уровня bug/warn не найдено.');
    lines.push('');
  } else {
    for (const issue of issues) {
      lines.push(`### [${SEVERITY_LABEL[issue.severity]}] ${issue.title}`);
      lines.push('');
      lines.push(`Проверка: \`${issue.id}\` — воспроизводится на ${issue.hits.length} из ${results.length} прогонов.`);
      lines.push('');
      const shown = issue.hits.slice(0, 6);
      for (const hit of shown) lines.push(`- **${hit.device}** · ${hit.scenario}: ${mdCell(hit.detail)}`);
      if (issue.hits.length > shown.length) lines.push(`- … ещё ${issue.hits.length - shown.length} прогонов`);
      lines.push('');
    }
  }

  // покрытие пунктов BTNX-1970 (только для прогонов типографики)
  const typoRuns = results.filter((r) => r.meta?.typography);
  if (typoRuns.length) {
    const widest = typoRuns.reduce((best, cur) => (cur.meta.typography.covered.length > best.meta.typography.covered.length ? cur : best), typoRuns[0]);
    const t = widest.meta.typography;
    const union = [...new Set(typoRuns.flatMap((r) => r.meta.typography.covered))].sort((a, b) => a - b);
    const uncovered = t.uncovered.filter((u) => !union.includes(u.n));
    const statusLabel = { ok: 'ок', blocked: 'закрыт для роли', skipped: 'пропущен' };
    lines.push('## Покрытие BTNX-1970 «Обработка текстов тайпографом»');
    lines.push('');
    lines.push(`Срез: **${mdCell(widest.deviceLabel)}** · ${mdCell(widest.scenarioLabel)}. Покрыто пунктов: **${union.length} из ${t.total}** (${union.join(', ')}).`);
    lines.push('');
    lines.push('| Экран | Пункты | Статус | NBSP | Нарушений |');
    lines.push('|---|---|---|---|---|');
    for (const s of t.screens) {
      const mark = s.status === 'ok' ? (s.total ? `⚠️ ${s.total}` : '0') : '—';
      lines.push(`| ${mdCell(s.label)} | ${s.ticket?.join(', ') || '—'} | ${statusLabel[s.status] || s.status}${s.reason ? `: ${mdCell(s.reason)}` : ''} | ${s.status === 'ok' ? s.nbsp : '—'} | ${mark} |`);
    }
    lines.push('');
    if (uncovered.length) {
      lines.push('**Не покрыто этим сценарием:**');
      lines.push('');
      for (const u of uncovered) lines.push(`- п.${u.n} — ${mdCell(u.reason)}`);
      lines.push('');
    }
    const uniq = t.violations ?? [];
    if (uniq.length) {
      const ruleLabel = {
        'hanging-preposition': 'предлог/союз', 'number-unit': 'число + единица',
        'number-month': 'число + месяц', 'year-word': 'год + слово', 'digit-groups': 'разряды числа',
      };
      lines.push('### Уникальные места, где типографика не применена');
      lines.push('');
      lines.push('⍽ — уже стоит неразрывный пробел, ␣ — найденный разрыв.');
      lines.push('');
      lines.push('| Правило | Текст | Экраны | Селектор |');
      lines.push('|---|---|---|---|');
      for (const v of uniq.slice(0, 80)) {
        lines.push(`| ${ruleLabel[v.rule] || v.rule} | ${mdCell(v.snippet)} | ${v.screens.join(', ')} | ${mdCell(v.selector)} |`);
      }
      if (uniq.length > 80) lines.push(`| … | ещё ${uniq.length - 80} | | |`);
      lines.push('');
    }
  }

  // детали
  lines.push('## Детали по устройствам');
  lines.push('');
  for (const d of devices) {
    const own = results.filter((r) => r.deviceId === d.id);
    const st = stats(own.flatMap((r) => r.checks));
    lines.push(`<details><summary><b>${mdCell(d.label)}</b> — ${d.engine}, ${d.viewport.width}×${d.viewport.height} @${d.dpr}x · bug ${st.bugs}, warn ${st.warns}</summary>`);
    lines.push('');
    for (const res of own) {
      const rs = stats(res.checks);
      lines.push(`#### ${mdCell(res.scenarioLabel)} — ${rs.bugs ? `❌ bug ${rs.bugs}` : '✅'}${rs.warns ? `, ⚠️ warn ${rs.warns}` : ''} (${(res.durationMs / 1000).toFixed(1)}с)`);
      if (res.error) lines.push(`> ошибка прогона: ${mdCell(res.error.split('\n')[0])}`);
      if (res.meta?.textSample) {
        lines.push('');
        lines.push(`Модалка: ${res.meta.modalRect ? `${res.meta.modalRect.w}×${res.meta.modalRect.h}` : '—'}${res.meta.modalFillsViewport ? ' (на весь экран)' : ''}; CTA: «${mdCell(res.meta.ctaLabel || '—')}»; табы: ${(res.meta.tabs || []).map(mdCell).join(' / ') || '—'}`);
      }
      lines.push('');
      lines.push('| Проверка | Статус | Детали |');
      lines.push('|---|---|---|');
      for (const chk of res.checks) {
        const mark = chk.ok ? '✅' : (chk.severity === 'bug' ? '❌' : chk.severity === 'warn' ? '⚠️' : 'ℹ️');
        lines.push(`| ${mdCell(chk.title)} | ${mark} | ${mdCell(chk.detail)} |`);
      }
      const imgs = res.shots.filter((s) => !s.startsWith('!'));
      if (imgs.length) lines.push(`\nСкриншоты: ${imgs.map((i) => `[${i}](${d.id}/${i})`).join(' · ')}`);
      lines.push('');
    }
    lines.push('</details>');
    lines.push('');
  }

  lines.push('## Методика и ограничения');
  lines.push('');
  lines.push('- Главная открывается напрямую; модалка акции — по deep-link `/?promo-modal=<id>`, который использует баннер «Фрибет до 30000 → Узнать подробнее».');
  lines.push('- Cookie-баннер сначала фиксируется на «первом визите», затем принимается: отдельно проверяется перекрытие CTA.');
  lines.push('- Внутри модалки проверяются табы, внутренний скролл (как колесом, так и фолбэком), sticky-кнопка, hit-test (кто реально получает клик), тап-таргеты, scroll-lock фона и очистка URL после закрытия.');
  lines.push('- iOS-профили прогоняются и в Chromium (эмуляция), и в WebKit; Android — эмуляция Chromium. В mobile WebKit `mouse.wheel` недоступен, поэтому внутренний скролл модалки там выполняется программно с ожиданием пересчёта sticky-футера.');
  lines.push('- Мобильные UA получают мобильный лейаут независимо от ширины, десктопный UA — десктопный. Поэтому 768px на iPad и в узком десктопном окне рендерятся по-разному: это отдельные сценарии матрицы.');
  lines.push('- Кнопки «Принять участие» / «Отказаться от участия» не нажимаются намеренно — чтобы не менять состояние тестового аккаунта в акции; проверяются их видимость, доступность для клика и перекрытия.');
  if (kinds.has('typography')) {
    lines.push('- Типографика проверяется по отрендеренному DOM: ищется обычный пробел там, где типограф обязан поставить неразрывный — после предлогов и союзов из списка, между числом и `%`/`₽`/`руб`, между числом и месяцем, между годом и словом, в разрядах чисел. В отчёте неразрывный пробел показан как ⍽, найденный разрыв — как ␣.');
    lines.push('- Из проверки исключены `<time>`, телефоны и `tel:`/`mailto:`-ссылки, `code`/`pre`, скрытые и `aria-hidden` элементы: по задаче эти места типографом не обрабатываются.');
    lines.push('- Экраны, закрытые до идентификации тестового аккаунта (лояльность, пополнение и выплаты, карты, лимиты), помечаются «закрыт для роли» и в покрытие пунктов задачи не идут.');
  }
  lines.push('- Тестовый аккаунт: +7 988 555 00 25 (телефон вводится 9 цифрами после литеральной «9» маски).');

  await fs.writeFile(path.join(outDir, 'report.md'), lines.join('\n'), 'utf8');
  return issues;
}

async function writeHtml({ runId, target, results, devices, scenarios, outDir, issues }) {
  const all = results.flatMap((r) => r.checks);
  const total = stats(all);

  const deviceBlocks = devices.map((d) => {
    const own = results.filter((r) => r.deviceId === d.id);
    const st = stats(own.flatMap((r) => r.checks));
    const scenarioHtml = own.map((res) => {
      const rs = stats(res.checks);
      const cls = rs.bugs ? 'bad' : rs.warns ? 'warn' : 'good';
      const checksHtml = res.checks.map((c) => {
        const mark = c.ok ? '✅' : (c.severity === 'bug' ? '❌' : c.severity === 'warn' ? '⚠️' : 'ℹ️');
        const rowCls = c.ok ? '' : (c.severity === 'bug' ? 'row-bad' : c.severity === 'warn' ? 'row-warn' : 'row-info');
        return `<tr class="${rowCls}"><td class="mark">${mark}</td><td>${esc(c.title)}<div class="cid">${esc(c.id)}</div></td><td>${esc(c.detail)}</td></tr>`;
      }).join('');
      const imgs = res.shots.filter((s) => !s.startsWith('!'));
      const gallery = imgs.map((i) => `<a href="${d.id}/${i}" target="_blank"><img loading="lazy" src="${d.id}/${i}" alt="${esc(i)}"><span>${esc(i)}</span></a>`).join('');
      return `
      <section class="scenario">
        <h4 class="${cls}">${esc(res.scenarioLabel)} <span class="pill">${rs.bugs ? `bug ${rs.bugs}` : 'без bug'}${rs.warns ? ` · warn ${rs.warns}` : ''} · ${(res.durationMs / 1000).toFixed(1)}s</span></h4>
        ${res.error ? `<p class="err">Ошибка прогона: ${esc(res.error.split('\n')[0])}</p>` : ''}
        ${res.meta?.modalRect ? `<p class="meta">Модалка ${res.meta.modalRect.w}×${res.meta.modalRect.h}${res.meta.modalFillsViewport ? ' (fullscreen)' : ''} · CTA «${esc(res.meta.ctaLabel || '—')}» · табы: ${esc((res.meta.tabs || []).join(' / '))}</p>` : ''}
        <table class="checks"><thead><tr><th></th><th>Проверка</th><th>Детали</th></tr></thead><tbody>${checksHtml}</tbody></table>
        <div class="gallery">${gallery}</div>
      </section>`;
    }).join('');

    return `<details class="device"><summary><b>${esc(d.label)}</b> <span class="sub">${d.engine} · ${d.viewport.width}×${d.viewport.height} @${d.dpr}x</span> <span class="pill ${st.bugs ? 'pill-bad' : st.warns ? 'pill-warn' : 'pill-good'}">bug ${st.bugs} · warn ${st.warns}</span></summary>${scenarioHtml}</details>`;
  }).join('');

  const issueHtml = issues.length
    ? issues.map((i) => {
      const hits = i.hits.slice(0, 8).map((h) => `<li><b>${esc(h.device)}</b> <span class="sub">${esc(h.scenario)}</span><br>${esc(h.detail)}</li>`).join('');
      return `<div class="issue ${i.severity}"><h3><span class="tag">${SEVERITY_LABEL[i.severity]}</span> ${esc(i.title)} <span class="sub">×${i.hits.length}</span></h3><ul>${hits}</ul>${i.hits.length > 8 ? `<p class="sub">… ещё ${i.hits.length - 8}</p>` : ''}</div>`;
    }).join('')
    : '<p>Проблем уровня bug/warn не найдено.</p>';

  const html = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>QA ${esc(target.baseURL)} — ${esc(runId)}</title>
<style>
  :root { color-scheme: light dark; --bg:#0f1115; --fg:#e7e9ee; --muted:#8b93a7; --card:#171a21; --line:#252b36; --bad:#ff5c5c; --warn:#f5a524; --good:#2fbf71; --info:#3b82f6; }
  @media (prefers-color-scheme: light) { :root { --bg:#f6f7f9; --fg:#14171d; --muted:#5b6478; --card:#fff; --line:#e2e6ee; } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:14px/1.5 -apple-system,Segoe UI,Roboto,sans-serif; padding:24px; }
  h1 { font-size:20px; margin:0 0 4px; } h2 { font-size:16px; margin:28px 0 12px; } h3 { font-size:14px; margin:0 0 8px; } h4 { font-size:14px; margin:16px 0 8px; display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  .sub,.cid { color:var(--muted); font-size:12px; font-weight:400; }
  .cid { font-family:ui-monospace,monospace; }
  .sum { display:flex; gap:12px; flex-wrap:wrap; margin:16px 0 8px; }
  .kpi { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:10px 16px; min-width:110px; }
  .kpi b { display:block; font-size:22px; } .kpi.bad b { color:var(--bad); } .kpi.warn b { color:var(--warn); } .kpi.good b { color:var(--good); }
  details.device { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px 16px; margin:10px 0; }
  details.device>summary { cursor:pointer; display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .pill { font-size:11px; border:1px solid var(--line); border-radius:999px; padding:2px 8px; color:var(--muted); font-weight:400; }
  .pill-bad { color:var(--bad); border-color:var(--bad); } .pill-warn { color:var(--warn); border-color:var(--warn); } .pill-good { color:var(--good); border-color:var(--good); }
  .scenario { margin-top:12px; border-top:1px solid var(--line); padding-top:12px; }
  h4.bad { color:var(--bad); } h4.warn { color:var(--warn); } h4.good { color:var(--good); }
  table.checks { width:100%; border-collapse:collapse; font-size:13px; }
  table.checks th { text-align:left; color:var(--muted); font-weight:500; border-bottom:1px solid var(--line); padding:6px 8px; }
  table.checks td { border-bottom:1px solid var(--line); padding:6px 8px; vertical-align:top; }
  td.mark { width:24px; } .row-bad { background:rgba(255,92,92,.08); } .row-warn { background:rgba(245,165,36,.08); }
  .gallery { display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:10px; margin-top:12px; }
  .gallery a { display:block; text-decoration:none; color:var(--muted); font-size:11px; }
  .gallery img { width:100%; height:130px; object-fit:cover; object-position:top; border:1px solid var(--line); border-radius:8px; background:#000; }
  .issue { background:var(--card); border:1px solid var(--line); border-left:4px solid var(--line); border-radius:10px; padding:12px 16px; margin:10px 0; }
  .issue.bug { border-left-color:var(--bad); } .issue.warn { border-left-color:var(--warn); }
  .issue ul { margin:8px 0 0; padding-left:18px; } .issue li { margin-bottom:8px; }
  .tag { font-size:11px; border-radius:6px; padding:1px 6px; background:var(--line); }
  .issue.bug .tag { background:var(--bad); color:#fff; } .issue.warn .tag { background:var(--warn); color:#111; }
  .err { color:var(--bad); } .meta { color:var(--muted); font-size:12px; }
</style></head>
<body>
<h1>QA ${esc(target.baseURL)}</h1>
<p class="sub">${esc(runId)} · модалка «Колесо фрибетов» (\`${esc(target.promoId)}\`) · ${devices.length} устройств × ${scenarios.length} сценариев = ${results.length} прогонов</p>
<div class="sum">
  <div class="kpi good"><b>${results.length}</b>прогонов</div>
  <div class="kpi good"><b>${all.length}</b>проверок</div>
  <div class="kpi bad"><b>${total.bugs}</b>bug</div>
  <div class="kpi warn"><b>${total.warns}</b>warn</div>
  <div class="kpi"><b>${total.passed}</b>pass</div>
</div>
<h2>Проблемы</h2>
${issueHtml}
<h2>Матрица</h2>
${deviceBlocks}
</body></html>`;

  await fs.writeFile(path.join(outDir, 'index.html'), html, 'utf8');
}

export async function writeReports(payload) {
  const issues = await writeMarkdown(payload);
  await writeHtml({ ...payload, issues });
}
