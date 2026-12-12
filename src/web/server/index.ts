import {
    CompileErrorResultList,
    CompileSuccessResult,
    HunkMarks,
    Program,
    Project,
    ProjectTag,
    ProjectType,
    UserInfo,
} from '../../model/domain.ts';
import { withSegmentIds } from '../../viewModel/utils/segmentId.ts';
import axios, {
    AxiosError,
    AxiosResponse,
    InternalAxiosRequestConfig,
} from 'axios';
import { URLS } from '../../constants.ts';
import {
    AgentHistoryResponse,
    AgentStatusResponse,
    CodeValidationResponse,
    CompilationResponse,
    HunkListResponse,
    ListFilesResponse,
    ListProjectsResponse,
    ListTemplatesResponse,
    GuestAgentState,
    RequestResult,
    RichProject,
    Rpi,
    UploadFileResponse,
    CompileSuccessPdfResponse,
    PdfPosition,
    ProgramDocumentPosition,
    BillingPurchaseResponse,
    BillingPurchasesListResponse,
    BillingPricingResponse,
    SpeechRecognitionResponse,
    ExportProjectResponse,
    ProjectTagsResponse,
    NETWORK_ERROR_CODE,
    ProjectLockedListener,
} from '../../model/rpi';
import * as Sentry from '@sentry/react';
import {
    Events,
    ObserverService,
} from '../../model/service/ObserverService.ts';
import { logBreadcrumb } from '../../viewModel/utils/logBreadcrumb.ts';
import { unlessLeavingPage } from '../../viewModel/utils/unlessLeavingPage.ts';
import { getSessionId, LABKEEPER_SESSION_HEADER } from '../session.ts';
import { getRequestLanguage } from '../requestLanguage.ts';
import { VoiceRecording } from '../../model/voice.ts';

function withRequestHeaders(
    config: InternalAxiosRequestConfig
): InternalAxiosRequestConfig {
    const sessionId = getSessionId();
    if (sessionId) {
        config.headers[LABKEEPER_SESSION_HEADER] = sessionId;
    }
    // заголовок, заданный самим запросом, главнее
    const language = getRequestLanguage();
    if (language && !config.headers['Accept-Language']) {
        config.headers['Accept-Language'] = language;
    }
    return config;
}

axios.interceptors.request.use(withRequestHeaders);

function withIds(program: Program): Program {
    return withSegmentIds(program);
}

const HTTP_LOCKED = 423;

// по источнику в аналитике видно, чем человек был занят, когда проект оказался под замком агента
const RPI_SOURCES: Record<keyof Rpi, string> = {
    setProjectTypeRequest: 'project',
    pdfCompilationRequest: 'compile',
    compilationRequest: 'compile',
    contactFormRequest: 'contact',
    compileProjectRequest: 'compile',
    compileProjectPdfRequest: 'compile',
    navigationDocToPdfRequest: 'synctex',
    navigationPdfToDocRequest: 'synctex',
    hunkMarksRequest: 'synctex',
    uploadFileRequest: 'file',
    deleteFileRequest: 'file',
    listFilesRequest: 'file',
    setTitleRequest: 'project',
    getDefaultProjectRequest: 'project',
    getBlogExampleProgramRequest: 'blog',
    getProjectRequest: 'project',
    renameFileRequest: 'file',
    renameFolderRequest: 'file',
    deleteFolderRequest: 'file',
    getAllProjectsRequest: 'project',
    createProjectRequest: 'project',
    cloneProjectRequest: 'project',
    importProjectRequest: 'project',
    listTemplatesRequest: 'template',
    deleteProjectRequest: 'project',
    exportProjectRequest: 'project',
    // LaTeX-архив выполняет программу, как сборка: замок агента на нём штатный
    exportProjectTexRequest: 'compile',
    saveProgramRequest: 'program',
    setProjectVisibilityRequest: 'project',
    setProjectTagsRequest: 'project',
    sendEmailWithCodeRequest: 'auth',
    checkCodeRequest: 'auth',
    setPasswordRequest: 'auth',
    getUserInfoRequest: 'user',
    acceptPrivacyPolicyRequest: 'user',
    acceptCrossBorderDataTransferPolicyRequest: 'user',
    getBillingPricingRequest: 'billing',
    recognizeSpeechRequest: 'speech',
    createBillingPurchaseRequest: 'billing',
    listBillingPurchasesRequest: 'billing',
    getS3FileRequest: 'file',
    formLoginRequest: 'auth',
    oauthCodeRequest: 'auth',
    logoutRequest: 'auth',
    listHunksRequest: 'hunk',
    deleteHunkRequest: 'hunk',
    getAgentHistoryRequest: 'agent_history',
    clearAgentHistoryRequest: 'agent_history',
    deleteAgentHistoryEntryRequest: 'agent_history',
    getAgentStatusRequest: 'agent_status',
    setProjectLockedListener: 'agent_status',
};

/** GH-337: фоновый опрос статуса агента: сбои сети и 5xx у него не сообщаются */
const QUIET_FAILURE_METHODS = new Set<keyof Rpi>(['getAgentStatusRequest']);

export class WebRpi implements Rpi {
    private projectLockedListener: ProjectLockedListener | null = null;

    constructor(private observerService: ObserverService) {}

    setProjectLockedListener(listener: ProjectLockedListener | null): void {
        this.projectLockedListener = listener;
    }

    private reportUnexpectedRpiStatus(
        method: keyof Rpi,
        expectedCodes: readonly number[],
        result: { code: number; body: unknown }
    ): void {
        if (expectedCodes.includes(result.code)) {
            return;
        }
        this.observerService.onEvent(Events.EVENT_RPI_UNKNOWN, {
            source: 'rpi',
            operation: method,
        });
        Sentry.captureException(
            new Error(`Unexpected RPI status ${result.code} from ${method}`),
            {
                fingerprint: [
                    'rpi-unexpected-status',
                    String(method),
                    String(result.code),
                ],
                tags: {
                    'rpi.method': String(method),
                    'rpi.status': String(result.code),
                },
                extra: {
                    method,
                    code: result.code,
                    expectedCodes: [...expectedCodes],
                    body: result.body,
                },
            }
        );
    }

    // событие отдельно от Sentry: 423 приходит и там, где он ожидаем, а считать его нужно всегда
    private reportLocked(
        method: keyof Rpi,
        expectedCodes: readonly number[],
        projectId: string | undefined
    ): void {
        this.observerService.onEvent(Events.EVENT_PROJECT_LOCKED, {
            source: RPI_SOURCES[method],
            operation: method,
            expected: expectedCodes.includes(HTTP_LOCKED),
            ...(projectId ? { project_id: projectId } : {}),
        });
    }

    private async requestWrapper<T extends object>(
        method: keyof Rpi,
        expectedCodes: readonly number[],
        request: () => Promise<AxiosResponse>,
        projectId?: string
    ): Promise<RequestResult<T>> {
        logBreadcrumb('rpi', `start ${String(method)}`, { method });
        let result: RequestResult<T>;
        let hasHttpStatus = true;
        try {
            const response = await request();
            result = {
                code: response.status,
                body: response.data,
                isOk: response.status < 300,
                isUnauth: false,
                isForbidden: false,
            };
        } catch (error: unknown) {
            const axiosError = error as AxiosError;
            const status = axiosError?.response?.status;
            hasHttpStatus = status != null;
            // GH-326: axios отправил запрос, а ответа нет: оборвалась связь, а не сервер
            // ответил 500. Исключение не из axios это ошибка в коде запроса, она 500
            const networkError =
                !hasHttpStatus && axiosError?.isAxiosError === true;
            result = {
                code: status ?? (networkError ? NETWORK_ERROR_CODE : 500),
                body: axiosError?.response?.data as T,
                isOk: false,
                isUnauth: status === 401,
                isForbidden: status === 403,
                ...(networkError ? { isNetworkError: true } : {}),
            };
        }
        const expected = hasHttpStatus && expectedCodes.includes(result.code);
        logBreadcrumb(
            'rpi',
            hasHttpStatus
                ? `${String(method)} ${result.code}`
                : `${String(method)} network-error`,
            {
                method,
                code: result.code,
                isOk: result.isOk,
                isUnauth: result.isUnauth,
                isForbidden: result.isForbidden,
                hasHttpStatus,
                expected,
            },
            hasHttpStatus && expected ? 'info' : 'warning'
        );
        if (result.code === HTTP_LOCKED) {
            this.reportLocked(method, expectedCodes, projectId);
            if (projectId) {
                this.projectLockedListener?.(projectId, method);
            }
        }
        // GH-337: опрос повторяется сам, и каждый его сбой в отчётах был бы шумом
        const quiet =
            QUIET_FAILURE_METHODS.has(method) &&
            (result.isNetworkError === true || result.code >= 500);
        if (quiet) {
            return result;
        }
        if (result.isNetworkError) {
            unlessLeavingPage(() =>
                this.observerService.onEvent(Events.EVENT_RPI_NETWORK_ERROR, {
                    source: RPI_SOURCES[method],
                    operation: method,
                    network_error: true,
                    ...(projectId ? { project_id: projectId } : {}),
                })
            );
        }
        if (hasHttpStatus) {
            this.reportUnexpectedRpiStatus(method, expectedCodes, result);
        }
        return result;
    }

    setProjectTypeRequest(
        projectId: string,
        type: ProjectType
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'setProjectTypeRequest',
            [200, 401],
            async () =>
                axios.post(
                    `${URLS.setType.replace('{id}', projectId)}?type=${type}`
                ),
            projectId
        );
    }
    pdfCompilationRequest(
        program: Program
    ): Promise<RequestResult<CompilationResponse>> {
        return this.requestWrapper(
            'pdfCompilationRequest',
            [200, 203, 401, 403, 402, 423, 425],
            async () => axios.post(URLS.compilePdf, withIds(program))
        );
    }
    async compilationRequest(
        program: Program
    ): Promise<RequestResult<CompileSuccessResult | CompileErrorResultList>> {
        return this.requestWrapper(
            'compilationRequest',
            [200, 203, 401, 403, 402, 425],
            async () => axios.post(URLS.compile, withIds(program))
        );
    }

    async contactFormRequest(
        subject: string,
        body: string
    ): Promise<RequestResult> {
        return this.requestWrapper('contactFormRequest', [200, 401], async () =>
            axios.post(URLS.Contact, null, {
                params: {
                    subject: subject,
                    body: body,
                },
            })
        );
    }

    async compileProjectRequest(
        projectId: string
    ): Promise<RequestResult<CompilationResponse>> {
        return this.requestWrapper(
            'compileProjectRequest',
            [200, 203, 401, 403, 402, 425],
            async () =>
                axios.post(URLS.compileProject.replace('{id}', projectId)),
            projectId
        );
    }

    async compileProjectPdfRequest(
        projectId: string
    ): Promise<RequestResult<CompileSuccessPdfResponse>> {
        return this.requestWrapper(
            'compileProjectPdfRequest',
            [200, 203, 401, 403, 402, 423, 425],
            async () =>
                axios.post(URLS.compileProjectPdf.replace('{id}', projectId)),
            projectId
        );
    }

    async navigationDocToPdfRequest(
        projectId: string,
        position: ProgramDocumentPosition
    ): Promise<RequestResult<PdfPosition>> {
        return this.requestWrapper(
            'navigationDocToPdfRequest',
            // 410: собранного PDF нет, проект надо собрать заново
            [200, 401, 410, 423],
            async () =>
                axios.post(
                    URLS.navigationDocToPdf.replace('{id}', projectId),
                    position
                ),
            projectId
        );
    }

    async hunkMarksRequest(
        projectId: string
    ): Promise<RequestResult<HunkMarks>> {
        return this.requestWrapper(
            'hunkMarksRequest',
            // 410: собранного PDF нет, 423: проект собирается или ещё занят прогоном агента
            [200, 401, 410, 423],
            async () => axios.get(URLS.hunkMarks.replace('{id}', projectId)),
            projectId
        );
    }

    async navigationPdfToDocRequest(
        projectId: string,
        position: PdfPosition
    ): Promise<RequestResult<ProgramDocumentPosition>> {
        return this.requestWrapper(
            'navigationPdfToDocRequest',
            // 410: собранного PDF нет, проект надо собрать заново
            [200, 401, 410, 423],
            async () =>
                axios.post(
                    URLS.navigationPdfToDoc.replace('{id}', projectId),
                    position
                ),
            projectId
        );
    }

    async uploadFileRequest(
        formData: FormData,
        projectId: string,
        name: string
    ): Promise<RequestResult<UploadFileResponse>> {
        const uploadName =
            name.includes('/') && !name.startsWith('/') ? `/${name}` : name;
        return this.requestWrapper(
            'uploadFileRequest',
            [200, 201, 423, 400, 409, 413, 401, 403],
            async () =>
                axios.put(
                    `${URLS.uploadFile.replace('{id}', projectId)}`,
                    formData,
                    {
                        headers: {
                            'Content-Type': 'multipart/form-data',
                            Accept: '*/*',
                        },
                        params: {
                            name: uploadName,
                        },
                    }
                ),
            projectId
        );
    }

    async deleteFileRequest(
        name: string,
        projectId: string
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'deleteFileRequest',
            // 423: проект держит другая операция, например прогон агента
            [200, 401, 404, 423],
            async () =>
                axios.delete(
                    `${URLS.deleteFile.replace('{id}', projectId)}?name=${name}`
                ),
            projectId
        );
    }

    async listFilesRequest(
        projectId: string
    ): Promise<RequestResult<ListFilesResponse>> {
        return this.requestWrapper(
            'listFilesRequest',
            [200, 401, 403],
            async () =>
                axios.get(`${URLS.filesGetList.replace('{id}', projectId)}`),
            projectId
        );
    }

    async setTitleRequest(
        projectId: string,
        title: string
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'setTitleRequest',
            // GH-318: 423, пока проект держит прогон агента
            [200, 401, 423],
            async () =>
                axios.post(
                    `${URLS.setTitle.replace('{id}', projectId)}?name=${encodeURIComponent(title)}`
                ),
            projectId
        );
    }

    async getDefaultProjectRequest(
        lang: string,
        program: Program,
        projectType: ProjectType,
        guestAgent?: GuestAgentState
    ): Promise<RequestResult<RichProject>> {
        // DefaultProjectRequestSpec: программа во вложенном поле, рядом состояние агента гостя
        const body = {
            program: withIds(program),
            ...(guestAgent?.hunks.length ? { hunks: guestAgent.hunks } : {}),
            ...(guestAgent?.history.length
                ? { history: guestAgent.history }
                : {}),
        };
        return this.requestWrapper(
            'getDefaultProjectRequest',
            [200, 401],
            async () =>
                axios.post(
                    `${URLS.getDefaultProject}?type=${projectType}`,
                    body,
                    {
                        headers: {
                            'Accept-Language': lang || 'en',
                        },
                    }
                )
        );
    }

    async getBlogExampleProgramRequest(
        slug: string
    ): Promise<RequestResult<Program>> {
        return this.crawlerAware(
            'getBlogExampleProgramRequest',
            await this.requestWrapper<Program>(
                'getBlogExampleProgramRequest',
                [200, 403, 404],
                async () =>
                    axios.get(
                        URLS.blogExampleProgram.replace(
                            '{slug}',
                            encodeURIComponent(slug)
                        )
                    )
            )
        );
    }

    async getProjectRequest(
        projectId: string
    ): Promise<RequestResult<RichProject>> {
        return this.requestWrapper(
            'getProjectRequest',
            [200, 400, 401, 403, 404],
            async () => axios.get(URLS.getProject.replace('{id}', projectId)),
            projectId
        );
    }

    async renameFileRequest(
        oldName: string,
        newName: string,
        projectId: string
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'renameFileRequest',
            [200, 400, 401, 417],
            async () =>
                axios.post(
                    `${URLS.renameFile.replace('{id}', projectId)}?old=${oldName}&new=${newName}`
                ),
            projectId
        );
    }

    async renameFolderRequest(
        oldPath: string,
        newPath: string,
        projectId: string
    ): Promise<RequestResult> {
        const oldParam = oldPath.startsWith('/') ? oldPath : `/${oldPath}`;
        const newParam = newPath.startsWith('/') ? newPath : `/${newPath}`;
        return this.requestWrapper(
            'renameFolderRequest',
            // 423: папку держит другая операция, например сохранение программы
            [200, 400, 401, 423],
            async () =>
                axios.post(
                    `${URLS.renameFolder.replace('{id}', projectId)}?old=${encodeURIComponent(oldParam)}&new=${encodeURIComponent(newParam)}`
                ),
            projectId
        );
    }

    async deleteFolderRequest(
        folderPath: string,
        projectId: string
    ): Promise<RequestResult> {
        const pathParam = folderPath.startsWith('/')
            ? folderPath
            : `/${folderPath}`;
        return this.requestWrapper(
            'deleteFolderRequest',
            [200, 401],
            async () =>
                axios.delete(
                    `${URLS.deleteFolder.replace('{id}', projectId)}?path=${encodeURIComponent(pathParam)}`
                ),
            projectId
        );
    }

    async getAllProjectsRequest(): Promise<
        RequestResult<ListProjectsResponse>
    > {
        return this.requestWrapper(
            'getAllProjectsRequest',
            [200, 401],
            async () => axios.get(URLS.getAllProjects)
        );
    }

    async createProjectRequest(
        projectName: string,
        program: Program,
        projectType: ProjectType
    ): Promise<RequestResult<Project>> {
        return this.requestWrapper(
            'createProjectRequest',
            [200, 201, 401, 417],
            async () =>
                axios.put(
                    `${URLS.createProject}?name=${encodeURIComponent(projectName)}&type=${projectType}`,
                    withIds(program)
                )
        );
    }

    async cloneProjectRequest(
        projectId: string
    ): Promise<RequestResult<Project>> {
        return this.requestWrapper(
            'cloneProjectRequest',
            // 403 и 404: проект шаблона закрыли или удалили
            [200, 201, 401, 403, 404, 417],
            async () =>
                axios.post(`${URLS.cloneProject.replace('{id}', projectId)}`),
            projectId
        );
    }

    async importProjectRequest(archive: File): Promise<RequestResult<Project>> {
        const formData = new FormData();
        formData.append('file', archive);
        return this.requestWrapper(
            'importProjectRequest',
            // в спеке 201, а сервер препрода описывает ответ как 200: годятся оба, как у клонирования.
            // 400 не тот архив, 409 слишком много файлов, 413 слишком большой, 417 лимит проектов
            [200, 201, 400, 401, 409, 413, 417],
            async () =>
                axios.post(URLS.importProject, formData, {
                    headers: {
                        'Content-Type': 'multipart/form-data',
                        Accept: '*/*',
                    },
                })
        );
    }

    async listTemplatesRequest(params: {
        page: number;
        size: number;
    }): Promise<RequestResult<ListTemplatesResponse>> {
        return this.requestWrapper('listTemplatesRequest', [200, 400], () =>
            axios.get(URLS.listTemplates, { params })
        );
    }

    async deleteProjectRequest(projectId: string): Promise<RequestResult> {
        return this.requestWrapper(
            'deleteProjectRequest',
            [200, 401],
            async () =>
                axios.delete(URLS.deleteProject.replace('{id}', projectId)),
            projectId
        );
    }

    async exportProjectRequest(
        projectId: string
    ): Promise<RequestResult<ExportProjectResponse>> {
        return this.requestWrapper(
            'exportProjectRequest',
            [201, 400, 401, 403, 404],
            async () =>
                axios.post(URLS.exportProject.replace('{id}', projectId)),
            projectId
        );
    }

    async exportProjectTexRequest(
        projectId: string
    ): Promise<RequestResult<ExportProjectResponse>> {
        return this.requestWrapper(
            'exportProjectTexRequest',
            [201, 203, 400, 401, 402, 403, 404, 423],
            async () =>
                axios.post(URLS.exportProjectTex.replace('{id}', projectId)),
            projectId
        );
    }

    async saveProgramRequest(
        projectId: string,
        program: Program
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'saveProgramRequest',
            [200, 423, 401],
            async () =>
                axios.post(
                    URLS.setProgram.replace('{id}', projectId),
                    withIds(program)
                ),
            projectId
        );
    }

    async setProjectVisibilityRequest(
        projectId: string,
        visibility: boolean
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'setProjectVisibilityRequest',
            [200, 401],
            async () =>
                axios.post(
                    `${URLS.setVisibility.replace('{id}', projectId)}?public=${visibility}`
                ),
            projectId
        );
    }

    async setProjectTagsRequest(
        projectId: string,
        tags: ProjectTag[]
    ): Promise<RequestResult<ProjectTagsResponse>> {
        return this.requestWrapper(
            'setProjectTagsRequest',
            [200, 400, 401, 403, 404],
            async () =>
                axios.post(URLS.setTags.replace('{id}', projectId), { tags }),
            projectId
        );
    }

    async sendEmailWithCodeRequest(
        email: string,
        registration: boolean,
        lang: string,
        captcha?: string
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'sendEmailWithCodeRequest',
            // GH-302: 429 ставит nginx, когда писем с адреса слишком много
            [200, 400, 404, 406, 409, 429],
            () =>
                axios.post(URLS.Email, null, {
                    params: { email, registration, captcha },
                    headers: { 'Accept-Language': lang || 'en' },
                })
        );
    }

    async checkCodeRequest(
        email: string,
        code: string
    ): Promise<RequestResult<CodeValidationResponse>> {
        return this.requestWrapper('checkCodeRequest', [200, 400, 429], () =>
            axios.post<CodeValidationResponse>(URLS.Code, null, {
                params: { email, code },
            })
        );
    }

    async setPasswordRequest(
        email: string,
        code: string,
        password: string,
        registration: boolean
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'setPasswordRequest',
            [200, 400, 404, 409, 429],
            () =>
                axios.post(URLS.Password, null, {
                    params: { email, code, password, registration },
                })
        );
    }

    async getUserInfoRequest(): Promise<RequestResult<UserInfo>> {
        return this.crawlerAware(
            'getUserInfoRequest',
            await this.requestWrapper<UserInfo>(
                'getUserInfoRequest',
                [200, 403],
                () => axios.get(URLS.UserInfo)
            )
        );
    }

    /**
     * GH-270: на стартовые запросы наш сервер 403 не отдаёт. Его выдумывает
     * браузер краулера, который исполняет JS, но соблюдает robots.txt с
     * Disallow: /api/. Это не сбой: в RPI unknown и Sentry такой 403 не идёт,
     * а в OpenPanel считается событием «Maybe crawler» с названием запроса
     */
    private crawlerAware<T>(
        request: string,
        result: RequestResult<T>
    ): RequestResult<T> {
        if (result.isForbidden) {
            this.observerService.onEvent(Events.EVENT_MAYBE_CRAWLER, {
                request,
            });
        }
        return result;
    }

    async acceptPrivacyPolicyRequest(): Promise<RequestResult> {
        return this.requestWrapper(
            'acceptPrivacyPolicyRequest',
            [200, 401],
            () => axios.post(URLS.PrivacyPolicyAcceptance)
        );
    }

    async acceptCrossBorderDataTransferPolicyRequest(): Promise<RequestResult> {
        return this.requestWrapper(
            'acceptCrossBorderDataTransferPolicyRequest',
            [200, 401],
            () => axios.post(URLS.CrossBorderDataTransferPolicyAcceptance)
        );
    }

    async getBillingPricingRequest(): Promise<
        RequestResult<BillingPricingResponse>
    > {
        return this.crawlerAware(
            'getBillingPricingRequest',
            await this.requestWrapper<BillingPricingResponse>(
                'getBillingPricingRequest',
                [200, 403],
                () => axios.get(URLS.billingPricing)
            )
        );
    }

    async createBillingPurchaseRequest(
        tokenPriceId: string
    ): Promise<RequestResult<BillingPurchaseResponse>> {
        return this.requestWrapper(
            'createBillingPurchaseRequest',
            [200, 401],
            () =>
                axios.post(URLS.billingPurchases, null, {
                    params: {
                        tokenPriceId,
                        integration: 'yookassa',
                    },
                })
        );
    }

    async listBillingPurchasesRequest(params?: {
        page?: number;
        size?: number;
        status?: BillingPurchaseResponse['status'];
    }): Promise<RequestResult<BillingPurchasesListResponse>> {
        return this.requestWrapper(
            'listBillingPurchasesRequest',
            [200, 401],
            () =>
                axios.get(URLS.billingPurchases, {
                    params: {
                        page: params?.page ?? 0,
                        size: params?.size ?? 1,
                        status: params?.status ?? 'pending',
                    },
                })
        );
    }

    async getS3FileRequest(path: string): Promise<RequestResult> {
        return this.requestWrapper('getS3FileRequest', [200], () =>
            axios.get(URLS.S3File + path)
        );
    }

    async formLoginRequest(
        userName: string,
        password: string,
        captcha?: string
    ): Promise<RequestResult> {
        const params = new URLSearchParams();
        params.append('username', userName);
        params.append('password', password);
        if (captcha) {
            params.append('captcha', captcha);
        }
        return this.requestWrapper('formLoginRequest', [200, 401, 429], () =>
            axios.post(URLS.FormLogin, params)
        );
    }

    async oauthCodeRequest(
        code: string,
        state: string
    ): Promise<RequestResult> {
        return this.requestWrapper(
            'oauthCodeRequest',
            [200, 400, 401, 429],
            () =>
                axios.get(URLS.OauthCode + '/provider', {
                    params: {
                        code: code,
                        state: state,
                    },
                })
        );
    }

    async logoutRequest(): Promise<RequestResult> {
        return this.requestWrapper('logoutRequest', [200, 401], () =>
            axios.post(URLS.Logout)
        );
    }

    async listHunksRequest(
        projectId: string
    ): Promise<RequestResult<HunkListResponse>> {
        return this.requestWrapper(
            'listHunksRequest',
            [200, 401, 403],
            () => axios.get(URLS.listHunks.replace('{id}', projectId)),
            projectId
        );
    }

    async deleteHunkRequest(
        projectId: string,
        hunkId: string,
        revert: boolean
    ): Promise<RequestResult> {
        // 403 и 404 из спеки намеренно не ожидаем: иначе такие ответы перестанут доходить до Sentry.
        // 423 штатный: проект держит сохранение программы или прогон агента
        return this.requestWrapper(
            'deleteHunkRequest',
            [200, 401, 423],
            () =>
                axios.delete(
                    URLS.deleteHunk
                        .replace('{id}', projectId)
                        .replace('{hunkId}', hunkId),
                    { params: { revert } }
                ),
            projectId
        );
    }

    async getAgentHistoryRequest(
        projectId: string
    ): Promise<RequestResult<AgentHistoryResponse>> {
        return this.requestWrapper(
            'getAgentHistoryRequest',
            [200, 401],
            () => axios.get(URLS.agentHistory.replace('{id}', projectId)),
            projectId
        );
    }

    async deleteAgentHistoryEntryRequest(
        projectId: string,
        entryId: string
    ): Promise<RequestResult> {
        // 403 и 404 из спеки не ожидаем, как у ханков: такие ответы должны доходить до Sentry
        return this.requestWrapper(
            'deleteAgentHistoryEntryRequest',
            [200, 401],
            () =>
                axios.delete(
                    URLS.agentHistoryEntry
                        .replace('{id}', projectId)
                        .replace('{entryId}', encodeURIComponent(entryId))
                ),
            projectId
        );
    }

    async clearAgentHistoryRequest(projectId: string): Promise<RequestResult> {
        return this.requestWrapper(
            'clearAgentHistoryRequest',
            [200, 401],
            () => axios.delete(URLS.agentHistory.replace('{id}', projectId)),
            projectId
        );
    }

    async getAgentStatusRequest(
        projectId: string
    ): Promise<RequestResult<AgentStatusResponse>> {
        return this.requestWrapper(
            'getAgentStatusRequest',
            [200, 401, 403, 404],
            () => axios.get(URLS.agentStatus.replace('{id}', projectId)),
            projectId
        );
    }

    async recognizeSpeechRequest(
        recording: VoiceRecording,
        lang: string
    ): Promise<RequestResult<SpeechRecognitionResponse>> {
        const formData = new FormData();
        formData.append(
            'file',
            recording.audio,
            recording.format === 'oggopus' ? 'voice.ogg' : 'voice.pcm'
        );
        // 400 плохая запись, 402 мало токенов, 413 больше 1 МБ, 503 распознавание выключено
        return this.requestWrapper(
            'recognizeSpeechRequest',
            [200, 400, 401, 402, 413, 503],
            () =>
                axios.post(URLS.speechRecognize, formData, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                    params: {
                        format: recording.format,
                        // частоту сервер спрашивает только у PCM
                        ...(recording.format === 'lpcm'
                            ? { sampleRateHertz: recording.sampleRateHertz }
                            : {}),
                        lang,
                    },
                })
        );
    }
}
