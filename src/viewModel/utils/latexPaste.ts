import type { SegmentType } from '../../model/domain.ts';

/**
 * GH-342: LaTeX, вставленный в «Простую формулу», молча превращается в
 * бессмысленную строку, а сборка считается успешной. Узнаём такой код по
 * командам, которых в формуле и Markdown не бывает
 */
const LATEX_IN_FORMULA =
    /\\begin\s*\{|\\documentclass\b|\\usepackage\b|\\(draw|filldraw|node)\b|\\(section|subsection|includegraphics)\b/;

/**
 * Окружения формул Markdown рисует сам, внутри $$…$$. Остальные \begin в
 * Markdown не работают: рисунок TikZ, таблица, список LaTeX
 */
const MARKDOWN_MATH_ENVIRONMENTS =
    'equation|align|gather|multline|split|cases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|array|aligned|gathered|alignat|flalign|eqnarray|subequations';

const LATEX_IN_MARKDOWN = new RegExp(
    String.raw`\\documentclass\b|\\usepackage\b|\\(draw|filldraw)\b|\\begin\s*\{(?!(${MARKDOWN_MATH_ENVIRONMENTS})\*?\})`
);

/** Похоже ли вставленное на код LaTeX, которому место в LaTeX-сегменте */
export function looksLikeLatexCode(
    text: string,
    segmentType: SegmentType | undefined
): boolean {
    if (segmentType === 'asciimath') {
        return LATEX_IN_FORMULA.test(text);
    }
    if (segmentType === 'md') {
        return LATEX_IN_MARKDOWN.test(text);
    }
    return false;
}
