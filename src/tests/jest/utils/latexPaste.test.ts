import { looksLikeLatexCode } from '../../../viewModel/utils/latexPaste.ts';
import { ProgramService } from '../../../model/service/ProgramService.ts';
import { InMemoryProgramRepository } from '../../../model/repository/ProgramRepository.ts';

const TIKZ =
    '\\begin{tikzpicture}[scale=0.12, thick]\n  \\draw (0,0) rectangle (35,55);\n\\end{tikzpicture}';

describe('GH-342: код LaTeX во вставке', () => {
    test.each([
        TIKZ,
        '\\documentclass{article}',
        '\\usepackage{amsmath}',
        '\\draw (0,0) -- (1,1);',
        '\\begin{itemize}\n\\item a\n\\end{itemize}',
    ])('в «Простой формуле» узнаётся: %s', (text) => {
        expect(looksLikeLatexCode(text, 'asciimath')).toBe(true);
    });

    test.each(['x^2 + y^2 = r^2', 'sum_(i=1)^n i', 'a/b + sqrt(x)'])(
        'обычная формула не узнаётся: %s',
        (text) => {
            expect(looksLikeLatexCode(text, 'asciimath')).toBe(false);
        }
    );

    test('в Markdown формулы с \\begin{align} на своём месте', () => {
        expect(
            looksLikeLatexCode(
                '$$\\begin{align} a &= b \\\\ c &= d \\end{align}$$',
                'md'
            )
        ).toBe(false);
        expect(
            looksLikeLatexCode('$$\\begin{pmatrix} 1 \\end{pmatrix}$$', 'md')
        ).toBe(false);
        expect(looksLikeLatexCode(TIKZ, 'md')).toBe(true);
        expect(
            looksLikeLatexCode(
                '\\begin{tabular}{cc} a & b \\end{tabular}',
                'md'
            )
        ).toBe(true);
    });

    test('в LaTeX-сегменте и в вычислении не узнаётся', () => {
        expect(looksLikeLatexCode(TIKZ, 'latex')).toBe(false);
        expect(looksLikeLatexCode(TIKZ, 'computational')).toBe(false);
    });
});

describe('GH-342: смена типа сегмента', () => {
    test('меняет тип и отменяется одной правкой', () => {
        const service = new ProgramService(new InMemoryProgramRepository());
        service.addSegmentToLastPosition('asciimath');
        service.changeSegmentTextByPositionIndex(0, TIKZ);

        expect(service.changeSegmentType(0, 'latex')).toBe(true);
        expect(service.getCurrentProgram().segments[0]).toMatchObject({
            type: 'latex',
            text: TIKZ,
        });

        service.undo();
        expect(service.getCurrentProgram().segments[0].type).toBe('asciimath');
        service.redo();
        expect(service.getCurrentProgram().segments[0].type).toBe('latex');
        // тот же тип: правки нет
        expect(service.changeSegmentType(0, 'latex')).toBe(false);
    });
});
