import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { MobileView, settingsInitialState, ViewerTab } from '../index.ts';
import {
    FilesToDeleteReason,
    QuotaNotice,
} from '../../../../viewModel/repository';
import {
    LabkeeperFile,
    ProjectExportFormat,
} from '../../../../model/domain.ts';

export const settingsSlice = createSlice({
    name: 'settingsSlice',
    initialState: settingsInitialState,
    reducers: {
        setFilesToDelete: (
            state,
            {
                payload,
            }: PayloadAction<{
                files: LabkeeperFile[];
                reason: FilesToDeleteReason;
            }>
        ) => {
            state.filesToDelete = payload.files;
            state.filesToDeleteReason = payload.reason;
        },
        setIsCompiling: (state, { payload }: PayloadAction<boolean>) => {
            state.isCompiling = payload;
        },
        setExportingProject: (
            state,
            { payload }: PayloadAction<ProjectExportFormat | null>
        ) => {
            state.exportingProject = payload;
        },
        setEditModeForProjectTitle: (
            state,
            { payload }: PayloadAction<boolean>
        ) => {
            state.editModeForProjectTitle = payload;
        },
        setEditModeForFilename: (
            state,
            { payload }: PayloadAction<boolean>
        ) => {
            state.editModeForFilename = payload;
        },
        setTourVisibility: (state, { payload }: PayloadAction<boolean>) => {
            state.showTour = payload;
        },
        setExpandProblemViewer: (
            state,
            { payload }: PayloadAction<boolean>
        ) => {
            state.expandProblemViewer = payload;
        },
        setShowSearch: (state, { payload }: PayloadAction<boolean>) => {
            state.showSearch = payload;
        },
        setShoFileManager: (state, { payload }: PayloadAction<boolean>) => {
            state.showFileManager = payload;
        },
        setIsFileDraggedToFileManager: (
            state,
            { payload }: PayloadAction<boolean>
        ) => {
            state.isFileDraggedToManager = payload;
        },
        setShowShareModal: (state, { payload }: PayloadAction<boolean>) => {
            state.showShareModal = payload;
        },
        setShowHotkeysHelp: (state, { payload }: PayloadAction<boolean>) => {
            state.showHotkeysHelp = payload;
        },
        setShowContactModal: (state, { payload }: PayloadAction<boolean>) => {
            state.showContactModal = payload;
        },
        setQuotaNotice: (
            state,
            { payload }: PayloadAction<QuotaNotice | null>
        ) => {
            state.quotaNotice = payload;
        },
        setContactDraft: (
            state,
            { payload }: PayloadAction<{ subject: string; body: string } | null>
        ) => {
            state.contactDraft = payload;
        },
        setShowPrivacyPolicyAcceptanceModal: (
            state,
            { payload }: PayloadAction<boolean>
        ) => {
            state.showPrivacyPolicyAcceptanceModal = payload;
        },
        setShowCrossBorderConsentModal: (
            state,
            { payload }: PayloadAction<boolean>
        ) => {
            state.showCrossBorderConsentModal = payload;
        },
        setCaptchaBypassToken: (
            state,
            { payload }: PayloadAction<string | undefined>
        ) => {
            state.captchaBypassToken = payload;
        },
        setCurrentFolderPath: (state, { payload }: PayloadAction<string>) => {
            state.currentFolderPath = payload;
        },
        setEphemeralFolders: (state, { payload }: PayloadAction<string[]>) => {
            state.ephemeralFolders = payload;
        },
        addEphemeralFolder: (state, { payload }: PayloadAction<string>) => {
            if (!state.ephemeralFolders.includes(payload)) {
                state.ephemeralFolders.push(payload);
            }
        },
        setMobileView: (state, { payload }: PayloadAction<MobileView>) => {
            state.mobileView = payload;
        },
        setViewerTab: (state, { payload }: PayloadAction<ViewerTab>) => {
            state.viewerTab = payload;
        },
    },
});
export const {
    setEditModeForProjectTitle,
    setIsCompiling,
    setExportingProject,
    setEditModeForFilename,
    setShowSearch,
    setShowHotkeysHelp,
    setExpandProblemViewer,
    setTourVisibility,
    setShoFileManager,
    setIsFileDraggedToFileManager,
    setShowShareModal,
    setShowContactModal,
    setQuotaNotice,
    setContactDraft,
    setShowPrivacyPolicyAcceptanceModal,
    setShowCrossBorderConsentModal,
    setFilesToDelete,
    setCaptchaBypassToken,
    setCurrentFolderPath,
    setEphemeralFolders,
    addEphemeralFolder,
    setMobileView,
    setViewerTab,
} = settingsSlice.actions;
