import { useDispatch, useSelector } from 'react-redux';
import { useEffect, useRef, useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import classNames from 'classnames';
import { InterfaceTourAnchorClassnames } from '../../../../../../components/tour/helpers';
import { HistoryChangerIcon } from '../../../../../../icons';
import { CheckIcon, SparkleIcon, WarningIcon } from '../../../../../../icons';

import './style.scss';
import { AppDispatch, StorageState } from '../../../../../../store';
import { controller } from '../../../../../../../main.tsx';
import { useDictionary } from '../../../../../../store/selectors/translations';
import { hotkeyHint } from '../../../../hotkeys/hint.ts';

export const HistoryButtons = () => {
    const dispatch = useDispatch<AppDispatch>();
    const actions = useSelector(useDictionary).hotkeys.actions;
    const undoEnabled = useSelector(
        (state: StorageState) => state.ide.undoEnabled
    );
    const redoEnabled = useSelector(
        (state: StorageState) => state.ide.redoEnabled
    );
    const isAuth = useSelector(
        (state: StorageState) => state.user.isAuthenticated
    );
    const saveProjectRequestState = useSelector(
        (state: StorageState) => state.ide.saveProjectRequestState
    );
    const saveTextFileRequestState = useSelector(
        (state: StorageState) => state.ide.saveTextFileRequestState
    );
    const activeTextFile = useSelector(
        (state: StorageState) => state.ide.activeTextFile
    );
    const projectBusy = useSelector(
        (state: StorageState) => state.chat.projectBusy
    );
    const busyHint = useSelector(useDictionary).agent_chat.project_busy_save;
    const saveRequestState = activeTextFile
        ? saveTextFileRequestState
        : saveProjectRequestState;

    // Показываем спиннер минимум 500 мс
    const [showLoading, setShowLoading] = useState(false);
    const loadingStartRef = useRef<number | null>(null);
    const hideTimerRef = useRef<number | null>(null);

    useEffect(() => {
        if (saveRequestState === 'loading') {
            loadingStartRef.current = performance.now();
            if (hideTimerRef.current) {
                clearTimeout(hideTimerRef.current);
                hideTimerRef.current = null;
            }
            queueMicrotask(() => setShowLoading(true));
            return;
        }

        // Если выходим из loading — ждём минимум 500 мс общего времени
        if (showLoading) {
            const startedAt = loadingStartRef.current ?? performance.now();
            const elapsed = performance.now() - startedAt;
            const remain = 500 - elapsed;
            if (remain > 0) {
                hideTimerRef.current = window.setTimeout(() => {
                    setShowLoading(false);
                    hideTimerRef.current = null;
                }, remain);
            } else {
                queueMicrotask(() => setShowLoading(false));
            }
        } else {
            queueMicrotask(() => setShowLoading(false));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [saveRequestState]);

    useEffect(() => {
        return () => {
            if (hideTimerRef.current) {
                clearTimeout(hideTimerRef.current);
            }
        };
    }, []);

    useHotkeys(
        'mod+z',
        (e) => {
            e?.preventDefault();
            e?.stopPropagation();
            dispatch(controller.onPrevVersionButtonClickedRequest());
        },
        {
            enableOnFormTags: true,
            enableOnContentEditable: true,
            preventDefault: true,
        }
    );
    useHotkeys(
        'ctrl+y, mod+shift+z',
        (e) => {
            e?.preventDefault();
            e?.stopPropagation();
            dispatch(controller.onNextVersionButtonClickedRequest());
        },
        {
            enableOnFormTags: true,
            enableOnContentEditable: true,
            preventDefault: true,
        }
    );

    return (
        <div
            className={classNames(
                InterfaceTourAnchorClassnames.HistoryCodeIde,
                'history-code-header-container'
            )}
        >
            <div
                onClick={() =>
                    dispatch(controller.onPrevVersionButtonClickedRequest())
                }
                {...hotkeyHint('undo', actions.undo)}
                className={classNames('history-button revert', {
                    disabled: !undoEnabled,
                })}
            >
                <HistoryChangerIcon />
            </div>
            <div
                onClick={() =>
                    dispatch(controller.onNextVersionButtonClickedRequest())
                }
                {...hotkeyHint('redo', actions.redo)}
                className={classNames('history-button', {
                    disabled: !redoEnabled,
                })}
            >
                <HistoryChangerIcon />
            </div>
            {isAuth && (
                <div className="save-status" aria-label="save-status">
                    {(() => {
                        // GH-337: под замком чужого прогона ни «сохранено», ни ошибка не правда
                        if (projectBusy) {
                            return (
                                <div
                                    className="center-icon save-status__busy"
                                    title={busyHint}
                                    role="img"
                                    aria-label={busyHint}
                                >
                                    <SparkleIcon />
                                </div>
                            );
                        }
                        if (showLoading) {
                            return (
                                <span className="ide-clone-spinner center-icon" />
                            );
                        }
                        if (saveRequestState === 'error') {
                            return (
                                <div className="center-icon">
                                    <WarningIcon />
                                </div>
                            );
                        }
                        return (
                            <div className="center-icon">
                                <CheckIcon />
                            </div>
                        );
                    })()}
                </div>
            )}
        </div>
    );
};
