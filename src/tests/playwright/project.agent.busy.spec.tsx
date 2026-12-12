import { expect, test, type Page } from '@playwright/test';
import { RouteSetup } from './mock.routeSetUp.tsx';
import type { AgentHistoryEntry, Program } from '../../model/domain.ts';

/**
 * GH-337: проект держит прогон агента, начатый в другой вкладке. Редактор
 * узнаёт это у сервера при открытии, закрывает правки и показывает это в
 * ленте и значке сохранения, а когда проект освободился, перечитывает его
 */

const uuid = '2cd18704-6c3f-48cb-96f1-9a923930f8cb';

test.use({ viewport: { width: 1360, height: 900 } });

const programWith = (text: string): Program => ({
    segments: [{ id: 1, type: 'md', text, parameters: { visible: true } }],
    parameters: { roundStrategy: 'noRound' },
});

async function openBusyProject(page: Page) {
    const state = { running: true, statusCalls: 0 };
    let program = programWith('до агента');
    const routeSetup = new RouteSetup(page);
    await routeSetup.setupGetUserInfoRequest(true);
    await routeSetup.acceptCrossBorderConsentLocally();
    await routeSetup.setupGetAllProjectsRequest();
    await routeSetup.setupSaveProgramRequest();
    await routeSetup.setupListFilesRequest(200, 'emptyFiles');
    // мок отдаёт свою копию истории: дописываем в неё
    const history: AgentHistoryEntry[] =
        await routeSetup.setupAgentHistoryRequest([]);
    await routeSetup.setupAgentSocket([]);
    await page.route(`**/public/project/${uuid}/get`, (route) =>
        route.fulfill({
            json: {
                projectId: uuid,
                userId: 1,
                title: 'Default Project',
                lastModified: '2026-12-12T10:00:00Z',
                isPublic: false,
                projectType: 'markdown',
                program,
            },
        })
    );
    await page.route(`**/public/project/${uuid}/agent/status`, (route) => {
        state.statusCalls += 1;
        return route.fulfill({ json: { running: state.running } });
    });
    await page.goto(`/project/${uuid}`);
    await expect(page.locator('#ide-segment-0 .cm-content')).toBeVisible({
        timeout: 20_000,
    });
    return {
        state,
        /** Агент из другой вкладки закончил: правка в программе и запись в истории */
        finish: () => {
            program = programWith('после агента');
            history.push({
                id: 'entry-1',
                request: 'перепиши сегмент',
                response: 'готово',
                createdAt: '2026-12-12T10:05:00Z',
            });
            state.running = false;
        },
    };
}

test('проект, занятый агентом другой вкладки, закрыт для правок, пока тот не закончит', async ({
    page,
}) => {
    const { state, finish } = await openBusyProject(page);
    const editor = page.locator('#ide-segment-0 .cm-content');

    await page.getByRole('tab', { name: 'AI agent' }).click();
    await expect(page.locator('.agent-chat__busy')).toContainText(
        'The agent is still working on the project or stopping'
    );
    await expect(
        page.locator('.save-status [aria-label*="busy with the agent"]')
    ).toBeVisible();
    // набор текста не проходит: правки закрыты, как во время своего прогона
    await editor.click();
    await page.keyboard.type('xyz');
    await expect(editor).toHaveText('до агента');
    await expect(page.locator('.run-button')).toBeDisabled();
    // опрос идёт раз в секунду
    await expect.poll(() => state.statusCalls).toBeGreaterThan(2);

    finish();

    await expect(page.locator('.agent-chat__busy')).toHaveCount(0);
    await expect(editor).toHaveText('после агента');
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await expect(editor).toHaveText('после агента!');
    await expect(page.locator('.agent-chat__pair')).toHaveCount(1);
    await expect(
        page.locator('.save-status [aria-label*="busy with the agent"]')
    ).toHaveCount(0);
});
