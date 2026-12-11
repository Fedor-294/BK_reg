/**
 * Экраны сценария «типографика»: где искать нарушения и какие пункты BTNX-1970
 * этим экраном проверяются.
 *
 * Шаги выполняются последовательно (см. visitSurface в flows.mjs):
 *   goto        — открыть путь от TARGET.baseURL
 *   waitDialog  — дождаться [role="dialog"] (модалка, поповер, дропдаун)
 *   waitSelector— дождаться появления элемента
 *   click       — нажать по роли и имени
 *   clickTestid — нажать по data-testid
 *   modalTab    — переключить таб внутри модалки
 *   collect     — снять срез типографики (scope по умолчанию body)
 *   escape      — закрыть поповер/модалку
 *   wait        — пауза на анимацию/догрузку
 */
import { TARGET } from '../config.mjs';

/** Ожидаемые маркеры экрана: если они есть, экран недоступен роли и не считается покрытым. */
export const BLOCK_MARKERS = {
  loyaltyInDevelopment: /Раздел находится в разработке/i,
  identificationRequired: /пройдите идентификацию|не идентифицирован/i,
};

export const TYPOGRAPHY_SURFACES = [
  {
    id: 'home',
    label: 'Главная (баннеры, блок правил акции, футер)',
    role: 'any',
    ticket: [9],
    steps: [
      { type: 'goto', path: '/' },
      { type: 'collect', id: 'home', label: 'Главная' },
    ],
  },
  {
    id: 'wheel',
    label: 'Акция «Колесо фрибетов» (модалка, табы)',
    role: 'any',
    ticket: [11, 12, 13],
    steps: [
      { type: 'goto', path: `/?promo-modal=${TARGET.promoId}` },
      { type: 'waitDialog' },
      { type: 'collect', id: 'wheel-about', label: 'Колесо — «Об акции»', scope: '[role="dialog"]' },
      { type: 'modalTab', name: 'Полные правила' },
      { type: 'collect', id: 'wheel-rules', label: 'Колесо — «Полные правила»', scope: '[role="dialog"]' },
      { type: 'escape' },
    ],
  },
  {
    id: 'promotion',
    label: 'Промо: акции и фрибеты',
    role: 'any',
    ticket: [21, 24],
    steps: [
      { type: 'goto', path: '/promotion/actions' },
      { type: 'click', role: 'tab', name: 'Фрибеты', optional: true },
      { type: 'collect', id: 'promotion', label: 'Промо' },
    ],
  },
  {
    id: 'clubs',
    label: 'Клубы (список городов и карточки)',
    role: 'any',
    ticket: [27],
    steps: [
      { type: 'goto', path: '/clubs' },
      { type: 'collect', id: 'clubs', label: 'Клубы' },
      { type: 'click', role: 'button', name: 'Новосибирск', optional: true },
      { type: 'collect', id: 'clubs-city', label: 'Клубы — переключение города' },
    ],
  },
  {
    id: 'about',
    label: 'О компании (реквизиты, списки документов)',
    role: 'any',
    ticket: [10],
    steps: [
      { type: 'goto', path: '/information/about' },
      { type: 'collect', id: 'about', label: 'О компании' },
    ],
  },
  {
    id: 'login',
    label: 'Форма входа',
    role: 'anon',
    ticket: [4],
    steps: [
      { type: 'goto', path: '/' },
      { type: 'click', roles: ['button', 'link'], name: 'Войти' },
      { type: 'waitDialog', optional: true, timeout: 5000 },
      { type: 'collect', id: 'login', label: 'Вход — модалка', scope: '[role="dialog"]' },
      { type: 'escape' },
    ],
  },
  {
    id: 'account',
    label: 'Мои данные (настройки информсообщений)',
    role: 'auth',
    ticket: [3, 14],
    steps: [
      { type: 'goto', path: '/account' },
      { type: 'collect', id: 'account', label: 'Мои данные' },
    ],
  },
  {
    id: 'identification',
    label: 'Идентификация (входной экран способов)',
    role: 'auth',
    ticket: [23],
    steps: [
      { type: 'goto', path: '/account/identification' },
      { type: 'collect', id: 'identification', label: 'Идентификация' },
    ],
  },
  {
    id: 'loyalty',
    label: 'Программа лояльности',
    role: 'auth',
    ticket: [5, 8, 29, 30, 31],
    blockMarker: BLOCK_MARKERS.loyaltyInDevelopment,
    blockReason: 'раздел лояльности недоступен неидентифицированному аккаунту («Раздел находится в разработке»)',
    steps: [
      { type: 'goto', path: '/account/loyalty' },
      { type: 'collect', id: 'loyalty', label: 'Лояльность' },
    ],
  },
  {
    id: 'support',
    label: 'Запросы в поддержку и модалка нового запроса',
    role: 'auth',
    ticket: [6, 7],
    steps: [
      { type: 'goto', path: '/account/support-requests' },
      { type: 'collect', id: 'support', label: 'Запросы' },
      { type: 'click', role: 'button', name: 'Новый запрос' },
      { type: 'waitDialog' },
      { type: 'collect', id: 'support-new', label: 'Новый запрос — модалка', scope: '[role="dialog"]' },
      { type: 'escape' },
    ],
  },
  {
    id: 'transactions',
    label: 'Пополнения и выплаты',
    role: 'auth',
    ticket: [22, 25, 28, 35],
    blockMarker: BLOCK_MARKERS.identificationRequired,
    blockReason: 'пополнение и вывод закрыты до идентификации аккаунта',
    steps: [
      { type: 'goto', path: '/account/transactions' },
      { type: 'collect', id: 'transactions', label: 'Пополнения и выплаты' },
    ],
  },
  {
    id: 'pari',
    label: 'История пари (таблицы и список купонов)',
    role: 'auth',
    ticket: [32, 33, 34],
    steps: [
      { type: 'goto', path: '/account/pari' },
      { type: 'collect', id: 'pari-sport', label: 'История пари — «Пари на спорт»' },
      { type: 'click', role: 'tab', name: 'Игры 24/7', optional: true },
      { type: 'collect', id: 'pari-games', label: 'История пари — «Игры 24/7»' },
    ],
  },
  {
    id: 'notifications',
    label: 'Панель уведомлений (шапка, пустое состояние)',
    role: 'auth',
    ticket: [15, 16, 17, 18],
    desktopOnly: 'на мобильном в шапке нет кнопки уведомлений — пункт проверяется только на десктопе',
    steps: [
      { type: 'goto', path: '/' },
      { type: 'click', role: 'button', name: 'Открыть уведомления' },
      { type: 'waitSelector', selector: '[data-notification-panel]' },
      { type: 'collect', id: 'notifications', label: 'Уведомления', scope: '[data-notification-panel]' },
      { type: 'escape' },
    ],
  },
  {
    id: 'profile-menu',
    label: 'Меню профиля в шапке',
    role: 'auth',
    ticket: [0],
    desktopOnly: 'на мобильном меню профиля — отдельный экран без дропдауна в шапке; пункт проверяется только на десктопе',
    steps: [
      { type: 'goto', path: '/' },
      { type: 'clickTestid', testid: 'headerProfileButton' },
      { type: 'waitDialog' },
      { type: 'collect', id: 'profile-menu', label: 'Меню профиля', scope: '[role="dialog"]' },
      { type: 'escape' },
    ],
  },
];

/**
 * Пункты BTNX-1970, которые этим сценарием не проверяются, и причина.
 * Нумерация — как в описании задачи (0 — NavigationDrop в конце таблицы).
 */
export const TICKET_GAPS = {
  1: 'капча показывается только после неудачных попыток входа — не триггерим, чтобы не блокировать тестовый аккаунт',
  2: 'экран ошибки игры не открывается по прямому URL, нужен сбой в игре',
  5: 'LoyaltyPage — раздел лояльности закрыт до идентификации, открывается только заголовок секции',
  8: 'GuestRules — раздел лояльности закрыт до идентификации',
  19: 'SMS-шаг входа не воспроизводится: тестовый аккаунт входит по паролю без 2FA',
  20: 'поле ввода сообщения живёт в чате обращения, обращений у аккаунта нет',
  22: 'выбор счёта для вывода — только после идентификации',
  25: 'селект направления операции — только после идентификации',
  26: 'кнопка «Повысить лимиты» — в сценарии идентификации, форма за выбором способа',
  28: 'список карт — только после идентификации',
  29: 'ProtectedPrivilege — раздел лояльности закрыт до идентификации',
  30: 'GuestLevelCard — раздел лояльности закрыт до идентификации',
  31: 'GuestRules (ссылка на правила) — раздел лояльности закрыт до идентификации',
  35: 'кнопка долгосрочных сбережений — только после идентификации',
  36: 'подтверждение выхода из акции не показывается: модалка закрывается сразу',
  37: 'внешняя ссылка открывается в новой вкладке, confirm-модалка не появляется',
  38: 'ошибка загрузки медиа — только в чате обращения',
  39: 'текст сообщения с ссылками — только в чате обращения',
  40: 'разделитель непрочитанных — только в чате обращения',
  41: 'виджет Cupis — только в сценарии вывода, закрыт до идентификации',
};

/** Все пункты таблицы BTNX-1970. */
export const TICKET_ITEMS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41,
];
