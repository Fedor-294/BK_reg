/**
 * Аудит вёрстки промо-баннера «Акции» на sprtbt.tech.
 *
 * Тот же принцип, что и в эталонном отчёте: матрица популярных разрешений,
 * для каждого — геометрия блока «Акции» и промо-карточки, читаемость заголовка
 * по пикселям фона и набор проверок с уровнями pass / warn / fail.
 */

export const TARGET = {
  url: 'https://sprtbt.tech/',
  host: 'sprtbt.tech',
  /** Промо-акция, на которую ведёт карточка (`?promo-modal=<id>`). */
  promoId: '4c728b97-6e6f-41fd-9f22-bfd6fa751b96',
  blockTitle: 'Акции',
  cardTitle: 'ФРИБЕТ ДО 30000',
};

/** Стабильные хуки разметки: data-testid и data-slot, а не CSS-классы Tailwind. */
export const SELECTORS = {
  card: '[data-testid="promotion-card"]',
  cardText: '[data-testid="promotion-card-text"]',
  cardTitle: '[data-testid="promotion-card"] h3',
  cardLink: '[data-testid="promotion-card"] > a',
  cardImage: '[data-testid="promotion-card"] img',
  boundary: '[data-testid="home-promotion-boundary"]',
  placeholder: '[data-testid="promotion-empty"]',
  section: 'article:has([data-testid="promotion-card"])',
  lead: '[data-slot="lead"]',
  leadTitle: '[data-slot="subtitles"]',
  moreLink: '[data-slot="moreLink"]',
};

/** Число в заголовке: «30000» (в разметке допускается неразрывный пробел). */
export const NUMBER_PATTERN = '\\d[\\d\\u00A0\\u202F ]*\\d|\\d{3,}';

export const TIMEOUTS = {
  navigation: 60_000,
  appReady: 45_000,
  settle: 900,
  animation: 12_000,
};

/**
 * Пороги читаемости. «Светлый» пиксель — воспринимаемая яркость > lightLuma
 * по шкале 0–100. Фон считается мешающим, если под заголовком много светлого
 * и он при этом пёстрый, либо светлого совсем много.
 */
export const THRESHOLDS = {
  lightLuma: 85,
  lightShare: 8,
  busyLightShare: 5,
  busyness: 3,
};

const UA_IOS = (os, major, device) => `Mozilla/5.0 (${device}; CPU ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${major}.0 Mobile/15E148 Safari/604.1`;
const UA_ANDROID = (android, model) => `Mozilla/5.0 (Linux; Android ${android}; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36`;

const desktop = (id, label, width, height) => ({ id, label, kind: 'Десктоп', width, height });
const tablet = (id, label, width, height, dpr, userAgent) => ({ id, label, kind: 'Планшет', width, height, dpr, mobile: true, userAgent });
const phone = (id, label, width, height, dpr, userAgent) => ({ id, label, kind: 'Смартфон', width, height, dpr, mobile: true, userAgent });

/**
 * Матрица разрешений: 12 десктопных окон (включая границу адаптива 768px
 * и min-width оболочки 1155px), 5 планшетов и 6 смартфонов с реальным UA.
 */
export const VIEWPORTS = [
  desktop('qhd', 'QHD 2560×1440', 2560, 1440),
  desktop('fhd', 'Full HD 1920×1080', 1920, 1080),
  desktop('w1600', '1600×900', 1600, 900),
  desktop('w1536', '1536×864 (125% ноутбук)', 1536, 864),
  desktop('macbook', 'MacBook 1440×900', 1440, 900),
  desktop('w1366', '1366×768', 1366, 768),
  desktop('w1280', '1280×800', 1280, 800),
  desktop('shell', '1155×800 (min-width оболочки)', 1155, 800),
  desktop('before-shell', '1152×864 (перед границей)', 1152, 864),
  desktop('narrow', '1024×768 (узкое окно)', 1024, 768),
  desktop('md-edge', '768×1024 (граница адаптива, десктопный UA)', 768, 1024),
  desktop('below-md', '767×900 (до границы, десктопный UA)', 767, 900),

  tablet('ipad-mini-p', 'iPad mini 768×1024', 768, 1024, 2, UA_IOS('iPhone OS 16_6', '16.6', 'iPad')),
  tablet('ipad-mini-l', 'iPad mini 1024×768', 1024, 768, 2, UA_IOS('iPhone OS 16_6', '16.6', 'iPad')),
  tablet('ipad-pro-p', 'iPad Pro 11 834×1194', 834, 1194, 2, UA_IOS('iPhone OS 17_5', '17.5', 'iPad')),
  tablet('ipad-pro-l', 'iPad Pro 11 1194×834', 1194, 834, 2, UA_IOS('iPhone OS 17_5', '17.5', 'iPad')),
  tablet('ipad-102', 'iPad 10.2 810×1080', 810, 1080, 2, UA_IOS('iPhone OS 17_5', '17.5', 'iPad')),

  phone('iphone-15-pro-max', 'iPhone 15 Pro Max 430×932', 430, 932, 3, UA_IOS('iPhone OS 17_0', '17.0', 'iPhone')),
  phone('iphone-13', 'iPhone 13 390×844', 390, 844, 3, UA_IOS('iPhone OS 17_0', '17.0', 'iPhone')),
  phone('iphone-se', 'iPhone SE 375×667', 375, 667, 2, UA_IOS('iPhone OS 15_6', '15.6', 'iPhone')),
  phone('iphone-se1', 'iPhone SE 1 320×568', 320, 568, 2, UA_IOS('iPhone OS 14_8', '14.8', 'iPhone')),
  phone('pixel-7', 'Pixel 7 412×915', 412, 915, 2.625, UA_ANDROID('14', 'Pixel 7')),
  phone('galaxy-s8', 'Galaxy S8 360×800', 360, 800, 3, UA_ANDROID('9', 'SM-G950F')),
];

/** Колонки матрицы проверок: id проверки → подпись. */
export const MATRIX_COLUMNS = [
  { id: 'scroll', label: 'Скролл' },
  { id: 'fits', label: 'В экране' },
  { id: 'clip', label: 'Обрезка' },
  { id: 'lines', label: 'Строки' },
  { id: 'number', label: 'Число' },
  { id: 'words', label: 'Слова' },
  { id: 'contrast', label: 'Фон' },
  { id: 'click', label: 'Клик' },
  { id: 'image', label: 'Картинка' },
  { id: 'placeholder', label: 'Плейсхолдер' },
  { id: 'lead', label: 'Шапка' },
];

export const ARTIFACTS_DIR = 'artifacts';
