import { ViewModelRepository } from '../repository';
import { Rpi } from '../../model/rpi';
import { ProgramService } from '../../model/service/ProgramService.ts';
import { LoaderService } from '../domain/LoaderService.ts';
import { IdeService } from '../domain/IdeService.ts';
import { FileService } from '../domain/FileService.ts';
import {
    joinFolderPath,
    normalizeFileTreeNodeName,
    svarIdToPath,
} from '../../view/pages/project/fileManager/svarFileTreeAdapter.ts';
import { TextFileEditorService } from './TextFileEditorService.ts';
import { EditingLockService } from '../domain/EditingLockService.ts';
import {
    Events,
    ObserverService,
} from '../../model/service/ObserverService.ts';
import { fileExtension, trackEvent } from '../utils/observerContext.ts';
import { openLoginWithReason } from '../utils/openLoginWithReason.ts';
import { HTTP_LOCKED, retryWhileLocked } from '../utils/retryWhileLocked.ts';
import { RenamedPath, replaceFileReferences } from '../utils/fileReferences.ts';

/** Как файл попал в проект: выбор в окне, бросок или вставка из буфера (GH-244) */
export type FileUploadMethod = 'picker' | 'drop' | 'paste';

export class FileManagerService {
    repository: ViewModelRepository;
    rpi: Rpi;
    programService: ProgramService;
    loaderService: LoaderService;
    ideService: IdeService;
    fileService: FileService;
    textFileEditorService: TextFileEditorService;
    editingLock: EditingLockService;
    observerService: ObserverService;
    private hunkService: import('./HunkService.ts').HunkService | null = null;

    constructor(
        repository: ViewModelRepository,
        rpi: Rpi,
        programService: ProgramService,
        loaderService: LoaderService,
        ideService: IdeService,
        fileService: FileService,
        textFileEditorService: TextFileEditorService,
        editingLock: EditingLockService,
        observerService: ObserverService
    ) {
        this.rpi = rpi;
        this.programService = programService;
        this.loaderService = loaderService;
        this.ideService = ideService;
        this.repository = repository;
        this.fileService = fileService;
        this.textFileEditorService = textFileEditorService;
        this.editingLock = editingLock;
        this.observerService = observerService;
    }

    setHunkService = (hunkService: import('./HunkService.ts').HunkService) => {
        this.hunkService = hunkService;
    };

    private track(event: string, properties?: Record<string, unknown>) {
        trackEvent(this.observerService, this.repository, event, properties);
    }

    onFolderButtonClicked = async () => {
        const project = this.repository.projectViewModelRepository.project();
        if (
            project &&
            this.repository.userViewModelRepository.isAuthenticated()
        ) {
            this.repository.settingsViewModelRepository.setShowFileManager(
                true
            );
            this.track(Events.EVENT_FILE_MANAGER_OPENED, {
                source: 'header',
            });
            await this.loaderService.loadFiles(project.projectId);
        } else {
            openLoginWithReason(
                this.observerService,
                this.repository,
                'file_manager',
                'file_manager'
            );
        }
    };

    onCrossButtonInFileManagerClicked = () => {
        this.repository.settingsViewModelRepository.setShowFileManager(false);
        this.track(Events.EVENT_FILE_MANAGER_CLOSED);
    };

    onCurrentFolderPathChanged = (path: string) => {
        this.repository.settingsViewModelRepository.setCurrentFolderPath(path);
    };

    onEphemeralFolderCreated = (folderPath: string) => {
        this.repository.settingsViewModelRepository.addEphemeralFolder(
            folderPath
        );
    };

    onCreateFolder = (name: string, parentPath: string) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        const normalized = normalizeFileTreeNodeName(name);
        if (!normalized) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.bad_name,
                'error'
            );
            return;
        }
        const folderPath = parentPath
            ? `${parentPath}/${normalized}`
            : normalized;
        this.onEphemeralFolderCreated(folderPath);
        this.track(Events.EVENT_FOLDER_CREATED);
    };

    onCreateFile = async () => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        if (this.repository.projectViewModelRepository.projectIsReadonly()) {
            return;
        }
        const project = this.repository.projectViewModelRepository.project();
        if (!project) {
            return;
        }

        const folderPrefix = this.resolveCurrentFolderPath();
        const fileName = this.fileService.calculateNumberFile(
            null,
            'new.txt',
            folderPrefix || null
        );
        const blob = new Blob([''], { type: 'text/plain' });
        const formData = new FormData();
        formData.append(
            'file',
            blob,
            fileName.slice(fileName.lastIndexOf('/') + 1)
        );

        this.repository.ideViewModelRepository.setGetFilesRequestState(
            'loading'
        );
        try {
            const result = await this.rpi.uploadFileRequest(
                formData,
                project.projectId,
                fileName
            );

            if (result.code === 413) {
                this.fileService.rejectTooBig({
                    name: fileName,
                    type: blob.type,
                    size: blob.size,
                });
                this.restoreFilesReadyState();
                return;
            }
            if (result.code === 400) {
                this.repository.toast(
                    this.repository.dictionary.filemanager.errors.bad_name,
                    'error'
                );
                this.restoreFilesReadyState();
                return;
            }
            if (result.code === 409) {
                this.repository.toast(
                    this.repository.dictionary.filemanager.errors.tooMuchFiles,
                    'error'
                );
                this.restoreFilesReadyState();
                return;
            }
            if (result.isUnauth) {
                this.repository.toast(
                    this.repository.dictionary.filemanager.errors
                        .sessionExpired,
                    'error'
                );
                this.ideService.resetEditor();
                this.restoreFilesReadyState();
                return;
            }
            if (result.isOk) {
                this.track(Events.EVENT_FILE_CREATED, {
                    ext: fileExtension(fileName),
                });
                await this.loaderService.loadFiles(project.projectId);
                this.repository.ideViewModelRepository.setActiveImageFile(null);
                this.repository.ideViewModelRepository.setActiveTextFile(
                    fileName
                );
                this.repository.ideViewModelRepository.setTextFileContent('');
                this.repository.ideViewModelRepository.setLoadTextFileRequestState(
                    'ok'
                );
                this.repository.ideViewModelRepository.setSaveTextFileRequestState(
                    'ok'
                );
            } else if (
                result.code !== 413 &&
                result.code !== 400 &&
                result.code !== 409 &&
                !result.isUnauth
            ) {
                this.restoreFilesReadyState();
                this.repository.toast(
                    this.repository.dictionary.filemanager.errors.upload_failed,
                    'error'
                );
            }
        } catch (error) {
            this.restoreFilesReadyState();
            throw error;
        }
    };

    /** Возвращает имена загруженных файлов в проекте: по ним чат агента дописывает запрос */
    onUploadFiles = async (
        files: File[],
        folderPrefix?: string | null,
        method: FileUploadMethod = 'picker',
        source?: 'agent_chat'
    ): Promise<string[]> => {
        const uploaded: string[] = [];
        if (this.editingLock.rejectEdit()) {
            return uploaded;
        }
        this.repository.settingsViewModelRepository.setIsFileDraggedToFileManager(
            false
        );
        const project = this.repository.projectViewModelRepository.project();
        if (!project) {
            return uploaded;
        }
        const prefix =
            folderPrefix !== undefined && folderPrefix !== null
                ? folderPrefix
                : this.resolveCurrentFolderPath();
        this.repository.ideViewModelRepository.setGetFilesRequestState(
            'loading'
        );
        let isResultOk = false;
        try {
            for (const file of files) {
                const normalizedName = normalizeFileTreeNodeName(file.name);
                if (!normalizedName) {
                    this.repository.toast(
                        this.repository.dictionary.filemanager.errors.bad_name,
                        'error'
                    );
                    continue;
                }
                if (
                    !(await this.fileService.checkFile(
                        file,
                        this.repository.dictionary
                    ))
                ) {
                    continue;
                }
                const name = this.fileService.calculateNumberFile(
                    null,
                    normalizedName,
                    prefix || null
                );
                const formData = new FormData();
                formData.append('file', file);

                const result = await this.rpi.uploadFileRequest(
                    formData,
                    project.projectId,
                    name
                );
                if (result.code === 413) {
                    this.fileService.rejectTooBig(file);
                }
                if (result.code === 400) {
                    this.repository.toast(
                        this.repository.dictionary.filemanager.errors.bad_name,
                        'error'
                    );
                }
                if (result.code === 409) {
                    this.repository.toast(
                        this.repository.dictionary.filemanager.errors
                            .tooMuchFiles,
                        'error'
                    );
                    break;
                }
                if (result.isUnauth) {
                    this.repository.toast(
                        this.repository.dictionary.filemanager.errors
                            .sessionExpired,
                        'error'
                    );
                    this.ideService.resetEditor();
                    break;
                }
                if (result.isOk) {
                    isResultOk = true;
                    uploaded.push(name);
                } else if (
                    result.code !== 413 &&
                    result.code !== 400 &&
                    result.code !== 409 &&
                    !result.isUnauth
                ) {
                    this.repository.toast(
                        this.repository.dictionary.filemanager.errors
                            .upload_failed,
                        'error'
                    );
                }
            }
            if (isResultOk) {
                this.track(Events.EVENT_FILE_UPLOADED, {
                    file_count: files.length,
                    method,
                    ...(prefix ? { folder: prefix } : {}),
                    ...(source ? { source } : {}),
                });
                await this.loaderService.loadFiles(project.projectId);
            } else {
                this.restoreFilesReadyState();
            }
        } catch (error) {
            this.restoreFilesReadyState();
            throw error;
        }
        return uploaded;
    };

    onSvarCreateFile = async (ev: {
        file: { name: string; type?: string; file?: File };
        parent: string;
        newId?: string;
    }) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        if (ev.file.type === 'folder') {
            const folderPath = ev.newId
                ? svarIdToPath(ev.newId)
                : joinFolderPath(svarIdToPath(ev.parent), ev.file.name);
            this.onEphemeralFolderCreated(folderPath);
            return;
        }
        if (ev.file.file) {
            const folderPrefix = svarIdToPath(ev.parent);
            await this.onUploadFiles([ev.file.file], folderPrefix, 'picker');
        }
    };

    onSvarDeleteFiles = async (ids: string[]) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        for (const id of ids) {
            await this.onDeleteFile(svarIdToPath(id));
        }
    };

    onSvarRenameFile = async (id: string, name: string) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        const oldPath = svarIdToPath(id);
        const parentPath = oldPath.includes('/')
            ? oldPath.slice(0, oldPath.lastIndexOf('/'))
            : '';
        const newPath = parentPath ? `${parentPath}/${name}` : name;
        await this.onFileNameChanged(oldPath, newPath);
    };

    /** TODO(3) move file → folder. Вариант A (без folder API, текущий): цикл renameFileRequest. */
    onSvarMoveFiles = async (ids: string[], targetId: string) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        const targetPrefix = svarIdToPath(targetId);
        for (const id of ids) {
            const oldPath = svarIdToPath(id);
            const fileName = oldPath.slice(oldPath.lastIndexOf('/') + 1);
            const newPath = targetPrefix
                ? `${targetPrefix}/${fileName}`
                : fileName;
            if (oldPath !== newPath) {
                await this.renameFilePath(oldPath, newPath);
            }
        }
        this.track(Events.EVENT_FILES_MOVED, { count: ids.length });
    };

    // TODO(3) onMoveFile(oldPath, targetFolder):
    // A) делегировать в onSvarMoveFiles (renameFileRequest на каждый файл).
    // B) rpi.moveFileRequest(oldPath, targetFolder, projectId) — один запрос, затем loadFiles.

    private folderHasFiles = (folderPath: string): boolean => {
        return this.repository.projectViewModelRepository
            .files()
            .some(
                (file) =>
                    file.fileName === folderPath ||
                    file.fileName.startsWith(`${folderPath}/`)
            );
    };

    private pruneEphemeralFolders = (folderPath: string) => {
        const folders =
            this.repository.settingsViewModelRepository.ephemeralFolders();
        const filtered = folders.filter(
            (folder) =>
                folder !== folderPath && !folder.startsWith(`${folderPath}/`)
        );
        this.repository.settingsViewModelRepository.setEphemeralFolders(
            filtered
        );
    };

    private remapCurrentFolderAfterDelete = (folderPath: string) => {
        const current =
            this.repository.settingsViewModelRepository.currentFolderPath();
        if (current === folderPath || current.startsWith(`${folderPath}/`)) {
            this.repository.settingsViewModelRepository.setCurrentFolderPath(
                ''
            );
        }
    };

    private remapCurrentFolderAfterRename = (
        oldPath: string,
        newPath: string
    ) => {
        const current =
            this.repository.settingsViewModelRepository.currentFolderPath();
        if (current === oldPath) {
            this.repository.settingsViewModelRepository.setCurrentFolderPath(
                newPath
            );
        } else if (current.startsWith(`${oldPath}/`)) {
            this.repository.settingsViewModelRepository.setCurrentFolderPath(
                `${newPath}${current.slice(oldPath.length)}`
            );
        }

        const folders =
            this.repository.settingsViewModelRepository.ephemeralFolders();
        const remapped = folders.map((folder) => {
            if (folder === oldPath) {
                return newPath;
            }
            if (folder.startsWith(`${oldPath}/`)) {
                return `${newPath}${folder.slice(oldPath.length)}`;
            }
            return folder;
        });
        this.repository.settingsViewModelRepository.setEphemeralFolders(
            remapped
        );
    };

    onRenameFolder = async (oldPath: string, newPath: string) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        if (!oldPath || oldPath === newPath) {
            return;
        }
        const oldParentPath = oldPath.includes('/')
            ? oldPath.slice(0, oldPath.lastIndexOf('/'))
            : '';
        const newParentPath = newPath.includes('/')
            ? newPath.slice(0, newPath.lastIndexOf('/'))
            : '';
        const newName = newPath.includes('/')
            ? newPath.slice(newPath.lastIndexOf('/') + 1)
            : newPath;
        const normalizedName = normalizeFileTreeNodeName(newName);
        if (!normalizedName || oldParentPath !== newParentPath) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.bad_name,
                'error'
            );
            return;
        }
        const normalizedNewPath = oldParentPath
            ? `${oldParentPath}/${normalizedName}`
            : normalizedName;
        if (oldPath === normalizedNewPath) {
            return;
        }

        if (!this.folderHasFiles(oldPath)) {
            this.remapCurrentFolderAfterRename(oldPath, normalizedNewPath);
            this.track(Events.EVENT_FOLDER_RENAMED);
            return;
        }

        const project = this.repository.projectViewModelRepository.project();
        if (!project) {
            return;
        }

        this.repository.ideViewModelRepository.setGetFilesRequestState(
            'loading'
        );
        const result = await this.rpi.renameFolderRequest(
            oldPath,
            normalizedNewPath,
            project.projectId
        );
        if (result.isUnauth) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.sessionExpired,
                'error'
            );
            this.ideService.resetEditor();
            this.restoreFilesReadyState();
            return;
        }
        if (result.isOk) {
            this.track(Events.EVENT_FOLDER_RENAMED);
            this.saveRenamedReferences({
                from: oldPath,
                to: normalizedNewPath,
                kind: 'folder',
            });
            this.remapCurrentFolderAfterRename(oldPath, normalizedNewPath);
            await this.textFileEditorService.onOpenFilePathChanged(
                oldPath,
                normalizedNewPath
            );
            await this.loaderService.loadFiles(project.projectId);
        } else if (result.code === 400) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.bad_name,
                'error'
            );
            this.restoreFilesReadyState();
        } else if (result.code === 423) {
            // Папку держит другая операция, например сохранение программы.
            // Ответ штатный: сообщаем и даём повторить, в мониторинг не шлём
            this.restoreFilesReadyState();
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.folder_locked,
                'error'
            );
        } else {
            this.restoreFilesReadyState();
            this.repository.toast(
                this.repository.dictionary.filemanager.errors
                    .rename_folder_failed,
                'error'
            );
        }
    };

    onDeleteFolder = async (folderPath: string) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        if (!folderPath) {
            return;
        }

        if (!this.folderHasFiles(folderPath)) {
            this.pruneEphemeralFolders(folderPath);
            this.remapCurrentFolderAfterDelete(folderPath);
            this.track(Events.EVENT_FOLDER_DELETED, { count: 1 });
            return;
        }

        const project = this.repository.projectViewModelRepository.project();
        if (!project) {
            return;
        }

        this.repository.ideViewModelRepository.setGetFilesRequestState(
            'loading'
        );
        const result = await this.rpi.deleteFolderRequest(
            folderPath,
            project.projectId
        );
        if (
            this.repository.projectViewModelRepository.project()?.projectId !==
            project.projectId
        ) {
            return;
        }
        if (result.isUnauth) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.sessionExpired,
                'error'
            );
            this.ideService.resetEditor();
            this.restoreFilesReadyState();
            return;
        }
        if (result.isOk) {
            this.track(Events.EVENT_FOLDER_DELETED, { count: 1 });
            for (const fileName of [
                this.repository.ideViewModelRepository.activeTextFile(),
                this.repository.ideViewModelRepository.activeImageFile(),
            ]) {
                if (fileName?.startsWith(`${folderPath}/`)) {
                    this.textFileEditorService.onOpenFileDeleted(fileName);
                }
            }
            this.pruneEphemeralFolders(folderPath);
            this.remapCurrentFolderAfterDelete(folderPath);
            await this.loaderService.loadFiles(project.projectId);
        } else {
            this.restoreFilesReadyState();
        }
    };

    /**
     * Ссылки на переименованный файл или папку правятся прямо в программе.
     * GH-295: сохранение отправляет только изменённую программу, поэтому
     * правка отмечается и уходит сразу, а не со следующей правкой человека
     */
    private saveRenamedReferences = (renamed: RenamedPath) => {
        const files = this.repository.projectViewModelRepository.files();
        const context = {
            projectId:
                this.repository.projectViewModelRepository.project()?.projectId,
            otherFilePaths: files.map((file) => file.fileName),
        };
        if (
            !this.programService.replaceInSegments((text) =>
                replaceFileReferences(text, renamed, context)
            )
        ) {
            return;
        }
        this.repository.ideViewModelRepository.markProgramChanged();
        this.ideService.onProgramUpdated();
        void this.loaderService.segmentEditorSaveProgram();
    };

    private restoreFilesReadyState = () => {
        this.repository.ideViewModelRepository.setGetFilesRequestState('ok');
    };

    onDeleteFile = async (fileName: string) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        const project = this.repository.projectViewModelRepository.project();
        if (!project) {
            return;
        }
        this.repository.ideViewModelRepository.setGetFilesRequestState(
            'loading'
        );
        // 423: проект держит сохранение программы или прогон агента
        const result = await retryWhileLocked(() =>
            this.rpi.deleteFileRequest(fileName, project.projectId)
        );
        if (result.isUnauth) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.sessionExpired,
                'error'
            );
            this.ideService.resetEditor();
            this.restoreFilesReadyState();
        }
        // 404: файла уже нет, например его удалили в другой вкладке
        if (result.isOk || result.code === 404) {
            if (result.isOk) {
                this.track(Events.EVENT_FILE_DELETED, {
                    count: 1,
                    ext: fileExtension(fileName),
                });
            }
            this.textFileEditorService.onOpenFileDeleted(fileName);
            await this.loaderService.loadFiles(project.projectId);
        } else if (!result.isUnauth) {
            // раньше отказ проходил молча: файл оставался, а человек не знал почему
            this.restoreFilesReadyState();
            this.repository.toast(
                result.code === HTTP_LOCKED
                    ? this.repository.dictionary.projects.errors.project_busy
                    : this.repository.dictionary.filemanager.errors
                          .delete_file_failed,
                'error'
            );
        }
    };

    onConfirmDeleteFiles = async () => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        const files =
            this.repository.settingsViewModelRepository.filesToDelete();
        if (!files?.length) {
            this.repository.settingsViewModelRepository.setFilesToDelete([]);
            return;
        }
        const project = this.repository.projectViewModelRepository.project();
        if (!project) {
            this.repository.settingsViewModelRepository.setFilesToDelete([]);
            return;
        }
        this.repository.ideViewModelRepository.setGetFilesRequestState(
            'loading'
        );
        let deleted = 0;
        let failed = false;
        for (const file of files) {
            // 423: проект держит сохранение программы или прогон агента
            const result = await retryWhileLocked(() =>
                this.rpi.deleteFileRequest(file.fileName, project.projectId)
            );
            if (result.code === HTTP_LOCKED) {
                // часть файлов могла уже удалиться: список берём с сервера
                this.repository.toast(
                    this.repository.dictionary.projects.errors.project_busy,
                    'error'
                );
                break;
            }
            if (result.isUnauth) {
                this.repository.toast(
                    this.repository.dictionary.filemanager.errors
                        .sessionExpired,
                    'error'
                );
                this.ideService.resetEditor();
                this.repository.settingsViewModelRepository.setFilesToDelete(
                    []
                );
                this.restoreFilesReadyState();
                return;
            }
            if (result.code === 404) {
                this.repository.toast(
                    this.repository.dictionary.filemanager.errors.notFound,
                    'error'
                );
                this.repository.settingsViewModelRepository.setFilesToDelete(
                    []
                );
                this.restoreFilesReadyState();
                return;
            }
            if (result.isOk) {
                deleted++;
                this.textFileEditorService.onOpenFileDeleted(file.fileName);
            } else {
                failed = true;
            }
        }
        // раньше отказ сервера проходил молча, а в аналитику шли все файлы
        if (failed) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors
                    .delete_file_failed,
                'error'
            );
        }
        if (deleted) {
            this.track(Events.EVENT_FILE_DELETED, { count: deleted });
        }
        await this.loaderService.loadFiles(project.projectId);
        this.repository.settingsViewModelRepository.setFilesToDelete([]);
    };

    onCancelDeleteFiles = () => {
        this.repository.settingsViewModelRepository.setFilesToDelete([]);
    };

    private renameFilePath = async (oldName: string, newName: string) => {
        const project = this.repository.projectViewModelRepository.project();
        if (!project || oldName === newName) {
            return;
        }
        // GH-188: имя файла, удалённого агентом, человек занял сам, и удаление этим решено
        if (
            this.hunkService &&
            !(await this.hunkService.acceptDeletionOfFileName(newName))
        ) {
            return;
        }
        this.repository.ideViewModelRepository.setGetFilesRequestState(
            'loading'
        );
        const result = await this.rpi.renameFileRequest(
            oldName,
            newName,
            project.projectId
        );
        if (result.isUnauth) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.sessionExpired,
                'error'
            );
            this.ideService.resetEditor();
            this.restoreFilesReadyState();
        }
        if (result.isOk) {
            this.track(Events.EVENT_FILE_RENAMED, {
                ext: fileExtension(newName),
            });
            this.saveRenamedReferences({
                from: oldName,
                to: newName,
                kind: 'file',
            });
            await this.textFileEditorService.onOpenFilePathChanged(
                oldName,
                newName
            );
            await this.loaderService.loadFiles(project.projectId);
        } else if (result.code === 400) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.bad_name,
                'error'
            );
            this.restoreFilesReadyState();
        } else if (result.code === 417) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.fileAlreadyExists,
                'error'
            );
            this.restoreFilesReadyState();
        } else if (!result.isUnauth) {
            this.restoreFilesReadyState();
            this.repository.toast(
                this.repository.dictionary.filemanager.errors
                    .rename_file_failed,
                'error'
            );
        }
    };

    onFileNameChanged = async (oldName: string, newName: string) => {
        if (this.editingLock.rejectEdit()) {
            return;
        }
        this.repository.settingsViewModelRepository.setEditModeForFilename(
            false
        );
        const oldParentPath = oldName.includes('/')
            ? oldName.slice(0, oldName.lastIndexOf('/'))
            : '';
        const newParentPath = newName.includes('/')
            ? newName.slice(0, newName.lastIndexOf('/'))
            : '';
        const newFileName = newName.includes('/')
            ? newName.slice(newName.lastIndexOf('/') + 1)
            : newName;
        const normalizedName = normalizeFileTreeNodeName(newFileName);
        if (!normalizedName || oldParentPath !== newParentPath) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.bad_name,
                'error'
            );
            return;
        }

        const normalizedNewPath = oldParentPath
            ? `${oldParentPath}/${normalizedName}`
            : normalizedName;
        await this.renameFilePath(oldName, normalizedNewPath);
    };

    onFileRenameButtonClicked = () => {
        this.repository.settingsViewModelRepository.setEditModeForFilename(
            true
        );
    };

    private resolveCurrentFolderPath = (): string => {
        const current =
            this.repository.settingsViewModelRepository.currentFolderPath();
        if (!current) {
            return '';
        }
        const ephemeralFolders =
            this.repository.settingsViewModelRepository.ephemeralFolders();
        const folderExists =
            ephemeralFolders.includes(current) ||
            this.repository.projectViewModelRepository
                .files()
                .some(
                    (file) =>
                        file.fileName === current ||
                        file.fileName.startsWith(`${current}/`)
                );
        if (!folderExists) {
            this.repository.settingsViewModelRepository.setCurrentFolderPath(
                ''
            );
            return '';
        }
        return current;
    };
}
