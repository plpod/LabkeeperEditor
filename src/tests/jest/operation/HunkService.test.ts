import { Hunk, Project } from '../../../model/domain.ts';
import {
    mockContext,
    mockDeleteHunkRequest,
    mockGetProjectRequestWithDefaultProject,
    mockListFilesRequestWithDefaultFile,
    mockListHunksRequestWithHunks,
    mockSaveProgramRequest,
    PROJECT_ID,
    USER_EMAIL,
    USER_ID,
    withoutLockPauses,
} from '../common.ts';
import { en } from '../../../viewModel/dictionaries/en.ts';
import { MockViewModelRepository } from '../../../viewModel/repository';

const sampleHunk: Hunk = {
    id: 'h1',
    type: 'addLinesToSegment',
    segmentId: 1,
    startLine: 1,
    endLine: 1,
    text: 'AI generated line',
};

const threeHunks: Hunk[] = [
    sampleHunk,
    { ...sampleHunk, id: 'h2', segmentId: 2 },
    { ...sampleHunk, id: 'h3', segmentId: 3 },
];

const deleteResult = (code: number) => ({
    code,
    body: {},
    isOk: code < 300,
    isUnauth: code === 401,
    isForbidden: code === 403,
});

const hunkListResult = (hunks: Hunk[]) => ({
    code: 200,
    body: { hunks },
    isOk: true,
    isUnauth: false,
    isForbidden: false,
});

// фоновый приём никто не ждёт, поэтому даём ему несколько кругов на завершение
const settle = async () => {
    for (let i = 0; i < 5; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
};

const toasts = (repository: ReturnType<typeof mockContext>['repository']) =>
    (repository as MockViewModelRepository).mockState().toasts;

function setOwnAuthenticatedProject(
    repository: ReturnType<typeof mockContext>['repository']
) {
    const project: Project = {
        projectId: PROJECT_ID,
        userId: USER_ID,
        title: 'Test project',
        lastModified: new Date().toISOString(),
        isPublic: false,
        program: {
            segments: [
                {
                    id: 1,
                    type: 'md',
                    text: 'hello',
                    parameters: { visible: true },
                },
            ],
            parameters: { roundStrategy: 'noRound' },
        },
        projectType: 'markdown',
    };
    repository.userViewModelRepository.setUserInfo({
        email: USER_EMAIL,
        id: USER_ID,
        isAuthenticated: true,
        privacyPolicyAccepted: true,
        crossBorderDataTransferPolicyAccepted: true,
        tokenBalance: 0,
    });
    repository.projectViewModelRepository.setProject(project);
    repository.projectViewModelRepository.setReadOnly(false);
}

test('loadHunks loads hunks for own authenticated project', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    mockListHunksRequestWithHunks(rpi, [sampleHunk]);

    await hunkService.loadHunks();

    expect(rpi.listHunksRequest).toHaveBeenCalledWith(PROJECT_ID);
    expect(repository.ideViewModelRepository.hunks()).toEqual([sampleHunk]);
});

test('loadHunks drops the answer for a project that was left', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    let answer: (value: unknown) => void = () => {};
    rpi.listHunksRequest = jest
        .fn()
        .mockReturnValue(new Promise((resolve) => (answer = resolve)));

    const loading = hunkService.loadHunks();
    // пока hunks ехали, человек открыл другой проект
    const project = repository.projectViewModelRepository.project()!;
    repository.projectViewModelRepository.setProject({
        ...project,
        projectId: 'another',
    });
    answer({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: { hunks: [sampleHunk] },
    });
    await loading;

    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
});

test('loadHunks clears hunks for readonly project without API call', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.projectViewModelRepository.setReadOnly(true);
    repository.ideViewModelRepository.setHunks([sampleHunk]);
    mockListHunksRequestWithHunks(rpi, [sampleHunk]);

    await hunkService.loadHunks();

    expect(rpi.listHunksRequest).not.toHaveBeenCalled();
    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
});

test('incognito accept removes hunks locally without DELETE', async () => {
    const { hunkService, rpi, repository } = mockContext();
    repository.userViewModelRepository.setUserInfo({
        email: '',
        id: 0,
        isAuthenticated: false,
        privacyPolicyAccepted: false,
        crossBorderDataTransferPolicyAccepted: true,
        tokenBalance: 0,
    });
    repository.ideViewModelRepository.setHunks([sampleHunk]);
    mockDeleteHunkRequest(rpi);

    await hunkService.acceptGroup(['h1']);

    expect(rpi.deleteHunkRequest).not.toHaveBeenCalled();
    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
});

test('acceptGroup calls DELETE with revert=false', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks([sampleHunk]);
    mockListHunksRequestWithHunks(rpi, []);
    mockDeleteHunkRequest(rpi);

    await hunkService.acceptGroup(['h1']);

    expect(rpi.deleteHunkRequest).toHaveBeenCalledWith(PROJECT_ID, 'h1', false);
    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
});

test('revertGroup calls DELETE sequentially with revert=true', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks([
        sampleHunk,
        { ...sampleHunk, id: 'h2' },
    ]);
    mockGetProjectRequestWithDefaultProject(rpi);
    mockListFilesRequestWithDefaultFile(rpi);
    mockListHunksRequestWithHunks(rpi, []);
    const deleteMock = jest.fn().mockResolvedValue({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: {},
    });
    rpi.deleteHunkRequest = deleteMock;

    await hunkService.revertGroup(['h1', 'h2']);

    expect(deleteMock.mock.calls).toEqual([
        [PROJECT_ID, 'h1', true],
        [PROJECT_ID, 'h2', true],
    ]);
});

test('acceptHunksInBackground removes hunks optimistically from UI', () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks([sampleHunk]);
    mockDeleteHunkRequest(rpi);
    mockListHunksRequestWithHunks(rpi, []);

    hunkService.acceptHunksInBackground(['h1']);

    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
});

test('undo clears remaining hunks and persists the pre-prompt program', async () => {
    const { programEditorService, programService, rpi, repository } =
        mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks([sampleHunk]);
    mockDeleteHunkRequest(rpi);
    mockListHunksRequestWithHunks(rpi, []);
    mockSaveProgramRequest(rpi);

    const original = {
        segments: [
            {
                id: 1,
                type: 'md' as const,
                text: 'before prompt',
                parameters: { visible: true },
            },
        ],
        parameters: { roundStrategy: 'noRound' as const },
    };
    const generated = {
        ...original,
        segments: [
            ...original.segments,
            {
                id: 2,
                type: 'md' as const,
                text: 'generated',
                parameters: { visible: true },
            },
        ],
    };
    programService.setNewProgram(original);
    programService.replaceWithNewProgram(generated);

    await programEditorService.onPrevVersionButtonClicked();

    expect(programService.getCurrentProgram()).toEqual(original);
    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
    expect(rpi.deleteHunkRequest).toHaveBeenCalledWith(
        PROJECT_ID,
        sampleHunk.id,
        false
    );
    expect(rpi.saveProgramRequest).toHaveBeenCalledWith(PROJECT_ID, original);
});

test('acceptGroup deletes hunks one by one', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockListHunksRequestWithHunks(rpi, []);
    const order: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) => {
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            order.push(`start ${hunkId}`);
            await new Promise((resolve) => setTimeout(resolve, 0));
            order.push(`end ${hunkId}`);
            inFlight -= 1;
            return deleteResult(200);
        }
    );

    await hunkService.acceptGroup(['h1', 'h2', 'h3']);

    expect(maxInFlight).toBe(1);
    expect(order).toEqual([
        'start h1',
        'end h1',
        'start h2',
        'end h2',
        'start h3',
        'end h3',
    ]);
});

test('acceptAll clears the list on a server that rewrites it whole', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    let serverHunks = [...threeHunks];
    // худший случай: мок переписывает список целиком, и одновременные удаления затирают друг друга
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) => {
            const snapshot = serverHunks;
            await new Promise((resolve) => setTimeout(resolve, 0));
            serverHunks = snapshot.filter((h) => h.id !== hunkId);
            return deleteResult(200);
        }
    );
    rpi.listHunksRequest = jest.fn(async () => hunkListResult(serverHunks));

    await hunkService.acceptAll();

    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
});

test('failed DELETE keeps the hunk and is reported', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) =>
            deleteResult(hunkId === 'h2' ? 500 : 200)
    );
    // сервер оставил у себя то, что удалить не вышло
    rpi.listHunksRequest = jest.fn(async () => hunkListResult([threeHunks[1]]));

    await hunkService.acceptAll();

    expect(repository.ideViewModelRepository.hunks()).toEqual([threeHunks[1]]);
    expect(toasts(repository)).toEqual([
        { message: en.hunks.errors.accept_failed, type: 'error' },
    ]);
});

test('DELETE with 404 counts as an accepted hunk', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockListHunksRequestWithHunks(rpi, []);
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) =>
            deleteResult(hunkId === 'h2' ? 404 : 200)
    );

    await hunkService.acceptAll();

    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
    expect(toasts(repository)).toEqual([]);
});

test('acceptHunksInBackground does not lose the second batch', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks([threeHunks[0], threeHunks[1]]);
    mockListHunksRequestWithHunks(rpi, []);
    const deleted: string[] = [];
    let releaseFirst: () => void = () => {};
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) => {
            deleted.push(hunkId);
            if (hunkId === 'h1') {
                await new Promise<void>((resolve) => (releaseFirst = resolve));
            }
            return deleteResult(200);
        }
    );

    hunkService.acceptHunksInBackground(['h1']);
    // вторая пачка приходит, пока первая ещё в отправке
    hunkService.acceptHunksInBackground(['h2']);
    // общая очередь удалений отдаёт первый DELETE следующим тактом, поэтому ждём его
    await settle();
    releaseFirst();
    await settle();

    expect(deleted).toEqual(['h1', 'h2']);
    expect(repository.ideViewModelRepository.hunks()).toEqual([]);
});

test('background accept does not run in parallel with an explicit accept', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockListHunksRequestWithHunks(rpi, []);
    const deleted: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    let releaseFirst: () => void = () => {};
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) => {
            deleted.push(hunkId);
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            if (hunkId === 'h1') {
                await new Promise<void>((resolve) => (releaseFirst = resolve));
            }
            inFlight -= 1;
            return deleteResult(200);
        }
    );

    const accepting = hunkService.acceptGroup(['h1', 'h3']);
    await settle();
    // человек печатает в сегменте 2, пока приём держит h1, и запускает фоновый приём
    hunkService.acceptHunksForSegment(2);
    releaseFirst();
    await accepting;
    await settle();

    expect(maxInFlight).toBe(1);
    expect(deleted).toEqual(['h1', 'h3', 'h2']);
});

test('background accept skips hunks that the running accept already took', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockListHunksRequestWithHunks(rpi, []);
    const deleted: string[] = [];
    let releaseFirst: () => void = () => {};
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) => {
            deleted.push(hunkId);
            if (hunkId === 'h1') {
                await new Promise<void>((resolve) => (releaseFirst = resolve));
            }
            return deleteResult(200);
        }
    );

    const accepting = hunkService.acceptAll();
    await settle();
    hunkService.acceptHunksForSegment(2);
    releaseFirst();
    await accepting;
    await settle();

    // h2 уже в работе у «Принять все», второй DELETE по нему был бы лишним
    expect(deleted).toEqual(['h1', 'h2', 'h3']);
});

test('background accept does not undo a running revertAll', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockGetProjectRequestWithDefaultProject(rpi);
    mockListFilesRequestWithDefaultFile(rpi);
    mockListHunksRequestWithHunks(rpi, []);
    let releaseFirst: () => void = () => {};
    const deleteMock = jest.fn(async (_projectId: string, hunkId: string) => {
        if (hunkId === 'h1') {
            await new Promise<void>((resolve) => (releaseFirst = resolve));
        }
        return deleteResult(200);
    });
    rpi.deleteHunkRequest = deleteMock;

    const reverting = hunkService.revertAll();
    await settle();
    hunkService.acceptHunksForSegment(2);
    releaseFirst();
    await reverting;
    await settle();

    // приём с revert=false отменил бы откат, который человек уже запросил
    expect(deleteMock.mock.calls).toEqual([
        [PROJECT_ID, 'h1', true],
        [PROJECT_ID, 'h2', true],
        [PROJECT_ID, 'h3', true],
    ]);
});

test('failed DELETE in revertGroup keeps the hunk and is reported', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockGetProjectRequestWithDefaultProject(rpi);
    mockListFilesRequestWithDefaultFile(rpi);
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) =>
            deleteResult(hunkId === 'h2' ? 500 : 200)
    );
    // сервер оставил у себя то, что откатить не вышло
    rpi.listHunksRequest = jest.fn(async () => hunkListResult([threeHunks[1]]));

    await hunkService.revertGroup(['h1', 'h2', 'h3']);

    expect(repository.ideViewModelRepository.hunks()).toEqual([threeHunks[1]]);
    expect(toasts(repository)).toEqual([
        { message: en.hunks.errors.revert_failed, type: 'error' },
    ]);
});

test('failed DELETE in revertAll keeps the hunk and is reported', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockGetProjectRequestWithDefaultProject(rpi);
    mockListFilesRequestWithDefaultFile(rpi);
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) =>
            deleteResult(hunkId === 'h2' ? 500 : 200)
    );
    rpi.listHunksRequest = jest.fn(async () => hunkListResult([threeHunks[1]]));

    await hunkService.revertAll();

    expect(repository.ideViewModelRepository.hunks()).toEqual([threeHunks[1]]);
    expect(toasts(repository)).toEqual([
        { message: en.hunks.errors.revert_failed, type: 'error' },
    ]);
});

test('failed DELETE on a history change is reported', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) =>
            deleteResult(hunkId === 'h2' ? 500 : 200)
    );
    rpi.listHunksRequest = jest.fn(async () => hunkListResult([threeHunks[1]]));

    await hunkService.acceptAllForHistoryChange();

    expect(repository.ideViewModelRepository.hunks()).toEqual([threeHunks[1]]);
    expect(toasts(repository)).toEqual([
        { message: en.hunks.errors.accept_failed, type: 'error' },
    ]);
});

test('failed DELETE in background accept is reported', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) =>
            deleteResult(hunkId === 'h2' ? 500 : 200)
    );
    rpi.listHunksRequest = jest.fn(async () => hunkListResult([threeHunks[1]]));

    hunkService.acceptHunksInBackground(['h1', 'h2', 'h3']);
    await settle();

    expect(toasts(repository)).toEqual([
        { message: en.hunks.errors.accept_failed, type: 'error' },
    ]);
});

test('401 on DELETE reports an expired session and resets the editor', async () => {
    const { hunkService, rpi, repository, resetService } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockListHunksRequestWithHunks(rpi, []);
    const resetAll = jest.spyOn(resetService, 'resetAll');
    rpi.deleteHunkRequest = jest.fn(async () => deleteResult(401));

    await hunkService.acceptAll();

    // повтор истёкшую сессию не лечит, поэтому и предлагать его нечестно
    expect(toasts(repository)).toEqual([
        { message: en.filemanager.errors.sessionExpired, type: 'error' },
    ]);
    expect(resetAll).toHaveBeenCalled();
    // после первого 401 остальные запросы пачки вернут то же самое
    expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(1);
});

test('403 on DELETE reports lost access instead of a retry', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) =>
            deleteResult(hunkId === 'h2' ? 403 : 200)
    );
    rpi.listHunksRequest = jest.fn(async () => hunkListResult([threeHunks[1]]));

    await hunkService.acceptAll();

    expect(toasts(repository)).toEqual([
        { message: en.filemanager.errors.notEnoughRights, type: 'error' },
    ]);
});

// Sentry b70c26b7: приём правки ушёл рядом с сохранением программы, и сервер
// ответил 423, пока держал проект под ним. Такой замок снимается быстро
test('423 on DELETE is retried while the project is held for a moment', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockListHunksRequestWithHunks(rpi, []);
    let lockedOnce = false;
    rpi.deleteHunkRequest = jest.fn(
        async (_projectId: string, hunkId: string) => {
            if (hunkId === 'h1' && !lockedOnce) {
                lockedOnce = true;
                return deleteResult(423);
            }
            return deleteResult(200);
        }
    );

    await withoutLockPauses(() => hunkService.acceptAll());

    expect(toasts(repository)).toEqual([]);
    expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(4);
});

// Sentry f7dfe9d7: проект держит прогон агента, и повторы его не переждали
test('423 that outlasts the retries reports a busy project and stops the batch', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    rpi.deleteHunkRequest = jest.fn(async () => deleteResult(423));
    rpi.listHunksRequest = jest.fn(async () => hunkListResult(threeHunks));

    await withoutLockPauses(() => hunkService.acceptAll());

    expect(toasts(repository)).toEqual([
        { message: en.projects.errors.project_busy, type: 'error' },
    ]);
    // запрос и два повтора для первой правки, остальные упёрлись бы в тот же замок
    expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(3);
});

// GH-179: агент вернул прежний текст поверх непринятой правки
describe('hunks that change nothing', () => {
    const programWith = (...texts: string[]) => ({
        segments: texts.map((text, index) => ({
            id: index + 1,
            type: 'latex' as const,
            text,
            parameters: { visible: true },
        })),
        parameters: { roundStrategy: 'noRound' as const },
    });
    const sameLine: Hunk = {
        id: 'same',
        type: 'replaceTextInSegment',
        segmentId: 1,
        startLine: 2,
        endLine: 2,
        text: '{\\large МФТИ}',
    };
    const realChange: Hunk = {
        id: 'real',
        type: 'replaceTextInSegment',
        segmentId: 1,
        startLine: 1,
        endLine: 1,
        text: 'old title',
    };

    test('are accepted quietly, real ones stay', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.projectViewModelRepository.setCurrentProgram(
            programWith('new title\n{\\large МФТИ}')
        );
        rpi.listHunksRequest = jest
            .fn()
            .mockResolvedValueOnce(hunkListResult([sameLine, realChange]))
            .mockResolvedValue(hunkListResult([realChange]));
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await hunkService.loadHunks();
        await settle();

        expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(1);
        expect(rpi.deleteHunkRequest).toHaveBeenCalledWith(
            PROJECT_ID,
            'same',
            false
        );
        expect(
            repository.ideViewModelRepository.hunks().map((h) => h.id)
        ).toEqual(['real']);
    });

    test('are not sent again when the accept failed', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.projectViewModelRepository.setCurrentProgram(
            programWith('new title\n{\\large МФТИ}')
        );
        mockListHunksRequestWithHunks(rpi, [sameLine]);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(500));

        await hunkService.loadHunks();
        await settle();
        await hunkService.loadHunks();
        await settle();

        // иначе приём и перечитывание ходили бы по кругу
        expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(1);
        expect(toasts(repository)).toHaveLength(1);
    });

    test('are left alone while the agent runs: the program lags behind', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.projectViewModelRepository.setCurrentProgram(
            programWith('new title\n{\\large МФТИ}')
        );
        repository.chatViewModelRepository.setRequestState('running');
        mockListHunksRequestWithHunks(rpi, [sameLine]);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await hunkService.loadHunks();
        await settle();

        expect(rpi.deleteHunkRequest).not.toHaveBeenCalled();
        expect(
            repository.ideViewModelRepository.hunks().map((h) => h.id)
        ).toEqual(['same']);
    });

    test('after a revert are judged by the new program, not the old one', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        // до отката на второй строке стоит ровно старый текст ханка
        repository.projectViewModelRepository.setCurrentProgram(
            programWith('new title\n{\\large МФТИ}')
        );
        repository.ideViewModelRepository.setHunks([realChange, sameLine]);
        mockGetProjectRequestWithDefaultProject(rpi);
        const reverted = await rpi.getProjectRequest(PROJECT_ID);
        rpi.getProjectRequest = jest.fn().mockResolvedValue({
            ...reverted,
            body: {
                ...reverted.body,
                program: programWith('old title\n{\\large Физтех}'),
            },
        });
        mockListFilesRequestWithDefaultFile(rpi);
        mockListHunksRequestWithHunks(rpi, [sameLine]);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await hunkService.revertGroup(['real']);
        await settle();

        // откатили только своё: на новой программе вторая строка уже другая, это правка
        expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(1);
        expect(rpi.deleteHunkRequest).toHaveBeenCalledWith(
            PROJECT_ID,
            'real',
            true
        );
        expect(
            repository.ideViewModelRepository.hunks().map((h) => h.id)
        ).toEqual(['same']);
    });
});

// GH-188: агент удалил файл, а человек создал новый с тем же именем
describe('deletion of a file created again', () => {
    const deleted: Hunk = {
        id: 'del',
        type: 'deleteFile',
        fileName: 'new.txt',
        text: 'old content',
    };

    test('is left out of accept all: its accept brought the old content back', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.projectViewModelRepository.setFiles([
            { autogenerated: false, fileName: 'new.txt', url: '/new.txt' },
        ]);
        repository.ideViewModelRepository.setHunks([deleted, sampleHunk]);
        mockListHunksRequestWithHunks(rpi, [deleted]);
        mockGetProjectRequestWithDefaultProject(rpi);
        mockListFilesRequestWithDefaultFile(rpi);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await hunkService.acceptAll();
        repository.ideViewModelRepository.setHunks([deleted, sampleHunk]);
        repository.projectViewModelRepository.setFiles([
            { autogenerated: false, fileName: 'new.txt', url: '/new.txt' },
        ]);
        await hunkService.revertAll();

        const sent = (rpi.deleteHunkRequest as jest.Mock).mock.calls.map(
            (call) => call[1]
        );
        // настоящая правка ушла и при приёме, и при откате, а удаление нет
        expect(sent).toEqual(['h1', 'h1']);
    });

    test('is accepted before a file takes its name', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.ideViewModelRepository.setHunks([deleted]);
        mockListHunksRequestWithHunks(rpi, []);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await expect(
            hunkService.acceptDeletionOfFileName('new.txt')
        ).resolves.toBe(true);

        expect(rpi.deleteHunkRequest).toHaveBeenCalledWith(
            PROJECT_ID,
            'del',
            false
        );
        expect(repository.ideViewModelRepository.hunks()).toEqual([]);
    });

    test('a failed accept keeps the name busy', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.ideViewModelRepository.setHunks([deleted]);
        mockListHunksRequestWithHunks(rpi, [deleted]);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(500));

        await expect(
            hunkService.acceptDeletionOfFileName('new.txt')
        ).resolves.toBe(false);
        expect(toasts(repository)).toHaveLength(1);
    });
});

// GH-242: агент сменил параметры сегмента
describe('segment parameter hunks', () => {
    const parameterHunk: Hunk = {
        id: 'params',
        type: 'changeSegmentParameters',
        segmentId: 1,
        // так их присылает сервер: нетронутые поля приходят со значением null
        previousParameters: {
            visible: null,
            hideAssignmentWithValues: false,
            hideGeneralFormula: false,
            hideValue: null,
        },
    };
    const programWithParameters = (
        parameters: Record<string, boolean>,
        text = 'a = 10 # 1'
    ) => ({
        segments: [
            {
                id: 1,
                type: 'computational' as const,
                text,
                parameters: { visible: true, ...parameters },
            },
        ],
        parameters: { roundStrategy: 'noRound' as const },
    });

    test('typing in the segment accepts its line edits but keeps the parameter change', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.ideViewModelRepository.setHunks([sampleHunk, parameterHunk]);
        mockListHunksRequestWithHunks(rpi, [parameterHunk]);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        hunkService.acceptHunksForSegment(1);
        await settle();

        expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(1);
        expect(rpi.deleteHunkRequest).toHaveBeenCalledWith(
            PROJECT_ID,
            'h1',
            false
        );
        expect(
            repository.ideViewModelRepository.hunks().map((h) => h.id)
        ).toEqual(['params']);
    });

    test('a parameter set by hand accepts the agent change of that segment', async () => {
        const { programEditorService, programService, rpi, repository } =
            mockContext();
        setOwnAuthenticatedProject(repository);
        programService.setNewProgram(
            programWithParameters({
                hideAssignmentWithValues: true,
                hideGeneralFormula: true,
            })
        );
        const otherSegment: Hunk = {
            ...parameterHunk,
            id: 'other',
            segmentId: 2,
        };
        repository.ideViewModelRepository.setHunks([
            sampleHunk,
            parameterHunk,
            otherSegment,
        ]);
        mockSaveProgramRequest(rpi);
        mockListHunksRequestWithHunks(rpi, [sampleHunk, otherSegment]);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await programEditorService.segmentEditorChangeSegmentVisibility(
            false,
            'hideGeneralFormula',
            0
        );
        await settle();

        // откат поверх затёр бы выбор человека, а правка текста и чужой сегмент ни при чём
        expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(1);
        expect(rpi.deleteHunkRequest).toHaveBeenCalledWith(
            PROJECT_ID,
            'params',
            false
        );
    });

    test('revert of a new segment restores its parameters before removing it', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        const addSegment: Hunk = {
            id: 'add',
            type: 'addSegment',
            segmentId: 1,
        };
        const addLines: Hunk = { ...sampleHunk, id: 'lines' };
        repository.ideViewModelRepository.setHunks([
            addSegment,
            addLines,
            parameterHunk,
        ]);
        mockGetProjectRequestWithDefaultProject(rpi);
        mockListFilesRequestWithDefaultFile(rpi);
        mockListHunksRequestWithHunks(rpi, []);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await hunkService.revertGroup(['add', 'lines', 'params']);

        // номер сегмента у параметров это место: после отката сегмента там стоял бы сосед
        expect(
            jest.mocked(rpi.deleteHunkRequest).mock.calls.map((call) => call[1])
        ).toEqual(['params', 'add', 'lines']);
    });

    test('a parameter change the segment already undid is accepted quietly', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.projectViewModelRepository.setCurrentProgram(
            programWithParameters({
                hideAssignmentWithValues: false,
                hideGeneralFormula: false,
            })
        );
        rpi.listHunksRequest = jest
            .fn()
            .mockResolvedValueOnce(hunkListResult([parameterHunk]))
            .mockResolvedValue(hunkListResult([]));
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await hunkService.loadHunks();
        await settle();

        expect(rpi.deleteHunkRequest).toHaveBeenCalledWith(
            PROJECT_ID,
            'params',
            false
        );
    });

    test('a real parameter change stays for the person to decide', async () => {
        const { hunkService, rpi, repository } = mockContext();
        setOwnAuthenticatedProject(repository);
        repository.projectViewModelRepository.setCurrentProgram(
            programWithParameters({
                hideAssignmentWithValues: true,
                hideGeneralFormula: false,
            })
        );
        mockListHunksRequestWithHunks(rpi, [parameterHunk]);
        rpi.deleteHunkRequest = jest.fn().mockResolvedValue(deleteResult(200));

        await hunkService.loadHunks();
        await settle();

        expect(rpi.deleteHunkRequest).not.toHaveBeenCalled();
        expect(
            repository.ideViewModelRepository.hunks().map((h) => h.id)
        ).toEqual(['params']);
    });
});

// GH-322: откат вывел бы программу за квоту: окно квоты вместо общего сообщения
test('revert past a quota keeps the hunks and opens the quota window', async () => {
    const { hunkService, rpi, repository } = mockContext();
    setOwnAuthenticatedProject(repository);
    repository.ideViewModelRepository.setHunks(threeHunks);
    mockGetProjectRequestWithDefaultProject(rpi);
    mockListFilesRequestWithDefaultFile(rpi);
    rpi.deleteHunkRequest = jest.fn(async () => ({
        ...deleteResult(422),
        body: {
            quotas: [{ kind: 'Symbols', value: '1000100', limit: '1000000' }],
        },
    }));
    rpi.listHunksRequest = jest.fn(async () => hunkListResult(threeHunks));

    expect(await hunkService.revertAll()).toBe(false);

    // остальные откаты пачки упёрлись бы в ту же квоту
    expect(rpi.deleteHunkRequest).toHaveBeenCalledTimes(1);
    expect(repository.ideViewModelRepository.hunks()).toEqual(threeHunks);
    expect(toasts(repository)).toEqual([]);
    expect(repository.settingsViewModelRepository.quotaNotice()).toEqual({
        operation: 'revert_change',
        quotas: [{ kind: 'Symbols', value: '1000100', limit: '1000000' }],
    });
});
