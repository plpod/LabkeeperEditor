import { Fragment, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import classNames from 'classnames';
import { AppDispatch, StorageState } from '../../../../store';
import { controller } from '../../../../../main.tsx';
import { useDictionary } from '../../../../store/selectors/translations.ts';
import {
    useCurrentProgram,
    useIsEditingLocked,
    useIsProjectReadonly,
} from '../../../../store/selectors/program.ts';
import { InfoIcon, WarningIcon } from '../../../../icons';
import {
    segmentsHaveOwnDocument,
    texEntryNoteKind,
    texIncludeLine,
} from '../../../../../viewModel/utils/texEntryPoint.ts';

const BEGIN_DOCUMENT = '\\begin{document}';

/** Текст словаря, где {input} и {begin} показываются кодом */
const withCode = (text: string, input: string) =>
    text.split(/(\{input\}|\{begin\})/).map((part, index) =>
        part === '{input}' || part === '{begin}' ? (
            <code key={index} className="tex-entry-note__code">
                {part === '{input}' ? input : BEGIN_DOCUMENT}
            </code>
        ) : (
            <Fragment key={index}>{part}</Fragment>
        )
    );

/**
 * GH-246: полоса над файлом .tex для новичка, который правит файл и не
 * понимает, почему PDF не меняется. Над main.tex в корне она предупреждает,
 * что сегменты при нём не учитываются. Над другим файлом она предлагает
 * подключить его, пока сегменты не подключают ни одного файла
 */
export const TexEntryNote = ({ file }: { file: string }) => {
    const dispatch = useDispatch<AppDispatch>();
    const dictionary = useSelector(useDictionary);
    const program = useSelector(useCurrentProgram);
    const files = useSelector((state: StorageState) => state.project.files);
    const isLatexMode = useSelector(
        (state: StorageState) => state.project.mode === 'latex'
    );
    const isAuth = useSelector(
        (state: StorageState) => state.user.isAuthenticated
    );
    const isReadonly = useSelector(useIsProjectReadonly);
    const isEditingLocked = useSelector(useIsEditingLocked);
    const fileText = useSelector(
        (state: StorageState) => state.ide.textFileContent
    );

    const kind = useMemo(
        () =>
            texEntryNoteKind(
                program?.segments ?? [],
                files.map((item) => item.fileName),
                file,
                fileText
            ),
        [program, files, file, fileText]
    );
    // GH-319: перенести документ можно, только если у сегментов нет своей преамбулы
    const canMove = useMemo(
        () => !segmentsHaveOwnDocument(program?.segments ?? []),
        [program]
    );

    // в проекте Markdown LaTeX не компилируется, сегментам там нечего подключать
    if (!isLatexMode || !kind) {
        return null;
    }

    const texts = dictionary.tex_entry_note;
    const input = texIncludeLine(file);
    const canEdit = isAuth && !isReadonly && !isEditingLocked;

    return (
        <div
            className={classNames('tex-entry-note', `tex-entry-note--${kind}`)}
            role="note"
        >
            <span className="tex-entry-note__icon" aria-hidden>
                {kind !== 'suggestInclude' ? <WarningIcon /> : <InfoIcon />}
            </span>
            <span className="tex-entry-note__text">
                {kind === 'mainIgnoresSegments'
                    ? texts.main_ignores_segments
                    : kind === 'fullDocument'
                      ? withCode(
                            canMove
                                ? texts.full_document
                                : texts.full_document_conflict,
                            input
                        )
                      : withCode(texts.not_included, input)}
            </span>
            {kind === 'fullDocument' && canMove && canEdit ? (
                <button
                    type="button"
                    className="tex-entry-note__action"
                    title={texts.move_hint.replace('{input}', input)}
                    onClick={() =>
                        dispatch(
                            controller.onMoveTexDocumentToSegmentsRequest({
                                file,
                            })
                        )
                    }
                >
                    {texts.move}
                </button>
            ) : null}
            {kind === 'suggestInclude' && canEdit ? (
                <button
                    type="button"
                    className="tex-entry-note__action"
                    title={texts.include_hint.replace('{input}', input)}
                    onClick={() =>
                        dispatch(
                            controller.onIncludeTextFileInSegmentsRequest({
                                file,
                            })
                        )
                    }
                >
                    {texts.include}
                </button>
            ) : null}
        </div>
    );
};
