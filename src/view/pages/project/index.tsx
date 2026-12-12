import './style.scss';
import classNames from 'classnames';
import { useCallback, useEffect, useRef } from 'react';
import { Editor } from './editor';
import { Viewer } from './viewer';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { FileManager } from './fileManager';
import { AppDispatch, StorageState } from '../../store';
import { useHotkeys } from 'react-hotkeys-hook';
import { controller } from '../../../main.tsx';
import { DeleteFilesModal } from './modals/delete-files';
import { useLeavePageConfirmation } from '../../hooks/useLeavePageConfirmation';
import { useLeaveRouteConfirmation } from '../../hooks/useLeaveRouteConfirmation';
import {
    readIsAgentRunning,
    useCurrentProject,
    useHasUnsavedChanges,
    useIsAgentRunning,
    useIsProjectReadonly,
    useMobileView,
} from '../../store/selectors/program';
import { useDictionary } from '../../store/selectors/translations';
import { useIsMobile } from '../../hooks/useMobile';
import { setMobileView, setViewerTab } from '../../store/slices/settings';
import { refreshCodeMirrorLayout } from '../../utils/refreshCodeMirrorLayout';
import { useHunkActionHandler } from '../../hooks/useHunkEditorSync';
import {
    useAgentModeNavigation,
    useAgentModeTracking,
    useMobileAgentModeRedirect,
} from '../../hooks/useAgentMode';
import { AgentModePane } from './agentMode';
import { useProjectHotkeys } from './hotkeys/useProjectHotkeys.ts';
import { HotkeysHelpModal } from './hotkeys/HotkeysHelp.tsx';
import { HotkeyTooltip } from './hotkeys/HotkeyTooltip.tsx';

export const ProjectPage = () => {
    useHunkActionHandler();
    const dispatch = useDispatch<AppDispatch>();
    const isMobile = useIsMobile();
    const { isAgentMode, leaveAgentMode } = useAgentModeNavigation();
    useAgentModeTracking();
    useMobileAgentModeRedirect();
    const mobileView = useSelector(useMobileView);
    const activeTextFile = useSelector(
        (state: StorageState) => state.ide.activeTextFile
    );
    const hasUnsavedChanges = useSelector(useHasUnsavedChanges);
    const isAgentRunning = useSelector(useIsAgentRunning);
    const dictionary = useSelector(useDictionary);
    const pdfUpdated = useSelector(
        (state: StorageState) => state.ide.pdfUpdated
    );
    const pdfUri = useSelector((state: StorageState) => state.project.pdfUri);
    const project = useSelector(useCurrentProject);
    const getProjectRequestState = useSelector(
        (state: StorageState) => state.ide.getProjectRequestState
    );
    const prevPdfUpdatedRef = useRef(pdfUpdated);
    const wasAgentRunningRef = useRef(isAgentRunning);
    const initialViewProjectIdRef = useRef<string | null>(null);
    const initialPdfViewAppliedRef = useRef(false);
    const store = useStore<StorageState>();
    const isAgentRunningNow = useCallback(
        () => readIsAgentRunning(store.getState()),
        [store]
    );

    // прогон агента идёт и без авторизации, поэтому условия складываются
    useLeavePageConfirmation(hasUnsavedChanges || isAgentRunning);
    // несохранённые изменения сюда не берём: автосохранение висит секунду,
    // и вопрос на каждый переход был бы издевательством
    useLeaveRouteConfirmation(
        isAgentRunningNow,
        dictionary.agent_chat.leave_confirm
    );

    // уход со страницы проекта гасит сокет агента: слушать чужую ленту незачем.
    // GH-337: уход гасит и ожидание чужого прогона, поэтому страница, показанная
    // снова, заново спрашивает, не занят ли проект
    useEffect(() => {
        dispatch(controller.onProjectPageShownRequest());
        return () => {
            dispatch(controller.onProjectPageLeftRequest());
        };
    }, [dispatch]);

    // GH-337: на скрытой вкладке опрос статуса агента стоит, а при возврате
    // проверяем, не занят ли проект прогоном другой вкладки
    useEffect(() => {
        const onVisibilityChange = () =>
            dispatch(
                controller.onPageVisibilityChangedRequest({
                    visible: document.visibilityState !== 'hidden',
                })
            );
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () =>
            document.removeEventListener(
                'visibilitychange',
                onVisibilityChange
            );
    }, [dispatch]);

    useEffect(() => {
        if (!isMobile || mobileView !== 'editor') {
            return;
        }

        refreshCodeMirrorLayout();
    }, [isMobile, mobileView]);

    // на телефоне редактор и результат скрыты за чатом: после прогона агента открываем собранный документ или последнюю правку
    useEffect(() => {
        const finished = wasAgentRunningRef.current && !isAgentRunning;
        wasAgentRunningRef.current = isAgentRunning;
        if (finished && isMobile) {
            dispatch(controller.onAgentFinishedOnPhoneRequest());
        }
    }, [dispatch, isAgentRunning, isMobile]);

    // После компиляции (PDF или MD) — показать результат
    useEffect(() => {
        if (pdfUpdated > prevPdfUpdatedRef.current) {
            dispatch(setViewerTab('pdf'));
            if (isMobile) {
                dispatch(setMobileView('pdf'));
            }
        }

        prevPdfUpdatedRef.current = pdfUpdated;
    }, [dispatch, isMobile, pdfUpdated]);

    // При открытии проекта с уже существующим PDF — сразу показать PDF
    useEffect(() => {
        if (!isMobile || getProjectRequestState !== 'ok') {
            return;
        }

        const projectId = project?.projectId;
        if (!projectId) {
            return;
        }

        if (initialViewProjectIdRef.current !== projectId) {
            initialViewProjectIdRef.current = projectId;
            initialPdfViewAppliedRef.current = false;
        }

        if (initialPdfViewAppliedRef.current) {
            return;
        }

        // Ждём появления pdfUri (lastPdf / файл из filemanager), затем один раз выбираем вкладку
        if (!pdfUri) {
            return;
        }

        initialPdfViewAppliedRef.current = true;
        // pdf собрал агент посреди прогона: экран чата не отнимаем
        if (isAgentRunning) {
            return;
        }
        dispatch(setViewerTab('pdf'));
        dispatch(setMobileView('pdf'));
    }, [
        dispatch,
        getProjectRequestState,
        isAgentRunning,
        isMobile,
        pdfUri,
        project?.projectId,
    ]);

    // На чужом проекте агента запускать некуда: сервер правок не примет, и
    // режим с одним агентом остался бы пустым. Возвращаем в обычный, как
    // только проект прочитан
    const isReadonly = useSelector(useIsProjectReadonly);
    useEffect(() => {
        if (isAgentMode && getProjectRequestState === 'ok' && isReadonly) {
            leaveAgentMode('readonly_project');
        }
    }, [getProjectRequestState, isAgentMode, isReadonly, leaveAgentMode]);

    /*
     * ACTIONS
     */

    // WHEN ESC CLICKED
    useHotkeys(
        'esc',
        () => dispatch(controller.onProjectPageEscButtonClickedRequest()),
        {
            enableOnFormTags: true,
            enabled: true,
            enableOnContentEditable: true,
            // список сочетаний закрывает своё окно сам, а поиск и панели за ним остаются.
            // Окно забирает фокус, поэтому смотрим на цель: состояние к этому слушателю уже может смениться
            ignoreEventWhen: (event) =>
                store.getState().settings.showHotkeysHelp ||
                (event.target instanceof Element &&
                    Boolean(
                        event.target
                            .closest('.modal-container-overlay')
                            ?.querySelector('.hotkeys-help')
                    )),
        }
    );

    useProjectHotkeys();

    useHotkeys(
        'mod+s',
        (e) => {
            e?.preventDefault();
            e?.stopPropagation();
            dispatch(controller.onTextFileSaveTimeoutRequest());
        },
        {
            enableOnFormTags: true,
            enabled: Boolean(activeTextFile),
            enableOnContentEditable: true,
            preventDefault: true,
        }
    );

    // В агентском режиме редактор и файлы не показываем: экран делят чат и PDF.
    // GH-279: режим только на компьютере, на телефоне агент это четвёртый экран
    if (isAgentMode) {
        return (
            <div
                className={classNames(
                    'project-container',
                    'project-container--agent'
                )}
            >
                <div
                    className={classNames(
                        'project-pane',
                        'project-pane--agent',
                        'project-pane--active'
                    )}
                >
                    <AgentModePane />
                </div>
                <div
                    className={classNames(
                        'project-pane',
                        'project-pane--pdf',
                        'project-pane--active'
                    )}
                >
                    <Viewer />
                </div>
                <DeleteFilesModal />
            </div>
        );
    }

    return (
        <div
            className={classNames('project-container', {
                'project-container--mobile': isMobile,
            })}
        >
            <div
                className={classNames('project-pane', 'project-pane--files', {
                    'project-pane--active': !isMobile || mobileView === 'files',
                })}
            >
                <FileManager />
            </div>
            <div
                className={classNames('project-pane', 'project-pane--editor', {
                    'project-pane--active':
                        !isMobile || mobileView === 'editor',
                })}
            >
                <Editor />
            </div>
            <div
                className={classNames('project-pane', 'project-pane--pdf', {
                    // чат живёт в той же колонке, что и результат компиляции
                    'project-pane--active':
                        !isMobile ||
                        mobileView === 'pdf' ||
                        mobileView === 'chat',
                })}
            >
                <Viewer />
            </div>
            <DeleteFilesModal />
            <HotkeysHelpModal />
            <HotkeyTooltip />
        </div>
    );
};

export default ProjectPage;
