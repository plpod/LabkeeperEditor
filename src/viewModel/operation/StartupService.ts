import { LoginRequestState, ViewModelRepository } from '../repository';
import { Routes } from '../routes.ts';
import { OpenParams, Program, Project, UserInfo } from '../../model/domain.ts';
import {
    GuestAgentState,
    RequestResult,
    RichProject,
    Rpi,
} from '../../model/rpi';
import { ProgramService } from '../../model/service/ProgramService.ts';
import { LoaderService } from '../domain/LoaderService.ts';
import {
    Events,
    ObserverService,
    States,
} from '../../model/service/ObserverService.ts';
import { IdeService } from '../domain/IdeService.ts';
import { TokenPageService } from './TokenPageService.ts';
import { ResetService } from '../domain/ResetService.ts';
import { HunkService } from './HunkService.ts';
import type { AgentChatService } from './AgentChatService.ts';
import type { ProjectPageService } from './ProjectPageService.ts';
import { logBreadcrumb } from '../utils/logBreadcrumb.ts';
import { reportToSentry } from '../utils/reportUnexpectedError.ts';
import { trackEvent } from '../utils/observerContext.ts';
import { AGENT_MODE_SUFFIX } from '../utils/agentModePath.ts';
import type { Language } from '../dictionaries';

/** Server error code for a Yandex ID account without any email */
export const OAUTH_NO_EMAIL_ERROR = 'oauth_no_email';
const HTTP_TOO_MANY_REQUESTS = 429;

const qrPagePattern = /\/qr\/v\d+/i;
const projectPagePattern = /\/project\/\S+/i;

/** Программа примера загружается по slug, без текста в query. */
export type StartupQuery = {
    example?: string;
    exampleProgram?: Program;
};

/** GH-320: сколько ждёт просьба собрать документ после входа */
const COMPILE_AFTER_LOGIN_TTL_MS = 30 * 60 * 1000;

export class StartupService {
    rpi: Rpi;
    programService: ProgramService;
    loader: LoaderService;
    repository: ViewModelRepository;
    observerService: ObserverService;
    ideService: IdeService;
    tokenPageService: TokenPageService;
    resetService: ResetService;
    private hunkService: HunkService | null = null;
    private agentChatService: AgentChatService | null = null;
    private projectPageService: ProjectPageService | null = null;

    constructor(
        rpi: Rpi,
        programService: ProgramService,
        loader: LoaderService,
        repository: ViewModelRepository,
        observerService: ObserverService,
        ideService: IdeService,
        tokenPageService: TokenPageService,
        resetService: ResetService
    ) {
        this.rpi = rpi;
        this.programService = programService;
        this.loader = loader;
        this.repository = repository;
        this.ideService = ideService;
        this.observerService = observerService;
        this.tokenPageService = tokenPageService;
        this.resetService = resetService;
    }

    private track(event: string, properties?: Record<string, unknown>) {
        trackEvent(this.observerService, this.repository, event, properties);
    }

    setAgentChatService = (agentChatService: AgentChatService) => {
        this.agentChatService = agentChatService;
    };

    setHunkService = (hunkService: HunkService) => {
        this.hunkService = hunkService;
    };

    setProjectPageService = (projectPageService: ProjectPageService) => {
        this.projectPageService = projectPageService;
    };

    onAppEnterWithOauthCode = async (code: string, state: string) => {
        // GH-325: «Назад» и восстановленная вкладка приводят сюда с кодом, который
        // уже обменян. Сервер отвечает на него 401, и вошедший видел «Ошибку входа»
        const current = await this.rpi.getUserInfoRequest();
        if (current.isOk && current.body.isAuthenticated) {
            logBreadcrumb('startup', 'oauth code skipped: already signed in');
            await this.onAppStartup();
            return;
        }
        const response = await this.rpi.oauthCodeRequest(code, state);

        if (!response.isOk) {
            const rateLimited = response.code === HTTP_TOO_MANY_REQUESTS;
            // A Yandex ID without email cannot become a user: say so instead of a generic error
            const state: LoginRequestState = rateLimited
                ? 'tooManyRequests'
                : (response.body as { error?: unknown } | undefined)?.error ===
                    OAUTH_NO_EMAIL_ERROR
                  ? 'oauth_no_email'
                  : 'oauth_error';
            this.track(Events.EVENT_LOGIN_FAILED, {
                method: 'oauth',
                reason: rateLimited ? 'too_many_requests' : state,
            });
            if (rateLimited) {
                this.track(Events.EVENT_AUTH_RATE_LIMITED, {
                    endpoint: 'oauth_code',
                });
            }
            this.repository.authViewModelRepository.setCurrentView('login');
            this.repository.authViewModelRepository.setLoginRequest(state);
        } else {
            this.track(Events.EVENT_LOGIN_SUCCEEDED, { method: 'oauth' });
        }

        await this.onAppStartup();
    };

    onQrPageEnter = (version: string) => {
        if (version === 'v1') {
            this.track(Events.EVENT_QR_V1);
        }
    };

    onAppStartup = async (
        captcha?: string,
        open?: OpenParams,
        query: StartupQuery = {}
    ): Promise<void> => {
        // до первого события сессии: язык должен прийти уже с её стартом
        this.observerService.setUserState(
            States.STATE_LANGUAGE,
            this.repository.persistenceViewModelRepository.language()
        );
        // Открываем то, с чем пришли на страницу. Пока ждём user-info, человек
        // мог уйти дальше по приложению, например создать проект: тот уже
        // открыт и собирается, и по новому адресу его открыли бы второй раз
        const entryLocation = this.repository.location();
        if (query.example) {
            const loaded = await this.loadExampleProgram(query.example);
            query = loaded.query;
            open = open ?? loaded.open;
        }
        logBreadcrumb('startup', 'onAppStartup', {
            location: this.repository.location(),
            hasCaptcha: Boolean(captcha),
            hasExample: Boolean(query.exampleProgram),
        });
        await this.loadBillingPricing();

        const result: RequestResult<UserInfo> =
            await this.rpi.getUserInfoRequest();

        if (!result.isOk) {
            // OpenPanel копит события до профиля: без ответа о пользователе представляемся
            // гостем, иначе очередь висела бы до закрытия вкладки
            this.initObservers(undefined);
            // об обрыве связи уже сказало общее сообщение, второе такое же не нужно
            if (!result.isNetworkError) {
                this.repository.toast(
                    this.repository.dictionary.filemanager.errors.noNetwork,
                    'error'
                );
            }
            // GH-325: со страницы кода «Назад» не должен возвращать на неё
            this.repository.setLocation(Routes.Home, {
                replace: this.isEditorLandingPath(this.repository.location()),
            });
            return;
        }

        const userInfo = result.body;
        this.repository.userViewModelRepository.setUserInfo(userInfo);
        this.repository.settingsViewModelRepository.setShowPrivacyPolicyAcceptanceModal(
            userInfo.isAuthenticated && userInfo.privacyPolicyAccepted === false
        );
        await this.syncCrossBorderConsent(userInfo);

        this.observerService.setUserState(States.USER_ID, String(userInfo.id));
        this.observerService.setUserState(
            States.STATE_ONLINE,
            String(userInfo.isAuthenticated)
        );
        this.initObservers(
            userInfo.isAuthenticated ? String(userInfo.id) : undefined
        );
        this.repository.settingsViewModelRepository.setCaptchaBypassToken(
            captcha
        );

        const locationWithoutLastSlash = this.cutOfLastSlash(entryLocation);
        let compileQuery = false;
        // GH-320: просьба собрать без проекта относится к проекту по умолчанию
        let openedDefault = false;
        // HOME PAGE ENTER
        if (
            locationWithoutLastSlash === Routes.Home ||
            qrPagePattern.test(locationWithoutLastSlash)
        ) {
            await this.openDefaultProject(userInfo, open, query);
            openedDefault = true;
            compileQuery = this.hasExampleProgram(query);
        }

        // OAUTH
        else if (locationWithoutLastSlash === Routes.CodePage) {
            const lastOpenedProjectUuid =
                this.repository.persistenceViewModelRepository.lastOpenedProjectUuid();
            this.repository.persistenceViewModelRepository.setLastOpenedProjectUuid(
                undefined
            );
            if (lastOpenedProjectUuid) {
                await this.openProjectById(userInfo, lastOpenedProjectUuid);
            }
            // GH-325: проекта до входа не было, или он не открылся (удалён,
            // закрыт): вместо вечного индикатора на странице кода проект по умолчанию
            if (this.isOnCodePage()) {
                await this.openDefaultProject(userInfo, open, query);
                openedDefault = true;
                compileQuery = this.hasExampleProgram(query);
            }
            if (this.isOnCodePage()) {
                this.repository.setLocation(Routes.ProjectDefault, {
                    replace: true,
                });
            }
        }

        // PROJECT DEFAULT PAGE ENTER, в том числе в агентском режиме:
        // /project/default/agent это тот же проект по умолчанию, а не проект с id default
        else if (
            this.withoutAgentMode(locationWithoutLastSlash) ===
            Routes.ProjectDefault
        ) {
            await this.openDefaultProject(userInfo, open, query);
            openedDefault = true;
            compileQuery = this.hasExampleProgram(query);
        }

        // PAY PAGE ENTER
        else if (locationWithoutLastSlash === Routes.Pay) {
            if (
                !this.repository.billingViewModelRepository.paymentWidgetToken()
            ) {
                if (!userInfo.isAuthenticated) {
                    this.repository.setLocation(Routes.Tokens);
                } else {
                    const restored =
                        await this.tokenPageService.restorePendingPurchaseForPayPage();
                    if (!restored) {
                        this.repository.setLocation(Routes.Tokens);
                    }
                }
            }
        }

        // PROJECTS PAGE ENTER
        else if (locationWithoutLastSlash === Routes.Projects) {
            if (!userInfo.isAuthenticated) {
                await this.openDefaultProject(userInfo, open, query);
                openedDefault = true;
                compileQuery = this.hasExampleProgram(query);
            }
        }

        // PROJECT BY ID PAGE ENTER
        else if (projectPagePattern.test(locationWithoutLastSlash)) {
            const id = this.extractProjectIdFromUrl(entryLocation);
            await this.openProjectById(userInfo, id);
        }

        if (userInfo.isAuthenticated) {
            await this.loader.loadProjects();
        }

        this.ideService.onProgramUpdated();
        if (compileQuery) {
            await this.projectPageService?.runAutomatically('example');
        } else if (
            userInfo.isAuthenticated &&
            this.takeCompileAfterLogin(openedDefault)
        ) {
            await this.projectPageService?.runAutomatically('after_login');
        }
    };

    /**
     * GH-320: гость вошёл, чтобы собрать документ с файлами, и сборка
     * запускается сама. Просьба одноразовая и живёт полчаса: вход ради
     * чего-то другого через день документ не собирает
     */
    private takeCompileAfterLogin = (openedDefault: boolean): boolean => {
        const persistence = this.repository.persistenceViewModelRepository;
        const request = persistence.compileAfterLoginRequest();
        if (request === null) {
            return false;
        }
        persistence.setCompileAfterLoginRequest(null);
        const project = this.repository.projectViewModelRepository.project();
        // собирается тот документ, ради которого входили, а не открытый позже другой
        const sameDocument = request.projectId
            ? project?.projectId === request.projectId
            : openedDefault;
        return (
            Date.now() - request.at < COMPILE_AFTER_LOGIN_TTL_MS &&
            Boolean(project) &&
            sameDocument
        );
    };

    private isOnCodePage = (): boolean =>
        this.cutOfLastSlash(this.repository.location()) === Routes.CodePage;

    /** Язык выбран в шапке или меню: аналитика узнаёт и о смене, и о новом языке сессии */
    onLanguageSelected = (language: Language): void => {
        const persistence = this.repository.persistenceViewModelRepository;
        const from = persistence.language();
        if (from === language) {
            return;
        }
        this.track(Events.EVENT_LANGUAGE_CHANGED, { from, to: language });
        persistence.setLanguage(language);
        this.observerService.setUserState(States.STATE_LANGUAGE, language);
    };

    // аналитику не ждём: её сеть стояла ровно между «узнали пользователя» и открытием проекта
    private initObservers = (userId: string | undefined) => {
        void Promise.resolve(this.observerService.init(userId)).catch((error) =>
            reportToSentry('startup.observerInit', error)
        );
    };

    private loadBillingPricing = async (): Promise<void> => {
        this.repository.billingViewModelRepository.setPricingRequestState(
            'loading'
        );

        const result = await this.rpi.getBillingPricingRequest();
        if (result.isOk) {
            this.repository.billingViewModelRepository.setPricing(result.body);
            this.repository.billingViewModelRepository.setPricingRequestState(
                'ok'
            );
            return;
        }
        this.repository.billingViewModelRepository.setPricingRequestState(
            'error'
        );
    };

    /**
     * After the first {@link onAppStartup}, in-app navigation (e.g. from /tokens) does not run
     * startup again, so `/project/default` never resolves to `/project/:id` for signed-in users.
     * Call this instead of `navigate(Routes.ProjectDefault)` from the SPA.
     */
    openEditorAfterSpaNavigation = async (): Promise<void> => {
        this.track(Events.EVENT_EDITOR_OPENED_FROM_MARKETING, {
            source: 'marketing_header',
        });
        const userInfo: UserInfo = {
            email: this.repository.userViewModelRepository.email(),
            id: this.repository.userViewModelRepository.id(),
            isAuthenticated:
                this.repository.userViewModelRepository.isAuthenticated(),
            privacyPolicyAccepted: false,
            crossBorderDataTransferPolicyAccepted: false,
            tokenBalance:
                this.repository.userViewModelRepository.tokenBalance(),
        };
        await this.openDefaultProject(userInfo);
    };

    /**
     * Согласие на трансграничную передачу человек мог дать ещё гостем, тогда
     * оно осталось только в браузере. Досылаем его сразу после входа, иначе
     * плашка выскочит второй раз уже под своим аккаунтом
     */
    private syncCrossBorderConsent = async (userInfo: UserInfo) => {
        const acceptedLocally =
            this.repository.persistenceViewModelRepository.crossBorderConsentAcceptedLocally();
        if (
            !userInfo.isAuthenticated ||
            userInfo.crossBorderDataTransferPolicyAccepted ||
            !acceptedLocally
        ) {
            return;
        }
        await this.agentChatService?.sendCrossBorderConsent();
    };

    // несобранный проект открываем на агенте: у latex нет pdf, у остальных нет lastProgramResult
    private showAgentIfNeverCompiled = (project?: RichProject) => {
        const projectRepository = this.repository.projectViewModelRepository;
        // у чужого проекта чата нет
        if (projectRepository.projectIsReadonly()) {
            return;
        }
        const compiled =
            projectRepository.mode() === 'latex'
                ? Boolean(projectRepository.pdfUri())
                : project?.lastProgramResult != null;
        if (compiled) {
            return;
        }
        const settings = this.repository.settingsViewModelRepository;
        settings.setViewerTab('chat');
        // на телефоне агент это отдельный экран
        settings.setMobileView('chat');
    };

    // ждать файлов стоит только latex без pdf, иначе телефон успевает показать редактор и уводит с него
    private pdfMayComeWithFiles = (userInfo: UserInfo): boolean =>
        userInfo.isAuthenticated &&
        this.repository.projectViewModelRepository.mode() === 'latex' &&
        !this.repository.projectViewModelRepository.pdfUri();

    private cutOfLastSlash(location: string): string {
        if (location === '/' || location === '') {
            return '/';
        }
        return location.charAt(location.length - 1) === '/'
            ? location.substring(0, location.length - 1)
            : location;
    }

    /**
     * `/` and `/project/default` (including `?open=latex`) are landing URLs.
     * Replace them in history so Back skips the extra editor entry.
     */
    /**
     * Адрес, который проект заменяет, а не дополняет в истории. GH-325: с
     * /oauth2/code «Назад» вернуло бы на уже обменянный код
     */
    private isEditorLandingPath(location: string): boolean {
        const path = this.withoutAgentMode(location);
        return (
            path === Routes.Home ||
            path === Routes.ProjectDefault ||
            path === Routes.CodePage
        );
    }

    private setEditorLocation(url: string): void {
        this.repository.setLocation(this.keepingAgentMode(url), {
            replace: this.isEditorLandingPath(this.repository.location()),
        });
    }

    /** Адрес страницы без хвоста агентского режима: проект тот же, меняется раскладка */
    private withoutAgentMode(location: string): string {
        const path = this.cutOfLastSlash(location);
        return path.endsWith(AGENT_MODE_SUFFIX)
            ? path.slice(0, -AGENT_MODE_SUFFIX.length)
            : path;
    }

    /**
     * Адрес под открытый проект с прежним режимом: иначе ссылка на агентский
     * режим сбрасывалась бы в обычный сразу после загрузки проекта
     */
    private keepingAgentMode(url: string): string {
        return this.cutOfLastSlash(this.repository.location()).endsWith(
            AGENT_MODE_SUFFIX
        )
            ? `${url}${AGENT_MODE_SUFFIX}`
            : url;
    }

    private extractProjectIdFromUrl(location: string): string {
        // Агентский режим живёт по /project/{id}/agent: без отбрасывания
        // суффикса за id принимается слово agent и проект не открывается
        const withoutMode = this.withoutAgentMode(location);
        return withoutMode.substring(
            withoutMode.lastIndexOf('/') + 1,
            withoutMode.length
        );
    }

    async openProjectById(userInfo: UserInfo, id: string): Promise<void> {
        this.repository.ideViewModelRepository.setGetProjectRequestState(
            'loading'
        );
        const result = await this.rpi.getProjectRequest(id);
        if (result.isUnauth) {
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.sessionExpired,
                'error'
            );
            this.ideService.resetEditor();
            return;
        }
        if (result.isForbidden) {
            this.repository.ideViewModelRepository.setGetProjectRequestState(
                'forbidden'
            );
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.notEnoughRights,
                'error'
            );
            this.repository.projectViewModelRepository.setReadOnly(true);
            return;
        }
        // 400: в адресе не id проекта, а произвольный текст, для человека это тот же «не найден»
        if (result.code === 404 || result.code === 400) {
            this.repository.ideViewModelRepository.setGetProjectRequestState(
                'not_found'
            );
            this.repository.toast(
                this.repository.dictionary.filemanager.errors.notFound,
                'error'
            );
            this.repository.projectViewModelRepository.setReadOnly(true);
            return;
        }
        if (result.isOk) {
            const project = result.body as RichProject;
            if (
                this.repository.projectViewModelRepository.project()
                    ?.projectId !== project.projectId
            ) {
                this.resetService.resetFileManagerProjectState();
                this.agentChatService?.onProjectChanged();
                this.repository.projectViewModelRepository.setPdfUri(undefined);
                this.repository.ideViewModelRepository.setPdfUpdated(0);
            }
            this.repository.projectViewModelRepository.setProject(project);
            this.repository.projectViewModelRepository.setReadOnly(
                userInfo.id !== (result.body as Project).userId
            );
            this.ideService.setNewProgram(
                project.program,
                project.lastProgramResult
            );
            this.repository.projectViewModelRepository.setProjectType(
                project.projectType
            );
            // адрес нормализуем под открытый проект, но режим сохраняем. Если
            // адрес уже этого проекта (например, его открыли из списка), второй
            // записи в истории не делаем, иначе «Назад» пришлось бы жать дважды
            const projectPath = Routes.Project.replace(
                ':id',
                project.projectId
            );
            const location = this.repository.location();
            this.repository.setLocation(this.keepingAgentMode(projectPath), {
                replace:
                    this.withoutAgentMode(location) === projectPath ||
                    this.cutOfLastSlash(location) === Routes.CodePage,
            });
            this.observerService.setUserState(
                States.STATE_PROJECT,
                project.projectId
            );
            this.repository.projectViewModelRepository.setPdfUri(
                project.lastPdf
            );
            this.repository.ideViewModelRepository.setGetProjectRequestState(
                'ok'
            );
            const agentWaitsForFiles = this.pdfMayComeWithFiles(userInfo);
            if (!agentWaitsForFiles) {
                this.showAgentIfNeverCompiled(project);
            }
            if (userInfo.isAuthenticated) {
                await this.loader.loadFiles(project.projectId);
                this.useBuiltPdfFileIfNoLastPdf(project);
                if (
                    !this.repository.projectViewModelRepository.projectIsReadonly()
                ) {
                    await this.hunkService?.loadHunks();
                    // GH-337: прогон другой вкладки может ещё держать проект
                    this.agentChatService?.onProjectOpened();
                } else {
                    this.hunkService?.clearHunks();
                }
            } else {
                this.hunkService?.clearHunks();
            }
            if (agentWaitsForFiles) {
                this.showAgentIfNeverCompiled(project);
            }
            return;
        }
        if (!result.isOk) {
            this.repository.ideViewModelRepository.setGetProjectRequestState(
                'error'
            );
        }
    }

    /**
     * GH-306: результат проекта это его последняя сборка, lastPdf. Раньше её
     * перебивал первый же .pdf из файлов проекта: PDF, который человек
     * загрузил для агента, или старая сборка, приехавшая в файлах шаблона, и
     * на месте результата открывался чужой документ. Файл берём, только если
     * lastPdf нет, и только сборку сервера: она лежит в системных файлах
     */
    private useBuiltPdfFileIfNoLastPdf(project: RichProject): void {
        if (project.lastPdf) {
            return;
        }
        const builtPdfs = this.repository.projectViewModelRepository
            .files()
            .filter(
                (file) =>
                    file.autogenerated &&
                    file.fileName.toLowerCase().endsWith('.pdf')
            );
        const built = builtPdfs[builtPdfs.length - 1];
        if (built) {
            this.repository.projectViewModelRepository.setPdfUri(built.url);
        }
    }

    private hasExampleProgram(query: StartupQuery): boolean {
        return query.exampleProgram != null;
    }

    /** Программа примера берётся из API целиком: сегменты, параметры и округление. */
    private async loadExampleProgram(slug: string): Promise<{
        query: StartupQuery;
        open?: OpenParams;
    }> {
        const result = await this.rpi.getBlogExampleProgramRequest(slug);
        if (!result.isOk) return { query: {} };
        const exampleProgram = structuredClone(result.body);
        const opensLatex = exampleProgram.segments.some(
            (segment) =>
                segment.type === 'latex' || segment.type === 'computational'
        );
        return {
            query: { exampleProgram },
            open: opensLatex
                ? 'latex'
                : exampleProgram.segments.length
                  ? 'markdown'
                  : undefined,
        };
    }

    private focusLastSegment(): void {
        const count = this.programService.getCurrentProgram().segments.length;
        if (count > 0) {
            this.repository.ideViewModelRepository.setActiveSegmentIndex(
                count - 1
            );
        }
    }

    /**
     * GH-256: правки и история агента гостя для проекта из его программы.
     * Сервер берёт их, только когда создаёт проект из непустой программы
     */
    private guestAgentState(program: Program): GuestAgentState | undefined {
        const persistence = this.repository.persistenceViewModelRepository;
        const hunks = persistence.guestAgentHunks();
        const history = persistence.guestAgentHistory();
        if (
            program.segments.length === 0 ||
            (hunks.length === 0 && history.length === 0)
        ) {
            return undefined;
        }
        return { hunks, history };
    }

    private forgetGuestAgentState(): void {
        this.repository.persistenceViewModelRepository.setGuestAgentHunks([]);
        this.repository.persistenceViewModelRepository.setGuestAgentHistory([]);
    }

    private async openDefaultProject(
        userInfo: UserInfo,
        open?: OpenParams,
        query: StartupQuery = {}
    ): Promise<void> {
        this.repository.projectViewModelRepository.setReadOnly(false);
        if (query.exampleProgram && (open === 'latex' || open === 'markdown')) {
            this.repository.projectViewModelRepository.setProjectType(open);
        }
        const program = query.exampleProgram
            ? structuredClone(query.exampleProgram)
            : this.repository.persistenceViewModelRepository.lastProgram();
        if (userInfo.isAuthenticated) {
            const result = await this.rpi.getDefaultProjectRequest(
                this.repository.persistenceViewModelRepository.language(),
                program,
                this.repository.projectViewModelRepository.mode(),
                // пример из ссылки не программа гостя, и его правки к нему не относятся
                query.exampleProgram ? undefined : this.guestAgentState(program)
            );
            if (result.isOk) {
                // программа гостя теперь проект (или забыта ради примера): второй раз не переносим
                this.forgetGuestAgentState();
                const project = result.body as RichProject;
                const previous =
                    this.repository.projectViewModelRepository.project();
                if (previous?.projectId !== project.projectId) {
                    this.resetService.resetFileManagerProjectState();
                    this.agentChatService?.onProjectChanged();
                }
                // GH-306: «В редактор» из другого проекта оставлял на экране его PDF.
                // У гостя проекта не было, и PDF, собранный им до входа, остаётся
                if (previous && previous.projectId !== project.projectId) {
                    this.repository.projectViewModelRepository.setPdfUri(
                        undefined
                    );
                    this.repository.ideViewModelRepository.setPdfUpdated(0);
                }
                this.repository.projectViewModelRepository.setProject(project);
                this.repository.projectViewModelRepository.setProjectType(
                    project.projectType
                );
                if (
                    !this.repository.projectViewModelRepository.pdfUri() &&
                    project.lastPdf
                ) {
                    this.repository.projectViewModelRepository.setPdfUri(
                        project.lastPdf
                    );
                }
                this.ideService.setNewProgram(
                    project.program,
                    project.lastProgramResult
                );
                this.repository.projectViewModelRepository.setCompileResult({
                    segments: [],
                });
                this.repository.projectViewModelRepository.setCompileErrorResult(
                    {
                        errors: [],
                    }
                );
                this.setEditorLocation(
                    Routes.Project.replace(':id', project.projectId)
                );
                // сегмент из ссылки должен быть на экране, а не под чатом агента
                if (this.hasExampleProgram(query)) {
                    this.focusLastSegment();
                } else {
                    // у проекта по умолчанию pdf из файлов не берётся, поэтому решаем до их загрузки
                    this.showAgentIfNeverCompiled(project);
                }
                if (userInfo.isAuthenticated) {
                    await this.loader.loadFiles(project.projectId);
                }
                if (
                    !this.repository.projectViewModelRepository.projectIsReadonly()
                ) {
                    await this.hunkService?.loadHunks();
                    this.agentChatService?.onProjectOpened();
                } else {
                    this.hunkService?.clearHunks();
                }
            }
            if (result.isUnauth) {
                this.setEditorLocation(Routes.ProjectDefault);
                this.repository.toast(
                    this.repository.dictionary.filemanager.errors
                        .sessionExpired,
                    'error'
                );
                this.ideService.resetEditor();
            }
        } else {
            if (open === 'latex') {
                this.repository.projectViewModelRepository.setProjectType(
                    'latex'
                );
            }
            if (open === 'markdown') {
                this.repository.projectViewModelRepository.setProjectType(
                    'markdown'
                );
            }
            this.setEditorLocation(Routes.ProjectDefault);
            this.programService.setNewProgram(program);
            if (this.hasExampleProgram(query)) {
                // пример заменил программу гостя: её правки и история больше ни к чему
                this.forgetGuestAgentState();
                this.focusLastSegment();
            } else {
                this.hunkService?.restoreGuestHunks();
                this.showAgentIfNeverCompiled();
            }
        }
        if (open === 'login' && !userInfo.isAuthenticated) {
            this.repository.authViewModelRepository.setCurrentView('login');
        }
    }
}
