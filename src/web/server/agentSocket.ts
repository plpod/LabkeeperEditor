import {
    CompileErrorResult,
    CompileErrorResultList,
    CompileSuccessResult,
    Program,
} from '../../model/domain.ts';
import {
    AgentClosedReason,
    AgentEvent,
    AgentHandlers,
    AgentSession,
    AgentSessionCloseKind,
    AgentSessionParams,
    AgentSocket,
    AgentStopReason,
    AGENT_STOP_REASONS,
    AGENT_TIMEOUT_MS,
} from '../../model/rpi/agentSocket.ts';
import { Hunk } from '../../model/domain.ts';
import { wsUrl, WS_URLS } from '../../constants.ts';
import { getSessionId, withSessionQuery } from '../session.ts';
import { withSegmentIds } from '../../viewModel/utils/segmentId.ts';
import { logBreadcrumb } from '../../viewModel/utils/logBreadcrumb.ts';
import { reportToSentry } from '../../viewModel/utils/reportUnexpectedError.ts';

type ServerFrame = {
    type?: string;
    totalTokens?: number;
    elapsedTimeMillis?: number;
    toolName?: unknown;
    message?: string | null;
    stopReason?: AgentStopReason;
    program?: Program;
    hunks?: Hunk[];
    contextTokens?: unknown;
    maxContextTokens?: unknown;
    // кадры компиляции разбираются защитно: вместо отсутствующего поля сервер шлёт null
    pdf?: unknown;
    markdown?: unknown;
    errors?: unknown;
};

/**
 * Причина, которой фронт не знает, считается ошибкой. Иначе новая причина с
 * сервера молча прошла бы как успех, а гостю применилась бы программа.
 * Присланное значение сохраняется: без него в отчёте видна только UnknownError
 */
function toStopReason(value: unknown): {
    stopReason: AgentStopReason;
    unknownStopReason?: string;
} {
    if (AGENT_STOP_REASONS.includes(value as AgentStopReason)) {
        return { stopReason: value as AgentStopReason };
    }
    const unknownStopReason =
        typeof value === 'string' ? value : String(JSON.stringify(value));
    logBreadcrumb(
        'agent',
        'unknown stop reason',
        { stopReason: unknownStopReason },
        'warning'
    );
    return { stopReason: 'UnknownError', unknownStopReason };
}

/** Поле значения, если это объект: у null, строки и числа полей нет */
function field(value: unknown, name: string): unknown {
    return value !== null && typeof value === 'object'
        ? (value as Record<string, unknown>)[name]
        : undefined;
}

const asString = (value: unknown): string | undefined =>
    typeof value === 'string' ? value : undefined;

/** Число токенов из кадра: всё, что не целое неотрицательное число, считается пустым полем */
const asTokenCount = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0
        ? value
        : undefined;

function toCompilationFinished(frame: ServerFrame): AgentEvent {
    const pdfUri = asString(field(frame.pdf, 'pdfUri'));
    const segments = field(frame.markdown, 'segments');
    const markdown = Array.isArray(segments)
        ? ({ segments } as CompileSuccessResult)
        : undefined;
    if (pdfUri === undefined && !markdown) {
        // по спеке одно из полей есть всегда, а событие всё равно нужно: сборка была
        logBreadcrumb(
            'agent',
            'compilation without result',
            undefined,
            'warning'
        );
    }
    return { kind: 'compilationFinished', pdfUri, markdown };
}

/** Без списка ошибок событие всё равно нужно: сборка была и не удалась */
function toCompileErrors(value: unknown): CompileErrorResultList {
    const errors = field(value, 'errors');
    if (!Array.isArray(errors)) {
        logBreadcrumb('agent', 'bad compilation errors', undefined, 'warning');
    }
    return {
        errors: Array.isArray(errors) ? (errors as CompileErrorResult[]) : [],
        unfinishedPdfUri: asString(field(value, 'unfinishedPdfUri')),
    };
}

/** Превращает кадр сервера в событие домена. Неизвестный тип отбрасывается. */
function toEvent(frame: ServerFrame): AgentEvent | null {
    switch (frame.type) {
        case 'modelFinished':
            return {
                kind: 'modelFinished',
                totalTokens: Number(frame.totalTokens ?? 0),
                elapsedTimeMillis: Number(frame.elapsedTimeMillis ?? 0),
            };
        case 'toolCall':
            // кадр без внятного имени не выбрасываем: вызов мог что-то записать
            return {
                kind: 'toolCall',
                toolName:
                    typeof frame.toolName === 'string' ? frame.toolName : '',
            };
        case 'agentFinished':
        case 'agentFinishedUnauthorized':
            return {
                kind: 'finished',
                message: frame.message ?? null,
                ...toStopReason(frame.stopReason),
                program: frame.program,
                hunks: frame.hunks,
                contextTokens: asTokenCount(frame.contextTokens),
                maxContextTokens: asTokenCount(frame.maxContextTokens),
            };
        case 'compilationStarted':
            return { kind: 'compilationStarted' };
        case 'compilationFinished':
            return toCompilationFinished(frame);
        case 'compilationFailed':
            return {
                kind: 'compilationFailed',
                errors: toCompileErrors(frame.errors),
            };
        default:
            return null;
    }
}

/**
 * Сколько раз пробуем открыть сокет, прежде чем сдаться. Запрос уходит только
 * после открытия, поэтому повтор ничего не задвоит. На телефоне сокет бывает не
 * открывается с первого раза: сеть или прокси оператора рвут рукопожатие, и
 * человек видел ошибку там, где хватило бы второй попытки
 */
export const AGENT_CONNECT_ATTEMPTS = 2;
/** Пауза перед повтором: мгновенный повтор после отказа сервера упал бы так же */
export const AGENT_RECONNECT_DELAY_MS = 1000;
/**
 * GH-357: столько ждём открытия одной попытки. Немой обрыв рукопожатия
 * без этого ждал системного таймаута TCP, около 75 секунд, и только потом
 * шла вторая попытка
 */
export const AGENT_CONNECT_TIMEOUT_MS = 12_000;

/**
 * GH-337: коды закрытия сокета (asyncapi). 1000 сервер считает остановкой
 * человеком и прогон в историю не пишет, поэтому 1000 только по кнопке «Стоп»
 * и после финала, когда прогона уже нет. Свой таймаут, уход из проекта и
 * брошенная попытка подключения закрываются 4000: сервер запишет прогон как
 * прерванный, и человек увидит в истории, за что списаны токены
 */
export const AGENT_CLOSE_STOPPED = 1000;
export const AGENT_CLOSE_INTERRUPTED = 4000;

/**
 * Одна сессия агента поверх WebSocket.
 * Завершиться можно четырьмя способами: финальным событием, таймаутом, обрывом и ошибкой.
 * Все они сходятся в settle(), иначе получим либо двойное завершение,
 * либо навсегда висящий чат в состоянии загрузки.
 */
function openSession(
    url: string,
    startFrame: object,
    handlers: AgentHandlers,
    timeoutMs: number
): AgentSession {
    let settled = false;
    let opened = false;
    // после закрытия сессии очередь не должна дописывать события: смена проекта
    // гасит сокет, а висящий в очереди обработчик написал бы уже в чужую ленту
    let cancelled = false;
    let socket: WebSocket | null = null;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let connectTimer: ReturnType<typeof setTimeout> | undefined;
    // события обрабатываются асинхронно (на toolCall уходит запрос за hunks),
    // поэтому очередь, иначе финальный ответ обгонит строки ленты
    let queue: Promise<void> = Promise.resolve();

    const timer = setTimeout(() => settle('timeout'), timeoutMs);

    function detach(target: WebSocket, code: number): void {
        target.onopen = null;
        target.onmessage = null;
        target.onclose = null;
        target.onerror = null;
        if (
            target.readyState === WebSocket.OPEN ||
            target.readyState === WebSocket.CONNECTING
        ) {
            target.close(code);
        }
    }

    /** Код закрытия по умолчанию: финал закрывает 1000, любой обрыв 4000 */
    function settle(
        reason?: AgentClosedReason,
        code = reason ? AGENT_CLOSE_INTERRUPTED : AGENT_CLOSE_STOPPED
    ): void {
        if (settled) {
            return;
        }
        settled = true;
        if (reason) {
            cancelled = true;
        }
        logBreadcrumb(
            'agent',
            reason ? `closed ${reason}` : cancelled ? 'cancelled' : 'finished',
            {
                reason: reason ?? (cancelled ? 'cancelled' : 'finished'),
                opened,
                attempt,
            },
            reason && reason !== 'timeout' ? 'warning' : 'info'
        );
        clearTimeout(timer);
        clearTimeout(retryTimer);
        clearTimeout(connectTimer);
        if (socket) {
            detach(socket, code);
        }
        if (reason) {
            handlers.onClosed(reason);
        }
    }

    const enqueue = (event: AgentEvent) => {
        queue = queue
            .then(() => (cancelled ? undefined : handlers.onEvent(event)))
            .catch(() => {});
    };

    const onMessage = (raw: MessageEvent) => {
        let frame: ServerFrame;
        try {
            frame = JSON.parse(String(raw.data));
        } catch {
            logBreadcrumb('agent', 'bad frame', undefined, 'warning');
            return;
        }
        const event = toEvent(frame);
        if (!event) {
            logBreadcrumb(
                'agent',
                `ignored frame ${String(frame.type ?? 'unknown')}`,
                { type: frame.type },
                'debug'
            );
            return;
        }
        logBreadcrumb('agent', `event ${event.kind}`, {
            kind: event.kind,
            ...(event.kind === 'toolCall' ? { toolName: event.toolName } : {}),
            ...(event.kind === 'finished'
                ? { stopReason: event.stopReason }
                : {}),
        });
        if (event.kind === 'finished') {
            // по ТЗ соединение живёт ровно один запрос: гасим его сами, не ждём сервер
            settle();
        }
        enqueue(event);
    };

    // ошибка и закрытие приходят парой, но обработчики снимаются на первом из них.
    // GH-357: зависшую попытку повторяем сразу, а после отказа сервера с паузой
    const onGone = (hung = false) => {
        clearTimeout(connectTimer);
        if (opened || attempt >= AGENT_CONNECT_ATTEMPTS) {
            settle(opened ? 'closed' : 'connect_failed');
            return;
        }
        if (socket) {
            detach(socket, AGENT_CLOSE_INTERRUPTED);
            socket = null;
        }
        logBreadcrumb(
            'agent',
            'connect retry',
            { url, attempt, hung },
            'warning'
        );
        if (hung) {
            connect();
            return;
        }
        retryTimer = setTimeout(connect, AGENT_RECONNECT_DELAY_MS);
    };

    /** false, если сокет не создать вовсе: такой адрес повтор не исправит */
    function connect(): boolean {
        if (settled) {
            return false;
        }
        attempt += 1;
        let created: WebSocket;
        try {
            logBreadcrumb('agent', 'connect', { url, attempt });
            created = new WebSocket(url);
        } catch (error) {
            clearTimeout(timer);
            settled = true;
            cancelled = true;
            logBreadcrumb('agent', 'connect_failed', { url, attempt }, 'error');
            // браузер не принял сам адрес: это ошибка кода, а не сети, и в
            // отличие от неоткрывшегося сокета она нужна в Bugsink
            reportToSentry('agent.socket_create', error);
            // отложенно: вызывающий ещё не получил сессию, и сброс session
            // внутри onClosed был бы тут же перезатёрт присваиванием
            queueMicrotask(() => handlers.onClosed('connect_failed'));
            return false;
        }
        socket = created;
        connectTimer = setTimeout(() => {
            logBreadcrumb(
                'agent',
                'connect timeout',
                { url, attempt },
                'warning'
            );
            onGone(true);
        }, AGENT_CONNECT_TIMEOUT_MS);
        created.onopen = () => {
            opened = true;
            clearTimeout(connectTimer);
            logBreadcrumb('agent', 'open', { url, attempt });
            created.send(JSON.stringify(startFrame));
        };
        created.onmessage = onMessage;
        created.onerror = () => onGone();
        created.onclose = () => onGone();
        return true;
    }

    if (!connect()) {
        return { close: () => {} };
    }

    return {
        close: (kind: AgentSessionCloseKind = 'leave') => {
            cancelled = true;
            settle(
                undefined,
                kind === 'stop' ? AGENT_CLOSE_STOPPED : AGENT_CLOSE_INTERRUPTED
            );
        },
    };
}

// адрес собирается один раз при создании сокета: пришедший позже sessionId в него уже не подложить
function socketUrlWithSession(url: string): string {
    if (!getSessionId()) {
        logBreadcrumb('agent', 'socket without session id', { url }, 'warning');
    }
    return withSessionQuery(url);
}

export class WebAgentSocket implements AgentSocket {
    constructor(private timeoutMs: number = AGENT_TIMEOUT_MS) {}

    startAgent(
        projectId: string,
        params: AgentSessionParams,
        handlers: AgentHandlers
    ): AgentSession {
        return openSession(
            socketUrlWithSession(
                wsUrl(WS_URLS.projectAgent.replace('{id}', projectId))
            ),
            { type: 'startAgent', ...params },
            handlers,
            this.timeoutMs
        );
    }

    startAgentUnauthorized(
        params: AgentSessionParams & { program: Program },
        handlers: AgentHandlers
    ): AgentSession {
        return openSession(
            socketUrlWithSession(wsUrl(WS_URLS.unauthorizedAgent)),
            {
                type: 'startAgentUnauthorized',
                ...params,
                // без id сегментов сервер не сопоставит hunks
                program: withSegmentIds(params.program),
            },
            handlers,
            this.timeoutMs
        );
    }
}
