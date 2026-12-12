import {
    AnyAction,
    configureStore,
    EnhancedStore,
    ThunkAction,
} from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import {
    persistStore,
    PERSIST,
    FLUSH,
    REHYDRATE,
    PAUSE,
    PURGE,
    REGISTER,
} from 'redux-persist';
import { createRootReducer } from './reducers';
import { syncSharedLanguage } from './sharedLanguage.ts';
import { appRouter } from '../routing';
import {
    setCodeCheckRequest,
    setCurrentEmail,
    setCurrentView,
    setEmailRequest,
    setLastVerifiedCode,
    setLoginRequest,
    setPasswordRequest,
    setRegistration,
    setLoginReason,
} from './slices/auth';
import {
    setActiveSegmentIndex,
    setCloneRequestState,
    setGetFilesRequestState,
    setGetProjectRequestState,
    setGetProjectsRequestState,
    setSaveProjectRequestState,
    setSaveTextFileRequestState,
    markProgramChanged,
    markProgramRevisionSaved,
    resetProgramRevisions,
    markTextFileChanged,
    markTextFileRevisionSaved,
    resetTextFileRevisions,
    setLoadTextFileRequestState,
    setActiveTextFile,
    setActiveImageFile,
    setTextFileContent,
    setPendingSegmentEditorCursor,
    setPreviousActiveSegmentIndex,
    setRedoEnabled,
    setSearch,
    setSearchInput,
    setSearchNoMatch,
    setSearchCurrentMatch,
    setUndoEnabled,
    setPdfUpdated,
    setActiveEditorLine,
    setSynctexEditorPosition,
    setPdfClickPosition,
    setPdfNavigationTarget,
    setEditorNavigationTarget,
    setHunks,
    setPendingHunkIds,
    setAgentPdfMarks,
    setAgentPdfMarksLoading,
} from './slices/ide';
import {
    clearLastProgram,
    setInstructionExpanded,
    setCompileAfterLoginRequest,
    setLanguage,
    setLastOpenedProjectUuid,
    setAgentMaxTokens,
    setAgentIterations,
    setAgentCompilationAllowed,
    setAgentPdfMarksHidden,
    setAgentRunMode,
    setCrossBorderConsentAcceptedLocally,
    setLastProgram,
    setGuestAgentHunks,
    setGuestAgentHistory,
    setAgentCheckpointMode,
} from './slices/persistence';
import {
    readAgentCheckpointBase,
    writeAgentCheckpointBase,
} from './agentCheckpointBases.ts';
import {
    appendChatMessage,
    applyChatHistoryRefresh,
    setChatCheckpointFromRequestId,
    setChatCheckpointBase,
    setChatHistorySyncing,
    setChatProjectBusy,
    setChatCheckpointAction,
    resetChat,
    setChatHistory,
    setChatHistoryRequestState,
    setChatInput,
    setChatVoice,
    setChatMessages,
    setChatRecentFiles,
    setChatRequestState,
} from './slices/chat';
import {
    setCompileError,
    setCompileResult,
    setCompileResultForSegment,
    setCompileResultSegmentsSize,
    setCurrentProgram,
    setFiles,
    setInputSegmentText,
    setProject,
    setReadOnly,
    setProjectMode,
    setPdfUri,
} from './slices/project';
import {
    CompileErrorResultList,
    CompileSuccessResult,
    LabkeeperFile,
    OutputSegment,
    Project,
    ProjectExportFormat,
    ProjectType,
    ProjectShort,
    ProjectTemplate,
} from '../../model/domain.ts';
import { downloadFile } from '../utils/downloadFile.ts';
import {
    setProjects,
    setTemplates,
    setTemplatesRequestState,
} from './slices/projects';
import {
    setBillingPaymentWidgetToken,
    setBillingPricing,
    setBillingPricingRequestState,
    setBillingPurchaseRequestState,
} from './slices/billing';
import {
    setCaptchaBypassToken,
    setEditModeForFilename,
    setEditModeForProjectTitle,
    setExpandProblemViewer,
    setFilesToDelete,
    setIsCompiling,
    setExportingProject,
    setIsFileDraggedToFileManager,
    setShoFileManager,
    setShowPrivacyPolicyAcceptanceModal,
    setShowCrossBorderConsentModal,
    setShowSearch,
    setTourVisibility,
    setCurrentFolderPath,
    setEphemeralFolders,
    addEphemeralFolder,
    setMobileView,
    setViewerTab,
} from './slices/settings';
import { setUser } from './slices/user';
import { setScrollEditorToBottom } from './slices/callback';
import { getSegmentsViewportAnchor } from '../pages/project/editor/ide/segments/ideSegmentEditorView.ts';
import { dictionary } from '../../viewModel/dictionaries';
import { toast, TypeOptions } from 'react-toastify';
import {
    CloneRequestState,
    BillingPricingRequestState,
    BillingPurchaseRequestState,
    GetFilesRequestState,
    GetProjectRequestState,
    GetProjectsRequestState,
    SaveProjectRequestState,
    SearchCurrentMatch,
    SetLocationOptions,
    TemplatesRequestState,
    ToastPlacement,
    ViewModelRepository,
} from '../../viewModel/repository';

export const store = configureStore({
    reducer: createRootReducer(),
    middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware({
            serializableCheck: {
                ignoredActions: [
                    FLUSH,
                    REHYDRATE,
                    PAUSE,
                    PERSIST,
                    PURGE,
                    REGISTER,
                ],
            },
        }),
    // devTools: process.env.NODE_ENV !== 'production',
});

setupListeners(store.dispatch);

// GH-175: язык редактора и сайта один, сверяем его, когда срез восстановлен
export const persist = persistStore(store, null, () =>
    syncSharedLanguage(store)
);

export type StorageState = ReturnType<ReturnType<typeof createRootReducer>>;

export type AppDispatch = typeof store.dispatch;

export type AppThunk<R = void> = ThunkAction<
    R | Promise<R>,
    StorageState,
    unknown,
    AnyAction
>;

export const createViewModelStateFromStore = (
    store: EnhancedStore
): ViewModelRepository => {
    return {
        location: () => appRouter.state.location.pathname,
        authViewModelRepository: {
            codeCheckRequest: () => store.getState().auth.codeCheckRequest,
            currentEmail: () => store.getState().auth.currentEmail,
            currentView: () => store.getState().auth.currentView,
            emailRequest: () => store.getState().auth.emailRequest,
            lastVerifiedCode: () => store.getState().auth.lastVerifiedCode,
            passwordSetRequest: () => store.getState().auth.passwordSetRequest,
            loginRequest: () => store.getState().auth.loginRequest,
            isRegistration: () => store.getState().auth.isRegistration,

            setCurrentEmail: (email) => store.dispatch(setCurrentEmail(email)),
            setPasswordRequest: (password) =>
                store.dispatch(setPasswordRequest(password)),
            setLoginRequest: (request) =>
                store.dispatch(setLoginRequest(request)),
            setEmailRequest: (request) =>
                store.dispatch(setEmailRequest(request)),
            setLastVerifiedCode: (code) =>
                store.dispatch(setLastVerifiedCode(code)),
            setCodeCheckRequest: (request) =>
                store.dispatch(setCodeCheckRequest(request)),
            setCurrentView: (view) => store.dispatch(setCurrentView(view)),
            setIsRegistration: (v) => store.dispatch(setRegistration(v)),
            loginReason: () => store.getState().auth.loginReason,
            setLoginReason: (reason) => store.dispatch(setLoginReason(reason)),
        },
        ideViewModelRepository: {
            activeSegmentIndex: () => store.getState().ide.activeSegmentIndex,
            search: () => store.getState().ide.search,
            searchInput: () => store.getState().ide.searchInput,
            searchNoMatch: () => store.getState().ide.searchNoMatch,
            searchCurrentMatch: () => store.getState().ide.searchCurrentMatch,
            segmentsViewportAnchor: () => getSegmentsViewportAnchor(),
            previousActiveSegmentIndex: () =>
                store.getState().ide.previousActiveSegmentIndex,
            pendingSegmentEditorCursor: () =>
                store.getState().ide.pendingSegmentEditorCursor,
            redoEnabled: () => store.getState().ide.redoEnabled,
            undoEnabled: () => store.getState().ide.undoEnabled,
            cloneRequestState: () => store.getState().ide.cloneRequestState,
            getProjectRequestState: () =>
                store.getState().ide.getProjectRequestState,
            getFilesRequestState: () =>
                store.getState().ide.getFilesRequestState,
            getProjectsRequestState: () =>
                store.getState().ide.getProjectsRequestState,
            saveProjectRequestState: () =>
                store.getState().ide.saveProjectRequestState,
            saveTextFileRequestState: () =>
                store.getState().ide.saveTextFileRequestState,
            programChangeRevision: () =>
                store.getState().ide.programChangeRevision,
            savedProgramRevision: () =>
                store.getState().ide.savedProgramRevision,
            textFileChangeRevision: () =>
                store.getState().ide.textFileChangeRevision,
            savedTextFileRevision: () =>
                store.getState().ide.savedTextFileRevision,
            loadTextFileRequestState: () =>
                store.getState().ide.loadTextFileRequestState,
            activeTextFile: () => store.getState().ide.activeTextFile,
            activeImageFile: () => store.getState().ide.activeImageFile,
            textFileContent: () => store.getState().ide.textFileContent,
            pdfUpdated: () => store.getState().ide.pdfUpdated,
            activeEditorLine: () => store.getState().ide.activeEditorLine,
            synctexEditorPosition: () =>
                store.getState().ide.synctexEditorPosition,
            pdfClickPosition: () => store.getState().ide.pdfClickPosition,
            pdfNavigationTarget: () => store.getState().ide.pdfNavigationTarget,
            editorNavigationTarget: () =>
                store.getState().ide.editorNavigationTarget,
            hunks: () => store.getState().ide.hunks,
            pendingHunkIds: () => store.getState().ide.pendingHunkIds,
            agentPdfMarks: () => store.getState().ide.agentPdfMarks,
            agentPdfMarksLoading: () =>
                store.getState().ide.agentPdfMarksLoading,

            setPdfUpdated: (v) => store.dispatch(setPdfUpdated(v)),
            setCloneRequestState: (v: CloneRequestState) =>
                store.dispatch(setCloneRequestState(v)),
            setGetProjectRequestState: (v: GetProjectRequestState) =>
                store.dispatch(setGetProjectRequestState(v)),
            setGetFilesRequestState: (v: GetFilesRequestState) =>
                store.dispatch(setGetFilesRequestState(v)),
            setGetProjectsRequestState: (v: GetProjectsRequestState) =>
                store.dispatch(setGetProjectsRequestState(v)),
            setSaveProjectRequestState: (v: SaveProjectRequestState) =>
                store.dispatch(setSaveProjectRequestState(v)),
            setSaveTextFileRequestState: (v: SaveProjectRequestState) =>
                store.dispatch(setSaveTextFileRequestState(v)),
            markProgramChanged: () => store.dispatch(markProgramChanged()),
            markProgramRevisionSaved: (revision: number) =>
                store.dispatch(markProgramRevisionSaved(revision)),
            resetProgramRevisions: () =>
                store.dispatch(resetProgramRevisions()),
            markTextFileChanged: () => store.dispatch(markTextFileChanged()),
            markTextFileRevisionSaved: (revision: number) =>
                store.dispatch(markTextFileRevisionSaved(revision)),
            resetTextFileRevisions: () =>
                store.dispatch(resetTextFileRevisions()),
            setLoadTextFileRequestState: (v: SaveProjectRequestState) =>
                store.dispatch(setLoadTextFileRequestState(v)),
            setActiveTextFile: (fileName: string | null) =>
                store.dispatch(setActiveTextFile(fileName)),
            setActiveImageFile: (fileName: string | null) =>
                store.dispatch(setActiveImageFile(fileName)),
            setTextFileContent: (content: string) =>
                store.dispatch(setTextFileContent(content)),
            setUndoEnabled: (v: boolean) => store.dispatch(setUndoEnabled(v)),
            setRedoEnabled: (v: boolean) => store.dispatch(setRedoEnabled(v)),
            setSearch: (search?: string) => store.dispatch(setSearch(search)),
            setSearchInput: (text: string) =>
                store.dispatch(setSearchInput(text)),
            setSearchNoMatch: (noMatch: boolean) =>
                store.dispatch(setSearchNoMatch(noMatch)),
            setSearchCurrentMatch: (match: SearchCurrentMatch | null) =>
                store.dispatch(setSearchCurrentMatch(match)),
            setActiveSegmentIndex: (index: number) =>
                store.dispatch(setActiveSegmentIndex(index)),
            setPreviousActiveSegmentIndex: (index: number) =>
                store.dispatch(setPreviousActiveSegmentIndex(index)),
            setPendingSegmentEditorCursor: (value) =>
                store.dispatch(setPendingSegmentEditorCursor(value)),
            setActiveEditorLine: (line) =>
                store.dispatch(setActiveEditorLine(line)),
            setSynctexEditorPosition: (position) =>
                store.dispatch(setSynctexEditorPosition(position)),
            setPdfClickPosition: (position) =>
                store.dispatch(setPdfClickPosition(position)),
            setPdfNavigationTarget: (target) =>
                store.dispatch(setPdfNavigationTarget(target)),
            setEditorNavigationTarget: (target) =>
                store.dispatch(setEditorNavigationTarget(target)),
            setHunks: (hunks) => store.dispatch(setHunks(hunks)),
            setPendingHunkIds: (ids) => store.dispatch(setPendingHunkIds(ids)),
            setAgentPdfMarks: (marks) =>
                store.dispatch(setAgentPdfMarks(marks)),
            setAgentPdfMarksLoading: (loading) =>
                store.dispatch(setAgentPdfMarksLoading(loading)),
        },
        chatViewModelRepository: {
            messages: () => store.getState().chat.messages,
            requestState: () => store.getState().chat.requestState,
            input: () => store.getState().chat.input,
            historyRequestState: () =>
                store.getState().chat.historyRequestState,
            history: () => store.getState().chat.history,
            recentFiles: () => store.getState().chat.recentFiles,

            appendMessage: (message) =>
                store.dispatch(appendChatMessage(message)),
            setMessages: (messages) =>
                store.dispatch(setChatMessages(messages)),
            setRequestState: (state) =>
                store.dispatch(setChatRequestState(state)),
            setInput: (input) => store.dispatch(setChatInput(input)),
            voice: () => store.getState().chat.voice,
            setVoice: (voice) => store.dispatch(setChatVoice(voice)),
            setHistoryRequestState: (state) =>
                store.dispatch(setChatHistoryRequestState(state)),
            setHistory: (history) => store.dispatch(setChatHistory(history)),
            setRecentFiles: (names) =>
                store.dispatch(setChatRecentFiles(names)),
            entryIdByRequestId: () => store.getState().chat.entryIdByRequestId,
            checkpointFromRequestId: () =>
                store.getState().chat.checkpointFromRequestId,
            applyHistoryRefresh: (history, links) =>
                store.dispatch(applyChatHistoryRefresh({ history, links })),
            setCheckpointFromRequestId: (id) =>
                store.dispatch(setChatCheckpointFromRequestId(id)),
            checkpointBase: () =>
                store.getState().chat.checkpointBase ?? undefined,
            setCheckpointBase: (base) =>
                store.dispatch(setChatCheckpointBase(base ?? null)),
            historySyncing: () => store.getState().chat.historySyncing,
            setHistorySyncing: (value) =>
                store.dispatch(setChatHistorySyncing(value)),
            projectBusy: () => store.getState().chat.projectBusy,
            setProjectBusy: (value) =>
                store.dispatch(setChatProjectBusy(value)),
            checkpointAction: () => store.getState().chat.checkpointAction,
            setCheckpointAction: (action) =>
                store.dispatch(setChatCheckpointAction(action)),
            reset: () => store.dispatch(resetChat()),
        },
        persistenceViewModelRepository: {
            compileAfterLoginRequest: () =>
                store.getState().persistence.compileAfterLoginRequest,
            setCompileAfterLoginRequest: (request) =>
                store.dispatch(setCompileAfterLoginRequest(request)),
            instructionExpanded: () =>
                store.getState().persistence.instructionExpanded,
            language: () => store.getState().persistence.language,
            lastProgram: () => store.getState().persistence.lastProgram,
            lastOpenedProjectUuid: () =>
                store.getState().persistence.lastOpenedProjectUuid,
            agentMaxTokens: () => store.getState().persistence.agentMaxTokens,
            agentIterations: () => store.getState().persistence.agentIterations,
            agentCompilationAllowed: () =>
                store.getState().persistence.agentCompilationAllowed,
            agentPdfMarksHidden: () =>
                store.getState().persistence.agentPdfMarksHidden,
            agentRunMode: () => store.getState().persistence.agentRunMode,
            agentCheckpointMode: () =>
                store.getState().persistence.agentCheckpointMode,
            agentCheckpointBase: (projectId) =>
                readAgentCheckpointBase(projectId),
            setAgentCheckpointMode: (value) =>
                store.dispatch(setAgentCheckpointMode(value)),
            setAgentCheckpointBase: (projectId, base) =>
                writeAgentCheckpointBase(projectId, base),
            crossBorderConsentAcceptedLocally: () =>
                store.getState().persistence.crossBorderConsentAcceptedLocally,

            setCrossBorderConsentAcceptedLocally: (value) =>
                store.dispatch(setCrossBorderConsentAcceptedLocally(value)),
            setAgentMaxTokens: (value) =>
                store.dispatch(setAgentMaxTokens(value)),
            setAgentIterations: (value) =>
                store.dispatch(setAgentIterations(value)),
            setAgentCompilationAllowed: (value) =>
                store.dispatch(setAgentCompilationAllowed(value)),
            setAgentPdfMarksHidden: (value) =>
                store.dispatch(setAgentPdfMarksHidden(value)),
            setAgentRunMode: (value) => store.dispatch(setAgentRunMode(value)),
            setLastOpenedProjectUuid: (uuid) =>
                store.dispatch(setLastOpenedProjectUuid(uuid)),
            setInstructionExpanded: (instructionExpanded) =>
                store.dispatch(setInstructionExpanded(instructionExpanded)),
            setLanguage: (language) => store.dispatch(setLanguage(language)),
            setLastProgram: (lastProgram) =>
                store.dispatch(setLastProgram(lastProgram)),
            clearLastProgram: () => store.dispatch(clearLastProgram()),
            guestAgentHunks: () => store.getState().persistence.guestAgentHunks,
            guestAgentHistory: () =>
                store.getState().persistence.guestAgentHistory,
            setGuestAgentHunks: (hunks) =>
                store.dispatch(setGuestAgentHunks(hunks)),
            setGuestAgentHistory: (history) =>
                store.dispatch(setGuestAgentHistory(history)),
        },
        projectViewModelRepository: {
            compileErrorResult: () =>
                store.getState().project.compileErrorResult,
            compileSuccessResult: () =>
                store.getState().project.compileSuccessResult,
            project: () => store.getState().project.project,
            projectIsReadonly: () => store.getState().project.projectIsReadonly,
            currentProgram: () => store.getState().project.currentProgram,
            files: () => store.getState().project.files,
            mode: () => store.getState().project.mode,
            pdfUri: () => store.getState().project.pdfUri,

            setInputSegmentText: (index, text) =>
                store.dispatch(setInputSegmentText({ index, text })),
            setCompileResultSegmentsSize: (size: number) =>
                store.dispatch(setCompileResultSegmentsSize(size)),
            setCompileResultForSegment: (
                index: number,
                segment: OutputSegment
            ) =>
                store.dispatch(
                    setCompileResultForSegment({
                        segment: segment,
                        index: index,
                    })
                ),
            setReadOnly: (value: boolean) => store.dispatch(setReadOnly(value)),
            setProject: (project?: Project) =>
                store.dispatch(setProject(project)),
            setCompileResult: (compileResult: CompileSuccessResult) =>
                store.dispatch(setCompileResult(compileResult)),
            setCompileErrorResult: (
                compileErrorResultList: CompileErrorResultList
            ) => store.dispatch(setCompileError(compileErrorResultList)),
            setFiles: (files: LabkeeperFile[]) =>
                store.dispatch(setFiles(files)),
            setCurrentProgram: (program) =>
                store.dispatch(setCurrentProgram(program)),
            setProjectType: (mode: ProjectType) =>
                store.dispatch(setProjectMode(mode)),
            setPdfUri: (uri?: string) => store.dispatch(setPdfUri(uri)),
        },
        projectsViewModelRepository: {
            projects: () => store.getState().projects.projects,

            setProjects: (projects: ProjectShort[]) =>
                store.dispatch(setProjects(projects)),
            templates: () => store.getState().projects.templates,
            setTemplates: (templates: ProjectTemplate[]) =>
                store.dispatch(setTemplates(templates)),
            templatesRequestState: () =>
                store.getState().projects.templatesRequestState,
            setTemplatesRequestState: (state: TemplatesRequestState) =>
                store.dispatch(setTemplatesRequestState(state)),
        },
        billingViewModelRepository: {
            paymentWidgetToken: () =>
                store.getState().billing.paymentWidgetToken,
            purchaseRequestState: () =>
                store.getState().billing.purchaseRequestState,
            pricing: () => store.getState().billing.pricing,
            pricingRequestState: () =>
                store.getState().billing.pricingRequestState,

            setPaymentWidgetToken: (token: string | undefined) =>
                store.dispatch(setBillingPaymentWidgetToken(token)),
            setPurchaseRequestState: (state: BillingPurchaseRequestState) =>
                store.dispatch(setBillingPurchaseRequestState(state)),
            setPricing: (pricing) => store.dispatch(setBillingPricing(pricing)),
            setPricingRequestState: (state: BillingPricingRequestState) =>
                store.dispatch(setBillingPricingRequestState(state)),
        },
        settingsViewModelRepository: {
            isAutocompleteLoading: () => store.getState().settings.isCompiling,
            exportingProject: () => store.getState().settings.exportingProject,
            editModeForFilename: () =>
                store.getState().settings.editModeForFilename,
            editModeForProjectTitle: () =>
                store.getState().settings.editModeForProjectTitle,
            expandProblemViewer: () =>
                store.getState().settings.expandProblemViewer,
            isFileDraggedToManager: () =>
                store.getState().settings.isFileDraggedToManager,
            showFileManager: () => store.getState().settings.showFileManager,
            showSearch: () => store.getState().settings.showSearch,
            showShareModal: () => store.getState().settings.showShareModal,
            showTour: () => store.getState().settings.showTour,
            filesToDelete: () => store.getState().settings.filesToDelete,
            captchaBypassToken: () =>
                store.getState().settings.captchaBypassToken,
            currentFolderPath: () =>
                store.getState().settings.currentFolderPath,
            ephemeralFolders: () => store.getState().settings.ephemeralFolders,

            setShowPrivacyPolicyAcceptanceModal: (v) =>
                store.dispatch(setShowPrivacyPolicyAcceptanceModal(v)),
            setShowCrossBorderConsentModal: (v) =>
                store.dispatch(setShowCrossBorderConsentModal(v)),
            setCaptchaBypassToken: (token) =>
                store.dispatch(setCaptchaBypassToken(token)),
            setShowSearch: (show: boolean) =>
                store.dispatch(setShowSearch(show)),
            setShowFileManager: (show: boolean) =>
                store.dispatch(setShoFileManager(show)),
            setExpandProblemViewer: (expand: boolean) =>
                store.dispatch(setExpandProblemViewer(expand)),
            setTourVisibility: (visible: boolean) =>
                store.dispatch(setTourVisibility(visible)),
            setEditModeForFilename: (edit: boolean) =>
                store.dispatch(setEditModeForFilename(edit)),
            setEditModeForProjectTitle: (edit: boolean) =>
                store.dispatch(setEditModeForProjectTitle(edit)),
            setIsCompiling: (value: boolean) =>
                store.dispatch(setIsCompiling(value)),
            setExportingProject: (format: ProjectExportFormat | null) =>
                store.dispatch(setExportingProject(format)),
            setIsFileDraggedToFileManager: (edit: boolean) =>
                store.dispatch(setIsFileDraggedToFileManager(edit)),
            setFilesToDelete: (
                files: LabkeeperFile[],
                reason = 'unused_links'
            ) => store.dispatch(setFilesToDelete({ files, reason })),
            setCurrentFolderPath: (path: string) =>
                store.dispatch(setCurrentFolderPath(path)),
            setEphemeralFolders: (folders: string[]) =>
                store.dispatch(setEphemeralFolders(folders)),
            addEphemeralFolder: (folder: string) =>
                store.dispatch(addEphemeralFolder(folder)),
            setMobileView: (view) => store.dispatch(setMobileView(view)),
            viewerTab: () => store.getState().settings.viewerTab,
            setViewerTab: (tab) => store.dispatch(setViewerTab(tab)),
        },
        userViewModelRepository: {
            email: () => store.getState().user.email,
            id: () => store.getState().user.id,
            isAuthenticated: () => store.getState().user.isAuthenticated,
            tokenBalance: () => store.getState().user.tokenBalance,
            crossBorderDataTransferPolicyAccepted: () =>
                store.getState().user.crossBorderDataTransferPolicyAccepted,

            setUserInfo: (userInfo) => store.dispatch(setUser(userInfo)),
        },

        setLocation: (url: string, options?: SetLocationOptions) =>
            appRouter.navigate(url, { replace: options?.replace }),
        // язык восстанавливается из хранилища и меняется уже после создания репозитория
        get dictionary() {
            return dictionary[store.getState().persistence.language];
        },
        toast: (
            message: string,
            type: TypeOptions,
            options?: ToastPlacement
        ) => {
            // одинаковый id не даёт второй копии, пока первая на экране
            toast(message, { type, toastId: options?.id });
        },
        downloadFile,
        scrollEditorToBottom: () =>
            store.dispatch(setScrollEditorToBottom(true)),
    };
};
