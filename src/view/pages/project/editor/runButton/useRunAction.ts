import { useCallback, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { AppDispatch, StorageState } from '../../../../store';
import {
    useCurrentProgram,
    useIsEditingLocked,
} from '../../../../store/selectors/program';
import { useDictionary } from '../../../../store/selectors/translations.ts';
import { controller } from '../../../../../main.tsx';

/** Сборка зелёной кнопки: ею пользуются и кнопка, и Ctrl+Enter (GH-172), поэтому условия одни */
export const useRunAction = () => {
    const dispatch = useDispatch<AppDispatch>();
    const [flag, setFlag] = useState(false);
    const isAutocompleteLoading = useSelector(
        (state: StorageState) => state.settings.isCompiling
    );
    const program = useSelector(useCurrentProgram);
    const dictionary = useSelector(useDictionary);
    const isLatexMode = useSelector(
        (state: StorageState) => state.project.mode === 'latex'
    );
    const isEditingLocked = useSelector(useIsEditingLocked);

    const disabled = useMemo(
        () =>
            !program.segments.length ||
            isAutocompleteLoading ||
            (!program.segments.find(
                (s) => s.type === 'computational' || s.type === 'latex'
            ) &&
                !isLatexMode) ||
            flag ||
            isEditingLocked,
        [
            isLatexMode,
            flag,
            isAutocompleteLoading,
            program.segments,
            isEditingLocked,
        ]
    );

    const title = useMemo(() => {
        if (isAutocompleteLoading || flag) {
            return `${dictionary.loading}...`;
        }
        if (isEditingLocked) {
            return dictionary.agent_chat.run_blocked;
        }
        if (!program.segments.length) {
            return dictionary.add_segment;
        }
        return !disabled ? dictionary.run : dictionary.no_comp_segment;
    }, [
        isAutocompleteLoading,
        flag,
        program.segments.length,
        disabled,
        dictionary,
        isEditingLocked,
    ]);

    /** true, если сборка ушла */
    const run = useCallback(
        (trigger: 'button' | 'hotkey' = 'button'): boolean => {
            // сюда приходит и горячая клавиша, поэтому объясняем, почему ничего не произошло
            if (isEditingLocked) {
                dispatch(controller.onBlockedEditAttemptRequest());
                return false;
            }
            if (disabled) {
                return false;
            }
            setFlag(true);
            setTimeout(() => {
                setFlag(false);
            }, 1000);
            dispatch(controller.onRunButtonPressedRequest(trigger));
            return true;
        },
        [dispatch, disabled, isEditingLocked]
    );

    return { run, disabled, title };
};
