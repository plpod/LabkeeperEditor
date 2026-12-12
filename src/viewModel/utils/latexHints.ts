import {
    CompileError,
    CompileErrorResult,
    LatexCompiler,
    LatexErrorPayload,
    Segment,
} from '../../model/domain.ts';
import type { Translations } from '../dictionaries';
import { requiresXelatex } from './compileErrors.ts';

/**
 * GH-316: подсказки к частым ошибкам LaTeX. Новички, часто с телефона и с
 * кодом из чата с ИИ, получают ошибки, по тексту которых не понять, что
 * чинить, пересобирают без изменений и уходят со сломанным PDF. Случай
 * узнаём по тексту ошибки сервера и по коду LaTeX-сегментов. Тексты ошибок
 * сняты с сервера сборки 03.12.2026
 */
export type LatexHintKind =
    | 'bracket_after_line_break'
    | 'tikz_package_missing'
    | 'text_after_end_document'
    | 'foreach_in_axis'
    | 'asbuk_counter'
    | 'unclosed_environment'
    | 'cyrillic_index'
    | 'non_breaking_spaces'
    | 'text_before_begin_document'
    | 'package_without_preamble'
    | 'preamble_in_body'
    // GH-336
    | 'command_already_defined'
    | 'amssymb_conflict'
    | 'math_in_macro'
    | 'math_command_in_text'
    // GH-328
    | 'cyrillic_without_t2a'
    | 'unicode_character'
    | 'double_superscript'
    | 'listing_unicode'
    | 'file_not_found'
    | 'unknown_environment'
    | 'font_without_cyrillic'
    // GH-313
    | 'back_to_pdflatex'
    | 'polyglossia_with_pdflatex'
    // GH-340
    | 'rule_outside_table'
    | 'centering_in_table'
    | 'unbalanced_braces'
    | 'package_missing'
    // GH-342
    | 'truncated_code'
    // GH-349
    | 'cyrillic_label';

/** Что умеет починить кнопка подсказки */
export type LatexHintFix =
    | 'escape_bracket'
    | 'add_tikz'
    | 'add_asbuk_counter'
    | 'wrap_cyrillic_index'
    | 'replace_nbsp'
    | 'renewcommand'
    | 'remove_amssymb'
    | 'ensuremath'
    | 'add_cyrillic_encoding'
    | 'replace_unicode'
    | 'fix_double_superscript'
    | 'fix_listings'
    | 'open_files'
    | 'rename_environment'
    | 'set_cyrillic_fonts'
    | 'use_pdflatex'
    | 'replace_polyglossia'
    // GH-340
    | 'close_environment'
    | 'replace_file_name'
    | 'add_arraybackslash'
    | 'add_package'
    // GH-349
    | 'use_asbuk';

export interface LatexHint {
    kind: LatexHintKind;
    fix?: LatexHintFix;
    /** Номер сегмента в списке, с единицы, как в панели ошибок */
    segment?: number;
    /** Строка в сегменте, с единицы */
    line?: number;
    environment?: string;
    count?: number;
    /** Команда, о которой подсказка, с обратной косой: \cdot */
    command?: string;
    /** Свои макросы, которые чинит кнопка, без обратной косой */
    commands?: string[];
    /** Символы, которых нет в шрифте или кодировке */
    chars?: string[];
    /** Файл, которого нет в проекте */
    file?: string;
    /** Похожее известное окружение вместо неизвестного */
    suggestion?: string;
    /** Шрифты без кириллицы: основной, без засечек, моноширинный */
    fonts?: FontFamily[];
    /** GH-340: пакет, который нужно подключить */
    package?: string;
}

/** GH-328: семейство шрифта, у которого нет кириллицы */
export type FontFamily = 'main' | 'sans' | 'mono';

/** Сегмент LaTeX и его номер в программе */
interface LatexSource {
    index: number;
    /** Код без комментариев, смещения те же, что у текста сегмента */
    text: string;
    /** Начала строк: номер строки ищется делением пополам, а не разрезанием текста */
    lineStarts: number[];
}

const NBSP = /[\u00A0\u202F\u2007]/g;

/** Где в строке начинается комментарий: % после нечётного числа обратных косых не комментарий */
function commentStart(line: string): number {
    for (let at = line.indexOf('%'); at >= 0; at = line.indexOf('%', at + 1)) {
        let slashes = 0;
        for (let back = at - 1; back >= 0 && line[back] === '\\'; back--) {
            slashes++;
        }
        if (slashes % 2 === 0) {
            return at;
        }
    }
    return -1;
}

/**
 * Код сегмента без комментариев. Комментарий заменяется пробелами той же
 * длины: строки и смещения совпадают с исходным текстом, и правку, найденную
 * в коде, можно класть прямо в текст
 */
export function latexCode(text: string): string {
    return text
        .split('\n')
        .map((line) => {
            const at = commentStart(line);
            return at < 0 ? line : line.slice(0, at).padEnd(line.length, ' ');
        })
        .join('\n');
}

function lineStartsOf(text: string): number[] {
    const starts = [0];
    for (
        let at = text.indexOf('\n');
        at >= 0;
        at = text.indexOf('\n', at + 1)
    ) {
        starts.push(at + 1);
    }
    return starts;
}

/** Номер строки с единицы по смещению */
function lineAt(source: LatexSource, offset: number): number {
    let low = 0;
    let high = source.lineStarts.length - 1;
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (source.lineStarts[middle] <= offset) {
            low = middle;
        } else {
            high = middle - 1;
        }
    }
    return low + 1;
}

const sourceOf = (index: number, text: string): LatexSource => {
    const code = latexCode(text);
    return { index, text: code, lineStarts: lineStartsOf(code) };
};

function latexSources(segments: Segment[]): LatexSource[] {
    return segments
        .map((segment, index) => ({ segment, index }))
        .filter(({ segment }) => segment.type === 'latex')
        .map(({ segment, index }) => sourceOf(index, segment.text));
}

const placeOf = (source: LatexSource, offset: number) => ({
    segment: source.index + 1,
    line: lineAt(source, offset),
});

/** Тексты ошибок LaTeX из сегментов: ошибки в файлах TeX Live подсказок не дают */
function latexMessages(errors: CompileErrorResult[]): string[] {
    return errors
        .filter((error) => error.code === CompileError.LATEX_ERROR)
        .map(
            (error) =>
                (error.payload as unknown as Partial<LatexErrorPayload>)
                    .latexErrorMessage ?? ''
        );
}

const globalOf = (pattern: RegExp) =>
    new RegExp(
        pattern.source,
        pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
    );

/** Первое место в коде по шаблону: сегмент и строка */
function firstMatch(
    sources: LatexSource[],
    pattern: RegExp
): { segment: number; line: number } | null {
    for (const source of sources) {
        const found = globalOf(pattern).exec(source.text);
        if (found) {
            return placeOf(source, found.index);
        }
    }
    return null;
}

/**
 * Величина отступа после \\: число с единицей (дробную часть пишут и через
 * запятую, TeX её понимает) или длина-команда вроде 0.5\baselineskip
 */
const DIMENSION =
    /^\s*[-+]?(\d+([.,]\d*)?|[.,]\d+)\s*(pt|mm|cm|in|ex|em|bp|pc|dd|cc|sp|mu|px)\s*$|^\s*[-+]?([\d.,]*)\s*\\[a-zA-Z@]+\s*$/;

/** \\ и сразу [ не с величиной: LaTeX читает скобку как отступ. Пробелы и перенос строки между ними он пропускает */
const BRACKET_AFTER_BREAK = /\\\\(\s*)\[([^\]\n]*)\]/g;

/** В определении команды \\ стоит перед параметром: [ может прийти в аргументе */
const BREAK_BEFORE_PARAMETER = /\\\\\s*#\d/;

/**
 * Найденные \\ это перенос строки, только если перед ними чётное число
 * обратных косых: \\\[ это \\ и начало формулы \[, а не перенос
 */
function isLineBreakAt(code: string, index: number): boolean {
    let slashes = 0;
    for (let back = index - 1; back >= 0 && code[back] === '\\'; back--) {
        slashes++;
    }
    return slashes % 2 === 0;
}

/** Переносы \\, за которыми скобка читается как отступ: смещения самих \\ */
function bracketsAfterBreak(code: string): number[] {
    return Array.from(code.matchAll(BRACKET_AFTER_BREAK))
        .filter(
            (match) =>
                isLineBreakAt(code, match.index) && !DIMENSION.test(match[2])
        )
        .map((match) => match.index);
}

function bracketAfterBreak(sources: LatexSource[]) {
    for (const source of sources) {
        const [first] = bracketsAfterBreak(source.text);
        if (first !== undefined) {
            return { ...placeOf(source, first), literal: true };
        }
    }
    const inMacro = firstMatch(sources, BREAK_BEFORE_PARAMETER);
    return inMacro ? { ...inMacro, literal: false } : null;
}

/** Вставки в текст по смещениям, с конца, чтобы смещения не сдвигались */
function insertAt(
    text: string,
    inserts: { at: number; text: string }[]
): string {
    return [...inserts]
        .sort((a, b) => b.at - a.at)
        .reduce(
            (result, insert) =>
                `${result.slice(0, insert.at)}${insert.text}${result.slice(insert.at)}`,
            text
        );
}

/** Исправление: \\[ без величины становится \\{}[, в том числе когда [ на следующей строке */
export function escapeBracketsAfterBreak(text: string): string {
    return insertAt(
        text,
        bracketsAfterBreak(latexCode(text)).map((at) => ({
            at: at + 2,
            text: '{}',
        }))
    );
}

const TIKZ_USED =
    /\\begin\s*\{tikzpicture\}|\\tikz\b|\\usetikzlibrary\b|\\(draw|filldraw|node)\b/;
/** Пакеты и классы, которые подключают TikZ сами */
const TIKZ_LOADED =
    /\\(usepackage|RequirePackage)\s*(\[[^\]]*\])?\s*\{[^}]*\b(tikz|pgfplots|circuitikz|tikz-cd|pgf|tkz-[a-z]+|chemfig|pgfgantt|forest|smartdiagram|tikzpeople)\b[^}]*\}|\\documentclass\s*\[[^\]]*\btikz\b[^\]]*\]/;

const ASBUK = /\\(asbuk|Asbuk)\*/;
const ASBUK_DEFINED = /\\AddEnumerateCounter\s*\{\\(asbuk|Asbuk)\}/;

/** Кириллица сразу за _ или ^: под pdfLaTeX буква это несколько байтов, и индекс ломается */
const CYRILLIC_INDEX = /([_^])\s*([А-Яа-яЁё]+)/g;

const MATH_ENVIRONMENT =
    /^\\begin\s*\{((?:equation|align|gather|multline|eqnarray|math|displaymath|flalign|alignat)\*?)\}/;

/**
 * Где в коде формулы: $…$, $$…$$, \(…\), \[…\] и окружения формул. Индекс
 * имеет смысл только там: _ в имени файла или метке трогать нельзя
 */
function mathRanges(code: string): [number, number][] {
    const ranges: [number, number][] = [];
    let at = 0;
    while (at < code.length) {
        if (code[at] === '\\') {
            const next = code[at + 1];
            if (next === '(' || next === '[') {
                const close = next === '(' ? '\\)' : '\\]';
                const end = code.indexOf(close, at + 2);
                const stop = end < 0 ? code.length : end + 2;
                ranges.push([at, stop]);
                at = stop;
                continue;
            }
            const environment = MATH_ENVIRONMENT.exec(code.slice(at, at + 40));
            if (environment) {
                const close = `\\end{${environment[1]}}`;
                const end = code.indexOf(close, at + environment[0].length);
                const stop = end < 0 ? code.length : end + close.length;
                ranges.push([at, stop]);
                at = stop;
                continue;
            }
            // \\, \$, \_ и прочее: пара целиком, формулу она не открывает
            at += 2;
            continue;
        }
        if (code[at] === '$') {
            const display = code[at + 1] === '$';
            let end = at + (display ? 2 : 1);
            while (end < code.length) {
                if (code[end] === '\\') {
                    end += 2;
                    continue;
                }
                if (code[end] === '$' && (!display || code[end + 1] === '$')) {
                    break;
                }
                end++;
            }
            const stop = Math.min(code.length, end + (display ? 2 : 1));
            ranges.push([at, stop]);
            at = stop;
            continue;
        }
        at++;
    }
    return ranges;
}

/** Индексы с кириллицей внутри формул */
function cyrillicIndexes(code: string): RegExpMatchArray[] {
    const ranges = mathRanges(code);
    return Array.from(code.matchAll(CYRILLIC_INDEX)).filter((match) =>
        ranges.some(([from, to]) => match.index >= from && match.index < to)
    );
}

/**
 * Исправление: x_в в формуле становится x_{\text{в}}. Без amsmath \text нет,
 * тогда \textrm: в формуле он тоже ставит текст
 */
export function wrapCyrillicIndexes(text: string, command = '\\text'): string {
    const matches = cyrillicIndexes(latexCode(text));
    let result = text;
    for (const match of [...matches].reverse()) {
        const [whole, mark, letters] = match;
        const at = match.index ?? 0;
        result = `${result.slice(0, at)}${mark}{${command}{${letters}}}${result.slice(at + whole.length)}`;
    }
    return result;
}

/** Исправление: неразрывные пробелы из вставки становятся обычными */
export const replaceNonBreakingSpaces = (text: string): string =>
    text.replace(NBSP, ' ');

/** Окружения, внутри которых \begin и \end это текст, а не разметка */
const VERBATIM = new Set([
    'verbatim',
    'verbatim*',
    'Verbatim',
    'lstlisting',
    'minted',
    'comment',
]);

const ENVIRONMENT_TOKEN = /\\(begin|end)\s*\{([^}]+)\}/g;

/** Где в тексте сегмента дописать \end незакрытого окружения: номер сегмента с нуля и смещение */
interface ClosePlace {
    index: number;
    at: number;
}

interface UnclosedEnvironment {
    environment: string;
    segment: number;
    line: number;
    /** Сегмент с нуля и смещение \begin этого окружения */
    index: number;
    offset: number;
    /** GH-340: куда встаёт \end, чтобы окружение закрылось там, где задумано */
    close: ClosePlace;
}

/**
 * Первое окружение, которое открыто и не закрыто: в каком сегменте и на какой
 * строке. \end дописывается перед \end внешнего окружения, которое его
 * закрыло, а у оставшегося открытым перед \end{document} своего сегмента или
 * в конец сегмента
 */
function unclosedEnvironment(
    sources: LatexSource[]
): UnclosedEnvironment | null {
    type Open = Omit<UnclosedEnvironment, 'close'>;
    const open: Open[] = [];
    let unclosed: UnclosedEnvironment | null = null;
    let verbatim: string | null = null;
    for (const source of sources) {
        for (const token of source.text.matchAll(ENVIRONMENT_TOKEN)) {
            const [, kind, name] = token;
            const environment = name.trim();
            if (verbatim) {
                if (kind === 'end' && environment === verbatim) {
                    verbatim = null;
                    open.pop();
                }
                continue;
            }
            if (kind === 'begin') {
                open.push({
                    environment,
                    ...placeOf(source, token.index),
                    index: source.index,
                    offset: token.index,
                });
                if (VERBATIM.has(environment)) {
                    verbatim = environment;
                }
                continue;
            }
            const at = open
                .map((entry) => entry.environment)
                .lastIndexOf(environment);
            // лишний \end без пары не про незакрытое окружение
            if (at < 0) {
                continue;
            }
            // \end закрыл внешнее окружение: всё, что открыто внутри, осталось без \end
            if (at < open.length - 1 && !unclosed) {
                unclosed = {
                    ...open[at + 1],
                    close: { index: source.index, at: token.index },
                };
            }
            open.length = at;
        }
    }
    if (unclosed) {
        return unclosed;
    }
    // без \end{document} документ закроет сервер или карточка концовки
    const left = open.find((entry) => entry.environment !== 'document');
    if (!left) {
        return null;
    }
    const source = sources.find((item) => item.index === left.index);
    const text = source?.text ?? '';
    const documentEnd = /\\end\s*\{document\}/g;
    documentEnd.lastIndex = left.offset;
    const end = documentEnd.exec(text);
    return {
        ...left,
        close: { index: left.index, at: end ? end.index : text.length },
    };
}

/** Строка встаёт отдельной строкой; отступ строки, перед которой она встала, остаётся у той */
function insertLine(text: string, at: number, line: string): string {
    const lineStart = text.lastIndexOf('\n', at - 1) + 1;
    const from = text.slice(lineStart, at).trim() === '' ? lineStart : at;
    const before = text.slice(0, from);
    const after = text.slice(from);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n' : '';
    return `${before}${prefix}${line}${suffix}${after}`;
}

/**
 * GH-340: кнопка «Дописать \end{…}» у незакрытого окружения. null, если
 * незакрытого окружения уже нет
 */
export function closeUnclosedEnvironment(
    segments: Segment[]
): { index: number; text: string } | null {
    const unclosed = unclosedEnvironment(latexSources(segments));
    if (!unclosed) {
        return null;
    }
    const { index, at } = unclosed.close;
    return {
        index,
        text: insertLine(
            segments[index].text,
            at,
            `\\end{${unclosed.environment}}`
        ),
    };
}

/**
 * GH-342: код из чата с нейросетью часто вставлен не целиком. Окружение
 * осталось открытым, а последняя строка оборвана: команда без аргументов,
 * незакрытая скобка или путь TikZ без точки с запятой. Тогда советы добавить
 * пакет или дописать \end не помогут. Если в том же сегменте после окружения
 * есть \end{document}, документ целый и не оборван
 */
function truncatedCode(
    sources: LatexSource[],
    unclosed: UnclosedEnvironment
): { segment: number; line: number } | null {
    const source = sources.find((item) => item.index === unclosed.index);
    if (!source) {
        return null;
    }
    const tail = source.text.slice(unclosed.offset).trimEnd();
    if (/\\end\s*\{document\}/.test(tail) || !tail) {
        return null;
    }
    const lastLine = tail.slice(tail.lastIndexOf('\n') + 1);
    // фигурные скобки по всему окружению. Квадратные считаем только у
    // параметров команды: в тексте бывают интервалы вроде [0, 1)
    let braces = 0;
    for (let at = 0; at < tail.length; at++) {
        if (tail[at] === '\\') {
            at++;
            continue;
        }
        braces += tail[at] === '{' ? 1 : tail[at] === '}' ? -1 : 0;
    }
    const tikzPath =
        unclosed.environment === 'tikzpicture' &&
        /\\(draw|filldraw|fill|path|node|coordinate|shade)\b/.test(lastLine) &&
        !/[;}]\s*$/.test(lastLine);
    const cut =
        braces > 0 ||
        // параметры команды не закрыты: \draw[red, very
        /\\[A-Za-z@]+\*?\s*\[[^\]]*$/.test(lastLine) ||
        // команда без аргументов, в том числе с одними [параметрами]: \draw[red]
        /\\[A-Za-z@]+\*?\s*(\[[^\]]*\]\s*)?$/.test(lastLine) ||
        /[,=+(-]$/.test(lastLine) ||
        tikzPath;
    return cut
        ? placeOf(source, unclosed.offset + tail.length - lastLine.length)
        : null;
}

/** \begin{axis} ... \end{axis} с \foreach и \pgfmathsetmacro внутри */
const AXIS_BLOCK = /\\begin\s*\{axis\}([\s\S]*?)\\end\s*\{axis\}/g;

function foreachInAxis(sources: LatexSource[]) {
    for (const source of sources) {
        for (const block of source.text.matchAll(AXIS_BLOCK)) {
            if (
                /\\foreach\b/.test(block[1]) &&
                /\\pgfmath(setmacro|parse|truncatemacro)\b/.test(block[1])
            ) {
                return placeOf(source, block.index);
            }
        }
    }
    return null;
}

/** Есть ли что-то, кроме пробелов, после первого \end{document} */
function textAfterEndDocument(sources: LatexSource[]) {
    let end: { segment: number; line: number } | null = null;
    for (const source of sources) {
        let rest = source.text;
        if (!end) {
            const found = /\\end\s*\{document\}/.exec(source.text);
            if (!found) {
                continue;
            }
            end = placeOf(source, found.index);
            rest = source.text.slice(found.index + found[0].length);
        }
        if (rest.trim()) {
            return end;
        }
    }
    return null;
}

/** Где в коде стоит преамбула после начала документа: второй \documentclass или \usepackage */
function preambleAfterBegin(sources: LatexSource[]) {
    let begun = false;
    for (const source of sources) {
        const tokens =
            /\\begin\s*\{document\}|\\documentclass\b|\\usepackage\b/g;
        for (const token of source.text.matchAll(tokens)) {
            if (token[0].startsWith('\\begin')) {
                begun = true;
                continue;
            }
            if (begun) {
                return placeOf(source, token.index);
            }
        }
    }
    return null;
}

const has = (messages: string[], pattern: RegExp) =>
    messages.some((message) => pattern.test(message));

/** Есть ли у документа своя преамбула: тогда пакеты добавляются перед \begin{document} */
export const hasOwnPreamble = (segments: Segment[]): boolean =>
    latexSources(segments).some((source) =>
        /\\begin\s*\{document\}/.test(source.text)
    );

/** Есть ли \text: в автоматической преамбуле сервера amsmath есть, в своей смотрим пакеты */
export const providesTextCommand = (segments: Segment[]): boolean =>
    !hasOwnPreamble(segments) ||
    latexSources(segments).some((source) =>
        /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(amsmath|mathtools|amstext)\b[^}]*\}/.test(
            source.text
        )
    );

/**
 * Подсказки к коду и ошибкам последней сборки. Порядок важен: сначала то, что
 * объясняет больше ошибок, ведь одна причина даёт их десятки
 */
export function detectLatexHints({
    segments,
    errors,
    compiler,
    files = [],
}: {
    segments: Segment[];
    errors: CompileErrorResult[];
    compiler?: LatexCompiler;
    /** GH-340: пути файлов человека в проекте, чтобы предложить похожий вместо ненайденного */
    files?: readonly string[];
}): LatexHint[] {
    const sources = latexSources(segments);
    // GH-328: символ, которого нет в pdfLaTeX, бывает и в одних Markdown-сегментах
    if (textSources(segments).length === 0) {
        return [];
    }
    const messages = latexMessages(errors);
    const failed = messages.length > 0;
    const hints: LatexHint[] = [];

    // GH-328: кириллица без T2A даёт сотни ошибок, поэтому её подсказка первая
    const unicode = unicodeCharacters(messages);
    if (
        compiler !== 'xelatex' &&
        (unicode.some((char) => CYRILLIC.test(char)) ||
            has(messages, /unavailable in encoding OT1/))
    ) {
        hints.push({
            kind: 'cyrillic_without_t2a',
            ...(hasOwnPreamble(segments) &&
            missingCyrillicEncodingLines(segments)
                ? { fix: 'add_cyrillic_encoding' as const }
                : {}),
            ...(firstMatch(sources, CYRILLIC) ?? {}),
        });
    }

    if (has(messages, /\\usepackage before \\documentclass/)) {
        hints.push({ kind: 'package_without_preamble' });
    } else if (has(messages, /Missing \\begin\{document\}/)) {
        hints.push({ kind: 'text_before_begin_document' });
    }

    if (has(messages, /Can be used only in preamble/)) {
        const place = preambleAfterBegin(sources);
        hints.push({ kind: 'preamble_in_body', ...(place ?? {}) });
    }

    // GH-342: код вставлен не целиком, и советы про пакет и \end не помогут
    const unclosed = failed ? unclosedEnvironment(sources) : null;
    const truncated = unclosed ? truncatedCode(sources, unclosed) : null;
    if (unclosed && truncated) {
        hints.push({
            kind: 'truncated_code',
            environment: unclosed.environment,
            ...truncated,
        });
    }

    const tikzUsed = sources.some((source) => TIKZ_USED.test(source.text));
    const tikzLoaded = sources.some((source) => TIKZ_LOADED.test(source.text));
    if (
        !truncated &&
        tikzUsed &&
        !tikzLoaded &&
        has(
            messages,
            /Undefined control sequence|Environment tikzpicture undefined/
        )
    ) {
        hints.push({
            kind: 'tikz_package_missing',
            fix: 'add_tikz',
            ...(firstMatch(sources, TIKZ_USED) ?? {}),
        });
    }

    if (has(messages, /Illegal unit of measure|Package calc Error/)) {
        const place = bracketAfterBreak(sources);
        if (place) {
            hints.push({
                kind: 'bracket_after_line_break',
                segment: place.segment,
                line: place.line,
                ...(place.literal ? { fix: 'escape_bracket' as const } : {}),
            });
        }
    }

    if (failed) {
        const place = foreachInAxis(sources);
        if (place) {
            hints.push({ kind: 'foreach_in_axis', ...place });
        }
    }

    if (
        has(messages, /You can't use `\\relax' after \\the/) &&
        sources.some((source) => ASBUK.test(source.text)) &&
        !sources.some((source) => ASBUK_DEFINED.test(source.text))
    ) {
        hints.push({
            kind: 'asbuk_counter',
            ...(hasOwnPreamble(segments)
                ? { fix: 'add_asbuk_counter' as const }
                : {}),
            ...(firstMatch(sources, ASBUK) ?? {}),
        });
    }

    const otherCharacters = unicode.filter((char) => !CYRILLIC.test(char));
    if (compiler !== 'xelatex' && otherCharacters.length > 0) {
        const pattern = new RegExp(
            otherCharacters.map(escapeRegExp).join('|'),
            'u'
        );
        hints.push({
            kind: 'unicode_character',
            fix: 'replace_unicode',
            chars: otherCharacters,
            ...(firstMatch(textSources(segments), pattern) ?? {}),
        });
    }

    if (has(messages, /Double superscript/)) {
        const [place] = sources.flatMap((source) =>
            primesAfterSuperscript(source.text).map((at) => placeOf(source, at))
        );
        hints.push({
            kind: 'double_superscript',
            ...(place
                ? { fix: 'fix_double_superscript' as const, ...place }
                : {}),
        });
    }

    if (compiler !== 'xelatex' && has(messages, /Invalid UTF-8 byte/)) {
        const found = listingUnicode(
            sources,
            sources.map((source) => segments[source.index].text)
        );
        if (found) {
            hints.push({
                kind: 'listing_unicode',
                fix: 'fix_listings',
                ...found,
            });
        }
    }

    const missingFile = messages.map(missingFileOf).find(Boolean);
    if (missingFile) {
        const name = missingFile.replace(/\.(cls|sty|tex)$/, '');
        // GH-340: рядом лежит тот же файл с другим расширением или регистром
        const similar = similarProjectFile(missingFile, files);
        hints.push({
            kind: 'file_not_found',
            file: missingFile,
            ...(similar
                ? { fix: 'replace_file_name' as const, suggestion: similar }
                : { fix: 'open_files' as const }),
            ...(firstMatch(sources, new RegExp(escapeRegExp(name))) ?? {}),
        });
    }

    const undefinedEnvironment = messages
        .map((message) => /Environment (\S+) undefined/.exec(message)?.[1])
        .find((name) => name && name !== 'tikzpicture');
    const beginOf = (environment: string) =>
        new RegExp(
            String.raw`\\begin\s*\{\s*${escapeRegExp(environment)}\s*\}`
        );
    // GH-340: окружение из пакета, который не подключён: называем пакет
    const environmentPackage = undefinedEnvironment
        ? ENVIRONMENT_PACKAGES[undefinedEnvironment]
        : undefined;
    if (
        undefinedEnvironment &&
        environmentPackage &&
        !usesPackage(sources, environmentPackage)
    ) {
        hints.push({
            kind: 'package_missing',
            fix: 'add_package',
            package: environmentPackage,
            environment: undefinedEnvironment,
            ...(firstMatch(sources, beginOf(undefinedEnvironment)) ?? {}),
        });
    } else if (undefinedEnvironment) {
        const suggestion = nearestEnvironment(undefinedEnvironment);
        hints.push({
            kind: 'unknown_environment',
            environment: undefinedEnvironment,
            ...(suggestion
                ? { fix: 'rename_environment' as const, suggestion }
                : {}),
            ...(firstMatch(sources, beginOf(undefinedEnvironment)) ?? {}),
        });
    } else if (
        has(messages, /Unknown float option `H'/) &&
        !usesPackage(sources, 'float')
    ) {
        hints.push({
            kind: 'package_missing',
            fix: 'add_package',
            package: 'float',
            ...(firstMatch(sources, FLOAT_H) ?? {}),
        });
    }

    // GH-340: «Misplaced \noalign» бывает от \centering в колонке p{} и от линии вне таблицы
    if (has(messages, /Misplaced \\noalign|Extra alignment tab/)) {
        const place = centeringInTable(sources);
        if (place) {
            hints.push({
                kind: 'centering_in_table',
                fix: 'add_arraybackslash',
                ...place,
            });
        }
    }
    if (has(messages, /Misplaced \\noalign/)) {
        const place = ruleOutsideTable(sources);
        if (place) {
            hints.push({ kind: 'rule_outside_table', ...place });
        }
    }

    // GH-340: лишняя } или незакрытая {, часто после комментария через %
    if (
        has(
            messages,
            /Too many \}'s|Paragraph ended before \\[A-Za-z@]+ was complete|File ended while scanning use of|Runaway argument/
        )
    ) {
        hints.push({
            kind: 'unbalanced_braces',
            ...(unbalancedBrace(sources) ?? {}),
        });
    }

    // GH-349: \а в label= не команда, буквы пунктов пропадают
    if (has(messages, /Invalid UTF-8 byte|Undefined control sequence/)) {
        const place = firstMatch(sources, CYRILLIC_LABEL);
        if (place) {
            const letter = sources
                .map((source) => globalOf(CYRILLIC_LABEL).exec(source.text))
                .find(Boolean)?.[1];
            hints.push({
                kind: 'cyrillic_label',
                command: `\\${letter ?? ''}`,
                ...(hasOwnPreamble(segments)
                    ? { fix: 'use_asbuk' as const }
                    : {}),
                ...place,
            });
        }
    }

    if (compiler === 'xelatex') {
        const fonts = fontsWithoutCyrillic(messages);
        // GH-313: под XeLaTeX T2A ломает свою кодировку в t2aenc.dfu
        const t2aBroken = errors.some(
            (error) =>
                error.code === CompileError.LATEX_ERROR &&
                /t2aenc\./.test(error.payload.latexFile ?? '')
        );
        const fontspecUsed = sources.some((source) =>
            FONTSPEC_USED.test(source.text)
        );
        const forPdflatex = sources.some((source) =>
            PDFLATEX_ENCODING.test(source.text)
        );
        if (!fontspecUsed && forPdflatex && (fonts.length > 0 || t2aBroken)) {
            hints.push({ kind: 'back_to_pdflatex', fix: 'use_pdflatex' });
        } else if (fonts.length > 0) {
            hints.push({
                kind: 'font_without_cyrillic',
                fonts,
                ...(hasOwnPreamble(segments)
                    ? { fix: 'set_cyrillic_fonts' as const }
                    : {}),
            });
        }
    }

    if (
        compiler !== 'xelatex' &&
        requiresXelatex(errors) &&
        pdflatexDocumentWithPolyglossia(segments)
    ) {
        hints.push({
            kind: 'polyglossia_with_pdflatex',
            fix: 'replace_polyglossia',
            ...(firstMatch(sources, POLYGLOSSIA) ?? {}),
        });
    }

    if (has(messages, ALREADY_DEFINED)) {
        const own = alreadyDefinedByUser(sources, messages);
        if (own) {
            hints.push({
                kind: 'command_already_defined',
                fix: 'renewcommand',
                ...own,
            });
        } else if (
            usesPackage(sources, 'amssymb') &&
            (usesPackage(sources, 'newtxmath') ||
                usesPackage(sources, 'newpxmath'))
        ) {
            hints.push({
                kind: 'amssymb_conflict',
                fix: 'remove_amssymb',
                ...(firstMatch(sources, /\\usepackage[^\n]*\bamssymb\b/) ?? {}),
            });
        }
    }

    if (has(messages, /Missing \$ inserted|invalid in math mode/)) {
        const found = mathInText(sources);
        if (found) {
            hints.push(found);
        }
    }

    if (compiler !== 'xelatex' && has(messages, /Missing [{}] inserted/)) {
        for (const source of sources) {
            const [first] = cyrillicIndexes(source.text);
            if (first) {
                hints.push({
                    kind: 'cyrillic_index',
                    fix: 'wrap_cyrillic_index',
                    ...placeOf(source, first.index ?? 0),
                });
                break;
            }
        }
    }

    const nbspCount = segments
        .filter((segment) => segment.type === 'latex')
        .reduce(
            (sum, segment) => sum + (segment.text.match(NBSP)?.length ?? 0),
            0
        );
    if (failed && nbspCount > 0) {
        hints.push({
            kind: 'non_breaking_spaces',
            fix: 'replace_nbsp',
            count: nbspCount,
            ...(firstMatch(sources, NBSP) ?? {}),
        });
    }

    // GH-340: у неизвестного окружения совет дописать \end не поможет, а у
    // оборванного кода есть своя подсказка
    if (
        unclosed &&
        !truncated &&
        unclosed.environment !== undefinedEnvironment
    ) {
        hints.push({
            kind: 'unclosed_environment',
            fix: 'close_environment',
            environment: unclosed.environment,
            segment: unclosed.segment,
            line: unclosed.line,
        });
    }

    // сборка проходит без ошибок, а второй документ молча пропадает
    const lost = textAfterEndDocument(sources);
    if (lost) {
        hints.push({ kind: 'text_after_end_document', ...lost });
    }

    return hints;
}

/** GH-336: «Command \X already defined» */
const ALREADY_DEFINED = /Command \\([A-Za-z@]+) already defined/;

/** \newcommand{\X} и \newcommand\X, в том числе со звёздочкой */
const newcommandOf = (command: string, flags = '') =>
    new RegExp(
        String.raw`\\newcommand(\s*\*?\s*)(\{\s*\\${command}\s*\}|\\${command}(?![A-Za-z@]))`,
        flags
    );

/** Свои макросы из ошибок «already defined»: их чинит \renewcommand */
function alreadyDefinedByUser(
    sources: LatexSource[],
    messages: string[]
): { commands: string[]; segment: number; line: number } | null {
    const commands: string[] = [];
    let place: { segment: number; line: number } | null = null;
    for (const message of messages) {
        const command = ALREADY_DEFINED.exec(message)?.[1];
        if (!command || commands.includes(command)) {
            continue;
        }
        const found = firstMatch(sources, newcommandOf(command));
        if (found) {
            commands.push(command);
            place ??= found;
        }
    }
    return place ? { commands, ...place } : null;
}

/** Исправление: \newcommand своих макросов из списка становится \renewcommand */
export function renewCommands(text: string, commands: string[]): string {
    const code = latexCode(text);
    const inserts = commands.flatMap((command) =>
        Array.from(code.matchAll(newcommandOf(command, 'g')), (match) => ({
            at: match.index + 1,
            text: 're',
        }))
    );
    return insertAt(text, inserts);
}

const usesPackage = (sources: LatexSource[], name: string) =>
    sources.some((source) =>
        new RegExp(
            String.raw`\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b${name}\b[^}]*\}`
        ).test(source.text)
    );

const AMSSYMB_PACKAGE =
    /\\usepackage\s*(\[[^\]]*\])?\s*\{([^}]*\bamssymb\b[^}]*)\}/g;

/** Исправление: amssymb уходит из \usepackage, а строка без других пакетов целиком */
export function removeAmssymb(text: string): string {
    const code = latexCode(text);
    let result = text;
    for (const match of [...code.matchAll(AMSSYMB_PACKAGE)].reverse()) {
        const names = match[2]
            .split(',')
            .map((name) => name.trim())
            .filter((name) => name && name !== 'amssymb');
        const start = match.index;
        const end = start + match[0].length;
        if (names.length > 0) {
            const options = match[1] ?? '';
            result = `${result.slice(0, start)}\\usepackage${options}{${names.join(',')}}${result.slice(end)}`;
            continue;
        }
        // вместе со своей строкой, если на ней больше ничего нет
        const lineStart = result.lastIndexOf('\n', start - 1) + 1;
        const lineEnd = result.indexOf('\n', end);
        const stop = lineEnd < 0 ? result.length : lineEnd;
        const alone = result.slice(lineStart, stop).trim() === match[0].trim();
        result = alone
            ? result.slice(0, lineStart) +
              result.slice(Math.min(stop + 1, result.length))
            : result.slice(0, start) + result.slice(end);
    }
    return result;
}

/** Команды только для формул: в обычном тексте они дают «Missing $ inserted» */
const MATH_ONLY_COMMANDS = new Set(
    (
        'cdot times div pm mp leq le geq ge neq ne approx equiv sim simeq propto infty ' +
        'partial nabla sum prod int iint oint frac dfrac tfrac sqrt circ angle perp ' +
        'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa ' +
        'lambda mu nu xi pi varpi rho sigma tau upsilon phi varphi chi psi omega ' +
        'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega ' +
        'rightarrow leftarrow Rightarrow Leftarrow leftrightarrow Leftrightarrow to mapsto ' +
        'in notin subset subseteq supset cup cap forall exists mathbb mathcal mathrm ' +
        'mathbf mathit vec hat bar dot ddot overline cdots ddots ' +
        'lim log ln sin cos tan exp max min'
    ).split(' ')
);

/** Определение макроса: имя и где его тело стоит в коде */
interface MacroDefinition {
    command: string;
    at: number;
    bodyStart: number;
    bodyEnd: number;
}

const MACRO_HEAD =
    /\\(?:re)?newcommand\s*\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[\d\]\s*)?(?:\[[^\]]*\]\s*)?\{/g;

/** Закрывающая скобка группы, открытой в open, или -1 */
function groupEnd(code: string, open: number): number {
    let depth = 0;
    for (let at = open; at < code.length; at++) {
        const char = code[at];
        if (char === '\\') {
            at++;
            continue;
        }
        if (char === '{') {
            depth++;
        } else if (char === '}') {
            depth--;
            if (depth === 0) {
                return at;
            }
        }
    }
    return -1;
}

function macroDefinitions(code: string): MacroDefinition[] {
    return Array.from(code.matchAll(MACRO_HEAD)).flatMap((match) => {
        const open = match.index + match[0].length - 1;
        const close = groupEnd(code, open);
        return close < 0
            ? []
            : [
                  {
                      command: match[1] ?? match[2],
                      at: match.index,
                      bodyStart: open + 1,
                      bodyEnd: close,
                  },
              ];
    });
}

/** Первая команда формулы вне формул: с косой и смещением, или null */
function mathCommandOutsideMath(
    code: string,
    skip: [number, number][],
    withScripts: boolean
): { command: string; at: number } | null {
    // \ensuremath сам ставит формулу: его аргумент уже в ней
    const ensured = Array.from(
        code.matchAll(/\\ensuremath\s*\{/g),
        (match): [number, number] => [
            match.index,
            groupEnd(code, match.index + match[0].length - 1) + 1 ||
                code.length,
        ]
    );
    const ranges = [...mathRanges(code), ...skip, ...ensured];
    const inRange = (at: number) =>
        ranges.some(([from, to]) => at >= from && at < to);
    const token = withScripts ? /\\([A-Za-z]+)|[\^_]/g : /\\([A-Za-z]+)/g;
    for (const match of code.matchAll(token)) {
        if (inRange(match.index) || !isLineBreakAt(code, match.index)) {
            continue;
        }
        if (!match[1] || MATH_ONLY_COMMANDS.has(match[1])) {
            return { command: match[0], at: match.index };
        }
    }
    return null;
}

/** Где в коде определения макросов: там команды формул не в тексте */
const definitionRanges = (source: LatexSource): [number, number][] =>
    macroDefinitions(source.text).map((definition) => [
        definition.at,
        definition.bodyEnd + 1,
    ]);

/** Стоит ли макрос в тексте: вне формул и вне определений */
function usedInText(sources: LatexSource[], command: string): boolean {
    const use = new RegExp(String.raw`\\${command}(?![A-Za-z@])`, 'g');
    return sources.some((source) => {
        const skip = [...mathRanges(source.text), ...definitionRanges(source)];
        return Array.from(source.text.matchAll(use)).some(
            (found) =>
                !skip.some(
                    ([from, to]) => found.index >= from && found.index < to
                )
        );
    });
}

/**
 * GH-336: «Missing $ inserted» от команды формулы в тексте. Чаще всего она в
 * теле своего макроса, который потом стоит в тексте: такой макрос чинит
 * \ensuremath. Иначе показываем саму команду в тексте
 */
function mathInText(sources: LatexSource[]): LatexHint | null {
    const broken = sources.flatMap((source) =>
        macroDefinitions(source.text)
            .filter((definition) =>
                mathCommandOutsideMath(
                    source.text.slice(definition.bodyStart, definition.bodyEnd),
                    [],
                    true
                )
            )
            .filter((definition) => usedInText(sources, definition.command))
            .map((definition) => ({ definition, source }))
    );
    if (broken.length > 0) {
        const [first] = broken;
        return {
            kind: 'math_in_macro',
            fix: 'ensuremath',
            commands: broken.map(({ definition }) => definition.command),
            ...placeOf(first.source, first.definition.at),
        };
    }
    for (const source of sources) {
        const found = mathCommandOutsideMath(
            source.text,
            definitionRanges(source),
            false
        );
        if (found) {
            return {
                kind: 'math_command_in_text',
                command: found.command,
                ...placeOf(source, found.at),
            };
        }
    }
    return null;
}

/** Исправление: тело макросов из списка оборачивается в \ensuremath{…} */
export function wrapMacrosInEnsuremath(
    text: string,
    commands: string[]
): string {
    const inserts = macroDefinitions(latexCode(text))
        .filter((definition) => commands.includes(definition.command))
        .flatMap((definition) => [
            { at: definition.bodyStart, text: '\\ensuremath{' },
            { at: definition.bodyEnd, text: '}' },
        ]);
    return insertAt(text, inserts);
}

/** GH-328: «Unicode character α (U+03B1)»: символа нет в кодировке pdfLaTeX */
const UNICODE_CHARACTER = /Unicode character (.+?) \(U\+[0-9A-Fa-f]+\)/;
const CYRILLIC = /[А-Яа-яЁё]/;

/** Символы из ошибок «Unicode character …» по порядку, без повторов */
function unicodeCharacters(messages: string[]): string[] {
    const chars = messages.flatMap((message) => {
        const char = UNICODE_CHARACTER.exec(message)?.[1];
        return char ? [char] : [];
    });
    return [...new Set(chars)];
}

/** Сегменты, где ищутся символы: Markdown сервер тоже собирает LaTeX-ом */
function textSources(segments: Segment[]): LatexSource[] {
    return segments
        .map((segment, index) => ({ segment, index }))
        .filter(
            ({ segment }) => segment.type === 'latex' || segment.type === 'md'
        )
        .map(({ segment, index }) => sourceOf(index, segment.text));
}

const escapeRegExp = (text: string) =>
    text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Строки кириллицы для pdfLaTeX: те же, что в карточке «LaTeX заголовок» */
const CYRILLIC_ENCODING_LINES: { line: string; present: RegExp }[] = [
    {
        line: '\\usepackage[T2A]{fontenc}',
        present: /\\usepackage\s*\[[^\]]*\bT2A\b[^\]]*\]\s*\{fontenc\}/,
    },
    {
        line: '\\usepackage[utf8]{inputenc}',
        present: /\\usepackage\s*(\[[^\]]*\])?\s*\{inputenc\}/,
    },
    {
        line: '\\usepackage[english,russian]{babel}',
        present: /\\usepackage\s*(\[[^\]]*\])?\s*\{babel\}/,
    },
];

/** GH-328: строки кириллицы, которых нет в своей преамбуле */
export function missingCyrillicEncodingLines(segments: Segment[]): string {
    const sources = latexSources(segments);
    return CYRILLIC_ENCODING_LINES.filter(
        ({ present }) => !sources.some((source) => present.test(source.text))
    )
        .map(({ line }) => line)
        .join('\n');
}

/** Греческие буквы и частые знаки: их кнопка меняет на команды формул */
const MATH_SYMBOLS: Record<string, string> = {
    α: '\\alpha',
    β: '\\beta',
    γ: '\\gamma',
    δ: '\\delta',
    ε: '\\varepsilon',
    ζ: '\\zeta',
    η: '\\eta',
    θ: '\\theta',
    ι: '\\iota',
    κ: '\\kappa',
    λ: '\\lambda',
    μ: '\\mu',
    ν: '\\nu',
    ξ: '\\xi',
    π: '\\pi',
    ρ: '\\rho',
    σ: '\\sigma',
    ς: '\\varsigma',
    τ: '\\tau',
    υ: '\\upsilon',
    φ: '\\varphi',
    ϕ: '\\phi',
    χ: '\\chi',
    ψ: '\\psi',
    ω: '\\omega',
    Γ: '\\Gamma',
    Δ: '\\Delta',
    Θ: '\\Theta',
    Λ: '\\Lambda',
    Ξ: '\\Xi',
    Π: '\\Pi',
    Σ: '\\Sigma',
    Υ: '\\Upsilon',
    Φ: '\\Phi',
    Ψ: '\\Psi',
    Ω: '\\Omega',
    '×': '\\times',
    '±': '\\pm',
    '≤': '\\leq',
    '≥': '\\geq',
    '≠': '\\neq',
    '≈': '\\approx',
    '∞': '\\infty',
    '→': '\\to',
    '⋅': '\\cdot',
    '∑': '\\sum',
    '∫': '\\int',
    '√': '\\surd',
    '∂': '\\partial',
    '∇': '\\nabla',
    '∈': '\\in',
    '∉': '\\notin',
    '⇒': '\\Rightarrow',
    '⇔': '\\Leftrightarrow',
    '←': '\\leftarrow',
};

/**
 * GH-328: символы, которых pdfLaTeX не печатает. Греческие буквы и знаки
 * становятся командами формул ($\alpha$ в тексте, \alpha в формуле),
 * остальные (иероглифы, галочки, стрелки из ответов нейросетей) удаляются
 */
export function replaceUnicodeCharacters(
    text: string,
    chars: string[],
    /** В Markdown % не комментарий: символ за ним тоже меняется */
    markdown = false
): string {
    const code = markdown ? text : latexCode(text);
    const ranges = mathRanges(code);
    const inMath = (at: number) =>
        ranges.some(([from, to]) => at > from && at < to);
    const inserts: { at: number; end: number; text: string }[] = [];
    for (const char of chars) {
        for (const found of code.matchAll(
            new RegExp(escapeRegExp(char), 'gu')
        )) {
            const command = MATH_SYMBOLS[char];
            const end = found.index + char.length;
            // за командой буква продолжила бы её имя: \alphax
            const glue = /[A-Za-z]/.test(code[end] ?? '') ? ' ' : '';
            inserts.push({
                at: found.index,
                end,
                text: command
                    ? inMath(found.index)
                        ? `${command}${glue}`
                        : `$${command}$`
                    : '',
            });
        }
    }
    return [...inserts]
        .sort((a, b) => b.at - a.at)
        .reduce(
            (result, insert) =>
                `${result.slice(0, insert.at)}${insert.text}${result.slice(insert.end)}`,
            text
        );
}

/** Штрихи сразу за верхним индексом в формуле: 10^{-5}'' */
const PRIMES_AFTER_SUPERSCRIPT =
    /(\^\s*(?:\{[^{}]*\}|\\[A-Za-z]+|[^\s{}\\]))(\s*)(?=')/g;

function primesAfterSuperscript(code: string): number[] {
    const ranges = mathRanges(code);
    return Array.from(code.matchAll(PRIMES_AFTER_SUPERSCRIPT))
        .filter((match) =>
            ranges.some(([from, to]) => match.index >= from && match.index < to)
        )
        .map((match) => match.index + match[1].length);
}

/** Исправление: между степенью и штрихом встаёт {}: 10^{-5}{}'' */
export const separatePrimesFromSuperscript = (text: string): string =>
    insertAt(
        text,
        primesAfterSuperscript(latexCode(text)).map((at) => ({
            at,
            text: '{}',
        }))
    );

/** Тела lstlisting: там listings читает текст побайтово */
const LISTING_BODY =
    /\\begin\s*\{lstlisting\}(?:\[[^\]]*\])?([\s\S]*?)\\end\s*\{lstlisting\}/g;

/** Дефисы, кавычки и пробелы из скопированного текста и их замены из ASCII */
const LISTING_REPLACEMENTS: Record<string, string> = {
    '\u2010': '-',
    '\u2011': '-',
    '\u2012': '-',
    '\u2013': '-',
    '\u2014': '-',
    '\u2212': '-',
    '\u00A0': ' ',
    '\u2018': "'",
    '\u2019': "'",
    '\u201A': "'",
    '\u201C': '"',
    '\u201D': '"',
    '\u201E': '"',
    '\u2026': '...',
};

/**
 * Где в тексте сегмента тела листингов. Ищутся по коду без комментариев, а
 * само тело берётся из текста: в листинге % это текст программы, а не
 * комментарий LaTeX
 */
function listingBodies(text: string): { start: number; end: number }[] {
    return Array.from(latexCode(text).matchAll(LISTING_BODY), (listing) => {
        // тело начинается сразу за \begin{lstlisting} и его [параметрами]
        const head = LISTING_HEAD.exec(listing[0])?.[0].length ?? 0;
        const start = listing.index + head;
        return { start, end: start + listing[1].length };
    });
}

const LISTING_HEAD = /^\\begin\s*\{lstlisting\}(?:\[[^\]]*\])?/;

/** Кириллица в списке символов: одна запись на все буквы */
const CYRILLIC_SAMPLE = 'А–я';

/** Символы не из ASCII в листингах: смещение первого и сами символы */
function listingUnicode(
    sources: LatexSource[],
    texts: string[]
): { chars: string[]; segment: number; line: number } | null {
    const chars = new Set<string>();
    let place: { segment: number; line: number } | null = null;
    for (const [position, source] of sources.entries()) {
        const text = texts[position];
        for (const { start, end } of listingBodies(text)) {
            const body = text.slice(start, end);
            for (const found of body.matchAll(/[^\t\n\r\x20-\x7E]/gu)) {
                chars.add(CYRILLIC.test(found[0]) ? CYRILLIC_SAMPLE : found[0]);
                place ??= placeOf(source, start + found.index);
            }
        }
    }
    return place ? { chars: [...chars], ...place } : null;
}

/**
 * Кириллица для listings под pdfLaTeX: каждая буква командой T2A. Проверено
 * гостевой сборкой на проде 09.12.2026: {а}{{а}}1 зацикливается
 */
const CYRILLIC_LITERATE = (
    'а:a б:b в:v г:g д:d е:e ё:yo ж:zh з:z и:i й:ishrt к:k л:l м:m н:n о:o ' +
    'п:p р:r с:s т:t у:u ф:f х:h ц:c ч:ch ш:sh щ:shch ъ:hrdsn ы:ery ь:sftsn ' +
    'э:erev ю:yu я:ya'
)
    .split(' ')
    .map((pair) => {
        const [letter, name] = pair.split(':');
        return `{${letter}}{{\\cyr${name}}}1 {${letter.toUpperCase()}}{{\\CYR${name.toUpperCase()}}}1`;
    })
    .join(' ');

export const LISTINGS_CYRILLIC_LINE = `\\lstset{extendedchars=true,literate=${CYRILLIC_LITERATE}}`;

/** Исправление: в листингах особые дефисы и кавычки становятся обычными */
export function replaceListingCharacters(text: string): string {
    let result = text;
    for (const { start, end } of listingBodies(text).reverse()) {
        const body = result
            .slice(start, end)
            .replace(
                /[\u2010-\u2014\u2212\u00A0\u2018\u2019\u201A\u201C\u201D\u201E\u2026]/g,
                (char) => LISTING_REPLACEMENTS[char] ?? char
            );
        result = `${result.slice(0, start)}${body}${result.slice(end)}`;
    }
    return result;
}

/** Есть ли в листингах кириллица, а описания её для listings ещё нет */
export const needsListingsCyrillic = (segments: Segment[]): boolean => {
    const texts = segments
        .filter((segment) => segment.type === 'latex')
        .map((segment) => segment.text);
    return (
        !latexSources(segments).some((source) =>
            /\\cyra\b/.test(source.text)
        ) &&
        texts.some((text) =>
            listingBodies(text).some(({ start, end }) =>
                CYRILLIC.test(text.slice(start, end))
            )
        )
    );
};

/** «File `x.cls' not found» и «File `x.png' not found: using draft setting» */
/** Имя файла, которого нет: pdfLaTeX пишет «File `x' not found», XeLaTeX про картинку (GH-340) свою фразу */
const FILE_NOT_FOUND = [
    /File [`']([^`']+)' not found/,
    /Unable to load picture or PDF file '([^']+)'/,
];

const missingFileOf = (message: string): string | undefined =>
    FILE_NOT_FOUND.map((pattern) => pattern.exec(message)?.[1]).find(Boolean);

const withoutExtension = (path: string) => path.replace(/\.[^./]+$/, '');

/**
 * GH-340: файл проекта, который человек, видимо, и имел в виду: то же имя в
 * другом регистре или с другим расширением (fig.png вместо fig.jpg). Только
 * если такой ровно один, иначе выбирать за человека нельзя
 */
export function similarProjectFile(
    missing: string,
    files: readonly string[]
): string | undefined {
    const wanted = missing.replace(/^\.\//, '');
    if (files.includes(wanted)) {
        return undefined;
    }
    const lower = wanted.toLowerCase();
    const base = withoutExtension(wanted).toLowerCase();
    const candidates = files.filter(
        (file) =>
            file.toLowerCase() === lower ||
            withoutExtension(file).toLowerCase() === base
    );
    return candidates.length === 1 ? candidates[0] : undefined;
}

/** Окружения таблиц: внутри них \hline и \midrule на своём месте */
const TABLE_ENVIRONMENT =
    /^(tabular\*?|tabularx|tabulary|longtable\*?|array|supertabular|xtabular|tblr|longtblr|NiceTabular|tabu)$/;

/** Тело таблиц в коде сегмента: от \begin до \end, включая описание колонок */
function tableRanges(code: string): [number, number][] {
    const ranges: [number, number][] = [];
    const open: { name: string; at: number }[] = [];
    for (const token of code.matchAll(ENVIRONMENT_TOKEN)) {
        const [, kind, raw] = token;
        const name = raw.trim();
        if (!TABLE_ENVIRONMENT.test(name)) {
            continue;
        }
        if (kind === 'begin') {
            open.push({ name, at: token.index });
            continue;
        }
        const at = open.map((entry) => entry.name).lastIndexOf(name);
        if (at < 0) {
            continue;
        }
        // вложенная таблица лежит внутри внешней, отдельно её не считаем
        if (at === 0) {
            ranges.push([open[0].at, token.index]);
        }
        open.length = at;
    }
    if (open.length > 0) {
        ranges.push([open[0].at, code.length]);
    }
    return ranges;
}

const inRanges = (ranges: [number, number][], at: number) =>
    ranges.some(([from, to]) => at >= from && at < to);

/** Линии таблицы: вне таблицы TeX отвечает «Misplaced \noalign» */
const TABLE_RULE =
    /\\(hline|midrule|toprule|bottomrule|specialrule|cline|cmidrule)\b/g;

/** GH-340: \hline или \specialrule стоит вне таблицы */
function ruleOutsideTable(sources: LatexSource[]) {
    for (const source of sources) {
        const tables = tableRanges(source.text);
        for (const rule of source.text.matchAll(TABLE_RULE)) {
            if (!inRanges(tables, rule.index)) {
                return placeOf(source, rule.index);
            }
        }
    }
    return null;
}

/**
 * \centering в ячейке колонки p{} подменяет \\, и строка таблицы не
 * заканчивается: «Misplaced \noalign» и «Extra alignment tab». После него
 * нужен \arraybackslash
 */
const ALIGNMENT_IN_CELL =
    /\\(centering|raggedright|raggedleft)\b(?!\s*\\arraybackslash)/g;

function alignmentInTables(code: string): number[] {
    const tables = tableRanges(code);
    return Array.from(code.matchAll(ALIGNMENT_IN_CELL))
        .filter((match) => inRanges(tables, match.index))
        .map((match) => match.index + match[0].length);
}

function centeringInTable(sources: LatexSource[]) {
    for (const source of sources) {
        const [first] = alignmentInTables(source.text);
        if (first !== undefined) {
            return placeOf(source, first);
        }
    }
    return null;
}

/** Исправление: \arraybackslash после \centering и его соседей в таблицах */
export function addArraybackslash(text: string): string {
    const inserts = alignmentInTables(latexCode(text)).map((at) => ({
        at,
        text: '\\arraybackslash',
    }));
    return inserts.length ? insertAt(text, inserts) : text;
}

/**
 * GH-340: первая скобка, у которой нет пары: лишняя } или незакрытая {.
 * Чаще всего это строка многострочной команды, закомментированная через %:
 * комментарий уносит скобку с собой
 */
function unbalancedBrace(sources: LatexSource[]) {
    for (const source of sources) {
        const open: number[] = [];
        const code = source.text;
        for (let at = 0; at < code.length; at++) {
            if (code[at] === '\\') {
                at++;
                continue;
            }
            if (code[at] === '{') {
                open.push(at);
            } else if (code[at] === '}') {
                if (open.length === 0) {
                    return placeOf(source, at);
                }
                open.pop();
            }
        }
        if (open.length > 0) {
            return placeOf(source, open[open.length - 1]);
        }
    }
    return null;
}

/** GH-340: окружения, которые описывает пакет. Без пакета TeX пишет «Environment X undefined» */
const ENVIRONMENT_PACKAGES: Record<string, string> = {
    subfigure: 'subcaption',
    subtable: 'subcaption',
    wrapfigure: 'wrapfig',
    wraptable: 'wrapfig',
    tabularx: 'tabularx',
    longtable: 'longtable',
    multicols: 'multicol',
    lstlisting: 'listings',
    align: 'amsmath',
    'align*': 'amsmath',
    gather: 'amsmath',
    'gather*': 'amsmath',
    multline: 'amsmath',
    'multline*': 'amsmath',
    flalign: 'amsmath',
    'flalign*': 'amsmath',
    alignat: 'amsmath',
    'alignat*': 'amsmath',
    axis: 'pgfplots',
};

/** Параметр H у плавающих картинок и таблиц описывает пакет float */
const FLOAT_H = /\\begin\s*\{(figure|table)\*?\}\s*\[[^\]]*H[^\]]*\]/;

/** GH-349: в label= после \ русская буква, а не команда: \а) вместо \asbuk*) */
const CYRILLIC_LABEL = /label\s*=\s*\{?\s*\\([А-Яа-яЁё])(?![А-Яа-яЁёA-Za-z])/g;

/** Исправление: \а в label= становится \asbuk*, \А становится \Asbuk* */
export function replaceCyrillicLabels(text: string): string {
    const code = latexCode(text);
    const inserts = Array.from(code.matchAll(CYRILLIC_LABEL), (match) => {
        const letter = match[1];
        const end = match.index + match[0].length;
        return {
            at: end - letter.length - 1,
            end,
            text: letter === letter.toUpperCase() ? '\\Asbuk*' : '\\asbuk*',
        };
    });
    return [...inserts]
        .sort((a, b) => b.at - a.at)
        .reduce(
            (result, insert) =>
                `${result.slice(0, insert.at)}${insert.text}${result.slice(insert.end)}`,
            text
        );
}

/** Есть ли уже в коде \AddEnumerateCounter для \asbuk */
export const asbukCounterDefined = (segments: Segment[]): boolean =>
    latexSources(segments).some((source) => ASBUK_DEFINED.test(source.text));

/** Окружения, на которые чаще всего опечатываются */
const KNOWN_ENVIRONMENTS = (
    'itemize enumerate description figure table tabular tabularx longtable ' +
    'center flushleft flushright equation align gather multline split cases ' +
    'matrix pmatrix bmatrix vmatrix array verbatim quote quotation abstract ' +
    'minipage lstlisting tikzpicture axis thebibliography theorem lemma proof ' +
    'definition remark example frame columns column block subfigure wrapfigure'
).split(' ');

function editDistance(a: string, b: string): number {
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        for (let j = 1; j <= b.length; j++) {
            current[j] = Math.min(
                previous[j] + 1,
                current[j - 1] + 1,
                previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
        }
        previous = current;
    }
    return previous[b.length];
}

/** Известное окружение, на которое похоже неизвестное, или undefined */
export function nearestEnvironment(name: string): string | undefined {
    const bare = name.replace(/\*$/, '');
    // имя верное, а пакет с окружением не подключён (align без amsmath): менять нечего
    if (KNOWN_ENVIRONMENTS.includes(bare)) {
        return undefined;
    }
    // numerize от enumerate отличается на три правки: порог чуть меньше половины имени
    const limit = Math.max(1, Math.floor(bare.length * 0.4));
    let best: { name: string; distance: number } | undefined;
    for (const known of KNOWN_ENVIRONMENTS) {
        const distance = editDistance(bare, known);
        if (distance <= limit && (!best || distance < best.distance)) {
            best = { name: known, distance };
        }
    }
    return best ? `${best.name}${name.endsWith('*') ? '*' : ''}` : undefined;
}

/** Исправление: неизвестное окружение переименовывается в известное */
export function renameEnvironment(text: string, from: string, to: string) {
    const pattern = new RegExp(
        String.raw`(\\(?:begin|end)\s*\{)\s*${escapeRegExp(from)}\s*\}`,
        'g'
    );
    const code = latexCode(text);
    const inserts = Array.from(code.matchAll(pattern), (match) => ({
        at: match.index,
        end: match.index + match[0].length,
        text: `${match[1]}${to}}`,
    }));
    return [...inserts]
        .sort((a, b) => b.at - a.at)
        .reduce(
            (result, insert) =>
                `${result.slice(0, insert.at)}${insert.text}${result.slice(insert.end)}`,
            text
        );
}

/** fontspec подключён сам или через polyglossia, или шрифт задан явно */
const FONTSPEC_USED =
    /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(fontspec|polyglossia|unicode-math|fontsetup)\b[^}]*\}|\\set(main|sans|mono)font\b/;

/** XeLaTeX: «Missing character: There is no я ("44F) in font …» и ошибка polyglossia */
const MISSING_CYRILLIC_GLYPH =
    /Missing character: There is no [А-Яа-яЁё].*? in font \[?([^\]\s:.]+)/;
const POLYGLOSSIA_FONT = /The current main (roman|sans[\w -]*|monospace)/;

/** Семейства шрифтов без кириллицы по ошибкам XeLaTeX */
function fontsWithoutCyrillic(messages: string[]): FontFamily[] {
    const families = new Set<FontFamily>();
    for (const message of messages) {
        const font =
            POLYGLOSSIA_FONT.exec(message)?.[1] ??
            MISSING_CYRILLIC_GLYPH.exec(message)?.[1];
        if (!font) {
            continue;
        }
        families.add(
            /mono|tt/.test(font)
                ? 'mono'
                : /sans|ss/.test(font)
                  ? 'sans'
                  : 'main'
        );
    }
    return (['main', 'sans', 'mono'] as const).filter((family) =>
        families.has(family)
    );
}

/** Шрифты с кириллицей те же, что в шапке XeLaTeX карточки «LaTeX заголовок» */
const CYRILLIC_FONTS: Record<FontFamily, { command: string; font: string }> = {
    main: { command: 'setmainfont', font: 'CMU Serif' },
    sans: { command: 'setsansfont', font: 'CMU Sans Serif' },
    mono: { command: 'setmonofont', font: 'CMU Typewriter Text' },
};

/** Исправление: заданный шрифт семейства меняется на шрифт с кириллицей */
export function replaceFontCommands(text: string, fonts: FontFamily[]): string {
    let result = text;
    for (const family of fonts) {
        const { command, font } = CYRILLIC_FONTS[family];
        result = result.replace(
            new RegExp(
                String.raw`\\${command}\s*(\[[^\]]*\])?\s*\{[^}]*\}`,
                'g'
            ),
            `\\${command}{${font}}`
        );
    }
    return result;
}

/** Строки для шрифтов, которые ещё нигде не заданы, и fontspec, если его нет */
export function fontLines(segments: Segment[], fonts: FontFamily[]): string {
    const sources = latexSources(segments);
    const fontspec = sources.some((source) => FONTSPEC_USED.test(source.text))
        ? []
        : ['\\usepackage{fontspec}'];
    return fontspec
        .concat(
            fonts
                .filter(
                    (family) =>
                        !sources.some((source) =>
                            new RegExp(
                                String.raw`\\${CYRILLIC_FONTS[family].command}\b`
                            ).test(source.text)
                        )
                )
                .map(
                    (family) =>
                        `\\${CYRILLIC_FONTS[family].command}{${CYRILLIC_FONTS[family].font}}`
                )
        )
        .join('\n');
}

/** Преамбула для pdfLaTeX: кириллица через T2A или inputenc */
const PDFLATEX_ENCODING =
    /\\usepackage\s*\[[^\]]*\bT2A\b[^\]]*\]\s*\{fontenc\}|\\usepackage\s*(\[[^\]]*\])?\s*\{inputenc\}/;
/** fontspec подключён явно или шрифт задан командой fontspec */
const OWN_FONTSPEC =
    /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bfontspec\b[^}]*\}|\\set(main|sans|mono)font\b|\\newfontfamily\b/;
const POLYGLOSSIA =
    /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bpolyglossia\b[^}]*\}/;

/**
 * GH-313: документ написан для pdfLaTeX (T2A, inputenc), а fontspec тянет
 * только polyglossia. Переключать на XeLaTeX тут нельзя: там пропадёт
 * кириллица, нужно вместо polyglossia подключить babel
 */
export const pdflatexDocumentWithPolyglossia = (segments: Segment[]) => {
    const sources = latexSources(segments);
    const uses = (pattern: RegExp) =>
        sources.some((source) => pattern.test(source.text));
    return uses(POLYGLOSSIA) && uses(PDFLATEX_ENCODING) && !uses(OWN_FONTSPEC);
};

/** Строки polyglossia: подключение и выбор языков */
const POLYGLOSSIA_LINE =
    /^\s*\\(usepackage\s*(\[[^\]]*\])?\s*\{\s*polyglossia\s*\}|set(default|main|other)languages?\b).*$/;

/** Исправление: строки polyglossia уходят, babel ставит кнопка отдельно */
export const removePolyglossia = (text: string): string => {
    const code = latexCode(text).split('\n');
    const kept = text
        .split('\n')
        .filter((_, index) => !POLYGLOSSIA_LINE.test(code[index]));
    return kept.join('\n');
};

export const BABEL_LINE = '\\usepackage[english,russian]{babel}';

/** Нужен ли babel после того, как polyglossia убрана */
export const needsBabel = (segments: Segment[]): boolean =>
    !latexSources(segments).some((source) =>
        /\\usepackage\s*(\[[^\]]*\])?\s*\{babel\}/.test(source.text)
    );

/** Строка, которую добавляют в преамбулу кнопки подсказок */
export const TIKZ_PACKAGE_LINE = '\\usepackage{tikz}';

export function asbukCounterLines(segments: Segment[]): string {
    const used = new Set(
        latexSources(segments).flatMap((source) =>
            Array.from(source.text.matchAll(/\\(asbuk|Asbuk)\*/g), (m) => m[1])
        )
    );
    const lines = ['\\makeatletter'];
    if (used.has('asbuk')) {
        lines.push('\\AddEnumerateCounter{\\asbuk}{\\@asbuk}{б}');
    }
    if (used.has('Asbuk')) {
        lines.push('\\AddEnumerateCounter{\\Asbuk}{\\@Asbuk}{Б}');
    }
    lines.push('\\makeatother');
    return lines.join('\n');
}

/**
 * Вставляет строки прямо перед \begin{document} того сегмента, где он стоит.
 * null, если своей преамбулы нет
 */
export function insertBeforeBeginDocument(
    segments: Segment[],
    lines: string
): { index: number; text: string } | null {
    for (const [index, segment] of segments.entries()) {
        if (segment.type !== 'latex') {
            continue;
        }
        // у кода без комментариев те же смещения, что у текста
        const found = /\\begin\s*\{document\}/.exec(latexCode(segment.text));
        if (!found) {
            continue;
        }
        return {
            index,
            text: insertAt(segment.text, [
                { at: found.index, text: `${lines}\n` },
            ]),
        };
    }
    return null;
}

/** Текст подсказки: место в коде подставляется, если оно известно */
export function describeLatexHint(
    hint: LatexHint,
    texts: Translations['latex_hints']
): string {
    const place =
        hint.segment != null && hint.line != null
            ? texts.place
                  .replace('{segment}', String(hint.segment))
                  .replace('{line}', String(hint.line))
            : '';
    const text = place
        ? texts[hint.kind].replace('{place}', place)
        : texts[hint.kind].replace(/\s*\(\{place\}\)|（\{place\}）/, '');
    return text
        .split('{environment}')
        .join(hint.environment ?? '')
        .replace('{count}', String(hint.count ?? ''))
        .replace('{command}', hint.command ?? '')
        .replace('{chars}', (hint.chars ?? []).join(' '))
        .replace('{file}', hint.file ?? '')
        .replace('{suggestion}', hint.suggestion ?? '')
        .split('{package}')
        .join(hint.package ?? '')
        .replace(
            '{commands}',
            (hint.commands ?? []).map((command) => `\\${command}`).join(', ')
        );
}
