import { expect, test, type Page } from '@playwright/test';
import type { Program, SegmentType } from '../../model/domain.ts';
import { RouteSetup } from './mock.routeSetUp.tsx';

/**
 * GH-342: код LaTeX, вставленный в «Простую формулу» или Markdown, в
 * документе превращается в мусор. Над сегментом предлагаем сделать его
 * LaTeX-сегментом
 */

const uuid = '2cd18704-6c3f-48cb-96f1-9a923930f8cb';
const TIKZ =
    '\\begin{tikzpicture}[scale=0.12, thick]\n  \\draw (0,0) rectangle (35,55);\n\\end{tikzpicture}';

test.use({ viewport: { width: 1360, height: 900 } });

async function openProject(
    page: Page,
    type: SegmentType,
    projectType: 'latex' | 'markdown' = 'latex'
) {
    const saved: Program[] = [];
    const program: Program = {
        segments: [{ id: 1, type, text: '', parameters: { visible: true } }],
        parameters: { roundStrategy: 'noRound' },
    };
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest(true);
    if (projectType === 'latex') {
        routeSetup.setupLatexProject();
    }
    await routeSetup.setupGetProjectRequest(200, 'default', program);
    await routeSetup.setupGetAllProjectsRequest();
    await page.route(`**/public/project/${uuid}/program**`, (route) => {
        saved.push(route.request().postDataJSON() as Program);
        return route.fulfill({ status: 200, json: {} });
    });
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);
    await page.goto(`/project/${uuid}`);
    const editor = page.locator('#ide-segment-0 .cm-content');
    await expect(editor).toBeVisible({ timeout: 20000 });
    return { editor, saved };
}

async function paste(page: Page, text: string) {
    const editor = page.locator('#ide-segment-0 .cm-content');
    await editor.click();
    await editor.evaluate((node, value) => {
        const data = new DataTransfer();
        data.setData('text/plain', value);
        node.dispatchEvent(
            new ClipboardEvent('paste', {
                clipboardData: data,
                bubbles: true,
                cancelable: true,
            })
        );
    }, text);
}

const notice = (page: Page) => page.locator('.segment-type-notice');
const segmentType = (page: Page) =>
    page.locator('.segment-type-container').first();

test('LaTeX в «Простой формуле»: плашка делает сегмент LaTeX-сегментом', async ({
    page,
}) => {
    const { editor, saved } = await openProject(page, 'asciimath');
    await expect(segmentType(page)).toHaveText('Simple-formula');

    await paste(page, TIKZ);

    await expect(notice(page)).toContainText('looks like LaTeX code');
    await notice(page).getByRole('button', { name: 'Make it LaTeX' }).click();

    await expect(notice(page)).toHaveCount(0);
    await expect(segmentType(page)).toHaveText('Latex');
    // текст остался, а на сервер ушёл тот же сегмент с новым типом
    await expect(editor).toContainText('\\draw (0,0) rectangle (35,55);');
    await expect
        .poll(() => saved.at(-1)?.segments[0])
        .toMatchObject({ type: 'latex', text: TIKZ });
});

test('плашку можно закрыть, тип остаётся прежним', async ({ page }) => {
    await openProject(page, 'asciimath');

    await paste(page, TIKZ);
    await notice(page).getByRole('button', { name: 'Keep' }).click();

    await expect(notice(page)).toHaveCount(0);
    await expect(segmentType(page)).toHaveText('Simple-formula');
});

test('формула в Markdown и простая формула плашку не показывают', async ({
    page,
}) => {
    await openProject(page, 'md');

    await paste(page, '$$\\begin{align} a &= b \\end{align}$$');
    await expect(page.locator('#ide-segment-0 .cm-content')).toContainText(
        'align'
    );
    await expect(notice(page)).toHaveCount(0);

    await paste(page, TIKZ);
    await expect(notice(page)).toBeVisible();
});

test('в проекте Markdown LaTeX-сегмент код не соберёт: плашки нет', async ({
    page,
}) => {
    await openProject(page, 'asciimath', 'markdown');

    await paste(page, TIKZ);
    await expect(page.locator('#ide-segment-0 .cm-content')).toContainText(
        'tikzpicture'
    );
    await expect(notice(page)).toHaveCount(0);
});
