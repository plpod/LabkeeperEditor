import {
    HTTP_QUOTA_EXCEEDED,
    QuotaViolation,
    RequestResult,
} from '../../model/rpi';
import type { Translations } from '../dictionaries';

/** Поле объекта, если это объект: у null, строки и числа полей нет */
const field = (value: unknown, name: string): unknown =>
    value !== null && typeof value === 'object'
        ? (value as Record<string, unknown>)[name]
        : undefined;

/** Значение и предел приходят строкой, но число тоже понимаем: так надёжнее */
const asDecimal = (value: unknown): string | null =>
    typeof value === 'string'
        ? value
        : typeof value === 'number' && Number.isFinite(value)
          ? String(value)
          : null;

/**
 * GH-322: список превышенных квот из QuotasExceededSpec. Тело разбирается
 * защитно: квота без kind выбрасывается, а пустой список значит, что
 * сказать человеку нечего, и это null
 */
export function quotaViolationsOf(body: unknown): QuotaViolation[] | null {
    const quotas = field(body, 'quotas');
    if (!Array.isArray(quotas)) {
        return null;
    }
    const violations = quotas
        .filter((quota) => typeof field(quota, 'kind') === 'string')
        .map((quota) => ({
            kind: field(quota, 'kind') as string,
            value: asDecimal(field(quota, 'value')),
            limit: asDecimal(field(quota, 'limit')),
        }));
    return violations.length ? violations : null;
}

/** Ответ 422: превышенные квоты или пустой список, если тело не разобрать */
export const quotaExceededIn = (
    result: Pick<RequestResult<unknown>, 'code' | 'body'>
): QuotaViolation[] | null =>
    result.code === HTTP_QUOTA_EXCEEDED
        ? (quotaViolationsOf(result.body) ?? [])
        : null;

/** Квоты в байтах: их показываем в КБ, МБ и ГБ */
const BYTE_KINDS = new Set(['FileSize', 'UnpackedArchive']);

type QuotaTexts = Translations['quota_modal'];

/** Число из десятичной строки с разрядами по языку; не число остаётся как есть */
function formatNumber(raw: string, locale: string): string {
    const value = Number(raw);
    return Number.isFinite(value)
        ? new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(
              value
          )
        : raw;
}

function formatBytes(raw: string, texts: QuotaTexts, locale: string): string {
    const value = Number(raw);
    if (!Number.isFinite(value)) {
        return raw;
    }
    const units: [number, string][] = [
        [1024 ** 3, texts.bytes.gb],
        [1024 ** 2, texts.bytes.mb],
        [1024, texts.bytes.kb],
    ];
    const [size, unit] = units.find(([step]) => value >= step) ?? [
        1,
        texts.bytes.b,
    ];
    const formatted = new Intl.NumberFormat(locale, {
        maximumFractionDigits: 1,
    }).format(value / size);
    return `${formatted} ${unit}`;
}

/**
 * GH-322: строка одной квоты для окна и ленты агента: что за квота, сколько
 * получилось и сколько можно
 */
export function describeQuota(
    quota: QuotaViolation,
    texts: QuotaTexts,
    locale: string
): string {
    const label =
        texts.kinds[quota.kind] ??
        texts.unknown_kind.replace('{kind}', quota.kind);
    const format = (raw: string) =>
        BYTE_KINDS.has(quota.kind)
            ? formatBytes(raw, texts, locale)
            : formatNumber(raw, locale);
    if (quota.value !== null && quota.limit !== null) {
        return texts.line
            .replace('{label}', label)
            .replace('{value}', format(quota.value))
            .replace('{limit}', format(quota.limit));
    }
    if (quota.limit !== null) {
        return texts.line_no_value
            .replace('{label}', label)
            .replace('{limit}', format(quota.limit));
    }
    if (quota.value !== null) {
        return texts.line_no_limit
            .replace('{label}', label)
            .replace('{value}', format(quota.value));
    }
    return label;
}
