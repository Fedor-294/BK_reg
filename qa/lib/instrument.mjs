/**
 * Сборщик консольных сообщений, JS-ошибок и сетевых сбоев для одного сценария.
 */

/** Хосты, которые не относятся к тестируемому сайту (аналитика, CDN, антифрод). */
const THIRD_PARTY_HINT = /(yandex|google|gstatic|googletagmanager|facebook|tiktok|vk\.com|top-fwz1|jivo|sentry|hotjar|mc\.yandex|adfox|mail\.ru)/i;

export function attachInstrumentation(page) {
  const consoleMessages = [];
  const pageErrors = [];
  const failedRequests = [];
  const httpErrors = [];
  const apiCalls = [];

  page.on('console', (msg) => {
    const type = msg.type();
    if (type !== 'error' && type !== 'warning') return;
    consoleMessages.push({ type, text: msg.text().slice(0, 300), location: (msg.location()?.url || '').slice(0, 120) });
  });

  page.on('pageerror', (err) => {
    pageErrors.push({ message: String(err.message).slice(0, 300), stack: String(err.stack || '').split('\n').slice(0, 3).join(' | ').slice(0, 300) });
  });

  page.on('requestfailed', (req) => {
    const url = req.url();
    failedRequests.push({ url: url.slice(0, 160), reason: req.failure()?.errorText || 'unknown', thirdParty: THIRD_PARTY_HINT.test(url) });
  });

  page.on('response', async (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 400) {
      httpErrors.push({ status, url: url.slice(0, 160), thirdParty: THIRD_PARTY_HINT.test(url) });
    }
    if (/\/api\/session|\/auth\/login/.test(url)) {
      let body = '';
      try { body = (await res.text()).slice(0, 200); } catch { body = ''; }
      apiCalls.push({ status, url: url.slice(0, 120), body });
    }
  });

  return {
    consoleMessages,
    pageErrors,
    failedRequests,
    httpErrors,
    apiCalls,
    reset() {
      consoleMessages.length = 0;
      pageErrors.length = 0;
      failedRequests.length = 0;
      httpErrors.length = 0;
      apiCalls.length = 0;
    },
    summary() {
      const ownHttpErrors = httpErrors.filter((e) => !e.thirdParty);
      const ownFailed = failedRequests.filter((e) => !e.thirdParty);
      return {
        consoleErrors: consoleMessages.filter((m) => m.type === 'error'),
        consoleWarnings: consoleMessages.filter((m) => m.type === 'warning'),
        pageErrors,
        httpErrors,
        ownHttpErrors,
        failedRequests,
        ownFailed,
      };
    },
  };
}
