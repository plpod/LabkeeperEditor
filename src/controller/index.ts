import { AgentCheckpointMode } from '../viewModel/utils/agentCheckpoint.ts';
import type { LatexHint } from '../viewModel/utils/latexHints.ts';
import { createAsyncThunk } from '@reduxjs/toolkit';
import {
    CompileErrorResult,
    OpenParams,
    LatexCompiler,
    ProgramRoundStrategy,
    ProjectExportFormat,
    ProjectTag,
    ProjectType,
    SegmentType,
} from '../model/domain.ts';
import { HeaderHelpItem } from '../model/help';
import type { Language } from '../viewModel/dictionaries';
import * as Sentry from '@sentry/react';
import { Events, ObserverService } from '../model/service/ObserverService.ts';
import { AuthService } from '../viewModel/operation/AuthService.ts';
import {
    FileManagerService,
    FileUploadMethod,
} from '../viewModel/operation/FileManagerService.ts';
import { TextFileEditorService } from '../viewModel/operation/TextFileEditorService.ts';
import { ProgramEditorService } from '../viewModel/operation/ProgramEditorService.ts';
import { ProjectPageService } from '../viewModel/operation/ProjectPageService.ts';
import {
    NewProjectRequest,
    TagSaveRequest,
    ProjectsPageService,
} from '../viewModel/operation/ProjectsPageService.ts';
import { StartupService } from '../viewModel/operation/StartupService.ts';
import {
    PurchaseConsent,
    TokenPageService,
} from '../viewModel/operation/TokenPageService.ts';
import { HunkService } from '../viewModel/operation/HunkService.ts';
import { AgentChatService } from '../viewModel/operation/AgentChatService.ts';
import { AgentFilesService } from '../viewModel/operation/AgentFilesService.ts';
import { VoiceInputService } from '../viewModel/operation/VoiceInputService.ts';
import { AgentPdfMarksService } from '../viewModel/operation/AgentPdfMarksService.ts';
import { logBreadcrumb } from '../viewModel/utils/logBreadcrumb.ts';
import { trackEvent } from '../viewModel/utils/observerContext.ts';

export class Controller {
    authService: AuthService;
    fileManagerService: FileManagerService;
    textFileEditorService: TextFileEditorService;
    programEditorService: ProgramEditorService;
    projectPageService: ProjectPageService;
    projectsPageService: ProjectsPageService;
    tokenPageService: TokenPageService;
    startupService: StartupService;
    observerService: ObserverService;
    hunkService: HunkService;
    agentChatService: AgentChatService;
    agentFilesService: AgentFilesService;
    voiceInputService: VoiceInputService;
    agentPdfMarksService: AgentPdfMarksService;

    constructor(
        authService: AuthService,
        fileManagerService: FileManagerService,
        textFileEditorService: TextFileEditorService,
        programEditorService: ProgramEditorService,
        projectPageService: ProjectPageService,
        projectsPageService: ProjectsPageService,
        tokenPageService: TokenPageService,
        startupService: StartupService,
        observerService: ObserverService,
        hunkService: HunkService,
        agentChatService: AgentChatService,
        agentFilesService: AgentFilesService,
        voiceInputService: VoiceInputService,
        agentPdfMarksService: AgentPdfMarksService
    ) {
        this.observerService = observerService;
        this.authService = authService;
        this.fileManagerService = fileManagerService;
        this.textFileEditorService = textFileEditorService;
        this.programEditorService = programEditorService;
        this.projectPageService = projectPageService;
        this.projectsPageService = projectsPageService;
        this.tokenPageService = tokenPageService;
        this.startupService = startupService;
        this.hunkService = hunkService;
        this.agentChatService = agentChatService;
        this.agentFilesService = agentFilesService;
        this.voiceInputService = voiceInputService;
        this.agentPdfMarksService = agentPdfMarksService;
    }

    onAgentPdfMarksRequest = createAsyncThunk(
        'onAgentPdfMarksRequest',
        async () => {
            await this.wrapper('onAgentPdfMarksRequest', () =>
                this.agentPdfMarksService.refresh()
            );
        }
    );

    onAgentPdfMarksHiddenChangedRequest = createAsyncThunk(
        'onAgentPdfMarksHiddenChangedRequest',
        async ({ value }: { value: boolean }) => {
            await this.wrapper('onAgentPdfMarksHiddenChangedRequest', () =>
                this.agentPdfMarksService.setHidden(value)
            );
        }
    );

    onAgentPdfMarkClickedRequest = createAsyncThunk(
        'onAgentPdfMarkClickedRequest',
        async ({ hunkId }: { hunkId: string }) => {
            await this.wrapper('onAgentPdfMarkClickedRequest', () =>
                this.agentPdfMarksService.openChange(hunkId)
            );
        }
    );

    onFormLoginClickedRequest = createAsyncThunk(
        'onFormLoginClicked',
        async ({
            userName,
            password,
            captcha,
        }: {
            userName: string;
            password: string;
            captcha?: string;
        }) => {
            await this.wrapper('onFormLoginClicked', () =>
                this.authService.onFormLoginClicked(userName, password, captcha)
            );
        }
    );

    onLanguageSelectedRequest = createAsyncThunk(
        'onLanguageSelected',
        async (language: Language) => {
            await this.wrapper('onLanguageSelected', () =>
                this.startupService.onLanguageSelected(language)
            );
        }
    );

    onQrPageEnterRequest = createAsyncThunk(
        'onQrPageEnter',
        async ({ version }: { version: string }) => {
            await this.wrapper('onQrPageEnter', () =>
                this.startupService.onQrPageEnter(version)
            );
        }
    );

    onProgramSaveTimeoutRequest = createAsyncThunk(
        'onProgramSaveTimeout',
        async () => {
            await this.wrapper('onProgramSaveTimeout', () =>
                this.programEditorService.onProgramSaveTimeout()
            );
        }
    );

    onAppEnterWithOauthCodeRequest = createAsyncThunk(
        'onAppEnterWithOauthCode',
        async ({ code, state }: { code: string; state: string }) => {
            await this.wrapper('onAppEnterWithOauthCode', () =>
                this.startupService.onAppEnterWithOauthCode(code, state)
            );
        }
    );

    onLogoutButtonClickedRequest = createAsyncThunk(
        'onLogoutButtonClicked',
        async () => {
            await this.wrapper('onLogoutButtonClicked', () =>
                this.authService.onLogoutButtonClicked()
            );
        }
    );

    onAuthButtonClickedRequest = createAsyncThunk(
        'onAuthButtonClicked',
        async (source?: string) => {
            await this.wrapper('onAuthButtonClicked', () =>
                this.authService.onAuthButtonClicked(source)
            );
        }
    );

    trackUiEvent = (
        event: string,
        properties?: Record<string, unknown>
    ): void => {
        trackEvent(
            this.observerService,
            this.projectPageService.repository,
            event,
            properties
        );
    };

    onBillingPurchaseCreateRequest = createAsyncThunk(
        'onBillingPurchaseCreate',
        async ({ tokenPriceId }: { tokenPriceId: string }) =>
            this.tokenPageService.onBillingPurchaseCreate(tokenPriceId)
    );

    onPurchaseModalClosedRequest = createAsyncThunk(
        'onPurchaseModalClosed',
        async ({
            tokenPriceId,
            checked,
        }: {
            tokenPriceId: string;
            checked: PurchaseConsent[];
        }) => this.tokenPageService.onPurchaseModalClosed(tokenPriceId, checked)
    );

    onBillingPurchaseFlowResetRequest = createAsyncThunk(
        'onBillingPurchaseFlowReset',
        async () => this.tokenPageService.resetBillingPurchaseFlow()
    );

    onPaymentStatusChangedRequest = createAsyncThunk(
        'onPaymentStatusChanged',
        async () => this.tokenPageService.onPaymentStatusChanged()
    );

    onPaymentWidgetFailedRequest = createAsyncThunk(
        'onPaymentWidgetFailed',
        async () => this.tokenPageService.onPaymentWidgetFailed()
    );

    onAuthClosedRequest = createAsyncThunk(
        'onAuthClosed',
        async (interrupted?: boolean) => {
            await this.wrapper('onAuthClosed', () =>
                this.authService.onAuthClosed(interrupted ?? false)
            );
        }
    );

    onRegistrationButtonClickedRequest = createAsyncThunk(
        'onRegistrationButtonClicked',
        async () => {
            await this.wrapper('onRegistrationButtonClicked', () =>
                this.authService.onRegistrationButtonClicked()
            );
        }
    );

    onForgotPasswordButtonClickedRequest = createAsyncThunk(
        'onForgotPasswordButtonClicked',
        async () => {
            await this.wrapper('onForgotPasswordButtonClicked', () =>
                this.authService.onForgotPasswordButtonClicked()
            );
        }
    );

    onEmailSendButtonClickedRequest = createAsyncThunk(
        'onEmailSendButtonClicked',
        async ({ email, captcha }: { email: string; captcha?: string }) => {
            await this.wrapper('onEmailSendButtonClicked', () =>
                this.authService.onEmailSendButtonClicked(email, captcha)
            );
        }
    );

    onSendPasswordButtonClickedRequest = createAsyncThunk(
        'onSendPasswordButtonClicked',
        async ({ password }: { password: string }) => {
            await this.wrapper('onSendPasswordButtonClicked', () =>
                this.authService.onSendPasswordButtonClicked(password)
            );
        }
    );

    onSendCodeButtonClickedRequest = createAsyncThunk(
        'onSendCodeButtonClicked',
        async ({ code }: { code: string }) => {
            await this.wrapper('onSendCodeButtonClicked', () =>
                this.authService.onSendCodeButtonClicked(code)
            );
        }
    );

    onAppEnterRequest = createAsyncThunk(
        'onAppEnter',
        async ({
            captcha,
            open,
            example,
        }: {
            captcha?: string;
            open?: OpenParams;
            example?: string;
        }) => {
            await this.wrapper('onAppEnter', () =>
                this.startupService.onAppStartup(captcha, open, {
                    example,
                })
            );
        }
    );

    onOpenEditorAfterSpaNavigationRequest = createAsyncThunk(
        'onOpenEditorAfterSpaNavigation',
        async () => {
            await this.wrapper('onOpenEditorAfterSpaNavigation', () => {
                void this.startupService.openEditorAfterSpaNavigation();
            });
        }
    );

    onPrintButtonPressedRequest = createAsyncThunk(
        'onPrintButtonPressedRequest',
        async (method?: 'print' | 'download') => {
            await this.wrapper('onPrintButtonPressedRequest', () =>
                this.projectPageService.onPrintButtonPressed(method ?? 'print')
            );
        }
    );

    onProjectPageEscButtonClickedRequest = createAsyncThunk(
        'onProjectPageEscButtonClicked',
        async () => {
            await this.wrapper('onProjectPageEscButtonClicked', () =>
                this.projectPageService.onProjectPageEscButtonPressed()
            );
        }
    );

    onUndefinedError = () => {
        this.observerService.onEvent(Events.FRONTEND_ERROR, {
            source: 'boundary',
        });
    };

    onRunButtonPressedRequest = createAsyncThunk(
        'onRunButtonPressed',
        async (trigger?: 'button' | 'hotkey') => {
            await this.wrapper('onRunButtonPressed', () =>
                this.projectPageService.onRunButtonClicked(trigger ?? 'button')
            );
        }
    );

    onExportProjectRequest = createAsyncThunk(
        'onExportProject',
        async (format: ProjectExportFormat) => {
            await this.wrapper('onExportProject', () =>
                this.projectPageService.onExportProject(format)
            );
        }
    );

    onPrivacyPolicyAcceptedRequest = createAsyncThunk(
        'onPrivacyPolicyAccepted',
        async () => {
            await this.wrapper('onPrivacyPolicyAccepted', () =>
                this.projectPageService.onPrivacyPolicyAccepted()
            );
        }
    );

    onHunkAcceptRequest = createAsyncThunk(
        'onHunkAccept',
        async ({ hunkIds }: { hunkIds: string[] }) => {
            await this.hunkService.acceptGroup(hunkIds);
        }
    );

    onHunkRevertRequest = createAsyncThunk(
        'onHunkRevert',
        async ({ hunkIds }: { hunkIds: string[] }) => {
            await this.hunkService.revertGroup(hunkIds);
        }
    );

    onHunkAcceptAllRequest = createAsyncThunk('onHunkAcceptAll', async () => {
        await this.hunkService.acceptAll();
    });

    onHunkRevertAllRequest = createAsyncThunk('onHunkRevertAll', async () => {
        await this.hunkService.revertAll();
    });

    segmentEditorChangeSegmentPositionRequest = createAsyncThunk(
        'segmentEditorChangeSegmentPositionRequest',
        async ({
            direction,
            segmentIndex,
        }: {
            direction: 'down' | 'up';
            segmentIndex: number;
        }) => {
            await this.wrapper(
                'segmentEditorChangeSegmentPositionRequest',
                () =>
                    this.programEditorService.segmentEditorChangeSegmentPosition(
                        direction,
                        segmentIndex
                    )
            );
        }
    );

    // GH-342: сегмент с кодом LaTeX становится LaTeX-сегментом
    onSegmentTypeChangeRequest = createAsyncThunk(
        'onSegmentTypeChangeRequest',
        async ({
            segmentIndex,
            type,
            source,
        }: {
            segmentIndex: number;
            type: SegmentType;
            source: string;
        }) => {
            await this.wrapper('onSegmentTypeChangeRequest', () =>
                this.programEditorService.onSegmentTypeChanged(
                    segmentIndex,
                    type,
                    source
                )
            );
        }
    );

    segmentEditorChangeSegmentVisibilityRequest = createAsyncThunk(
        'segmentEditorChangeSegmentVisibilityRequest',
        async ({
            visible,
            parameterName,
            segmentIndex,
        }: {
            visible: boolean;
            parameterName: string;
            segmentIndex: number;
        }) => {
            await this.wrapper(
                'segmentEditorChangeSegmentVisibilityRequest',
                () =>
                    this.programEditorService.segmentEditorChangeSegmentVisibility(
                        visible,
                        parameterName,
                        segmentIndex
                    )
            );
        }
    );

    deleteSegmentRequest = createAsyncThunk(
        'deleteSegmentRequest',
        async ({ segmentIndex }: { segmentIndex: number }) => {
            await this.wrapper('deleteSegmentRequest', () =>
                this.programEditorService.deleteSegment(segmentIndex)
            );
        }
    );

    onAddedFilesToSegmentEditorRequest = createAsyncThunk(
        'onAddedFilesToSegmentEditorRequest',
        async ({
            items,
            segmentIndex,
            cursorPosition,
        }: {
            items: DataTransferItemList;
            segmentIndex: number;
            cursorPosition: number;
        }) => {
            await this.wrapper('onAddedFilesToSegmentEditorRequest', () =>
                this.programEditorService.onAddedFilesToSegmentEditor(
                    items,
                    segmentIndex,
                    cursorPosition
                )
            );
        }
    );

    onSegmentAddedViaDividerRequest = createAsyncThunk(
        'onSegmentAdded',
        async ({
            segmentType,
            after,
            source,
        }: {
            segmentType: SegmentType;
            after: number;
            source?: string;
        }) => {
            await this.wrapper('onSegmentAdded', () =>
                this.programEditorService.onSegmentAddedViaDivider(
                    segmentType,
                    after,
                    source
                )
            );
        }
    );

    onAddLatexBoundarySegmentRequest = createAsyncThunk(
        'onAddLatexBoundarySegmentRequest',
        async ({
            text,
            placement,
        }: {
            text: string;
            placement: 'start' | 'end';
        }) => {
            await this.wrapper('onAddLatexBoundarySegmentRequest', () =>
                this.programEditorService.addLatexBoundarySegment(
                    text,
                    placement
                )
            );
        }
    );

    onIncludeTextFileInSegmentsRequest = createAsyncThunk(
        'onIncludeTextFileInSegmentsRequest',
        async ({ file }: { file: string }) => {
            await this.wrapper('onIncludeTextFileInSegmentsRequest', () =>
                this.programEditorService.includeTextFileInSegments(file)
            );
        }
    );

    onMoveTexDocumentToSegmentsRequest = createAsyncThunk(
        'onMoveTexDocumentToSegmentsRequest',
        async ({ file }: { file: string }) => {
            await this.wrapper('onMoveTexDocumentToSegmentsRequest', () =>
                this.programEditorService.moveTexDocumentToSegments(file)
            );
        }
    );

    onSyncEditorToPdfRequest = createAsyncThunk(
        'onSyncEditorToPdfRequest',
        async () => {
            await this.wrapper('onSyncEditorToPdfRequest', () =>
                this.programEditorService.onSyncEditorToPdf()
            );
        }
    );

    onSyncWithoutPdfRequest = createAsyncThunk(
        'onSyncWithoutPdfRequest',
        async (direction: 'toPdf' | 'toEditor') => {
            await this.wrapper('onSyncWithoutPdfRequest', () =>
                this.programEditorService.onSyncWithoutPdf(direction)
            );
        }
    );

    onSyncPdfToEditorRequest = createAsyncThunk(
        'onSyncPdfToEditorRequest',
        async () => {
            await this.wrapper('onSyncPdfToEditorRequest', () =>
                this.programEditorService.onSyncPdfToEditor()
            );
        }
    );

    onCompileErrorClickedRequest = createAsyncThunk(
        'onCompileErrorClickedRequest',
        async (error: CompileErrorResult) => {
            await this.wrapper('onCompileErrorClickedRequest', () =>
                this.programEditorService.onCompileErrorClicked(error)
            );
        }
    );

    onFocusSegmentRequest = createAsyncThunk(
        'onFocusSegmentRequest',
        async ({ segmentIndex }: { segmentIndex: number }) => {
            await this.wrapper('onFocusSegmentRequest', () =>
                this.programEditorService.onFocusSegment(segmentIndex)
            );
        }
    );

    onBlurSegmentRequest = createAsyncThunk(
        'onBlurSegmentRequest',
        async ({ segmentIndex }: { segmentIndex: number }) => {
            await this.wrapper('onBlurSegmentRequest', () =>
                this.programEditorService.onBlurSegment(segmentIndex)
            );
        }
    );

    onSegmentTextChangedRequest = createAsyncThunk(
        'onSegmentTextChanged',
        async ({
            segmentIndex,
            segmentText,
            cursorHead,
        }: {
            segmentIndex: number;
            segmentText: string;
            /** Позиция курсора в segmentText (для корректного undo после больших вставок). */
            cursorHead?: number;
        }) => {
            await this.wrapper('onSegmentTextChanged', () =>
                this.programEditorService.onSegmentTextEdited(
                    segmentIndex,
                    segmentText,
                    cursorHead
                )
            );
        }
    );

    onAddSegmentButtonClickedRequest = createAsyncThunk(
        'onAddSegmentButtonClickedRequest',
        async ({ type, source }: { type: SegmentType; source?: string }) => {
            await this.wrapper('onAddSegmentButtonClickedRequest', () =>
                this.programEditorService.onAddSegmentClicked(type, source)
            );
        }
    );

    onFolderButtonClickedRequest = createAsyncThunk(
        'onFolderButtonClickedRequest',
        async () => {
            await this.wrapper('onFolderButtonClickedRequest', () =>
                this.fileManagerService.onFolderButtonClicked()
            );
        }
    );

    onPrevVersionButtonClickedRequest = createAsyncThunk(
        'onPrevVersionButtonClickedRequest',
        async () => {
            await this.wrapper('onPrevVersionButtonClickedRequest', () =>
                this.programEditorService.onPrevVersionButtonClicked()
            );
        }
    );

    onNextVersionButtonClickedRequest = createAsyncThunk(
        'onNextVersionButtonClickedRequest',
        async () => {
            await this.wrapper('onNextVersionButtonClickedRequest', () =>
                this.programEditorService.onNextVersionButtonClicked()
            );
        }
    );

    onDeleteFilesConfirmRequest = createAsyncThunk(
        'onDeleteFilesConfirmRequest',
        async () => {
            await this.wrapper('onDeleteFilesConfirmRequest', () =>
                this.fileManagerService.onConfirmDeleteFiles()
            );
        }
    );

    onDeleteFilesCancelRequest = createAsyncThunk(
        'onDeleteFilesCancelRequest',
        async () => {
            await this.wrapper('onDeleteFilesCancelRequest', () =>
                this.fileManagerService.onCancelDeleteFiles()
            );
        }
    );

    onSearchIconPressRequest = createAsyncThunk(
        'onSearchIconPressRequest',
        async () => {
            await this.wrapper('onSearchIconPressRequest', () =>
                this.projectPageService.onSearchIconPress()
            );
        }
    );

    onSearchInputChangedRequest = createAsyncThunk(
        'onSearchInputChangedRequest',
        async ({ text }: { text: string }) => {
            await this.wrapper('onSearchInputChangedRequest', () =>
                this.projectPageService.onSearchInputChanged(text)
            );
        }
    );

    onSearchSubmitRequest = createAsyncThunk(
        'onSearchSubmitRequest',
        async () => {
            await this.wrapper('onSearchSubmitRequest', () =>
                this.projectPageService.onSearchSubmit()
            );
        }
    );

    onSearchPreviousRequest = createAsyncThunk(
        'onSearchPreviousRequest',
        async () => {
            await this.wrapper('onSearchPreviousRequest', () =>
                this.projectPageService.onSearchPrevious()
            );
        }
    );

    onOauthLoginRequest = createAsyncThunk('onOauthLoginRequest', async () => {
        await this.wrapper('onOauthLoginRequest', () =>
            this.authService.onOauthLogin()
        );
    });

    onRoundStrategySetRequest = createAsyncThunk(
        'onRoundStrategySetRequest',
        async ({ strategy }: { strategy: ProgramRoundStrategy }) => {
            await this.wrapper('onRoundStrategySetRequest', () =>
                this.programEditorService.onRoundStrategySet(strategy)
            );
        }
    );

    onLatexCompilerSetRequest = createAsyncThunk(
        'onLatexCompilerSetRequest',
        async ({ compiler }: { compiler: LatexCompiler }) => {
            await this.wrapper('onLatexCompilerSetRequest', () =>
                this.programEditorService.onLatexCompilerSet(compiler)
            );
        }
    );

    onHelpItemCreatedRequest = createAsyncThunk(
        'onHelpItemCreatedRequest',
        async ({ item }: { item: HeaderHelpItem }) => {
            await this.wrapper('onHelpItemCreatedRequest', () =>
                this.projectPageService.onHelpItemCreated(item)
            );
        }
    );

    onSwitchToXelatexRequest = createAsyncThunk(
        'onSwitchToXelatexRequest',
        async () => {
            await this.wrapper('onSwitchToXelatexRequest', () =>
                this.projectPageService.onSwitchToXelatexClicked()
            );
        }
    );

    onLatexHintFixRequest = createAsyncThunk(
        'onLatexHintFixRequest',
        async ({ hint, header }: { hint: LatexHint; header: string }) => {
            await this.wrapper('onLatexHintFixRequest', async () => {
                if (
                    hint.fix &&
                    (await this.programEditorService.applyLatexHintFix(
                        hint,
                        header
                    ))
                ) {
                    await this.projectPageService.onLatexHintFixApplied(
                        hint.kind,
                        hint.fix
                    );
                }
            });
        }
    );

    onSendErrorsToAgentRequest = createAsyncThunk(
        'onSendErrorsToAgent',
        async () => {
            await this.wrapper('onSendErrorsToAgent', async () =>
                this.agentChatService.onSendErrorsToAgent()
            );
        }
    );

    onExpandErrorsClickedRequest = createAsyncThunk(
        'onExpandErrorsClickedRequest',
        async () => {
            await this.wrapper('onExpandErrorsClickedRequest', () =>
                this.projectPageService.onExpandErrorsClicked()
            );
        }
    );

    onCrossButtonInFileManagerClickedRequest = createAsyncThunk(
        'onCrossButtonInFileManagerClickedRequest',
        async () => {
            await this.wrapper('onCrossButtonInFileManagerClickedRequest', () =>
                this.fileManagerService.onCrossButtonInFileManagerClicked()
            );
        }
    );

    onUploadFilesRequest = createAsyncThunk(
        'onUploadFilesRequest',
        async ({
            files,
            folderPrefix,
            method,
        }: {
            files: File[];
            folderPrefix?: string;
            method?: FileUploadMethod;
        }) => {
            await this.wrapper('onUploadFilesRequest', () =>
                this.fileManagerService.onUploadFiles(
                    files,
                    folderPrefix,
                    method
                )
            );
        }
    );

    onCurrentFolderPathChangedRequest = createAsyncThunk(
        'onCurrentFolderPathChangedRequest',
        async ({ path }: { path: string }) => {
            await this.wrapper('onCurrentFolderPathChangedRequest', () =>
                this.fileManagerService.onCurrentFolderPathChanged(path)
            );
        }
    );

    onCreateFolderRequest = createAsyncThunk(
        'onCreateFolderRequest',
        async ({ name, parentPath }: { name: string; parentPath: string }) => {
            await this.wrapper('onCreateFolderRequest', () =>
                this.fileManagerService.onCreateFolder(name, parentPath)
            );
        }
    );

    onCreateFileRequest = createAsyncThunk('onCreateFileRequest', async () => {
        await this.wrapper('onCreateFileRequest', () =>
            this.fileManagerService.onCreateFile()
        );
    });

    onSvarCreateFileRequest = createAsyncThunk(
        'onSvarCreateFileRequest',
        async (ev: {
            file: { name: string; type?: string; file?: File };
            parent: string;
            newId?: string;
        }) => {
            await this.wrapper('onSvarCreateFileRequest', () =>
                this.fileManagerService.onSvarCreateFile(ev)
            );
        }
    );

    onSvarDeleteFilesRequest = createAsyncThunk(
        'onSvarDeleteFilesRequest',
        async ({ ids }: { ids: string[] }) => {
            await this.wrapper('onSvarDeleteFilesRequest', () =>
                this.fileManagerService.onSvarDeleteFiles(ids)
            );
        }
    );

    onSvarRenameFileRequest = createAsyncThunk(
        'onSvarRenameFileRequest',
        async ({ id, name }: { id: string; name: string }) => {
            await this.wrapper('onSvarRenameFileRequest', () =>
                this.fileManagerService.onSvarRenameFile(id, name)
            );
        }
    );

    onSvarMoveFilesRequest = createAsyncThunk(
        'onSvarMoveFilesRequest',
        async ({ ids, target }: { ids: string[]; target: string }) => {
            await this.wrapper('onSvarMoveFilesRequest', () =>
                this.fileManagerService.onSvarMoveFiles(ids, target)
            );
        }
    );

    // TODO(3) onMoveFileRequest — thunk для internal tree drag.
    //   A) → onSvarMoveFiles (renameFileRequest × N).
    //   B) → onMoveFile → rpi.moveFileRequest (один запрос).

    onTextFileOpenedRequest = createAsyncThunk(
        'onTextFileOpenedRequest',
        async ({ fileName }: { fileName: string }) => {
            await this.wrapper('onTextFileOpenedRequest', () =>
                this.textFileEditorService.onTextFileOpened(fileName)
            );
        }
    );

    onTextFileContentChangedRequest = createAsyncThunk(
        'onTextFileContentChangedRequest',
        async ({ content }: { content: string }) => {
            await this.wrapper('onTextFileContentChangedRequest', () =>
                this.textFileEditorService.onTextFileContentChanged(content)
            );
        }
    );

    onTextFileEditorClosedRequest = createAsyncThunk(
        'onTextFileEditorClosedRequest',
        async () => {
            await this.wrapper('onTextFileEditorClosedRequest', () =>
                this.textFileEditorService.onTextFileEditorClosed()
            );
        }
    );

    onTextFileSaveTimeoutRequest = createAsyncThunk(
        'onTextFileSaveTimeoutRequest',
        async () => {
            await this.wrapper('onTextFileSaveTimeoutRequest', () =>
                this.textFileEditorService.onTextFileSaveTimeout()
            );
        }
    );

    onImageFileOpenedRequest = createAsyncThunk(
        'onImageFileOpenedRequest',
        async ({ fileName }: { fileName: string }) => {
            await this.wrapper('onImageFileOpenedRequest', () =>
                this.textFileEditorService.onImageFileOpened(fileName)
            );
        }
    );

    onImageFilePreviewClosedRequest = createAsyncThunk(
        'onImageFilePreviewClosedRequest',
        async () => {
            await this.wrapper('onImageFilePreviewClosedRequest', () =>
                this.textFileEditorService.onImageFilePreviewClosed()
            );
        }
    );

    onDeleteFileRequest = createAsyncThunk(
        'onDeleteFileRequest',
        async ({ fileName }: { fileName: string }) => {
            await this.wrapper('onDeleteFileRequest', () =>
                this.fileManagerService.onDeleteFile(fileName)
            );
        }
    );

    onFileNameChangedRequest = createAsyncThunk(
        'onFileNameChangedRequest',
        async ({ oldName, newName }: { oldName: string; newName: string }) => {
            await this.wrapper('onFileNameChangedRequest', () =>
                this.fileManagerService.onFileNameChanged(oldName, newName)
            );
        }
    );

    onRenameFolderRequest = createAsyncThunk(
        'onRenameFolderRequest',
        async ({ oldPath, newPath }: { oldPath: string; newPath: string }) => {
            await this.wrapper('onRenameFolderRequest', () =>
                this.fileManagerService.onRenameFolder(oldPath, newPath)
            );
        }
    );

    onDeleteFolderRequest = createAsyncThunk(
        'onDeleteFolderRequest',
        async ({ path }: { path: string }) => {
            await this.wrapper('onDeleteFolderRequest', () =>
                this.fileManagerService.onDeleteFolder(path)
            );
        }
    );

    onFileRenameButtonClickedRequest = createAsyncThunk(
        'onFileRenameButtonClickedRequest',
        async () => {
            await this.wrapper('onFileRenameButtonClickedRequest', () =>
                this.fileManagerService.onFileRenameButtonClicked()
            );
        }
    );

    onRowClickedInProjectsListRequest = createAsyncThunk(
        'onRowClickedInProjectsListRequest',
        async ({ projectId }: { projectId: string }) => {
            await this.wrapper('onRowClickedInProjectsListRequest', () =>
                this.projectsPageService.onRowClickedInProjectsList(projectId)
            );
        }
    );

    onProjectTitleChangedRequest = createAsyncThunk(
        'onProjectTitleChangedRequest',
        async ({
            projectId,
            title,
            failCallback,
            okCallback,
        }: {
            projectId: string;
            title: string;
            okCallback: () => void;
            failCallback: () => void;
        }) => {
            await this.wrapper('onProjectTitleChangedRequest', () =>
                this.projectPageService.onProjectTitleChanged(
                    projectId,
                    title,
                    okCallback,
                    failCallback
                )
            );
        }
    );

    onProjectVisibilityChangeRequest = createAsyncThunk(
        'onProjectVisibilityChangeRequest',
        async ({ visible }: { visible: boolean }) => {
            await this.wrapper('onProjectVisibilityChangeRequest', () =>
                this.projectPageService.onProjectVisibilityChange(visible)
            );
        }
    );

    onProjectCreateRequest = createAsyncThunk(
        'onProjectCreateRequest',
        async ({
            onFinished,
            ...request
        }: NewProjectRequest & { onFinished: (error?: string) => void }) => {
            await this.wrapper('onProjectCreateRequest', () =>
                this.projectsPageService.onProjectCreate(request, onFinished)
            );
        }
    );

    onNewProjectPageOpenedRequest = createAsyncThunk(
        'onNewProjectPageOpenedRequest',
        async () => {
            await this.wrapper('onNewProjectPageOpenedRequest', () =>
                this.projectsPageService.loadTemplates()
            );
        }
    );

    onBackButtonClickedRequest = createAsyncThunk(
        'onBackButtonClickedRequest',
        async () => {
            await this.wrapper('onBackButtonClickedRequest', () =>
                this.projectPageService.onBackButtonClicked()
            );
        }
    );

    onContactUsFormSubmittedRequest = createAsyncThunk(
        'onContactUsFormSubmittedRequest',
        async ({ body, subject }: { body: string; subject: string }) => {
            await this.wrapper('onContactUsFormSubmittedRequest', () =>
                this.projectPageService.onContactUsFormSubmitted(subject, body)
            );
        }
    );

    onDeleteProjectRequest = createAsyncThunk(
        'onDeleteProjectRequest',
        async ({
            projectId,
            okCallback,
        }: {
            projectId: string;
            okCallback: () => void;
        }) => {
            await this.wrapper('onDeleteProjectRequest', () =>
                this.projectsPageService.onDeleteProject(projectId, okCallback)
            );
        }
    );

    onProjectTagsChangeRequest = createAsyncThunk(
        'onProjectTagsChangeRequest',
        async ({
            projectId,
            tags,
            opened,
        }: {
            projectId: string;
            tags: ProjectTag[];
            /** Метки, которые окно показало при открытии */
            opened?: ProjectTag[];
        }) => {
            await this.wrapper('onProjectTagsChangeRequest', () =>
                this.projectsPageService.onProjectTagsChange(
                    projectId,
                    tags,
                    opened
                )
            );
        }
    );

    onListedProjectVisibilityChangeRequest = createAsyncThunk(
        'onListedProjectVisibilityChangeRequest',
        async ({
            projectId,
            visible,
        }: {
            projectId: string;
            visible: boolean;
        }) => {
            await this.wrapper('onListedProjectVisibilityChangeRequest', () =>
                this.projectsPageService.onListedProjectVisibilityChange(
                    projectId,
                    visible
                )
            );
        }
    );

    onDuplicateProjectRequest = createAsyncThunk(
        'onDuplicateProjectRequest',
        async ({ projectId }: { projectId: string }) => {
            await this.wrapper('onDuplicateProjectRequest', () =>
                this.projectsPageService.onDuplicateProject(projectId)
            );
        }
    );

    onTagSaveRequest = createAsyncThunk(
        'onTagSaveRequest',
        async (request: TagSaveRequest) => {
            await this.wrapper('onTagSaveRequest', () =>
                this.projectsPageService.onTagSave(request)
            );
        }
    );

    onTagDeleteRequest = createAsyncThunk(
        'onTagDeleteRequest',
        async ({ name }: { name: string }) => {
            await this.wrapper('onTagDeleteRequest', () =>
                this.projectsPageService.onTagDelete(name)
            );
        }
    );

    onDownloadProjectRequest = createAsyncThunk(
        'onDownloadProjectRequest',
        async ({ projectId }: { projectId: string }) => {
            await this.wrapper('onDownloadProjectRequest', () =>
                this.projectsPageService.onDownloadProject(projectId)
            );
        }
    );

    onCloneProjectRequest = createAsyncThunk(
        'onCloneProjectRequest',
        async () => {
            await this.wrapper('onCloneProjectRequest', () =>
                this.projectPageService.onCloneProject()
            );
        }
    );

    onProjectModeChangeRequest = createAsyncThunk(
        'onProjectModeChangeRequest',
        async ({ type }: { type: ProjectType }) => {
            await this.wrapper('onProjectModeChangeRequest', () =>
                this.projectPageService.setProjectType(type)
            );
        }
    );

    onChatOpenedRequest = createAsyncThunk('onChatOpened', async () => {
        await this.wrapper('onChatOpened', () =>
            this.agentChatService.onChatOpened()
        );
    });

    onAgentPromptChangedRequest = createAsyncThunk(
        'onAgentPromptChanged',
        async ({ text }: { text: string }) => {
            await this.wrapper('onAgentPromptChanged', () =>
                this.agentChatService.onInputChanged(text)
            );
        }
    );

    /** GH-337: на скрытой вкладке опрос статуса агента на паузе */
    onPageVisibilityChangedRequest = createAsyncThunk(
        'onPageVisibilityChanged',
        async ({ visible }: { visible: boolean }) => {
            await this.wrapper('onPageVisibilityChanged', async () =>
                this.agentChatService.onPageVisibilityChanged(visible)
            );
        }
    );

    onAgentPromptSubmitRequest = createAsyncThunk(
        'onAgentPromptSubmit',
        async () => {
            await this.wrapper('onAgentPromptSubmit', () =>
                this.agentChatService.onPromptSubmit()
            );
        }
    );

    /** GH-271: кнопка микрофона в поле агента начинает и заканчивает запись */
    onVoiceButtonClickedRequest = createAsyncThunk(
        'onVoiceButtonClicked',
        async () => {
            await this.wrapper('onVoiceButtonClicked', () =>
                this.voiceInputService.onVoiceButtonClicked()
            );
        }
    );

    /** Поле агента ушло с экрана: запись бросается, микрофон освобождается */
    onVoiceCancelledRequest = createAsyncThunk('onVoiceCancelled', async () => {
        await this.wrapper('onVoiceCancelled', () =>
            this.voiceInputService.onVoiceCancelled()
        );
    });

    onAgentAbortRequest = createAsyncThunk('onAgentAbort', async () => {
        await this.wrapper('onAgentAbort', () =>
            this.agentChatService.onAbortClicked()
        );
    });

    onAgentFilesAddedRequest = createAsyncThunk(
        'onAgentFilesAdded',
        async ({
            files,
            method,
        }: {
            files: File[];
            method: FileUploadMethod;
        }) => {
            await this.wrapper('onAgentFilesAdded', () =>
                this.agentFilesService.onFilesAdded(files, method)
            );
        }
    );

    onAgentFilesGuestRequest = createAsyncThunk(
        'onAgentFilesGuest',
        async () => {
            await this.wrapper('onAgentFilesGuest', () =>
                this.agentFilesService.onGuestFileAttempt()
            );
        }
    );

    onAgentFileDeleteRequest = createAsyncThunk(
        'onAgentFileDelete',
        async ({ name }: { name: string }) => {
            await this.wrapper('onAgentFileDelete', () =>
                this.agentFilesService.onFileDeleteClicked(name)
            );
        }
    );

    onAgentFileMentionedRequest = createAsyncThunk(
        'onAgentFileMentioned',
        async ({ name }: { name: string }) => {
            await this.wrapper('onAgentFileMentioned', () =>
                this.agentFilesService.onFileMentioned(name)
            );
        }
    );

    onCrossBorderConsentAcceptedRequest = createAsyncThunk(
        'onCrossBorderConsentAccepted',
        async () => {
            await this.wrapper('onCrossBorderConsentAccepted', () =>
                this.agentChatService.onCrossBorderConsentAccepted()
            );
        }
    );

    onCrossBorderConsentDismissedRequest = createAsyncThunk(
        'onCrossBorderConsentDismissed',
        async () => {
            await this.wrapper('onCrossBorderConsentDismissed', async () =>
                this.agentChatService.onCrossBorderConsentDismissed()
            );
        }
    );

    onAgentMaxTokensChangedRequest = createAsyncThunk(
        'onAgentMaxTokensChanged',
        async ({ value }: { value: number }) => {
            await this.wrapper('onAgentMaxTokensChanged', () =>
                this.agentChatService.onMaxTokensChanged(value)
            );
        }
    );

    onAgentIterationsChangedRequest = createAsyncThunk(
        'onAgentIterationsChanged',
        async ({ value }: { value: number }) => {
            await this.wrapper('onAgentIterationsChanged', () =>
                this.agentChatService.onIterationsChanged(value)
            );
        }
    );

    onAgentCompilationAllowedChangedRequest = createAsyncThunk(
        'onAgentCompilationAllowedChanged',
        async ({ value }: { value: boolean }) => {
            await this.wrapper('onAgentCompilationAllowedChanged', () =>
                this.agentChatService.onCompilationAllowedChanged(value)
            );
        }
    );

    onAgentRunModeToggledRequest = createAsyncThunk(
        'onAgentRunModeToggled',
        async () => {
            await this.wrapper('onAgentRunModeToggled', () =>
                this.agentChatService.onRunModeToggled()
            );
        }
    );

    onAgentCheckpointModeChangedRequest = createAsyncThunk(
        'onAgentCheckpointModeChanged',
        async ({ value }: { value: AgentCheckpointMode }) => {
            await this.wrapper('onAgentCheckpointModeChanged', () =>
                this.agentChatService.onCheckpointModeChanged(value)
            );
        }
    );

    onAgentCheckpointAcceptRequest = createAsyncThunk(
        'onAgentCheckpointAccept',
        async () => {
            await this.wrapper('onAgentCheckpointAccept', () =>
                this.agentChatService.onCheckpointAccept()
            );
        }
    );

    onAgentCheckpointRevertRequest = createAsyncThunk(
        'onAgentCheckpointRevert',
        async () => {
            await this.wrapper('onAgentCheckpointRevert', () =>
                this.agentChatService.onCheckpointRevert()
            );
        }
    );

    onClearChatHistoryRequest = createAsyncThunk(
        'onClearChatHistory',
        async () => {
            await this.wrapper('onClearChatHistory', () =>
                this.agentChatService.onClearHistoryClicked()
            );
        }
    );

    /** GH-337: страница проекта на экране: не держит ли проект прогон агента */
    onProjectPageShownRequest = createAsyncThunk(
        'onProjectPageShown',
        async () => {
            await this.wrapper('onProjectPageShown', async () =>
                this.agentChatService.onProjectOpened()
            );
        }
    );

    onProjectPageLeftRequest = createAsyncThunk(
        'onProjectPageLeft',
        async () => {
            await this.wrapper('onProjectPageLeft', () =>
                this.agentChatService.closeSession()
            );
        }
    );

    onBlockedEditAttemptRequest = createAsyncThunk(
        'onBlockedEditAttempt',
        async () => {
            await this.wrapper('onBlockedEditAttempt', () =>
                this.agentChatService.onBlockedEditAttempt()
            );
        }
    );

    onAgentFinishedOnPhoneRequest = createAsyncThunk(
        'onAgentFinishedOnPhone',
        async () => {
            await this.wrapper('onAgentFinishedOnPhone', () =>
                this.agentChatService.onAgentFinishedOnPhone()
            );
        }
    );

    onAgentChangeClickedRequest = createAsyncThunk(
        'onAgentChangeClicked',
        async ({
            target,
        }: {
            target: { segmentIndex: number; line: number; file?: string };
        }) => {
            await this.wrapper('onAgentChangeClicked', () =>
                this.programEditorService.navigateToAgentChange(target)
            );
        }
    );

    private wrapper = async <T>(
        name: string,
        method: () => T | Promise<T>
    ): Promise<void> => {
        logBreadcrumb('operation', name);
        try {
            await method();
        } catch (error) {
            this.observerService.onEvent(Events.FRONTEND_ERROR, {
                source: 'wrapper',
                operation: name,
            });
            logBreadcrumb(
                'operation',
                `${name} failed`,
                {
                    error:
                        error instanceof Error ? error.message : String(error),
                },
                'error'
            );
            console.error(error);
            Sentry.captureException(error);
        }
    };
}
