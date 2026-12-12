import { expect, test, type Page } from '@playwright/test';
import { RouteSetup } from './mock.routeSetUp.tsx';
import { Program, Segment } from '../../model/domain.ts';

const uuid = '2cd18704-6c3f-48cb-96f1-9a923930f8cb';

function mdSegment(id: number): Segment {
    return {
        id,
        type: 'md',
        text: `segment ${id}`,
        parameters: { visible: true },
    };
}

async function openProject(page: Page, count: number) {
    const segments = Array.from({ length: count }, (_, i) => mdSegment(i + 1));
    const program: Program = {
        segments,
        parameters: { roundStrategy: 'noRound' },
    };
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest();
    await routeSetup.setupGetProjectRequest(200, 'default', program);
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);
    await page.goto(`/project/${uuid}`);
    await expect(
        page.locator('.segment-editor-container .cm-content')
    ).toHaveCount(count, { timeout: 30_000 });
}

/*
GH-352: список типов сегмента у нижнего края колонки уходил под кнопку
«Выполнить». Теперь он растёт вверх и виден целиком, а у верхнего края
по-прежнему растёт вниз
 */
test('segment-divider-menu-near-run-button-opens-upward', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openProject(page, 12);

    const scroller = page.locator('.ide-flexibility-container');
    await scroller.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
    });
    const dividers = page.locator('.segment-divider');
    const last = dividers.last();
    await last.locator('.divider-button').click();

    const dropdown = last.locator('.divider-dropdown');
    await expect(dropdown).toBeVisible();
    await expect(dropdown).toHaveClass(/divider-dropdown--up/);
    const menuBox = await dropdown.boundingBox();
    const runBox = await page.locator('.run-button-bar').boundingBox();
    const scrollerBox = await scroller.boundingBox();
    expect(menuBox && runBox && scrollerBox).toBeTruthy();
    // весь список выше кнопки и не обрезан верхом колонки
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(runBox!.y + 0.5);
    expect(menuBox!.y).toBeGreaterThanOrEqual(scrollerBox!.y - 0.5);
    // последний пункт можно нажать: его ничто не перекрывает
    await dropdown.locator('button').last().click({ trial: true });
});

test('segment-divider-menu-near-top-opens-downward', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openProject(page, 12);

    const first = page.locator('.segment-divider').first();
    const button = first.locator('.divider-button');
    await button.click();
    const dropdown = first.locator('.divider-dropdown');
    await expect(dropdown).toBeVisible();
    await expect(dropdown).not.toHaveClass(/divider-dropdown--up/);
    const menuBox = await dropdown.boundingBox();
    const buttonBox = await button.boundingBox();
    expect(menuBox!.y).toBeGreaterThanOrEqual(buttonBox!.y - 0.5);
});
