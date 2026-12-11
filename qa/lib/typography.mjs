/**
 * Типографика: сбор текста экрана и поиск мест, где правила не применены.
 *
 * Проверяются правила, заложенные в <Typography /> / typografText:
 *   1. неразрывный пробел после предлога или союза («от», «в», «и», «для»…);
 *   2. неразрывный пробел между числом и единицей («5 %», «30000 ₽», «1000 руб»);
 *   3. число + название месяца («06 апреля»);
 *   4. год + слово («2009 года») и разряды числа («100 000»).
 *
 * Список коротких слов сверен с фактическим поведением сайта: NBSP после них
 * уже стоит в типографированных блоках («в», «и», «на», «для», «что», «или»,
 * «вы», «мне», «том», «уже», «есть» и т.д.), значит их отсутствие — отклонение.
 *
 * Текст собирается в два прохода: листовые текстовые узлы (точный селектор)
 * и инлайн-контейнеры со спанами — внутри `Typography` разметка часто разбита
 * на спаны, и пробел между ними не виден при обходе одних текстовых узлов.
 */

/** Предлоги, союзы и короткие слова, после которых типограф ставит NBSP. */
export const RU_SHORT_WORDS = [
  'в', 'во', 'на', 'с', 'со', 'к', 'ко', 'о', 'об', 'обо', 'по', 'из', 'изо',
  'от', 'ото', 'до', 'за', 'над', 'под', 'при', 'про', 'для', 'без', 'безо',
  'через', 'между', 'у', 'и', 'а', 'но', 'или', 'либо', 'что', 'как', 'не',
  'ни', 'же', 'ли', 'то', 'да', 'их', 'её', 'его', 'вы', 'мы', 'мне', 'том',
  'уже', 'есть',
];

/** Названия месяцев в родительном падеже — «06 апреля» не должно разрываться. */
export const RU_MONTHS = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

/** Подписи правил для отчёта. */
export const TYPO_RULE_LABELS = {
  'hanging-preposition': 'висячий предлог/союз',
  'number-unit': 'число + единица',
  'number-month': 'число + месяц',
  'year-word': 'год + слово',
  'digit-groups': 'разряды числа',
};

/**
 * Снять срез типографики с экрана.
 * @param {import('playwright').Page} page
 * @param {{ scope?: string, maxViolations?: number }} options
 * @returns {Promise<object>}
 */
export async function collectTypography(page, { scope = 'body', maxViolations = 300 } = {}) {
  return page.evaluate(({ scopeSelector, shortWords, months, maxItems }) => {
    const INLINE_TAGS = new Set(['SPAN', 'B', 'STRONG', 'EM', 'I', 'U', 'SMALL', 'SUP', 'SUB']);
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'SELECT', 'OPTION', 'CODE', 'PRE', 'KBD', 'SAMP', 'SVG']);
    // Дата в <time> по задаче типографом не обрабатывается — не считаем нарушением.
    const SKIP_CLOSEST = 'time, [data-typograf-ignore], [aria-hidden="true"], a[href^="tel:"], a[href^="mailto:"]';
    const PHONE_LIKE = /(\+7|8)[\s\u00A0\u202F]*\(?\d{3}\)?[\s\-\u00A0\u202F]*\d{3}/;

    const root = document.querySelector(scopeSelector);
    if (!root) return { ok: false, reason: `контейнер «${scopeSelector}» не найден` };

    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0.5 && r.height > 0.5 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
    };

    const shortPath = (el) => {
      const parts = [];
      let cur = el;
      for (let i = 0; i < 2 && cur && cur.nodeType === 1; i++) {
        let part = cur.tagName.toLowerCase();
        const testid = cur.getAttribute('data-testid');
        if (testid) {
          part += `[data-testid="${testid}"]`;
        } else if (typeof cur.className === 'string') {
          const cls = cur.className.split(/\s+/).filter((c) => c.length > 2 && !c.includes(':')).slice(0, 2);
          if (cls.length) part += `.${cls.join('.')}`;
        }
        parts.unshift(part);
        cur = cur.parentElement;
      }
      return parts.join(' > ').slice(0, 110);
    };

    /** Сниппет вокруг найденного места: NBSP показан как ⍽, найденный разрыв — как ␣. */
    const snippetOf = (text, spaceIndex) => {
      const from = Math.max(0, spaceIndex - 26);
      const to = Math.min(text.length, spaceIndex + 28);
      const slice = text.slice(from, to)
        .replace(/[\u00A0\u202F\u2007\u2060\uFEFF]/g, '⍽')
        .replace(/ /g, (ch, offset) => (from + offset === spaceIndex ? '␣' : ch))
        .replace(/\s+/g, ' ');
      return `${from > 0 ? '…' : ''}${slice.trim()}${to < text.length ? '…' : ''}`;
    };

    const rules = [
      {
        id: 'hanging-preposition',
        re: /(^|[\s(«"„'])([А-Яа-яЁё]{1,3}) (?=[А-Яа-яЁё0-9«"„(])/g,
        accept: (m) => shortWords.includes(m[2].toLowerCase()),
      },
      { id: 'number-unit', re: /(\d) (?=(%|₽|руб))/g },
      { id: 'number-month', re: new RegExp(`(\\d{1,2}) (?=(${months.join('|')}))`, 'gi') },
      { id: 'year-word', re: /(\d{4}) (?=(года|году|год))/gi },
      { id: 'digit-groups', re: /(\d) (?=\d{3}(?!\d))/g, accept: (_m, text) => !/^[\s+()\d-]+$/.test(text) && !PHONE_LIKE.test(text) },
    ];

    const seen = new Set();
    const violations = [];
    const counts = {};
    const atCap = () => violations.length >= maxItems;
    let nodes = 0;
    let chars = 0;
    let nbsp = 0;
    let narrowNbsp = 0;

    const record = (ruleId, snippet, selector) => {
      const key = `${ruleId}|${snippet}`;
      if (seen.has(key)) return;
      seen.add(key);
      counts[ruleId] = (counts[ruleId] || 0) + 1;
      if (!atCap()) violations.push({ rule: ruleId, snippet, selector });
    };

    const scan = (text, selector) => {
      for (const rule of rules) {
        rule.re.lastIndex = 0;
        let match;
        while ((match = rule.re.exec(text)) !== null) {
          if (rule.accept && !rule.accept(match, text)) continue;
          record(rule.id, snippetOf(text, match.index + match[0].length - 1), selector);
          if (atCap()) break;
        }
      }
    };

    // Проход 1: листовые текстовые узлы — у них самый точный селектор.
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (SKIP_TAGS.has(el.tagName)) continue;
      if (el.closest(SKIP_CLOSEST)) continue;
      if (!visible(el)) continue;

      for (const node of el.childNodes) {
        if (node.nodeType !== 3) continue;
        const text = node.nodeValue || '';
        if (text.trim().length < 2) continue;
        nodes++;
        chars += text.length;
        nbsp += (text.match(/\u00A0/g) || []).length;
        narrowNbsp += (text.match(/[\u202F\u2007]/g) || []).length;
        scan(text, shortPath(el));
      }
    }

    // Проход 2: контейнеры со спанами — ловим разрыв на стыке текстовых узлов.
    // Берём только полностью инлайновые контейнеры: иначе блоки склеятся без пробела
    // и получится ложное «слово», которого в вёрстке нет.
    for (const el of root.querySelectorAll('*')) {
      if (SKIP_TAGS.has(el.tagName)) continue;
      if (el.closest(SKIP_CLOSEST)) continue;
      if (!visible(el)) continue;
      if (!el.children.length || el.children.length > 6) continue;
      const allInline = [...el.children].every((c) => INLINE_TAGS.has(c.tagName) && getComputedStyle(c).display.startsWith('inline'));
      if (!allInline) continue;
      const text = el.textContent || '';
      if (text.trim().length < 3 || text.length > 240) continue;
      scan(text, shortPath(el));
    }

    const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
    return {
      ok: true,
      url: location.href,
      scope: scopeSelector,
      stats: { elements: root.querySelectorAll('*').length, nodes, chars, nbsp, narrowNbsp },
      counts,
      violations,
      total,
    };
  }, { scopeSelector: scope, shortWords: RU_SHORT_WORDS, months: RU_MONTHS, maxItems: maxViolations });
}
