import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Program } from '../../model/domain.ts';
import { RouteSetup } from './mock.routeSetUp.tsx';

/**
 * GH-316: подсказки к частым ошибкам LaTeX в панели ошибок. Тексты ошибок
 * сняты с сервера сборки 03.12.2026
 */

const uuid = '2cd18704-6c3f-48cb-96f1-9a923930f8cb';
const pdf = readFileSync(
    new URL('./fixtures/pdf-links-selection.pdf', import.meta.url)
);

test.use({ viewport: { width: 1360, height: 900 } });

const latexProgram = (...texts: string[]): Program => ({
    segments: texts.map((text, index) => ({
        id: index + 1,
        type: 'latex',
        text,
        parameters: { visible: true },
    })),
    parameters: { roundStrategy: 'noRound' },
});

const error = (latexErrorMessage: string, line = 0) => ({
    code: 700,
    payload: { segmentId: 1, line, latexErrorMessage },
});

/** Первая сборка отвечает ошибками, остальные удаются. Программы складывает */
async function openProject(
    page: Page,
    program: Program,
    firstErrors: ReturnType<typeof error>[],
    files: string[] = []
) {
    const builds: unknown[] = [];
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest(true);
    await routeSetup.acceptCrossBorderConsentLocally();
    routeSetup.setupLatexProject();
    await routeSetup.setupGetProjectRequest(200, 'default', program);
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesCustom(
        files.map((fileName) => ({ fileName, url: `/files/${fileName}` }))
    );
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);
    await page.route(`**/public/project/${uuid}/compile/pdf**`, (route) => {
        builds.push(route.request().url());
        return route.fulfill(
            builds.length === 1 && firstErrors.length
                ? {
                      status: 203,
                      json: {
                          errors: firstErrors,
                          unfinishedPdfUri: '/files/unfinished.pdf',
                      },
                  }
                : { json: { pdfUri: '/files/result.pdf' } }
        );
    });
    await page.route('**/files/*.pdf', (route) =>
        route.fulfill({ contentType: 'application/pdf', body: pdf })
    );
    await page.goto(`/project/${uuid}`);
    await expect(page.locator('#ide-segment-0 .cm-content')).toBeVisible({
        timeout: 20000,
    });
    await page.locator('.run-button').click();
    return { builds };
}

/** Строки редактора сегмента: так видно, что код поправлен */
const segmentLines = (page: Page, index: number) =>
    page.locator(`#ide-segment-${index} .cm-line`).allInnerTexts();

const hint = (page: Page, kind: string) =>
    page.locator(`.problem-viewer-hint[data-hint="${kind}"]`);

test('TikZ без пакета: кнопка ставит шапку с \\usepackage{tikz} и собирает заново', async ({
    page,
}) => {
    const { builds } = await openProject(
        page,
        latexProgram(
            '\\begin{tikzpicture}\n  \\draw (0,0) rectangle (1,1);\n\\end{tikzpicture}'
        ),
        [
            error('Undefined control sequence.', 1),
            error('LaTeX Error: Environment tikzpicture undefined.'),
        ]
    );

    await expect(hint(page, 'tikz_package_missing')).toContainText(
        'the preamble has no \\usepackage{tikz}'
    );
    await hint(page, 'tikz_package_missing')
        .getByRole('button', { name: 'Add \\usepackage{tikz}' })
        .click();

    await expect.poll(() => builds.length).toBe(2);
    // своей преамбулы не было: встали шапка с пакетом и концовка документа
    await expect
        .poll(() => segmentLines(page, 0))
        .toContain('\\usepackage{tikz}');
    const header = await segmentLines(page, 0);
    expect(header.indexOf('\\usepackage{tikz}')).toBe(
        header.indexOf('\\begin{document}') - 1
    );
    expect(await segmentLines(page, 1)).toContain('\\begin{tikzpicture}');
    expect(await segmentLines(page, 2)).toEqual(['\\end{document}']);
    await expect(hint(page, 'tikz_package_missing')).toHaveCount(0);
});

test('\\\\ перед [: кнопка ставит {} и собирает заново', async ({ page }) => {
    const { builds } = await openProject(
        page,
        latexProgram(
            '\\documentclass{article}\n\\begin{document}\nЛисток\\\\[2026--2027 уч. г.]\n\\end{document}'
        ),
        [error('Illegal unit of measure (pt inserted).', 2)]
    );

    await expect(hint(page, 'bracket_after_line_break')).toContainText(
        'segment 1, line 3'
    );
    await hint(page, 'bracket_after_line_break').getByRole('button').click();

    await expect.poll(() => builds.length).toBe(2);
    expect(await segmentLines(page, 0)).toContain(
        'Листок\\\\{}[2026--2027 уч. г.]'
    );
});

test('второй документ: предупреждение и после чистой сборки', async ({
    page,
}) => {
    await openProject(
        page,
        latexProgram(
            '\\documentclass{article}\n\\begin{document}\nFirst.\n\\end{document}',
            '\\documentclass{article}\n\\begin{document}\nSecond is lost.\n\\end{document}'
        ),
        []
    );

    await expect(page.locator('.header-problem-title')).toContainText('(0)');
    await expect(hint(page, 'text_after_end_document')).toContainText(
        'will not get into the PDF'
    );
    // кнопки нет: какой документ нужен, решает человек
    await expect(
        hint(page, 'text_after_end_document').getByRole('button')
    ).toHaveCount(0);
});

test('вставка в LaTeX-сегмент заменяет неразрывные пробелы обычными', async ({
    page,
}) => {
    await openProject(
        page,
        latexProgram('\\begin{document}\n\\end{document}'),
        []
    );
    const editor = page.locator('#ide-segment-0 .cm-content');
    await editor.click();
    await page.keyboard.press('ControlOrMeta+End');

    await editor.evaluate((node) => {
        const data = new DataTransfer();
        data.setData(
            'text/plain',
            '\n\\begin{axis}[\u00a0\u00a0axis lines=middle]'
        );
        node.dispatchEvent(
            new ClipboardEvent('paste', {
                clipboardData: data,
                bubbles: true,
                cancelable: true,
            })
        );
    });

    await expect
        .poll(() => editor.evaluate((node) => (node as HTMLElement).innerText))
        .toContain('[  axis lines=middle]');
    expect(
        await editor.evaluate((node) => (node as HTMLElement).innerText)
    ).not.toMatch(/\u00a0/);
});

// GH-336: свой \Prob уже определён babel с опцией russian
test('макрос уже определён пакетом: кнопка ставит \\renewcommand и собирает заново', async ({
    page,
}) => {
    const { builds } = await openProject(
        page,
        latexProgram(
            '\\documentclass{article}\n\\usepackage[russian]{babel}\n\\newcommand{\\Prob}{\\mathbb{P}}\n\\begin{document}\n$\\Prob(A)$\n\\end{document}'
        ),
        [error('LaTeX Error: Command \\Prob already defined.', 2)]
    );

    await expect(hint(page, 'command_already_defined')).toContainText(
        'The command \\Prob is already defined by a package, and \\newcommand defines it again (segment 1, line 3).'
    );
    await hint(page, 'command_already_defined')
        .getByRole('button', { name: 'Replace with \\renewcommand' })
        .click();

    await expect.poll(() => builds.length).toBe(2);
    await expect(hint(page, 'command_already_defined')).toHaveCount(0);
    expect((await segmentLines(page, 0))[2]).toBe(
        '\\renewcommand{\\Prob}{\\mathbb{P}}'
    );
});

// GH-328: класса вуза нет в проекте, кнопка открывает менеджер файлов
test('файла нет в проекте: кнопка открывает файлы, сборки нет', async ({
    page,
}) => {
    const { builds } = await openProject(
        page,
        latexProgram(
            '\\documentclass{mospolytech-report}\n\\begin{document}\nТекст\n\\end{document}'
        ),
        [error("LaTeX Error: File `mospolytech-report.cls' not found.", 0)]
    );

    await expect(hint(page, 'file_not_found')).toContainText(
        'The file mospolytech-report.cls is not in the project (segment 1, line 1).'
    );
    await hint(page, 'file_not_found')
        .getByRole('button', { name: 'Open files' })
        .click();

    await expect(page.getByText('Your files')).toBeVisible();
    expect(builds).toHaveLength(1);
});

// GH-328: сотни одинаковых ошибок идут одной строкой с числом повторов
test('одинаковые ошибки одного места идут одной строкой с числом', async ({
    page,
}) => {
    await openProject(
        page,
        latexProgram(
            '\\documentclass{article}\n\\begin{document}\nПривет\n\\end{document}'
        ),
        [
            error('LaTeX Error: Unicode character П (U+041F)', 2),
            error('Undefined control sequence.', 2),
            error('Undefined control sequence.', 2),
            error('Undefined control sequence.', 2),
        ]
    );

    // подсказка про кириллицу первой
    await expect(page.locator('.problem-viewer-hint').first()).toHaveAttribute(
        'data-hint',
        'cyrillic_without_t2a'
    );
    const repeated = page.locator('.error-item', {
        hasText: 'Undefined control sequence.',
    });
    await expect(repeated).toHaveCount(1);
    if (!(await repeated.isVisible())) {
        await page.locator('.header-problem-title').click();
    }
    await expect(repeated.locator('.error-item__count')).toHaveText('×3');
});

// GH-313: документ для pdfLaTeX под XeLaTeX теряет кириллицу
test('документ для pdfLaTeX под XeLaTeX: кнопка возвращает pdfLaTeX и собирает', async ({
    page,
}) => {
    const program = latexProgram(
        '\\documentclass{report}\n\\usepackage[T2A]{fontenc}\n\\usepackage[utf8]{inputenc}\n\\usepackage[russian]{babel}\n\\begin{document}\nПривет\n\\end{document}'
    );
    program.parameters.latexCompiler = 'xelatex';
    const { builds } = await openProject(page, program, [
        error('Missing character: There is no П ("41F) in font larm1000.', 5),
    ]);

    await hint(page, 'back_to_pdflatex')
        .getByRole('button', { name: 'Switch back to pdfLaTeX' })
        .click();

    await expect.poll(() => builds.length).toBe(2);
    await page
        .locator('.code-settings-header-container .dropdown-menu-container')
        .first()
        .click();
    await expect(
        page.locator('.project-settings-dropdown .labkeeper-radio', {
            hasText: /^pdfLaTeX$/,
        })
    ).toHaveClass(/checked/);
});

// GH-313: polyglossia в преамбуле для pdfLaTeX: XeLaTeX не предлагаем
test('polyglossia в преамбуле для pdfLaTeX: вместо XeLaTeX кнопка ставит babel', async ({
    page,
}) => {
    const { builds } = await openProject(
        page,
        latexProgram(
            '\\documentclass{report}\n\\usepackage[T2A]{fontenc}\n\\usepackage[utf8]{inputenc}\n\\usepackage{polyglossia}\n\\setdefaultlanguage{russian}\n\\begin{document}\nПривет\n\\end{document}'
        ),
        [
            error(
                'Package fontspec Error: The fontspec package requires either XeTeX or LuaTeX.',
                3
            ),
        ]
    );

    await expect(hint(page, 'polyglossia_with_pdflatex')).toBeVisible();
    await expect(
        page.getByRole('button', { name: 'Switch to XeLaTeX' })
    ).toHaveCount(0);

    await hint(page, 'polyglossia_with_pdflatex')
        .getByRole('button', { name: 'Replace with babel' })
        .click();

    await expect.poll(() => builds.length).toBe(2);
    const lines = await segmentLines(page, 0);
    expect(lines).toContain('\\usepackage[english,russian]{babel}');
    expect(lines.join('\n')).not.toContain('polyglossia');
});

// GH-340: картинка с другим расширением уже в проекте, кнопка меняет имя в коде
test('ненайденный файл: кнопка заменяет имя на файл проекта с другим расширением', async ({
    page,
}) => {
    const { builds } = await openProject(
        page,
        latexProgram(
            '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{fig.png}\n\\end{document}'
        ),
        [
            error(
                "Package pdftex.def Error: File `fig.png' not found: using draft setting.",
                4
            ),
        ],
        ['fig.jpg']
    );

    await expect(hint(page, 'file_not_found')).toContainText('fig.png');
    await hint(page, 'file_not_found')
        .getByRole('button', { name: 'Replace with fig.jpg' })
        .click();

    await expect.poll(() => builds.length).toBe(2);
    expect(await segmentLines(page, 0)).toContain('\\includegraphics{fig.jpg}');
});

// GH-340: у незакрытого окружения кнопка дописывает \end
test('незакрытое окружение: кнопка дописывает \\end перед \\end{document}', async ({
    page,
}) => {
    const { builds } = await openProject(
        page,
        latexProgram(
            '\\documentclass{article}\n\\begin{document}\n\\begin{itemize}\n\\item one\n\\end{document}'
        ),
        [
            error(
                'LaTeX Error: \\begin{itemize} on input line 3 ended by \\end{document}.',
                5
            ),
        ]
    );

    await hint(page, 'unclosed_environment')
        .getByRole('button', { name: 'Add \\end{itemize}' })
        .click();

    await expect.poll(() => builds.length).toBe(2);
    const lines = await segmentLines(page, 0);
    expect(lines.slice(-2)).toEqual(['\\end{itemize}', '\\end{document}']);
});
