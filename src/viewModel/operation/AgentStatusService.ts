import { Rpi } from '../../model/rpi';
import {
    ObserverService,
    Events,
} from '../../model/service/ObserverService.ts';
import { ViewModelRepository } from '../repository';
import { logBreadcrumb } from '../utils/logBreadcrumb.ts';
import { trackEvent } from '../utils/observerContext.ts';

/**
 * GH-337: почему проверяем, не занят ли проект: открыли проект, вернулись на
 * вкладку, оборвался свой сокет агента, сервер ответил замком
 */
export type ProjectBusyCheck = 'open' | 'return' | 'disconnect' | 'locked';

/** Чем кончилась проверка: проект занят, свободен или ответа нет */
export type ProjectBusyStatus = 'busy' | 'free' | 'unknown';

/** Пока проект занят, статус спрашиваем раз в секунду */
export const AGENT_STATUS_POLL_MS = 1000;
/** Событие «проект занят агентом» повторяется раз в 10 секунд, пока замок держится */
export const AGENT_BUSY_TRACK_MS = 10_000;
/** Сбои сети и 5xx: интервал опроса растёт вдвое, но не больше этого */
export const AGENT_STATUS_MAX_BACKOFF_MS = 30_000;

export interface AgentStatusTimers {
    now: () => number;
    setTimeout: (callback: () => void, ms: number) => unknown;
    clearTimeout: (handle: unknown) => void;
}

const browserTimers: AgentStatusTimers = {
    now: () => Date.now(),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) =>
        clearTimeout(handle as ReturnType<typeof setTimeout>),
};

interface Wait {
    projectId: string;
    reason: ProjectBusyCheck;
    since: number;
    lastTrackAt: number;
    /** Сбоев подряд: от них растёт интервал опроса */
    failures: number;
    /** Сбоев за всё ожидание: уходят в аналитику вместо каждого сбоя */
    failedChecks: number;
}

/**
 * GH-337: проект держит прогон агента, о котором эта вкладка не знает: он
 * идёт в другой вкладке или на другом устройстве, или свой сокет оборвался, а
 * сервер ещё не остановил прогон. Пока замок держится, правки, сборка и новый
 * запрос закрыты, как во время своего прогона, а статус опрашивается. Когда
 * проект освободился, редактор перечитывает проект и историю агента
 */
export class AgentStatusService {
    private wait: Wait | null = null;
    private timer: unknown = undefined;
    private hidden = false;
    /** Растёт при смене проекта и остановке: опоздавший ответ узнаёт себя и выходит */
    private generation = 0;
    private inFlight: Promise<ProjectBusyStatus> | null = null;
    /** Проект освободился, и идёт перечитывание: второй раз освобождать нечего */
    private releasing = false;
    private waiters: (() => void)[] = [];
    private onReleased: () => Promise<void> = async () => {};
    private ownRunActive: () => boolean = () => false;
    private onSessionExpired: () => void = () => {};

    constructor(
        private repository: ViewModelRepository,
        private rpi: Rpi,
        private observerService: ObserverService,
        private timers: AgentStatusTimers = browserTimers
    ) {}

    /** Что делать, когда проект освободился: перечитать проект и историю */
    setReleaseHandler = (handler: () => Promise<void>): void => {
        this.onReleased = handler;
    };

    /** Идёт ли свой прогон этой вкладки: тогда замок свой, и проверять нечего */
    setOwnRunCheck = (check: () => boolean): void => {
        this.ownRunActive = check;
    };

    setSessionExpiredHandler = (handler: () => void): void => {
        this.onSessionExpired = handler;
    };

    isBusy = (): boolean => this.wait !== null;

    /**
     * Проверить, не держит ли проект агент. duringOwnRun: проверка после
     * обрыва своего сокета, когда своё состояние ещё «идёт прогон»
     */
    check = (
        reason: ProjectBusyCheck,
        options: { duringOwnRun?: boolean } = {}
    ): Promise<ProjectBusyStatus> => {
        const projectId = this.watchableProjectId();
        if (!projectId) {
            return Promise.resolve('free');
        }
        // ожидание уже идёт: событие обнаружения второй раз не шлём, время не
        // сбрасываем. Проверяется раньше своего прогона: после обрыва сокета
        // своё состояние ещё «идёт прогон», а ждём уже сервер
        if (this.wait) {
            if (
                !this.hidden &&
                this.timer === undefined &&
                !this.inFlight &&
                !this.releasing
            ) {
                void this.poll();
            }
            return Promise.resolve('busy');
        }
        if (!options.duringOwnRun && this.ownRunActive()) {
            return Promise.resolve('free');
        }
        if (this.inFlight) {
            return this.inFlight;
        }
        const generation = this.generation;
        const request = this.firstCheck(projectId, reason, generation);
        this.inFlight = request;
        const done = () => {
            if (this.inFlight === request) {
                this.inFlight = null;
            }
        };
        request.then(done, done);
        return request;
    };

    /** Промис, который выполнится, когда проект освободится или ожидание прервут */
    waitUntilFree = (): Promise<void> =>
        this.wait
            ? new Promise((resolve) => this.waiters.push(resolve))
            : Promise.resolve();

    /** Вкладку скрыли или вернули. На скрытой опрос и события на паузе */
    onVisibilityChanged = (visible: boolean): void => {
        this.hidden = !visible;
        if (!visible) {
            this.cancelTimer();
            return;
        }
        void this.check('return');
    };

    /** Сервер ответил 423 на запрос по проекту */
    onProjectLocked = (projectId: string): void => {
        if (
            projectId !==
            this.repository.projectViewModelRepository.project()?.projectId
        ) {
            return;
        }
        void this.check('locked');
    };

    /** Смена проекта и уход со страницы: ожидание прошлого проекта больше не нужно */
    stop = (): void => {
        this.generation += 1;
        this.cancelTimer();
        this.inFlight = null;
        if (this.wait) {
            this.wait = null;
            this.repository.chatViewModelRepository.setProjectBusy(false);
        }
        this.resolveWaiters();
    };

    /** Проверять стоит только свой проект, у вошедшего, открытый для правки */
    private watchableProjectId = (): string | null => {
        const project = this.repository.projectViewModelRepository.project();
        if (
            !project ||
            !this.repository.userViewModelRepository.isAuthenticated() ||
            this.repository.projectViewModelRepository.projectIsReadonly()
        ) {
            return null;
        }
        return project.projectId;
    };

    private firstCheck = async (
        projectId: string,
        reason: ProjectBusyCheck,
        generation: number
    ): Promise<ProjectBusyStatus> => {
        const result = await this.rpi.getAgentStatusRequest(projectId);
        if (generation !== this.generation || this.wait) {
            return this.wait ? 'busy' : 'free';
        }
        if (result.isOk) {
            if (result.body?.running === true) {
                this.startWait(projectId, reason);
                return 'busy';
            }
            return 'free';
        }
        if (result.isUnauth) {
            this.onSessionExpired();
            return 'unknown';
        }
        if (this.isRetryable(result.code, result.isNetworkError)) {
            logBreadcrumb(
                'agent',
                'status check failed',
                { reason, code: result.code },
                'warning'
            );
            // свой сокет оборвался посреди прогона: сервер, скорее всего, ещё
            // держит проект, и снимать замок по сбою опроса нельзя
            if (reason === 'disconnect') {
                this.startWait(projectId, reason, 1);
                return 'busy';
            }
        }
        return 'unknown';
    };

    private isRetryable = (code: number, networkError?: boolean) =>
        networkError === true || code >= 500;

    private startWait = (
        projectId: string,
        reason: ProjectBusyCheck,
        failures = 0
    ): void => {
        const now = this.timers.now();
        this.wait = {
            projectId,
            reason,
            since: now,
            lastTrackAt: now,
            failures,
            failedChecks: failures,
        };
        this.repository.chatViewModelRepository.setProjectBusy(true);
        logBreadcrumb('agent', 'project busy', { reason });
        this.track('detected');
        this.schedule(this.delay());
    };

    private delay = (): number => {
        const failures = this.wait?.failures ?? 0;
        return failures === 0
            ? AGENT_STATUS_POLL_MS
            : Math.min(
                  AGENT_STATUS_POLL_MS * 2 ** failures,
                  AGENT_STATUS_MAX_BACKOFF_MS
              );
    };

    private schedule = (ms: number): void => {
        this.cancelTimer();
        if (this.hidden || !this.wait) {
            return;
        }
        this.timer = this.timers.setTimeout(() => {
            this.timer = undefined;
            void this.poll();
        }, ms);
    };

    private cancelTimer = (): void => {
        if (this.timer !== undefined) {
            this.timers.clearTimeout(this.timer);
            this.timer = undefined;
        }
    };

    private poll = async (): Promise<void> => {
        const wait = this.wait;
        if (!wait) {
            return;
        }
        const generation = this.generation;
        const request = this.rpi
            .getAgentStatusRequest(wait.projectId)
            .then((result): ProjectBusyStatus => {
                if (generation !== this.generation || this.wait !== wait) {
                    return 'unknown';
                }
                if (result.isOk) {
                    wait.failures = 0;
                    if (result.body?.running === true) {
                        this.trackWaitingIfDue();
                        this.schedule(this.delay());
                        return 'busy';
                    }
                    void this.release('free');
                    return 'free';
                }
                if (result.isUnauth) {
                    this.end('stopped');
                    this.onSessionExpired();
                    return 'unknown';
                }
                if (this.isRetryable(result.code, result.isNetworkError)) {
                    wait.failures += 1;
                    wait.failedChecks += 1;
                    this.trackWaitingIfDue();
                    this.schedule(this.delay());
                    return 'busy';
                }
                // 403 и 404: проекта не видно, ждать нечего
                this.end('stopped');
                return 'unknown';
            });
        this.inFlight = request;
        const done = () => {
            if (this.inFlight === request) {
                this.inFlight = null;
            }
        };
        request.then(done, done);
        await request;
    };

    private trackWaitingIfDue = (): void => {
        const wait = this.wait;
        if (!wait) {
            return;
        }
        const now = this.timers.now();
        if (now - wait.lastTrackAt >= AGENT_BUSY_TRACK_MS) {
            wait.lastTrackAt = now;
            this.track('waiting');
        }
    };

    /** Проект свободен: перечитать всё и снять замок */
    private release = async (result: 'free'): Promise<void> => {
        const wait = this.wait;
        if (!wait || this.releasing) {
            return;
        }
        const generation = this.generation;
        this.releasing = true;
        this.cancelTimer();
        this.track('released', { result });
        logBreadcrumb('agent', 'project released', { reason: wait.reason });
        try {
            // замок снимаем после перечитывания: иначе правка человека легла бы на старую программу
            await this.onReleased();
        } finally {
            this.releasing = false;
            if (generation === this.generation && this.wait === wait) {
                this.wait = null;
                this.repository.chatViewModelRepository.setProjectBusy(false);
                this.resolveWaiters();
            }
        }
    };

    /** Ждать бесполезно (сессия истекла, проекта не видно): замок снимаем без перечитывания */
    private end = (result: 'stopped'): void => {
        if (!this.wait) {
            return;
        }
        this.cancelTimer();
        this.track('released', { result });
        this.wait = null;
        this.repository.chatViewModelRepository.setProjectBusy(false);
        this.resolveWaiters();
    };

    private resolveWaiters = (): void => {
        const waiters = this.waiters;
        this.waiters = [];
        waiters.forEach((resolve) => resolve());
    };

    private track = (
        phase: 'detected' | 'waiting' | 'released',
        extra: Record<string, unknown> = {}
    ): void => {
        const wait = this.wait;
        if (!wait) {
            return;
        }
        trackEvent(
            this.observerService,
            this.repository,
            Events.EVENT_PROJECT_AGENT_BUSY,
            {
                phase,
                reason: wait.reason,
                waited_seconds: Math.round(
                    (this.timers.now() - wait.since) / 1000
                ),
                ...(wait.failedChecks
                    ? { failed_checks: wait.failedChecks }
                    : {}),
                ...extra,
            }
        );
    };
}
