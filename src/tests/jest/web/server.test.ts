import axios from 'axios';
import * as Sentry from '@sentry/react';
import { Program } from '../../../model/domain.ts';
import { NETWORK_ERROR_CODE, RequestResult, Rpi } from '../../../model/rpi';
import { Events } from '../../../model/service/ObserverService.ts';
import { WebRpi } from '../../../web/server';
import {
    adoptAnalyticsSessionId,
    LABKEEPER_SESSION_HEADER,
} from '../../../web/session.ts';
import { setRequestLanguage } from '../../../web/requestLanguage.ts';
import { VoiceRecording } from '../../../model/voice.ts';
import { pastLeaveGrace } from '../common.ts';

const createRpi = () => {
    const observerService = {
        init: jest.fn(),
        onEvent: jest.fn(),
        setUserState: jest.fn(),
        onLogout: jest.fn(),
    };
    return { rpi: new WebRpi(observerService), observerService };
};

// адреса нужны всем методам: без адреса .replace бросает TypeError, и опыт видит сетевую ошибку вместо ответа
jest.mock('../../../constants.ts', () => ({
    URLS: {
        compile: '/api/v4/public/compile',
        compilePdf: '/api/v4/public/compile/pdf',
        compileProject: '/api/v4/public/project/{id}/compile',
        compileProjectPdf: '/api/v4/public/project/{id}/compile/pdf',
        navigationDocToPdf: '/api/v4/public/project/{id}/navigation/pdf',
        navigationPdfToDoc: '/api/v4/public/project/{id}/navigation/doc',
        hunkMarks: '/api/v4/public/project/{id}/navigation/hunks',
        getAllProjects: '/api/v4/public/project/all',
        getDefaultProject: '/api/v4/public/project/default',
        blogExampleProgram: '/api/v4/public/blog/{slug}/program',
        createProject: '/api/v4/public/project/create',
        cloneProject: '/api/v4/public/project/{id}/clone',
        importProject: '/api/v4/public/project/import',
        listTemplates: '/api/v4/public/templates',
        deleteProject: '/api/v4/public/project/{id}/delete',
        exportProject: '/api/v4/public/project/{id}/export',
        exportProjectTex: '/api/v4/public/project/{id}/export/tex',
        getProject: '/api/v4/public/project/{id}/get',
        setProgram: '/api/v4/public/project/{id}/program',
        setTitle: '/api/v4/public/project/{id}/title',
        setVisibility: '/api/v4/public/project/{id}/visibility',
        setType: '/api/v4/public/project/{id}/type',
        setTags: '/api/v4/public/project/{id}/tags',
        listHunks: '/api/v4/public/project/{id}/hunk',
        deleteHunk: '/api/v4/public/project/{id}/hunk/{hunkId}',
        agentHistory: '/api/v4/public/project/{id}/history',
        agentHistoryEntry: '/api/v4/public/project/{id}/history/{entryId}',
        agentStatus: '/api/v4/public/project/{id}/agent/status',
        filesGetList: '/api/v4/public/project/{id}/file/list',
        uploadFile: '/api/v4/public/project/{id}/file/upload',
        renameFile: '/api/v2/public/project/{id}/file/rename',
        deleteFile: '/api/v4/public/project/{id}/file/delete',
        renameFolder: '/api/v4/public/project/{id}/file/folder/rename',
        deleteFolder: '/api/v4/public/project/{id}/file/folder/delete',
        UserInfo: '/api/v4/public/user-info',
        PrivacyPolicyAcceptance: '/api/v4/public/privacy-policy/accept',
        CrossBorderDataTransferPolicyAcceptance:
            '/api/v4/public/cross-border-data-transfer-policy/accept',
        S3File: 'https://files.labkeeper.io/',
        Email: '/api/v4/public/email',
        Code: '/api/v4/public/code',
        Password: '/api/v4/public/password',
        Contact: '/api/v4/public/contact',
        billingPricing: '/api/v4/public/billing/pricing',
        speechRecognize: '/api/v4/public/speech/recognize',
        billingPurchases: '/api/v4/public/billing/purchases',
        FormLogin: '/api/v4/sec/formlogin',
        OauthCode: '/api/v4/sec/login/oauth2/code',
        Logout: '/api/v4/sec/logout',
    },
}));

jest.mock('@sentry/react', () => ({
    captureException: jest.fn(),
    addBreadcrumb: jest.fn(),
}));

jest.mock('axios', () => ({
    __esModule: true,
    default: {
        post: jest.fn(),
        get: jest.fn(),
        delete: jest.fn(),
        put: jest.fn(),
        interceptors: {
            request: { use: jest.fn() },
            response: { use: jest.fn() },
        },
    },
}));

// перехватчик регистрируется один раз при импорте модуля, а beforeEach чистит mock.calls
const attachSessionHeader = (axios.interceptors.request.use as jest.Mock).mock
    .calls[0][0] as (config: { headers: Record<string, string> }) => {
    headers: Record<string, string>;
};

const PROJECT_ID = 'project-id';

const PCM_RECORDING: VoiceRecording = {
    audio: new Blob([new Uint8Array(32)]),
    format: 'lpcm',
    sampleRateHertz: 16000,
    durationMs: 1000,
};
const program: Program = {
    segments: [],
    parameters: { roundStrategy: 'noRound' },
};

type RpiCase = {
    method: keyof Rpi;
    source: string;
    // метод работает с проектом, и его id должен дойти до события
    scoped: boolean;
    // 423 в списке ожидаемых кодов метода
    expects423: boolean;
    call: (rpi: WebRpi) => Promise<RequestResult<unknown>>;
};

// все методы Rpi: забытый projectId или источник в одном из них иначе проходит молча
const RPI_CASES: RpiCase[] = [
    {
        method: 'setProjectTypeRequest',
        source: 'project',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.setProjectTypeRequest(PROJECT_ID, 'latex'),
    },
    {
        method: 'pdfCompilationRequest',
        source: 'compile',
        scoped: false,
        expects423: true,
        call: (rpi) => rpi.pdfCompilationRequest(program),
    },
    {
        method: 'compilationRequest',
        source: 'compile',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.compilationRequest(program),
    },
    {
        method: 'contactFormRequest',
        source: 'contact',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.contactFormRequest('subject', 'body'),
    },
    {
        method: 'compileProjectRequest',
        source: 'compile',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.compileProjectRequest(PROJECT_ID),
    },
    {
        method: 'compileProjectPdfRequest',
        source: 'compile',
        scoped: true,
        expects423: true,
        call: (rpi) => rpi.compileProjectPdfRequest(PROJECT_ID),
    },
    {
        method: 'navigationDocToPdfRequest',
        source: 'synctex',
        scoped: true,
        expects423: true,
        call: (rpi) =>
            rpi.navigationDocToPdfRequest(PROJECT_ID, {
                segmentId: 1,
                line: 1,
            }),
    },
    {
        method: 'hunkMarksRequest',
        source: 'synctex',
        scoped: true,
        expects423: true,
        call: (rpi) => rpi.hunkMarksRequest(PROJECT_ID),
    },
    {
        method: 'navigationPdfToDocRequest',
        source: 'synctex',
        scoped: true,
        expects423: true,
        call: (rpi) =>
            rpi.navigationPdfToDocRequest(PROJECT_ID, {
                page: 1,
                x: 1,
                y: 1,
            }),
    },
    {
        method: 'uploadFileRequest',
        source: 'file',
        scoped: true,
        expects423: true,
        call: (rpi) =>
            rpi.uploadFileRequest(new FormData(), PROJECT_ID, 'main.tex'),
    },
    {
        method: 'deleteFileRequest',
        source: 'file',
        scoped: true,
        expects423: true,
        call: (rpi) => rpi.deleteFileRequest('main.tex', PROJECT_ID),
    },
    {
        method: 'listFilesRequest',
        source: 'file',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.listFilesRequest(PROJECT_ID),
    },
    {
        method: 'setTitleRequest',
        source: 'project',
        scoped: true,
        expects423: true,
        call: (rpi) => rpi.setTitleRequest(PROJECT_ID, 'title'),
    },
    {
        method: 'getDefaultProjectRequest',
        source: 'project',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.getDefaultProjectRequest('en', program, 'latex'),
    },
    {
        method: 'getBlogExampleProgramRequest',
        source: 'blog',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.getBlogExampleProgramRequest('latex-formulas'),
    },
    {
        method: 'getProjectRequest',
        source: 'project',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.getProjectRequest(PROJECT_ID),
    },
    {
        method: 'exportProjectRequest',
        source: 'project',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.exportProjectRequest(PROJECT_ID),
    },
    {
        method: 'exportProjectTexRequest',
        source: 'compile',
        scoped: true,
        // LaTeX-архив выполняет программу, и сессия сборки может быть занята
        expects423: true,
        call: (rpi) => rpi.exportProjectTexRequest(PROJECT_ID),
    },
    {
        method: 'renameFileRequest',
        source: 'file',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.renameFileRequest('a.tex', 'b.tex', PROJECT_ID),
    },
    {
        method: 'renameFolderRequest',
        source: 'file',
        scoped: true,
        // папку может держать другая операция: замок тут штатный ответ
        expects423: true,
        call: (rpi) => rpi.renameFolderRequest('a', 'b', PROJECT_ID),
    },
    {
        method: 'deleteFolderRequest',
        source: 'file',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.deleteFolderRequest('a', PROJECT_ID),
    },
    {
        method: 'getAllProjectsRequest',
        source: 'project',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.getAllProjectsRequest(),
    },
    {
        method: 'createProjectRequest',
        source: 'project',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.createProjectRequest('name', program, 'latex'),
    },
    {
        method: 'cloneProjectRequest',
        source: 'project',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.cloneProjectRequest(PROJECT_ID),
    },
    {
        method: 'importProjectRequest',
        source: 'project',
        scoped: false,
        expects423: false,
        call: (rpi) =>
            rpi.importProjectRequest(
                new File(['PK'], 'report.zip', { type: 'application/zip' })
            ),
    },
    {
        method: 'listTemplatesRequest',
        source: 'template',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.listTemplatesRequest({ page: 0, size: 100 }),
    },
    {
        method: 'deleteProjectRequest',
        source: 'project',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.deleteProjectRequest(PROJECT_ID),
    },
    {
        method: 'saveProgramRequest',
        source: 'program',
        scoped: true,
        expects423: true,
        call: (rpi) => rpi.saveProgramRequest(PROJECT_ID, program),
    },
    {
        method: 'setProjectVisibilityRequest',
        source: 'project',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.setProjectVisibilityRequest(PROJECT_ID, true),
    },
    {
        method: 'setProjectTagsRequest',
        source: 'project',
        scoped: true,
        expects423: false,
        call: (rpi) =>
            rpi.setProjectTagsRequest(PROJECT_ID, [
                { name: 'Физика', color: '#4469e0' },
            ]),
    },
    {
        method: 'sendEmailWithCodeRequest',
        source: 'auth',
        scoped: false,
        expects423: false,
        call: (rpi) =>
            rpi.sendEmailWithCodeRequest('a@b.c', true, 'en', 'captcha'),
    },
    {
        method: 'checkCodeRequest',
        source: 'auth',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.checkCodeRequest('a@b.c', '1234'),
    },
    {
        method: 'setPasswordRequest',
        source: 'auth',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.setPasswordRequest('a@b.c', '1234', 'pass', true),
    },
    {
        method: 'getUserInfoRequest',
        source: 'user',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.getUserInfoRequest(),
    },
    {
        method: 'acceptPrivacyPolicyRequest',
        source: 'user',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.acceptPrivacyPolicyRequest(),
    },
    {
        method: 'acceptCrossBorderDataTransferPolicyRequest',
        source: 'user',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.acceptCrossBorderDataTransferPolicyRequest(),
    },
    {
        method: 'recognizeSpeechRequest',
        source: 'speech',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.recognizeSpeechRequest(PCM_RECORDING, 'ru-RU'),
    },
    {
        method: 'getBillingPricingRequest',
        source: 'billing',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.getBillingPricingRequest(),
    },
    {
        method: 'createBillingPurchaseRequest',
        source: 'billing',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.createBillingPurchaseRequest('price-1'),
    },
    {
        method: 'listBillingPurchasesRequest',
        source: 'billing',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.listBillingPurchasesRequest(),
    },
    {
        method: 'getS3FileRequest',
        source: 'file',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.getS3FileRequest('image.png'),
    },
    {
        method: 'formLoginRequest',
        source: 'auth',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.formLoginRequest('user', 'pass', 'captcha'),
    },
    {
        method: 'oauthCodeRequest',
        source: 'auth',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.oauthCodeRequest('code', 'state'),
    },
    {
        method: 'logoutRequest',
        source: 'auth',
        scoped: false,
        expects423: false,
        call: (rpi) => rpi.logoutRequest(),
    },
    {
        method: 'listHunksRequest',
        source: 'hunk',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.listHunksRequest(PROJECT_ID),
    },
    {
        method: 'deleteHunkRequest',
        source: 'hunk',
        scoped: true,
        expects423: true,
        call: (rpi) => rpi.deleteHunkRequest(PROJECT_ID, 'hunk-1', true),
    },
    {
        method: 'getAgentHistoryRequest',
        source: 'agent_history',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.getAgentHistoryRequest(PROJECT_ID),
    },
    {
        method: 'clearAgentHistoryRequest',
        source: 'agent_history',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.clearAgentHistoryRequest(PROJECT_ID),
    },
    {
        method: 'deleteAgentHistoryEntryRequest',
        source: 'agent_history',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.deleteAgentHistoryEntryRequest(PROJECT_ID, 'e-1'),
    },
    {
        method: 'getAgentStatusRequest',
        source: 'agent_status',
        scoped: true,
        expects423: false,
        call: (rpi) => rpi.getAgentStatusRequest(PROJECT_ID),
    },
];

const HTTP_METHODS = ['post', 'get', 'delete', 'put'] as const;

// сервер отвечает этим кодом на любой запрос; axios отклоняет всё, что не 2xx
/** Так axios сообщает об обрыве: ошибка есть, ответа нет */
const networkError = () =>
    Object.assign(new Error('Network Error'), {
        isAxiosError: true,
        code: 'ERR_NETWORK',
    });

const respondWith = (status: number) => {
    HTTP_METHODS.forEach((name) => {
        const mock = axios[name] as jest.Mock;
        if (status < 300) {
            mock.mockResolvedValue({ status, data: {} });
        } else {
            mock.mockRejectedValue({ response: { status, data: {} } });
        }
    });
};

const lockedEvents = (onEvent: jest.Mock) =>
    onEvent.mock.calls.filter(
        ([event]) => event === Events.EVENT_PROJECT_LOCKED
    );

describe('WebRpi', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    // GH-271: запись уходит файлом, формат и язык в параметрах (спека, recognizeSpeech)
    test.each([
        [
            'lpcm',
            PCM_RECORDING,
            { format: 'lpcm', sampleRateHertz: 16000, lang: 'en-US' },
            'voice.pcm',
        ],
        [
            'oggopus',
            {
                audio: new Blob([new Uint8Array(32)], { type: 'audio/ogg' }),
                format: 'oggopus',
                durationMs: 1000,
            } as VoiceRecording,
            // частоту сервер спрашивает только у PCM
            { format: 'oggopus', lang: 'en-US' },
            'voice.ogg',
        ],
    ])(
        'recognizeSpeechRequest sends a %s recording as a file',
        async (_format, recording, params, fileName) => {
            const postMock = axios.post as jest.Mock;
            postMock.mockResolvedValue({ status: 200, data: { text: 'hi' } });
            const { rpi } = createRpi();

            const result = await rpi.recognizeSpeechRequest(recording, 'en-US');

            expect(result.body).toEqual({ text: 'hi' });
            const [url, body, config] = postMock.mock.calls[0];
            expect(url).toBe('/api/v4/public/speech/recognize');
            expect(config.params).toEqual(params);
            const file = (body as FormData).get('file') as File;
            expect(file.name).toBe(fileName);
            expect(file.size).toBe(32);
        }
    );

    // 402 и прочие ответы из спеки объясняются человеку, в мониторинг они не идут
    test.each([400, 402, 413, 503])(
        'expected %i from recognizeSpeechRequest does not go to Sentry',
        async (code) => {
            respondWith(code);
            const { rpi, observerService } = createRpi();

            const result = await rpi.recognizeSpeechRequest(
                PCM_RECORDING,
                'ru-RU'
            );

            expect(result.code).toBe(code);
            expect(Sentry.captureException).not.toHaveBeenCalled();
            expect(observerService.onEvent).not.toHaveBeenCalledWith(
                Events.EVENT_RPI_UNKNOWN,
                expect.anything()
            );
        }
    );

    // без ключей капчи токена нет: параметр captcha не отправляется вовсе
    test('formLoginRequest without a captcha token omits the captcha field', async () => {
        const postMock = axios.post as jest.Mock;
        postMock.mockResolvedValue({ status: 200, data: {} });
        const { rpi } = createRpi();

        await rpi.formLoginRequest('user', 'pass');

        const body = postMock.mock.lastCall?.[1] as URLSearchParams;
        expect(body.get('username')).toBe('user');
        expect(body.has('captcha')).toBe(false);
    });

    // POST /project/{id}/tags заменяет список целиком: тело это { tags }
    test('setProjectTagsRequest posts the whole list to the project tags', async () => {
        const postMock = axios.post as jest.Mock;
        postMock.mockResolvedValue({ status: 200, data: { tags: [] } });
        const { rpi } = createRpi();
        const tags = [
            { name: 'Физика', color: '#4469e0' },
            { name: 'Диплом', color: 'red' },
        ];

        await rpi.setProjectTagsRequest('project-id', tags);

        expect(postMock).toHaveBeenCalledWith(
            '/api/v4/public/project/project-id/tags',
            { tags }
        );
    });

    test('renameFileRequest passes old and new file names as-is', async () => {
        const postMock = axios.post as jest.Mock;
        postMock.mockResolvedValue({
            status: 200,
            data: {},
        });
        const { rpi } = createRpi();

        await rpi.renameFileRequest(
            'note.txt',
            'folder name/<>?.txt',
            'project-id'
        );

        expect(postMock).toHaveBeenCalledWith(
            expect.stringContaining('old=note.txt&new=folder name/<>?.txt')
        );
    });

    // GH-217: имя вводит человек, и & или # в нём не должны обрезать запрос
    test('createProjectRequest and setTitleRequest encode the project name', async () => {
        const putMock = axios.put as jest.Mock;
        const postMock = axios.post as jest.Mock;
        putMock.mockResolvedValue({ status: 201, data: {} });
        postMock.mockResolvedValue({ status: 200, data: {} });
        const { rpi } = createRpi();

        await rpi.createProjectRequest('Лаба #3 & выводы', program, 'latex');
        await rpi.setTitleRequest('project-id', 'Лаба #3 & выводы');

        const encoded = encodeURIComponent('Лаба #3 & выводы');
        expect(putMock).toHaveBeenCalledWith(
            `/api/v4/public/project/create?name=${encoded}&type=latex`,
            expect.anything()
        );
        expect(postMock).toHaveBeenCalledWith(
            `/api/v4/public/project/project-id/title?name=${encoded}`
        );
    });

    // GH-256: тело это DefaultProjectRequestSpec, программа во вложенном поле
    test('getDefaultProjectRequest nests the program and adds the guest agent state', async () => {
        const postMock = axios.post as jest.Mock;
        postMock.mockResolvedValue({ status: 200, data: {} });
        const { rpi } = createRpi();
        const hunk = {
            id: 'h1',
            type: 'addLinesToSegment' as const,
            segmentId: 1,
            startLine: 1,
            endLine: 1,
            text: 'x',
        };
        const entry = {
            id: '3f0c2c8e-6f5e-4b7a-9c3d-1a2b3c4d5e6f',
            request: 'добавь строку',
            response: '',
            createdAt: '2026-11-13T10:00:00.000Z',
        };

        await rpi.getDefaultProjectRequest('ru', program, 'latex');
        await rpi.getDefaultProjectRequest('ru', program, 'latex', {
            hunks: [hunk],
            history: [entry],
        });
        await rpi.getDefaultProjectRequest('ru', program, 'latex', {
            hunks: [],
            history: [entry],
        });

        const bodies = postMock.mock.calls.map(([, body]) => body);
        expect(Object.keys(bodies[0])).toEqual(['program']);
        expect(bodies[0].program.segments).toHaveLength(
            program.segments.length
        );
        expect(bodies[1]).toEqual({
            program: bodies[0].program,
            hunks: [hunk],
            history: [entry],
        });
        // пустой список не шлём вовсе: поля необязательные
        expect(Object.keys(bodies[2])).toEqual(['program', 'history']);
    });

    // GH-234: архив уходит файлом в поле file, как в спеке
    test('importProjectRequest sends the archive as the file field', async () => {
        const postMock = axios.post as jest.Mock;
        postMock.mockResolvedValue({ status: 201, data: { projectId: 'new' } });
        const { rpi } = createRpi();
        const archive = new File(['PK'], 'Лаба 3.zip', {
            type: 'application/zip',
        });

        const result = await rpi.importProjectRequest(archive);

        expect(result.isOk).toBe(true);
        const [url, body, config] = postMock.mock.calls[0];
        expect(url).toBe('/api/v4/public/project/import');
        expect((body as FormData).get('file')).toBe(archive);
        expect(config.headers['Content-Type']).toBe('multipart/form-data');
    });

    test.each([200, 201, 400, 409, 413, 417])(
        'ответ %i на импорт архива штатный и в мониторинг не идёт',
        async (code) => {
            respondWith(code);
            const { rpi, observerService } = createRpi();

            const result = await rpi.importProjectRequest(
                new File(['PK'], 'a.zip')
            );

            expect(result.code).toBe(code);
            expect(Sentry.captureException).not.toHaveBeenCalled();
            expect(observerService.onEvent).not.toHaveBeenCalledWith(
                Events.EVENT_RPI_UNKNOWN,
                expect.anything()
            );
        }
    );

    test('listTemplatesRequest asks one page of the catalog', async () => {
        const getMock = axios.get as jest.Mock;
        const templates = [
            {
                slug: 'altacv',
                projectId: '0b9d6f1e-3c1a-4f53-9a51-6f0e2c3b7d10',
                title: 'AltaCV',
                description: 'Резюме в две колонки',
                categories: ['latex', 'cv'],
                path: '/templates/altacv',
                previewImage: '/assets/img/templates/altacv.png',
            },
        ];
        getMock.mockResolvedValue({ status: 200, data: { templates } });
        const { rpi } = createRpi();

        const result = await rpi.listTemplatesRequest({ page: 1, size: 50 });

        expect(getMock).toHaveBeenCalledWith('/api/v4/public/templates', {
            params: { page: 1, size: 50 },
        });
        expect(result.body.templates).toEqual(templates);
    });

    test('getBillingPricingRequest loads billing pricing', async () => {
        const getMock = axios.get as jest.Mock;
        const pricing = {
            servicePrices: {
                latexCompilationTokenCostPerSecond: 0,
                markdownCompilationTokenCostPerSecond: 0,
                gptTextPromptTokenCost: 1,
            },
            tokenPrices: [{ tokensToPurchase: 1, costRubles: 1 }],
            userRegularRefill: {
                refillTokensAmount: 1000,
                refillPeriodSeconds: 86400,
            },
            newUserInitialTokensCount: 1000,
        };
        getMock.mockResolvedValue({
            status: 200,
            data: pricing,
        });
        const { rpi, observerService } = createRpi();

        const result = await rpi.getBillingPricingRequest();

        expect(getMock).toHaveBeenCalledWith('/api/v4/public/billing/pricing');
        expect(result.body).toEqual(pricing);
        expect(result.isOk).toBe(true);
        expect(Sentry.captureException).not.toHaveBeenCalled();
        expect(observerService.onEvent).not.toHaveBeenCalled();
        expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: 'rpi',
                message: 'start getBillingPricingRequest',
            })
        );
        expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: 'rpi',
                message: 'getBillingPricingRequest 200',
                level: 'info',
            })
        );
    });

    test('does not report an expected error status to Sentry or Metrika', async () => {
        const getMock = axios.get as jest.Mock;
        getMock.mockRejectedValue({
            response: { status: 401, data: {} },
        });
        const { rpi, observerService } = createRpi();

        const result = await rpi.getAgentHistoryRequest('project-id');

        expect(result.code).toBe(401);
        expect(result.isUnauth).toBe(true);
        expect(Sentry.captureException).not.toHaveBeenCalled();
        expect(observerService.onEvent).not.toHaveBeenCalled();
    });

    // GH-270: 403 на стартовые запросы выдумывает браузер краулера: не сбой,
    // но в аналитике виден отдельным событием с названием запроса
    test.each([
        ['getUserInfoRequest', (rpi: WebRpi) => rpi.getUserInfoRequest()],
        [
            'getBillingPricingRequest',
            (rpi: WebRpi) => rpi.getBillingPricingRequest(),
        ],
        [
            'getBlogExampleProgramRequest',
            (rpi: WebRpi) => rpi.getBlogExampleProgramRequest('formulas'),
        ],
    ])(
        '403 от %s не идёт в RPI unknown и Sentry, а шлёт Maybe crawler',
        async (request, call) => {
            const getMock = axios.get as jest.Mock;
            getMock.mockRejectedValue({ response: { status: 403, data: {} } });
            const { rpi, observerService } = createRpi();

            const result = await call(rpi);

            expect(result.code).toBe(403);
            expect(result.isOk).toBe(false);
            expect(result.isForbidden).toBe(true);
            expect(Sentry.captureException).not.toHaveBeenCalled();
            expect(observerService.onEvent).toHaveBeenCalledTimes(1);
            expect(observerService.onEvent).toHaveBeenCalledWith(
                Events.EVENT_MAYBE_CRAWLER,
                { request }
            );
        }
    );

    test('200 от user-info не шлёт Maybe crawler', async () => {
        const getMock = axios.get as jest.Mock;
        getMock.mockResolvedValue({
            status: 200,
            data: { isAuthenticated: false },
        });
        const { rpi, observerService } = createRpi();

        const result = await rpi.getUserInfoRequest();

        expect(result.isOk).toBe(true);
        expect(observerService.onEvent).not.toHaveBeenCalled();
    });

    test('reports an unexpected status to Sentry and Metrika and still returns the result', async () => {
        const getMock = axios.get as jest.Mock;
        getMock.mockRejectedValue({
            response: { status: 500, data: { message: 'boom' } },
        });
        const { rpi, observerService } = createRpi();

        const result = await rpi.getBillingPricingRequest();

        expect(result.code).toBe(500);
        expect(result.isOk).toBe(false);
        expect(result.body).toEqual({ message: 'boom' });
        expect(observerService.onEvent).toHaveBeenCalledWith(
            Events.EVENT_RPI_UNKNOWN,
            expect.objectContaining({
                source: 'rpi',
                operation: 'getBillingPricingRequest',
            })
        );
        expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: 'rpi',
                message: 'getBillingPricingRequest 500',
                level: 'warning',
            })
        );
        expect(Sentry.captureException).toHaveBeenCalledTimes(1);
        const [error, context] = (Sentry.captureException as jest.Mock).mock
            .calls[0];
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(
            'Unexpected RPI status 500 from getBillingPricingRequest'
        );
        expect(context.tags['rpi.method']).toBe('getBillingPricingRequest');
        expect(context.tags['rpi.status']).toBe('500');
        expect(context.extra.expectedCodes).toEqual([200, 403]);
        expect(context.fingerprint).toEqual([
            'rpi-unexpected-status',
            'getBillingPricingRequest',
            '500',
        ]);
    });

    test('reports an unexpected success-path status to Sentry and Metrika', async () => {
        const getMock = axios.get as jest.Mock;
        getMock.mockResolvedValue({
            status: 201,
            data: {},
        });
        const { rpi, observerService } = createRpi();

        const result = await rpi.getBillingPricingRequest();

        expect(result.code).toBe(201);
        expect(result.isOk).toBe(true);
        expect(observerService.onEvent).toHaveBeenCalledWith(
            Events.EVENT_RPI_UNKNOWN,
            expect.objectContaining({
                source: 'rpi',
                operation: 'getBillingPricingRequest',
            })
        );
        expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: 'rpi',
                message: 'getBillingPricingRequest 201',
                level: 'warning',
            })
        );
        expect(Sentry.captureException).toHaveBeenCalledTimes(1);
        expect(
            (Sentry.captureException as jest.Mock).mock.calls[0][0].message
        ).toBe('Unexpected RPI status 201 from getBillingPricingRequest');
    });

    // GH-326: обрыв связи это не 500: код NETWORK_ERROR_CODE и своё событие вместо Sentry
    test('a network error without an HTTP status is a network error, not a 500', async () => {
        const getMock = axios.get as jest.Mock;
        getMock.mockRejectedValue(networkError());
        const { rpi, observerService } = createRpi();

        const result = await pastLeaveGrace(() =>
            rpi.getBillingPricingRequest()
        );

        expect(result.code).toBe(NETWORK_ERROR_CODE);
        expect(result.isNetworkError).toBe(true);
        expect(result.isOk).toBe(false);
        expect(Sentry.captureException).not.toHaveBeenCalled();
        expect(observerService.onEvent.mock.calls).toEqual([
            [
                Events.EVENT_RPI_NETWORK_ERROR,
                {
                    source: 'billing',
                    operation: 'getBillingPricingRequest',
                    network_error: true,
                },
            ],
        ]);
        expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: 'rpi',
                message: 'getBillingPricingRequest network-error',
                level: 'warning',
            })
        );
    });

    // исключение не из axios это ошибка в коде самого запроса, а не обрыв связи
    test('an exception outside axios stays a 500 without the network flag', async () => {
        const getMock = axios.get as jest.Mock;
        getMock.mockRejectedValue(new TypeError('x is undefined'));
        const { rpi, observerService } = createRpi();

        const result = await rpi.getBillingPricingRequest();

        expect(result.code).toBe(500);
        expect(result.isNetworkError).toBeUndefined();
        expect(observerService.onEvent).not.toHaveBeenCalled();
    });

    test('a network error of a project request names the project', async () => {
        (axios.post as jest.Mock).mockRejectedValue(networkError());
        const { rpi, observerService } = createRpi();

        await pastLeaveGrace(() => rpi.compileProjectPdfRequest(PROJECT_ID));

        expect(observerService.onEvent).toHaveBeenCalledWith(
            Events.EVENT_RPI_NETWORK_ERROR,
            expect.objectContaining({
                operation: 'compileProjectPdfRequest',
                project_id: PROJECT_ID,
            })
        );
    });

    test('getAgentHistoryRequest asks the history of the given project', async () => {
        const getMock = axios.get as jest.Mock;
        const history = [
            {
                id: 1,
                request: 'сделай таблицу',
                response: 'готово',
                createdAt: '2026-09-08T10:00:00Z',
            },
        ];
        getMock.mockResolvedValue({ status: 200, data: { history } });
        const { rpi } = createRpi();

        const result = await rpi.getAgentHistoryRequest('project-id');

        expect(getMock).toHaveBeenCalledWith(
            '/api/v4/public/project/project-id/history'
        );
        expect(result.body.history).toEqual(history);
        expect(result.isOk).toBe(true);
    });

    test('clearAgentHistoryRequest deletes the history of the given project', async () => {
        const deleteMock = axios.delete as jest.Mock;
        deleteMock.mockResolvedValue({ status: 200, data: {} });
        const { rpi } = createRpi();

        const result = await rpi.clearAgentHistoryRequest('project-id');

        expect(deleteMock).toHaveBeenCalledWith(
            '/api/v4/public/project/project-id/history'
        );
        expect(result.isOk).toBe(true);
    });

    // GH-189: откат удаляет записи истории по одной
    test('deleteAgentHistoryEntryRequest deletes one entry of the given project', async () => {
        const deleteMock = axios.delete as jest.Mock;
        deleteMock.mockResolvedValue({ status: 200, data: {} });
        const { rpi } = createRpi();

        const result = await rpi.deleteAgentHistoryEntryRequest(
            'project-id',
            '5f0c1c2e-1b7a-4c1e-9d1a-0c2b3d4e5f60'
        );

        expect(deleteMock).toHaveBeenCalledWith(
            '/api/v4/public/project/project-id/history/5f0c1c2e-1b7a-4c1e-9d1a-0c2b3d4e5f60'
        );
        expect(result.isOk).toBe(true);
    });

    test('the case table covers every Rpi method', () => {
        const methods = Object.getOwnPropertyNames(WebRpi.prototype).filter(
            (name) => name !== 'constructor' && name.endsWith('Request')
        );

        expect(RPI_CASES.map((c) => c.method).sort()).toEqual(methods.sort());
    });

    test.each(RPI_CASES)(
        '423 from $method sends one locked event with its source and project',
        async ({ method, source, scoped, expects423, call }) => {
            respondWith(423);
            const { rpi, observerService } = createRpi();

            const result = await call(rpi);

            // код дошёл из ответа: значит, запрос ушёл в axios, а не упал раньше
            expect(result.code).toBe(423);
            expect(lockedEvents(observerService.onEvent)).toEqual([
                [
                    Events.EVENT_PROJECT_LOCKED,
                    {
                        source,
                        operation: method,
                        expected: expects423,
                        ...(scoped ? { project_id: PROJECT_ID } : {}),
                    },
                ],
            ]);
        }
    );

    test.each(RPI_CASES.filter((c) => c.expects423))(
        'an expected 423 from $method does not go to Sentry',
        async ({ call }) => {
            respondWith(423);
            const { rpi, observerService } = createRpi();

            await call(rpi);

            expect(Sentry.captureException).not.toHaveBeenCalled();
            expect(observerService.onEvent).not.toHaveBeenCalledWith(
                Events.EVENT_RPI_UNKNOWN,
                expect.anything()
            );
        }
    );

    // Сервер отвечает 410, когда собранного PDF нет. Ответ штатный:
    // пользователю показывают подсказку собрать проект, мониторинг молчит
    // Sentry 56c64ea1: в обратную сторону, из PDF в код, сервер отвечает так же
    test.each([
        [
            'navigationDocToPdfRequest',
            (rpi: WebRpi) =>
                rpi.navigationDocToPdfRequest(PROJECT_ID, {
                    segmentId: 1,
                    line: 1,
                }),
        ],
        [
            'navigationPdfToDocRequest',
            (rpi: WebRpi) =>
                rpi.navigationPdfToDocRequest(PROJECT_ID, {
                    page: 1,
                    x: 1,
                    y: 1,
                }),
        ],
        // GH-190: места правок агента тоже нечем отдать без собранного PDF
        ['hunkMarksRequest', (rpi: WebRpi) => rpi.hunkMarksRequest(PROJECT_ID)],
    ])('ожидаемый 410 от %s не идёт в мониторинг', async (_method, call) => {
        respondWith(410);
        const { rpi, observerService } = createRpi();

        const result = await call(rpi);

        expect(result.code).toBe(410);
        expect(Sentry.captureException).not.toHaveBeenCalled();
        expect(observerService.onEvent).not.toHaveBeenCalledWith(
            Events.EVENT_RPI_UNKNOWN,
            expect.anything()
        );
    });

    // Bugsink: в адрес проекта вписали текст вместо id, сервер ответил 400 Type mismatch
    test('ожидаемый 400 от getProjectRequest не идёт в мониторинг', async () => {
        respondWith(400);
        const { rpi, observerService } = createRpi();

        const result = await rpi.getProjectRequest('Ссылканадляавтора');

        expect(result.code).toBe(400);
        expect(Sentry.captureException).not.toHaveBeenCalled();
        expect(observerService.onEvent).not.toHaveBeenCalledWith(
            Events.EVENT_RPI_UNKNOWN,
            expect.anything()
        );
    });

    // Bugsink: сервер отвечает 406, когда не разобрал токен капчи
    test('ожидаемый 406 от sendEmailWithCodeRequest не идёт в мониторинг', async () => {
        respondWith(406);
        const { rpi, observerService } = createRpi();

        const result = await rpi.sendEmailWithCodeRequest(
            'a@gmail.com',
            true,
            'ru',
            'captcha'
        );

        expect(result.code).toBe(406);
        expect(Sentry.captureException).not.toHaveBeenCalled();
        expect(observerService.onEvent).not.toHaveBeenCalledWith(
            Events.EVENT_RPI_UNKNOWN,
            expect.anything()
        );
    });

    // Прочие коды этих же запросов мониторинг по-прежнему видит
    test('неожиданный 410 от другого запроса по-прежнему идёт в мониторинг', async () => {
        respondWith(410);
        const { rpi, observerService } = createRpi();

        await rpi.renameFolderRequest('a', 'b', PROJECT_ID);

        expect(observerService.onEvent).toHaveBeenCalledWith(
            Events.EVENT_RPI_UNKNOWN,
            expect.objectContaining({ operation: 'renameFolderRequest' })
        );
        expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    });

    test('an unexpected 423 sends the locked event and is still reported as unknown', async () => {
        respondWith(423);
        const { rpi, observerService } = createRpi();

        await rpi.deleteProjectRequest(PROJECT_ID);

        expect(observerService.onEvent).toHaveBeenCalledWith(
            Events.EVENT_PROJECT_LOCKED,
            expect.objectContaining({
                operation: 'deleteProjectRequest',
                expected: false,
            })
        );
        expect(observerService.onEvent).toHaveBeenCalledWith(
            Events.EVENT_RPI_UNKNOWN,
            expect.objectContaining({ operation: 'deleteProjectRequest' })
        );
        expect(Sentry.captureException).toHaveBeenCalledTimes(1);
        expect(
            (Sentry.captureException as jest.Mock).mock.calls[0][0].message
        ).toBe('Unexpected RPI status 423 from deleteProjectRequest');
    });

    test.each([200, 401, 403, 409, 422, 424, 425, 500])(
        'status %s does not send the locked event',
        async (status) => {
            respondWith(status);
            const { rpi, observerService } = createRpi();

            const save = await rpi.saveProgramRequest(PROJECT_ID, program);
            const compile = await rpi.compileProjectPdfRequest(PROJECT_ID);

            expect(save.code).toBe(status);
            expect(compile.code).toBe(status);
            expect(lockedEvents(observerService.onEvent)).toEqual([]);
        }
    );

    // GH-337: по 423 редактор проверяет, не держит ли проект агент
    test('423 of a project request reaches the locked listener', async () => {
        respondWith(423);
        const { rpi } = createRpi();
        const listener = jest.fn();
        rpi.setProjectLockedListener(listener);

        await rpi.saveProgramRequest(PROJECT_ID, program);
        // без проекта слушать нечего
        await rpi.pdfCompilationRequest(program);

        expect(listener.mock.calls).toEqual([
            [PROJECT_ID, 'saveProgramRequest'],
        ]);

        rpi.setProjectLockedListener(null);
        await rpi.saveProgramRequest(PROJECT_ID, program);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    test('getAgentStatusRequest asks the status of the given project', async () => {
        const getMock = axios.get as jest.Mock;
        getMock.mockResolvedValue({ status: 200, data: { running: true } });
        const { rpi } = createRpi();

        const result = await rpi.getAgentStatusRequest(PROJECT_ID);

        expect(getMock).toHaveBeenCalledWith(
            `/api/v4/public/project/${PROJECT_ID}/agent/status`
        );
        expect(result.body).toEqual({ running: true });
    });

    // GH-337: опрос повторяется раз в секунду, и каждый его сбой был бы шумом
    test.each([500, 502, 503])(
        '%i from getAgentStatusRequest goes neither to Sentry nor to analytics',
        async (status) => {
            respondWith(status);
            const { rpi, observerService } = createRpi();

            const result = await rpi.getAgentStatusRequest(PROJECT_ID);

            expect(result.code).toBe(status);
            expect(Sentry.captureException).not.toHaveBeenCalled();
            expect(observerService.onEvent).not.toHaveBeenCalled();
        }
    );

    test('a network error of getAgentStatusRequest goes nowhere', async () => {
        (axios.get as jest.Mock).mockRejectedValue(networkError());
        const { rpi, observerService } = createRpi();

        const result = await rpi.getAgentStatusRequest(PROJECT_ID);

        expect(result.isNetworkError).toBe(true);
        expect(observerService.onEvent).not.toHaveBeenCalled();
        expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    test('a network error without an HTTP status does not send the locked event', async () => {
        HTTP_METHODS.forEach((name) =>
            (axios[name] as jest.Mock).mockRejectedValue(networkError())
        );
        const { rpi, observerService } = createRpi();

        await rpi.saveProgramRequest(PROJECT_ID, program);

        expect(lockedEvents(observerService.onEvent)).toEqual([]);
    });

    // язык тоже живёт в модульной переменной, поэтому тест в конце файла
    test('every request carries the language of the interface', () => {
        expect(
            attachSessionHeader({ headers: {} }).headers['Accept-Language']
        ).toBeUndefined();

        setRequestLanguage('zh');

        expect(
            attachSessionHeader({ headers: {} }).headers['Accept-Language']
        ).toBe('zh');
        // заголовок, заданный самим запросом, остаётся
        expect(
            attachSessionHeader({ headers: { 'Accept-Language': 'en' } })
                .headers['Accept-Language']
        ).toBe('en');
    });

    // последним в файле: sessionId лежит в модульной переменной и живёт до конца прогона
    test('session header appears only after the session id is known', () => {
        expect(
            attachSessionHeader({ headers: {} }).headers[
                LABKEEPER_SESSION_HEADER
            ]
        ).toBeUndefined();

        adoptAnalyticsSessionId('s-1');

        expect(
            attachSessionHeader({ headers: {} }).headers[
                LABKEEPER_SESSION_HEADER
            ]
        ).toBe('s-1');
    });
});
