import { expect, test, type Page } from '@playwright/test';
import { RouteSetup } from './mock.routeSetUp.tsx';
import {
    AgentHistoryEntry,
    CompileErrorResult,
    Program,
} from '../../model/domain.ts';

const uuid = '2cd18704-6c3f-48cb-96f1-9a923930f8cb';

/** Пустая программа сама по себе гасит кнопку Run, поэтому для замка нужен сегмент */
const RUNNABLE_PROGRAM: Program = {
    segments: [
        {
            id: 1,
            type: 'computational',
            text: 'a = 10',
            parameters: { visible: true },
        },
    ],
    parameters: { roundStrategy: 'noRound' },
};

test.use({ viewport: { width: 1360, height: 900 } });

type Frame = Record<string, unknown>;

const finished = (stopReason: string, message: string | null = 'готово') => ({
    type: 'agentFinished',
    message,
    stopReason,
});

const toolCall = (toolName: string) => ({ type: 'toolCall', toolName });

async function openChat(
    page: Page,
    options: {
        frames?: Frame[];
        dropConnection?: boolean;
        history?: AgentHistoryEntry[];
        authenticated?: boolean;
        program?: Program;
        historyDelayMs?: number;
        closes?: number[];
    } = {}
) {
    const routeSetup = new RouteSetup(page);
    const authenticated = options.authenticated ?? true;
    await routeSetup.setupGetUserInfoRequest(authenticated);
    // согласие на передачу данных проверяется отдельной спекой, здесь оно дано
    await routeSetup.acceptCrossBorderConsentLocally();
    await routeSetup.setupGetProjectRequest(200, 'default', options.program);
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest(options.history ?? []);
    if (options.historyDelayMs) {
        await page.route(`**/public/project/${uuid}/history`, async (route) => {
            await new Promise((done) =>
                setTimeout(done, options.historyDelayMs)
            );
            await route.fallback();
        });
    }
    const sent = await routeSetup.setupAgentSocket(options.frames ?? [], {
        dropConnection: options.dropConnection,
        closes: options.closes,
    });

    await page.goto(`/project/${uuid}`);
    await page.waitForLoadState('domcontentloaded');
    await page.getByRole('tab', { name: 'AI agent' }).click();
    return sent;
}

const promptField = (page: Page) => page.getByPlaceholder('Enter your promt');

/**
 * У CodeMirror нет value: текст поля собирается из строк contenteditable.
 * Строки виртуализированы, в DOM лежит только видимая часть документа,
 * поэтому длинный промпт целиком отсюда не прочитать: для него нужен toContain
 */
const visiblePromptText = (page: Page) =>
    promptField(page).evaluate((node) => {
        const copy = node.cloneNode(true) as HTMLElement;
        // подсказка пустого поля живёт виджетом внутри строки, но значением не является
        copy.querySelectorAll('.cm-placeholder').forEach((hint) =>
            hint.remove()
        );
        return Array.from(copy.querySelectorAll('.cm-line'))
            .map((line) => line.textContent)
            .join('\n');
    });

/** Число итераций живёт в панели настроек, а размер контекста остался в ряду кнопок */
async function openAgentSettings(page: Page) {
    await page.getByRole('button', { name: 'Agent settings' }).click();
    await expect(
        page.getByRole('dialog', { name: 'Agent settings' })
    ).toBeVisible();
}

async function submitPrompt(page: Page, text = 'сделай таблицу') {
    await promptField(page).fill(text);
    await page.getByRole('button', { name: 'Send' }).click();
}

test('agent-tab-switches-with-pdf', async ({ page }) => {
    await openChat(page);

    await expect(page.locator('.agent-chat')).toBeVisible();
    await expect(page.locator('.result-container')).toBeHidden();

    await page.getByRole('tab', { name: 'Final document' }).click();

    await expect(page.locator('.agent-chat')).toHaveCount(0);
    await expect(page.locator('.result-container')).toBeVisible();
});

test('agent-start-sends-prompt-and-settings', async ({ page }) => {
    const sent = await openChat(page);

    await openAgentSettings(page);
    await page
        .getByRole('group', { name: 'Max Iterations' })
        .getByRole('button', { name: '1000' })
        .click();
    await submitPrompt(page, 'перепиши введение');

    await expect(page.locator('.agent-chat__request-text')).toHaveText(
        'перепиши введение'
    );
    // кадр уходит уже после отрисовки запроса, поэтому дожидаемся его отдельно
    await expect.poll(() => sent.length).toBe(1);
    expect(sent).toEqual([
        {
            type: 'startAgent',
            prompt: 'перепиши введение',
            numberIterations: 1000,
            maxTokens: 100000,
            compilationAllowed: true,
            mode: 'agent',
        },
    ]);
});

test('agent-events-render-in-order-with-spinner-on-last', async ({ page }) => {
    await openChat(page, {
        frames: [
            { type: 'modelFinished', totalTokens: 10, elapsedTimeMillis: 5 },
            toolCall('list_workspace'),
            toolCall('read_segment'),
        ],
    });

    await submitPrompt(page);

    const rows = page.locator('.agent-chat__event-label');
    await expect(rows).toHaveText([
        'Calling the model',
        'Reading the document structure',
        'Reading a segment',
    ]);
    // бегунок висит только на последней строке
    const spinners = page.locator('.agent-chat__event .agent-chat__spinner');
    await expect(spinners).toHaveCount(1);
    await expect(
        page
            .locator('.agent-chat__event')
            .last()
            .locator('.agent-chat__spinner')
    ).toBeVisible();
});

test('agent-locks-editor-and-run-while-running', async ({ page }) => {
    await openChat(page, {
        frames: [toolCall('read_segment')],
        program: RUNNABLE_PROGRAM,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    await expect(page.getByRole('button', { name: /Run/i })).toBeDisabled();

    const editor = page.locator('.cm-content').first();
    const before = await editor.innerText();
    await editor.click();
    await editor.pressSequentially('никуда не попадёт', { delay: 10 });

    expect(await editor.innerText()).toBe(before);
    await expect(page.locator('div.Toastify__toast').first()).toContainText(
        'The document cannot be edited while the agent is running'
    );
});

test('agent-unlocks-after-finish', async ({ page }) => {
    await openChat(page, {
        frames: [finished('Done')],
        program: RUNNABLE_PROGRAM,
    });
    await submitPrompt(page);

    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'готово'
    );
    await expect(page.getByRole('button', { name: /Run/i })).toBeEnabled();
});

test('agent-unlocks-after-drop', async ({ page }) => {
    await openChat(page, { dropConnection: true, program: RUNNABLE_PROGRAM });
    await submitPrompt(page);

    await expect(page.locator('.agent-chat__error-text')).toHaveText(
        'The connection to the agent was lost. Please try again'
    );
    await expect(page.getByRole('button', { name: /Run/i })).toBeEnabled();
});

const ERROR_STOP_REASONS: [string, string][] = [
    ['PaymentRequired', 'You have reached the limit on using the assistant.'],
    [
        'Locked',
        'The agent is already running in another tab, or the document is being changed. Wait for it to finish and try again',
    ],
    ['UnknownError', 'Something went wrong. Please try again'],
];

for (const [stopReason, text] of ERROR_STOP_REASONS) {
    test(`agent-stop-reason-${stopReason}-shows-text`, async ({ page }) => {
        await openChat(page, { frames: [finished(stopReason, null)] });
        await submitPrompt(page);

        await expect(page.locator('.agent-chat__error-text')).toHaveText(text);
    });
}

const PARTIAL_STOP_REASONS: [string, string][] = [
    [
        'IterationLimit',
        'The agent ran out of steps. What it managed to change is already in the document. Try raising the iteration limit or splitting the task',
    ],
    [
        'ContextOverflow',
        'The task did not fit into the context. Shorten the request or raise the context size',
    ],
    [
        'Timeout',
        'The server stopped the agent on time, but it managed to write a result. The changes are already in the document',
    ],
];

for (const [stopReason, text] of PARTIAL_STOP_REASONS) {
    test(`agent-stop-reason-${stopReason}-shows-text`, async ({ page }) => {
        await openChat(page, { frames: [finished(stopReason)] });
        await submitPrompt(page);

        // ответ показываем, а оговорку рядом, и это не ошибка
        await expect(page.locator('.agent-chat__response-text')).toHaveText(
            'готово'
        );
        await expect(page.locator('.agent-chat__notice-text')).toHaveText(text);
        await expect(page.locator('.agent-chat__error-text')).toHaveCount(0);
    });
}

/**
 * Откат программы висит на document, и «событие туда не дошло» проверяется там же:
 * у Desktop Chrome платформа и user-agent расходятся, поэтому хоткей и CodeMirror
 * ждут разных модификаторов, и по тексту сегмента всплытие не увидеть
 */
const countUndoOnDocument = (page: Page) =>
    page.evaluate(() => {
        const counter = { hits: 0 };
        Object.assign(window, { undoOnDocument: counter });
        document.addEventListener('keydown', (event) => {
            if (event.key.toLowerCase() === 'z') {
                counter.hits += 1;
            }
        });
    });

const undoOnDocumentHits = (page: Page) =>
    page.evaluate(
        () =>
            (window as unknown as { undoOnDocument: { hits: number } })
                .undoOnDocument.hits
    );

test('agent-prompt-undo-stays-in-the-chat', async ({ page }) => {
    await openChat(page, { program: RUNNABLE_PROGRAM });
    const segment = page.locator('#ide-segment-0 .cm-content');
    await segment.click();
    await page.keyboard.type(' + 5');
    await expect(segment).toHaveText('a = 10 + 5');

    await promptField(page).click();
    await page.keyboard.type('привет мир');
    await expect.poll(() => visiblePromptText(page)).toBe('привет мир');
    await countUndoOnDocument(page);

    await promptField(page).press('ControlOrMeta+z');

    // откат остался в поле чата: программа не тронута, а событие не ушло наверх
    await expect(segment).toHaveText('a = 10 + 5');
    await expect.poll(() => visiblePromptText(page)).toBe('');
    expect(await undoOnDocumentHits(page)).toBe(0);
});

test('agent-prompt-undo-does-not-bring-back-a-sent-prompt', async ({
    page,
    hasTouch,
}) => {
    test.skip(hasTouch, 'на сенсорном экране Enter переносит строку, GH-235');
    await openChat(page, { frames: [finished('Done')] });

    await promptField(page).click();
    await page.keyboard.type('сделай таблицу');
    await page.keyboard.press('Enter');

    await expect(page.locator('.agent-chat__request-text')).toHaveText(
        'сделай таблицу'
    );
    await expect.poll(() => visiblePromptText(page)).toBe('');
    // прогон кончился, поле снова редактируемое, и отмена в нём снова работает
    await expect(promptField(page)).toBeEditable();

    await promptField(page).press('ControlOrMeta+z');

    // очистку после отправки писали снаружи, в историю поля она не попала
    await expect.poll(() => visiblePromptText(page)).toBe('');
});

test('agent-prompt-enter-sends-and-shift-enter-adds-a-line', async ({
    page,
    hasTouch,
}) => {
    test.skip(hasTouch, 'на сенсорном экране Enter переносит строку, GH-235');
    const sent = await openChat(page, { frames: [finished('Done')] });

    await promptField(page).click();
    await page.keyboard.type('первая строка');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('вторая строка');

    expect(sent).toHaveLength(0);
    await expect
        .poll(() => visiblePromptText(page))
        .toBe('первая строка\nвторая строка');

    await page.keyboard.press('Enter');

    await expect(page.locator('.agent-chat__request-text')).toHaveText(
        'первая строка\nвторая строка'
    );
    // очистку после отправки @uiw откладывает, пока человек печатает
    await expect.poll(() => visiblePromptText(page)).toBe('');
});

test('agent-stop-reason-Done-shows-text', async ({ page }) => {
    await openChat(page, { frames: [finished('Done')] });
    await submitPrompt(page);

    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'готово'
    );
    await expect(page.locator('.agent-chat__error-text')).toHaveCount(0);
    await expect(page.locator('.agent-chat__notice-text')).toHaveCount(0);
});

test('agent-stop-reason-PromptTooLong-returns-the-prompt', async ({ page }) => {
    await openChat(page, { frames: [finished('PromptTooLong', null)] });
    await submitPrompt(page, 'очень длинный запрос');

    await expect(page.locator('.agent-chat__error-text')).toHaveText(
        'The request is too long. Shorten it and send it again'
    );
    // текст вернулся в поле, сокращать его не придётся по памяти
    await expect
        .poll(() => visiblePromptText(page))
        .toBe('очень длинный запрос');
    await expect(promptField(page)).toBeEditable();
});

test('agent-stop-reason-QuotaExceeded-keeps-the-answer', async ({ page }) => {
    await openChat(page, {
        frames: [finished('QuotaExceeded', 'добавил два сегмента')],
    });
    await submitPrompt(page);

    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'добавил два сегмента'
    );
    // GH-322: квоту сервер называет в финале, а без неё оговорка общая
    await expect(page.locator('.agent-chat__notice-text')).toContainText(
        'its next change would exceed a quota'
    );
    await expect(page.locator('.agent-chat__error-text')).toHaveCount(0);
    // подробности и предложение поднять квоту в окне
    await expect(page.locator('.quota-modal')).toContainText(
        'The server did not say which quota is exceeded'
    );
});

test('chat-column-does-not-break-on-a-narrow-window', async ({ page }) => {
    await openChat(page, { history: [] });

    for (const width of [1280, 1024, 900]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(page.locator('.agent-chat')).toBeVisible();
        const overflow = await page.evaluate(
            () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(0);
    }
});

test('agent-payment-required-offers-tokens', async ({ page }) => {
    await openChat(page, { frames: [finished('PaymentRequired', null)] });
    await submitPrompt(page);

    await page
        .getByRole('button', { name: 'Proceed to purchase tokens' })
        .click();

    await expect(page).toHaveURL(/\/tokens/);
});

test('agent-history-loads-into-chat', async ({ page }) => {
    await openChat(page, {
        history: [
            {
                id: '1',
                request: 'что тут написано',
                response: 'тут таблица',
                createdAt: '2026-09-08T10:00:00Z',
            },
        ],
    });

    await expect(page.locator('.agent-chat__request-text')).toHaveText(
        'что тут написано'
    );
    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'тут таблица'
    );
});

// GH-191: под ответом видно, насколько заполнен контекст модели
test('context-usage-shows-under-live-and-history-answers', async ({ page }) => {
    await openChat(page, {
        history: [
            {
                id: '1',
                request: 'старый запрос',
                response: 'старый ответ',
                createdAt: '2026-09-08T10:00:00Z',
                contextTokens: 12400,
                maxContextTokens: 200000,
            },
            {
                // запись до появления полей: процента под ней нет
                id: '2',
                request: 'запрос без чисел',
                response: 'ответ без чисел',
                createdAt: '2026-09-08T10:05:00Z',
            },
        ],
        frames: [
            {
                ...finished('Done'),
                contextTokens: 31500,
                maxContextTokens: 100000,
            },
        ],
    });
    const usage = page.locator('.agent-chat__context-usage');
    await expect(usage).toHaveText(['Context 6% full']);
    await expect(usage).toHaveAttribute(
        'title',
        '12400 of 200000 context tokens used'
    );

    await submitPrompt(page);

    await expect(page.locator('.agent-chat__response-text')).toHaveCount(3);
    await expect(usage).toHaveText(['Context 6% full', 'Context 32% full']);
});

test('context-usage-is-hidden-when-a-field-is-missing', async ({ page }) => {
    await openChat(page, {
        frames: [
            {
                ...finished('Done'),
                contextTokens: 31500,
                maxContextTokens: null,
            },
        ],
    });
    await submitPrompt(page);

    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'готово'
    );
    await expect(page.locator('.agent-chat__context-usage')).toHaveCount(0);
});

test('agent-response-renders-markdown', async ({ page }) => {
    const answer = [
        'Сделал **таблицу** и добавил `код`:',
        '',
        '- первый пункт',
        '- второй пункт',
        '',
        '| a | b |',
        '| - | - |',
        '| 1 | 2 |',
        '',
        '```',
        'x = 1',
        '```',
        '',
        '[документация](https://labkeeper.io/wiki)',
    ].join('\n');
    await openChat(page, { frames: [finished('Done', answer)] });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    await expect(response.locator('strong')).toHaveText('таблицу');
    await expect(response.locator('li')).toHaveText([
        'первый пункт',
        'второй пункт',
    ]);
    await expect(response.locator('table td')).toHaveText(['1', '2']);
    await expect(response.locator('pre code')).toHaveText('x = 1');
    // ссылка из ответа не должна уводить со страницы с несохранённой работой
    const link = response.getByRole('link', { name: 'документация' });
    await expect(link).toHaveAttribute('href', 'https://labkeeper.io/wiki');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

test('agent-response-keeps-raw-html-and-images-inert', async ({ page }) => {
    const answer = [
        'сырой <b>html</b> <img src="x" onerror="window.__agentXss = 1">',
        '',
        '![пиксель](https://example.com/pixel.png)',
        '',
        '[опасно](javascript:window.__agentXss=2)',
    ].join('\n');
    await openChat(page, { frames: [finished('Done', answer)] });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    await expect(response).toContainText('пиксель');
    // текст агента можно подтолкнуть через содержимое проекта: ни разметки,
    // ни картинок, которые браузер сам сходит загрузить
    await expect(response.locator('b')).toHaveCount(0);
    // но и не выбрасываем: агент мог писать про сам тег
    await expect(response).toContainText('<b>html</b>');
    await expect(response.locator('img')).toHaveCount(0);
    await expect(
        response.getByRole('link', { name: 'пиксель' })
    ).toHaveAttribute('href', 'https://example.com/pixel.png');
    await expect(
        response.getByRole('link', { name: 'опасно' })
    ).not.toHaveAttribute('href', /javascript:/);
    expect(
        await page.evaluate(
            () => (window as { __agentXss?: number }).__agentXss
        )
    ).toBeUndefined();
});

test('agent-response-does-not-break-formulas', async ({ page }) => {
    await openChat(page, {
        frames: [finished('Done', 'Площадь равна $a*b*c$ квадратных единиц')],
    });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    // звёздочки внутри формулы не должны превратиться в курсив
    await expect(response.locator('em')).toHaveCount(0);
    await expect(response).toContainText('a*b*c');
});

// MathJax кладёт копию формулы для экранных дикторов внутрь самой формулы
const FORMULA = 'mjx-container:not(mjx-assistive-mml *)';

// MathJax тяжёлый, и на медленной машине грузится дольше обычного ожидания
const MATHJAX_LOAD = { timeout: 15000 };

test('agent-response-renders-formulas', async ({ page }) => {
    const answer = [
        'Строчная $E = mc^2$ и ещё \\( a^2 \\)',
        '',
        '\\[',
        '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1',
        '\\]',
        '',
        '```latex',
        '\\[ x \\]',
        '```',
    ].join('\n');
    await openChat(page, { frames: [finished('Done', answer)] });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    await expect(response.locator(FORMULA)).toHaveCount(3, MATHJAX_LOAD);
    await expect(response.locator(`${FORMULA}[display="true"]`)).toHaveCount(1);
    // DeepSeek пишет \[ \], и markdown раньше съедал слеши, оставляя голые скобки
    await expect(response).not.toContainText('\\lim');
    // формула-блок стоит без серой подложки кода, а код остаётся кодом
    await expect(response.locator('pre mjx-container')).toHaveCount(0);
    await expect(response.locator('pre code')).toHaveText('\\[ x \\]');
});

// GH-257: агент поправил строку с подстановками, и текст между ними пропадал в формуле
test('substitutions-in-the-answer-stay-text', async ({ page }) => {
    const answer = 'Заменил строку: масса ${m} кг, объём ${V} л, площадь $x^2$';
    await openChat(page, { frames: [finished('Done', answer)] });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    // формула одна: настоящая, подстановки в набор не попали
    await expect(response.locator(FORMULA)).toHaveCount(1, MATHJAX_LOAD);
    await expect(response).toContainText('масса ${m} кг, объём ${V} л');
});

// GH-282: одиночные доллары в ответе склеивались в формулы, и текст между ними шёл курсивом
test('lone-dollars-in-the-answer-stay-text', async ({ page }) => {
    const answer =
        'В Labkeeper ${...} это не шаблонная строка, а подстановка. Нельзя писать ${a + b}, ${arr[0]}, ${obj.x}, только ${a}. Стоит $5 и $10, а $x^2$ формула';
    await openChat(page, { frames: [finished('Done', answer)] });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    await expect(response.locator(FORMULA)).toHaveCount(1, MATHJAX_LOAD);
    await expect(response).toContainText(
        'В Labkeeper ${...} это не шаблонная строка, а подстановка. Нельзя писать ${a + b}, ${arr[0]}, ${obj.x}, только ${a}. Стоит $5 и $10, а'
    );
});

test('answer-without-formulas-does-not-load-mathjax', async ({ page }) => {
    const mathJaxRequests: string[] = [];
    page.on('request', (request) => {
        if (request.url().includes('/mathjax/')) {
            mathJaxRequests.push(request.url());
        }
    });
    await openChat(page, { frames: [finished('Done', 'Добавил **таблицу**')] });
    await submitPrompt(page);

    await expect(page.locator('.agent-chat__response-text strong')).toHaveText(
        'таблицу'
    );
    expect(mathJaxRequests).toEqual([]);
});

test('agent-formulas-cannot-leave-the-answer', async ({ page }) => {
    const outside: string[] = [];
    page.on('request', (request) => {
        if (request.url().includes('attacker.example')) {
            outside.push(request.url());
        }
    });
    const answer = [
        '$\\href{javascript:window.__agentXss=3}{x}$',
        '',
        '$\\style{cursor:url(https://attacker.example/c.png),auto}{y}$',
        '',
        '$\\def\\cdot{+}$ и потом $a \\cdot b$',
        '',
        '$\\raise{-30em}{\\rule{80em}{80em}}$',
        '',
        '$$',
        '\\newcommand{\\R}{\\mathbb{R}}',
        '$$',
    ].join('\n');
    await openChat(page, { frames: [finished('Done', answer)] });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    await expect(response.locator(FORMULA)).toHaveCount(2, MATHJAX_LOAD);
    // ссылки, стили и определения агента остаются текстом
    await expect(response.locator('code')).toHaveText([
        '\\href{javascript:window.__agentXss=3}{x}',
        '\\style{cursor:url(https://attacker.example/c.png),auto}{y}',
        '\\def\\cdot{+}',
        '\\newcommand{\\R}{\\mathbb{R}}',
    ]);
    // отклонённая формула-блок остаётся блоком кода
    await expect(response.locator('pre code')).toHaveText(
        '\\newcommand{\\R}{\\mathbb{R}}'
    );
    // точка осталась точкой: определение из ответа не попало в общий MathJax
    await expect(response.locator('mjx-c.mjx-c22C5').first()).toBeAttached();
    // огромная формула не вылезает из ответа на карточку запроса над ним
    const covered = await page
        .locator('.agent-chat__request-text')
        .evaluate((node) => {
            node.scrollIntoView({ block: 'center' });
            const box = node.getBoundingClientRect();
            const top = document.elementFromPoint(
                box.left + box.width / 2,
                box.top + box.height / 2
            );
            return !node.contains(top);
        });
    expect(covered).toBe(false);
    expect(outside).toEqual([]);
    expect(
        await page.evaluate(
            () => (window as { __agentXss?: number }).__agentXss
        )
    ).toBeUndefined();
});

test('answer-with-a-math-fence-does-not-break-the-page', async ({ page }) => {
    await openChat(page, {
        frames: [finished('Done', 'Ответ:\n\n```math\nx^2\n```')],
    });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    await expect(response.locator('pre code')).toHaveText('x^2');
    await expect(page.locator('.agent-chat')).toBeVisible();
});

const FILLER_HISTORY = Array.from({ length: 12 }, (_, index) => ({
    id: String(index),
    request: `вопрос ${index}`,
    response: `ответ ${index}`,
    createdAt: '2026-09-08T10:00:00Z',
}));

const TALL_FORMULA =
    '\\[\n\\begin{pmatrix} 1 \\\\ 2 \\\\ 3 \\\\ 4 \\\\ 5 \\\\ 6 \\end{pmatrix}\n\\]';

const TALL_ANSWER = {
    id: 'last',
    request: 'матрица',
    response: `${TALL_FORMULA}\n\n${TALL_FORMULA}\n\n${TALL_FORMULA}`,
    createdAt: '2026-09-08T10:00:00Z',
};

const distanceToBottom = (page: Page) =>
    page
        .locator('.agent-chat__transcript')
        .evaluate(
            (node) => node.scrollHeight - node.scrollTop - node.clientHeight
        );

test('history-stays-at-the-end-after-formulas-render', async ({ page }) => {
    // пока история едет, лента показывает заглушку загрузки, а потом другой элемент
    await openChat(page, {
        history: [...FILLER_HISTORY, TALL_ANSWER],
        historyDelayMs: 1000,
    });

    const transcript = page.locator('.agent-chat__transcript');
    await expect(transcript.locator(FORMULA)).toHaveCount(3, MATHJAX_LOAD);
    // формулы набираются уже после того, как лента докрутилась вниз
    await expect.poll(() => distanceToBottom(page)).toBeLessThanOrEqual(1);
});

test('chat-keeps-following-after-history-is-cleared', async ({ page }) => {
    const frames = Array.from({ length: 90 }, () => toolCall('read_segment'));
    await openChat(page, { history: FILLER_HISTORY, frames });
    await expect(page.locator('.agent-chat__pair')).toHaveCount(12);
    await expect.poll(() => distanceToBottom(page)).toBeLessThanOrEqual(1);

    // лента сжимается, и браузер сам сдвигает прокрутку вверх
    await page.getByRole('button', { name: 'Clear history' }).click();
    await page
        .getByRole('dialog', {
            name: 'Are you sure you want to clear the history?',
        })
        .getByRole('button', { name: 'Yes' })
        .click();
    await expect(page.locator('.agent-chat__pair')).toHaveCount(0);
    await submitPrompt(page);

    await expect(page.locator('.agent-chat__event')).toHaveCount(90);
    await expect.poll(() => distanceToBottom(page)).toBeLessThanOrEqual(1);
});

test('spinning-spinner-keeps-transcript-height', async ({ page }) => {
    await openChat(page, {
        history: FILLER_HISTORY,
        frames: [toolCall('read_segment')],
    });
    await submitPrompt(page);
    await expect(
        page
            .locator('.agent-chat__event')
            .last()
            .locator('.agent-chat__spinner')
    ).toBeVisible();

    // фазы вращения ставим сами: по часам опыт попадал бы в угол наудачу
    const { spinning, heights } = await page
        .locator('.agent-chat__transcript')
        .evaluate((node) => {
            const animations = document.getAnimations().filter((animation) => {
                const target = (animation.effect as KeyframeEffect).target;
                return target !== null && node.contains(target);
            });
            const padding = parseFloat(getComputedStyle(node).paddingRight);
            const heights: number[] = [];
            for (let time = 0; time < 800; time += 50) {
                for (const animation of animations) {
                    animation.pause();
                    animation.currentTime = time;
                }
                // WebKit пересчитывает переполнение только на раскладке, поэтому при каждом угле раскладываем ленту заново
                node.style.paddingRight = `${padding + 1}px`;
                void node.scrollHeight;
                node.style.paddingRight = '';
                heights.push(node.scrollHeight);
            }
            return { spinning: animations.length, heights };
        });

    expect(spinning).toBeGreaterThan(0);
    // повёрнутый углом вниз бегунок в последней строке удлинял ленту на 4 px, и лента у низа дрожала
    expect(new Set(heights).size, heights.join(' ')).toBe(1);
});

test('wide inline formula can be scrolled', async ({ page }) => {
    const answer = `Сумма $${'a_1 + '.repeat(60)}b$ получилась длинной`;
    await openChat(page, { frames: [finished('Done', answer)] });
    await submitPrompt(page);

    const response = page.locator('.agent-chat__response-text');
    await expect(response.locator(FORMULA)).toHaveCount(1, MATHJAX_LOAD);
    const scrolled = await response.evaluate((node) => {
        node.scrollLeft = node.scrollWidth;
        return node.scrollLeft;
    });
    // конец формулы не обрезан, до него можно докрутить
    expect(scrolled).toBeGreaterThan(0);
});

test('agent-history-response-renders-markdown', async ({ page }) => {
    await openChat(page, {
        history: [
            {
                id: '1',
                request: 'что сделал',
                response: 'Добавил **два** сегмента',
                createdAt: '2026-09-08T10:00:00Z',
            },
        ],
    });

    await expect(page.locator('.agent-chat__response-text strong')).toHaveText(
        'два'
    );
});

test('agent-history-clear-empties-chat', async ({ page }) => {
    await openChat(page, {
        history: [
            {
                id: '1',
                request: 'что тут написано',
                response: 'тут таблица',
                createdAt: '2026-09-08T10:00:00Z',
            },
        ],
    });
    await expect(page.locator('.agent-chat__pair')).toHaveCount(1);

    await page.getByRole('button', { name: 'Clear history' }).click();
    await page
        .getByRole('dialog', {
            name: 'Are you sure you want to clear the history?',
        })
        .getByRole('button', { name: 'Yes' })
        .click();

    await expect(page.locator('.agent-chat__pair')).toHaveCount(0);
    await expect(page.locator('.agent-chat__disclaimer')).toBeVisible();
});

/** Свой проект без открытия вкладки руками: что показано сразу при входе */
async function openProjectAsIs(page: Page, neverCompiled: boolean) {
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest();
    if (neverCompiled) {
        routeSetup.setupNeverCompiledProject();
    }
    await routeSetup.setupGetProjectRequest(200, 'default', RUNNABLE_PROGRAM);
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);

    await page.goto(`/project/${uuid}`);
    await page.waitForLoadState('domcontentloaded');
    await page.locator('.cm-content').first().waitFor({ state: 'attached' });
}

test('never-compiled-project-opens-on-the-agent', async ({ page }) => {
    await openProjectAsIs(page, true);

    // справа смотреть нечего, поэтому сразу агент
    await expect(page.locator('.agent-chat')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'AI agent' })).toHaveAttribute(
        'aria-selected',
        'true'
    );
});

test('compiled-project-opens-on-the-result', async ({ page }) => {
    await openProjectAsIs(page, false);

    await expect(page.locator('.result-container')).toBeVisible();
    await expect(page.locator('.agent-chat')).toHaveCount(0);
});

test.describe('project entry on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('never-compiled-project-opens-the-agent-screen', async ({ page }) => {
        await openProjectAsIs(page, true);

        await expect(page.locator('.agent-chat')).toBeVisible();
        // переключатель экранов подписан тем, что открыто
        await expect(
            page.locator('.mobile-view-switcher-bar__label')
        ).toHaveText('AI agent');
    });
});

test('agent-tab-is-hidden-on-a-foreign-project', async ({ page }) => {
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest();
    await routeSetup.setupGetProjectRequest(
        200,
        'withTwoSegmentsBibaAndAEqualTen'
    );
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);

    await page.goto(`/project/${uuid}`);
    await page.waitForLoadState('domcontentloaded');

    // чужой проект менять нельзя, значит и агенту там делать нечего
    await expect(page.getByRole('tab', { name: 'AI agent' })).toHaveCount(0);
    await expect(page.locator('.result-container')).toBeVisible();
});

test('agent-history-clear-hidden-for-unauthorized', async ({ page }) => {
    await openChat(page, { authenticated: false });

    await expect(
        page.getByRole('button', { name: 'Clear history' })
    ).toHaveCount(0);
});

/**
 * Настройки встречает только гость на проекте по умолчанию: чужой проект по
 * ссылке открывается на чтение, а у readonly чата нет вовсе. Своего проекта у
 * гостя ещё нет, поэтому ни ручки проекта, ни истории здесь не нужны
 */
async function openGuestChat(
    page: Page,
    options: {
        frames?: Frame[];
        dropConnection?: boolean;
        closes?: number[];
    } = {}
) {
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest(false);
    // согласие на передачу данных проверяется отдельной спекой, здесь оно дано
    await routeSetup.acceptCrossBorderConsentLocally();
    const sent = await routeSetup.setupAgentSocket(options.frames ?? [], {
        dropConnection: options.dropConnection,
        closes: options.closes,
    });

    await page.goto('/');
    await expect(page).toHaveURL('/project/default');
    // несобранный проект открывается сразу на агенте, вкладку переключать нечем
    await expect(page.locator('.agent-chat')).toBeVisible();
    return sent;
}

const authModal = (page: Page) => page.locator('.auth-modal');

/** На десктопе крестик лежит вне .auth-modal, поэтому ищем его по накладке */
const closeAuthModal = (page: Page) =>
    page
        .locator('.modal-container-overlay', {
            has: page.locator('.auth-modal'),
        })
        .getByRole('button', { name: 'Close' });

test('agent-settings-offer-login-to-a-guest', async ({ page }) => {
    await openGuestChat(page);

    await page
        .getByRole('group', { name: 'Context Size' })
        .getByRole('button', { name: '200k' })
        .click();

    await expect(authModal(page)).toBeVisible();
    // кнопка кликабельна, но значение не переключилось: задизейбленная клик бы не пропустила
    await expect(
        page
            .getByRole('group', { name: 'Context Size' })
            .getByRole('button', { name: '100k' })
    ).toHaveAttribute('aria-pressed', 'true');

    await closeAuthModal(page).click();
    await expect(authModal(page)).toBeHidden();

    await openAgentSettings(page);
    await page
        .getByRole('group', { name: 'Max Iterations' })
        .getByRole('button', { name: '1000' })
        .click();

    await expect(authModal(page)).toBeVisible();
    await expect(
        page
            .getByRole('group', { name: 'Max Iterations' })
            .getByRole('button', { name: '500' })
    ).toHaveAttribute('aria-pressed', 'true');
});

test('guest-agent-run-survives-a-swallowed-settings-click', async ({
    page,
}) => {
    const sent = await openGuestChat(page);

    await openAgentSettings(page);
    await page
        .getByRole('group', { name: 'Max Iterations' })
        .getByRole('button', { name: '1000' })
        .click();
    await expect(authModal(page)).toBeVisible();
    await closeAuthModal(page).click();
    await expect(authModal(page)).toBeHidden();

    await submitPrompt(page, 'поправь введение');

    await expect.poll(() => sent.length).toBe(1);
    const frame = sent[0] as { type: string; numberIterations: number };
    // отправка гостю осталась, а настройка ушла прежняя, потому что клик по ней проглочен
    expect(frame.type).toBe('startAgentUnauthorized');
    expect(frame.numberIterations).toBe(500);
});

const loginOffer = (page: Page) =>
    page.locator('.agent-chat__error .agent-chat__login');

test('agent-stop-reason-UnauthorizedLimitExceeded-shows-text', async ({
    page,
}) => {
    await openGuestChat(page, {
        frames: [
            {
                type: 'agentFinishedUnauthorized',
                message: null,
                stopReason: 'UnauthorizedLimitExceeded',
            },
        ],
    });
    await submitPrompt(page);

    await expect(page.locator('.agent-chat__error-text')).toHaveText(
        'You have reached the limit for unregistered users'
    );
    // по ТЗ тут же показываем окно входа
    await expect(authModal(page)).toBeVisible();
    // призыв войти ровно один: из текста ошибки он ушёл, в ленте одна кнопка
    await expect(loginOffer(page)).toHaveCount(1);
    // снятие лимита обещаем только здесь: под этой причиной вход правда помогает
    await expect(page.locator('.agent-chat__login-hint')).toContainText(
        'Logging in removes that limit'
    );
});

test('guest-agent-error-offers-login', async ({ page }) => {
    await openGuestChat(page, { frames: [finished('UnknownError', null)] });

    await submitPrompt(page, 'поправь введение');

    await expect(page.locator('.agent-chat__error-text')).toHaveText(
        'Something went wrong. Please try again'
    );
    await expect(page.locator('.agent-chat__login-hint')).toContainText(
        'With an account the agent has its own token balance'
    );
    // запрос ждёт в поле: вход откроет проект заново и от ленты ничего не оставит
    await expect.poll(() => visiblePromptText(page)).toBe('поправь введение');

    await loginOffer(page).click();

    await expect(authModal(page)).toBeVisible();
});

// GH-335: провайдер модели лежит, вход этого не исправит
test('guest-agent-provider-unavailable-does-not-offer-login', async ({
    page,
}) => {
    await openGuestChat(page, {
        frames: [finished('ProviderUnavailable', null)],
    });

    await submitPrompt(page, 'поправь введение');

    await expect(page.locator('.agent-chat__error-text')).toHaveText(
        'The AI provider is unavailable right now. It is not about your document or your balance: try again in a few minutes'
    );
    await expect(loginOffer(page)).toHaveCount(0);
});

// GH-320: гость упёрся в свой лимит шагов, кнопка входа под примечанием
test('guest-agent-iteration-limit-offers-login-under-the-notice', async ({
    page,
}) => {
    await openGuestChat(page, {
        frames: [finished('IterationLimit', 'успел частично')],
    });

    await submitPrompt(page, 'оформи решение');

    await expect(page.locator('.agent-chat__notice-text')).toContainText(
        'The agent ran out of the limit for unregistered users'
    );
    await page.locator('.agent-chat__notice .agent-chat__login').click();

    await expect(authModal(page)).toBeVisible();
});

test('guest-agent-prompt-too-long-does-not-promise-a-lifted-limit', async ({
    page,
}) => {
    await openGuestChat(page, { frames: [finished('PromptTooLong', null)] });

    await submitPrompt(page, 'очень длинный запрос');

    await expect(page.locator('.agent-chat__error-text')).toHaveText(
        'The request is too long. Shorten it and send it again'
    );
    // сокращать придётся и после входа, обещать снятие лимита тут нельзя
    const hint = page.locator('.agent-chat__login-hint');
    await expect(hint).not.toContainText('removes that limit');
    await expect(hint).not.toContainText('limit for unregistered users');
    // сама кнопка остаётся: войти гостю всё равно есть зачем
    await expect(loginOffer(page)).toHaveCount(1);
});

test('agent-error-does-not-offer-login-to-an-authorized-user', async ({
    page,
}) => {
    await openChat(page, { frames: [finished('UnknownError', null)] });

    await submitPrompt(page);

    await expect(page.locator('.agent-chat__error-text')).toHaveText(
        'Something went wrong. Please try again'
    );
    await expect(loginOffer(page)).toHaveCount(0);
});

test('guest-agent-payment-required-offers-login-not-tokens', async ({
    page,
}) => {
    await openGuestChat(page, { frames: [finished('PaymentRequired', null)] });

    await submitPrompt(page);

    // гостю пополнять нечего: его покупка всё равно начинается со входа
    await expect(
        page.getByRole('button', { name: 'Proceed to purchase tokens' })
    ).toHaveCount(0);
    await expect(loginOffer(page)).toHaveCount(1);
});

test('guest-agent-drop-does-not-offer-login', async ({ page }) => {
    await openGuestChat(page, { dropConnection: true });

    await submitPrompt(page);

    await expect(page.locator('.agent-chat__error-text')).toHaveText(
        'The connection to the agent was lost. Please try again'
    );
    // обрыв связи вход не чинит, предлагать его тут незачем
    await expect(loginOffer(page)).toHaveCount(0);
});

test('guest-agent-error-offer-fits-a-phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openGuestChat(page, { frames: [finished('UnknownError', null)] });

    await submitPrompt(page);

    await expect(loginOffer(page)).toBeVisible();
    // лента скроллится внутри себя, поэтому меряем её, а не документ
    const overflow = await page
        .locator('.agent-chat__transcript')
        .evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
});

test('unauthorized-agent-applies-returned-program', async ({ page }) => {
    await openChat(page, {
        authenticated: false,
        frames: [
            {
                type: 'agentFinishedUnauthorized',
                message: 'добавил сегмент',
                stopReason: 'Done',
                program: {
                    segments: [
                        {
                            id: 1,
                            type: 'md',
                            text: 'сегмент от агента',
                            parameters: { visible: true },
                        },
                    ],
                    parameters: { roundStrategy: 'noRound' },
                },
                hunks: [],
            },
        ],
    });

    await submitPrompt(page);

    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'добавил сегмент'
    );
    await expect(page.locator('.cm-content').first()).toContainText(
        'сегмент от агента'
    );
});

// финал гостя с препрода 28.09: программа уже с заменой, hunk описывает старую строку
test('unauthorized-agent-replace-is-drawn-in-the-editor', async ({ page }) => {
    const segment = (text: string) => ({
        segments: [{ id: 1, type: 'md', text, parameters: { visible: true } }],
        parameters: { roundStrategy: 'noRound' },
    });
    await openChat(page, {
        authenticated: false,
        program: segment('intro\nAlpha line one.\nomega') as Program,
        frames: [
            {
                type: 'agentFinishedUnauthorized',
                message: 'заменил строку',
                stopReason: 'Done',
                program: segment('intro\nBeta line one.\nomega'),
                hunks: [
                    {
                        id: 'replace',
                        type: 'replaceTextInSegment',
                        fileName: null,
                        segmentId: 1,
                        startLine: 2,
                        endLine: 2,
                        text: 'Alpha line one.',
                    },
                ],
            },
        ],
    });

    await submitPrompt(page, 'замени строку');

    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'заменил строку'
    );
    const editor = page.locator('#ide-segment-0');
    await expect(editor.locator('.cm-hunk-deleted-line')).toHaveText([
        'Alpha line one.',
    ]);
    await expect(
        editor.locator('.cm-content > .cm-line.cm-hunk-added-line')
    ).toHaveText(['Beta line one.']);
    // гость откатывает отменой, поэтому у правки одна кнопка
    await expect(editor.locator('.cm-hunk-btn--accept')).toHaveCount(1);
    await expect(editor.locator('.cm-hunk-btn--revert')).toHaveCount(0);
});

test('unauthorized-agent-sends-program-with-segment-ids', async ({ page }) => {
    const sent = await openChat(page, {
        authenticated: false,
        program: {
            segments: [
                { type: 'md', text: 'раз', parameters: { visible: true } },
                { type: 'md', text: 'два', parameters: { visible: true } },
            ],
            parameters: { roundStrategy: 'noRound' },
        },
    });

    await submitPrompt(page, 'поправь');

    await expect.poll(() => sent.length).toBe(1);
    const frame = sent[0] as {
        type: string;
        program: { segments: { id: number }[] };
    };
    expect(frame.type).toBe('startAgentUnauthorized');
    expect(frame.program.segments.map((segment) => segment.id)).toEqual([1, 2]);
});

const NO_SUCH_VARIABLE = {
    code: 301,
    payload: { segmentId: 1, line: 0, position: 4, variable: 'x' },
} as unknown as CompileErrorResult;

/** Проект с ошибкой компиляции: Run отдаёт ошибку, чат ещё не открыт */
async function openWithCompileError(page: Page) {
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest();
    await routeSetup.acceptCrossBorderConsentLocally();
    await routeSetup.setupGetProjectRequest(200, 'default', RUNNABLE_PROGRAM);
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);
    await routeSetup.setupCompilationRequest(203, 'errorBody', [
        NO_SUCH_VARIABLE,
    ]);

    await page.goto(`/project/${uuid}`);
    await page.waitForLoadState('domcontentloaded');
}

const sendErrorsButton = (page: Page) =>
    page.getByRole('button', { name: 'Send to agent' });

test('compile-errors-go-to-the-agent-prompt', async ({ page }) => {
    await openWithCompileError(page);
    await expect(sendErrorsButton(page)).toHaveCount(0);
    await page.getByRole('button', { name: /Run/i }).click();
    await expect(sendErrorsButton(page)).toBeVisible();
    const expandedPanel = page.locator('.problem-list-container-expanded');
    const expandedBefore = await expandedPanel.count();

    await sendErrorsButton(page).click();

    // чат был закрыт, кнопка его открывает
    await expect(page.locator('.agent-chat')).toBeVisible();
    await expect
        .poll(() => visiblePromptText(page))
        .toBe(
            'Fix the compilation errors:\n- Segment №1, line 1.4: No such variable x'
        );
    // кнопка живёт в заголовке панели, но сворачивать панель не должна
    await expect(expandedPanel).toHaveCount(expandedBefore);
});

test('compile-errors-do-not-overwrite-a-typed-prompt', async ({ page }) => {
    await openWithCompileError(page);
    await page.getByRole('tab', { name: 'AI agent' }).click();
    await promptField(page).fill('мой запрос');
    await page.getByRole('button', { name: /Run/i }).click();

    await sendErrorsButton(page).click();

    await expect(page.locator('div.Toastify__toast').first()).toContainText(
        'The agent prompt already has text'
    );
    await expect.poll(() => visiblePromptText(page)).toBe('мой запрос');
});

test.describe('compile errors on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('compile-errors-open-the-agent-screen', async ({ page }) => {
        await openWithCompileError(page);
        await page.getByRole('button', { name: /Run/i }).click();
        // после компиляции телефон показывает результат, панель ошибок в редакторе
        await page.locator('.mobile-view-switcher-bar__toggle').click();
        await page.getByRole('option', { name: 'Editor' }).click();

        await sendErrorsButton(page).click();

        await expect(page.locator('.agent-chat')).toBeVisible();
        await expect
            .poll(() => visiblePromptText(page))
            .toMatch(/No such variable x/);
        // ниже 16px айфон зумит страницу при фокусе на поле
        await expect(
            promptField(page).evaluate(
                (node) => getComputedStyle(node).fontSize
            )
        ).resolves.toBe('16px');
        const overflow = await page.evaluate(
            () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(0);
    });
});

test.describe('compile errors in a russian browser', () => {
    test.use({ locale: 'ru-RU' });

    test('compile-errors-follow-the-chosen-language', async ({ page }) => {
        await openWithCompileError(page);
        // браузер русский, английский выбран в шапке уже после загрузки
        await page
            .locator('.labkeeper_header__language .select-header')
            .click();
        await page
            .getByRole('listitem')
            .filter({ hasText: /^English$/ })
            .click();
        await page.getByRole('button', { name: /Run/i }).click();

        await sendErrorsButton(page).click();

        await expect
            .poll(() => visiblePromptText(page))
            .toBe(
                'Fix the compilation errors:\n- Segment №1, line 1.4: No such variable x'
            );
    });
});

test('compilation-switches-viewer-back-to-pdf', async ({ page }) => {
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest();
    await routeSetup.setupGetProjectRequest(200, 'default', RUNNABLE_PROGRAM);
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);
    await routeSetup.setupCompileProjectRequest(200, 'defaultMd');

    await page.goto(`/project/${uuid}`);
    await page.waitForLoadState('domcontentloaded');
    await page.getByRole('tab', { name: 'AI agent' }).click();
    await expect(page.locator('.agent-chat')).toBeVisible();

    await page.getByRole('button', { name: /Run/i }).click();

    // ТЗ: после компиляции открывать pdf
    await expect(page.locator('.agent-chat')).toHaveCount(0);
    await expect(page.locator('.result-container')).toBeVisible();
});

const THREE_SEGMENTS: Program = {
    segments: [1, 2, 3].map((id) => ({
        id,
        type: 'md',
        text: `сегмент ${id}\nвторая строка\nтретья строка`,
        parameters: { visible: true },
    })),
    parameters: { roundStrategy: 'noRound' },
};

/** Агент правит два сегмента: первый и третий, третий последним */
const CHANGES = [
    {
        id: 'h1',
        type: 'addLinesToSegment',
        segmentId: 1,
        startLine: 1,
        endLine: 1,
    },
    {
        id: 'h3',
        type: 'addLinesToSegment',
        segmentId: 3,
        startLine: 2,
        endLine: 2,
    },
];

async function runAgent(page: Page, frames: Frame[], changes: object[]) {
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest();
    await routeSetup.acceptCrossBorderConsentLocally();
    await routeSetup.setupGetProjectRequest(200, 'default', THREE_SEGMENTS);
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    const sent = await routeSetup.setupAgentSocket(frames);
    // до запуска агента правок нет, после старта они появляются
    await page.route(`**/public/project/${uuid}/hunk`, async (route) => {
        if (route.request().method() !== 'GET') {
            await route.continue();
            return;
        }
        await route.fulfill({ json: { hunks: sent.length ? changes : [] } });
    });

    await page.goto(`/project/${uuid}`);
    await page.waitForLoadState('domcontentloaded');
    const switcher = page.locator('.mobile-view-switcher-bar__toggle');
    if (await switcher.isVisible()) {
        await switcher.click();
        await page.getByRole('option', { name: 'AI agent' }).click();
    } else {
        await page.getByRole('tab', { name: 'AI agent' }).click();
    }
    await submitPrompt(page);
}

const segment = (page: Page, index: number) =>
    page.locator('.segment-editor-container').nth(index);

test.describe('agent run on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('finished-run-opens-the-last-change', async ({ page }) => {
        await runAgent(
            page,
            [toolCall('add_lines_to_segment'), finished('Done')],
            CHANGES
        );

        // чат и редактор тут разные экраны, после прогона открываем редактор
        await expect(
            page.locator('.mobile-view-switcher-bar__label')
        ).toHaveText('Editor');
        await expect(segment(page, 2)).toHaveClass(/is-active/);
        await expect(segment(page, 2)).toBeInViewport();
    });

    test('answer-without-changes-stays-in-the-chat', async ({ page }) => {
        await runAgent(page, [finished('Done', 'тут три сегмента')], []);

        await expect(page.locator('.agent-chat__response-text')).toHaveText(
            'тут три сегмента'
        );
        await expect(
            page.locator('.mobile-view-switcher-bar__label')
        ).toHaveText('AI agent');
    });
});

test('finished-run-on-a-desktop-does-not-move-the-editor', async ({ page }) => {
    await runAgent(
        page,
        [toolCall('add_lines_to_segment'), finished('Done')],
        CHANGES
    );
    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'готово'
    );

    // на десктопе редактор виден и так, и уже стоит на правке с шага агента
    await expect(segment(page, 0)).toHaveClass(/is-active/);
    await expect(page.locator('.agent-chat')).toBeVisible();
});

test('repeated-edit-of-one-segment-reaches-the-editor', async ({ page }) => {
    const added = (endLine: number, text: string) => ({
        id: 'same',
        type: 'addLinesToSegment',
        segmentId: 1,
        startLine: 2,
        endLine,
        text,
    });
    // вторую строку сервер дописывает в тот же hunk и id не меняет
    const server = [
        { text: 'первая', hunks: [] },
        { text: 'первая\nвторая', hunks: [added(2, 'вторая')] },
        {
            text: 'первая\nвторая\nтретья',
            hunks: [added(3, 'вторая\nтретья')],
        },
    ];
    let step = 0;
    const saved: Program[] = [];
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest();
    await routeSetup.acceptCrossBorderConsentLocally();
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest(200, 'empty', (route) =>
        saved.push(route.request().postDataJSON())
    );
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    const sent = await routeSetup.setupAgentSocket([
        toolCall('add_lines_to_segment'),
        toolCall('add_lines_to_segment'),
        finished('Done'),
    ]);
    await page.route(`**/public/project/${uuid}/hunk`, async (route) => {
        if (route.request().method() !== 'GET') {
            await route.continue();
            return;
        }
        // каждый вызов агента продвигает сервер на шаг
        if (sent.length) {
            step = Math.min(step + 1, server.length - 1);
        }
        await route.fulfill({ json: { hunks: server[step].hunks } });
    });
    await page.route(`**/public/project/${uuid}/get**`, (route) =>
        route.fulfill({
            json: {
                projectId: uuid,
                userId: 1,
                title: 'Default Project',
                lastModified: '2026-09-16T10:00:00Z',
                isPublic: false,
                projectType: 'markdown',
                program: {
                    segments: [
                        {
                            id: 1,
                            type: 'md',
                            text: server[step].text,
                            parameters: { visible: true },
                        },
                    ],
                    parameters: { roundStrategy: 'noRound' },
                },
                lastProgramResult: { segments: [] },
            },
        })
    );

    await page.goto(`/project/${uuid}`);
    await page.waitForLoadState('domcontentloaded');
    await page.getByRole('tab', { name: 'AI agent' }).click();
    await submitPrompt(page, 'добавь две строки');
    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'готово'
    );

    await expect(segment(page, 0).locator('.cm-line')).toHaveText([
        'первая',
        'вторая',
        'третья',
    ]);
    await expect(segment(page, 0).locator('.cm-hunk-added-line')).toHaveCount(
        2
    );
    // GH-189: шаги закончившегося прогона свёрнуты под кнопкой
    await page.locator('.agent-chat__steps-toggle').click();
    await expect(page.locator('.agent-chat__event-label')).toHaveText([
        'Changes have been made to segment №1',
        'Changes have been made to segment №1',
    ]);

    // старый текст при сохранении затёр бы правку агента. GH-295: своих правок
    // нет, поэтому следующий запрос программу не отправляет вовсе
    const savesBefore = saved.length;
    const runsBefore = sent.length;
    await submitPrompt(page, 'проверь');
    await expect.poll(() => sent.length).toBeGreaterThan(runsBefore);
    expect(saved.map((program) => program.segments[0].text)).not.toContain(
        'первая\nвторая'
    );
    expect(saved).toHaveLength(savesBefore);
});

test('mobile-chat-tab-is-last', async ({ page }) => {
    await page.setViewportSize({ width: 480, height: 900 });
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest();
    await routeSetup.setupGetProjectRequest(200, 'default');
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);

    await page.goto(`/project/${uuid}`);
    await page.waitForLoadState('domcontentloaded');
    await page.locator('.mobile-view-switcher-bar__toggle').click();

    const options = page.locator('.mobile-view-switcher-bar__option');
    await expect(options).toHaveText(['Files', 'Editor', 'PDF', 'AI agent']);

    // на мобильном роль переключателя играет этот список, таб-бар в колонке скрыт
    await options.last().click();
    await expect(page.locator('.agent-chat')).toBeVisible();
});

const LEAVE_CONFIRM = 'The agent is still running. Leave the page anyway?';

async function openMyProjects(page: Page) {
    await page.locator('.header-menu-select .select-header').click();
    await page
        .getByRole('listitem')
        .filter({ hasText: /^My projects$/ })
        .click();
}

test('agent-run-warns-before-closing-the-tab', async ({ page }) => {
    await openChat(page, {
        frames: [toolCall('read_segment')],
        program: RUNNABLE_PROGRAM,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    // тип забираем наружу: упавший expect внутри обработчика оставил бы
    // панель висеть и тест умер бы по таймауту вместо внятного сообщения
    const dialogs: string[] = [];
    page.once('dialog', async (dialog) => {
        dialogs.push(dialog.type());
        await dialog.dismiss();
    });
    await page.evaluate(() => window.location.reload());

    await expect.poll(() => dialogs).toEqual(['beforeunload']);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);
});

test('unauthorized-agent-run-warns-before-closing-the-tab', async ({
    page,
}) => {
    // у гостя несохранённых изменений не бывает по определению селектора,
    // так что панель тут держится только на прогоне
    await openChat(page, {
        frames: [toolCall('read_segment')],
        program: RUNNABLE_PROGRAM,
        authenticated: false,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    const dialogs: string[] = [];
    page.once('dialog', async (dialog) => {
        dialogs.push(dialog.type());
        await dialog.dismiss();
    });
    await page.evaluate(() => window.location.reload());

    await expect.poll(() => dialogs).toEqual(['beforeunload']);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);
});

test('agent-run-confirms-navigation-inside-the-app', async ({ page }) => {
    await openChat(page, {
        frames: [toolCall('read_segment')],
        program: RUNNABLE_PROGRAM,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    const messages: string[] = [];
    let leave = false;
    page.on('dialog', async (dialog) => {
        messages.push(dialog.message());
        await (leave ? dialog.accept() : dialog.dismiss());
    });

    await openMyProjects(page);
    await expect.poll(() => messages).toEqual([LEAVE_CONFIRM]);
    // отказ оставляет не только адрес, но и саму страницу нетронутой
    await expect(page).toHaveURL(`/project/${uuid}`);
    await expect(page.locator('.cm-content').first()).toBeVisible();
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    leave = true;
    await openMyProjects(page);
    await expect(page).toHaveURL('/projects');
    // ровно по одному вопросу на нажатие, лишних окон нет
    expect(messages).toEqual([LEAVE_CONFIRM, LEAVE_CONFIRM]);
});

test('finished-agent-does-not-block-navigation', async ({ page }) => {
    await openChat(page, {
        frames: [finished('Done')],
        program: RUNNABLE_PROGRAM,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'готово'
    );

    const dialogs: string[] = [];
    page.on('dialog', async (dialog) => {
        dialogs.push(dialog.type());
        await dialog.accept();
    });

    // без перезагрузки: она стёрла бы состояние чата и проверять было бы нечего
    await openMyProjects(page);

    await expect(page).toHaveURL('/projects');
    expect(dialogs).toEqual([]);
});

test('finished-agent-does-not-warn-before-closing-the-tab', async ({
    page,
}) => {
    await openChat(page, {
        frames: [finished('Done')],
        program: RUNNABLE_PROGRAM,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__response-text')).toHaveText(
        'готово'
    );

    const dialogs: string[] = [];
    page.on('dialog', async (dialog) => {
        dialogs.push(dialog.type());
        await dialog.accept();
    });

    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('.cm-content').first()).toBeVisible();

    expect(dialogs).toEqual([]);
});

test('agent-run-confirms-the-back-button', async ({ page }) => {
    await openChat(page, {
        frames: [toolCall('read_segment')],
        program: RUNNABLE_PROGRAM,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    const messages: string[] = [];
    let leave = false;
    page.on('dialog', async (dialog) => {
        messages.push(dialog.message());
        await (leave ? dialog.accept() : dialog.dismiss());
    });

    const back = page.locator('button.image-button.outline.rotate').first();
    await back.click();

    // отказ не должен ничего сбросить: уход отсюда чистит проект до перехода
    await expect.poll(() => messages).toEqual([LEAVE_CONFIRM]);
    await expect(page).toHaveURL(`/project/${uuid}`);
    await expect(page.locator('.cm-content').first()).toBeVisible();
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    leave = true;
    await back.click();

    await expect(page).toHaveURL('/projects');
    // вопрос ровно один на нажатие: к переходу агент уже погашен
    expect(messages).toEqual([LEAVE_CONFIRM, LEAVE_CONFIRM]);
});

test('agent-run-confirms-browser-history-navigation', async ({ page }) => {
    await openChat(page, {
        frames: [toolCall('read_segment')],
        program: RUNNABLE_PROGRAM,
    });
    // нужна запись позади проекта, иначе «назад» уводит с сайта совсем,
    // а это уже другой рубеж и другая панель
    await openMyProjects(page);
    await expect(page).toHaveURL('/projects');
    await page.goBack();
    await expect(page).toHaveURL(`/project/${uuid}`);

    await page.getByRole('tab', { name: 'AI agent' }).click();
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    const messages: string[] = [];
    let leave = false;
    page.on('dialog', async (dialog) => {
        messages.push(dialog.message());
        await (leave ? dialog.accept() : dialog.dismiss());
    });
    await page.goForward();

    await expect.poll(() => messages).toEqual([LEAVE_CONFIRM]);
    // отказ не должен рассинхронить адрес со страницей
    await expect(page).toHaveURL(`/project/${uuid}`);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    // а согласие должно уводить с первого раза, а не обещать и оставлять на месте
    leave = true;
    await page.goForward();
    await expect(page).toHaveURL('/projects');
    expect(messages).toEqual([LEAVE_CONFIRM, LEAVE_CONFIRM]);
});

test('history-entry-with-the-same-address-does-not-ask', async ({ page }) => {
    await openChat(page, {
        frames: [toolCall('read_segment')],
        program: RUNNABLE_PROGRAM,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    // адрес проекта может лежать в истории дважды (раньше приложение само так
    // делало), и тогда первое «назад» ведёт на него же. Спрашивать про уход
    // оттуда, откуда не уходят, нельзя: человек соглашается и остаётся на месте
    await page.evaluate(() =>
        history.pushState(
            { ...history.state, idx: (history.state?.idx ?? 0) + 1 },
            '',
            location.href
        )
    );
    const dialogs: string[] = [];
    page.on('dialog', async (dialog) => {
        dialogs.push(dialog.type());
        await dialog.accept();
    });
    await page.goBack();

    await expect(page).toHaveURL(`/project/${uuid}`);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);
    expect(dialogs).toEqual([]);
});

test.describe('русская локаль', () => {
    test.use({ locale: 'ru-RU' });

    test('leave-confirm-comes-from-the-dictionary', async ({ page }) => {
        const routeSetup = new RouteSetup(page);
        await routeSetup.setupGetUserInfoRequest();
        await routeSetup.setupGetProjectRequest(
            200,
            'default',
            RUNNABLE_PROGRAM
        );
        await routeSetup.setupGetAllProjectsRequest();
        await routeSetup.setupSaveProgramRequest();
        await routeSetup.setupListFilesRequest(200, 'emptyFiles');
        await routeSetup.setupAgentHistoryRequest([]);
        await routeSetup.setupAgentSocket([toolCall('read_segment')]);

        await page.goto(`/project/${uuid}`);
        await page.waitForLoadState('domcontentloaded');
        await page.getByRole('tab', { name: 'Агент' }).click();
        await page
            .getByPlaceholder('Опишите, что сделать с документом')
            .fill('сделай таблицу');
        await page.getByRole('button', { name: 'Отправить' }).click();
        await expect(page.locator('.agent-chat__event')).toHaveCount(1);

        const messages: string[] = [];
        page.on('dialog', async (dialog) => {
            messages.push(dialog.message());
            await dialog.dismiss();
        });
        await page.locator('.header-menu-select .select-header').click();
        await page
            .getByRole('listitem')
            .filter({ hasText: /^Мои проекты$/ })
            .click();

        await expect
            .poll(() => messages)
            .toEqual(['Агент ещё работает. Точно уйти со страницы?']);
        await expect(page).toHaveURL(`/project/${uuid}`);
    });
});

const stopButton = (page: Page) =>
    page.getByRole('button', { name: 'Stop', exact: true });

const sendButton = (page: Page) =>
    page.getByRole('button', { name: 'Send', exact: true });

test('agent-abort-button-stands-in-for-send-while-running', async ({
    page,
}) => {
    await openChat(page, { frames: [toolCall('read_segment')] });
    await expect(stopButton(page)).toHaveCount(0);

    await submitPrompt(page);

    await expect(page.locator('.agent-chat__event')).toHaveCount(1);
    await expect(stopButton(page)).toBeVisible();
    // кнопка одна и та же, иначе на телефоне раскладка поедет
    await expect(sendButton(page)).toHaveCount(0);
});

test('agent-abort-closes-the-socket-and-shows-what-changed', async ({
    page,
}) => {
    const closes: number[] = [];
    await openChat(page, {
        frames: [toolCall('add_lines_to_segment')],
        closes,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);
    // правка последнего инструмента доезжает до сервера только к прерыванию
    await new RouteSetup(page).setupListHunksRequest([
        {
            id: 'h1',
            type: 'addLinesToSegment',
            segmentId: 3,
            startLine: 1,
            endLine: 2,
        },
    ]);

    await stopButton(page).click();

    await expect(page.locator('.agent-chat__notice-text')).toContainText(
        'The run was stopped'
    );
    await expect(page.locator('.agent-chat__notice-changes li')).toHaveText([
        'Segment №3',
    ]);
    await expect.poll(() => closes).toEqual([1000]);
    // прогон окончен: поле снова набирается, а кнопка отправки вернулась
    await expect(promptField(page)).toBeEditable();
    await expect(sendButton(page)).toBeVisible();
});

test('agent-abort-of-a-guest-run-says-the-result-is-lost', async ({ page }) => {
    const closes: number[] = [];
    await openGuestChat(page, {
        frames: [toolCall('add_lines_to_segment')],
        closes,
    });
    await submitPrompt(page);
    await expect(page.locator('.agent-chat__event')).toHaveCount(1);

    await stopButton(page).click();

    await expect(page.locator('.agent-chat__notice-text')).toContainText(
        'the result is lost entirely'
    );
    // у гостя правок в ленте нет, перечислять нечего
    await expect(page.locator('.agent-chat__notice-changes')).toHaveCount(0);
    await expect.poll(() => closes).toEqual([1000]);
});

test('agent-response-code-block-wraps-without-a-scrollbar', async ({
    page,
}) => {
    const longLine =
        'Арбуз — крупная ягода с плотной зелёной полосатой коркой и сочной красной мякотью, в которой много воды и сахара';
    const answer = [
        'Предлагаю добавить сегмент:',
        '',
        '```',
        '# Арбуз',
        '',
        longLine,
        '    отступ_остаётся',
        'https://labkeeper.io/' + 'очень-длинный-адрес-без-пробелов-'.repeat(6),
        '```',
    ].join('\n');
    await openChat(page, { frames: [finished('Done', answer)] });
    await submitPrompt(page);

    const block = page.locator('.agent-chat__response-text pre');
    await expect(block).toContainText(longLine);
    // ни строка с пробелами, ни адрес без них не уходят в прокрутку
    const overflow = await block.evaluate(
        (node) => node.scrollWidth - node.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    // отступ в начале строки кода значим: перенос не должен схлопывать пробелы, как white-space: normal
    expect(
        await block.evaluate((node) => getComputedStyle(node).whiteSpace)
    ).toBe('pre-wrap');
});
