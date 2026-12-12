/** Вертикальная полоса экрана, в пикселях от верха окна */
export interface VerticalRoom {
    top: number;
    bottom: number;
}

/**
 * GH-352: список, который стоит на месте кнопки и растёт вниз, у нижнего края
 * колонки уходит под кнопку «Выполнить». Тогда он растёт вверх, если сверху
 * места больше. Список, который влезает вниз, остаётся внизу, как раньше
 */
export function opensUpward(
    anchor: VerticalRoom,
    menuHeight: number,
    room: VerticalRoom
): boolean {
    const below = room.bottom - anchor.top;
    if (menuHeight <= below) {
        return false;
    }
    const above = anchor.bottom - room.top;
    return above > below;
}

/** Предки, которые обрезают содержимое по вертикали, от ближнего к дальнему */
function verticalClipsOf(element: HTMLElement): HTMLElement[] {
    const clips: HTMLElement[] = [];
    for (
        let parent = element.parentElement;
        parent && parent !== document.body;
        parent = parent.parentElement
    ) {
        if (getComputedStyle(parent).overflowY !== 'visible') {
            clips.push(parent);
        }
    }
    return clips;
}

/**
 * Где список виден целиком: пересечение окна и всех колонок, которые его
 * обрезают. Снизу ещё отрезаются полосы, прилипшие к низу колонки поверх
 * содержимого, например кнопка «Выполнить»
 */
export function visibleRoomOf(
    anchor: HTMLElement,
    stickyBottomSelector: string
): VerticalRoom {
    let top = 0;
    let bottom = window.innerHeight;
    for (const clip of verticalClipsOf(anchor)) {
        const rect = clip.getBoundingClientRect();
        top = Math.max(top, rect.top);
        bottom = Math.min(bottom, rect.bottom);
        clip.querySelectorAll<HTMLElement>(
            `:scope > ${stickyBottomSelector}`
        ).forEach((bar) => {
            const barRect = bar.getBoundingClientRect();
            if (barRect.height > 0) {
                bottom = Math.min(bottom, barRect.top);
            }
        });
    }
    return { top, bottom: Math.max(top, bottom) };
}
