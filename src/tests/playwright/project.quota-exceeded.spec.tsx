import { expect, test, type Page } from '@playwright/test';
import { RouteSetup } from './mock.routeSetUp.tsx';
import type { Program } from '../../model/domain.ts';

/**
 * GH-322: сервер не сохранил документ, потому что он больше квоты. Окно
 * говорит, какая квота превышена, и открывает форму связи с готовым письмом
 */

const uuid = '2cd18704-6c3f-48cb-96f1-9a923930f8cb';

const program: Program = {
    segments: [
        { id: 1, type: 'md', text: 'текст', parameters: { visible: true } },
    ],
    parameters: { roundStrategy: 'noRound' },
};

async function openProject(page: Page) {
    const saves: number[] = [];
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest(true);
    await routeSetup.acceptCrossBorderConsentLocally();
    await routeSetup.setupGetProjectRequest(200, 'default', program);
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);
    await page.route(`**/public/project/${uuid}/program`, (route) => {
        saves.push(Date.now());
        return route.fulfill({
            status: 422,
            json: {
                quotas: [
                    { kind: 'Symbols', value: '1000512', limit: '1000000' },
                ],
            },
        });
    });
    await page.goto(`/project/${uuid}`);
    const editor = page.locator('#ide-segment-0 .cm-content');
    await expect(editor).toBeVisible({ timeout: 20_000 });
    return { editor, saves };
}

for (const viewport of [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'phone', width: 390, height: 844 },
]) {
    test(`документ больше квоты: окно с квотой и письмо в поддержку (${viewport.name})`, async ({
        page,
    }) => {
        await page.setViewportSize(viewport);
        const { editor, saves } = await openProject(page);
        if (viewport.name === 'phone') {
            await page.locator('.mobile-view-switcher-bar__toggle').click();
            await page.getByRole('option', { name: 'Editor' }).click();
        }

        await editor.click();
        await page.keyboard.type(' ещё');

        const modal = page.locator('.quota-modal');
        await expect(modal).toBeVisible({ timeout: 10_000 });
        await expect(modal).toContainText('The document is not saved');
        await expect(modal).toContainText(
            'Characters in the document: 1,000,512 of 1,000,000'
        );
        // окно целиком на экране, кнопки достижимы
        const box = await modal.boundingBox();
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);

        await modal.getByRole('button', { name: 'Contact support' }).click();

        await expect(modal).toHaveCount(0);
        await expect(
            page.getByPlaceholder('Briefly describe the subject')
        ).toHaveValue('Raise my quota');
        const message = page.getByPlaceholder(
            'Describe your question or suggestion'
        );
        await expect(message).toHaveValue(
            /Characters in the document: 1,000,512 of 1,000,000/
        );
        await expect(message).toHaveValue(new RegExp(`Project: ${uuid}`));

        // окно закрыли, а автосохранение повторилось: второй раз окно не всплывает
        await page.getByRole('button', { name: 'Cancel' }).click();
        const before = saves.length;
        await editor.click();
        await page.keyboard.type('!');
        await expect.poll(() => saves.length).toBeGreaterThan(before);
        await expect(page.locator('.quota-modal')).toHaveCount(0);
    });
}
