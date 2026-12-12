import {
    AGENT_DEFAULT_ITERATIONS,
    AGENT_DEFAULT_MAX_TOKENS,
    AGENT_DEFAULT_RUN_MODE,
    AgentRunMode,
    AgentStopReason,
} from '../../model/rpi/agentSocket.ts';
import {
    AGENT_DEFAULT_CHECKPOINT_MODE,
    AgentCheckpointBase,
    AgentCheckpointMode,
} from '../utils/agentCheckpoint.ts';

export type MobileView = 'files' | 'editor' | 'pdf' | 'chat';
export type ViewerTab = 'pdf' | 'chat';
/**
 * GH-298: окно удаления файлов открывают двое. Правка сегмента убрала последние
 * ссылки на файлы, и окно предлагает убрать их из проекта. Или человек нажал
 * крестик у файла над полем запроса агента и сам просит удалить файл
 */
export type FilesToDeleteReason = 'unused_links' | 'agent_files';
import {
    AgentHistoryEntry,
    CompileErrorResultList,
    CompileSuccessResult,
    Hunk,
    LabkeeperFile,
    OutputSegment,
    Program,
    Project,
    ProjectExportFormat,
    ProjectType,
    ProjectShort,
    ProjectTemplate,
    UserInfo,
} from '../../model/domain.ts';
import { BillingPricingResponse, QuotaViolation } from '../../model/rpi';
import type { HunkMarks } from '../../model/domain.ts';

import { Language, Translations } from '../dictionaries';

import { TypeOptions } from 'react-toastify';
import { en } from '../dictionaries/en.ts';

export type AuthView =
    'login' | 'email' | 'code' | 'password' | 'success' | 'closed';
export type EmailRequestState =
    | 'unknown'
    | 'loading'
    | 'ok'
    | 'userNotFound'
    | 'userExists'
    | 'validationError'
    | 'captchaError'
    | 'tooManyRequests'
    | 'unknownError';
export type CodeRequestState =
    | 'unknown'
    | 'loading'
    | 'ok'
    | 'invalid'
    | 'tooManyRequests'
    | 'unknownError';
export type PasswordRequestState =
    | 'unknown'
    | 'loading'
    | 'ok'
    | 'userNotFound'
    | 'userExists'
    | 'validationError'
    | 'tooManyRequests'
    | 'unknownError';
export type LoginRequestState =
    | 'unknown'
    | 'loading'
    | 'ok'
    | 'bad_credentials'
    | 'oauth_error'
    | 'oauth_no_email'
    | 'tooManyRequests'
    | 'unknownError';

export type CloneRequestState = 'unknown' | 'ok' | 'error' | 'loading';
export type GetProjectRequestState =
    'unknown' | 'ok' | 'error' | 'loading' | 'forbidden' | 'not_found';

export type GetFilesRequestState =
    'unknown' | 'ok' | 'error' | 'loading' | 'forbidden';

export type GetProjectsRequestState =
    'unknown' | 'ok' | 'error' | 'loading' | 'unauth';

export type SaveProjectRequestState = 'unknown' | 'ok' | 'error' | 'loading';

export type BillingPricingRequestState = 'unknown' | 'loading' | 'ok' | 'error';

export type TemplatesRequestState = 'unknown' | 'loading' | 'ok' | 'error';

/** Стадия прогона агента. Блокировка правок и спиннер в ленте — производные от неё */
export type AgentRequestState =
    'idle' | 'connecting' | 'running' | 'ok' | 'error';

export type HistoryRequestState = 'unknown' | 'loading' | 'ok' | 'error';

/** GH-271: голосовой ввод в поле агента */
export type VoiceInputState =
    | { stage: 'idle' }
    /** браузер спрашивает разрешение на микрофон */
    | { stage: 'starting' }
    | { stage: 'recording'; startedAt: number; limitSeconds: number }
    | { stage: 'recognizing' };

/**
 * Элемент ленты чата. Спиннер тут не хранится: он рисуется на последнем элементе,
 * пока requestState это connecting или running. Иначе на каждое событие пришлось бы
 * переписывать предыдущий элемент, а при обрыве спиннер остался бы навсегда.
 */
export type ChatMessage =
    | { kind: 'request'; id: number; text: string; createdAt: string }
    | {
          kind: 'response';
          id: number;
          text: string;
          /** Заполненность контекста после прогона, как у записи истории */
          contextTokens?: number | null;
          maxContextTokens?: number | null;
      }
    | { kind: 'error'; id: number; reason: AgentErrorReason }
    /** Прогон дошёл до конца, но с оговоркой: изменения применены, а не отменены */
    | {
          kind: 'notice';
          id: number;
          reason: AgentErrorReason;
          /** Что агент успел изменить: показывается под текстом оговорки */
          changes?: AgentChangeSummary[];
          /** GH-322: какие квоты превысила правка агента */
          quotas?: QuotaViolation[];
      }
    | {
          kind: 'event';
          id: number;
          /** Ключ строки в словаре, например event.add_segment */
          labelKey: string;
          file?: string;
          segmentId?: number;
          lines?: string;
          /** Куда прокрутить редактор по клику */
          target?: EditorNavigationTarget;
      };

/**
 * Одно место, которое агент успел поправить. Хранится ключом, а не готовой
 * строкой: язык переключается на ходу, и текст, собранный сервисом, остался бы
 * на прежнем языке посреди переведённой ленты
 */
export type AgentChangeSummary = {
    /** Ключ строки в словаре agent_chat.change */
    labelKey: string;
    segmentId?: number;
    file?: string;
};

/** Omit по объединению должен раздаваться по вариантам, иначе union схлопнется */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
    ? Omit<T, K>
    : never;

export type ChatMessageDraft = DistributiveOmit<ChatMessage, 'id'>;

/** Причина, по которой в ленте показана ошибка */
export type AgentErrorReason =
    | AgentStopReason
    | 'timeout'
    | 'disconnected'
    | 'connect_failed'
    /** Проект не удалось сохранить перед запуском, агент работал бы со старой версией */
    | 'save_failed'
    /** GH-318: сохранить перед запуском не дал замок прошлого прогона агента */
    | 'save_locked'
    /** Программу не удалось сверить с сервером, в редакторе может быть текст до правки агента */
    | 'sync_failed'
    /** Прогон прервали, и список изменений идёт отдельным блоком */
    | 'aborted'
    /** Прогон прервали, а поправить агент ничего не успел */
    | 'aborted_nothing'
    /** Прогон прервали у гостя: правки приезжают в финале, поэтому результата нет вовсе */
    | 'aborted_guest'
    /** Прогон прервали, но перечитать проект не вышло, и что изменилось, неизвестно */
    | 'aborted_unsynced'
    /** GH-320: агент упёрся в лимит сборок за прогон */
    | 'compilation_limit'
    /** GH-320: гость упёрся в лимит для незарегистрированных, вход его поднимает */
    | 'guest_partial_limit'
    | 'guest_compilation_limit';
export type BillingPurchaseRequestState = 'idle' | 'loading' | 'ok' | 'error';

export type PendingSegmentEditorCursor = {
    segmentIndex: number;
    offset: number;
};

export type EditorNavigationTarget = {
    /** Индекс сегмента; -1 если цель — текстовый файл (`file`). */
    segmentIndex: number;
    line: number;
    /** Путь к открытому/открываемому текстовому файлу проекта. */
    file?: string;
    /** false: только прокрутить, без курсора и фокуса. По умолчанию true */
    focus?: boolean;
};

/** Совпадение, к которому перешли. Смещения 0-based в тексте сегмента */
export type SearchCurrentMatch = {
    segmentIndex: number;
    from: number;
    to: number;
};

/** Верх видимой области списка сегментов */
export type SegmentsViewportAnchor = {
    segmentIndex: number;
    /** 1-based */
    line: number;
};

class MockViewModelRepositoryState {
    location = '/';

    activeSegmentIndex = -1;
    search: string | undefined = undefined;
    searchInput = '';
    searchNoMatch = false;
    searchCurrentMatch: SearchCurrentMatch | null = null;
    previousActiveSegmentIndex = -1;
    pendingSegmentEditorCursor: PendingSegmentEditorCursor | null = null;
    activeEditorLine: number | null = null;
    synctexEditorPosition: EditorNavigationTarget | null = null;
    pdfClickPosition: import('../../model/rpi').PdfPosition | null = null;
    pdfNavigationTarget: import('../../model/rpi').PdfPosition | null = null;
    editorNavigationTarget: EditorNavigationTarget | null = null;
    redoEnabled: boolean = false;
    undoEnabled: boolean = false;
    cloneRequestState: CloneRequestState = 'unknown';
    getProjectRequestState: GetProjectRequestState = 'unknown';
    getFilesRequestState: GetFilesRequestState = 'unknown';
    getProjectsRequestState: GetProjectsRequestState = 'unknown';
    saveProjectRequestState: SaveProjectRequestState = 'unknown';
    saveTextFileRequestState: SaveProjectRequestState = 'unknown';
    loadTextFileRequestState: SaveProjectRequestState = 'unknown';
    activeTextFile: string | null = null;
    activeImageFile: string | null = null;
    textFileContent = '';

    pdfUri: string | undefined;
    mode: ProjectType = 'latex';
    instructionExpanded = false;
    language: Language = 'ru';
    lastProgram: Program = {
        segments: [],
        parameters: {
            roundStrategy: 'threeDigits',
        },
    };
    lastOpenedProjectUuid: string | undefined = undefined;

    compileErrorResult: CompileErrorResultList | undefined = undefined;
    compileSuccessResult: CompileSuccessResult = { segments: [] };
    project: Project | undefined = undefined;
    projectIsReadonly = false;
    currentProgram: Program = {
        segments: [],
        parameters: { roundStrategy: 'threeDigits' },
    };
    files: LabkeeperFile[] = [];

    projects: ProjectShort[] = [];
    billingPricing: BillingPricingResponse | undefined = undefined;
    billingPricingRequestState: BillingPricingRequestState = 'unknown';
    billingPurchaseRequestState: BillingPurchaseRequestState = 'idle';
    billingPaymentWidgetToken: string | undefined = undefined;

    pdfUpdated: number = 0;
    isAutocompleteLoading = false;
    editModeForFilename = false;
    editModeForProjectTitle = false;
    expandProblemViewer = false;
    isFileDraggedToManager = false;
    showFileManager = false;
    showSearch = false;
    showShareModal = false;
    showTour = false;
    filesToDelete: LabkeeperFile[] = [];
    captchaBypassToken: string | undefined = undefined;
    showPrivacyPolicyAcceptanceModal = false;
    showCrossBorderConsentModal = false;
    currentFolderPath = '';
    ephemeralFolders: string[] = [];

    email: string = '';
    id: number = -1;
    isAuthenticated: boolean = false;
    tokenBalance: number = 0;
    crossBorderDataTransferPolicyAccepted: boolean = false;

    loginRequest: LoginRequestState = 'unknown';
    codeCheckRequest: CodeRequestState = 'unknown';
    currentEmail: string | null = null;
    currentView: AuthView = 'closed';
    emailRequest: EmailRequestState = 'unknown';
    lastVerifiedCode: string | null = null;
    passwordSetRequest: PasswordRequestState = 'unknown';
    isRegistration: boolean = false;
    hunks: Hunk[] = [];
    pendingHunkIds: string[] = [];
    agentMaxTokens: number = AGENT_DEFAULT_MAX_TOKENS;
    agentIterations: number = AGENT_DEFAULT_ITERATIONS;
    agentCompilationAllowed: boolean = true;
    agentPdfMarksHidden: boolean = true;
    agentRunMode: AgentRunMode = AGENT_DEFAULT_RUN_MODE;
    crossBorderConsentAcceptedLocally: boolean = false;
    chatMessages: ChatMessage[] = [];
    chatNextMessageId: number = 1;
    chatRequestState: AgentRequestState = 'idle';
    chatInput: string = '';
    chatVoice: VoiceInputState = { stage: 'idle' };
    chatHistoryRequestState: HistoryRequestState = 'unknown';
    chatHistory: AgentHistoryEntry[] = [];
    chatRecentFiles: string[] = [];
    chatEntryIdByRequestId: Record<number, string> = {};
    chatCheckpointFromRequestId: number | null = null;
    chatCheckpointBase: AgentCheckpointBase | undefined = undefined;
    chatHistorySyncing: boolean = false;
    chatCheckpointAction: 'accept' | 'revert' | null = null;
    agentCheckpointMode: AgentCheckpointMode = AGENT_DEFAULT_CHECKPOINT_MODE;
    agentCheckpointBases: Record<string, AgentCheckpointBase> = {};

    toasts: { message: string; type: TypeOptions }[] = [];
}

export interface MockViewModelRepository extends ViewModelRepository {
    mockState: () => MockViewModelRepositoryState;
}

export const mockViewModelState = (): MockViewModelRepository => {
    const mockViewModelState = new MockViewModelRepositoryState();
    // в замыкании, а не в состоянии: его целиком снимают снимки jest
    let guestAgentHunks: Hunk[] = [];
    let guestAgentHistory: AgentHistoryEntry[] = [];
    let programChangeRevision = 0;
    // в замыкании, а не в MockViewModelRepositoryState: снимки jest снимают состояние целиком
    let agentPdfMarks: HunkMarks | null = null;
    let agentPdfMarksLoading = false;
    let savedProgramRevision = 0;
    let textFileChangeRevision = 0;
    let savedTextFileRevision = 0;
    let exportingProject: ProjectExportFormat | null = null;
    let loginReason: LoginReason | null = null;
    let compileAfterLoginRequest: CompileAfterLoginRequest | null = null;
    let templates: ProjectTemplate[] = [];
    let templatesRequestState: TemplatesRequestState = 'unknown';
    let quotaNotice: QuotaNotice | null = null;
    return {
        mockState: () => mockViewModelState,
        scrollEditorToBottom: () => ({}),
        location: () => mockViewModelState.location,
        authViewModelRepository: {
            loginReason: () => loginReason,
            setLoginReason: (reason) => (loginReason = reason),
            codeCheckRequest: () => mockViewModelState.codeCheckRequest,
            currentEmail: () => mockViewModelState.currentEmail,
            currentView: () => mockViewModelState.currentView,
            emailRequest: () => mockViewModelState.emailRequest,
            lastVerifiedCode: () => mockViewModelState.lastVerifiedCode,
            passwordSetRequest: () => mockViewModelState.passwordSetRequest,
            loginRequest: () => mockViewModelState.loginRequest,
            isRegistration: () => mockViewModelState.isRegistration,

            setCurrentEmail: (email) =>
                (mockViewModelState.currentEmail = email),
            setEmailRequest: (request) =>
                (mockViewModelState.emailRequest = request),
            setCurrentView: (view) => (mockViewModelState.currentView = view),
            setCodeCheckRequest: (request) =>
                (mockViewModelState.codeCheckRequest = request),
            setLastVerifiedCode: (code) =>
                (mockViewModelState.lastVerifiedCode = code),
            setLoginRequest: (request) =>
                (mockViewModelState.loginRequest = request),
            setPasswordRequest: (request) =>
                (mockViewModelState.passwordSetRequest = request),
            setIsRegistration: (v) => (mockViewModelState.isRegistration = v),
        },
        ideViewModelRepository: {
            activeSegmentIndex: () => mockViewModelState.activeSegmentIndex,
            search: () => mockViewModelState.search,
            searchInput: () => mockViewModelState.searchInput,
            searchNoMatch: () => mockViewModelState.searchNoMatch,
            searchCurrentMatch: () => mockViewModelState.searchCurrentMatch,
            /** В jsdom списка сегментов нет, считаем что видно начало документа */
            segmentsViewportAnchor: () => ({ segmentIndex: 0, line: 1 }),
            previousActiveSegmentIndex: () =>
                mockViewModelState.previousActiveSegmentIndex,
            pendingSegmentEditorCursor: () =>
                mockViewModelState.pendingSegmentEditorCursor,
            redoEnabled: () => mockViewModelState.redoEnabled,
            undoEnabled: () => mockViewModelState.undoEnabled,
            cloneRequestState: () => mockViewModelState.cloneRequestState,
            getProjectRequestState: () =>
                mockViewModelState.getProjectRequestState,
            getFilesRequestState: () => mockViewModelState.getFilesRequestState,
            getProjectsRequestState: () =>
                mockViewModelState.getProjectsRequestState,
            saveProjectRequestState: () =>
                mockViewModelState.saveProjectRequestState,
            saveTextFileRequestState: () =>
                mockViewModelState.saveTextFileRequestState,
            programChangeRevision: () => programChangeRevision,
            savedProgramRevision: () => savedProgramRevision,
            textFileChangeRevision: () => textFileChangeRevision,
            savedTextFileRevision: () => savedTextFileRevision,
            loadTextFileRequestState: () =>
                mockViewModelState.loadTextFileRequestState,
            activeTextFile: () => mockViewModelState.activeTextFile,
            activeImageFile: () => mockViewModelState.activeImageFile,
            textFileContent: () => mockViewModelState.textFileContent,
            pdfUpdated: () => mockViewModelState.pdfUpdated,
            activeEditorLine: () => mockViewModelState.activeEditorLine,
            synctexEditorPosition: () =>
                mockViewModelState.synctexEditorPosition,
            pdfClickPosition: () => mockViewModelState.pdfClickPosition,
            pdfNavigationTarget: () => mockViewModelState.pdfNavigationTarget,
            editorNavigationTarget: () =>
                mockViewModelState.editorNavigationTarget,
            hunks: () => mockViewModelState.hunks,
            pendingHunkIds: () => mockViewModelState.pendingHunkIds,
            agentPdfMarks: () => agentPdfMarks,
            agentPdfMarksLoading: () => agentPdfMarksLoading,

            setPdfUpdated: (v) => (mockViewModelState.pdfUpdated = v),
            setGetProjectsRequestState: (v: GetProjectsRequestState) =>
                (mockViewModelState.getProjectsRequestState = v),
            setGetFilesRequestState: (v: GetFilesRequestState) =>
                (mockViewModelState.getFilesRequestState = v),
            setCloneRequestState: (v: CloneRequestState) =>
                (mockViewModelState.cloneRequestState = v),
            setGetProjectRequestState: (v: GetProjectRequestState) =>
                (mockViewModelState.getProjectRequestState = v),
            setSaveProjectRequestState: (v: SaveProjectRequestState) =>
                (mockViewModelState.saveProjectRequestState = v),
            setSaveTextFileRequestState: (v: SaveProjectRequestState) =>
                (mockViewModelState.saveTextFileRequestState = v),
            markProgramChanged: () => (programChangeRevision += 1),
            markProgramRevisionSaved: (revision: number) =>
                revision <= programChangeRevision
                    ? (savedProgramRevision = Math.max(
                          savedProgramRevision,
                          revision
                      ))
                    : undefined,
            resetProgramRevisions: () => {
                savedProgramRevision = programChangeRevision;
            },
            markTextFileChanged: () => (textFileChangeRevision += 1),
            markTextFileRevisionSaved: (revision: number) =>
                revision <= textFileChangeRevision
                    ? (savedTextFileRevision = Math.max(
                          savedTextFileRevision,
                          revision
                      ))
                    : undefined,
            resetTextFileRevisions: () => {
                savedTextFileRevision = textFileChangeRevision;
            },
            setLoadTextFileRequestState: (v: SaveProjectRequestState) =>
                (mockViewModelState.loadTextFileRequestState = v),
            setActiveTextFile: (fileName: string | null) =>
                (mockViewModelState.activeTextFile = fileName),
            setActiveImageFile: (fileName: string | null) =>
                (mockViewModelState.activeImageFile = fileName),
            setTextFileContent: (content: string) =>
                (mockViewModelState.textFileContent = content),
            setUndoEnabled: (v: boolean) =>
                (mockViewModelState.undoEnabled = v),
            setRedoEnabled: (v: boolean) =>
                (mockViewModelState.redoEnabled = v),
            setSearch: (v: string | undefined) =>
                (mockViewModelState.search = v),
            setSearchInput: (v: string) => (mockViewModelState.searchInput = v),
            setSearchNoMatch: (v: boolean) =>
                (mockViewModelState.searchNoMatch = v),
            setSearchCurrentMatch: (v: SearchCurrentMatch | null) =>
                (mockViewModelState.searchCurrentMatch = v),
            setActiveSegmentIndex: (index: number) =>
                (mockViewModelState.activeSegmentIndex = index),
            setPreviousActiveSegmentIndex: (index: number) =>
                (mockViewModelState.previousActiveSegmentIndex = index),
            setPendingSegmentEditorCursor: (value) =>
                (mockViewModelState.pendingSegmentEditorCursor = value),
            setActiveEditorLine: (line) =>
                (mockViewModelState.activeEditorLine = line),
            setSynctexEditorPosition: (position) =>
                (mockViewModelState.synctexEditorPosition = position),
            setPdfClickPosition: (position) =>
                (mockViewModelState.pdfClickPosition = position),
            setPdfNavigationTarget: (target) =>
                (mockViewModelState.pdfNavigationTarget = target),
            setEditorNavigationTarget: (target) =>
                (mockViewModelState.editorNavigationTarget = target),
            setHunks: (hunks) => (mockViewModelState.hunks = hunks),
            setPendingHunkIds: (ids) =>
                (mockViewModelState.pendingHunkIds = ids),
            setAgentPdfMarks: (marks) => (agentPdfMarks = marks),
            setAgentPdfMarksLoading: (loading) =>
                (agentPdfMarksLoading = loading),
        },
        chatViewModelRepository: {
            messages: () => mockViewModelState.chatMessages,
            requestState: () => mockViewModelState.chatRequestState,
            input: () => mockViewModelState.chatInput,
            voice: () => mockViewModelState.chatVoice,
            historyRequestState: () =>
                mockViewModelState.chatHistoryRequestState,
            history: () => mockViewModelState.chatHistory,
            recentFiles: () => mockViewModelState.chatRecentFiles,
            entryIdByRequestId: () => mockViewModelState.chatEntryIdByRequestId,
            checkpointFromRequestId: () =>
                mockViewModelState.chatCheckpointFromRequestId,
            applyHistoryRefresh: (history, links) => {
                mockViewModelState.chatHistory = history;
                mockViewModelState.chatEntryIdByRequestId = links;
            },
            setCheckpointFromRequestId: (id) =>
                (mockViewModelState.chatCheckpointFromRequestId = id),
            checkpointBase: () => mockViewModelState.chatCheckpointBase,
            setCheckpointBase: (base) =>
                (mockViewModelState.chatCheckpointBase = base),
            historySyncing: () => mockViewModelState.chatHistorySyncing,
            setHistorySyncing: (value) =>
                (mockViewModelState.chatHistorySyncing = value),
            checkpointAction: () => mockViewModelState.chatCheckpointAction,
            setCheckpointAction: (action) =>
                (mockViewModelState.chatCheckpointAction = action),
            appendMessage: (message) => {
                mockViewModelState.chatMessages = [
                    ...mockViewModelState.chatMessages,
                    {
                        ...message,
                        id: mockViewModelState.chatNextMessageId,
                    } as ChatMessage,
                ];
                mockViewModelState.chatNextMessageId += 1;
            },
            setMessages: (messages) => {
                mockViewModelState.chatMessages = messages;
                mockViewModelState.chatNextMessageId =
                    messages.reduce((max, m) => Math.max(max, m.id), 0) + 1;
                // как в слайсе: привязки живут, только пока жив их запрос
                const requestIds = new Set(
                    messages
                        .filter((m) => m.kind === 'request')
                        .map((m) => m.id)
                );
                mockViewModelState.chatEntryIdByRequestId = Object.fromEntries(
                    Object.entries(
                        mockViewModelState.chatEntryIdByRequestId
                    ).filter(([id]) => requestIds.has(Number(id)))
                );
                if (
                    mockViewModelState.chatCheckpointFromRequestId !== null &&
                    !requestIds.has(
                        mockViewModelState.chatCheckpointFromRequestId
                    )
                ) {
                    mockViewModelState.chatCheckpointFromRequestId = null;
                }
            },
            setRequestState: (state) =>
                (mockViewModelState.chatRequestState = state),
            setInput: (input) => (mockViewModelState.chatInput = input),
            setVoice: (voice) => (mockViewModelState.chatVoice = voice),
            setHistoryRequestState: (state) =>
                (mockViewModelState.chatHistoryRequestState = state),
            setHistory: (history) => (mockViewModelState.chatHistory = history),
            setRecentFiles: (names) =>
                (mockViewModelState.chatRecentFiles = names),
            reset: () => {
                mockViewModelState.chatMessages = [];
                mockViewModelState.chatNextMessageId = 1;
                mockViewModelState.chatRequestState = 'idle';
                mockViewModelState.chatInput = '';
                mockViewModelState.chatVoice = { stage: 'idle' };
                mockViewModelState.chatHistoryRequestState = 'unknown';
                mockViewModelState.chatHistory = [];
                mockViewModelState.chatRecentFiles = [];
                mockViewModelState.chatEntryIdByRequestId = {};
                mockViewModelState.chatCheckpointFromRequestId = null;
                mockViewModelState.chatCheckpointBase = undefined;
                mockViewModelState.chatHistorySyncing = false;
                mockViewModelState.chatCheckpointAction = null;
            },
        },
        persistenceViewModelRepository: {
            compileAfterLoginRequest: () => compileAfterLoginRequest,
            setCompileAfterLoginRequest: (request) =>
                (compileAfterLoginRequest = request),
            instructionExpanded: () => mockViewModelState.instructionExpanded,
            language: () => mockViewModelState.language,
            lastProgram: () => mockViewModelState.lastProgram,
            lastOpenedProjectUuid: () =>
                mockViewModelState.lastOpenedProjectUuid,
            agentMaxTokens: () => mockViewModelState.agentMaxTokens,
            agentIterations: () => mockViewModelState.agentIterations,
            agentCompilationAllowed: () =>
                mockViewModelState.agentCompilationAllowed,
            agentPdfMarksHidden: () => mockViewModelState.agentPdfMarksHidden,
            agentRunMode: () => mockViewModelState.agentRunMode,
            agentCheckpointMode: () => mockViewModelState.agentCheckpointMode,
            agentCheckpointBase: (projectId) =>
                mockViewModelState.agentCheckpointBases[projectId],
            crossBorderConsentAcceptedLocally: () =>
                mockViewModelState.crossBorderConsentAcceptedLocally,
            setAgentCheckpointMode: (v) =>
                (mockViewModelState.agentCheckpointMode = v),
            setAgentCheckpointBase: (projectId, base) => {
                const next = { ...mockViewModelState.agentCheckpointBases };
                if (base) {
                    next[projectId] = base;
                } else {
                    delete next[projectId];
                }
                mockViewModelState.agentCheckpointBases = next;
            },
            setAgentMaxTokens: (v) => (mockViewModelState.agentMaxTokens = v),
            setAgentIterations: (v) => (mockViewModelState.agentIterations = v),
            setAgentCompilationAllowed: (v) =>
                (mockViewModelState.agentCompilationAllowed = v),
            setAgentPdfMarksHidden: (v) =>
                (mockViewModelState.agentPdfMarksHidden = v),
            setAgentRunMode: (v) => (mockViewModelState.agentRunMode = v),
            setCrossBorderConsentAcceptedLocally: (v) =>
                (mockViewModelState.crossBorderConsentAcceptedLocally = v),
            setLastOpenedProjectUuid: (uuid) =>
                (mockViewModelState.lastOpenedProjectUuid = uuid),
            setInstructionExpanded: (v) =>
                (mockViewModelState.instructionExpanded = v),
            setLanguage: (v) =>
                (mockViewModelState.language = structuredClone(v)),
            setLastProgram: (v) =>
                (mockViewModelState.lastProgram = structuredClone(v)),
            clearLastProgram: () =>
                (mockViewModelState.lastProgram = {
                    segments: [],
                    parameters: { roundStrategy: 'threeDigits' },
                }),
            guestAgentHunks: () => guestAgentHunks,
            guestAgentHistory: () => guestAgentHistory,
            setGuestAgentHunks: (hunks) => (guestAgentHunks = hunks),
            setGuestAgentHistory: (history) => (guestAgentHistory = history),
        },
        projectViewModelRepository: {
            mode: () => mockViewModelState.mode,
            compileErrorResult: () => mockViewModelState.compileErrorResult,
            compileSuccessResult: () => mockViewModelState.compileSuccessResult,
            project: () => mockViewModelState.project,
            projectIsReadonly: () => mockViewModelState.projectIsReadonly,
            currentProgram: () => mockViewModelState.currentProgram,
            files: () => mockViewModelState.files,
            pdfUri: () => mockViewModelState.pdfUri,

            setPdfUri: (uri) => (mockViewModelState.pdfUri = uri),
            setProjectType: (mode) => (mockViewModelState.mode = mode),
            setInputSegmentText: (index, text) => {
                mockViewModelState.currentProgram.segments[index].text = text;
            },
            setCompileResultSegmentsSize: (size: number) => {
                mockViewModelState.compileSuccessResult.segments.length = size;
            },
            setCompileResultForSegment: (
                index: number,
                segment: OutputSegment
            ) => {
                if (
                    mockViewModelState.compileSuccessResult.segments.length >
                    index
                ) {
                    mockViewModelState.compileSuccessResult.segments[index] =
                        segment;
                }
            },
            setReadOnly: (v: boolean) =>
                (mockViewModelState.projectIsReadonly = v),
            setProject: (v?: Project) =>
                (mockViewModelState.project = structuredClone(v)),
            setCompileResult: (v: CompileSuccessResult) =>
                (mockViewModelState.compileSuccessResult = structuredClone(v)),
            setCompileErrorResult: (v: CompileErrorResultList) =>
                (mockViewModelState.compileErrorResult = structuredClone(v)),
            setFiles: (v: LabkeeperFile[]) =>
                (mockViewModelState.files = structuredClone(v)),
            setCurrentProgram: (v) =>
                (mockViewModelState.currentProgram = structuredClone(v)),
        },
        projectsViewModelRepository: {
            projects: () => mockViewModelState.projects,

            setProjects: (v: ProjectShort[]) =>
                (mockViewModelState.projects = structuredClone(v)),
            templates: () => templates,
            setTemplates: (v: ProjectTemplate[]) =>
                (templates = structuredClone(v)),
            templatesRequestState: () => templatesRequestState,
            setTemplatesRequestState: (v: TemplatesRequestState) =>
                (templatesRequestState = v),
        },
        billingViewModelRepository: {
            paymentWidgetToken: () =>
                mockViewModelState.billingPaymentWidgetToken,
            purchaseRequestState: () =>
                mockViewModelState.billingPurchaseRequestState,
            pricing: () => mockViewModelState.billingPricing,
            pricingRequestState: () =>
                mockViewModelState.billingPricingRequestState,

            setPaymentWidgetToken: (token) =>
                (mockViewModelState.billingPaymentWidgetToken = token),
            setPurchaseRequestState: (state) =>
                (mockViewModelState.billingPurchaseRequestState = state),
            setPricing: (v) =>
                (mockViewModelState.billingPricing = structuredClone(v)),
            setPricingRequestState: (v) =>
                (mockViewModelState.billingPricingRequestState = v),
        },
        settingsViewModelRepository: {
            isAutocompleteLoading: () =>
                mockViewModelState.isAutocompleteLoading,
            editModeForFilename: () => mockViewModelState.editModeForFilename,
            editModeForProjectTitle: () =>
                mockViewModelState.editModeForProjectTitle,
            expandProblemViewer: () => mockViewModelState.expandProblemViewer,
            isFileDraggedToManager: () =>
                mockViewModelState.isFileDraggedToManager,
            showFileManager: () => mockViewModelState.showFileManager,
            showSearch: () => mockViewModelState.showSearch,
            showShareModal: () => mockViewModelState.showShareModal,
            showTour: () => mockViewModelState.showTour,
            filesToDelete: () => mockViewModelState.filesToDelete,
            captchaBypassToken: () => mockViewModelState.captchaBypassToken,
            currentFolderPath: () => mockViewModelState.currentFolderPath,
            ephemeralFolders: () => mockViewModelState.ephemeralFolders,

            setShowPrivacyPolicyAcceptanceModal: (v) =>
                (mockViewModelState.showPrivacyPolicyAcceptanceModal = v),
            setShowCrossBorderConsentModal: (v) =>
                (mockViewModelState.showCrossBorderConsentModal = v),
            quotaNotice: () => quotaNotice,
            setQuotaNotice: (notice) => (quotaNotice = notice),
            setCaptchaBypassToken: (token) =>
                (mockViewModelState.captchaBypassToken = token),
            setShowSearch: (v: boolean) => (mockViewModelState.showSearch = v),
            setShowFileManager: (v: boolean) =>
                (mockViewModelState.showFileManager = v),
            setExpandProblemViewer: (v: boolean) =>
                (mockViewModelState.expandProblemViewer = v),
            setTourVisibility: (v: boolean) =>
                (mockViewModelState.showTour = v),
            setEditModeForFilename: (v: boolean) =>
                (mockViewModelState.editModeForFilename = v),
            setEditModeForProjectTitle: (v: boolean) =>
                (mockViewModelState.editModeForProjectTitle = v),
            setIsCompiling: (v: boolean) =>
                (mockViewModelState.isAutocompleteLoading = v),
            // вне состояния заглушки: иначе поле попало бы во все снимки репозитория
            exportingProject: () => exportingProject,
            setExportingProject: (format: ProjectExportFormat | null) => {
                exportingProject = format;
            },
            setIsFileDraggedToFileManager: (v: boolean) =>
                (mockViewModelState.isFileDraggedToManager = v),
            setFilesToDelete: (v: LabkeeperFile[]) =>
                (mockViewModelState.filesToDelete = structuredClone(v)),
            setCurrentFolderPath: (path: string) =>
                (mockViewModelState.currentFolderPath = path),
            setEphemeralFolders: (folders: string[]) =>
                (mockViewModelState.ephemeralFolders = [...folders]),
            addEphemeralFolder: (folder: string) => {
                if (!mockViewModelState.ephemeralFolders.includes(folder)) {
                    mockViewModelState.ephemeralFolders.push(folder);
                }
            },
            setMobileView: () => undefined,
            viewerTab: () => 'pdf',
            setViewerTab: () => undefined,
        },
        userViewModelRepository: {
            email: () => mockViewModelState.email,
            id: () => mockViewModelState.id,
            isAuthenticated: () => mockViewModelState.isAuthenticated,
            tokenBalance: () => mockViewModelState.tokenBalance,
            crossBorderDataTransferPolicyAccepted: () =>
                mockViewModelState.crossBorderDataTransferPolicyAccepted,

            setUserInfo: (userInfo) => {
                mockViewModelState.email = userInfo.email;
                mockViewModelState.isAuthenticated = userInfo.isAuthenticated;
                mockViewModelState.id = userInfo.id;
                mockViewModelState.tokenBalance = userInfo.tokenBalance ?? 0;
                mockViewModelState.crossBorderDataTransferPolicyAccepted =
                    userInfo.crossBorderDataTransferPolicyAccepted;
            },
        },

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        setLocation: (url: string, _options?: SetLocationOptions) =>
            (mockViewModelState.location = url),
        dictionary: en,
        toast: (message: string, type: TypeOptions) =>
            mockViewModelState.toasts.push({ message, type }),
        downloadFile: async () => undefined,
    };
};

/** id: сообщение с тем же id не повторяется, пока прежнее на экране */
export interface ToastPlacement {
    id?: string;
}

export interface ProjectViewModelRepository {
    project: () => Project | undefined;
    compileSuccessResult: () => CompileSuccessResult;
    compileErrorResult: () => CompileErrorResultList | undefined;
    projectIsReadonly: () => boolean;
    currentProgram: () => Program;
    files: () => LabkeeperFile[];
    mode: () => ProjectType;
    pdfUri: () => string | undefined;

    setPdfUri: (uri: string | undefined) => void;
    setProjectType: (mode: ProjectType) => void;
    setInputSegmentText: (index: number, text: string) => void;
    setCompileResultSegmentsSize: (size: number) => void;
    setCompileResultForSegment: (index: number, segment: OutputSegment) => void;
    setReadOnly: (value: boolean) => void;
    setProject: (project?: Project) => void;
    setCompileResult: (compileResult: CompileSuccessResult) => void;
    setCompileErrorResult: (
        compileErrorResultList: CompileErrorResultList
    ) => void;
    setFiles: (files: LabkeeperFile[]) => void;
    setCurrentProgram: (program: Program) => void;
}

export interface IdeViewModelRepository {
    /** Запрос, зафиксированный по Enter. По нему идёт подсветка */
    search: () => string | undefined;
    /** Текст в поле. Меняется на каждый символ, подсветку не трогает */
    searchInput: () => string;
    searchNoMatch: () => boolean;
    searchCurrentMatch: () => SearchCurrentMatch | null;
    /** Считается по DOM во view-слое */
    segmentsViewportAnchor: () => SegmentsViewportAnchor | null;
    activeSegmentIndex: () => number;
    previousActiveSegmentIndex: () => number;
    pendingSegmentEditorCursor: () => PendingSegmentEditorCursor | null;
    redoEnabled: () => boolean;
    undoEnabled: () => boolean;
    cloneRequestState: () => CloneRequestState;
    getProjectRequestState: () => GetProjectRequestState;
    getFilesRequestState: () => GetFilesRequestState;
    getProjectsRequestState: () => GetProjectsRequestState;
    saveProjectRequestState: () => SaveProjectRequestState;
    saveTextFileRequestState: () => SaveProjectRequestState;
    programChangeRevision: () => number;
    savedProgramRevision: () => number;
    textFileChangeRevision: () => number;
    savedTextFileRevision: () => number;
    loadTextFileRequestState: () => SaveProjectRequestState;
    activeTextFile: () => string | null;
    activeImageFile: () => string | null;
    textFileContent: () => string;
    pdfUpdated: () => number;
    activeEditorLine: () => number | null;
    synctexEditorPosition: () => EditorNavigationTarget | null;
    pdfClickPosition: () => import('../../model/rpi').PdfPosition | null;
    pdfNavigationTarget: () => import('../../model/rpi').PdfPosition | null;
    editorNavigationTarget: () => EditorNavigationTarget | null;
    hunks: () => Hunk[];
    pendingHunkIds: () => string[];
    agentPdfMarks: () => HunkMarks | null;
    agentPdfMarksLoading: () => boolean;

    setPdfUpdated: (v: number) => void;
    setRedoEnabled: (v: boolean) => void;
    setUndoEnabled: (v: boolean) => void;
    setSearch: (search: string | undefined) => void;
    setSearchInput: (text: string) => void;
    setSearchNoMatch: (noMatch: boolean) => void;
    setSearchCurrentMatch: (match: SearchCurrentMatch | null) => void;
    setActiveSegmentIndex: (index: number) => void;
    setPreviousActiveSegmentIndex: (index: number) => void;
    setPendingSegmentEditorCursor: (
        value: PendingSegmentEditorCursor | null
    ) => void;
    setActiveEditorLine: (line: number | null) => void;
    setSynctexEditorPosition: (position: EditorNavigationTarget | null) => void;
    setPdfClickPosition: (
        position: import('../../model/rpi').PdfPosition | null
    ) => void;
    setPdfNavigationTarget: (
        target: import('../../model/rpi').PdfPosition | null
    ) => void;
    setEditorNavigationTarget: (target: EditorNavigationTarget | null) => void;
    setHunks: (hunks: Hunk[]) => void;
    setPendingHunkIds: (ids: string[]) => void;
    setAgentPdfMarks: (marks: HunkMarks | null) => void;
    setAgentPdfMarksLoading: (loading: boolean) => void;
    setCloneRequestState: (state: CloneRequestState) => void;
    setGetProjectRequestState: (state: GetProjectRequestState) => void;
    setGetFilesRequestState: (state: GetFilesRequestState) => void;
    setGetProjectsRequestState: (state: GetProjectsRequestState) => void;
    setSaveProjectRequestState: (state: SaveProjectRequestState) => void;
    setSaveTextFileRequestState: (state: SaveProjectRequestState) => void;
    markProgramChanged: () => void;
    markProgramRevisionSaved: (revision: number) => void;
    resetProgramRevisions: () => void;
    markTextFileChanged: () => void;
    markTextFileRevisionSaved: (revision: number) => void;
    resetTextFileRevisions: () => void;
    setLoadTextFileRequestState: (state: SaveProjectRequestState) => void;
    setActiveTextFile: (fileName: string | null) => void;
    setActiveImageFile: (fileName: string | null) => void;
    setTextFileContent: (content: string) => void;
}

export interface SettingsViewModelRepository {
    showTour: () => boolean;
    showFileManager: () => boolean;
    expandProblemViewer: () => boolean;
    showSearch: () => boolean;
    editModeForProjectTitle: () => boolean;
    editModeForFilename: () => boolean;
    isFileDraggedToManager: () => boolean;
    isAutocompleteLoading: () => boolean;
    /** GH-211: какой архив проекта сейчас готовится */
    exportingProject: () => ProjectExportFormat | null;
    showShareModal: () => boolean;
    captchaBypassToken: () => string | undefined;
    filesToDelete: () => LabkeeperFile[];
    currentFolderPath: () => string;
    ephemeralFolders: () => string[];

    setShowPrivacyPolicyAcceptanceModal: (v: boolean) => void;
    setShowCrossBorderConsentModal: (v: boolean) => void;
    /** GH-322: окно о превышенной квоте, null закрывает его */
    quotaNotice: () => QuotaNotice | null;
    setQuotaNotice: (notice: QuotaNotice | null) => void;
    setCaptchaBypassToken: (token?: string) => void;
    setTourVisibility: (visible: boolean) => void;
    setEditModeForFilename: (edit: boolean) => void;
    setEditModeForProjectTitle: (edit: boolean) => void;
    setShowSearch: (show: boolean) => void;
    setExpandProblemViewer: (expandProblemViewer: boolean) => void;
    setShowFileManager: (showFileManager: boolean) => void;
    setIsCompiling: (value: boolean) => void;
    setExportingProject: (format: ProjectExportFormat | null) => void;
    setIsFileDraggedToFileManager: (value: boolean) => void;
    /** Без причины это файлы, на которые в коде не осталось ссылок */
    setFilesToDelete: (
        files: LabkeeperFile[],
        reason?: FilesToDeleteReason
    ) => void;
    setCurrentFolderPath: (path: string) => void;
    setEphemeralFolders: (folders: string[]) => void;
    addEphemeralFolder: (folder: string) => void;
    setMobileView: (view: MobileView) => void;
    viewerTab: () => ViewerTab;
    setViewerTab: (tab: ViewerTab) => void;
}

export interface ProjectsViewModelRepository {
    projects: () => ProjectShort[];

    setProjects: (projects: ProjectShort[]) => void;

    /** Каталог шаблонов для страницы нового проекта */
    templates: () => ProjectTemplate[];

    setTemplates: (templates: ProjectTemplate[]) => void;

    templatesRequestState: () => TemplatesRequestState;

    setTemplatesRequestState: (state: TemplatesRequestState) => void;
}

export interface BillingViewModelRepository {
    paymentWidgetToken: () => string | undefined;
    purchaseRequestState: () => BillingPurchaseRequestState;
    pricing: () => BillingPricingResponse | undefined;
    pricingRequestState: () => BillingPricingRequestState;

    setPaymentWidgetToken: (token: string | undefined) => void;
    setPurchaseRequestState: (state: BillingPurchaseRequestState) => void;
    setPricing: (pricing: BillingPricingResponse | undefined) => void;
    setPricingRequestState: (state: BillingPricingRequestState) => void;
}

/** GH-224: почему окно входа открылось само, текст об этом стоит в окне */
export type LoginReason = keyof Translations['authorization']['login_reasons'];

/** GH-322: что человек делал, когда сервер отказал по квоте: от этого первая строка окна */
export type QuotaOperation = keyof Translations['quota_modal']['operations'];

/** GH-322: окно о превышенной квоте */
export interface QuotaNotice {
    operation: QuotaOperation;
    quotas: QuotaViolation[];
}

export interface AuthViewModelRepository {
    currentView: () => AuthView;
    loginReason: () => LoginReason | null;
    currentEmail: () => string | null;
    lastVerifiedCode: () => string | null;
    emailRequest: () => EmailRequestState;
    codeCheckRequest: () => CodeRequestState;
    passwordSetRequest: () => PasswordRequestState;
    loginRequest: () => LoginRequestState;
    isRegistration: () => boolean;

    setCurrentView: (view: AuthView) => void;
    setCurrentEmail: (email: string | null) => void;
    setLastVerifiedCode: (code: string | null) => void;
    setEmailRequest: (request: EmailRequestState) => void;
    setCodeCheckRequest: (request: CodeRequestState) => void;
    setPasswordRequest: (request: PasswordRequestState) => void;
    setLoginRequest: (request: LoginRequestState) => void;
    setIsRegistration: (v: boolean) => void;
    setLoginReason: (reason: LoginReason | null) => void;
}

export interface UserViewModelRepository {
    email: () => string;
    id: () => number;
    isAuthenticated: () => boolean;
    tokenBalance: () => number;
    crossBorderDataTransferPolicyAccepted: () => boolean;

    setUserInfo: (userInfo: UserInfo) => void;
}

export interface ChatViewModelRepository {
    messages: () => ChatMessage[];
    requestState: () => AgentRequestState;
    input: () => string;
    historyRequestState: () => HistoryRequestState;
    history: () => AgentHistoryEntry[];
    recentFiles: () => string[];
    /** GH-189: запрос ленты и запись истории, которая появилась от него на сервере */
    entryIdByRequestId: () => Record<number, string>;
    /** Запрос этой вкладки, отправленный, когда правок агента не было: с него начинается откат */
    checkpointFromRequestId: () => number | null;

    /** История и привязка записей к запросам ленты меняются вместе, иначе запись мелькнула бы дважды */
    applyHistoryRefresh: (
        history: AgentHistoryEntry[],
        links: Record<number, string>
    ) => void;
    setCheckpointFromRequestId: (id: number | null) => void;
    /** Граница отката открытого проекта: копия из хранилища, по ней рисуется рамка */
    checkpointBase: () => AgentCheckpointBase | undefined;
    setCheckpointBase: (base: AgentCheckpointBase | undefined) => void;
    /** История перечитывается: кнопки отката ждут конца */
    historySyncing: () => boolean;
    setHistorySyncing: (value: boolean) => void;
    /** Идущее действие рамки отката: второе нажатие, пока оно идёт, ничего не делает */
    checkpointAction: () => 'accept' | 'revert' | null;
    setCheckpointAction: (action: 'accept' | 'revert' | null) => void;
    appendMessage: (message: ChatMessageDraft) => void;
    setMessages: (messages: ChatMessage[]) => void;
    setRequestState: (state: AgentRequestState) => void;
    setInput: (input: string) => void;
    voice: () => VoiceInputState;
    setVoice: (voice: VoiceInputState) => void;
    setHistoryRequestState: (state: HistoryRequestState) => void;
    setHistory: (history: AgentHistoryEntry[]) => void;
    setRecentFiles: (names: string[]) => void;
    reset: () => void;
}

/** GH-320: когда гость попросил собрать документ и какой: null у проекта по умолчанию */
export interface CompileAfterLoginRequest {
    at: number;
    projectId: string | null;
}

export interface PersistenceViewModelRepository {
    /**
     * GH-320: гостю нужен вход, чтобы собрать документ с файлами. После входа
     * документ собирается сам. Переживает переход к провайдеру OAuth, поэтому
     * лежит в persistence
     */
    compileAfterLoginRequest: () => CompileAfterLoginRequest | null;
    setCompileAfterLoginRequest: (
        request: CompileAfterLoginRequest | null
    ) => void;
    language: () => Language;
    lastProgram: () => Program;
    instructionExpanded: () => boolean;
    lastOpenedProjectUuid: () => string | undefined;
    agentMaxTokens: () => number;
    agentIterations: () => number;
    agentCompilationAllowed: () => boolean;
    /** GH-190: человек скрыл отметки правок агента в PDF */
    agentPdfMarksHidden: () => boolean;
    agentRunMode: () => AgentRunMode;
    agentCheckpointMode: () => AgentCheckpointMode;
    agentCheckpointBase: (projectId: string) => AgentCheckpointBase | undefined;
    crossBorderConsentAcceptedLocally: () => boolean;

    setAgentCheckpointMode: (value: AgentCheckpointMode) => void;
    /** undefined забывает границу проекта */
    setAgentCheckpointBase: (
        projectId: string,
        base: AgentCheckpointBase | undefined
    ) => void;

    setCrossBorderConsentAcceptedLocally: (value: boolean) => void;
    setAgentMaxTokens: (value: number) => void;
    setAgentIterations: (value: number) => void;
    setAgentCompilationAllowed: (value: boolean) => void;
    setAgentPdfMarksHidden: (value: boolean) => void;
    setAgentRunMode: (value: AgentRunMode) => void;
    setLastOpenedProjectUuid: (uuid: string | undefined) => void;
    setLanguage: (language: Language) => void;
    setInstructionExpanded: (instructionExpanded: boolean) => void;
    setLastProgram: (lastProgram: Program) => void;
    clearLastProgram: () => void;
    /** GH-256: правки и история агента гостя, уходят в проект при входе */
    guestAgentHunks: () => Hunk[];
    guestAgentHistory: () => AgentHistoryEntry[];
    setGuestAgentHunks: (hunks: Hunk[]) => void;
    setGuestAgentHistory: (history: AgentHistoryEntry[]) => void;
}

export type SetLocationOptions = {
    replace?: boolean;
};

export interface ViewModelRepository {
    projectViewModelRepository: ProjectViewModelRepository;
    ideViewModelRepository: IdeViewModelRepository;
    persistenceViewModelRepository: PersistenceViewModelRepository;
    userViewModelRepository: UserViewModelRepository;
    authViewModelRepository: AuthViewModelRepository;
    projectsViewModelRepository: ProjectsViewModelRepository;
    billingViewModelRepository: BillingViewModelRepository;
    settingsViewModelRepository: SettingsViewModelRepository;
    chatViewModelRepository: ChatViewModelRepository;
    setLocation: (url: string, options?: SetLocationOptions) => void;
    toast: (
        message: string,
        type: TypeOptions,
        options?: ToastPlacement
    ) => void;
    /** Скачивает файл по адресу под именем fileName */
    downloadFile: (url: string, fileName: string) => Promise<void>;
    dictionary: Translations;
    location: () => string;
    scrollEditorToBottom: () => void;
}
