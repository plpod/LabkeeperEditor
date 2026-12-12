import {
    CompileErrorResultList,
    CompileSuccessResult,
    Hunk,
    Program,
} from '../domain.ts';

/**
 * Общий срок на прогон: столько ждём финальное событие с момента запуска.
 * Серверный срок больше, и с коротким фронт рубил соединение агенту, который
 * просто долго думает. С этим числом связаны ещё три места: тексты stop.timeout
 * и guest_login_hint_limit в обоих словарях и proxy_read_timeout в конфигах
 * nginx, править вместе.
 */
export const AGENT_TIMEOUT_MS = 10 * 60 * 1000;

/** Варианты Context Size и Max Iterations задал заказчик */
export const AGENT_TOKEN_OPTIONS = [100000, 200000, 300000];
export const AGENT_ITERATION_OPTIONS = [200, 500, 1000];
/** Значения по умолчанию тоже от заказчика. Сохранённые раньше переписывает миграция persistence */
export const AGENT_DEFAULT_MAX_TOKENS = 100000;
export const AGENT_DEFAULT_ITERATIONS = 500;

/**
 * Режим прогона, поле mode из StartAgentSpec. В ask агент только читает
 * проект и отвечает: пишущих инструментов и сборки у него нет. Не путать
 * с агентским режимом страницы, это другой адрес и другая раскладка
 */
export type AgentRunMode = 'agent' | 'ask';
export const AGENT_DEFAULT_RUN_MODE: AgentRunMode = 'agent';

/** Почему агент остановился. Совпадает с AgentStopReason из asyncapi. */
export type AgentStopReason =
    | 'Done'
    | 'ContextOverflow'
    | 'IterationLimit'
    | 'Timeout'
    | 'UnauthorizedLimitExceeded'
    | 'PaymentRequired'
    | 'Locked'
    /** Текст запроса длиннее допустимого, прогона не было */
    | 'PromptTooLong'
    /** Агент попытался превысить лимит файла или сегментов, его остановили, сделанное сохранено */
    | 'QuotaExceeded'
    /** GH-335: модель недоступна у провайдера (LabkeeperServer#776), документ ни при чём */
    | 'ProviderUnavailable'
    | 'UnknownError';

export const AGENT_STOP_REASONS: AgentStopReason[] = [
    'Done',
    'ContextOverflow',
    'IterationLimit',
    'Timeout',
    'UnauthorizedLimitExceeded',
    'PaymentRequired',
    'Locked',
    'PromptTooLong',
    'QuotaExceeded',
    'ProviderUnavailable',
    'UnknownError',
];

/** Инструменты агента, которые знает фронт: это enum toolName из AgentToolCallSpec, но сервер добавляет новые раньше, чем обновится фронт */
export const AGENT_TOOL_NAMES = [
    'list_workspace',
    'read_segment',
    'read_segments',
    'search_segments',
    'read_file',
    // распознавание текста картинки или скана pdf: платное, но проект не меняет
    'read_text_from_image',
    'add_segment',
    'add_lines_to_segment',
    'delete_lines_from_segment',
    'replace_text_in_segment',
    'delete_segment',
    'add_file',
    'add_lines_to_file',
    'delete_lines_from_file',
    'replace_text_in_file',
    'delete_file',
    'set_segment_parameters',
    // GH-284: округление, движок LaTeX и тип проекта
    'set_project_parameters',
    'done',
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

export type AgentEvent =
    | { kind: 'modelFinished'; totalTokens: number; elapsedTimeMillis: number }
    /** Имя любое, в том числе пустое: незнакомый инструмент тоже мог поменять проект */
    | { kind: 'toolCall'; toolName: string }
    /** Сборку запускает сам агент, в toolCall её нет. Вместо итога может сразу прийти финал: оплата, замок */
    | { kind: 'compilationStarted' }
    /** По спеке ровно одно из полей, но кадр без обоих тоже значит, что сборка была */
    | {
          kind: 'compilationFinished';
          pdfUri?: string;
          markdown?: CompileSuccessResult;
      }
    | { kind: 'compilationFailed'; errors: CompileErrorResultList }
    | {
          kind: 'finished';
          message: string | null;
          stopReason: AgentStopReason;
          /**
           * GH-320: причина, которой фронт не знает, как её прислал сервер (или
           * её нет вовсе). stopReason тогда UnknownError, а это значение уходит
           * в аналитику и Sentry, чтобы сбой контракта было видно сразу
           */
          unknownStopReason?: string;
          /** Только у неавторизованного: программа приезжает в финальном событии */
          program?: Program;
          /** Только у неавторизованного: hunks приезжают одним куском */
          hunks?: Hunk[];
          /** Заполненность контекста в конце прогона: null, если до модели дело не дошло */
          contextTokens?: number | null;
          maxContextTokens?: number | null;
      };

/**
 * Почему сессия закончилась без финального события.
 * `timeout` — финальное событие не пришло за отведённый срок,
 * `closed` — сервер закрыл соединение раньше времени,
 * `connect_failed` — соединение не удалось установить вовсе.
 */
export type AgentClosedReason = 'timeout' | 'closed' | 'connect_failed';

export interface AgentHandlers {
    /** Обработка события может быть асинхронной: на toolCall подтягиваются hunks */
    onEvent: (event: AgentEvent) => void | Promise<void>;
    onClosed: (reason: AgentClosedReason) => void;
}

export interface AgentSessionParams {
    prompt: string;
    numberIterations: number;
    maxTokens: number;
    /** Шлём всегда: сервер без поля компилирует, и выключенная галка потерялась бы молча */
    compilationAllowed: boolean;
    /** Тоже шлём всегда: в ask сервер сам игнорирует compilationAllowed */
    mode: AgentRunMode;
}

/**
 * GH-337: как закрывается сессия. stop это кнопка «Стоп»: сервер отменяет
 * прогон и не пишет его в историю. leave это уход из проекта посреди
 * прогона: сервер пишет в историю, что прогон прерван и что он успел
 * изменить
 */
export type AgentSessionCloseKind = 'stop' | 'leave';

export interface AgentSession {
    /** Закрыть соединение и снять таймер. Идемпотентно. По умолчанию leave */
    close(kind?: AgentSessionCloseKind): void;
}

/**
 * Порт агента. Отдельно от Rpi, потому что это не запрос-ответ, а поток событий.
 * Реализация живёт в web/server, viewModel про WebSocket ничего не знает.
 */
export interface AgentSocket {
    startAgent(
        projectId: string,
        params: AgentSessionParams,
        handlers: AgentHandlers
    ): AgentSession;

    startAgentUnauthorized(
        params: AgentSessionParams & { program: Program },
        handlers: AgentHandlers
    ): AgentSession;
}
