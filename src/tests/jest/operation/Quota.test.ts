import {
    mockContext,
    mockSaveProgramRequest,
    PROJECT_ID,
    PROJECT_TITLE,
    USER_ID,
} from '../common.ts';
import { Events } from '../../../model/service/ObserverService.ts';
import { RequestResult } from '../../../model/rpi';
import { MockViewModelRepository } from '../../../viewModel/repository';
import {
    describeQuota,
    quotaViolationsOf,
} from '../../../viewModel/utils/quota.ts';
import { ru } from '../../../viewModel/dictionaries/ru.ts';
import { en } from '../../../viewModel/dictionaries/en.ts';

/**
 * GH-322: пишущие операции отвечают 422, когда превышена квота, и ничего не
 * сохраняют. Человеку окно с превышенной квотой, значением и пределом
 */

const SYMBOLS = { kind: 'Symbols', value: '1000512', limit: '1000000' };
const FILES = { kind: 'FilesCount', value: '201', limit: '200' };

// тело 422 другого вида, чем у удачного ответа: опыту годится любой тип результата
const quotaAnswer = (
    ...quotas: { kind: string; value: string | null; limit: string | null }[]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
): RequestResult<any> => ({
    code: 422,
    body: { quotas },
    isOk: false,
    isUnauth: false,
    isForbidden: false,
});

const ok = <T>(body: T): RequestResult<T> => ({
    code: 200,
    body,
    isOk: true,
    isUnauth: false,
    isForbidden: false,
});

function setup() {
    const ctx = mockContext();
    ctx.repository.userViewModelRepository.setUserInfo({
        isAuthenticated: true,
        email: 'a@gmail.com',
        id: USER_ID,
        privacyPolicyAccepted: true,
        crossBorderDataTransferPolicyAccepted: true,
        tokenBalance: 10,
    });
    ctx.repository.projectViewModelRepository.setProject({
        projectId: PROJECT_ID,
        userId: USER_ID,
        title: PROJECT_TITLE,
        lastModified: '2026-12-12T10:00:00Z',
        isPublic: false,
        projectType: 'latex',
        program: { segments: [], parameters: { roundStrategy: 'noRound' } },
    });
    ctx.repository.projectViewModelRepository.setReadOnly(false);
    ctx.repository.persistenceViewModelRepository.setCrossBorderConsentAcceptedLocally(
        true
    );
    const onEvent = jest.spyOn(ctx.observerService, 'onEvent');
    const toasts = () =>
        (ctx.repository as MockViewModelRepository).mockState().toasts;
    const notice = () =>
        ctx.repository.settingsViewModelRepository.quotaNotice();
    return { ...ctx, onEvent, toasts, notice };
}

describe('GH-322: тело ответа 422', () => {
    test('квоты разбираются защитно', () => {
        expect(
            quotaViolationsOf({
                quotas: [
                    SYMBOLS,
                    { kind: 'Segments', value: 1001, limit: 1000 },
                    { kind: 'FileSize', value: null },
                    { value: '1' },
                    'мусор',
                ],
            })
        ).toEqual([
            SYMBOLS,
            { kind: 'Segments', value: '1001', limit: '1000' },
            { kind: 'FileSize', value: null, limit: null },
        ]);
        expect(quotaViolationsOf({ quotas: [] })).toBeNull();
        expect(quotaViolationsOf('Payload Too Large')).toBeNull();
        expect(quotaViolationsOf(null)).toBeNull();
    });

    test('строка квоты: число с разрядами, байты в МБ, неизвестная квота', () => {
        const nbsp = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
        expect(nbsp(describeQuota(SYMBOLS, ru.quota_modal, 'ru'))).toBe(
            'Символов в документе: 1 000 512 из 1 000 000'
        );
        expect(
            describeQuota(
                { kind: 'FileSize', value: '26214400', limit: '20971520' },
                en.quota_modal,
                'en'
            )
        ).toBe('File size: 25 MB of 20 MB');
        expect(
            describeQuota(
                { kind: 'Projects', value: null, limit: '50' },
                en.quota_modal,
                'en'
            )
        ).toBe('Projects: at most 50');
        expect(
            describeQuota(
                { kind: 'NewQuota', value: '3', limit: null },
                en.quota_modal,
                'en'
            )
        ).toBe('Quota NewQuota: 3');
    });
});

test('save past a quota opens the window once until a save succeeds', async () => {
    const ctx = setup();
    ctx.rpi.saveProgramRequest = jest.fn(async () => quotaAnswer(SYMBOLS));
    const ide = ctx.repository.ideViewModelRepository;

    ide.markProgramChanged();
    await ctx.loaderService.segmentEditorSaveProgram();

    expect(ide.saveProjectRequestState()).toBe('error');
    expect(ctx.notice()).toEqual({
        operation: 'save_program',
        quotas: [SYMBOLS],
    });
    expect(ctx.toasts()).toEqual([]);
    expect(ctx.onEvent).toHaveBeenCalledWith(
        Events.EVENT_QUOTA_EXCEEDED,
        expect.objectContaining({
            operation: 'save_program',
            kinds: 'Symbols',
        })
    );

    // окно закрыли, а автосохранение повторилось: второй раз не всплывает
    ctx.repository.settingsViewModelRepository.setQuotaNotice(null);
    ide.markProgramChanged();
    await ctx.loaderService.segmentEditorSaveProgram();
    expect(ctx.notice()).toBeNull();

    // сохранение прошло: следующий отказ снова покажет окно
    mockSaveProgramRequest(ctx.rpi);
    ide.markProgramChanged();
    await ctx.loaderService.segmentEditorSaveProgram();
    ctx.rpi.saveProgramRequest = jest.fn(async () => quotaAnswer(SYMBOLS));
    ide.markProgramChanged();
    await ctx.loaderService.segmentEditorSaveProgram();
    expect(ctx.notice()?.operation).toBe('save_program');
});

test('upload past a quota stops the batch without a generic message', async () => {
    const ctx = setup();
    ctx.rpi.uploadFileRequest = jest.fn(async () => quotaAnswer(FILES));
    ctx.rpi.listFilesRequest = jest.fn().mockResolvedValue(ok({ files: [] }));
    const files = ['a.png', 'b.png', 'c.png'].map(
        (name) => new File(['x'], name, { type: 'image/png' })
    );

    const uploaded = await ctx.fileManagerService.onUploadFiles(files);

    expect(uploaded).toEqual([]);
    expect(ctx.rpi.uploadFileRequest).toHaveBeenCalledTimes(1);
    expect(ctx.toasts()).toEqual([]);
    expect(ctx.notice()).toEqual({ operation: 'save_file', quotas: [FILES] });
});

test('new project past the projects quota explains it in the window', async () => {
    const ctx = setup();
    ctx.rpi.createProjectRequest = jest.fn(async () =>
        quotaAnswer({ kind: 'Projects', value: '51', limit: '50' })
    );
    const onFinished = jest.fn();

    await ctx.projectsPageService.onProjectCreate(
        { projectName: 'Курсовая', projectType: 'latex', agentMode: false },
        onFinished
    );

    expect(onFinished).toHaveBeenCalledWith(
        ctx.repository.dictionary.new_project.error.quota_exceeded
    );
    expect(ctx.notice()?.operation).toBe('create_project');
    expect(ctx.onEvent).toHaveBeenCalledWith(
        Events.EVENT_PROJECT_CREATE_FAILED,
        expect.objectContaining({ reason: 'quota_exceeded' })
    );
});

test('a 422 without a readable body still opens the window', async () => {
    const ctx = setup();
    ctx.rpi.cloneProjectRequest = jest.fn(async () => ({
        code: 422,
        body: 'Unprocessable',
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    })) as unknown as typeof ctx.rpi.cloneProjectRequest;

    await ctx.projectsPageService.onDuplicateProject(PROJECT_ID);

    expect(ctx.notice()).toEqual({ operation: 'clone_project', quotas: [] });
    expect(ctx.toasts()).toEqual([]);
});

test('agent stopped by a quota names it in the feed and opens the window', async () => {
    const ctx = setup();
    ctx.rpi.getAgentHistoryRequest = jest
        .fn()
        .mockResolvedValue(ok({ history: [] }));
    ctx.rpi.listHunksRequest = jest.fn().mockResolvedValue(ok({ hunks: [] }));
    mockSaveProgramRequest(ctx.rpi);
    ctx.repository.chatViewModelRepository.setInput('добавь главу');

    await ctx.agentChatService.onPromptSubmit();
    await ctx.agentSocketState.handlers?.onEvent({
        kind: 'finished',
        message: 'Добавил часть главы',
        stopReason: 'QuotaExceeded',
        quota: [SYMBOLS],
    });

    const messages = ctx.repository.chatViewModelRepository.messages();
    expect(messages[messages.length - 1]).toMatchObject({
        kind: 'notice',
        reason: 'QuotaExceeded',
        quotas: [SYMBOLS],
    });
    expect(ctx.notice()).toEqual({ operation: 'agent', quotas: [SYMBOLS] });
});
