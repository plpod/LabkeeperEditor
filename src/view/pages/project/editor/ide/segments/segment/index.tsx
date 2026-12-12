import CodeMirror, {
    Decoration,
    EditorView,
    ExternalChange,
    ReactCodeMirrorRef,
    StateEffect,
    StateField,
    Range,
} from '@uiw/react-codemirror';
import { Annotation, EditorSelection, type Extension } from '@codemirror/state';
import { langs } from '@uiw/codemirror-extensions-langs';
import { content, dom } from '@uiw/codemirror-extensions-events';
import { DecorationSet, lineNumbers, type ViewUpdate } from '@codemirror/view';
import {
    LegacyRef,
    memo,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';

import { CompileErrorResult } from '../../../../../../../model/domain';
import { resolveSegmentId } from '../../../../../../../viewModel/utils/segmentId.ts';
import { customLanguageSupport } from './customLanguage';
import { latex } from 'codemirror-lang-latex';
import {
    getLatexSpellcheckLint,
    getMarkdownSpellcheckLint,
} from './segmentSpellcheck';
import { segmentEditorSelectionGutterFix } from './segmentEditorSelectionGutterFix';
import { segmentEditorScaleLayoutSync } from './segmentEditorScaleLayoutSync';
import { LATEX_PASTE_FILTER } from './latexPasteFilter';
import { looksLikeLatexCode } from '../../../../../../../viewModel/utils/latexPaste.ts';
import { Events } from '../../../../../../../model/service/ObserverService.ts';

import './style.scss';

import { Typography } from '../../../../../../components/typography';
import { DropdownMenu } from '../../../../../../components/dropdownMenu';
import { ArrowUp, PlusIcon } from '../../../../../../icons';
import { AppDispatch, StorageState } from '../../../../../../store';
import {
    setActiveEditorLine,
    setEditorNavigationTarget,
    setPendingSegmentEditorCursor,
    setSynctexEditorPosition,
} from '../../../../../../store/slices/ide';
import {
    useIsEditingLocked,
    useIsProjectReadonly,
    useSearch,
} from '../../../../../../store/selectors/program';
import { useBlockedEditNotice } from '../../../../../../hooks/useBlockedEditNotice.ts';
import classNames from 'classnames';
import { colors } from '../../../../../../styles/colors';
import { DropdownMenuContent } from './dropdownMenuContent';
import { isFileDrag, segmentDropPosition } from './segmentFileDrop.ts';
import { SegmentParameterHunks } from '../parameters-hunk';
import { useDictionary } from '../../../../../../store/selectors/translations.ts';
import { controller } from '../../../../../../../main.tsx';
import { LRUMap } from 'lru_map';
import { useScrollableToActive } from '../../../../../../hooks/useScrollableToActive.ts';
import { useIsDelayedSegmentIsActive } from '../../../../../../hooks/useIsDelayedSegmentIsActive.ts';
import {
    focusIdeSegmentAtPoint,
    shouldPlaceCursorOnIdeSegmentClick,
} from '../ideSegmentDeactivate';
import { scrollIdeEditorLineToContainerTop } from '../ideSegmentEditorView';
import { SearchCurrentMatch } from '../../../../../../../viewModel/repository';
import { hunkEditorExtensions } from '../../../hunkEditorExtension.ts';
import { useSyncHunksToEditorView } from '../../../../../../hooks/useHunkEditorSync.ts';
import { selectSegmentHunkUiState } from '../../../../../../store/selectors/hunks.ts';
import { Segment } from '../../../../../../../model/domain';

const CURSOR_MAP_CAPACITY = 100;

/** Стабильная ссылка: иначе @uiw/react-codemirror на каждом рендере делает StateEffect.reconfigure и мигает подсветка. */
const SEGMENT_CODE_MIRROR_BASIC_SETUP = {
    lineNumbers: true,
    highlightSelectionMatches: false,
    highlightActiveLine: false,
    highlightActiveLineGutter: false,
    /** Текст и undo ведёт ProgramService (кнопка и Ctrl+Z в шапке). Встроенная history CM + historyKeymap дают второй Ctrl+Z и откатывают лишние правки. */
    history: false,
    historyKeymap: false,
} as const;

/** Пунктирный outline при фокусе — стандарт CM6; без min-height на .cm-editor заметен по краям. */
const SEGMENT_EDITOR_VIEW_THEME = EditorView.theme({
    '&.cm-editor.cm-focused': {
        outline: 'none',
    },
    '& .cm-activeLine, & .cm-activeLineGutter': {
        backgroundColor: 'transparent',
    },
});

const SEGMENT_CM_SPELLCHECK = EditorView.contentAttributes.of({
    spellcheck: 'true',
});

/** Для md Hunspell через @codemirror/lint; нативный spellcheck отключаем, чтобы не дублировать подчёркивания. */
const SEGMENT_CM_SPELLCHECK_OFF = EditorView.contentAttributes.of({
    spellcheck: 'false',
});

const setDecorationsEffect = StateEffect.define<DecorationSet>();

const NO_SEGMENTS: Segment[] = [];

// своя поправка тоже идёт с ExternalChange, и без метки защита отвечала бы сама себе
const staleValueRestored = Annotation.define<boolean>();

const decorationsField = StateField.define<DecorationSet>({
    create() {
        return Decoration.none;
    },
    update(decorations, transaction) {
        // При изменении документа старые диапазоны декораций должны быть
        // перемаплены в новые координаты, иначе CM может упасть на mapPos.
        const mappedDecorations = transaction.docChanged
            ? decorations.map(transaction.changes)
            : decorations;
        // Обновляем декорации, если есть эффект setDecorationsEffect
        for (const effect of transaction.effects) {
            if (effect.is(setDecorationsEffect)) {
                return effect.value;
            }
        }
        return mappedDecorations;
    },
    provide: (field) => EditorView.decorations.from(field),
});

let timeout: NodeJS.Timeout | null = null;

const lastDecorationSignatureByView = new WeakMap<EditorView, string>();

function computeDocKey(text: string): string {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) {
        // djb2 с XOR, быстрый и достаточно устойчивый для ключа
        hash = (hash * 33) ^ text.charCodeAt(i);
    }
    return `${text.length}:${hash >>> 0}`;
}

export const SegmentEditor = memo(
    (props: { index: number; isLast: boolean }) => {
        const segment = useSelector(
            (state: StorageState) =>
                state.project.currentProgram?.segments[props.index]
        ) as (Segment & { id?: number }) | undefined;
        // resolveSegmentId список не читает, id это позиция, а подписка на весь список перерисовывала бы все редакторы на каждое нажатие
        const segmentId = resolveSegmentId(NO_SEGMENTS, props.index);
        const ref = useRef<HTMLDivElement>(null);
        const editor = useRef<ReactCodeMirrorRef | undefined>();
        const getEditorView = useCallback(
            () => editor.current?.view ?? null,
            []
        );
        const [editorViewEpoch, setEditorViewEpoch] = useState(0);
        const segmentHunkUi = useSelector((state: StorageState) =>
            selectSegmentHunkUiState(state, segmentId)
        );
        const isAuthenticated = useSelector(
            (state: StorageState) => state.user.isAuthenticated
        );
        const {
            newSegmentHunkGroup,
            segmentHunkIds,
            isPending: newSegmentHunkPending,
        } = segmentHunkUi;
        useSyncHunksToEditorView(
            getEditorView,
            segmentId,
            null,
            editorViewEpoch
        );
        const lastCursorPosRef = useRef<number | null>(null);
        const cursorByDocKeyRef = useRef<LRUMap<string, number>>(
            new LRUMap(CURSOR_MAP_CAPACITY)
        );
        const currentDocKeyRef = useRef<string | null>(null);
        /** Последний текст, отправленный в onChange → Redux. Используется для детектирования стейл-замен от @uiw/react-codemirror. */
        const lastSentTextRef = useRef<string | null>(null);
        const dispatch = useDispatch<AppDispatch>();
        const dictionary = useSelector(useDictionary);

        /*
        GLOBAL STATE
         */
        const search = useSelector(useSearch);
        const [debouncedSearch, setDebouncedSearch] = useState(search);
        const isActiveSegment = useIsDelayedSegmentIsActive(props.index);
        /** Без задержки 10 ms: иначе после undo/redo в другой сегмент считается «неактивным» и ломается фокус. */
        const isImmediatelyActiveSegment = useSelector(
            (state: StorageState) =>
                state.ide.activeSegmentIndex === props.index
        );
        const pendingSegmentEditorCursor = useSelector(
            (state: StorageState) => state.ide.pendingSegmentEditorCursor
        );
        const editorNavigationTarget = useSelector(
            (state: StorageState) => state.ide.editorNavigationTarget
        );
        const pendingIdeCursorRef = useRef(pendingSegmentEditorCursor);
        pendingIdeCursorRef.current = pendingSegmentEditorCursor;
        const segmentTextForPendingRef = useRef(segment?.text);
        segmentTextForPendingRef.current = segment?.text;
        const segmentIdxForPendingRef = useRef(props.index);
        segmentIdxForPendingRef.current = props.index;
        const dispatchForPendingRef = useRef(dispatch);
        dispatchForPendingRef.current = dispatch;
        const isImmediatelyActiveRef = useRef(isImmediatelyActiveSegment);
        isImmediatelyActiveRef.current = isImmediatelyActiveSegment;
        /** Счётчик docChanged-событий с висящим pending-курсором. Если текст не совпал за N попыток — сбрасываем флаг, чтобы он не применился при следующей обычной правке. */
        const pendingMismatchCountRef = useRef(0);
        const compileErrors = useSelector(
            (state: StorageState) => state.project.compileErrorResult?.errors
        );
        const projectIsReadonly = useSelector(useIsProjectReadonly);
        const isEditingLocked = useSelector(useIsEditingLocked);
        const onBlockedEditKeyDown = useBlockedEditNotice();
        // берём совпадение только для своего сегмента, иначе перерисуются все
        const currentMatch = useSelector((state: StorageState) =>
            state.ide.searchCurrentMatch?.segmentIndex === props.index
                ? state.ide.searchCurrentMatch
                : null
        );

        /*
        LOCAL STATE
         */
        // Переменная необходима, чтобы CodeMirror не сразу прогружался, иначе будет мигать
        const [isLoaded, setIsLoaded] = useState(false);
        // Промежуточные ошибки нужны для того, чтобы при вводе текста их можно было скрывать
        const [segmentTempErrors, setTempSegmentErrors] = useState<
            CompileErrorResult[]
        >([]);

        /*
        Events
         */
        // При обновлении глобального списка ошибок фильтруем и устанавливаем локальный.
        // Ошибки с latexFile относятся только к файлу — сегмент не подсвечиваем.
        useEffect(() => {
            setTempSegmentErrors(
                (compileErrors ?? []).filter(
                    (e) =>
                        !e.payload.latexFile &&
                        e.payload.segmentId === segmentId
                )
            );
        }, [compileErrors, segmentId]);

        // Проблема с мерцанием редактора кода
        useEffect(() => {
            const timer = setTimeout(() => {
                setIsLoaded(true);
            });
            return () => clearTimeout(timer);
        }, []);

        useEffect(() => {
            const view = editor.current?.view;
            if (!view || segment?.text === undefined) {
                return;
            }
            const docText = view.state.doc.toString();
            if (docText === segment.text) {
                return;
            }
            view.dispatch({
                changes: {
                    from: 0,
                    to: docText.length,
                    insert: segment.text,
                },
            });
            lastSentTextRef.current = segment.text;
            setEditorViewEpoch((epoch) => epoch + 1);
        }, [segment?.text]);

        useEffect(() => {
            const handle = window.setTimeout(() => {
                setDebouncedSearch(search);
            }, 150);
            return () => clearTimeout(handle);
        }, [search]);

        // Ошибки компиляции — сразу (в deps); строка поиска — через debouncedSearch
        useEffect(() => {
            const view = editor?.current?.view;
            if (!view) {
                return;
            }
            processDecorations(
                view,
                debouncedSearch,
                segmentTempErrors,
                currentMatch
            );
        }, [
            debouncedSearch,
            segmentTempErrors,
            currentMatch,
            editor?.current?.view,
        ]);
        // Фиксируем горизонтальный скролл на 0, чтобы сегмент не смещался при выделении
        useEffect(() => {
            const view = editor?.current?.view;
            if (!view) {
                return;
            }
            const scroller = view.scrollDOM;
            const lockHorizontalScroll = () => {
                if (scroller.scrollLeft !== 0) {
                    scroller.scrollLeft = 0;
                }
            };
            scroller.addEventListener('scroll', lockHorizontalScroll, {
                passive: true,
            });
            return () => {
                scroller.removeEventListener('scroll', lockHorizontalScroll);
            };
        }, [editor?.current?.view]);

        // Дополнительно удерживаем scrollLeft=0 во время drag-выделения мышью
        useEffect(() => {
            const view = editor?.current?.view;
            if (!view) {
                return;
            }
            const scroller = view.scrollDOM;
            let rafId: number | null = null;
            const enforce = () => {
                if (scroller.scrollLeft !== 0) {
                    scroller.scrollLeft = 0;
                }
                rafId = requestAnimationFrame(enforce);
            };
            const onMouseDown = (e: MouseEvent) => {
                if (e.buttons & 1) {
                    if (rafId == null) {
                        enforce();
                    }
                }
            };
            const onMouseUp = () => {
                if (rafId != null) {
                    cancelAnimationFrame(rafId);
                    rafId = null;
                }
            };
            scroller.addEventListener('mousedown', onMouseDown);
            window.addEventListener('mouseup', onMouseUp);
            return () => {
                if (rafId != null) {
                    cancelAnimationFrame(rafId);
                }
                scroller.removeEventListener('mousedown', onMouseDown);
                window.removeEventListener('mouseup', onMouseUp);
            };
        }, [editor?.current?.view]);
        // Если сегмент перестал быть активным — снимаем выделение в редакторе (без задержки 10 ms)
        useEffect(() => {
            if (isImmediatelyActiveSegment) {
                return;
            }
            const view = editor?.current?.view;
            if (!view) {
                return;
            }
            const head = view.state.selection.main.head;
            view.dispatch({
                selection: EditorSelection.cursor(head),
            });
        }, [isImmediatelyActiveSegment]);
        // При изменении текста сегмента создаем таймер
        useEffect(() => {
            if (timeout) {
                clearTimeout(timeout);
            }
            timeout = setTimeout(() => {
                dispatch(controller.onProgramSaveTimeoutRequest());
            }, 1000);
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [segment?.text]);

        // Восстанавливаем курсор только если текст пришёл извне (не совпадает с документом CM)
        useEffect(() => {
            const view = editor?.current?.view;
            if (!view) {
                return;
            }
            const docText = view.state.doc.toString();
            if (docText === segment?.text) {
                return;
            }
            const docKey = currentDocKeyRef.current ?? computeDocKey(docText);
            const storedForDoc = cursorByDocKeyRef.current.get(docKey);
            const preserved =
                typeof storedForDoc === 'number'
                    ? storedForDoc
                    : typeof lastCursorPosRef.current === 'number'
                      ? lastCursorPosRef.current
                      : view.state.selection.main.head;
            const docLength = view.state.doc.length;
            const clamped = Math.max(0, Math.min(preserved, docLength));
            view.dispatch({
                selection: EditorSelection.cursor(clamped),
            });
        }, [segment?.text]);

        useScrollableToActive(ref, 'segments-container', props.index);

        /*
         * Callbacks
         */

        // Отдельный вызов для того, чтобы можно было таймер использовать
        // Таймер тоже тут нужен из-за CodeMirror
        const onBlur = useCallback(async () => {
            editor?.current?.editor?.blur?.();
            dispatch(
                controller.onBlurSegmentRequest({
                    segmentIndex: props.index,
                })
            );
        }, [props.index, dispatch]);

        // GH-230: файл можно бросить на любое место поля сегмента, и он
        // вставляется так же, как по Ctrl+V. Пустое место под строками само
        // перетаскивание не принимает, а CodeMirror вставлял текст файла
        const onFileDragOver = useCallback((event: React.DragEvent) => {
            if (!isFileDrag(event.dataTransfer)) {
                return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
        }, []);

        const onFileDropCapture = useCallback(
            (event: React.DragEvent) => {
                if (!isFileDrag(event.dataTransfer)) {
                    return;
                }
                // CodeMirror пропускает событие, которое уже обработано, и не
                // вставит текст файла. Дальше оно идёт как обычно: раскладка
                // гасит подсветку менеджера файлов, а редактор свой курсор
                event.preventDefault();
                const view = editor.current?.view;
                dispatch(
                    controller.onAddedFilesToSegmentEditorRequest({
                        items: event.dataTransfer.items,
                        segmentIndex: props.index,
                        cursorPosition: view
                            ? segmentDropPosition(
                                  view,
                                  event.clientX,
                                  event.clientY
                              )
                            : 0,
                    })
                );
            },
            [dispatch, props.index]
        );

        const onSegmentMouseDownCapture = useCallback(
            (event: React.MouseEvent) => {
                if (projectIsReadonly) {
                    return;
                }
                const target = event.target;
                if (!(target instanceof Element)) {
                    return;
                }
                if (
                    target.closest(
                        '.editor-rules, .dropdown-content-contanier-additional'
                    )
                ) {
                    return;
                }

                const view = editor?.current?.view;
                if (!view) {
                    return;
                }

                const inEditor =
                    view.dom.contains(target) ||
                    target.closest(`#ide-segment-${props.index}`) !== null;

                if (!inEditor) {
                    focusIdeSegmentAtPoint(
                        props.index,
                        dispatch,
                        event.clientX,
                        event.clientY
                    );
                    return;
                }

                if (
                    !shouldPlaceCursorOnIdeSegmentClick(
                        event.nativeEvent,
                        target,
                        view
                    )
                ) {
                    return;
                }

                event.preventDefault();
                focusIdeSegmentAtPoint(
                    props.index,
                    dispatch,
                    event.clientX,
                    event.clientY
                );
            },
            [dispatch, props.index, projectIsReadonly]
        );

        // События редактора
        const eventsExt = useMemo(() => {
            return content({
                focus: () => {
                    if (isImmediatelyActiveSegment) {
                        return;
                    }
                    dispatch(
                        controller.onFocusSegmentRequest({
                            segmentIndex: props.index,
                        })
                    );
                },
                blur: onBlur,
            });
        }, [dispatch, onBlur, props.index, isImmediatelyActiveSegment]);

        // Вставка файлов — extension должна быть стабильной ссылкой, иначе extensions[] пересобирается на каждый символ → reconfigure → мигание syntax highlight
        const eventsDom = useMemo(
            () =>
                dom({
                    paste: async (ev: ClipboardEvent | KeyboardEvent) => {
                        if (!('clipboardData' in ev)) {
                            return;
                        }
                        const items = (ev.clipboardData?.items ??
                            []) as DataTransferItemList;
                        dispatch(
                            controller.onAddedFilesToSegmentEditorRequest({
                                items: items,
                                segmentIndex: props.index,
                                cursorPosition:
                                    editor?.current?.view?.state.selection.main
                                        .head ?? 0,
                            })
                        );
                        ev.preventDefault();
                    },
                }),
            [dispatch, props.index]
        );

        /** Курсор после undo/redo: сразу в той же транзакции, что и подстановка value (без rAF — надёжно на длинных документах). */
        const pendingUndoRedoCursorListener = useMemo(
            () =>
                EditorView.updateListener.of((update) => {
                    if (!update.docChanged) {
                        return;
                    }
                    const pending = pendingIdeCursorRef.current;
                    if (
                        !pending ||
                        pending.segmentIndex !== segmentIdxForPendingRef.current
                    ) {
                        return;
                    }
                    const expected = segmentTextForPendingRef.current ?? '';
                    const doc = update.state.doc;
                    if (
                        doc.length !== expected.length ||
                        doc.toString() !== expected
                    ) {
                        // Текст ещё не дошёл до нужного состояния — считаем попытки.
                        // После 5 несовпадений сбрасываем флаг, чтобы он не применился
                        // при следующей обычной правке пользователя.
                        pendingMismatchCountRef.current += 1;
                        if (pendingMismatchCountRef.current >= 5) {
                            pendingMismatchCountRef.current = 0;
                            queueMicrotask(() => {
                                dispatchForPendingRef.current(
                                    setPendingSegmentEditorCursor(null)
                                );
                            });
                        }
                        return;
                    }
                    pendingMismatchCountRef.current = 0;
                    const clamped = Math.max(
                        0,
                        Math.min(pending.offset, doc.length)
                    );
                    update.view.dispatch({
                        selection: EditorSelection.cursor(clamped),
                        effects: EditorView.scrollIntoView(clamped, {
                            y: 'nearest',
                            x: 'nearest',
                        }),
                    });
                    // Фокусируем редактор только если этот сегмент сейчас активен.
                    // Безусловный focus() отбирал ввод у других элементов при undo
                    // инициированном из другого UI-элемента (например, кнопок в хедере).
                    if (isImmediatelyActiveRef.current) {
                        update.view.focus();
                    }
                    queueMicrotask(() => {
                        dispatchForPendingRef.current(
                            setPendingSegmentEditorCursor(null)
                        );
                    });
                }),
            []
        );

        const cursorPersistenceListener = useMemo(
            () =>
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) {
                        const text = update.state.doc.toString();
                        currentDocKeyRef.current = computeDocKey(text);
                    }
                    if (update.selectionSet) {
                        const head = update.state.selection.main.head;
                        lastCursorPosRef.current = head;
                        const key =
                            currentDocKeyRef.current ??
                            computeDocKey(update.state.doc.toString());
                        cursorByDocKeyRef.current.set(key, head);
                        const from = update.state.selection.main.from;
                        const line = update.state.doc.lineAt(from).number;
                        const segmentIndex = segmentIdxForPendingRef.current;
                        dispatchForPendingRef.current(
                            setActiveEditorLine(line)
                        );
                        dispatchForPendingRef.current(
                            setSynctexEditorPosition({
                                segmentIndex,
                                line,
                            })
                        );
                    }
                }),
            []
        );

        useEffect(() => {
            const target = editorNavigationTarget;
            if (!target || target.segmentIndex !== props.index || !isLoaded) {
                return;
            }

            let cancelled = false;
            let attempts = 0;
            const maxAttempts = 12;

            const tryApply = () => {
                if (cancelled) {
                    return;
                }
                attempts += 1;
                if (
                    scrollIdeEditorLineToContainerTop(
                        props.index,
                        target.line,
                        { focus: target.focus !== false }
                    )
                ) {
                    dispatch(setEditorNavigationTarget(null));
                    return;
                }
                if (attempts < maxAttempts) {
                    requestAnimationFrame(tryApply);
                } else {
                    dispatch(setEditorNavigationTarget(null));
                }
            };

            requestAnimationFrame(tryApply);
            return () => {
                cancelled = true;
            };
        }, [editorNavigationTarget, props.index, dispatch, isLoaded]);

        /**
         * Защита от стейл-value из @uiw/react-codemirror.
         *
         * @uiw делает полную замену документа (from:0, to:prevLen) с аннотацией External
         * каждый раз, когда `value !== currentValue`. При зажатой клавише Redux может
         * «отставать», и @uiw подставляет более старый value, сдвигая курсор в конец вставки.
         * Этот слушатель определяет такую замену: если новый doc == lastSentTextRef (то что
         * мы только что отправили в onChange) — это наш собственный текст, вернувшийся через
         * Redux; восстанавливаем позицию курсора из lastCursorPosRef.
         *
         * Детектируем паттерн «одна транзакция, полная замена документа от 0 до prevLen»: так
         * заменяет документ и @uiw, и эффект синхронизации сегмента, а ExternalChange есть только у первого.
         */
        const externalValueListener = useMemo(
            () =>
                EditorView.updateListener.of((update) => {
                    if (!update.docChanged) {
                        return;
                    }
                    // Ищем транзакцию с полной заменой (от 0 до длины старого документа)
                    const isFullReplace = update.transactions.some((tr) => {
                        let foundFullReplace = false;
                        tr.changes.iterChanges((fromA, toA) => {
                            if (
                                fromA === 0 &&
                                toA === update.startState.doc.length
                            ) {
                                foundFullReplace = true;
                            }
                        });
                        return foundFullReplace;
                    });
                    if (!isFullReplace) {
                        return;
                    }
                    const newText = update.state.doc.toString();
                    const lastSent = lastSentTextRef.current;
                    // Если новый текст совпадает с тем, что мы уже отправили в Redux,
                    // это «наш» текст, вернувшийся через value. Восстанавливаем курсор.
                    if (lastSent !== null && newText === lastSent) {
                        const savedPos = lastCursorPosRef.current;
                        if (savedPos !== null) {
                            const clamped = Math.max(
                                0,
                                Math.min(savedPos, update.state.doc.length)
                            );
                            // Диспатч в следующем микротаске, чтобы не вложить транзакцию
                            // внутрь текущей (CM не поддерживает вложенные диспатчи).
                            queueMicrotask(() => {
                                if (
                                    update.view.state.doc.toString() === newText
                                ) {
                                    update.view.dispatch({
                                        selection:
                                            EditorSelection.cursor(clamped),
                                    });
                                }
                            });
                        }
                    }
                }),
            []
        );

        const store = useStore<StorageState>();

        // @uiw откладывает замену документа на время набора и вставляет устаревший value, если сегменты успели сдвинуться
        const staleExternalValueGuard = useMemo(
            () =>
                EditorView.updateListener.of((update) => {
                    const isExternal = update.transactions.some(
                        (tr) =>
                            tr.annotation(ExternalChange) &&
                            !tr.annotation(staleValueRestored)
                    );
                    if (!update.docChanged || !isExternal) {
                        return;
                    }
                    const shownText = update.state.doc.toString();
                    // правим после остальных слушателей этого обновления, чтобы не менять документ посреди их работы
                    queueMicrotask(() => {
                        const view = update.view;
                        const storedText =
                            store.getState().project.currentProgram?.segments[
                                segmentIdxForPendingRef.current
                            ]?.text;
                        const docText = view.state.doc.toString();
                        if (storedText === undefined || docText !== shownText) {
                            return;
                        }
                        // CodeMirror хранит переводы строк как \n, иначе текст с \r\n не совпадёт никогда
                        const expectedText = view.state
                            .toText(storedText)
                            .toString();
                        if (expectedText === docText) {
                            return;
                        }
                        view.dispatch({
                            changes: {
                                from: 0,
                                to: docText.length,
                                insert: expectedText,
                            },
                            annotations: [
                                ExternalChange.of(true),
                                staleValueRestored.of(true),
                            ],
                        });
                    });
                }),
            [store]
        );

        const languageExtension = useMemo(() => {
            const t = segment?.type;
            if (t === 'md') {
                return langs.markdown();
            }
            if (t === 'computational') {
                return customLanguageSupport;
            }
            if (t === 'latex') {
                return latex({
                    autoCloseTags: true,
                    enableAutocomplete: true,
                    enableLinting: false,
                    enableTooltips: true,
                    autoCloseBrackets: false,
                });
            }
            return undefined;
        }, [segment?.type]);

        const lineNumbersExtension = useMemo(
            () =>
                lineNumbers({
                    formatNumber: (lineNo) => `${props.index + 1}.${lineNo}`,
                }),
            [props.index]
        );

        const latexPasteFilter = useMemo(
            () => (segment?.type === 'latex' ? LATEX_PASTE_FILTER : null),
            [segment?.type]
        );

        // GH-342: код LaTeX, вставленный в формулу или Markdown, превращается в
        // бессмысленный текст. Над сегментом предлагаем сделать его LaTeX-сегментом
        const isLatexProject = useSelector(
            (state: StorageState) => state.project.mode === 'latex'
        );
        const [latexPasteNotice, setLatexPasteNotice] = useState(false);
        const segmentType = segment?.type;
        const wrongTypePasteWatcher = useMemo(
            () =>
                isLatexProject &&
                (segmentType === 'asciimath' || segmentType === 'md')
                    ? EditorView.clipboardInputFilter.of((text) => {
                          if (looksLikeLatexCode(text, segmentType)) {
                              setLatexPasteNotice(true);
                              controller.trackUiEvent(
                                  Events.EVENT_SEGMENT_TYPE_SUGGESTED,
                                  {
                                      segment_type: segmentType,
                                      suggested_type: 'latex',
                                  }
                              );
                          }
                          return text;
                      })
                    : null,
            [isLatexProject, segmentType]
        );
        useEffect(() => {
            if (segmentType === 'latex') {
                setLatexPasteNotice(false);
            }
        }, [segmentType]);

        const contentAttrsExtension = useMemo(
            () =>
                segment?.type === 'md' ||
                segment?.type === 'latex' ||
                segment?.type === 'computational'
                    ? SEGMENT_CM_SPELLCHECK_OFF
                    : SEGMENT_CM_SPELLCHECK,
            [segment?.type]
        );

        const segmentSpellLint = useMemo(
            () => (segment?.type === 'md' ? getMarkdownSpellcheckLint() : null),
            [segment?.type]
        );
        const latexSpellLint = useMemo(
            () => (segment?.type === 'latex' ? getLatexSpellcheckLint() : null),
            [segment?.type]
        );
        const computationalSpellLint = useMemo(
            () => (segment?.type === 'computational' ? null : null),
            [segment?.type]
        );

        /** Стабильная ссылка: обход бага CM6 — padding первой строки обрезает drawSelection на остальных. */
        const segmentSelectionGutterFix = useMemo(
            () => segmentEditorSelectionGutterFix(),
            []
        );

        /** Новый массив на каждом рендере → useCodeMirror делает reconfigure → мигает gutter. */
        const codeMirrorExtensions = useMemo((): Extension[] => {
            return [
                SEGMENT_EDITOR_VIEW_THEME,
                segmentEditorScaleLayoutSync,
                decorationsField,
                ...hunkEditorExtensions,
                languageExtension,
                eventsExt,
                eventsDom,
                pendingUndoRedoCursorListener,
                cursorPersistenceListener,
                externalValueListener,
                staleExternalValueGuard,
                EditorView.lineWrapping,
                lineNumbersExtension,
                segmentSpellLint,
                latexSpellLint,
                computationalSpellLint,
                segmentSelectionGutterFix,
                latexPasteFilter,
                wrongTypePasteWatcher,
                // Держим contentAttributes последним, чтобы не дать языковым
                // extension'ам (например TeX) переопределить spellcheck.
                contentAttrsExtension,
            ].filter((e): e is Extension => e != null);
        }, [
            languageExtension,
            eventsExt,
            eventsDom,
            pendingUndoRedoCursorListener,
            cursorPersistenceListener,
            externalValueListener,
            staleExternalValueGuard,
            lineNumbersExtension,
            segmentSpellLint,
            latexSpellLint,
            computationalSpellLint,
            segmentSelectionGutterFix,
            latexPasteFilter,
            wrongTypePasteWatcher,
            contentAttrsExtension,
        ]);

        // Вызов, который меняет текст и сбрасывает ошибки и декорации.
        // Нельзя откладывать dispatch (setTimeout): при зажатой клавише в очередь попадают
        // несколько задач со старым segmentText — Redux отстаёт от CodeMirror, useCodeMirror
        // подставляет устаревший value и перезаписывает документ → курсор уезжает (часто в 0).
        const onChange = useCallback(
            (value: string, update: ViewUpdate) => {
                editor?.current?.view?.dispatch({
                    effects: setDecorationsEffect.of(Decoration.none),
                });
                setTempSegmentErrors([]);
                const cursorHead = update.state.selection.main.head;
                lastSentTextRef.current = value;
                dispatch(
                    controller.onSegmentTextChangedRequest({
                        segmentIndex: props.index,
                        segmentText: value,
                        cursorHead,
                    })
                );
            },
            [props.index, dispatch]
        );

        // Первую прорисовку пропускаем
        if (!isLoaded) {
            return <div />;
        }

        return (
            <div
                className={classNames('segment-hunk-block', {
                    'segment-hunk-block--new': Boolean(newSegmentHunkGroup),
                })}
            >
                {newSegmentHunkGroup ? (
                    <div
                        className="segment-hunk-new-badge"
                        aria-label={dictionary.hunks.new}
                    >
                        <PlusIcon />
                    </div>
                ) : null}
                {latexPasteNotice &&
                !projectIsReadonly &&
                (segmentType === 'asciimath' || segmentType === 'md') ? (
                    <div className="segment-type-notice" role="status">
                        <span className="segment-type-notice__text">
                            {dictionary.segment_type_notice.text.replace(
                                '{type}',
                                segmentType === 'asciimath'
                                    ? dictionary.segment_divider.asciimath
                                    : dictionary.segment_divider.markdown
                            )}
                        </span>
                        <span className="segment-type-notice__actions">
                            <button
                                type="button"
                                className="segment-type-notice__convert"
                                disabled={isEditingLocked}
                                onClick={() => {
                                    setLatexPasteNotice(false);
                                    dispatch(
                                        controller.onSegmentTypeChangeRequest({
                                            segmentIndex: props.index,
                                            type: 'latex',
                                            source: 'latex_paste',
                                        })
                                    );
                                }}
                            >
                                {dictionary.segment_type_notice.convert}
                            </button>
                            <button
                                type="button"
                                className="segment-type-notice__dismiss"
                                onClick={() => setLatexPasteNotice(false)}
                            >
                                {dictionary.segment_type_notice.dismiss}
                            </button>
                        </span>
                    </div>
                ) : null}
                <div
                    ref={ref}
                    className={classNames('segment-editor-container', {
                        'is-active': isActiveSegment,
                        'is-editor-focused': isImmediatelyActiveSegment,
                        'not-visible': !segment.parameters.visible,
                        'has-new-segment-hunk': Boolean(newSegmentHunkGroup),
                    })}
                    onMouseDownCapture={onSegmentMouseDownCapture}
                    onKeyDownCapture={onBlockedEditKeyDown}
                    onDragOver={onFileDragOver}
                    onDropCapture={onFileDropCapture}
                >
                    <CodeMirror
                        ref={editor as LegacyRef<ReactCodeMirrorRef>}
                        id={`ide-segment-${props.index}`}
                        value={segment?.text}
                        onChange={onChange}
                        onCreateEditor={() =>
                            setEditorViewEpoch((epoch) => epoch + 1)
                        }
                        readOnly={projectIsReadonly || isEditingLocked}
                        extensions={codeMirrorExtensions}
                        basicSetup={SEGMENT_CODE_MIRROR_BASIC_SETUP}
                    />
                    <div className="editor-rules">
                        {!projectIsReadonly && (
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'row',
                                    gap: 2,
                                    alignItems: 'center',
                                }}
                            >
                                {props.index ? (
                                    <div
                                        onClick={() =>
                                            dispatch(
                                                controller.segmentEditorChangeSegmentPositionRequest(
                                                    {
                                                        direction: 'up',
                                                        segmentIndex:
                                                            props.index,
                                                    }
                                                )
                                            )
                                        }
                                        className="change-position-button"
                                    >
                                        <ArrowUp />
                                    </div>
                                ) : null}
                                {!props.isLast ? (
                                    <div
                                        onClick={() =>
                                            dispatch(
                                                controller.segmentEditorChangeSegmentPositionRequest(
                                                    {
                                                        direction: 'down',
                                                        segmentIndex:
                                                            props.index,
                                                    }
                                                )
                                            )
                                        }
                                        className="change-position-button rotate"
                                    >
                                        <ArrowUp />
                                    </div>
                                ) : null}
                            </div>
                        )}
                        <div className="segment-type-container">
                            <Typography
                                color={colors.gray10}
                                text={dictionary.short_segment[segment.type]}
                            />
                        </div>
                        <div className="segment-position">
                            <Typography
                                type={
                                    (props.index ?? 0) < 10
                                        ? 'body'
                                        : 'label-small'
                                }
                                text={`${props.index + 1}`}
                                color={colors.white}
                            />
                        </div>
                        <DropdownMenu
                            clickable={!projectIsReadonly}
                            fullScreenOnMobile
                            containerClassname={classNames(
                                'dropdown-content-contanier-additional',
                                segment.type === 'computational' &&
                                    'dropdown-menu-content-container--computational'
                            )}
                        >
                            <DropdownMenuContent
                                index={props.index}
                                segment={segment}
                            />
                        </DropdownMenu>
                    </div>
                </div>
                {newSegmentHunkGroup && !projectIsReadonly ? (
                    <div className="segment-hunk-actions">
                        <button
                            type="button"
                            className="segment-hunk-btn segment-hunk-btn--accept"
                            disabled={newSegmentHunkPending}
                            onClick={() =>
                                dispatch(
                                    controller.onHunkAcceptRequest({
                                        hunkIds: segmentHunkIds,
                                    })
                                )
                            }
                        >
                            {newSegmentHunkPending ? (
                                <span className="segment-hunk-btn__spinner segment-hunk-btn__spinner--accept" />
                            ) : (
                                dictionary.hunks.accept
                            )}
                        </button>
                        {isAuthenticated ? (
                            <button
                                type="button"
                                className="segment-hunk-btn segment-hunk-btn--revert"
                                disabled={newSegmentHunkPending}
                                onClick={() =>
                                    dispatch(
                                        controller.onHunkRevertRequest({
                                            hunkIds: segmentHunkIds,
                                        })
                                    )
                                }
                            >
                                {newSegmentHunkPending ? (
                                    <span className="segment-hunk-btn__spinner segment-hunk-btn__spinner--revert" />
                                ) : (
                                    dictionary.hunks.revert
                                )}
                            </button>
                        ) : null}
                    </div>
                ) : null}
                {/* в чужом проекте правок агента не показываем, как и у добавленных сегментов */}
                {projectIsReadonly ? null : (
                    <SegmentParameterHunks
                        segmentId={segmentId}
                        parameters={segment?.parameters}
                    />
                )}
            </div>
        );
    }
);

function processDecorations(
    view: EditorView,
    search: string | undefined,
    segmentTempErrors: CompileErrorResult[],
    currentMatch: SearchCurrentMatch | null
) {
    const docText = view.state.doc.toString(); // Получаем текст документа

    const decorations: Range<Decoration>[] = [];
    if (typeof search === 'string') {
        let startIndex = docText.indexOf(search);
        if (search) {
            // Ищем все вхождения текста
            while (startIndex !== -1) {
                const endIndex = startIndex + search.length;
                // текущее совпадение красим отдельным классом в том же mark,
                // два mark на один диапазон ломают сортировку Decoration.set
                const isCurrent = currentMatch?.from === startIndex;
                decorations.push(
                    Decoration.mark({
                        class: isCurrent
                            ? 'highlight-text-editor highlight-text-editor--current'
                            : 'highlight-text-editor',
                    }).range(startIndex, endIndex)
                );
                startIndex = docText.indexOf(search, endIndex); // Ищем следующее вхождение
            }
        }
    }
    if (segmentTempErrors.length) {
        const docTextSpliitedByNewLine = docText.split('\n');
        const sortedErrors = [...segmentTempErrors].sort(
            (a, b) => a.payload.line - b.payload.line
        );
        sortedErrors.forEach((segmentError) => {
            const lineNumber = segmentError.payload.line;
            const row = docTextSpliitedByNewLine[segmentError.payload.line];
            const startIndex = docTextSpliitedByNewLine
                .slice(0, lineNumber)
                .reduce((total, cur) => total + cur.length + 1, 0);

            const endIndex = startIndex + (row?.length || 1);

            decorations.push(
                Decoration.mark({
                    class: 'highlight-text-editor-error',
                }).range(startIndex, endIndex)
            );
        });
    }

    const isChunkValid = (chunk) => {
        const textLength = docText.length;
        return (
            textLength &&
            chunk.from >= 0 &&
            chunk.to <= textLength &&
            chunk.from <= textLength &&
            chunk.from < chunk.to
        );
    };

    const validChunks = decorations.filter(isChunkValid);
    const isVAlidChunkExistAndTextExist =
        validChunks.length && docText.length > 0;
    const decSet = Decoration.set(
        isVAlidChunkExistAndTextExist ? validChunks : [],
        true
    );
    const signature = JSON.stringify({
        h: computeDocKey(docText),
        s: typeof search === 'string' ? search : '',
        e: segmentTempErrors.map((x) => x.payload.line).join(','),
        n: validChunks.length,
        c: currentMatch ? `${currentMatch.from}:${currentMatch.to}` : '',
    });
    if (lastDecorationSignatureByView.get(view) === signature) {
        return;
    }
    lastDecorationSignatureByView.set(view, signature);
    if (!view.dom?.isConnected) {
        return;
    }
    try {
        view.dispatch({
            effects: setDecorationsEffect.of(decSet),
        });
    } catch {
        /* view уже размонтирован между debounce и dispatch */
    }
}
