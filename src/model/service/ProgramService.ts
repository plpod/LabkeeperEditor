import {
    Program,
    LatexCompiler,
    ProgramRoundStrategy,
    Segment,
    SegmentType,
} from '../domain.ts';
import {
    createEmptyProgram,
    ProgramChangeAction,
    ProgramRepository,
} from '../repository/ProgramRepository.ts';
import { renumberSegmentIds } from '../../viewModel/utils/segmentId.ts';

const historyLimit = 50;

export type UndoRedoCursorHint = {
    segmentIndex: number;
    cursorOffset: number;
};

/**
 * После undo документ = oldVal. headInNew — позиция курсора в newVal до отката
 * (одна правка между строками: общий префикс + общий суффикс).
 */
function mapCursorFromNewToOldAfterUndo(
    oldVal: string,
    newVal: string,
    headInNew: number
): number {
    const oldLen = oldVal.length;
    const newLen = newVal.length;
    const head = Math.max(0, Math.min(headInNew, newLen));

    let i = 0;
    while (
        i < oldLen &&
        i < newLen &&
        oldVal.charCodeAt(i) === newVal.charCodeAt(i)
    ) {
        i++;
    }
    let j = 0;
    while (
        j < oldLen - i &&
        j < newLen - i &&
        oldVal.charCodeAt(oldLen - 1 - j) === newVal.charCodeAt(newLen - 1 - j)
    ) {
        j++;
    }

    const oldMidLen = oldLen - i - j;
    const suffixStartNew = newLen - j;

    if (head <= i) {
        return Math.min(head, oldLen);
    }
    if (head >= suffixStartNew) {
        return Math.min(i + oldMidLen + (head - suffixStartNew), oldLen);
    }
    return Math.min(i + oldMidLen, oldLen);
}

export class ProgramService {
    programRepository: ProgramRepository;

    constructor(programRepository: ProgramRepository) {
        this.programRepository = programRepository;
    }

    getCurrentProgram = (): Program => {
        return this.programRepository.program;
    };

    setNewProgram = (program: Program) => {
        this.clearHistory();
        this.programRepository.program = structuredClone(program);
    };

    private pushToHistory = (action: ProgramChangeAction) => {
        this.programRepository.history.push(action);
        if (this.programRepository.history.length > historyLimit) {
            this.programRepository.history.shift();
        }
    };

    private applyChange = (action: ProgramChangeAction) => {
        action.apply(this.programRepository.program);
        this.pushToHistory(action);
        this.programRepository.redoHistory = [];
    };

    changeSegmentVisibility = (
        visible: boolean,
        parameterName: string,
        segmentIndex: number
    ) => {
        this.applyChange(
            new VisibilityChangeAction(visible, segmentIndex, parameterName)
        );
    };

    /** GH-342: тип сегмента меняется одной правкой, её можно отменить */
    changeSegmentType = (segmentIndex: number, type: SegmentType) => {
        const segment = this.programRepository.program.segments[segmentIndex];
        if (!segment || segment.type === type) {
            return false;
        }
        this.applyChange(new SegmentTypeChangeAction(segmentIndex, type));
        return true;
    };

    replaceWithNewProgram = (newProgram: Program) => {
        this.applyChange(new ReplaceProgramAction(newProgram));
    };

    /**
     * Правит текст всех сегментов, true, если что-то поменялось. Шаги отмены
     * хранят старый текст и после правки вернули бы его поверх, поэтому
     * история сбрасывается. GH-347: только когда текст правда поменялся,
     * раньше её терял любой переименованный файл без ссылок
     */
    replaceInSegments = (transform: (text: string) => string): boolean => {
        const segments = this.programRepository.program.segments;
        const texts = segments.map((segment) => transform(segment.text));
        const changed = texts.some((text, i) => text !== segments[i].text);
        if (!changed) {
            return false;
        }
        this.programRepository.history = [];
        this.programRepository.redoHistory = [];
        segments.forEach((segment, i) => {
            segment.text = texts[i];
        });
        return true;
    };

    deleteSegmentByIndex = (segmentIndex: number) => {
        this.applyChange(new DeleteSegmentAction(segmentIndex));
    };

    addSegmentAfterIndex = (segmentType: SegmentType, after: number) => {
        this.applyChange(
            new AddSegmentAction(after + 1, {
                parameters: {
                    visible: true,
                },
                text: '',
                type: segmentType,
            })
        );
    };

    addSegmentToLastPosition = (segmentType: SegmentType) => {
        this.applyChange(
            new AddSegmentAction(
                this.programRepository.program.segments.length,
                {
                    parameters: {
                        visible: true,
                    },
                    text: '',
                    type: segmentType,
                }
            )
        );
    };

    moveSegment = (segmentIndex: number, direction: 'up' | 'down') => {
        const upperSegment =
            direction === 'down' ? segmentIndex : segmentIndex - 1;
        this.applyChange(new MoveSegmentsAction(upperSegment));
    };

    gap = () => {
        const last =
            this.programRepository.history[
                this.programRepository.history.length - 1
            ];
        if (!last) {
            return;
        }
        if (last instanceof GapAction) {
            return;
        }
        // граница шага не правка: сохранение ставит её и после undo и redo, и стек повтора она стирать не должна
        this.pushToHistory(new GapAction());
    };

    private getLineDiff(text1: string, text2: string) {
        let count1 = 0;
        let count2 = 0;
        for (const c of text1) {
            if (c === '\n') {
                count1++;
            }
        }
        for (const c of text2) {
            if (c === '\n') {
                count2++;
            }
        }
        if (count1 !== count2) {
            return Math.abs(count1 - count2);
        }

        let diff = 0;
        for (
            let index1 = 0, index2 = 0;
            index1 < text1.length && index2 < text2.length;
            index1++, index2++
        ) {
            const c1 = text1[index1];
            const c2 = text2[index2];

            if (c1 !== c2 || c1 === '\n' || c2 === '\n') {
                if (c1 !== c2) {
                    diff++;
                }
                while (index2 < text2.length && text2[index2] !== '\n') {
                    index2++;
                }
                while (index1 < text1.length && text1[index1] !== '\n') {
                    index1++;
                }
            }
        }

        if (diff === 0 && text1.length !== text2.length) {
            return 1;
        }

        return diff;
    }

    changeSegmentTextByPositionIndex = (
        index: number,
        text: string,
        cursorHead?: number
    ) => {
        const clampHead = (s: string, h?: number) =>
            h === undefined ? s.length : Math.max(0, Math.min(h, s.length));

        const last: ProgramChangeAction | undefined =
            this.programRepository.history[
                this.programRepository.history.length - 1
            ];
        if (
            !last ||
            !(last instanceof SegmentTextChangedAction) ||
            (last as SegmentTextChangedAction).segmentIndex !== index
        ) {
            if (this.programRepository.program.segments[index].text === text) {
                return;
            }
            // cursorHeadBeforeEdit — точная позиция курсора перед правкой.
            // Ищем последнюю SegmentTextChangedAction для этого сегмента в истории
            // (может быть разделена GapAction), берём из неё cursorHeadAfterEdit.
            // Если её нет — используем длину текущего (старого) текста.
            const prevAction = this.programRepository.history
                .slice()
                .reverse()
                .find(
                    (a): a is SegmentTextChangedAction =>
                        a instanceof SegmentTextChangedAction &&
                        a.segmentIndex === index
                );
            const oldTextLength =
                this.programRepository.program.segments[index].text.length;
            const cursorHeadBeforeEdit =
                prevAction?.cursorHeadAfterEdit ??
                (cursorHead !== undefined
                    ? Math.max(
                          0,
                          Math.min(
                              cursorHead - (text.length - oldTextLength),
                              oldTextLength
                          )
                      )
                    : oldTextLength);
            this.applyChange(
                new SegmentTextChangedAction(
                    index,
                    text,
                    clampHead(text, cursorHead),
                    cursorHeadBeforeEdit
                )
            );
        } else {
            const lastTextChangeAction = last as SegmentTextChangedAction;
            if (lastTextChangeAction.oldValue === undefined) {
                throw new Error('missing old value');
            }
            if (
                this.getLineDiff(lastTextChangeAction.newValue, text) > 1 ||
                this.getLineDiff(lastTextChangeAction.oldValue, text) > 1
            ) {
                this.gap();
                this.changeSegmentTextByPositionIndex(index, text, cursorHead);
                return;
            }
            // правка поверх отменённого до границы шага сбрасывает повтор, а эхо того же текста из редактора нет
            if (
                this.programRepository.redoHistory.length > 0 &&
                text !== lastTextChangeAction.newValue
            ) {
                this.programRepository.redoHistory = [];
            }
            lastTextChangeAction.newValue = text;
            lastTextChangeAction.cursorHeadAfterEdit = clampHead(
                text,
                cursorHead
            );
            this.programRepository.program.segments[index].text = text;
            if (
                lastTextChangeAction.oldValue === lastTextChangeAction.newValue
            ) {
                this.programRepository.history.pop();
                return;
            }
        }
    };

    undo = (): UndoRedoCursorHint | undefined => {
        let hint: UndoRedoCursorHint | undefined;
        while (true) {
            const last = this.programRepository.history.pop();
            if (!last) {
                break;
            }
            last.revert(this.programRepository.program);
            this.programRepository.redoHistory.push(last);

            if (!(last instanceof GapAction)) {
                if (last instanceof SegmentTextChangedAction) {
                    const restored = last.oldValue;
                    if (restored !== undefined) {
                        // Предпочитаем точную сохранённую позицию курсора в oldValue;
                        // эвристика «общий префикс/суффикс» используется только как fallback
                        // для старых action, где cursorHeadBeforeEdit не был записан.
                        const cursorOffset =
                            last.cursorHeadBeforeEdit !== undefined
                                ? Math.max(
                                      0,
                                      Math.min(
                                          last.cursorHeadBeforeEdit,
                                          restored.length
                                      )
                                  )
                                : mapCursorFromNewToOldAfterUndo(
                                      restored,
                                      last.newValue,
                                      last.cursorHeadAfterEdit
                                  );
                        hint = {
                            segmentIndex: last.segmentIndex,
                            cursorOffset,
                        };
                    }
                }
                break;
            }
        }
        return hint;
    };

    canUndo = () => {
        return (
            this.programRepository.history.length > 0 &&
            !!this.programRepository.history.find(
                (h) => !(h instanceof GapAction)
            )
        );
    };

    redo = (): UndoRedoCursorHint | undefined => {
        let hint: UndoRedoCursorHint | undefined;
        while (true) {
            const redo = this.programRepository.redoHistory.pop();
            if (!redo) {
                break;
            }
            redo.apply(this.programRepository.program);
            this.pushToHistory(redo);

            if (!(redo instanceof GapAction)) {
                if (redo instanceof SegmentTextChangedAction) {
                    hint = {
                        segmentIndex: redo.segmentIndex,
                        cursorOffset: redo.cursorHeadAfterEdit,
                    };
                }
                // undo снимает шаг вместе с границей после него, redo возвращает так же, иначе каждый круг добавлял бы лишнюю границу
                const redoHistory = this.programRepository.redoHistory;
                while (
                    redoHistory[redoHistory.length - 1] instanceof GapAction
                ) {
                    this.pushToHistory(redoHistory.pop()!);
                }
                break;
            }
        }
        return hint;
    };

    canRedo = () => {
        return (
            this.programRepository.redoHistory.length > 0 &&
            !!this.programRepository.redoHistory.find(
                (h) => !(h instanceof GapAction)
            )
        );
    };

    changeRoundStrategy = (strategy: ProgramRoundStrategy) => {
        this.programRepository.program.parameters.roundStrategy = strategy;
    };

    changeLatexCompiler = (compiler: LatexCompiler) => {
        this.programRepository.program.parameters.latexCompiler = compiler;
    };

    clearHistory = () => {
        this.programRepository.history = [];
        this.programRepository.redoHistory = [];
        this.programRepository.program = createEmptyProgram();
    };
}

class GapAction implements ProgramChangeAction {
    apply = () => {};

    revert = () => {};
}

class SegmentTypeChangeAction implements ProgramChangeAction {
    private previous?: SegmentType;

    constructor(
        private segmentIndex: number,
        private type: SegmentType
    ) {}

    apply = (program: Program) => {
        const segment = program.segments[this.segmentIndex];
        this.previous = segment.type;
        segment.type = this.type;
    };

    revert = (program: Program) => {
        if (this.previous) {
            program.segments[this.segmentIndex].type = this.previous;
        }
    };
}

class VisibilityChangeAction implements ProgramChangeAction {
    newValue: boolean;
    segmentIndex: number;
    parameterName: string;

    constructor(
        newValue: boolean,
        segmentIndex: number,
        parameterName: string
    ) {
        this.newValue = newValue;
        this.segmentIndex = segmentIndex;
        this.parameterName = parameterName;
    }

    apply = (program: Program) => {
        program.segments[this.segmentIndex].parameters[this.parameterName] =
            this.newValue;
    };

    revert = (program: Program) => {
        program.segments[this.segmentIndex].parameters[this.parameterName] =
            !this.newValue;
    };
}

class DeleteSegmentAction implements ProgramChangeAction {
    segmentIndex: number;
    segment?: Segment;

    constructor(segmentIndex: number) {
        this.segmentIndex = segmentIndex;
    }

    apply = (program: Program) => {
        this.segment = program.segments[this.segmentIndex];
        program.segments.splice(this.segmentIndex, 1);
        renumberSegmentIds(program.segments);
    };

    revert = (program: Program) => {
        if (!this.segment) {
            throw new Error('No segment data!');
        }
        program.segments.splice(this.segmentIndex, 0, this.segment);
        renumberSegmentIds(program.segments);
    };
}

class AddSegmentAction implements ProgramChangeAction {
    afterIndex: number;
    segment: Segment;

    constructor(afterIndex: number, segment: Segment) {
        this.afterIndex = afterIndex;
        this.segment = segment;
    }

    apply = (program: Program) => {
        program.segments.splice(this.afterIndex, 0, this.segment);
        renumberSegmentIds(program.segments);
    };

    revert = (program: Program) => {
        program.segments.splice(this.afterIndex, 1);
        renumberSegmentIds(program.segments);
    };
}

class ReplaceProgramAction implements ProgramChangeAction {
    newProgram: Program;
    oldProgram?: Program;

    constructor(newProgram: Program) {
        this.newProgram = structuredClone(newProgram);
    }

    apply = (program: Program) => {
        this.oldProgram = structuredClone(program);
        // копия: следующие шаги правят массив программы, а повтор должен вернуть ответ таким, каким он пришёл
        program.segments = structuredClone(this.newProgram.segments);
        program.parameters = this.newProgram.parameters;
        renumberSegmentIds(program.segments);
    };

    revert = (program: Program) => {
        if (this.oldProgram) {
            // копия и здесь: снимок до ответа остаётся нетронутым, какие бы шаги ни отменяли после
            program.segments = structuredClone(this.oldProgram.segments);
            program.parameters = this.oldProgram.parameters;
        }
    };
}

class MoveSegmentsAction implements ProgramChangeAction {
    upperSegment: number;

    constructor(upperSegment: number) {
        this.upperSegment = upperSegment;
    }

    apply = (program: Program) => {
        this.permute(program, this.upperSegment);
    };

    revert = (program: Program) => {
        this.permute(program, this.upperSegment);
    };

    private permute = (program: Program, upperSegment: number) => {
        const first: Segment = program.segments[upperSegment];
        const second: Segment = program.segments[upperSegment + 1];

        program.segments[upperSegment] = second;
        program.segments[upperSegment + 1] = first;
        renumberSegmentIds(program.segments);
    };
}

class SegmentTextChangedAction implements ProgramChangeAction {
    segmentIndex: number;
    newValue: string;
    oldValue?: string;
    /** Голова курсора в newValue после последнего изменения (для redo в IDE). */
    cursorHeadAfterEdit: number;
    /** Голова курсора в oldValue в момент создания action (для точного undo в IDE). */
    cursorHeadBeforeEdit?: number;

    constructor(
        segmentIndex: number,
        newValue: string,
        cursorHeadAfterEdit?: number,
        cursorHeadBeforeEdit?: number
    ) {
        this.segmentIndex = segmentIndex;
        this.newValue = newValue;
        this.cursorHeadAfterEdit =
            cursorHeadAfterEdit === undefined
                ? newValue.length
                : Math.max(0, Math.min(cursorHeadAfterEdit, newValue.length));
        this.cursorHeadBeforeEdit = cursorHeadBeforeEdit;
    }

    apply = (program: Program) => {
        this.oldValue = program.segments[this.segmentIndex].text;
        program.segments[this.segmentIndex].text = this.newValue;
    };

    revert = (program: Program) => {
        if (this.oldValue === undefined) {
            throw new Error('No old text value');
        }

        program.segments[this.segmentIndex].text = this.oldValue;
    };
}
