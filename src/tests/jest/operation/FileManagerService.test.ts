import {
    matchRepositorySnapshot,
    mockAuthenticatedStartup,
    mockContext,
    mockUserInfoForUnauthorized,
    withoutLockPauses,
} from '../common.ts';
import { en } from '../../../viewModel/dictionaries/en.ts';
import { Events } from '../../../model/service/ObserverService.ts';

/*
Сценарий:
1. Заходим на сайт с авторизацией
2. переходим на дефолтный проект
3. Нажимаем кнопку файлового менеджера
4. открывается файловый менеджер
 */
test('file-manager-test-onFolderButtonClicked-authorized', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);

    await startupService.onAppStartup();

    await fileManagerService.onFolderButtonClicked();

    expect(repository.settingsViewModelRepository.showFileManager()).toBe(true);

    matchRepositorySnapshot(repository);
});

/*
Сценарий:
1. Заходим на сайт как инкогнито
2. переходим на дефолтный проект
3. Нажимаем кнопку файлового менеджера
4. открывается панель логина
 */
test('file-manager-test-onFolderButtonClicked-unauthorized-on-default', async () => {
    const { startupService, fileManagerService, repository, rpi } =
        mockContext();
    mockUserInfoForUnauthorized(rpi);
    await startupService.onAppStartup();
    await fileManagerService.onFolderButtonClicked();

    expect(repository.authViewModelRepository.currentView()).toBe('login');

    matchRepositorySnapshot(repository);
});

test('file-manager-test-onUploadFiles-csv-with-empty-mime', async () => {
    const { startupService, fileManagerService, rpi } = mockContext();
    mockAuthenticatedStartup(rpi);

    await startupService.onAppStartup();

    rpi.uploadFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    const file = new File(['x,y\n1,2\n'], 'Frequency.csv', { type: '' });

    await fileManagerService.onUploadFiles([file]);

    expect(rpi.uploadFileRequest).toHaveBeenCalledTimes(1);
});

// GH-321: на слишком большой файл сервер отвечает 413, сообщение и событие берутся из ответа
test('file-manager-test-onUploadFiles-413-shows-too-big-and-tracks-it', async () => {
    const {
        startupService,
        fileManagerService,
        rpi,
        repository,
        observerService,
    } = mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.uploadFileRequest = jest.fn().mockResolvedValue({
        code: 413,
        body: '',
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');
    const onEvent = jest.spyOn(observerService, 'onEvent');
    const file = new File(['%PDF-1.4'], 'scan.pdf', {
        type: 'application/pdf',
    });
    Object.defineProperty(file, 'size', { value: 12 * 1048576 });

    expect(await fileManagerService.onUploadFiles([file])).toEqual([]);

    expect(rpi.uploadFileRequest).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith('The file is too large', 'error');
    expect(onEvent).toHaveBeenCalledWith(
        Events.EVENT_FILE_UPLOAD_REJECTED,
        expect.objectContaining({
            reason: 'too_big',
            extension: 'pdf',
            size: 12 * 1048576,
        })
    );
});

test('file-manager-test-onUploadFiles-with-folder-prefix', async () => {
    const { startupService, fileManagerService, rpi } = mockContext();
    mockAuthenticatedStartup(rpi);

    await startupService.onAppStartup();

    rpi.uploadFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    const file = new File(['x,y\n1,2\n'], 'note.txt', { type: 'text/plain' });

    await fileManagerService.onUploadFiles([file], 'my_folder');

    expect(rpi.uploadFileRequest).toHaveBeenCalledWith(
        expect.any(FormData),
        expect.any(String),
        'my_folder/note.txt'
    );
});

test('file-manager-test-onUploadFiles-with-empty-folder-prefix', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);

    await startupService.onAppStartup();
    repository.settingsViewModelRepository.setCurrentFolderPath('old_folder');

    rpi.uploadFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    const file = new File(['x,y\n1,2\n'], 'note.txt', { type: 'text/plain' });

    await fileManagerService.onUploadFiles([file], '');

    expect(rpi.uploadFileRequest).toHaveBeenCalledWith(
        expect.any(FormData),
        expect.any(String),
        'note.txt'
    );
});

test('file-manager-test-onUploadFiles-resets-stale-current-folder', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);

    await startupService.onAppStartup();
    repository.settingsViewModelRepository.setCurrentFolderPath(
        'removed_folder'
    );

    rpi.uploadFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    const file = new File(['x,y\n1,2\n'], 'note.txt', { type: 'text/plain' });

    await fileManagerService.onUploadFiles([file]);

    expect(repository.settingsViewModelRepository.currentFolderPath()).toBe('');
    expect(rpi.uploadFileRequest).toHaveBeenCalledWith(
        expect.any(FormData),
        expect.any(String),
        'note.txt'
    );
});

test('file-manager-test-onUploadFiles-rejects-invalid-file-name', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.uploadFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
    const file = new File(['x,y\n1,2\n'], 'a/.txt', { type: 'text/plain' });
    const toastSpy = jest.spyOn(repository, 'toast');

    await fileManagerService.onUploadFiles([file]);

    expect(rpi.uploadFileRequest).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.bad_name,
        'error'
    );
    expect(repository.ideViewModelRepository.getFilesRequestState()).toBe('ok');
});

test('file-manager-test-onFileNameChanged-updates-open-text-file', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);

    await startupService.onAppStartup();

    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
    rpi.uploadFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    repository.ideViewModelRepository.setActiveTextFile('note.txt');
    repository.ideViewModelRepository.setTextFileContent('edited content');

    await fileManagerService.onFileNameChanged('note.txt', 'renamed.txt');

    expect(repository.ideViewModelRepository.activeTextFile()).toBe(
        'renamed.txt'
    );
    expect(rpi.uploadFileRequest).toHaveBeenCalledWith(
        expect.any(FormData),
        expect.any(String),
        'renamed.txt'
    );
});

test('file-manager-test-onFileNameChanged-rejects-path-in-file-name', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');

    await fileManagerService.onFileNameChanged('note.txt', 'a/.txt');

    expect(rpi.renameFileRequest).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.bad_name,
        'error'
    );
});

test('file-manager-test-onDeleteFile-closes-active-text-file-editor', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.deleteFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    repository.ideViewModelRepository.setActiveTextFile('folder/note.txt');
    repository.ideViewModelRepository.setTextFileContent('edited content');
    repository.ideViewModelRepository.setLoadTextFileRequestState('ok');
    repository.ideViewModelRepository.setSaveTextFileRequestState('ok');

    await fileManagerService.onDeleteFile('folder/note.txt');

    expect(repository.ideViewModelRepository.activeTextFile()).toBe(null);
    expect(repository.ideViewModelRepository.textFileContent()).toBe('');
    expect(repository.ideViewModelRepository.loadTextFileRequestState()).toBe(
        'unknown'
    );
    expect(repository.ideViewModelRepository.saveTextFileRequestState()).toBe(
        'unknown'
    );
});

test('file-manager-test-onDeleteFile-closes-active-image-preview', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.deleteFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    repository.ideViewModelRepository.setActiveImageFile('folder/chart.png');

    await fileManagerService.onDeleteFile('folder/chart.png');

    expect(repository.ideViewModelRepository.activeImageFile()).toBe(null);
});

test('file-manager-test-onFileNameChanged-shows-bad-name-for-400', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 400,
        body: '',
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');

    await fileManagerService.onFileNameChanged('note.txt', 'renamed.txt');

    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.bad_name,
        'error'
    );
    expect(repository.ideViewModelRepository.getFilesRequestState()).toBe('ok');
});

test('file-manager-test-onFileNameChanged-shows-file-exists-for-417', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 417,
        body: '',
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');

    await fileManagerService.onFileNameChanged('note.txt', 'renamed.txt');

    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.fileAlreadyExists,
        'error'
    );
    expect(repository.ideViewModelRepository.getFilesRequestState()).toBe('ok');
});

test('file-manager-test-onFileNameChanged-rejects-too-long-file-name', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');
    const tooLongName = `${'a'.repeat(256)}.txt`;

    await fileManagerService.onFileNameChanged('note.txt', tooLongName);

    expect(rpi.renameFileRequest).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.bad_name,
        'error'
    );
});

test('file-manager-test-onFileNameChanged-shows-english-bad-name-for-400', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();
    repository.dictionary = en;

    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 400,
        body: 'Название содержит недопустимые символы',
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');

    await fileManagerService.onFileNameChanged('note.txt', 'renamed.txt');

    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.bad_name,
        'error'
    );
});

test('file-manager-test-onFileNameChanged-shows-english-file-exists-for-417', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();
    repository.dictionary = en;

    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 417,
        body: '',
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');

    await fileManagerService.onFileNameChanged('note.txt', 'renamed.txt');

    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.fileAlreadyExists,
        'error'
    );
});

test('file-manager-test-onFileNameChanged-shows-rename-error-for-500', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 500,
        body: '',
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');

    await fileManagerService.onFileNameChanged('note.txt', 'renamed.txt');

    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.rename_file_failed,
        'error'
    );
    expect(repository.ideViewModelRepository.getFilesRequestState()).toBe('ok');
});

/*
Сценарий: переименование папки пересеклось с другой операцией.
Сервер отвечает 423 с пустым телом: это штатная блокировка, а не сбой.
Пользователь должен увидеть, что папка занята, и повторить
*/
test('переименование папки при 423 сообщает, что папка занята', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();

    repository.projectViewModelRepository.setFiles([
        {
            autogenerated: false,
            fileName: 'scenario-folder/report.tex',
            url: 'https://files.labkeeper.io/scenario-folder/report.tex',
        },
    ]);
    rpi.renameFolderRequest = jest.fn().mockResolvedValue({
        code: 423,
        body: '',
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    });
    const toastSpy = jest.spyOn(repository, 'toast');

    await fileManagerService.onRenameFolder(
        'scenario-folder',
        'renamed-scenario-folder'
    );

    expect(toastSpy).toHaveBeenCalledWith(
        en.filemanager.errors.folder_locked,
        'error'
    );
    expect(toastSpy).not.toHaveBeenCalledWith(
        en.filemanager.errors.rename_folder_failed,
        'error'
    );
});

// GH-188: человек назвал файл именем того, что удалил агент
test('file-manager-rename-to-a-name-the-agent-deleted-accepts-the-deletion-first', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();
    const calls: string[] = [];
    rpi.deleteHunkRequest = jest.fn().mockImplementation(async () => {
        calls.push('accept deletion');
        return {
            code: 200,
            body: {},
            isOk: true,
            isUnauth: false,
            isForbidden: false,
        };
    });
    rpi.renameFileRequest = jest.fn().mockImplementation(async () => {
        calls.push('rename');
        return {
            code: 200,
            body: '',
            isOk: true,
            isUnauth: false,
            isForbidden: false,
        };
    });
    rpi.listHunksRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: { hunks: [] },
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
    repository.ideViewModelRepository.setHunks([
        { id: 'del', type: 'deleteFile', fileName: 'new.txt', text: 'old' },
    ]);

    await fileManagerService.onFileNameChanged('note.txt', 'new.txt');

    // иначе приём удаления пришёлся бы уже на новый файл
    expect(calls).toEqual(['accept deletion', 'rename']);
});

test('file-manager-rename-waits-when-the-deletion-could-not-be-accepted', async () => {
    const { startupService, fileManagerService, rpi, repository } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();
    rpi.deleteHunkRequest = jest.fn().mockResolvedValue({
        code: 500,
        body: {},
        isOk: false,
        isUnauth: false,
        isForbidden: false,
    });
    rpi.renameFileRequest = jest.fn();
    repository.ideViewModelRepository.setHunks([
        { id: 'del', type: 'deleteFile', fileName: 'new.txt', text: 'old' },
    ]);

    await fileManagerService.onFileNameChanged('note.txt', 'new.txt');

    expect(rpi.renameFileRequest).not.toHaveBeenCalled();
});

const deleteFileResult = (code: number) => ({
    code,
    body: {},
    isOk: code < 300,
    isUnauth: code === 401,
    isForbidden: code === 403,
});

async function openTextFileBeforeDelete(...codes: number[]) {
    const context = mockContext();
    const { startupService, rpi, repository } = context;
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();
    const answers = [...codes];
    rpi.deleteFileRequest = jest.fn(async () =>
        deleteFileResult(answers.length > 1 ? answers.shift()! : answers[0])
    );
    repository.ideViewModelRepository.setActiveTextFile('note.txt');
    const toastSpy = jest.spyOn(repository, 'toast');
    const listFiles = jest.spyOn(rpi, 'listFilesRequest');
    return { ...context, toastSpy, listFiles };
}

// Sentry 33cdd0a8: файл удаляли, пока сервер держал проект под сохранением
test('file-manager-test-onDeleteFile-waits-out-a-short-lock', async () => {
    const { fileManagerService, rpi, repository, toastSpy } =
        await openTextFileBeforeDelete(423, 200);

    await withoutLockPauses(() => fileManagerService.onDeleteFile('note.txt'));

    expect(rpi.deleteFileRequest).toHaveBeenCalledTimes(2);
    expect(toastSpy).not.toHaveBeenCalled();
    expect(repository.ideViewModelRepository.activeTextFile()).toBe(null);
});

test('file-manager-test-onDeleteFile-reports-a-busy-project', async () => {
    const { fileManagerService, rpi, repository, toastSpy } =
        await openTextFileBeforeDelete(423);

    await withoutLockPauses(() => fileManagerService.onDeleteFile('note.txt'));

    // запрос и два повтора
    expect(rpi.deleteFileRequest).toHaveBeenCalledTimes(3);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.projects.errors.project_busy,
        'error'
    );
    expect(repository.ideViewModelRepository.activeTextFile()).toBe('note.txt');
});

// раньше отказ проходил молча: файл оставался в дереве без объяснений
test('file-manager-test-onDeleteFile-reports-a-server-failure', async () => {
    const { fileManagerService, rpi, repository, toastSpy } =
        await openTextFileBeforeDelete(500);

    await fileManagerService.onDeleteFile('note.txt');

    expect(rpi.deleteFileRequest).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.delete_file_failed,
        'error'
    );
    expect(repository.ideViewModelRepository.getFilesRequestState()).toBe('ok');
});

test('file-manager-test-onDeleteFile-treats-404-as-already-deleted', async () => {
    const { fileManagerService, repository, toastSpy, listFiles } =
        await openTextFileBeforeDelete(404);
    listFiles.mockClear();

    await fileManagerService.onDeleteFile('note.txt');

    expect(toastSpy).not.toHaveBeenCalled();
    expect(repository.ideViewModelRepository.activeTextFile()).toBe(null);
    expect(listFiles).toHaveBeenCalledTimes(1);
});

test('file-manager-test-onConfirmDeleteFiles-stops-on-a-busy-project', async () => {
    const { fileManagerService, rpi, repository, toastSpy, listFiles } =
        await openTextFileBeforeDelete(423);
    repository.settingsViewModelRepository.setFilesToDelete([
        { fileName: 'note.txt', url: '', autogenerated: false },
        { fileName: 'other.txt', url: '', autogenerated: false },
    ]);
    listFiles.mockClear();

    await withoutLockPauses(() => fileManagerService.onConfirmDeleteFiles());

    // второй файл упёрся бы в тот же замок, о занятости говорим один раз
    expect(rpi.deleteFileRequest).toHaveBeenCalledTimes(3);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.projects.errors.project_busy,
        'error'
    );
    expect(repository.settingsViewModelRepository.filesToDelete()).toEqual([]);
    expect(listFiles).toHaveBeenCalledTimes(1);
});

test('file-manager-test-onConfirmDeleteFiles-reports-a-server-failure', async () => {
    const { fileManagerService, rpi, repository, toastSpy } =
        await openTextFileBeforeDelete(200, 500);
    repository.settingsViewModelRepository.setFilesToDelete([
        { fileName: 'note.txt', url: '', autogenerated: false },
        { fileName: 'other.txt', url: '', autogenerated: false },
    ]);

    await fileManagerService.onConfirmDeleteFiles();

    expect(rpi.deleteFileRequest).toHaveBeenCalledTimes(2);
    expect(toastSpy).toHaveBeenCalledWith(
        repository.dictionary.filemanager.errors.delete_file_failed,
        'error'
    );
});

// GH-295: сохранение отправляет только изменённую программу, поэтому ссылки на
// переименованный файл уходят на сервер сразу, а не со следующей правкой
test('file-manager-rename-saves-the-program-with-the-new-name-at-once', async () => {
    const { startupService, fileManagerService, rpi, programService } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();
    programService.setNewProgram({
        segments: [
            {
                id: 1,
                type: 'latex',
                text: '\\includegraphics{plot.png}',
                parameters: { visible: true },
            },
            {
                id: 2,
                type: 'latex',
                text: 'Без картинки',
                parameters: { visible: true },
            },
        ],
        parameters: { roundStrategy: 'noRound' },
    });
    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
    rpi.saveProgramRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: {},
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    await fileManagerService.onFileNameChanged('plot.png', 'graph.png');

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rpi.saveProgramRequest).toHaveBeenCalledTimes(1);
    const [, saved] = (rpi.saveProgramRequest as jest.Mock).mock.calls[0];
    expect(saved.segments[0].text).toBe('\\includegraphics{graph.png}');

    // файл, на который программа не ссылается, её не трогает
    await fileManagerService.onFileNameChanged('data.csv', 'table.csv');
    expect(rpi.saveProgramRequest).toHaveBeenCalledTimes(1);
});

test('file-manager-folder-rename-saves-the-program-with-the-new-path-at-once', async () => {
    const {
        startupService,
        fileManagerService,
        rpi,
        programService,
        repository,
    } = mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();
    programService.setNewProgram({
        segments: [
            {
                id: 1,
                type: 'latex',
                text: '\\includegraphics{img/plot.png}',
                parameters: { visible: true },
            },
        ],
        parameters: { roundStrategy: 'noRound' },
    });
    repository.projectViewModelRepository.setFiles([
        { autogenerated: false, fileName: 'img/plot.png', url: '' },
    ]);
    rpi.renameFolderRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
    rpi.saveProgramRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: {},
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });

    await fileManagerService.onRenameFolder('img', 'pics');

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rpi.saveProgramRequest).toHaveBeenCalledTimes(1);
    const [, saved] = (rpi.saveProgramRequest as jest.Mock).mock.calls[0];
    expect(saved.segments[0].text).toBe('\\includegraphics{pics/plot.png}');
});

// GH-347: ссылка на соседний файл с похожим именем не правится и программу не пересохраняет
test('file-manager-rename-leaves-references-to-similar-files-alone', async () => {
    const { startupService, fileManagerService, rpi, programService } =
        mockContext();
    mockAuthenticatedStartup(rpi);
    await startupService.onAppStartup();
    programService.setNewProgram({
        segments: [
            {
                id: 1,
                type: 'latex',
                text: '\\includegraphics{img/a.png}\n\\input{data.tex}',
                parameters: { visible: true },
            },
        ],
        parameters: { roundStrategy: 'noRound' },
    });
    rpi.renameFileRequest = jest.fn().mockResolvedValue({
        code: 200,
        body: '',
        isOk: true,
        isUnauth: false,
        isForbidden: false,
    });
    rpi.saveProgramRequest = jest.fn();

    await fileManagerService.onFileNameChanged('a.png', 'b.png');
    await fileManagerService.onFileNameChanged('a.tex', 'intro.tex');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(rpi.saveProgramRequest).not.toHaveBeenCalled();
    expect(programService.getCurrentProgram().segments[0].text).toBe(
        '\\includegraphics{img/a.png}\n\\input{data.tex}'
    );
});
