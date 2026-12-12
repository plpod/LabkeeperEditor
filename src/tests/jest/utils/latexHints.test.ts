import {
    CompileErrorResult,
    LatexCompiler,
    Segment,
} from '../../../model/domain.ts';
import {
    addArraybackslash,
    asbukCounterLines,
    closeUnclosedEnvironment,
    detectLatexHints,
    escapeBracketsAfterBreak,
    fontLines,
    insertBeforeBeginDocument,
    LatexHint,
    LISTINGS_CYRILLIC_LINE,
    missingCyrillicEncodingLines,
    nearestEnvironment,
    needsListingsCyrillic,
    pdflatexDocumentWithPolyglossia,
    removePolyglossia,
    renameEnvironment,
    replaceCyrillicLabels,
    replaceFontCommands,
    replaceListingCharacters,
    replaceNonBreakingSpaces,
    replaceUnicodeCharacters,
    separatePrimesFromSuperscript,
    similarProjectFile,
    wrapCyrillicIndexes,
} from '../../../viewModel/utils/latexHints.ts';

/** GH-316: тексты ошибок сняты с сервера сборки 03.12.2026 гостевыми сборками на проде */

const latex = (...texts: string[]): Segment[] =>
    texts.map((text, index) => ({
        id: index + 1,
        type: 'latex',
        text,
        parameters: { visible: true },
    }));

const error = (latexErrorMessage: string, segmentId = 1, line = 0) =>
    ({
        code: 700,
        payload: { segmentId, line, latexErrorMessage },
    }) as unknown as CompileErrorResult;

const hints = (
    segments: Segment[],
    messages: string[],
    compiler?: LatexCompiler
): LatexHint[] =>
    detectLatexHints({
        segments,
        errors: messages.map((message) => error(message)),
        compiler,
    });

const kinds = (found: LatexHint[]) => found.map((hint) => hint.kind);

describe('1. \\\\ before [', () => {
    test('a bracket right after a line break is taken for a skip', () => {
        const found = hints(latex('Шапка\\\\[2026--2027 уч. г.]'), [
            '! Emergency stop.',
            'Illegal unit of measure (pt inserted).',
            "Package calc Error: `\\T2A\\cyrch ' invalid at this point.",
        ]);
        expect(found).toContainEqual({
            kind: 'bracket_after_line_break',
            fix: 'escape_bracket',
            segment: 1,
            line: 1,
        });
    });

    test('inside a macro the bracket comes with an argument: hint without a fix', () => {
        const found = hints(
            latex('\\newcommand{\\hdr}[2]{#1\\\\#2}\n\\hdr{A}{[2026--2027]}'),
            ['Illegal unit of measure (pt inserted).']
        );
        expect(found).toContainEqual({
            kind: 'bracket_after_line_break',
            segment: 1,
            line: 1,
        });
    });

    test('a real skip and display math are left alone', () => {
        expect(
            kinds(
                hints(latex('a\\\\[2pt]b\\\\[0.5\\baselineskip]c\\\\\\[x\\]'), [
                    'Illegal unit of measure (pt inserted).',
                ])
            )
        ).not.toContain('bracket_after_line_break');
    });

    test('the fix puts {} between \\\\ and [ and keeps real skips', () => {
        expect(
            escapeBracketsAfterBreak(
                'Шапка\\\\[2026] и \\\\ [x]\na\\\\[2pt] % \\\\[в комментарии]'
            )
        ).toBe(
            'Шапка\\\\{}[2026] и \\\\{} [x]\na\\\\[2pt] % \\\\[в комментарии]'
        );
    });
});

describe('2. TikZ without \\usepackage{tikz}', () => {
    const TIKZ =
        '\\begin{tikzpicture}\n  \\draw (0,0) rectangle (1,1);\n  \\node at (0.5,-0.3) {A};\n\\end{tikzpicture}';
    const TIKZ_ERRORS = [
        'Undefined control sequence.',
        'Undefined control sequence.',
        'LaTeX Error: \\begin{document} ended by \\end{tikzpicture}.',
        'LaTeX Error: Environment tikzpicture undefined.',
    ];

    test('is recognised and offers to add the package', () => {
        expect(hints(latex(TIKZ), TIKZ_ERRORS)).toContainEqual({
            kind: 'tikz_package_missing',
            fix: 'add_tikz',
            segment: 1,
            line: 1,
        });
    });

    test('a loaded tikz or pgfplots means another cause', () => {
        for (const preamble of [
            '\\usepackage{tikz}',
            '\\usepackage{amsmath,pgfplots}',
            '\\usepackage[siunitx]{circuitikz}',
        ]) {
            expect(
                kinds(hints(latex(preamble, TIKZ), TIKZ_ERRORS))
            ).not.toContain('tikz_package_missing');
        }
    });

    test('the package commented out does not count', () => {
        expect(
            kinds(hints(latex('% \\usepackage{tikz}', TIKZ), TIKZ_ERRORS))
        ).toContain('tikz_package_missing');
    });

    test('the package line goes right before \\begin{document}', () => {
        const segments = latex(
            '\\documentclass{article}\n% \\begin{document} в комментарии\n\\begin{document}',
            TIKZ
        );
        expect(
            insertBeforeBeginDocument(segments, '\\usepackage{tikz}')
        ).toEqual({
            index: 0,
            text: '\\documentclass{article}\n% \\begin{document} в комментарии\n\\usepackage{tikz}\n\\begin{document}',
        });
        expect(insertBeforeBeginDocument(latex(TIKZ), 'x')).toBeNull();
    });
});

describe('3. a second document', () => {
    const TWO =
        '\\documentclass{article}\n\\begin{document}\nFirst document.\n\\end{document}\n\\documentclass{article}\n\\begin{document}\nSecond document is lost.\n\\end{document}';

    test('text after \\end{document} is reported even when the build is clean', () => {
        expect(hints(latex(TWO), [])).toEqual([
            { kind: 'text_after_end_document', segment: 1, line: 4 },
        ]);
    });

    test('the rest may sit in the next segments', () => {
        expect(
            hints(
                latex(
                    '\\begin{document}\nA\n\\end{document}',
                    '% заметка',
                    'B'
                ),
                []
            )
        ).toEqual([{ kind: 'text_after_end_document', segment: 1, line: 3 }]);
    });

    test('comments and blank lines after the end are fine', () => {
        expect(
            hints(latex('\\begin{document}\nA\n\\end{document}\n\n% всё'), [])
        ).toEqual([]);
    });
});

describe('4. \\foreach with \\pgfmathsetmacro inside axis', () => {
    test('is recognised by the code when the build failed', () => {
        const code =
            '\\documentclass{article}\n\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.17}\n\\begin{document}\n\\begin{tikzpicture}\n\\begin{axis}[xmin=0,xmax=5]\n\\foreach \\x in {1,2,3} {\n  \\pgfmathsetmacro{\\y}{0.8*\\x}\n  \\draw (axis cs:\\x,0) rectangle (axis cs:\\x+0.5,\\y);\n}\n\\end{axis}\n\\end{tikzpicture}\n\\end{document}';
        const found = hints(latex(code), [
            'LaTeX Error: \\begin{tikzpicture} on input line 5 ended by \\end{document}.',
            'Extra }, or forgotten \\endgroup.',
            'Undefined control sequence.',
        ]);
        expect(found).toContainEqual({
            kind: 'foreach_in_axis',
            segment: 1,
            line: 6,
        });
        // окружения в коде закрыты, хоть сервер и пишет обратное
        expect(kinds(found)).not.toContain('unclosed_environment');
        expect(hints(latex(code), [])).toEqual([]);
    });
});

describe('5. label=\\asbuk* in enumitem', () => {
    const LIST =
        '\\documentclass{article}\n\\usepackage{enumitem}\n\\begin{document}\n\\begin{enumerate}[label=\\asbuk*)]\n\\item one\n\\end{enumerate}\n\\end{document}';

    test('offers to define the counter in the preamble', () => {
        expect(
            hints(latex(LIST), [
                "You can't use `\\relax' after \\the.",
                'Missing number, treated as zero.',
            ])
        ).toContainEqual({
            kind: 'asbuk_counter',
            fix: 'add_asbuk_counter',
            segment: 1,
            line: 4,
        });
        expect(asbukCounterLines(latex(LIST))).toBe(
            '\\makeatletter\n\\AddEnumerateCounter{\\asbuk}{\\@asbuk}{б}\n\\makeatother'
        );
    });

    test('a defined counter means another cause', () => {
        expect(
            kinds(
                hints(
                    latex(
                        LIST.replace(
                            '\\begin{document}',
                            '\\AddEnumerateCounter{\\asbuk}{\\@asbuk}{б}\n\\begin{document}'
                        )
                    ),
                    ["You can't use `\\relax' after \\the."]
                )
            )
        ).not.toContain('asbuk_counter');
    });
});

describe('6. an environment left open', () => {
    test('points to the line where it begins', () => {
        const found = hints(
            latex(
                '\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}\n\\begin{tikzpicture}\n\\draw (0,0) rectangle (1,1);\n\\end{document}'
            ),
            [
                'Missing } inserted.',
                'LaTeX Error: \\begin{tikzpicture} on input line 4 ended by \\end{document}.',
            ]
        );
        expect(found).toContainEqual({
            kind: 'unclosed_environment',
            fix: 'close_environment',
            environment: 'tikzpicture',
            segment: 1,
            line: 4,
        });
    });

    test('works across segments and ignores verbatim and comments', () => {
        const found = hints(
            latex(
                '\\begin{itemize}\n\\item one',
                '\\begin{verbatim}\n\\begin{table}\n\\end{verbatim}\n% \\begin{figure}',
                'Text'
            ),
            [
                'LaTeX Error: \\begin{itemize} on input line 27 ended by \\end{document}.',
            ]
        );
        expect(found).toEqual([
            {
                kind: 'unclosed_environment',
                fix: 'close_environment',
                environment: 'itemize',
                segment: 1,
                line: 1,
            },
        ]);
    });

    test('balanced environments give no hint', () => {
        expect(
            hints(latex('\\begin{itemize}', '\\item a\n\\end{itemize}'), [
                'Undefined control sequence.',
            ])
        ).toEqual([]);
    });
});

describe('comment 1. Cyrillic in an index under pdfLaTeX', () => {
    const FORMULA = '$\\bar{x}_в$ и $v^ср$';

    test('offers to wrap the index in \\text', () => {
        expect(
            hints(latex(FORMULA), [
                'Missing } inserted.',
                'Missing { inserted.',
            ])
        ).toEqual([
            {
                kind: 'cyrillic_index',
                fix: 'wrap_cyrillic_index',
                segment: 1,
                line: 1,
            },
        ]);
        expect(wrapCyrillicIndexes(`${FORMULA} % x_в`)).toBe(
            '$\\bar{x}_{\\text{в}}$ и $v^{\\text{ср}}$ % x_в'
        );
    });

    test('XeLaTeX reads Unicode itself: no hint', () => {
        expect(
            hints(latex(FORMULA), ['Missing } inserted.'], 'xelatex')
        ).toEqual([]);
    });
});

describe('comment 2. non-breaking spaces from a paste', () => {
    test('are counted and replaced', () => {
        const code =
            '\\begin{axis}[\u00a0\u00a0axis lines=middle]\n\\end{axis}';
        expect(
            hints(latex(code), [
                "Package pgfkeys Error: I do not know the key '/tikz/  axis lines'",
            ])
        ).toContainEqual({
            kind: 'non_breaking_spaces',
            fix: 'replace_nbsp',
            count: 2,
            segment: 1,
            line: 1,
        });
        expect(replaceNonBreakingSpaces('a\u00a0b\u202fc\u2007d')).toBe(
            'a b c d'
        );
    });

    test('without errors they are not a problem', () => {
        expect(hints(latex('a\u00a0b'), [])).toEqual([]);
    });
});

describe('comment 3. preamble and document body mixed', () => {
    test('text before \\begin{document}', () => {
        expect(
            kinds(
                hints(
                    latex('\\documentclass{article}\nText\n\\end{document}'),
                    ['LaTeX Error: Missing \\begin{document}.']
                )
            )
        ).toEqual(['text_before_begin_document']);
    });

    test('a package without a preamble of its own', () => {
        expect(
            kinds(
                hints(
                    latex(
                        '\\usepackage{tikz}\n\\begin{tikzpicture}\\end{tikzpicture}'
                    ),
                    [
                        'LaTeX Error: \\usepackage before \\documentclass.',
                        'LaTeX Error: Missing \\begin{document}.',
                    ]
                )
            )
        ).toEqual(['package_without_preamble']);
    });

    test('a whole document with its preamble inside another', () => {
        expect(
            hints(
                latex(
                    '\\documentclass{article}\n\\begin{document}\nIntro',
                    '\\documentclass{article}\n\\usepackage{amsmath}\nInner'
                ),
                ['LaTeX Error: Can be used only in preamble.']
            )
        ).toEqual([{ kind: 'preamble_in_body', segment: 2, line: 1 }]);
    });
});

test('markdown and computation segments are not LaTeX code', () => {
    expect(
        detectLatexHints({
            segments: [
                {
                    id: 1,
                    type: 'md',
                    text: 'x_в \u00a0',
                    parameters: { visible: true },
                },
            ],
            errors: [error('Missing } inserted.')],
        })
    ).toEqual([]);
});

// случаи из ревью
describe('edge cases', () => {
    test('a skip with a decimal comma is a real skip', () => {
        expect(
            kinds(
                hints(latex('a\\\\[0,5cm]b\\\\[ ,5em]'), [
                    'Illegal unit of measure (pt inserted).',
                ])
            )
        ).not.toContain('bracket_after_line_break');
        expect(escapeBracketsAfterBreak('a\\\\[0,5cm]b')).toBe('a\\\\[0,5cm]b');
    });

    test('[ on the next line after \\\\ is found and fixed', () => {
        const table = 'a & b \\\\\n[0,1] & c \\\\';
        expect(
            hints(latex(table), ['Illegal unit of measure (pt inserted).'])
        ).toContainEqual({
            kind: 'bracket_after_line_break',
            fix: 'escape_bracket',
            segment: 1,
            line: 1,
        });
        expect(escapeBracketsAfterBreak(table)).toBe(
            'a & b \\\\{}\n[0,1] & c \\\\'
        );
    });

    test('a Cyrillic underscore outside formulas is not an index', () => {
        const text =
            '\\includegraphics{рис_схема.png}\n\\label{eq_скорость}\n$v_ср$ и \\[ a^в \\] и \\begin{equation} x_м \\end{equation}';
        expect(wrapCyrillicIndexes(text)).toBe(
            '\\includegraphics{рис_схема.png}\n\\label{eq_скорость}\n$v_{\\text{ср}}$ и \\[ a^{\\text{в}} \\] и \\begin{equation} x_{\\text{м}} \\end{equation}'
        );
        expect(
            kinds(
                hints(latex('\\includegraphics{рис_схема.png}'), [
                    'Missing { inserted.',
                ])
            )
        ).toEqual([]);
        // \$ это знак доллара, а не начало формулы
        expect(wrapCyrillicIndexes('цена \\$5 за файл_а.txt')).toBe(
            'цена \\$5 за файл_а.txt'
        );
    });

    test('without amsmath the index gets \\textrm', () => {
        expect(wrapCyrillicIndexes('$x_в$', '\\textrm')).toBe(
            '$x_{\\textrm{в}}$'
        );
    });

    test('classes and packages that load TikZ themselves count as loaded', () => {
        for (const preamble of [
            '\\documentclass[tikz,border=2pt]{standalone}',
            '\\usepackage{tkz-euclide}',
            '\\usepackage{chemfig}',
        ]) {
            expect(
                kinds(
                    hints(
                        latex(
                            `${preamble}\n\\begin{tikzpicture}\\end{tikzpicture}`
                        ),
                        ['Undefined control sequence.']
                    )
                )
            ).not.toContain('tikz_package_missing');
        }
    });

    test('a package goes right before \\begin{document} on the same line', () => {
        expect(
            insertBeforeBeginDocument(
                latex('\\documentclass{article}\\begin{document}Hi'),
                '\\usepackage{tikz}'
            )
        ).toEqual({
            index: 0,
            text: '\\documentclass{article}\\usepackage{tikz}\n\\begin{document}Hi',
        });
    });
});

// GH-336: тексты ошибок сняты гостевой сборкой на проде 09.12.2026
describe('GH-336 already defined and formula commands in text', () => {
    const BABEL_PROB = [
        '\\documentclass{article}',
        '\\usepackage[T2A]{fontenc}',
        '\\usepackage[utf8]{inputenc}',
        '\\usepackage[russian]{babel}',
        '\\usepackage{amssymb}',
        '\\newcommand{\\Prob}{\\mathbb{P}}',
        '\\begin{document}',
        '$\\Prob(A)$',
        '\\end{document}',
    ].join('\n');

    test('own macro defined by a package: \\renewcommand at its line', () => {
        expect(
            hints(latex(BABEL_PROB), [
                'LaTeX Error: Command \\Prob already defined.',
            ])
        ).toContainEqual({
            kind: 'command_already_defined',
            fix: 'renewcommand',
            commands: ['Prob'],
            segment: 1,
            line: 6,
        });
    });

    test('newtxmath with amssymb: amssymb goes away', () => {
        const found = hints(
            latex(
                '\\documentclass{article}\n\\usepackage{newtxmath}\n\\usepackage{amssymb}\n\\begin{document}\n$x$\n\\end{document}'
            ),
            ['LaTeX Error: Command \\Bbbk already defined.']
        );
        expect(found).toContainEqual({
            kind: 'amssymb_conflict',
            fix: 'remove_amssymb',
            segment: 1,
            line: 3,
        });
        expect(kinds(found)).not.toContain('command_already_defined');
    });

    const NS = [
        '\\documentclass{article}',
        '\\usepackage{amsmath}',
        '\\newcommand{\\Ns}{\\text{N}\\cdot\\text{s/m}}',
        '\\begin{document}',
        '\\begin{itemize}',
        '\\item b [\\Ns] damping',
        '\\end{itemize}',
        '\\end{document}',
    ].join('\n');

    test('macro with \\cdot used in text: \\ensuremath at its definition', () => {
        expect(
            hints(latex(NS), [
                'Missing $ inserted.',
                'LaTeX Error: Command \\end{itemize} invalid in math mode.',
            ])
        ).toContainEqual({
            kind: 'math_in_macro',
            fix: 'ensuremath',
            commands: ['Ns'],
            segment: 1,
            line: 3,
        });
    });

    test('macro used only in formulas is fine', () => {
        const onlyInMath = NS.replace('[\\Ns]', '$[\\Ns]$');
        expect(
            kinds(hints(latex(onlyInMath), ['Missing $ inserted.']))
        ).not.toContain('math_in_macro');
    });

    test('macro already wrapped in \\ensuremath is fine', () => {
        const ensured = NS.replace(
            '{\\text{N}\\cdot\\text{s/m}}',
            '{\\ensuremath{\\text{N}\\cdot\\text{s/m}}}'
        );
        expect(
            kinds(hints(latex(ensured), ['Missing $ inserted.']))
        ).not.toContain('math_in_macro');
    });

    test('formula command right in the text: its line, no fix', () => {
        expect(
            hints(latex('Сила $F$ равна m \\cdot a, а $a$ ускорение.'), [
                'Missing $ inserted.',
            ])
        ).toContainEqual({
            kind: 'math_command_in_text',
            command: '\\cdot',
            segment: 1,
            line: 1,
        });
    });

    test('\\underline and \\vdots work in text too and are not blamed', () => {
        expect(
            hints(latex('Сила $F$ \\underline{важна}, \\vdots и m \\cdot a.'), [
                'Missing $ inserted.',
            ])
        ).toContainEqual(
            expect.objectContaining({
                kind: 'math_command_in_text',
                command: '\\cdot',
            })
        );
    });

    test('formula commands inside formulas and \\ensuremath give no hint', () => {
        expect(
            kinds(
                hints(
                    latex(
                        '$a \\cdot b$, \\[ \\alpha \\] и \\ensuremath{\\beta}\n\\begin{equation}\\sum x\\end{equation}'
                    ),
                    ['Missing $ inserted.']
                )
            )
        ).not.toContain('math_command_in_text');
    });

    test('without the error there is no hint', () => {
        expect(kinds(hints(latex(NS), []))).not.toContain('math_in_macro');
    });
});

// GH-328: тексты ошибок сняты гостевой сборкой на проде 09.12.2026
describe('GH-328 five more frequent LaTeX errors', () => {
    const PREAMBLE =
        '\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\usepackage[T2A]{fontenc}\n\\usepackage[russian]{babel}\n\\usepackage{listings}\n\\begin{document}';

    test('Cyrillic without T2A comes first and adds the encoding lines', () => {
        const found = hints(
            latex(
                '\\documentclass{article}\n\\begin{document}\nПривет, «мир»\n\\end{document}'
            ),
            [
                'LaTeX Error: Unicode character П (U+041F)',
                'LaTeX Error: Command \\guillemotleft unavailable in encoding OT1.',
                'LaTeX Error: Unicode character р (U+0440)',
            ]
        );
        expect(found[0]).toEqual({
            kind: 'cyrillic_without_t2a',
            fix: 'add_cyrillic_encoding',
            segment: 1,
            line: 3,
        });
        expect(kinds(found)).not.toContain('unicode_character');
        expect(
            missingCyrillicEncodingLines(
                latex(
                    '\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\begin{document}'
                )
            )
        ).toBe(
            '\\usepackage[T2A]{fontenc}\n\\usepackage[english,russian]{babel}'
        );
    });

    test('Greek letters and symbols: one hint with the characters', () => {
        const found = hints(
            latex(`${PREAMBLE}\nЗвёзды α и β. Текст相近. Проверено ✓.`),
            [
                'LaTeX Error: Unicode character α (U+03B1)',
                'LaTeX Error: Unicode character β (U+03B2)',
                'LaTeX Error: Unicode character 相 (U+76F8)',
                'LaTeX Error: Unicode character ✓ (U+2713)',
            ]
        );
        expect(found).toContainEqual({
            kind: 'unicode_character',
            fix: 'replace_unicode',
            chars: ['α', 'β', '相', '✓'],
            segment: 1,
            line: 7,
        });
    });

    test('a character from a Markdown segment is found there too', () => {
        const segments: Segment[] = [
            ...latex(PREAMBLE),
            {
                id: 2,
                type: 'md',
                text: 'Список ►',
                parameters: { visible: true },
            },
        ];
        expect(
            hints(segments, ['LaTeX Error: Unicode character ► (U+25BA)'])
        ).toContainEqual(expect.objectContaining({ segment: 2, line: 1 }));
    });

    test('Greek becomes formula commands, other characters go away', () => {
        expect(
            replaceUnicodeCharacters('Звёзды α и β; $x = α^2$. Текст相近 ✓', [
                'α',
                'β',
                '相',
                '✓',
            ])
        ).toBe('Звёзды $\\alpha$ и $\\beta$; $x = \\alpha^2$. Текст近 ');
    });

    test('Double superscript after a power gets {} before the primes', () => {
        const text = `${PREAMBLE}\nточность $2 \\cdot 10^{-5}''$.`;
        expect(hints(latex(text), ['Double superscript.'])).toContainEqual({
            kind: 'double_superscript',
            fix: 'fix_double_superscript',
            segment: 1,
            line: 7,
        });
        expect(separatePrimesFromSuperscript("$10^{-5}''$ и $x^2'$")).toBe(
            "$10^{-5}{}''$ и $x^2{}'$"
        );
        // штрих вне формулы трогать нельзя
        expect(separatePrimesFromSuperscript("rock'n'roll ^'")).toBe(
            "rock'n'roll ^'"
        );
    });

    const LISTING = `${PREAMBLE}\n\\begin{lstlisting}[language=Python]\nplt.title('open\u2011loop')\n# Расчёт\n\\end{lstlisting}`;

    test('non-ASCII in a listing: the characters and the first place', () => {
        expect(
            hints(latex(LISTING), [
                'LaTeX Error: Invalid UTF-8 byte "80.',
                'LaTeX Error: Invalid UTF-8 byte sequence (\\lst@EC).',
            ])
        ).toContainEqual({
            kind: 'listing_unicode',
            fix: 'fix_listings',
            chars: ['\u2011', 'А–я'],
            segment: 1,
            line: 8,
        });
    });

    test('listings: hyphens become plain, Cyrillic needs the description', () => {
        expect(replaceListingCharacters(LISTING)).toContain(
            "plt.title('open-loop')"
        );
        expect(replaceListingCharacters(LISTING)).toContain('# Расчёт');
        expect(needsListingsCyrillic(latex(LISTING))).toBe(true);
        expect(
            needsListingsCyrillic(
                latex(`${LISTINGS_CYRILLIC_LINE}\n${LISTING}`)
            )
        ).toBe(false);
        expect(LISTINGS_CYRILLIC_LINE).toContain(
            '{я}{{\\cyrya}}1 {Я}{{\\CYRYA}}1'
        );
    });

    test('a file that is not in the project: class or picture', () => {
        expect(
            hints(
                latex('\\documentclass{mospolytech-report}\n\\begin{document}'),
                ["LaTeX Error: File `mospolytech-report.cls' not found."]
            )
        ).toContainEqual({
            kind: 'file_not_found',
            fix: 'open_files',
            file: 'mospolytech-report.cls',
            segment: 1,
            line: 1,
        });
        expect(
            hints(latex(`${PREAMBLE}\n\\includegraphics{missing.png}`), [
                "Package pdftex.def Error: File `missing.png' not found: using draft setting.",
            ])
        ).toContainEqual(
            expect.objectContaining({ file: 'missing.png', line: 7 })
        );
    });

    test('a misspelt environment gets the nearest known one', () => {
        const text = `${PREAMBLE}\n\\begin{numerize}\n\\item a\n\\end{numerize}`;
        expect(
            hints(latex(text), ['LaTeX Error: Environment numerize undefined.'])
        ).toContainEqual({
            kind: 'unknown_environment',
            fix: 'rename_environment',
            environment: 'numerize',
            suggestion: 'enumerate',
            segment: 1,
            line: 7,
        });
        expect(renameEnvironment(text, 'numerize', 'enumerate')).toBe(
            `${PREAMBLE}\n\\begin{enumerate}\n\\item a\n\\end{enumerate}`
        );
        expect(nearestEnvironment('mycustomenv')).toBeUndefined();
        expect(nearestEnvironment('figur*')).toBe('figure*');
    });

    test('XeLaTeX with polyglossia: the monospace font gets Cyrillic', () => {
        const segments = latex(
            '\\documentclass{article}\n\\usepackage{polyglossia}\n\\setdefaultlanguage{russian}\n\\setmainfont{CMU Serif}\n\\begin{document}\nПривет \\texttt{код}\n\\end{document}'
        );
        const found = hints(
            segments,
            [
                'Missing character: There is no о (U+043E) in font [lmmono10-regular]:.',
                'Package polyglossia Error: The current main monospace font,',
            ],
            'xelatex'
        );
        expect(found).toContainEqual({
            kind: 'font_without_cyrillic',
            fix: 'set_cyrillic_fonts',
            fonts: ['mono'],
        });
        expect(fontLines(segments, ['main', 'mono'])).toBe(
            '\\setmonofont{CMU Typewriter Text}'
        );
        expect(
            replaceFontCommands('\\setmainfont[Ligatures=TeX]{Arial}', ['main'])
        ).toBe('\\setmainfont{CMU Serif}');
    });
});

// GH-313: тексты ошибок сняты гостевой сборкой на проде 09.12.2026
describe('GH-313 pdfLaTeX document under XeLaTeX and back', () => {
    const FOR_PDFLATEX =
        '\\documentclass{report}\n\\usepackage[T2A]{fontenc}\n\\usepackage[utf8]{inputenc}\n\\usepackage[russian]{babel}\n\\begin{document}\nПривет\n\\end{document}';

    test('XeLaTeX drops Cyrillic of a pdfLaTeX preamble: switch back', () => {
        const found = hints(
            latex(FOR_PDFLATEX),
            [
                'Missing character: There is no П ("41F) in font larm1000.',
                'Missing character: There is no и ("438) in font larm1000.',
            ],
            'xelatex'
        );
        expect(found).toContainEqual({
            kind: 'back_to_pdflatex',
            fix: 'use_pdflatex',
        });
        expect(kinds(found)).not.toContain('font_without_cyrillic');
    });

    test('T2A breaking in t2aenc.dfu under XeLaTeX: switch back too', () => {
        expect(
            kinds(
                detectLatexHints({
                    segments: latex(FOR_PDFLATEX),
                    errors: [
                        {
                            code: 700,
                            payload: {
                                segmentId: null,
                                line: 46,
                                latexFile:
                                    'usr/local/texlive/2025/texmf-dist/tex/latex/base/t2aenc.dfu',
                                latexErrorMessage:
                                    'Undefined control sequence.',
                            },
                        } as unknown as CompileErrorResult,
                    ],
                    compiler: 'xelatex',
                })
            )
        ).toContain('back_to_pdflatex');
    });

    test('no Cyrillic setup at all under XeLaTeX: fontspec and CMU fonts', () => {
        const segments = latex(
            '\\documentclass{article}\n\\begin{document}\nПривет\n\\end{document}'
        );
        expect(
            hints(
                segments,
                [
                    'Missing character: There is no П (U+041F) in font [lmroman10-regular]:.',
                ],
                'xelatex'
            )
        ).toContainEqual({
            kind: 'font_without_cyrillic',
            fix: 'set_cyrillic_fonts',
            fonts: ['main'],
        });
        expect(fontLines(segments, ['main'])).toBe(
            '\\usepackage{fontspec}\n\\setmainfont{CMU Serif}'
        );
    });

    const POLYGLOSSIA_FOR_PDFLATEX =
        '\\documentclass{report}\n\\usepackage[T2A]{fontenc}\n\\usepackage[utf8]{inputenc}\n\\usepackage{polyglossia}\n\\setdefaultlanguage{russian}\n\\setotherlanguage{english}\n\\begin{document}\nПривет\n\\end{document}';
    const FONTSPEC_ERROR =
        'Package fontspec Error: The fontspec package requires either XeTeX or LuaTeX.';

    test('polyglossia in a pdfLaTeX preamble: babel instead of XeLaTeX', () => {
        expect(
            hints(latex(POLYGLOSSIA_FOR_PDFLATEX), [FONTSPEC_ERROR])
        ).toContainEqual({
            kind: 'polyglossia_with_pdflatex',
            fix: 'replace_polyglossia',
            segment: 1,
            line: 4,
        });
        expect(
            pdflatexDocumentWithPolyglossia(latex(POLYGLOSSIA_FOR_PDFLATEX))
        ).toBe(true);
    });

    test('polyglossia with its own fonts is a XeLaTeX document', () => {
        const xelatexDocument = POLYGLOSSIA_FOR_PDFLATEX.replace(
            '\\setdefaultlanguage{russian}',
            '\\setdefaultlanguage{russian}\n\\setmainfont{CMU Serif}'
        );
        expect(
            kinds(hints(latex(xelatexDocument), [FONTSPEC_ERROR]))
        ).not.toContain('polyglossia_with_pdflatex');
        expect(pdflatexDocumentWithPolyglossia(latex(xelatexDocument))).toBe(
            false
        );
    });

    test('polyglossia lines go away', () => {
        expect(removePolyglossia(POLYGLOSSIA_FOR_PDFLATEX)).toBe(
            '\\documentclass{report}\n\\usepackage[T2A]{fontenc}\n\\usepackage[utf8]{inputenc}\n\\begin{document}\nПривет\n\\end{document}'
        );
    });
});

// GH-328: случаи на границах, где подсказку легко дать неверно
describe('GH-328 edge cases', () => {
    test('in Markdown % is text: a character after it is replaced too', () => {
        expect(replaceUnicodeCharacters('Рост 50% ✓', ['✓'], true)).toBe(
            'Рост 50% '
        );
        // в LaTeX за % комментарий, его не трогаем
        expect(replaceUnicodeCharacters('Рост 50% ✓', ['✓'])).toBe(
            'Рост 50% ✓'
        );
    });

    test('a command in a formula gets a space only before a letter', () => {
        expect(replaceUnicodeCharacters('$αx + α^2 + {α}$', ['α'])).toBe(
            '$\\alpha x + \\alpha^2 + {\\alpha}$'
        );
    });

    test('the fix does not touch spaces after other commands', () => {
        const listing =
            '\\begin{lstlisting}\nprint("\\n )")\n\\end{lstlisting}\nα';
        expect(replaceUnicodeCharacters(listing, ['α'])).toBe(
            '\\begin{lstlisting}\nprint("\\n )")\n\\end{lstlisting}\n$\\alpha$'
        );
    });

    test('a known environment from a missing package gets no rename', () => {
        expect(nearestEnvironment('align')).toBeUndefined();
        expect(nearestEnvironment('align*')).toBeUndefined();
        const found = hints(latex('\\begin{align}\nx\n\\end{align}'), [
            'LaTeX Error: Environment align undefined.',
        ]);
        // GH-340: пакет окружения известен, поэтому он и назван
        expect(found).toContainEqual({
            kind: 'package_missing',
            fix: 'add_package',
            package: 'amsmath',
            environment: 'align',
            segment: 1,
            line: 1,
        });
        expect(kinds(found)).not.toContain('unknown_environment');
    });

    test('listing characters right at the start and the end of the body are found and fixed', () => {
        const text =
            '\\begin{lstlisting}[language=Python]\n\u2014 a\nb \u2011\n\\end{lstlisting}\n\u2014 outside';
        expect(replaceListingCharacters(text)).toBe(
            '\\begin{lstlisting}[language=Python]\n- a\nb -\n\\end{lstlisting}\n\u2014 outside'
        );
        expect(
            hints(latex(text), ['LaTeX Error: Invalid UTF-8 byte "80.'])
        ).toContainEqual(
            expect.objectContaining({
                kind: 'listing_unicode',
                chars: ['\u2014', '\u2011'],
                line: 2,
            })
        );
    });

    test('a project of Markdown segments only gets the character hint', () => {
        const segments: Segment[] = [
            {
                id: 1,
                type: 'md',
                text: 'Готово ✓',
                parameters: { visible: true },
            },
        ];
        expect(
            kinds(
                hints(segments, ['LaTeX Error: Unicode character ✓ (U+2713)'])
            )
        ).toEqual(['unicode_character']);
    });

    test('Cyrillic in a MATLAB listing after % still needs the description', () => {
        const matlab =
            '\\begin{lstlisting}\nx = 1; % Расчёт\n\\end{lstlisting}';
        expect(needsListingsCyrillic(latex(matlab))).toBe(true);
        expect(
            hints(latex(matlab), ['LaTeX Error: Invalid UTF-8 byte "A0.'])
        ).toContainEqual(expect.objectContaining({ chars: ['А–я'] }));
    });
});

describe('GH-340: файл не найден', () => {
    const DOC =
        '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{fig.png}\n\\end{document}';

    test('рядом тот же файл с другим расширением: кнопка замены', () => {
        const found = detectLatexHints({
            segments: latex(DOC),
            errors: [
                error(
                    "Package pdftex.def Error: File `fig.png' not found: using draft setting."
                ),
            ],
            files: ['fig.jpg', 'other.png'],
        });
        expect(found).toContainEqual({
            kind: 'file_not_found',
            fix: 'replace_file_name',
            file: 'fig.png',
            suggestion: 'fig.jpg',
            segment: 1,
            line: 4,
        });
    });

    test('похожего файла нет или их два: открыть файлы', () => {
        for (const files of [[], ['fig.jpg', 'fig.pdf']]) {
            const found = detectLatexHints({
                segments: latex(DOC),
                errors: [error("LaTeX Error: File `fig.png' not found.")],
                files,
            });
            expect(found).toContainEqual(
                expect.objectContaining({
                    kind: 'file_not_found',
                    fix: 'open_files',
                })
            );
        }
    });

    test('другой регистр и папка', () => {
        expect(similarProjectFile('Fig.PNG', ['fig.png'])).toBe('fig.png');
        expect(similarProjectFile('img/fig.png', ['img/fig.jpg'])).toBe(
            'img/fig.jpg'
        );
        expect(similarProjectFile('img/fig.png', ['fig.png'])).toBeUndefined();
        expect(similarProjectFile('fig.png', ['fig.png'])).toBeUndefined();
    });

    test('XeLaTeX пишет о картинке своей фразой', () => {
        const found = hints(
            latex(
                '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics[width=3cm]{logo.png}\n\\end{document}'
            ),
            [
                "Unable to load picture or PDF file 'logo.png'.",
                'Package graphics Error: Division by 0.',
            ],
            'xelatex'
        );
        expect(found).toContainEqual(
            expect.objectContaining({
                kind: 'file_not_found',
                file: 'logo.png',
                line: 4,
            })
        );
    });
});

describe('GH-340: неизвестное окружение', () => {
    const DOC =
        '\\documentclass{article}\n\\begin{document}\n\\begin{numerize}\n\\item one\n\\end{document}';

    test('numerize: предложение enumerate без совета дописать \\end', () => {
        const found = hints(latex(DOC), [
            'LaTeX Error: Environment numerize undefined.',
            'LaTeX Error: \\begin{numerize} on input line 3 ended by \\end{document}.',
        ]);
        expect(found).toContainEqual(
            expect.objectContaining({
                kind: 'unknown_environment',
                suggestion: 'enumerate',
            })
        );
        expect(kinds(found)).not.toContain('unclosed_environment');
    });

    test('subfigure и [H] без пакетов называют пакет', () => {
        const preamble = '\\documentclass{article}\n\\begin{document}\n';
        expect(
            hints(
                latex(
                    `${preamble}\\begin{figure}\n\\begin{subfigure}{0.5\\linewidth}\nx\n\\end{subfigure}\n\\end{figure}\n\\end{document}`
                ),
                ['LaTeX Error: Environment subfigure undefined.']
            )
        ).toContainEqual(
            expect.objectContaining({
                kind: 'package_missing',
                fix: 'add_package',
                package: 'subcaption',
                line: 4,
            })
        );
        expect(
            hints(
                latex(
                    `${preamble}\\begin{figure}[H]\nx\n\\end{figure}\n\\end{document}`
                ),
                ["LaTeX Error: Unknown float option `H'."]
            )
        ).toContainEqual(
            expect.objectContaining({
                kind: 'package_missing',
                package: 'float',
                line: 3,
            })
        );
        // пакет уже подключён: дело не в нём
        expect(
            kinds(
                hints(
                    latex(
                        `\\documentclass{article}\n\\usepackage{float}\n\\begin{document}\n\\begin{figure}[H]\nx\n\\end{figure}\n\\end{document}`
                    ),
                    ["LaTeX Error: Unknown float option `H'."]
                )
            )
        ).not.toContain('package_missing');
    });
});

describe('GH-340: Misplaced \\noalign', () => {
    test('линия вне таблицы', () => {
        const found = hints(
            latex(
                '\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\nText\n\\specialrule{2.5pt}{4pt}{6pt}\n\\begin{tabular}{c}\n\\hline\na\n\\end{tabular}\n\\end{document}'
            ),
            ['Misplaced \\noalign.']
        );
        expect(found).toContainEqual({
            kind: 'rule_outside_table',
            segment: 1,
            line: 5,
        });
        expect(kinds(found)).not.toContain('centering_in_table');
    });

    test('\\centering в колонке p{} без \\arraybackslash', () => {
        const table =
            '\\begin{tabular}{|p{3cm}|p{3cm}|}\n\\hline\n\\centering A & \\centering B \\\\\n\\hline\n\\end{tabular}';
        const found = hints(
            latex(
                `\\documentclass{article}\n\\usepackage{array}\n\\begin{document}\n${table}\n\\end{document}`
            ),
            [
                'Misplaced \\noalign.',
                'Extra alignment tab has been changed to \\cr.',
            ]
        );
        expect(found).toContainEqual({
            kind: 'centering_in_table',
            fix: 'add_arraybackslash',
            segment: 1,
            line: 6,
        });
        // линии внутри таблицы на своём месте
        expect(kinds(found)).not.toContain('rule_outside_table');
        expect(addArraybackslash(table)).toBe(
            '\\begin{tabular}{|p{3cm}|p{3cm}|}\n\\hline\n\\centering\\arraybackslash A & \\centering\\arraybackslash B \\\\\n\\hline\n\\end{tabular}'
        );
        // уже исправленное не трогаем, и вне таблицы тоже
        expect(
            addArraybackslash(
                '\\centering\n\\begin{tabular}{>{\\centering\\arraybackslash}p{1cm}}\na\n\\end{tabular}'
            )
        ).toBe(
            '\\centering\n\\begin{tabular}{>{\\centering\\arraybackslash}p{1cm}}\na\n\\end{tabular}'
        );
    });
});

describe('GH-340: скобки не сходятся', () => {
    test('лишняя } и незакрытая { после комментария', () => {
        expect(
            hints(latex('Text\n\\textbf{a}}\nmore'), ["Too many }'s."])
        ).toContainEqual({ kind: 'unbalanced_braces', segment: 1, line: 2 });
        expect(
            hints(latex('\\textbf{bold\n% end}\n\n\\section{X}'), [
                'Paragraph ended before \\textbf was complete.',
            ])
        ).toContainEqual({ kind: 'unbalanced_braces', segment: 1, line: 1 });
    });
});

describe('GH-340: кнопка «Дописать \\end»', () => {
    test('перед \\end{document} своего сегмента', () => {
        const segments = latex(
            '\\documentclass{article}\n\\begin{document}\n\\begin{itemize}\n\\item one\n\\end{document}'
        );
        expect(closeUnclosedEnvironment(segments)).toEqual({
            index: 0,
            text: '\\documentclass{article}\n\\begin{document}\n\\begin{itemize}\n\\item one\n\\end{itemize}\n\\end{document}',
        });
    });

    test('вложенное: перед \\end внешнего, в его сегменте', () => {
        const segments = latex(
            '\\begin{figure}\n  \\begin{center}\n  x',
            'text\n  \\end{figure}'
        );
        expect(closeUnclosedEnvironment(segments)).toEqual({
            index: 1,
            text: 'text\n\\end{center}\n  \\end{figure}',
        });
    });

    test('без \\end{document}: в конец сегмента', () => {
        const segments = latex('\\begin{itemize}\n\\item one', 'Text');
        expect(closeUnclosedEnvironment(segments)).toEqual({
            index: 0,
            text: '\\begin{itemize}\n\\item one\n\\end{itemize}',
        });
        expect(closeUnclosedEnvironment(latex('\\begin{a}\\end{a}'))).toBe(
            null
        );
    });
});

describe('GH-342: оборванный код', () => {
    test('tikz без конца: подсказка про неполную вставку вместо tikz и \\end', () => {
        const found = hints(
            latex(
                '\\begin{tikzpicture}[thick]\n  \\draw (0,0) -- (1,1);\n  \\draw[red, very thick]'
            ),
            [
                'Undefined control sequence.',
                'LaTeX Error: \\begin{tikzpicture} on input line 3 ended by \\end{document}.',
            ]
        );
        expect(found).toContainEqual({
            kind: 'truncated_code',
            environment: 'tikzpicture',
            segment: 1,
            line: 3,
        });
        expect(kinds(found)).not.toContain('tikz_package_missing');
        expect(kinds(found)).not.toContain('unclosed_environment');
    });

    test.each([
        '\\begin{figure}\n\\includegraphics[width=',
        '\\begin{tabular}{cc}\na & b \\\\\n\\textbf{c',
        '\\begin{tikzpicture}\n\\draw (0,0) -- (1,1)',
    ])('%s', (text) => {
        expect(
            kinds(hints(latex(text), ['Undefined control sequence.']))
        ).toContain('truncated_code');
    });

    test('просто забытый \\end остаётся незакрытым окружением', () => {
        const found = hints(latex('\\begin{itemize}\n\\item one'), [
            'LaTeX Error: \\begin{itemize} on input line 1 ended by \\end{document}.',
        ]);
        expect(kinds(found)).toEqual(['unclosed_environment']);
        // интервал в тексте не делает код оборванным
        expect(
            kinds(
                hints(latex('\\begin{itemize}\n\\item x in [0, 1)'), [
                    'LaTeX Error: \\begin{itemize} on input line 1 ended by \\end{document}.',
                ])
            )
        ).toEqual(['unclosed_environment']);
    });
});

describe('GH-349: русская буква в label=', () => {
    const DOC =
        '\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\usepackage[russian]{babel}\n\\usepackage{enumitem}\n\\begin{document}\n\\begin{enumerate}[label=\\а)]\n\\item x = 1\n\\end{enumerate}\n\\end{document}';

    test('лог с Invalid UTF-8 byte даёт подсказку про \\asbuk*', () => {
        const found = hints(latex(DOC), [
            'LaTeX Error: Invalid UTF-8 byte "D0.',
            'Undefined control sequence.',
        ]);
        expect(found).toContainEqual({
            kind: 'cyrillic_label',
            fix: 'use_asbuk',
            command: '\\а',
            segment: 1,
            line: 6,
        });
    });

    test('исправление: \\asbuk* в label= и счётчик в преамбулу', () => {
        expect(replaceCyrillicLabels('[label=\\а)] [label = {\\А.}]')).toBe(
            '[label=\\asbuk*)] [label = {\\Asbuk*.}]'
        );
        // \аб это не одна буква: такую команду мог определить сам человек
        expect(replaceCyrillicLabels('[label=\\аб)]')).toBe('[label=\\аб)]');
        const fixed = latex(replaceCyrillicLabels(DOC));
        expect(asbukCounterLines(fixed)).toContain(
            '\\AddEnumerateCounter{\\asbuk}{\\@asbuk}{б}'
        );
    });

    test('без своей преамбулы подсказка без кнопки', () => {
        const found = hints(
            latex('\\begin{enumerate}[label=\\а)]\n\\item x\n\\end{enumerate}'),
            ['Undefined control sequence.']
        );
        expect(found).toContainEqual({
            kind: 'cyrillic_label',
            command: '\\а',
            segment: 1,
            line: 1,
        });
    });
});
