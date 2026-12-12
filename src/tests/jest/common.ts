import { LEAVE_GRACE_MS } from '../../viewModel/utils/unlessLeavingPage.ts';
import {
    MockViewModelRepository,
    mockViewModelState,
    ViewModelRepository,
} from '../../viewModel/repository';
import { mockRpi, RequestResult, RichProject, Rpi } from '../../model/rpi';
import {
    mockObserver,
    ObserverService,
} from '../../model/service/ObserverService.ts';
import { setupContext } from '../../viewModel/context.ts';
import {
    AgentHandlers,
    AgentSession,
    AgentSessionCloseKind,
    AgentSessionParams,
    AgentSocket,
} from '../../model/rpi/agentSocket.ts';
import { Hunk, LabkeeperFile, Program } from '../../model/domain.ts';
import { LOCK_RETRY_DELAYS_MS } from '../../viewModel/utils/retryWhileLocked.ts';
import { VoiceRecorder, VoiceRecording } from '../../model/voice.ts';

export const USER_ID = 111;
export const USER_EMAIL = 'a@gmail.com';
export const PROJECT_ID = '2cd18704-6c3f-48cb-96f1-9a923930f8cb';
export const PROJECT_TITLE = 'biba project';
export const FILE_NAME = 'myfile.txt';
export const FILE_URL =
    'https://files.labkeeper.io/project/348484/user/43444/myfile.txt';
export const DEFAULT_INSTANT: Date = new Date('2025-09-08T12:15:38.514Z');

global.structuredClone = (val) => {
    if (val === undefined) {
        return undefined;
    }
    return JSON.parse(JSON.stringify(val));
};

/**
 * Мок порта агента. Тест сам дёргает handlers, чтобы разыграть поток событий.
 * Настоящий WebSocket трогать нельзя: в jsdom он есть и полезет в сеть.
 */
export const mockAgentSocket = () => {
    const state: {
        handlers: AgentHandlers | null;
        started: AgentSessionParams | null;
        projectId: string | null;
        program: Program | null;
        closeCalls: number;
        /** GH-337: как закрыли сессию: stop это кнопка «Стоп», leave уход из проекта */
        closeKinds: (AgentSessionCloseKind | undefined)[];
        startCalls: number;
    } = {
        handlers: null,
        started: null,
        projectId: null,
        program: null,
        closeCalls: 0,
        closeKinds: [],
        startCalls: 0,
    };

    const session: AgentSession = {
        close: (kind) => {
            state.closeCalls += 1;
            state.closeKinds.push(kind);
        },
    };

    const socket: AgentSocket = {
        startAgent: (projectId, params, handlers) => {
            state.startCalls += 1;
            state.projectId = projectId;
            state.started = params;
            state.handlers = handlers;
            return session;
        },
        startAgentUnauthorized: (params, handlers) => {
            state.startCalls += 1;
            state.started = params;
            state.program = params.program;
            state.handlers = handlers;
            return session;
        },
    };

    return { socket, state };
};

/** Микрофон для опытов: что запишется и как откажет, задаёт сам опыт */
export class FakeVoiceRecorder implements VoiceRecorder {
    supported = true;
    startError: Error | null = null;
    recording: VoiceRecording = {
        audio: new Blob([]),
        format: 'lpcm',
        sampleRateHertz: 16000,
        durationMs: 0,
    };

    isSupported() {
        return this.supported;
    }

    async start() {
        if (this.startError) {
            throw this.startError;
        }
    }

    async stop() {
        return this.recording;
    }

    cancel() {}
}

export const mockContext = () => {
    const mvs = mockViewModelState();
    const rpi: Rpi = mockRpi();
    const observerService: ObserverService = mockObserver();
    const agent = mockAgentSocket();
    const voiceRecorder = new FakeVoiceRecorder();

    return {
        ...setupContext(rpi, mvs, observerService, agent.socket, voiceRecorder),
        agentSocket: agent.socket,
        agentSocketState: agent.state,
        observerService,
        voiceRecorder,
    };
};

export function mockUserInfoWithDefaultUser(rpi: Rpi) {
    rpi.getUserInfoRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: {
            isAuthenticated: true,
            email: USER_EMAIL,
            id: USER_ID,
            privacyPolicyAccepted: true,
            crossBorderDataTransferPolicyAccepted: true,
            tokenBalance: 0,
        },
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
}

export function mockUserInfoForUnauthorized(rpi: Rpi) {
    rpi.getUserInfoRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: {
            isAuthenticated: false,
            email: '',
            id: 0,
            privacyPolicyAccepted: false,
            crossBorderDataTransferPolicyAccepted: false,
            tokenBalance: 0,
        },
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
}

export function mockS3LabsFileForDefaultLab(rpi: Rpi) {
    rpi.getS3FileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: {
            labs: [
                { name: 'biba', link: 'https://labkeeper.io/project/244383' },
            ],
        },
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
}

export function mockDefaultProjectRequestWithDefaultProject(rpi: Rpi) {
    rpi.getDefaultProjectRequest = jest.fn().mockResolvedValue({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: {
            projectId: PROJECT_ID,
            userId: USER_ID,
            title: PROJECT_TITLE,
            lastProgramResult: undefined,
            lastModified: DEFAULT_INSTANT.toISOString(),
            isPublic: false,
            program: {
                segments: [],
                parameters: {
                    roundStrategy: 'noRound',
                },
            },
            projectType: 'markdown',
        },
    } as RequestResult<RichProject>);
}

export function mockGetProjectRequestWithDefaultProject(rpi: Rpi) {
    rpi.getProjectRequest = jest.fn().mockResolvedValue({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: {
            projectId: PROJECT_ID,
            userId: USER_ID,
            title: PROJECT_TITLE,
            lastProgramResult: undefined,
            lastModified: DEFAULT_INSTANT.toISOString(),
            isPublic: false,
            program: {
                segments: [],
                parameters: {
                    roundStrategy: 'noRound',
                },
            },
            projectType: 'markdown',
        },
    } as RequestResult<RichProject>);
}

export function mockGetAllProjectsRequestWithDefaultProject(rpi: Rpi) {
    rpi.getAllProjectsRequest = jest.fn().mockResolvedValue({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: {
            projects: [
                {
                    projectId: PROJECT_ID,
                    userId: USER_ID,
                    title: PROJECT_TITLE,
                    lastModified: DEFAULT_INSTANT.toISOString(),
                    isPublic: false,
                },
            ],
        },
    });
}

export function mockListFilesRequestWithDefaultFile(rpi: Rpi) {
    rpi.listFilesRequest = jest.fn().mockResolvedValue({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: {
            files: [
                {
                    autogenerated: false,
                    fileName: FILE_NAME,
                    url: FILE_URL,
                } as LabkeeperFile,
            ],
        },
    });
}

export function matchRepositorySnapshot(repository: ViewModelRepository) {
    expect(
        (repository as MockViewModelRepository).mockState()
    ).toMatchSnapshot();
}

export function mockSaveProgramRequest(rpi: Rpi) {
    rpi.saveProgramRequest = jest.fn().mockResolvedValue({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: {},
    });
}

export function mockListHunksRequestWithHunks(rpi: Rpi, hunks: Hunk[] = []) {
    rpi.listHunksRequest = jest.fn().mockResolvedValue({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: { hunks },
    });
}

export function mockDeleteHunkRequest(rpi: Rpi) {
    rpi.deleteHunkRequest = jest.fn().mockResolvedValue({
        code: 200,
        isOk: true,
        isUnauth: false,
        isForbidden: false,
        body: {},
    });
}

export function mockAuthenticatedStartup(rpi: Rpi) {
    mockUserInfoWithDefaultUser(rpi);
    mockDefaultProjectRequestWithDefaultProject(rpi);
    mockGetProjectRequestWithDefaultProject(rpi);
    mockGetAllProjectsRequestWithDefaultProject(rpi);
    mockListFilesRequestWithDefaultFile(rpi);
    mockListHunksRequestWithHunks(rpi);
}

/**
 * Действие с повторами запросов при 423 (retryWhileLocked) без настоящих
 * пауз между ними: часы подменяются только на время действия
 */
export async function withoutLockPauses<T>(run: () => Promise<T>): Promise<T> {
    jest.useFakeTimers();
    try {
        const running = run();
        await jest.advanceTimersByTimeAsync(
            LOCK_RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0) + 1
        );
        return await running;
    } finally {
        jest.useRealTimers();
    }
}

/**
 * GH-326: сообщение и событие об обрыве связи ждут, не уходит ли страница.
 * Действие идёт с подменёнными часами, а потом ожидание проматывается
 */
export async function pastLeaveGrace<T>(run: () => Promise<T>): Promise<T> {
    jest.useFakeTimers();
    try {
        const running = run();
        await jest.advanceTimersByTimeAsync(LEAVE_GRACE_MS + 1);
        return await running;
    } finally {
        jest.useRealTimers();
    }
}
