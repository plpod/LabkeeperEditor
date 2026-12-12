import { Hunk } from '../../model/domain.ts';
import { ViewModelRepository } from '../repository';
import { Rpi } from '../../model/rpi';
import { IdeService } from '../domain/IdeService.ts';
import { EditingLockService } from '../domain/EditingLockService.ts';
import {
    Events,
    ObserverService,
} from '../../model/service/ObserverService.ts';
import { fileExtension, trackEvent } from '../utils/observerContext.ts';
import {
    isImageFilePath,
    isTextFilePath,
} from '../../view/pages/project/fileManager/svarFileTreeAdapter.ts';
import { getFileContentFromHunks } from '../utils/hunkGrouping.ts';
import { reportUnexpectedError } from '../utils/reportUnexpectedError.ts';
import { logBreadcrumb } from '../utils/logBreadcrumb.ts';

type OpenTextFileOptions = {
    silent?: boolean;
    hunksOverride?: Hunk[];
};

export class TextFileEditorService {
    repository: ViewModelRepository;
    rpi: Rpi;
    ideService: IdeService;
    observerService: ObserverService;
    editingLock: EditingLockService;
    private hunkService: import('./HunkService.ts').HunkService | null = null;
    private saveTimeout: ReturnType<typeof setTimeout> | null = null;
    private pendingSaveContent: string | null = null;
    private pendingSaveFileName: string | null = null;
    private savePromise: Promise<void> | null = null;
    private saveRequested = false;
    private loadRequestId = 0;

    constructor(
        repository: ViewModelRepository,
        rpi: Rpi,
        ideService: IdeService,
        observerService: ObserverService,
        editingLock: EditingLockService
    ) {
        this.repository = repository;
        this.rpi = rpi;
        this.ideService = ideService;
        this.observerService = observerService;
        this.editingLock = editingLock;
    }

    private track(event: string, properties?: Record<string, unknown>) {
        trackEvent(this.observerService, this.repository, event, properties);
    }

    setHunkService = (hunkService: import('./HunkService.ts').HunkService) => {
        this.hunkService = hunkService;
    };

    reloadActiveTextFileIfOpen = async (
        hunksOverride?: Hunk[]
    ): Promise<void> => {
        const fileName =
            this.repository.ideViewModelRepository.activeTextFile();
        if (!fileName) {
            return;
        }
        // набранное ещё не на сервере, и перечитанный файл стёр бы его с экрана
        if (
            this.saveTimeout ||
            this.savePromise ||
            (this.canSaveTextFile() && this.hasUnsavedTextFile())
        ) {
            return;
        }
        await this.onTextFileOpened(fileName, {
            silent: true,
            hunksOverride,
        });
    };

    /**
     * GH-337: проект освободился после прогона агента, который вела не эта
     * вкладка. Агент мог переписать открытый файл, а сохранение, упавшее под
     * замком, сервер уже не примет как было: файл перечитывается с сервера,
     * а ненаписанное на сервер отбрасывается
     */
    reloadActiveTextFileAfterAgent = async (): Promise<void> => {
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
            this.saveTimeout = null;
        }
        if (this.savePromise) {
            await this.savePromise.catch(() => undefined);
        }
        this.pendingSaveContent = null;
        this.pendingSaveFileName = null;
        this.saveRequested = false;
        const fileName =
            this.repository.ideViewModelRepository.activeTextFile();
        if (!fileName) {
            return;
        }
        this.repository.ideViewModelRepository.resetTextFileRevisions();
        this.repository.ideViewModelRepository.setSaveTextFileRequestState(
            'ok'
        );
        await this.onTextFileOpened(fileName, { silent: true });
    };

    onTextFileOpened = async (
        fileName: string,
        options?: OpenTextFileOptions
    ) => {
        if (!isTextFilePath(fileName)) {
            return;
        }
        if (!options?.silent) {
            this.track(Events.EVENT_FILE_OPENED, {
                kind: 'text',
                ext: fileExtension(fileName),
            });
        }
        const file = this.repository.projectViewModelRepository
            .files()
            .find((item) => item.fileName === fileName);
        const hunks =
            options?.hunksOverride ??
            this.repository.ideViewModelRepository.hunks();

        const currentFile =
            this.repository.ideViewModelRepository.activeTextFile();
        const silent = options?.silent === true && currentFile === fileName;

        if (!silent) {
            if (currentFile) {
                if (this.saveTimeout) {
                    clearTimeout(this.saveTimeout);
                    this.saveTimeout = null;
                }
                if (
                    this.canFlush() &&
                    (this.hasUnsavedTextFile() || this.savePromise)
                ) {
                    const saved = await this.flushSave();
                    if (!saved) {
                        return;
                    }
                }
            }

            this.repository.ideViewModelRepository.setActiveImageFile(null);
            this.repository.ideViewModelRepository.setActiveTextFile(fileName);
            this.repository.ideViewModelRepository.setTextFileContent('');
            this.repository.ideViewModelRepository.setSaveTextFileRequestState(
                'ok'
            );
        }

        const loadRequestId = ++this.loadRequestId;
        const changeRevision =
            this.repository.ideViewModelRepository.textFileChangeRevision();

        if (!file) {
            const hunkContent = getFileContentFromHunks(hunks, fileName);
            if (hunkContent === null) {
                if (!silent) {
                    this.repository.ideViewModelRepository.setActiveTextFile(
                        null
                    );
                }
                return;
            }
            this.repository.ideViewModelRepository.setTextFileContent(
                hunkContent
            );
            this.repository.ideViewModelRepository.resetTextFileRevisions();
            this.repository.ideViewModelRepository.setLoadTextFileRequestState(
                'ok'
            );
            return;
        }

        if (!silent) {
            this.repository.ideViewModelRepository.setLoadTextFileRequestState(
                'loading'
            );
        }

        // fetch отклоняется, когда до хранилища не достучаться: это сеть человека, а не ошибка редактора
        let unreachable = false;
        try {
            logBreadcrumb('file', `load ${fileName}`, { fileName });
            const response = await fetch(file.url, { cache: 'no-store' }).catch(
                (error: unknown) => {
                    unreachable = true;
                    throw error;
                }
            );
            if (!response.ok) {
                logBreadcrumb(
                    'file',
                    `load failed ${fileName}`,
                    { fileName, status: response.status },
                    'warning'
                );
                throw new Error(`file-load-${response.status}`);
            }
            const content = await response.text();
            if (
                loadRequestId !== this.loadRequestId ||
                this.repository.ideViewModelRepository.activeTextFile() !==
                    fileName
            ) {
                return;
            }
            // пока файл ехал, в нём набрали текст: ответ старше экрана
            if (
                silent &&
                changeRevision !==
                    this.repository.ideViewModelRepository.textFileChangeRevision()
            ) {
                return;
            }
            // правки агента сервер уже записал в файл, hunks их только размечают, как у сегментов
            this.repository.ideViewModelRepository.setTextFileContent(content);
            this.repository.ideViewModelRepository.resetTextFileRevisions();
            this.repository.ideViewModelRepository.setLoadTextFileRequestState(
                'ok'
            );
            // GH-179: текст файла теперь известен, и замену на тот же текст видно
            this.hunkService?.settleNoOpHunks();
        } catch {
            if (
                loadRequestId !== this.loadRequestId ||
                this.repository.ideViewModelRepository.activeTextFile() !==
                    fileName
            ) {
                return;
            }
            if (silent) {
                return;
            }
            if (unreachable) {
                logBreadcrumb(
                    'file',
                    `load unreachable ${fileName}`,
                    { fileName },
                    'warning'
                );
            }
            this.failTextFileLoad(unreachable);
        }
    };

    private failTextFileLoad = (unreachable: boolean) => {
        this.loadRequestId += 1;
        this.repository.ideViewModelRepository.setActiveTextFile(null);
        this.repository.ideViewModelRepository.setTextFileContent('');
        this.repository.ideViewModelRepository.setLoadTextFileRequestState(
            'unknown'
        );
        this.repository.ideViewModelRepository.setSaveTextFileRequestState(
            'unknown'
        );
        this.repository.ideViewModelRepository.resetTextFileRevisions();
        const errors = this.repository.dictionary.filemanager.errors;
        this.repository.toast(
            unreachable ? errors.noNetwork : errors.internalError,
            'error'
        );
        if (unreachable) {
            return;
        }
        reportUnexpectedError(
            this.observerService,
            'textFile.load',
            new Error('Failed to load project text file')
        );
    };

    onImageFileOpened = async (fileName: string) => {
        if (!isImageFilePath(fileName)) {
            return;
        }
        const file = this.repository.projectViewModelRepository
            .files()
            .find((item) => item.fileName === fileName);
        if (!file) {
            return;
        }

        if (this.repository.ideViewModelRepository.activeTextFile()) {
            const closed = await this.onTextFileEditorClosed();
            if (!closed) {
                return;
            }
        }

        this.track(Events.EVENT_FILE_OPENED, {
            kind: 'image',
            ext: fileExtension(fileName),
        });
        this.repository.ideViewModelRepository.setActiveImageFile(fileName);
    };

    onImageFilePreviewClosed = () => {
        this.repository.ideViewModelRepository.setActiveImageFile(null);
    };

    onTextFileContentChanged = (content: string) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        const activeFile =
            this.repository.ideViewModelRepository.activeTextFile();
        if (activeFile && this.hunkService) {
            this.hunkService.acceptHunksForFile(activeFile);
        }
        this.repository.ideViewModelRepository.markTextFileChanged();
        this.repository.ideViewModelRepository.setTextFileContent(content);
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
        }
        this.pendingSaveContent = content;
        this.pendingSaveFileName =
            this.repository.ideViewModelRepository.activeTextFile();
        this.saveTimeout = setTimeout(() => {
            this.saveTimeout = null;
            void this.flushSave();
        }, 1000);
    };

    onTextFileSaveTimeout = async () => {
        // сюда приходит Ctrl+S, поэтому отказ объясняем, а не молчим
        if (this.editingLock.rejectEdit()) {
            return;
        }
        await this.flushSave();
    };

    /**
     * Дописать висящее и снять таймер автосохранения. Зовётся перед запуском
     * агента: обычный путь сохранения к этому моменту уже заблокирован, а
     * оставленный таймер выстрелил бы в середине прогона.
     */
    flushAndStopAutosave = async (): Promise<boolean> => {
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
            this.saveTimeout = null;
        }
        return this.flushSave();
    };

    onTextFileEditorClosed = async (): Promise<boolean> => {
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
            this.saveTimeout = null;
        }
        if (
            this.canFlush() &&
            (this.hasUnsavedTextFile() || this.savePromise)
        ) {
            const saved = await this.flushSave();
            if (!saved) {
                return false;
            }
        }
        this.loadRequestId += 1;
        this.repository.ideViewModelRepository.setActiveTextFile(null);
        this.repository.ideViewModelRepository.setTextFileContent('');
        this.repository.ideViewModelRepository.setLoadTextFileRequestState(
            'unknown'
        );
        this.repository.ideViewModelRepository.setSaveTextFileRequestState(
            'unknown'
        );
        return true;
    };

    onOpenFileDeleted = (fileName: string) => {
        if (this.pendingSaveFileName === fileName) {
            this.pendingSaveContent = null;
            this.pendingSaveFileName = null;
        }

        if (
            this.repository.ideViewModelRepository.activeTextFile() === fileName
        ) {
            this.loadRequestId += 1;
            if (this.saveTimeout) {
                clearTimeout(this.saveTimeout);
                this.saveTimeout = null;
            }
            this.repository.ideViewModelRepository.setActiveTextFile(null);
            this.repository.ideViewModelRepository.setTextFileContent('');
            this.repository.ideViewModelRepository.setLoadTextFileRequestState(
                'unknown'
            );
            this.repository.ideViewModelRepository.setSaveTextFileRequestState(
                'unknown'
            );
            this.repository.ideViewModelRepository.resetTextFileRevisions();
        }

        if (
            this.repository.ideViewModelRepository.activeImageFile() ===
            fileName
        ) {
            this.repository.ideViewModelRepository.setActiveImageFile(null);
        }
    };

    /** Открытого файла нет ни в списке, ни в hunks, значит агент удалил или переименовал его, а сохранение загрузило бы его обратно */
    closeActiveTextFileIfGone = (): void => {
        const fileName =
            this.repository.ideViewModelRepository.activeTextFile();
        if (!fileName) {
            return;
        }
        const listed = this.repository.projectViewModelRepository
            .files()
            .some((item) => item.fileName === fileName);
        // как при открытии: созданный агентом файл может быть виден только по hunks
        const hunks = this.repository.ideViewModelRepository.hunks();
        if (listed || getFileContentFromHunks(hunks, fileName) !== null) {
            return;
        }
        this.onOpenFileDeleted(fileName);
    };

    onOpenFilePathChanged = async (oldPath: string, newPath: string) => {
        const activeText =
            this.repository.ideViewModelRepository.activeTextFile();
        if (activeText === oldPath || activeText?.startsWith(`${oldPath}/`)) {
            if (this.saveTimeout) {
                clearTimeout(this.saveTimeout);
                this.saveTimeout = null;
            }
            const updatedPath =
                activeText === oldPath
                    ? newPath
                    : `${newPath}${activeText.slice(oldPath.length)}`;
            if (
                this.pendingSaveFileName === oldPath ||
                this.pendingSaveFileName?.startsWith(`${oldPath}/`)
            ) {
                this.pendingSaveFileName =
                    this.pendingSaveFileName === oldPath
                        ? newPath
                        : `${newPath}${this.pendingSaveFileName.slice(oldPath.length)}`;
            }
            this.repository.ideViewModelRepository.setActiveTextFile(
                updatedPath
            );
            await this.flushSave();
            return;
        }

        const activeImage =
            this.repository.ideViewModelRepository.activeImageFile();
        if (activeImage === oldPath || activeImage?.startsWith(`${oldPath}/`)) {
            const updatedPath =
                activeImage === oldPath
                    ? newPath
                    : `${newPath}${activeImage.slice(oldPath.length)}`;
            this.repository.ideViewModelRepository.setActiveImageFile(
                updatedPath
            );
        }
    };

    /** Под замком сервер правок не примет, а дописывать всё равно нечего. */
    private canFlush = (): boolean => !this.editingLock.isLocked();

    /** Условия saveCurrentTextFile: у гостя и в чужом проекте набранное не сохранится никогда, ждать этого нельзя */
    private canSaveTextFile = (): boolean =>
        !this.repository.projectViewModelRepository.projectIsReadonly() &&
        this.repository.projectViewModelRepository.project() != null;

    private hasUnsavedTextFile = (): boolean => {
        if (this.pendingSaveContent != null) {
            return true;
        }
        return (
            this.repository.ideViewModelRepository.textFileChangeRevision() !==
            this.repository.ideViewModelRepository.savedTextFileRevision()
        );
    };

    private flushSave = async (): Promise<boolean> => {
        this.saveRequested = true;
        const savePromise = this.savePromise ?? this.flushSaveRequests();
        this.savePromise = savePromise;

        try {
            await savePromise;
        } finally {
            if (this.savePromise === savePromise) {
                this.savePromise = null;
            }
        }

        return (
            this.repository.ideViewModelRepository.activeTextFile() !== null &&
            this.repository.ideViewModelRepository.textFileChangeRevision() ===
                this.repository.ideViewModelRepository.savedTextFileRevision()
        );
    };

    private flushSaveRequests = async (): Promise<void> => {
        while (this.saveRequested) {
            this.saveRequested = false;
            await this.saveCurrentTextFile();
        }
    };

    private saveCurrentTextFile = async (): Promise<void> => {
        const fileName =
            this.pendingSaveFileName ??
            this.repository.ideViewModelRepository.activeTextFile();
        const content =
            this.pendingSaveContent ??
            this.repository.ideViewModelRepository.textFileContent();
        this.pendingSaveContent = null;
        this.pendingSaveFileName = null;
        const savingRevision =
            this.repository.ideViewModelRepository.textFileChangeRevision();

        if (
            !fileName ||
            this.repository.projectViewModelRepository.projectIsReadonly()
        ) {
            return;
        }

        const project = this.repository.projectViewModelRepository.project();
        if (!project) {
            return;
        }

        this.repository.ideViewModelRepository.setSaveTextFileRequestState(
            'loading'
        );
        const blob = new Blob([content], { type: 'text/plain' });
        const formData = new FormData();
        formData.append(
            'file',
            blob,
            fileName.slice(fileName.lastIndexOf('/') + 1)
        );

        const result = await this.rpi.uploadFileRequest(
            formData,
            project.projectId,
            fileName
        );

        if (result.isUnauth) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.sessionExpired,
                'error'
            );
            this.ideService.resetEditor();
            this.repository.ideViewModelRepository.setSaveTextFileRequestState(
                'error'
            );
            return;
        }

        // GH-321: лимит размера знает только сервер
        if (result.code === 413) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.tooBigFile,
                'error'
            );
        }

        if (result.isOk) {
            this.repository.ideViewModelRepository.setSaveTextFileRequestState(
                'ok'
            );
            this.repository.ideViewModelRepository.markTextFileRevisionSaved(
                savingRevision
            );
        } else {
            this.repository.ideViewModelRepository.setSaveTextFileRequestState(
                'error'
            );
        }
    };
}
