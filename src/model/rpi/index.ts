import {
    AgentHistoryEntry,
    CompileErrorResultList,
    CompileSuccessResult,
    Hunk,
    HunkMarks,
    LabkeeperFile,
    Program,
    Project,
    ProjectShort,
    ProjectTag,
    ProjectTemplate,
    ProjectType,
    UserInfo,
} from '../domain.ts';
import { VoiceRecording } from '../voice.ts';

export interface RequestResult<T = object> {
    body: T;
    code: number;
    isOk: boolean;
    isUnauth: boolean;
    isForbidden: boolean;
    /**
     * GH-326: ответа сервера нет вовсе (обрыв связи, офлайн, таймаут), и code
     * тогда NETWORK_ERROR_CODE. Это не ошибка сервера, 500 здесь не было
     */
    isNetworkError?: boolean;
}

/** GH-326: код результата без ответа сервера, как status у XMLHttpRequest */
export const NETWORK_ERROR_CODE = 0;

export type CompilationResponse = CompileSuccessResult | CompileErrorResultList;
export type PdfCompilationResponse =
    CompileSuccessPdfResponse | CompileErrorResultList;

/** GH-211: адрес архива во временном хранилище, у LaTeX ещё ошибки программы (203) */
export type ExportProjectResponse = string | CompileErrorResultList;

export interface UploadFileResponse {
    url: string;
}

export interface CompileSuccessPdfResponse {
    pdfUri: string;
}

export interface ProgramDocumentPosition {
    /** Сегмент программы (1-based id). Может отсутствовать при навигации по файлу. */
    segmentId?: number | null;
    line: number;
    /** Путь к файлу проекта при SyncTeX для внешних .tex/.txt и т.п. */
    file?: string | null;
}

export interface PdfPosition {
    page: number;
    x: number;
    y: number;
}

export interface ListFilesResponse {
    files: LabkeeperFile[];
}

export interface ListProjectsResponse {
    projects: ProjectShort[];
}

export interface ProjectTagsResponse {
    tags: ProjectTag[];
}

export interface ListTemplatesResponse {
    /** В порядке каталога */
    templates: ProjectTemplate[];
}

export interface CodeValidationResponse {
    valid: boolean;
}

export interface ServicePrices {
    latexCompilationTokenCostPerSecond: number;
    markdownCompilationTokenCostPerSecond: number;
    gptTextPromptTokenCost: number;
    /** GH-280: цена одной картинки или страницы PDF, которую распознал агент */
    textRecognitionTokenCostPerPage: number;
    /** GH-271: цена каждых начатых 15 секунд распознавания речи */
    speechRecognitionTokenCostPer15Seconds: number;
    /** Самая длинная запись, которую примет распознавание, не больше 30 секунд */
    speechRecognitionMaxDurationSeconds: number;
}

/** Распознанный текст; пустой, если в записи ничего не сказано */
export interface SpeechRecognitionResponse {
    text: string;
}

export interface TokenPrice {
    id: string;
    tokensToPurchase: number;
    costRubles: number;
}

export interface UserRegularRefill {
    refillTokensAmount: number;
    refillPeriodSeconds: number;
}

export interface BillingPricingResponse {
    servicePrices: ServicePrices;
    tokenPrices: TokenPrice[];
    userRegularRefill: UserRegularRefill;
    newUserInitialTokensCount: number;
}

export interface BillingPurchaseResponse {
    id: string;
    tokenPriceId: string;
    token?: string;
    yookassa: {
        widgetToken: string;
    };
    status: 'pending' | 'canceled' | 'success';
    createdAt: string;
    updatedAt: string;
}

export interface BillingPurchasesListResponse {
    purchases: BillingPurchaseResponse[];
}

export interface RichProject extends Project {
    lastProgramResult?: CompileSuccessResult;
    lastPdf?: string;
}

export interface HunkListResponse {
    hunks: Hunk[];
}

export interface AgentHistoryResponse {
    history: AgentHistoryEntry[];
}

/** GH-337: держит ли проект прогон агента */
export interface AgentStatusResponse {
    running: boolean;
}

/** GH-337: на запрос по проекту сервер ответил 423, проект держит другая операция */
export type ProjectLockedListener = (projectId: string, method: string) => void;

/**
 * GH-256: правки и история агента, накопленные гостем. При входе уходят в
 * проект, который сервер создаёт из непустой программы гостя
 */
export interface GuestAgentState {
    /** Как пришли в agentFinishedUnauthorized, от старых к новым */
    hunks: Hunk[];
    /** Удачные прогоны гостя, от старых к новым */
    history: AgentHistoryEntry[];
}

export interface Rpi {
    compilationRequest(
        program: Program
    ): Promise<RequestResult<CompilationResponse>>;

    pdfCompilationRequest(
        program: Program
    ): Promise<RequestResult<CompilationResponse>>;

    contactFormRequest(subject: string, body: string): Promise<RequestResult>;

    compileProjectRequest(
        projectId: string
    ): Promise<RequestResult<CompilationResponse>>;

    compileProjectPdfRequest(
        projectId: string
    ): Promise<RequestResult<PdfCompilationResponse>>;

    navigationDocToPdfRequest(
        projectId: string,
        position: ProgramDocumentPosition
    ): Promise<RequestResult<PdfPosition>>;

    /** GH-190: места правок агента в последнем собранном PDF проекта */
    hunkMarksRequest(projectId: string): Promise<RequestResult<HunkMarks>>;

    navigationPdfToDocRequest(
        projectId: string,
        position: PdfPosition
    ): Promise<RequestResult<ProgramDocumentPosition>>;

    uploadFileRequest(
        formData: FormData,
        projectId: string,
        name: string
    ): Promise<RequestResult<UploadFileResponse>>;

    deleteFileRequest(name: string, projectId: string): Promise<RequestResult>;

    listFilesRequest(
        projectId: string
    ): Promise<RequestResult<ListFilesResponse>>;

    setTitleRequest(projectId: string, title: string): Promise<RequestResult>;

    getDefaultProjectRequest(
        lang: string,
        program: Program,
        projectType: ProjectType,
        guestAgent?: GuestAgentState
    ): Promise<RequestResult<RichProject>>;

    getBlogExampleProgramRequest(slug: string): Promise<RequestResult<Program>>;

    getProjectRequest(projectId: string): Promise<RequestResult<RichProject>>;

    renameFileRequest(
        oldName: string,
        newName: string,
        projectId: string
    ): Promise<RequestResult>;

    renameFolderRequest(
        oldPath: string,
        newPath: string,
        projectId: string
    ): Promise<RequestResult>;

    deleteFolderRequest(
        folderPath: string,
        projectId: string
    ): Promise<RequestResult>;

    // TODO(folder API): moveFileRequest когда появится на сервере (вариант B для TODO 3):
    // moveFileRequest(oldPath: string, targetFolder: string, projectId: string): Promise<RequestResult>;

    getAllProjectsRequest(): Promise<RequestResult<ListProjectsResponse>>;

    createProjectRequest(
        projectName: string,
        program: Program,
        projectType: ProjectType
    ): Promise<RequestResult<Project>>;

    cloneProjectRequest(projectId: string): Promise<RequestResult<Project>>;

    /** GH-234: проект из архива экспорта или из zip с main.tex */
    importProjectRequest(archive: File): Promise<RequestResult<Project>>;

    listTemplatesRequest(params: {
        page: number;
        size: number;
    }): Promise<RequestResult<ListTemplatesResponse>>;

    deleteProjectRequest(projectId: string): Promise<RequestResult>;

    exportProjectRequest(
        projectId: string
    ): Promise<RequestResult<ExportProjectResponse>>;

    exportProjectTexRequest(
        projectId: string
    ): Promise<RequestResult<ExportProjectResponse>>;

    saveProgramRequest(
        projectId: string,
        program: Program
    ): Promise<RequestResult>;

    setProjectVisibilityRequest(
        projectId: string,
        visibility: boolean
    ): Promise<RequestResult>;

    setProjectTypeRequest(
        projectId: string,
        type: ProjectType
    ): Promise<RequestResult>;

    /** Список меток проекта заменяется целиком, в ответе он же */
    setProjectTagsRequest(
        projectId: string,
        tags: ProjectTag[]
    ): Promise<RequestResult<ProjectTagsResponse>>;

    sendEmailWithCodeRequest(
        email: string,
        registration: boolean,
        lang: string,
        /** Без токена капча не проверяется: ключей капчи нет */
        captcha?: string
    ): Promise<RequestResult>;

    checkCodeRequest(
        email: string,
        code: string
    ): Promise<RequestResult<CodeValidationResponse>>;

    setPasswordRequest(
        email: string,
        code: string,
        password: string,
        registration: boolean
    ): Promise<RequestResult>;

    getUserInfoRequest(): Promise<RequestResult<UserInfo>>;

    acceptPrivacyPolicyRequest(): Promise<RequestResult>;

    acceptCrossBorderDataTransferPolicyRequest(): Promise<RequestResult>;

    getS3FileRequest(path: string): Promise<RequestResult>;

    formLoginRequest(
        userName: string,
        password: string,
        /** Без токена капча не проверяется: ключей капчи нет */
        captcha?: string
    ): Promise<RequestResult>;

    oauthCodeRequest(code: string, state: string): Promise<RequestResult>;

    logoutRequest(): Promise<RequestResult>;

    listHunksRequest(
        projectId: string
    ): Promise<RequestResult<HunkListResponse>>;

    deleteHunkRequest(
        projectId: string,
        hunkId: string,
        revert: boolean
    ): Promise<RequestResult>;

    getAgentHistoryRequest(
        projectId: string
    ): Promise<RequestResult<AgentHistoryResponse>>;

    clearAgentHistoryRequest(projectId: string): Promise<RequestResult>;

    /** GH-189: удаляет одну запись истории; запись, которой уже нет, сервер молча пропускает */
    deleteAgentHistoryEntryRequest(
        projectId: string,
        entryId: string
    ): Promise<RequestResult>;

    /**
     * GH-337: идёт ли на проекте прогон агента. Опрашивается часто, поэтому
     * сбои сети и 5xx не уходят ни в Sentry, ни в аналитику
     */
    getAgentStatusRequest(
        projectId: string
    ): Promise<RequestResult<AgentStatusResponse>>;

    /** GH-337: кому сказать о 423 на запросах проекта. Один слушатель, новый заменяет старого */
    setProjectLockedListener(listener: ProjectLockedListener | null): void;

    getBillingPricingRequest(): Promise<RequestResult<BillingPricingResponse>>;

    createBillingPurchaseRequest(
        tokenPriceId: string
    ): Promise<RequestResult<BillingPurchaseResponse>>;

    listBillingPurchasesRequest(params?: {
        page?: number;
        size?: number;
        status?: BillingPurchaseResponse['status'];
    }): Promise<RequestResult<BillingPurchasesListResponse>>;

    /** GH-271: запись голоса в текст; lang вроде ru-RU */
    recognizeSpeechRequest(
        recording: VoiceRecording,
        lang: string
    ): Promise<RequestResult<SpeechRecognitionResponse>>;
}

export const mockRpi = (): Rpi => {
    return {
        compilationRequest: () => {
            throw new Error('Not implemented');
        },
        compileProjectRequest: () => {
            throw new Error('Not implemented');
        },
        uploadFileRequest: () => {
            throw new Error('Not implemented');
        },
        deleteFileRequest: () => {
            throw new Error('Not implemented');
        },
        listFilesRequest: () => {
            throw new Error('Not implemented');
        },
        setTitleRequest: () => {
            throw new Error('Not implemented');
        },
        getDefaultProjectRequest: () => {
            throw new Error('Not implemented');
        },
        getProjectRequest: () => {
            throw new Error('Not implemented');
        },
        renameFileRequest: () => {
            throw new Error('Not implemented');
        },
        renameFolderRequest: () => {
            throw new Error('Not implemented');
        },
        deleteFolderRequest: () => {
            throw new Error('Not implemented');
        },
        getAllProjectsRequest: () => {
            throw new Error('Not implemented');
        },
        createProjectRequest: () => {
            throw new Error('Not implemented');
        },
        importProjectRequest: () => {
            throw new Error('Not implemented');
        },
        listTemplatesRequest: () => {
            throw new Error('Not implemented');
        },
        deleteProjectRequest: () => {
            throw new Error('Not implemented');
        },
        exportProjectRequest: () => {
            throw new Error('Not implemented');
        },
        exportProjectTexRequest: () => {
            throw new Error('Not implemented');
        },
        saveProgramRequest: () => {
            throw new Error('Not implemented');
        },
        setProjectTagsRequest: () => {
            throw new Error('Not implemented');
        },
        setProjectVisibilityRequest: () => {
            throw new Error('Not implemented');
        },
        sendEmailWithCodeRequest: () => {
            throw new Error('Not implemented');
        },
        checkCodeRequest: () => {
            throw new Error('Not implemented');
        },
        setPasswordRequest: () => {
            throw new Error('Not implemented');
        },
        getUserInfoRequest: () => {
            throw new Error('Not implemented');
        },
        acceptPrivacyPolicyRequest: () => {
            throw new Error('Not implemented');
        },
        acceptCrossBorderDataTransferPolicyRequest: () => {
            throw new Error('Not implemented');
        },
        getBillingPricingRequest: () =>
            Promise.resolve({
                code: 200,
                body: {
                    servicePrices: {
                        latexCompilationTokenCostPerSecond: 0,
                        markdownCompilationTokenCostPerSecond: 0,
                        gptTextPromptTokenCost: 0,
                    },
                    tokenPrices: [],
                    userRegularRefill: {
                        refillTokensAmount: 0,
                        refillPeriodSeconds: 0,
                    },
                    newUserInitialTokensCount: 0,
                },
                isOk: true,
                isUnauth: false,
                isForbidden: false,
            }),
        createBillingPurchaseRequest: () => {
            throw new Error('Not implemented');
        },
        listBillingPurchasesRequest: () => {
            throw new Error('Not implemented');
        },
        recognizeSpeechRequest: () => {
            throw new Error('Not implemented');
        },
        listHunksRequest: () => {
            throw new Error('Not implemented');
        },
        deleteHunkRequest: () => {
            throw new Error('Not implemented');
        },
        getAgentHistoryRequest: () =>
            Promise.resolve({
                code: 200,
                body: { history: [] },
                isOk: true,
                isUnauth: false,
                isForbidden: false,
            }),
        deleteAgentHistoryEntryRequest: () =>
            Promise.resolve({
                code: 200,
                body: {},
                isOk: true,
                isUnauth: false,
                isForbidden: false,
            }),
        clearAgentHistoryRequest: () =>
            Promise.resolve({
                code: 200,
                body: {},
                isOk: true,
                isUnauth: false,
                isForbidden: false,
            }),
        // проект свободен: опыты, которым нужен занятый, подменяют ответ сами
        getAgentStatusRequest: () =>
            Promise.resolve({
                code: 200,
                body: { running: false },
                isOk: true,
                isUnauth: false,
                isForbidden: false,
            }),
        setProjectLockedListener: () => {},
    } as unknown as Rpi;
};
