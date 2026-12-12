import React, {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import classNames from 'classnames';
import { useIsProjectReadonly } from '../../../../../../store/selectors/program';

import { useDictionary } from '../../../../../../store/selectors/translations';

import {
    DIAGRAM_SEGMENT_TYPES,
    SegmentType,
} from '../../../../../../../model/domain.ts';
import { controller } from '../../../../../../../main.tsx';
import { AppDispatch } from '../../../../../../store';
import { EditorTypeDivider, SegmentDividerProps } from './model.ts';

import { useHoverIntentClose } from '../../../../../../hooks/useHoverIntentClose';
import {
    opensUpward,
    visibleRoomOf,
} from '../../../../../../utils/dropdownDirection.ts';

import './style.scss';

export const SegmentDivider: React.FC<SegmentDividerProps> = ({
    showDivider,
    index,
}) => {
    const dispatch = useDispatch<AppDispatch>();

    const projectIsReadonly = useSelector(useIsProjectReadonly);

    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);
    // GH-352: у нижнего края колонки список растёт вверх, а не уходит под «Выполнить»
    const [openUp, setOpenUp] = useState(false);
    const { scheduleClose, cancelClose } = useHoverIntentClose(() =>
        setIsOpen(false)
    );
    const dictionary = useSelector(useDictionary);

    useEffect(() => {
        if (!isOpen) {
            return;
        }

        const onDocumentClick = (event: MouseEvent) => {
            const target = event.target;
            if (
                !(target instanceof Node) ||
                containerRef.current?.contains(target)
            ) {
                return;
            }
            setIsOpen(false);
        };

        document.addEventListener('click', onDocumentClick);
        return () => {
            document.removeEventListener('click', onDocumentClick);
        };
    }, [isOpen]);

    // до отрисовки: список сразу появляется на своей стороне, без прыжка
    useLayoutEffect(() => {
        const container = containerRef.current;
        const dropdown = dropdownRef.current;
        if (!isOpen || !container || !dropdown) {
            setOpenUp(false);
            return;
        }
        const rect = container.getBoundingClientRect();
        setOpenUp(
            opensUpward(
                rect,
                dropdown.offsetHeight,
                visibleRoomOf(container, '.run-button-bar')
            )
        );
    }, [isOpen]);

    const onAdd = useCallback(
        (type: SegmentType) => {
            dispatch(
                controller.onSegmentAddedViaDividerRequest({
                    after: index,
                    segmentType: type,
                })
            );
        },
        [index, dispatch]
    );

    const createOnClick = useCallback(
        (type: SegmentType) => {
            return () => {
                onAdd(type);
                setIsOpen(false);
            };
        },
        [onAdd]
    );

    const editorTypes: EditorTypeDivider[] = useMemo(
        () => [
            {
                type: 'md',
                text: dictionary.segment_divider.markdown,
            },
            {
                type: 'latex',
                text: dictionary.segment_divider.latex,
            },
            {
                type: 'asciimath',
                text: dictionary.segment_divider.asciimath,
            },
            {
                type: 'computational',
                text: dictionary.segment_divider.computation,
            },
            ...DIAGRAM_SEGMENT_TYPES.map((type) => ({
                type,
                text: dictionary.segment_divider[type],
            })),
        ],
        [dictionary]
    );
    if (!showDivider) {
        return null;
    }
    return (
        <div className="segment-divider">
            <div className="divider-line" />
            <div
                ref={containerRef}
                className="divider-button-container"
                // GH-303: курсор вернулся к кнопке или в список, и закрытие отменяется
                onMouseEnter={cancelClose}
            >
                <button
                    className={classNames('divider-button', { active: isOpen })}
                    disabled={projectIsReadonly}
                    onClick={() => {
                        if (projectIsReadonly) return;
                        cancelClose();
                        setIsOpen(!isOpen);
                    }}
                >
                    {dictionary.segment_divider.add}
                </button>
                {isOpen && !projectIsReadonly && (
                    <div
                        ref={dropdownRef}
                        className={classNames('divider-dropdown', {
                            'divider-dropdown--up': openUp,
                        })}
                        onMouseLeave={scheduleClose}
                        onMouseEnter={cancelClose}
                    >
                        {editorTypes.map(({ type, text }) => {
                            return (
                                <button
                                    key={type}
                                    onClick={createOnClick(type)}
                                >
                                    {text}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
            <div className="divider-line" />
        </div>
    );
};
