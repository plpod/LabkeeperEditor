/**
 * GH-347: ссылки на переименованный файл или папку в тексте сегмента.
 * Раньше старое имя заменялось везде, где встречалось частью текста, и
 * переименование a.tex портило \input{data.tex}. Теперь имя меняется, только
 * когда стоит целым путём.
 *
 * Регулярки с lookbehind здесь нельзя: Safari до 16.4 не разбирает такой
 * чанк, поэтому границы проверяются руками по соседним символам
 */

/** Что может стоять перед путём: начало строки, скобка, пробел, кавычка или запятая */
const BEFORE_PATH = new Set(['{', '(', '[', ',', '"', "'"]);
/** Чем кончается путь файла: закрывающая скобка, запятая, пробел или кавычка */
const AFTER_PATH = new Set(['}', ')', ']', ',', '"', "'"]);

const isSpace = (char: string) => /\s/.test(char);

const isPathStart = (char: string | undefined) =>
    char === undefined || BEFORE_PATH.has(char) || isSpace(char);

const isPathEnd = (char: string | undefined) =>
    char === undefined || AFTER_PATH.has(char) || isSpace(char);

/**
 * Расширения, которые LaTeX дописывает сам: \input{intro}, \includegraphics{fig},
 * \bibliography{refs}, \usepackage{mystyle}, \documentclass{thesis}
 */
const IMPLICIT_EXTENSIONS = new Set([
    'tex',
    'png',
    'jpg',
    'jpeg',
    'pdf',
    'eps',
    'bib',
    'bst',
    'sty',
    'cls',
]);

export interface RenamedPath {
    /** Путь в проекте до переименования, у папки без косой черты в конце */
    from: string;
    to: string;
    kind: 'file' | 'folder';
}

export interface ReferenceContext {
    /**
     * Ссылка бывает адресом в хранилище, а там путь в проекте идёт сразу за
     * id проекта: .../<id>/img/a.png
     */
    projectId?: string;
    /** Пути остальных файлов проекта: ссылку без расширения правим, только если она однозначна */
    otherFilePaths?: readonly string[];
}

const splitExtension = (path: string): { base: string; extension: string } => {
    const slash = path.lastIndexOf('/');
    const dot = path.lastIndexOf('.');
    if (dot <= slash + 1) {
        return { base: path, extension: '' };
    }
    return { base: path.slice(0, dot), extension: path.slice(dot + 1) };
};

/** Путь начинается здесь: перед ним граница, ./ или адрес хранилища этого проекта */
function startsPath(text: string, at: number, projectId?: string): boolean {
    if (isPathStart(text[at - 1])) {
        return true;
    }
    if (text.slice(at - 2, at) === './' && isPathStart(text[at - 3])) {
        return true;
    }
    return Boolean(projectId) && text.slice(0, at).endsWith(`/${projectId}/`);
}

/**
 * Ссылка без расширения стоит аргументом LaTeX-команды: \cmd{...} или
 * \cmd[...]{...}, в том числе одним из списка через запятую
 */
function insideCommandArgument(text: string, start: number, end: number) {
    const open = text.lastIndexOf('{', start - 1);
    if (open < 0 || text.slice(open + 1, start).includes('}')) {
        return false;
    }
    const close = text.indexOf('}', end);
    if (close < 0 || text.slice(end, close).includes('{')) {
        return false;
    }
    const beforeBrace = text.slice(0, open).replace(/\[[^\]]*\]\s*$/, '');
    return /\\[A-Za-z]+\*?\s*$/.test(beforeBrace);
}

const isListBoundary = (char: string | undefined, brace: '{' | '}') =>
    char === brace || char === ',' || (char !== undefined && isSpace(char));

/** Заменяет вхождения needle, которые прошли проверку accept */
function replaceWhere(
    text: string,
    needle: string,
    replacement: string,
    accept: (start: number, end: number) => boolean
): string {
    if (!needle) {
        return text;
    }
    let result = '';
    let from = 0;
    for (
        let at = text.indexOf(needle);
        at >= 0;
        at = text.indexOf(needle, at + 1)
    ) {
        if (at < from) {
            continue;
        }
        const end = at + needle.length;
        if (!accept(at, end)) {
            continue;
        }
        result += text.slice(from, at) + replacement;
        from = end;
    }
    return result + text.slice(from);
}

/** Текст сегмента со ссылками на новый путь. Без ссылок возвращает тот же текст */
export function replaceFileReferences(
    text: string,
    renamed: RenamedPath,
    context: ReferenceContext = {}
): string {
    const { projectId, otherFilePaths = [] } = context;
    if (renamed.kind === 'folder') {
        // у папки дальше идёт остаток пути, проверять конец не нужно
        return replaceWhere(text, `${renamed.from}/`, `${renamed.to}/`, (at) =>
            startsPath(text, at, projectId)
        );
    }
    const result = replaceWhere(
        text,
        renamed.from,
        renamed.to,
        (at, end) => startsPath(text, at, projectId) && isPathEnd(text[end])
    );

    // ссылка без расширения: только если расширение не меняется, LaTeX его
    // дописывает сам и другого файла с тем же именем без расширения нет
    const before = splitExtension(renamed.from);
    const after = splitExtension(renamed.to);
    const sameExtension =
        before.extension !== '' &&
        before.extension.toLowerCase() === after.extension.toLowerCase();
    if (
        !sameExtension ||
        !IMPLICIT_EXTENSIONS.has(before.extension.toLowerCase()) ||
        otherFilePaths.some(
            (path) =>
                path !== renamed.from &&
                path !== renamed.to &&
                splitExtension(path).base === before.base
        )
    ) {
        return result;
    }
    const source = result;
    return replaceWhere(
        source,
        before.base,
        after.base,
        (at, end) =>
            isListBoundary(source[at - 1], '{') &&
            isListBoundary(source[end], '}') &&
            insideCommandArgument(source, at, end)
    );
}
