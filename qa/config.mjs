/**
 * Прогон sprtbt.tech: главная страница + модальное окно акции «Колесо фрибетов».
 * Конфигурация матрицы устройств, сценариев и кредов.
 */

export const TARGET = {
  baseURL: 'https://sprtbt.tech',
  /** id акции «Колесо Фрибетов» (contentmanager.nhm.sprtbt.tech/promotion/campaign/list) */
  promoId: '4c728b97-6e6f-41fd-9f22-bfd6fa751b96',
  promoTitle: 'Колесо Фрибетов',
};

/**
 * Тестовый аккаунт. Поле телефона имеет маску с литеральной «9» в начале,
 * поэтому вводятся только 9 цифр: +7 [9]885550025.
 */
export const CREDENTIALS = {
  phoneInput: '885550025',
  phoneDisplay: '+7 988 555 00 25',
  password: '12345678',
};

export const TIMEOUTS = {
  navigation: 60_000,
  appReady: 30_000,
  dialog: 15_000,
  settle: 1_200,
};

/** Десктопные разрешения — от FullHD до минимального ноутбучного. */
export const DESKTOP_DEVICES = [
  { id: 'desktop-1920', label: 'Desktop 1920×1080', engine: 'chromium', viewport: { width: 1920, height: 1080 } },
  { id: 'desktop-1600', label: 'Desktop 1600×900', engine: 'chromium', viewport: { width: 1600, height: 900 } },
  { id: 'desktop-1536', label: 'Desktop 1536×864 (125% scale)', engine: 'chromium', viewport: { width: 1536, height: 864 } },
  { id: 'desktop-1440', label: 'Desktop 1440×900 (MacBook Air)', engine: 'chromium', viewport: { width: 1440, height: 900 } },
  { id: 'desktop-1366', label: 'Desktop 1366×768 (most common laptop)', engine: 'chromium', viewport: { width: 1366, height: 768 } },
  { id: 'desktop-1280', label: 'Desktop 1280×720', engine: 'chromium', viewport: { width: 1280, height: 720 } },
  { id: 'desktop-1152', label: 'Desktop 1152×864 (1440 при масштабе 125%)', engine: 'chromium', viewport: { width: 1152, height: 864 } },
  { id: 'desktop-1024', label: 'Desktop 1024×768 (small laptop)', engine: 'chromium', viewport: { width: 1024, height: 768 } },
  { id: 'desktop-768', label: 'Desktop-окно 768×1024 (ширина планшета)', engine: 'chromium', viewport: { width: 768, height: 1024 } },
];

/** Мобильные устройства и планшет — iPhone-профили дополнительно гоняются в WebKit. */
export const MOBILE_DEVICES = [
  {
    id: 'iphone-se', label: 'iPhone SE (375×667)', engine: 'chromium',
    viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'iphone-12', label: 'iPhone 12/13 (390×844)', engine: 'chromium',
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'iphone-14-pro-max', label: 'iPhone 14 Pro Max (430×932)', engine: 'chromium',
    viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'pixel-5', label: 'Pixel 5 (393×851)', engine: 'chromium',
    viewport: { width: 393, height: 851 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
  },
  {
    id: 'galaxy-s8', label: 'Galaxy S8 (360×740)', engine: 'chromium',
    viewport: { width: 360, height: 740 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 9; SM-G950F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
  },
  {
    id: 'iphone-se1', label: 'iPhone SE 1st gen (320×568)', engine: 'chromium',
    viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.2 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'ipad-mini', label: 'iPad mini (768×1024)', engine: 'chromium',
    viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'safari-iphone-12', label: 'Safari / iPhone 12 (390×844)', engine: 'webkit',
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'safari-iphone-14-pro-max', label: 'Safari / iPhone 14 Pro Max (430×932)', engine: 'webkit',
    viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  },
];

/** Профили набора прогона: устройства + сценарии по умолчанию. */
export const PROFILES = {
  smoke: { devices: ['desktop-1440', 'desktop-1366', 'iphone-se', 'iphone-12', 'galaxy-s8'], scenarios: ['home-anon', 'wheel-anon', 'home-auth', 'wheel-auth'] },
  full: { devices: 'all', scenarios: ['home-anon', 'wheel-anon', 'home-auth', 'wheel-auth'] },
  /** Типографика не зависит от ширины вёрстки так, как модалка, — хватает двух профилей. */
  typo: { devices: ['desktop-1440', 'iphone-12'], scenarios: ['typo-anon', 'typo-auth'] },
};

/**
 * Сценарии: гость/авторизованный × главная/модалка акции, плюс обход экранов
 * для проверки типографики (BTNX-1970).
 * kind: home — главная, wheel — модалка акции, typography — обход экранов.
 */
export const SCENARIOS = [
  { id: 'home-anon', label: 'Главная — гость', auth: false, kind: 'home' },
  { id: 'wheel-anon', label: 'Главная + «Колесо фрибетов» — гость', auth: false, kind: 'wheel' },
  { id: 'home-auth', label: 'Главная — авторизованный', auth: true, kind: 'home' },
  { id: 'wheel-auth', label: 'Главная + «Колесо фрибетов» — авторизованный', auth: true, kind: 'wheel' },
  { id: 'typo-anon', label: 'Типографика — гость', auth: false, kind: 'typography' },
  { id: 'typo-auth', label: 'Типографика — авторизованный', auth: true, kind: 'typography' },
];

export const ARTIFACTS_DIR = 'artifacts';
export const AUTH_STATE_PATH = '.auth/state.json';
