import { ReactNode } from 'react';

export type SelectOption = {
    value: string | number;
    label: string;
    separator?: false;
    info?: false;
    /** Значок слева от подписи */
    icon?: ReactNode;
};

export type SelectSeparator = {
    separator: true;
};

export type SelectInfoItem = {
    info: true;
    label: string;
    className?: string;
};

export type SelectItem = SelectOption | SelectSeparator | SelectInfoItem;

export interface ISelectOptions {
    options: SelectItem[];
    value: string | number;
    onChange: (value: string | number) => void;
    className?: SelectClassNames;
    containerClassName?: string;
    minimize?: boolean;
    title?: string;
    /** Класс на всех узлах, где рисуется заголовок, включая скрытый замер ширины */
    titleClassName?: string;
    fitToOptionsWidth?: boolean;
    triggerContent?: ReactNode;
}

export enum SelectClassNames {
    Default = 'default',
    Computation = 'computation',
}
