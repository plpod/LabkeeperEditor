import {
    mockContext,
    mockSaveProgramRequest,
    PROJECT_ID,
    PROJECT_TITLE,
    USER_ID,
} from '../common.ts';
import { Events } from '../../../model/service/ObserverService.ts';
import {
    AGENT_BUSY_TRACK_MS,
    AGENT_STATUS_MAX_BACKOFF_MS,
    AGENT_STATUS_POLL_MS,
} from '../../../viewModel/operation/AgentStatusService.ts';
import { RequestResult } from '../../../model/rpi';

/**
 * GH-337: проект держит прогон агента, который ведёт не эта вкладка. Редактор
 * узнаёт это у сервера, держит правки закрытыми и опрашивает статус, пока
 * проект не освободится, а потом перечитывает проект и историю
 */

jest.mock('@sentry/react', () => ({
    captureException: jest.fn(),
    addBreadcrumb: jest.fn(),
}));

const ok = <T>(body: T): RequestResult<T> => ({
    code: 200,
    body,
    isOk: true,
    isUnauth: false,
    isForbidden: false,
});

/** Ответ статуса: true и false это running, число это код ошибки, 0 обрыв связи */
type Answer = boolean | number;

const statusOf = (answer: Answer): RequestResult<{ running: boolean }> =>
    typeof answer === 'boolean'
        ? ok({ running: answer })
        : {
              code: answer,
              body: undefined as unknown as { running: boolean },
              isOk: false,
              isUnauth: answer === 401,
              isForbidden: answer === 403,
              ...(answer === 0 ? { isNetworkError: true } : {}),
          };

const RELOADED_PROGRAM = {
    segments: [
        {
            id: 1,
            type: 'latex' as const,
            text: 'правка агента',
            parameters: { visible: true },
        },
    ],
    parameters: { roundStrategy: 'noRound' as const },
};

/** Ответы статуса идут по очереди, последний повторяется */
function setup(answers: Answer[]) {
    jest.useFakeTimers();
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
    const queue = [...answers];
    ctx.rpi.getAgentStatusRequest = jest.fn(async () =>
        statusOf(queue.length > 1 ? queue.shift()! : queue[0])
    );
    ctx.rpi.getProjectRequest = jest.fn().mockResolvedValue(
        ok({
            projectId: PROJECT_ID,
            userId: USER_ID,
            title: 'Новое имя',
            lastModified: '2026-12-12T10:05:00Z',
            isPublic: false,
            projectType: 'latex',
            program: RELOADED_PROGRAM,
            lastPdf: 'https://files.labkeeper.io/p/result.pdf',
        })
    );
    ctx.rpi.listFilesRequest = jest.fn().mockResolvedValue(ok({ files: [] }));
    ctx.rpi.listHunksRequest = jest.fn().mockResolvedValue(ok({ hunks: [] }));
    ctx.rpi.getAgentHistoryRequest = jest.fn().mockResolvedValue(
        ok({
            history: [
                {
                    id: 'entry-1',
                    request: 'сделай таблицу',
                    response:
                        'Agent interrupted: the connection to the editor was lost.',
                    createdAt: '2026-12-12T10:04:00Z',
                },
            ],
        })
    );
    mockSaveProgramRequest(ctx.rpi);
    const onEvent = jest.spyOn(ctx.observerService, 'onEvent');
    const busyEvents = () =>
        onEvent.mock.calls
            .filter(([event]) => event === Events.EVENT_PROJECT_AGENT_BUSY)
            .map(([, properties]) => properties as Record<string, unknown>);
    const statusCalls = () =>
        (ctx.rpi.getAgentStatusRequest as jest.Mock).mock.calls.length;
    const busy = () => ctx.repository.chatViewModelRepository.projectBusy();
    return { ...ctx, onEvent, busyEvents, statusCalls, busy };
}

/** Прокручивает время и микрозадачи: ответы опроса успевают лечь */
const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

const last = <T>(list: T[]): T | undefined => list[list.length - 1];

afterEach(() => {
    jest.useRealTimers();
});

test('busy-project-on-open-locks-editing-polls-each-second-and-reloads-when-free', async () => {
    const ctx = setup([true, true, true, false]);

    ctx.agentChatService.onProjectOpened();
    await advance(0);

    expect(ctx.busy()).toBe(true);
    expect(ctx.editingLockService.isLocked()).toBe(true);
    expect(ctx.busyEvents()).toEqual([
        expect.objectContaining({
            phase: 'detected',
            reason: 'open',
            waited_seconds: 0,
        }),
    ]);

    await advance(AGENT_STATUS_POLL_MS);
    expect(ctx.statusCalls()).toBe(2);
    await advance(AGENT_STATUS_POLL_MS);
    expect(ctx.statusCalls()).toBe(3);
    expect(ctx.busy()).toBe(true);

    await advance(AGENT_STATUS_POLL_MS);

    expect(ctx.statusCalls()).toBe(4);
    expect(ctx.busy()).toBe(false);
    expect(ctx.editingLockService.isLocked()).toBe(false);
    // перечитано всё, что агент мог поменять
    expect(ctx.rpi.getProjectRequest).toHaveBeenCalledWith(PROJECT_ID);
    expect(ctx.programService.getCurrentProgram().segments[0].text).toBe(
        'правка агента'
    );
    expect(ctx.repository.projectViewModelRepository.project()?.title).toBe(
        'Новое имя'
    );
    expect(ctx.repository.projectViewModelRepository.pdfUri()).toBe(
        'https://files.labkeeper.io/p/result.pdf'
    );
    expect(ctx.rpi.listFilesRequest).toHaveBeenCalled();
    expect(ctx.rpi.listHunksRequest).toHaveBeenCalled();
    // запись сервера о прерванном прогоне видна без перезагрузки
    expect(
        ctx.repository.chatViewModelRepository.history().map((e) => e.id)
    ).toEqual(['entry-1']);
    expect(last(ctx.busyEvents())).toMatchObject({
        phase: 'released',
        reason: 'open',
        waited_seconds: 3,
    });

    // опрос кончился
    await advance(AGENT_STATUS_POLL_MS * 5);
    expect(ctx.statusCalls()).toBe(4);
});

test('free-project-on-open-changes-nothing', async () => {
    const ctx = setup([false]);

    ctx.agentChatService.onProjectOpened();
    await advance(AGENT_STATUS_POLL_MS * 3);

    expect(ctx.statusCalls()).toBe(1);
    expect(ctx.busy()).toBe(false);
    expect(ctx.busyEvents()).toEqual([]);
    expect(ctx.rpi.getProjectRequest).not.toHaveBeenCalled();
});

test('busy-event-repeats-every-10-seconds-while-the-lock-holds', async () => {
    const ctx = setup([true]);

    ctx.agentChatService.onProjectOpened();
    await advance(AGENT_BUSY_TRACK_MS * 2 + AGENT_STATUS_POLL_MS);

    expect(ctx.busyEvents().map((e) => e.phase)).toEqual([
        'detected',
        'waiting',
        'waiting',
    ]);
    expect(ctx.busyEvents()[2].waited_seconds).toBe(20);
});

test('hidden-tab-pauses-polling-and-return-keeps-the-wait', async () => {
    const ctx = setup([true, true, false]);
    ctx.agentChatService.onProjectOpened();
    await advance(0);

    ctx.agentChatService.onPageVisibilityChanged(false);
    await advance(60_000);

    expect(ctx.statusCalls()).toBe(1);
    expect(ctx.busyEvents().map((e) => e.phase)).toEqual(['detected']);
    expect(ctx.busy()).toBe(true);

    ctx.agentChatService.onPageVisibilityChanged(true);
    await advance(0);

    // возврат не повторяет обнаружение и не сбрасывает время ожидания
    expect(ctx.statusCalls()).toBe(2);
    expect(ctx.busyEvents().filter((e) => e.phase === 'detected')).toHaveLength(
        1
    );
    await advance(AGENT_STATUS_POLL_MS);
    expect(ctx.busy()).toBe(false);
    expect(last(ctx.busyEvents())).toMatchObject({
        phase: 'released',
        waited_seconds: 61,
    });
});

test('return-to-the-tab-checks-the-project', async () => {
    const ctx = setup([true, false]);

    ctx.agentChatService.onPageVisibilityChanged(false);
    ctx.agentChatService.onPageVisibilityChanged(true);
    await advance(0);

    expect(ctx.busy()).toBe(true);
    expect(ctx.busyEvents()[0]).toMatchObject({
        phase: 'detected',
        reason: 'return',
    });
});

test('network-errors-and-5xx-keep-the-lock-and-back-off', async () => {
    const ctx = setup([true, 500, 0, 503, false]);
    ctx.agentChatService.onProjectOpened();
    await advance(0);

    // 500: следующий через 2 с
    await advance(AGENT_STATUS_POLL_MS);
    expect(ctx.statusCalls()).toBe(2);
    await advance(2 * AGENT_STATUS_POLL_MS - 1);
    expect(ctx.statusCalls()).toBe(2);
    // обрыв: следующий через 4 с
    await advance(1);
    expect(ctx.statusCalls()).toBe(3);
    await advance(4 * AGENT_STATUS_POLL_MS - 1);
    expect(ctx.statusCalls()).toBe(3);
    await advance(1);
    expect(ctx.statusCalls()).toBe(4);
    expect(ctx.busy()).toBe(true);

    await advance(8 * AGENT_STATUS_POLL_MS);

    expect(ctx.statusCalls()).toBe(5);
    expect(ctx.busy()).toBe(false);
    expect(last(ctx.busyEvents())).toMatchObject({
        phase: 'released',
        failed_checks: 3,
    });
});

test('backoff-never-exceeds-the-ceiling', async () => {
    const ctx = setup([true, 500]);
    ctx.agentChatService.onProjectOpened();
    await advance(0);
    for (let i = 0; i < 6; i++) {
        await advance(AGENT_STATUS_MAX_BACKOFF_MS);
    }
    const before = ctx.statusCalls();

    await advance(AGENT_STATUS_MAX_BACKOFF_MS);

    expect(ctx.statusCalls()).toBe(before + 1);
    expect(ctx.busy()).toBe(true);
});

test('first-check-failing-on-open-does-not-lock', async () => {
    const ctx = setup([503]);

    ctx.agentChatService.onProjectOpened();
    await advance(AGENT_STATUS_POLL_MS * 5);

    expect(ctx.busy()).toBe(false);
    expect(ctx.statusCalls()).toBe(1);
});

test('401-stops-polling-and-handles-the-expired-session', async () => {
    const ctx = setup([true, 401]);
    const toast = jest.spyOn(ctx.repository, 'toast');
    ctx.agentChatService.onProjectOpened();
    await advance(0);

    await advance(AGENT_STATUS_POLL_MS);

    expect(ctx.busy()).toBe(false);
    expect(toast).toHaveBeenCalledWith(
        ctx.repository.dictionary.filemanager.errors.sessionExpired,
        'error'
    );
    const calls = ctx.statusCalls();
    await advance(AGENT_STATUS_POLL_MS * 5);
    expect(ctx.statusCalls()).toBe(calls);
});

test.each([403, 404])('%i-stops-polling-without-reloading', async (code) => {
    const ctx = setup([true, code]);
    ctx.agentChatService.onProjectOpened();
    await advance(0);

    await advance(AGENT_STATUS_POLL_MS * 5);

    expect(ctx.statusCalls()).toBe(2);
    expect(ctx.busy()).toBe(false);
    expect(ctx.rpi.getProjectRequest).not.toHaveBeenCalled();
});

test('read-only-project-and-guest-are-not-checked', async () => {
    const ctx = setup([true]);
    ctx.repository.projectViewModelRepository.setReadOnly(true);

    ctx.agentChatService.onProjectOpened();
    await advance(0);

    expect(ctx.statusCalls()).toBe(0);

    ctx.repository.projectViewModelRepository.setReadOnly(false);
    ctx.repository.userViewModelRepository.setUserInfo({
        isAuthenticated: false,
        email: '',
        id: 0,
        privacyPolicyAccepted: false,
        crossBorderDataTransferPolicyAccepted: false,
        tokenBalance: 0,
    });
    ctx.agentChatService.onProjectOpened();
    await advance(0);
    expect(ctx.statusCalls()).toBe(0);
});

test('423-on-the-open-project-starts-the-check', async () => {
    const ctx = setup([true]);

    ctx.agentStatusService.onProjectLocked('another-project');
    await advance(0);
    expect(ctx.statusCalls()).toBe(0);

    ctx.agentStatusService.onProjectLocked(PROJECT_ID);
    await advance(0);

    expect(ctx.busy()).toBe(true);
    expect(ctx.busyEvents()[0]).toMatchObject({ reason: 'locked' });
});

test('busy-project-refuses-a-new-agent-request', async () => {
    const ctx = setup([true]);
    ctx.agentChatService.onProjectOpened();
    await advance(0);
    ctx.repository.chatViewModelRepository.setInput('ещё запрос');

    await ctx.agentChatService.onPromptSubmit();

    expect(ctx.agentSocketState.startCalls).toBe(0);
    expect(ctx.repository.chatViewModelRepository.input()).toBe('ещё запрос');
});

test('own-run-in-this-tab-is-not-checked', async () => {
    const ctx = setup([true]);
    ctx.repository.chatViewModelRepository.setRequestState('running');

    ctx.agentStatusService.onProjectLocked(PROJECT_ID);
    await advance(0);

    expect(ctx.statusCalls()).toBe(0);
});

test('project-change-stops-the-wait', async () => {
    const ctx = setup([true]);
    ctx.agentChatService.onProjectOpened();
    await advance(0);

    ctx.agentChatService.onProjectChanged();
    await advance(AGENT_STATUS_POLL_MS * 5);

    expect(ctx.busy()).toBe(false);
    expect(ctx.statusCalls()).toBe(1);
});

test('agent-locked-stop-reason-starts-the-check', async () => {
    const ctx = setup([true]);
    ctx.repository.chatViewModelRepository.setInput('привет');
    const run = ctx.agentChatService.onPromptSubmit();
    await advance(0);
    await run;

    await ctx.agentSocketState.handlers?.onEvent({
        kind: 'finished',
        message: null,
        stopReason: 'Locked',
    });
    await advance(0);

    expect(ctx.busy()).toBe(true);
    expect(ctx.busyEvents()[0]).toMatchObject({ reason: 'locked' });
});

// после обрыва своего сокета сервер мог ещё не остановить прогон
test('socket-drop-while-the-server-holds-the-project-waits-before-the-error', async () => {
    const ctx = setup([true, true, false]);
    ctx.repository.chatViewModelRepository.setInput('привет');
    const run = ctx.agentChatService.onPromptSubmit();
    await advance(0);
    await run;

    ctx.agentSocketState.handlers?.onClosed('closed');
    await advance(0);

    const chat = ctx.repository.chatViewModelRepository;
    expect(ctx.busy()).toBe(true);
    expect(ctx.editingLockService.isLocked()).toBe(true);
    expect(chat.messages().map((m) => m.kind)).not.toContain('error');
    expect(ctx.busyEvents()[0]).toMatchObject({ reason: 'disconnect' });

    await advance(AGENT_STATUS_POLL_MS * 2);

    expect(ctx.busy()).toBe(false);
    expect(chat.requestState()).toBe('error');
    expect(last(chat.messages())).toMatchObject({
        kind: 'error',
        reason: 'disconnected',
    });
    expect(ctx.rpi.getProjectRequest).toHaveBeenCalled();
});

test('socket-drop-with-a-free-project-shows-the-error-at-once', async () => {
    const ctx = setup([false]);
    ctx.repository.chatViewModelRepository.setInput('привет');
    const run = ctx.agentChatService.onPromptSubmit();
    await advance(0);
    await run;

    ctx.agentSocketState.handlers?.onClosed('closed');
    await advance(0);

    expect(ctx.busy()).toBe(false);
    expect(
        last(ctx.repository.chatViewModelRepository.messages())
    ).toMatchObject({ kind: 'error', reason: 'disconnected' });
});

test('socket-drop-with-the-status-unknown-keeps-the-lock-and-retries', async () => {
    const ctx = setup([0, 503, false]);
    ctx.repository.chatViewModelRepository.setInput('привет');
    const run = ctx.agentChatService.onPromptSubmit();
    await advance(0);
    await run;

    ctx.agentSocketState.handlers?.onClosed('timeout');
    await advance(0);

    expect(ctx.busy()).toBe(true);
    await advance(AGENT_STATUS_MAX_BACKOFF_MS);
    expect(ctx.busy()).toBe(false);
    expect(
        last(ctx.repository.chatViewModelRepository.messages())
    ).toMatchObject({ kind: 'error', reason: 'timeout' });
});

test('stop-button-closes-with-stop-and-leaving-with-leave', async () => {
    const ctx = setup([false]);
    ctx.repository.chatViewModelRepository.setInput('привет');
    const run = ctx.agentChatService.onPromptSubmit();
    await advance(0);
    await run;

    const abort = ctx.agentChatService.onAbortClicked();
    await advance(0);
    await abort;
    expect(ctx.agentSocketState.closeKinds).toEqual(['stop']);

    ctx.repository.chatViewModelRepository.setInput('ещё');
    const second = ctx.agentChatService.onPromptSubmit();
    await advance(0);
    await second;
    ctx.agentChatService.onProjectChanged();

    expect(ctx.agentSocketState.closeKinds).toEqual(['stop', 'leave']);
});

test('open-text-file-is-reread-after-release-even-if-its-save-failed', async () => {
    const ctx = setup([true, false]);
    const ide = ctx.repository.ideViewModelRepository;
    ctx.repository.projectViewModelRepository.setFiles([
        {
            fileName: 'chapter.tex',
            url: 'https://files.labkeeper.io/p/chapter.tex',
            autogenerated: false,
        },
    ]);
    ctx.rpi.listFilesRequest = jest.fn().mockResolvedValue(
        ok({
            files: [
                {
                    fileName: 'chapter.tex',
                    url: 'https://files.labkeeper.io/p/chapter.tex',
                    autogenerated: false,
                },
            ],
        })
    );
    ide.setActiveTextFile('chapter.tex');
    ide.setTextFileContent('набрано до замка');
    // правка не дошла до сервера: сохранение упало под замком
    ide.markTextFileChanged();
    ide.setSaveTextFileRequestState('error');
    ide.setSaveProjectRequestState('error');
    const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => 'текст от агента',
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
        ctx.agentChatService.onProjectOpened();
        await advance(0);
        await advance(AGENT_STATUS_POLL_MS);
    } finally {
        globalThis.fetch = originalFetch;
    }

    expect(fetchMock).toHaveBeenCalledWith(
        'https://files.labkeeper.io/p/chapter.tex',
        { cache: 'no-store' }
    );
    expect(ide.textFileContent()).toBe('текст от агента');
    expect(ide.saveTextFileRequestState()).toBe('ok');
    expect(ide.saveProjectRequestState()).toBe('ok');
});

test('answer-arriving-after-the-tab-hid-does-not-resume-polling', async () => {
    const ctx = setup([true]);
    let answer: (value: RequestResult<{ running: boolean }>) => void = () => {};
    ctx.agentChatService.onProjectOpened();
    await advance(0);
    ctx.rpi.getAgentStatusRequest = jest.fn(
        () => new Promise((resolve) => (answer = resolve))
    );

    await advance(AGENT_STATUS_POLL_MS);
    ctx.agentChatService.onPageVisibilityChanged(false);
    answer(ok({ running: true }));
    await advance(60_000);

    expect(ctx.statusCalls()).toBe(1);
    expect(ctx.busyEvents().map((e) => e.phase)).toEqual(['detected']);
});

// пока проект перечитывается, возврат на вкладку не должен освободить его второй раз
test('return-to-the-tab-during-the-reload-does-not-release-twice', async () => {
    const ctx = setup([true, false]);
    let finishReload: () => void = () => {};
    const reload = new Promise<void>((resolve) => (finishReload = resolve));
    ctx.rpi.getProjectRequest = jest.fn(async () => {
        await reload;
        return ok({
            projectId: PROJECT_ID,
            userId: USER_ID,
            title: PROJECT_TITLE,
            lastModified: '2026-12-12T10:05:00Z',
            isPublic: false,
            projectType: 'latex',
            program: RELOADED_PROGRAM,
        });
    }) as unknown as typeof ctx.rpi.getProjectRequest;
    ctx.agentChatService.onProjectOpened();
    await advance(0);
    await advance(AGENT_STATUS_POLL_MS);

    ctx.agentChatService.onPageVisibilityChanged(false);
    ctx.agentChatService.onPageVisibilityChanged(true);
    ctx.agentChatService.onProjectOpened();
    await advance(AGENT_STATUS_POLL_MS);
    finishReload();
    await advance(0);

    expect(ctx.statusCalls()).toBe(2);
    expect(ctx.rpi.getProjectRequest).toHaveBeenCalledTimes(1);
    expect(ctx.busyEvents().filter((e) => e.phase === 'released')).toHaveLength(
        1
    );
    expect(ctx.busy()).toBe(false);
});

// после обрыва своего сокета чат ещё «ведёт прогон», а возврат на вкладку обязан возобновить опрос
test('return-to-the-tab-resumes-the-wait-after-a-socket-drop', async () => {
    const ctx = setup([true, true, false]);
    ctx.repository.chatViewModelRepository.setInput('привет');
    const run = ctx.agentChatService.onPromptSubmit();
    await advance(0);
    await run;
    ctx.agentSocketState.handlers?.onClosed('closed');
    await advance(0);
    ctx.agentChatService.onPageVisibilityChanged(false);
    await advance(30_000);
    expect(ctx.statusCalls()).toBe(1);

    ctx.agentChatService.onPageVisibilityChanged(true);
    await advance(AGENT_STATUS_POLL_MS);

    expect(ctx.busy()).toBe(false);
    expect(ctx.repository.chatViewModelRepository.requestState()).toBe('error');
});
