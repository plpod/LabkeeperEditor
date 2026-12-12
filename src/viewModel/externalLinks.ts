// Внешние ссылки живут отдельно от constants.ts: там адреса нашего API и секреты, а не чужие сайты
export const ExternalLinks = {
    /** Публичный репозиторий проекта, на него ведёт пункт меню шапки */
    github: 'https://github.com/Labkeeper-team/LabkeeperEditor',
} as const;

/**
 * GH-345: пункт GitHub в меню шапки. Заказчик просил скрыть его по умолчанию,
 * а вернуть одной правкой этой константы
 */
export const SHOW_GITHUB_LINK = false;
