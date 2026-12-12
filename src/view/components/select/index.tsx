import {
    Key,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import {
    ISelectOptions,
    SelectClassNames,
    SelectInfoItem,
    SelectItem,
    SelectOption,
} from './model';
import classNames from 'classnames';

import './style.scss';
import { useHotkeys } from 'react-hotkeys-hook';

const isSelectSeparator = (option: SelectItem): option is { separator: true } =>
    option.separator === true;

const isSelectInfo = (option: SelectItem): option is SelectInfoItem =>
    'info' in option && option.info === true;

const isSelectOption = (option: SelectItem): option is SelectOption =>
    !isSelectSeparator(option) && !isSelectInfo(option);

const getOptionKey = (option: SelectItem, index: number): Key => {
    if (isSelectSeparator(option)) {
        return `separator-${index}`;
    }
    if (isSelectInfo(option)) {
        return `info-${index}`;
    }
    return option.value;
};

/** Подпись пункта; значок, если есть, слева от неё */
const OptionContent = ({ option }: { option: SelectOption }) =>
    option.icon ? (
        <span className="select-option__with-icon">
            <span className="select-option__icon">{option.icon}</span>
            {option.label}
        </span>
    ) : (
        <>{option.label}</>
    );

export const Select = ({
    title,
    titleClassName,
    options,
    value,
    onChange,
    className = SelectClassNames.Default,
    containerClassName,
    minimize = false,
    fitToOptionsWidth = false,
    triggerContent,
}: ISelectOptions) => {
    const [isOpen, setIsOpen] = useState(false); // Состояние открытия/закрытия списка
    const [optionsWidth, setOptionsWidth] = useState<number>();
    const [fontsRevision, setFontsRevision] = useState(0);
    const selectRef = useRef<HTMLDivElement>(null); // Ссылка на контейнер
    const widthMeasurerRef = useRef<HTMLDivElement>(null);
    const titleWidthMeasurerRef = useRef<HTMLSpanElement>(null);
    const selectHeaderRef = useRef<HTMLDivElement>(null);
    const selectedValue = useMemo(() => {
        return options.find(
            (o): o is SelectOption => isSelectOption(o) && o.value === value
        );
    }, [value, options]);
    const displayTitle = title || selectedValue?.label;
    const useIconTrigger = Boolean(triggerContent);

    // Ширина считается по факту отрисовки. Если шрифт приехал позже первого кадра,
    // замер сделан по системному и плашка навсегда остаётся уже, чем нужно
    useEffect(() => {
        const fonts = document.fonts;
        if (!fonts) {
            return;
        }
        let cancelled = false;
        const remeasure = () => {
            if (!cancelled) {
                setFontsRevision((revision) => revision + 1);
            }
        };
        fonts.ready?.then(remeasure).catch(() => {});
        fonts.addEventListener?.('loadingdone', remeasure);
        return () => {
            cancelled = true;
            fonts.removeEventListener?.('loadingdone', remeasure);
        };
    }, []);

    useLayoutEffect(() => {
        if (
            !fitToOptionsWidth ||
            !widthMeasurerRef.current ||
            !titleWidthMeasurerRef.current ||
            !selectHeaderRef.current
        ) {
            setOptionsWidth(undefined);
            return;
        }

        const headerStyles = window.getComputedStyle(selectHeaderRef.current);
        const headerHorizontalSpacing =
            (parseFloat(headerStyles.paddingLeft) || 0) +
            (parseFloat(headerStyles.paddingRight) || 0) +
            (parseFloat(headerStyles.borderLeftWidth) || 0) +
            (parseFloat(headerStyles.borderRightWidth) || 0);
        const titleWidth =
            (useIconTrigger
                ? 36
                : titleWidthMeasurerRef.current.getBoundingClientRect().width) +
            headerHorizontalSpacing;

        setOptionsWidth(
            Math.max(
                widthMeasurerRef.current.getBoundingClientRect().width,
                titleWidth
            )
        );
    }, [
        displayTitle,
        fitToOptionsWidth,
        options,
        useIconTrigger,
        fontsRevision,
    ]);

    // Обработчик клика по опции
    const handleOptionClick = (_value: SelectOption) => {
        setIsOpen(false); // Закрываем список
        onChange(_value.value); // Передаем выбранное значение в родительский компонент
    };

    useHotkeys(
        'esc',
        (e) => {
            e?.preventDefault();
            e?.stopPropagation();
            setIsOpen(false);
        },
        { keydown: true, enableOnContentEditable: true, enableOnFormTags: true }
    );
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                selectRef.current &&
                !selectRef.current?.contains(event.target as Node)
            ) {
                setIsOpen(false); // Закрываем список, если клик был за пределами контейнера
            }
        };

        // Добавляем обработчик события при монтировании компонента
        document.addEventListener('mousedown', handleClickOutside);

        // Удаляем обработчик события при размонтировании компонента
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    // Обработчик клика по заголовку
    const toggleDropdown = () => {
        setIsOpen(!isOpen); // Переключаем состояние открытия/закрытия
    };
    return (
        <div
            ref={selectRef}
            className={classNames(
                'labkeeper_select',
                className,
                containerClassName,
                {
                    open: isOpen,
                    minimize: minimize,
                    'fit-options-width': fitToOptionsWidth,
                    'select--icon-trigger': useIconTrigger,
                }
            )}
            style={
                fitToOptionsWidth && optionsWidth
                    ? { width: optionsWidth }
                    : undefined
            }
        >
            {fitToOptionsWidth ? (
                <div
                    className="select-options select-width-measurer"
                    aria-hidden
                    ref={widthMeasurerRef}
                >
                    {options.map((option, index) =>
                        isSelectSeparator(option) ? (
                            <div
                                key={getOptionKey(option, index)}
                                className="select-option-separator"
                            />
                        ) : isSelectInfo(option) ? (
                            <div
                                key={getOptionKey(option, index)}
                                className={classNames(
                                    'select-width-measurer__option select-option-info',
                                    option.className
                                )}
                            >
                                {option.label}
                            </div>
                        ) : (
                            <div
                                key={getOptionKey(option, index)}
                                className="select-width-measurer__option"
                            >
                                <OptionContent option={option} />
                            </div>
                        )
                    )}
                </div>
            ) : null}
            <div
                className={classNames('select-header', {
                    'select-header--icon-trigger': useIconTrigger,
                })}
                onClick={toggleDropdown}
                ref={selectHeaderRef}
            >
                {fitToOptionsWidth && !useIconTrigger ? (
                    <span
                        className={classNames(
                            'select-title-width-measurer',
                            titleClassName
                        )}
                        aria-hidden
                        ref={titleWidthMeasurerRef}
                    >
                        {displayTitle}
                    </span>
                ) : null}
                {useIconTrigger ? (
                    <span className="select-header__trigger-content">
                        {triggerContent}
                    </span>
                ) : (
                    <span
                        className={classNames('selected-value', titleClassName)}
                    >
                        {displayTitle}
                    </span>
                )}
            </div>
            {isOpen && (
                <ul className="select-options">
                    {options.map((option, index) =>
                        isSelectSeparator(option) ? (
                            <li
                                key={getOptionKey(option, index)}
                                className="select-option-separator"
                                role="presentation"
                            />
                        ) : isSelectInfo(option) ? (
                            <li
                                key={getOptionKey(option, index)}
                                className={classNames(
                                    'select-option-info',
                                    option.className
                                )}
                                role="presentation"
                            >
                                {option.label}
                            </li>
                        ) : (
                            <li
                                key={getOptionKey(option, index)}
                                onClick={() => handleOptionClick(option)}
                            >
                                <OptionContent option={option} />
                            </li>
                        )
                    )}
                </ul>
            )}
        </div>
    );
};
