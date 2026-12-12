import { ViewModelRepository } from '../repository';
import { HTTP_QUOTA_EXCEEDED, Rpi } from '../../model/rpi';
import { LoaderService } from '../domain/LoaderService.ts';
import { IdeService } from '../domain/IdeService.ts';
import { StartupService } from './StartupService.ts';
import {
    LatexCompiler,
    PROJECT_TAGS_MAX_COUNT,
    Program,
    Project,
    ProjectShort,
    ProjectTag,
    ProjectTemplate,
    ProjectType,
} from '../../model/domain.ts';
import { RequestResult } from '../../model/rpi';
import { createEmptyProgram } from '../../model/repository/ProgramRepository.ts';
import { Routes } from '../routes.ts';
import {
    Events,
    ObserverService,
} from '../../model/service/ObserverService.ts';
import { ResetService } from '../domain/ResetService.ts';
import {
    AutoCompileReason,
    CompilationService,
} from '../domain/CompilationService.ts';
import { unlessLeavingPage } from '../utils/unlessLeavingPage.ts';
import { trackEvent } from '../utils/observerContext.ts';
import { tagKey } from '../domain/projectsFilter.ts';
import {
    NOTHING_TO_SEND,
    ProjectListWrites,
} from '../domain/ProjectListWrites.ts';
import { exportFileName } from './ProjectPageService.ts';

// с запасом: каталог обычно приходит одним запросом
const TEMPLATES_PAGE_SIZE = 100;
// страховка на случай, если сервер станет отдавать страницы бесконечно
const TEMPLATES_MAX_PAGES = 10;

type ProjectSource = 'empty' | 'template' | 'archive';

// Labkeeper-team/LabkeeperServer#669: pdflatex — значение по умолчанию на сервере, поле кладём только для другого движка
const emptyProgramFor = (
    projectType: ProjectType,
    latexCompiler?: LatexCompiler
): Program => {
    const program = createEmptyProgram();
    if (
        projectType === 'latex' &&
        latexCompiler &&
        latexCompiler !== 'pdflatex'
    ) {
        program.parameters.latexCompiler = latexCompiler;
    }
    return program;
};

/**
 * Метки перед отправкой: без пробелов по краям, без пустых и без точных
 * повторов имени, как требует сервер. Больше ничего не трогаем: сервер не
 * ограничивает ни число меток, ни длину имени, ни регистр, и метки, которые
 * поставили не здесь, при сохранении терять нельзя. Лимиты из интерфейса
 * действуют только на то, что человек добавляет сам
 */
export const normalizeProjectTags = (tags: ProjectTag[]): ProjectTag[] => {
    const seen = new Set<string>();
    const result: ProjectTag[] = [];
    for (const tag of tags) {
        const name = tag.name.trim();
        if (!name || seen.has(name)) {
            continue;
        }
        seen.add(name);
        result.push({ name, color: tag.color });
    }
    return result;
};

/** GH-234: ответы импорта, о которых человеку есть что сказать, кроме «не вышло» */
const ARCHIVE_ERRORS: Partial<
    Record<
        number,
        'archive_invalid' | 'archive_too_many_files' | 'archive_too_big'
    >
> = {
    400: 'archive_invalid',
    409: 'archive_too_many_files',
    413: 'archive_too_big',
};

const sameTags = (a: ProjectTag[], b: ProjectTag[]) =>
    a.length === b.length &&
    a.every((tag, i) => tag.name === b[i].name && tag.color === b[i].color);

/** Те же метки, порядок не важен */
const sameTagSet = (a: ProjectTag[], b: ProjectTag[]) =>
    a.length === b.length &&
    a.every((tag) =>
        b.some((other) => other.name === tag.name && other.color === tag.color)
    );

/**
 * Правка меток из окна проекта как разница с тем, что в окне было открыто.
 * Если сервер хранит то же, что видело окно, отправляется ровно результат
 * окна. Иначе (до этого не прошла другая правка) к хранимому применяется
 * только то, что человек поменял в окне: снятые метки снимаются, новые и
 * перекрашенные добавляются, остальное остаётся как есть
 */
export const tagsChange =
    (before: ProjectTag[], after: ProjectTag[]) =>
    (tags: ProjectTag[]): ProjectTag[] => {
        if (sameTags(tags, before)) {
            return after;
        }
        // имена сравниваем точно: у проекта могут быть «ML» и «ml» сразу
        const was = new Map(before.map((tag) => [tag.name, tag]));
        const kept = new Map(after.map((tag) => [tag.name, tag]));
        const touched = (tag: ProjectTag) => {
            const old = was.get(tag.name);
            return !old || old.color !== tag.color;
        };
        const result = tags
            .filter((tag) => !was.has(tag.name) || kept.has(tag.name))
            .map((tag) => {
                const edited = kept.get(tag.name);
                return edited && touched(edited) ? edited : tag;
            });
        for (const tag of after) {
            if (
                touched(tag) &&
                !result.some((other) => other.name === tag.name)
            ) {
                result.push(tag);
            }
        }
        return normalizeProjectTags(result);
    };

/**
 * Метка из боковой панели. Отдельной сущности у метки на сервере нет, она
 * живёт в проектах, поэтому создать, переименовать или перекрасить её значит
 * поменять метки у всех её проектов
 */
export interface TagSaveRequest {
    /** Прежнее имя, если метку правят, а не создают */
    previousName?: string;
    name: string;
    color: string;
    /** Проекты, у которых метка должна быть; у остальных её снимут */
    projectIds: string[];
}

export interface NewProjectRequest {
    projectName: string;
    /** Тип пустого проекта, у проекта из шаблона или архива тип свой */
    projectType: ProjectType;
    /**
     * Labkeeper-team/LabkeeperServer#669: движок пустого LaTeX-проекта. Не задан — pdflatex по умолчанию
     * на сервере; у проекта из шаблона или архива движок свой
     */
    latexCompiler?: LatexCompiler;
    template?: ProjectTemplate;
    /** GH-234: архив экспорта или zip с main.tex */
    archive?: File;
    /** Открыть созданный проект сразу в агентском режиме */
    agentMode: boolean;
}

export class ProjectsPageService {
    repository: ViewModelRepository;
    rpi: Rpi;
    loaderService: LoaderService;
    ideService: IdeService;
    startupService: StartupService;
    observerService: ObserverService;
    resetService: ResetService;
    compilationService: CompilationService;

    constructor(
        repository: ViewModelRepository,
        rpi: Rpi,
        loaderService: LoaderService,
        ideService: IdeService,
        startupService: StartupService,
        observerService: ObserverService,
        resetService: ResetService,
        compilationService: CompilationService,
        private projectWrites: ProjectListWrites
    ) {
        this.rpi = rpi;
        this.loaderService = loaderService;
        this.ideService = ideService;
        this.startupService = startupService;
        this.repository = repository;
        this.observerService = observerService;
        this.resetService = resetService;
        this.compilationService = compilationService;
    }

    private track(event: string, properties?: Record<string, unknown>) {
        trackEvent(this.observerService, this.repository, event, properties);
    }

    /**
     * Сброс очищает и список проектов. Страница списка тогда говорит, что
     * сессия истекла, а не что проектов нет
     */
    private sessionExpired = () => {
        // несколько отказов подряд: о сессии уже сказали, список уже сброшен
        if (!this.loaderService.claimSessionReport()) {
            return;
        }
        this.repository.toast(
            this.repository.dictionary.filemanager.errors.sessionExpired,
            'error'
        );
        this.ideService.resetEditor();
        this.loaderService.discardEarlierLists();
        this.repository.ideViewModelRepository.setGetProjectsRequestState(
            'unauth'
        );
    };

    /**
     * Проекта больше нет на сервере, например его удалили в другой вкладке.
     * Убираем его из списка, а не повторяем правку, которую некуда сохранить
     */
    private forgetMissingProject = (projectId: string) => {
        if (!this.listedProject(projectId)) {
            return;
        }
        this.loaderService.discardEarlierLists();
        this.repository.projectsViewModelRepository.setProjects(
            this.repository.projectsViewModelRepository
                .projects()
                .filter((project) => project.projectId !== projectId)
        );
        this.repository.toast(
            this.repository.dictionary.filemanager.errors.notFound,
            'error'
        );
    };

    /** Об истёкшей сессии уже сказали, см. LoaderService.claimSessionReport */
    private sessionLost = () => this.loaderService.sessionWasReported();

    private listedProject = (projectId: string): ProjectShort | undefined =>
        this.repository.projectsViewModelRepository
            .projects()
            .find((project) => project.projectId === projectId);

    /** Меняет проект в списке на месте, не перезапрашивая весь список */
    private patchListedProject = (
        projectId: string,
        patch: Partial<ProjectShort>
    ) => {
        const projects = this.repository.projectsViewModelRepository;
        projects.setProjects(
            projects
                .projects()
                .map((project) =>
                    project.projectId === projectId
                        ? { ...project, ...patch }
                        : project
                )
        );
    };

    /** Удаляемые сейчас проекты: второй щелчок по «Да» запрос не повторяет */
    private deleting = new Set<string>();
    /** Скачиваемые сейчас архивы: повторный щелчок второй не запускает */
    private downloading = new Set<string>();
    /** Копируемые сейчас проекты: повторный щелчок вторую копию не создаёт */
    private duplicating = new Set<string>();
    /**
     * Список заново, но без спиннера: страница показывает прежний, пока не
     * придёт новый
     */
    private refreshProjects = async () => {
        const result = await this.loaderService.loadProjects({ silent: true });
        if (result.isUnauth) {
            this.sessionExpired();
        }
    };

    /** Метки одного проекта: в списке сразу, на сервере по очереди */
    private writeTags = (
        projectId: string,
        before: ProjectTag[],
        change: (tags: ProjectTag[]) => ProjectTag[]
    ) =>
        this.projectWrites.optimistic(projectId, 'tags', {
            current: before,
            change,
            same: sameTags,
            apply: (tags) => this.patchListedProject(projectId, { tags }),
            send: (tags) => this.rpi.setProjectTagsRequest(projectId, tags),
            accepted: (result, sent) => result.body?.tags ?? sent,
            sameOutcome: sameTagSet,
        });

    /**
     * Метки проекта меняются в списке сразу, а если сервер их не принял,
     * возвращаются прежние. opened это метки, которые окно показало при
     * открытии: правка считается от них, а не от списка в момент сохранения.
     * Иначе отказ, пришедший, пока окно было открыто, тихо уходил бы на
     * сервер повторно со следующим «Сохранить»
     */
    onProjectTagsChange = async (
        projectId: string,
        tags: ProjectTag[],
        opened?: ProjectTag[]
    ) => {
        const project = this.listedProject(projectId);
        if (!project) {
            return;
        }
        const before = project.tags ?? [];
        const from = normalizeProjectTags(opened ?? before);
        const next = normalizeProjectTags(tags);
        if (sameTags(from, next)) {
            return;
        }
        const { result, lost } = await this.writeTags(
            projectId,
            before,
            tagsChange(from, next)
        );
        if (result !== NOTHING_TO_SEND && result.code === 404) {
            this.forgetMissingProject(projectId);
            return;
        }
        // проект удалили, пока метки сохранялись: жаловаться не на что
        // при отказе сессии говорим только о ней
        if (lost && !result.isUnauth && this.listedProject(projectId)) {
            this.repository.toast(
                this.repository.dictionary.projects.errors.tags_failed,
                'error'
            );
        }
        if (result === NOTHING_TO_SEND) {
            return;
        }
        if (result.isOk) {
            this.track(Events.EVENT_PROJECT_TAGS_CHANGED, {
                project_id: projectId,
                tags_count: next.length,
                source: 'project',
            });
        } else if (result.isUnauth) {
            this.sessionExpired();
        }
    };

    /**
     * Меняет метки сразу у многих проектов, по запросу на проект. Проекты,
     * где сервер отказал, получают прежние метки обратно. rewrite получает
     * метки проекта и возвращает новые или null, если проект не меняется;
     * к меткам, которые хранит сервер, он применяется ещё раз при отправке.
     * Результат: у скольких проектов сервер принял изменения
     */
    private updateTagsInBulk = async (
        rewrite: (projectId: string, tags: ProjectTag[]) => ProjectTag[] | null
    ): Promise<number> => {
        const changed = (projectId: string, tags: ProjectTag[]) => {
            const next = rewrite(projectId, tags);
            return next ? normalizeProjectTags(next) : tags;
        };
        const projects = this.repository.projectsViewModelRepository
            .projects()
            .filter(
                (project) =>
                    // у проекта с незавершённой правкой сервер может хранить
                    // другое, чем видно: правку применяем к тому, что хранит он
                    this.projectWrites.isWriting(project.projectId, 'tags') ||
                    !sameTags(
                        project.tags ?? [],
                        changed(project.projectId, project.tags ?? [])
                    )
            );
        if (!projects.length) {
            return 0;
        }
        const outcomes = await Promise.all(
            projects.map((project) =>
                this.writeTags(project.projectId, project.tags ?? [], (tags) =>
                    changed(project.projectId, tags)
                )
            )
        );
        const results = outcomes.map((outcome) => outcome.result);
        if (results.some((result) => result.isUnauth)) {
            this.sessionExpired();
        } else if (
            outcomes.some(
                (outcome, i) =>
                    outcome.lost && this.listedProject(projects[i].projectId)
            )
        ) {
            this.repository.toast(
                this.repository.dictionary.projects.errors.tags_failed,
                'error'
            );
        }
        return results.filter(
            (result) => result.isOk && result !== NOTHING_TO_SEND
        ).length;
    };

    /**
     * Создаёт метку или меняет имя, цвет и набор проектов у существующей.
     * Там, где метка уже была, она остаётся на своём месте среди других.
     * Проекту, где меток уже предел, новую не добавляем и говорим об этом
     */
    onTagSave = async ({
        previousName,
        name,
        color,
        projectIds,
    }: TagSaveRequest) => {
        const title = name.trim();
        if (!title) {
            return;
        }
        const keys = new Set([tagKey(title)]);
        if (previousName) {
            keys.add(tagKey(previousName));
        }
        const owners = new Set(projectIds);
        const isFull = (tags: ProjectTag[]) =>
            tags.length >= PROJECT_TAGS_MAX_COUNT &&
            !tags.some((tag) => keys.has(tagKey(tag.name)));
        const overLimit = this.repository.projectsViewModelRepository
            .projects()
            .filter(
                (project) =>
                    owners.has(project.projectId) && isFull(project.tags ?? [])
            ).length;
        const changed = await this.updateTagsInBulk((projectId, tags) => {
            const index = tags.findIndex((tag) => keys.has(tagKey(tag.name)));
            const rest = tags.filter((tag) => !keys.has(tagKey(tag.name)));
            if (!owners.has(projectId)) {
                return rest.length === tags.length ? null : rest;
            }
            if (isFull(tags)) {
                return null;
            }
            const position =
                index < 0
                    ? rest.length
                    : tags
                          .slice(0, index)
                          .filter((tag) => !keys.has(tagKey(tag.name))).length;
            return [
                ...rest.slice(0, position),
                { name: title, color },
                ...rest.slice(position),
            ];
        });
        if (overLimit && !this.sessionLost()) {
            this.repository.toast(
                this.repository.dictionary.projects.tags_modal.limit.replace(
                    '${max}',
                    () => `${PROJECT_TAGS_MAX_COUNT}`
                ),
                'error'
            );
        }
        if (changed) {
            this.track(Events.EVENT_PROJECT_TAGS_CHANGED, {
                source: 'sidebar',
                action: previousName ? 'edit' : 'create',
                projects_count: changed,
            });
        }
    };

    /** Снимает метку со всех проектов; сами проекты остаются */
    onTagDelete = async (name: string) => {
        const key = tagKey(name);
        const changed = await this.updateTagsInBulk((_, tags) => {
            const rest = tags.filter((tag) => tagKey(tag.name) !== key);
            return rest.length === tags.length ? null : rest;
        });
        if (changed) {
            this.track(Events.EVENT_PROJECT_TAGS_CHANGED, {
                source: 'sidebar',
                action: 'delete',
                projects_count: changed,
            });
        }
    };

    /** Публичность проекта прямо из списка, без открытия редактора */
    onListedProjectVisibilityChange = async (
        projectId: string,
        visible: boolean
    ) => {
        const project = this.listedProject(projectId);
        if (!project || !!project.isPublic === visible) {
            return;
        }
        const { result, lost } = await this.projectWrites.optimistic(
            projectId,
            'public',
            {
                current: !!project.isPublic,
                change: () => visible,
                same: (a, b) => a === b,
                apply: (isPublic) =>
                    this.patchListedProject(projectId, { isPublic }),
                send: (isPublic) =>
                    this.rpi.setProjectVisibilityRequest(projectId, isPublic),
                accepted: (_, sent) => sent,
            }
        );
        if (result !== NOTHING_TO_SEND && result.code === 404) {
            this.forgetMissingProject(projectId);
            return;
        }
        // при отказе сессии говорим только о ней
        if (lost && !result.isUnauth && this.listedProject(projectId)) {
            this.repository.toast(
                this.repository.dictionary.projects.errors.visibility_failed,
                'error'
            );
        }
        if (result === NOTHING_TO_SEND) {
            return;
        }
        if (result.isOk) {
            this.track(Events.EVENT_PROJECT_VISIBILITY_CHANGED, {
                visible,
                source: 'list',
            });
            // открытый в редакторе проект тот же: его шапка должна это знать
            const opened = this.repository.projectViewModelRepository.project();
            if (opened?.projectId === projectId) {
                this.repository.projectViewModelRepository.setProject({
                    ...opened,
                    isPublic: visible,
                });
            }
        } else if (result.isUnauth) {
            this.sessionExpired();
        }
    };

    /**
     * Копия проекта появляется в списке, а человек остаётся на странице.
     * Копия встаёт в список из ответа сразу: если следующий список не придёт,
     * тост «Копия создана» иначе говорил бы о проекте, которого не видно
     */
    onDuplicateProject = async (projectId: string) => {
        if (this.duplicating.has(projectId)) {
            return;
        }
        this.duplicating.add(projectId);
        try {
            await this.duplicateProject(projectId);
        } finally {
            this.duplicating.delete(projectId);
        }
    };

    private duplicateProject = async (projectId: string) => {
        // метки, которые человек видел, когда копировал
        const sourceTags = this.listedProject(projectId)?.tags ?? [];
        const result = await this.rpi.cloneProjectRequest(projectId);
        if (result.isOk) {
            this.track(Events.EVENT_PROJECT_CLONED, {
                source_project_id: projectId,
                source: 'list',
            });
            const copy = result.body;
            const projects = this.repository.projectsViewModelRepository;
            // список, запрошенный до копии, её бы не знал и убрал
            this.loaderService.discardEarlierLists();
            projects.setProjects([
                {
                    projectId: copy.projectId,
                    userId: copy.userId,
                    title: copy.title,
                    lastModified: copy.lastModified,
                    // копия создана только что
                    creationTime: copy.lastModified,
                    isPublic: copy.isPublic,
                    projectType: copy.projectType,
                    tags: [],
                },
                ...projects
                    .projects()
                    .filter((project) => project.projectId !== copy.projectId),
            ]);
            this.repository.toast(
                this.repository.dictionary.projects.duplicated,
                'success'
            );
            // без меток запроса не будет: копия и так без них
            await this.copyTags(copy.projectId, sourceTags);
            await this.refreshProjects();
            return;
        }
        if (result.isUnauth) {
            this.sessionExpired();
            return;
        }
        // GH-322: о квоте уже сказало окно
        if (result.code === HTTP_QUOTA_EXCEEDED) {
            return;
        }
        this.repository.toast(
            result.code === 417
                ? this.repository.dictionary.new_project.error.too_many_projects
                : this.repository.dictionary.projects.errors.duplicate_failed,
            'error'
        );
    };

    /**
     * GH-267: сервер копирует проект без меток, поэтому копия получает их
     * отдельным запросом. В списке они видны сразу, а при отказе снимаются
     */
    private copyTags = async (projectId: string, tags: ProjectTag[]) => {
        const { lost } = await this.writeTags(projectId, [], () =>
            normalizeProjectTags(tags)
        );
        // об истёкшей сессии скажет следующий за этим запрос списка, а
        // копию могли удалить, пока метки сохранялись
        if (lost && this.listedProject(projectId)) {
            this.repository.toast(
                this.repository.dictionary.projects.errors
                    .duplicate_tags_failed,
                'error'
            );
        }
    };

    /**
     * Архив проекта, как «Экспорт» в редакторе, но не открывая проект. О
     * понятных отказах говорим теми же словами, что и редактор
     */
    onDownloadProject = async (projectId: string) => {
        const project = this.listedProject(projectId);
        if (!project || this.downloading.has(projectId)) {
            return;
        }
        this.downloading.add(projectId);
        try {
            await this.downloadListedProject(project);
        } finally {
            this.downloading.delete(projectId);
        }
    };

    private downloadListedProject = async (project: ProjectShort) => {
        const projectId = project.projectId;
        const result = await this.rpi.exportProjectRequest(projectId);
        this.track(Events.EVENT_PROJECT_EXPORTED, {
            format: 'labkeeper',
            ok: result.code === 201,
            http_code: result.code,
            source: 'list',
        });
        if (result.code === 201 && typeof result.body === 'string') {
            await this.repository.downloadFile(
                result.body,
                exportFileName(project.title, 'labkeeper')
            );
            return;
        }
        if (result.isUnauth) {
            this.sessionExpired();
            return;
        }
        const dictionary = this.repository.dictionary;
        // архив Labkeeper по спеке отвечает 201, 400, 401, 403 и 404; 423 ставит замок агента
        const messages: Partial<Record<number, string>> = {
            403: dictionary.filemanager.errors.notEnoughRights,
            404: dictionary.filemanager.errors.notFound,
            423: dictionary.projects.errors.project_busy,
        };
        this.repository.toast(
            messages[result.code] ?? dictionary.projects.errors.download_failed,
            'error'
        );
    };

    /** Повторный запрос, пока первый не вернулся, не отправляется */
    onDeleteProject = async (projectId: string, okCallback: () => void) => {
        if (this.deleting.has(projectId)) {
            return;
        }
        this.deleting.add(projectId);
        try {
            const result = await this.rpi.deleteProjectRequest(projectId);
            if (result.isOk) {
                this.track(Events.EVENT_PROJECT_DELETED, {
                    project_id: projectId,
                });
                okCallback();
                // проект пропадает сразу, не дожидаясь нового списка, и не
                // возвращается из ответа, запрошенного до удаления
                this.loaderService.discardEarlierLists();
                this.repository.projectsViewModelRepository.setProjects(
                    this.repository.projectsViewModelRepository
                        .projects()
                        .filter((project) => project.projectId !== projectId)
                );
                await this.refreshProjects();
            } else if (result.isUnauth) {
                okCallback();
                this.sessionExpired();
            } else {
                this.repository.toast(
                    this.repository.dictionary.projects.errors.delete_failed,
                    'error'
                );
            }
        } finally {
            this.deleting.delete(projectId);
        }
    };

    /**
     * Каталог шаблонов для страницы нового проекта. Он отдаётся страницами,
     * поэтому берём их по очереди, пока не придёт неполная. Загруженный
     * каталог за сессию не меняется и второй раз не запрашивается
     */
    loadTemplates = async () => {
        const projects = this.repository.projectsViewModelRepository;
        const state = projects.templatesRequestState();
        if (state === 'loading' || state === 'ok') {
            return;
        }
        projects.setTemplatesRequestState('loading');
        const templates: ProjectTemplate[] = [];
        const slugs = new Set<string>();
        for (let page = 0; page < TEMPLATES_MAX_PAGES; page += 1) {
            const result = await this.rpi.listTemplatesRequest({
                page,
                size: TEMPLATES_PAGE_SIZE,
            });
            if (!result.isOk) {
                projects.setTemplatesRequestState('error');
                return;
            }
            const received = result.body.templates;
            // сервер без деления на страницы отдал бы тот же каталог снова
            const fresh = received.filter(
                (template) => !slugs.has(template.slug)
            );
            fresh.forEach((template) => slugs.add(template.slug));
            templates.push(...fresh);
            if (received.length < TEMPLATES_PAGE_SIZE || !fresh.length) {
                break;
            }
        }
        projects.setTemplates(templates);
        projects.setTemplatesRequestState('ok');
    };

    /**
     * Пустой проект создаётся с выбранным типом. Проект из шаблона клонируется,
     * а из архива импортируется, и оба получают введённое имя: эти запросы
     * имени не принимают, поэтому оно задаётся вторым. onFinished получает
     * текст ошибки или ничего
     */
    onProjectCreate = async (
        {
            projectName,
            projectType,
            latexCompiler,
            template,
            archive,
            agentMode,
        }: NewProjectRequest,
        onFinished: (error?: string) => void
    ) => {
        const errors = this.repository.dictionary.new_project.error;
        const title = projectName.trim();
        if (!title) {
            this.track(Events.EVENT_PROJECT_CREATE_FAILED, {
                reason: 'empty_name',
            });
            onFinished(errors.empty_name);
            return;
        }

        const source: ProjectSource = archive
            ? 'archive'
            : template
              ? 'template'
              : 'empty';
        const startedAt = Date.now();
        const result = archive
            ? await this.withTitle(
                  await this.rpi.importProjectRequest(archive),
                  title
              )
            : template
              ? await this.withTitle(
                    await this.rpi.cloneProjectRequest(template.projectId),
                    title
                )
              : await this.rpi.createProjectRequest(
                    title,
                    emptyProgramFor(projectType, latexCompiler),
                    projectType
                );
        const templateSlug =
            source === 'template' && template
                ? { template: template.slug }
                : {};

        if (result.isOk) {
            // у пустого проекта тип тот, что выбран, у копии шаблона и у импорта свой
            const project =
                source === 'empty'
                    ? { ...result.body, projectType }
                    : result.body;
            this.track(Events.EVENT_CREATE_PROJECT, {
                project_id: project.projectId,
                project_type: project.projectType,
                agent_mode: agentMode,
                source,
                ...templateSlug,
            });
            const build = source !== 'empty';
            await this.openCreatedProject(project, agentMode, build);
            onFinished();
            // страница создания ждёт только открытия, собирается проект уже в редакторе
            if (build) {
                await this.buildCreatedProject(
                    project,
                    source === 'archive' ? 'import' : 'template'
                );
            }
            return;
        }

        // GH-326: без ответа сервера это обрыв, а не 500. У архива размер и время
        // отправки отличают большой архив на медленной сети от обрыва в самом начале
        // время отправки до ответа, а не до отложенного отчёта
        const uploadSeconds = Math.round((Date.now() - startedAt) / 100) / 10;
        const reportFailure = () =>
            this.track(Events.EVENT_PROJECT_CREATE_FAILED, {
                reason: result.isNetworkError
                    ? 'network_error'
                    : result.code === 417
                      ? 'too_many_projects'
                      : result.code === HTTP_QUOTA_EXCEEDED
                        ? 'quota_exceeded'
                        : String(result.code),
                source,
                ...templateSlug,
                ...(result.isNetworkError ? { network_error: true } : {}),
                ...(archive
                    ? {
                          archive_size: archive.size,
                          upload_seconds: uploadSeconds,
                      }
                    : {}),
            });
        // обрыв, вызванный уходом со страницы, не считаем
        if (result.isNetworkError) {
            unlessLeavingPage(reportFailure);
        } else {
            reportFailure();
        }
        const archiveError =
            source === 'archive'
                ? result.isNetworkError
                    ? 'archive_network'
                    : ARCHIVE_ERRORS[result.code]
                : undefined;
        if (result.isUnauth) {
            // Вход проверяет сервер, а не страница: ответ user-info мог ещё не
            // прийти, и вошедший человек выглядел бы гостем
            this.ideService.resetEditor();
            this.track(Events.EVENT_AUTH_MODAL_OPENED, {
                source: 'new_project',
            });
            this.repository.authViewModelRepository.setCurrentView('login');
            onFinished();
        } else if (result.code === 417) {
            onFinished(errors.too_many_projects);
        } else if (result.code === HTTP_QUOTA_EXCEEDED) {
            // GH-322: подробности в окне квоты
            onFinished(errors.quota_exceeded);
        } else if (archiveError) {
            onFinished(errors[archiveError]);
        } else if (
            source === 'template' &&
            (result.code === 403 || result.code === 404)
        ) {
            onFinished(errors.template_unavailable);
        } else {
            onFinished(errors.failed);
        }
    };

    /** Копия шаблона и импорт приходят со своим именем, введённое ставится вторым запросом */
    private withTitle = async (
        result: RequestResult<Project>,
        title: string
    ): Promise<RequestResult<Project>> => {
        if (!result.isOk || result.body.title === title) {
            return result;
        }
        const renamed = await this.rpi.setTitleRequest(
            result.body.projectId,
            title
        );
        // проект уже создан: с прежним именем его можно переименовать в редакторе
        return renamed.isOk
            ? { ...result, body: { ...result.body, title } }
            : result;
    };

    /**
     * Прежний проект уходит целиком: его лента агента, PDF и файлы к новому
     * не относятся. Проект, который сейчас соберётся, открывается на PDF:
     * на телефоне вместо пустого чата агента виден ход сборки
     */
    private openCreatedProject = async (
        project: Project,
        agentMode: boolean,
        build: boolean
    ) => {
        const route = agentMode ? Routes.ProjectAgent : Routes.Project;
        const projects = this.repository.projectViewModelRepository;
        this.resetService.resetProject();
        this.repository.setLocation(route.replace(':id', project.projectId));
        projects.setProject(project);
        projects.setReadOnly(false);
        projects.setProjectType(project.projectType);
        this.ideService.setNewProgram(project.program);
        this.repository.ideViewModelRepository.setGetProjectRequestState('ok');
        if (build) {
            const settings = this.repository.settingsViewModelRepository;
            settings.setViewerTab('pdf');
            settings.setMobileView('pdf');
        }
        await this.loaderService.loadProjects();
    };

    /**
     * GH-231: проект из шаблона собирается сразу, иначе в агентском режиме,
     * где кнопки «Выполнить» нет, PDF было бы не получить. GH-234: проект
     * из архива тоже
     */
    private buildCreatedProject = async (
        project: Project,
        reason: AutoCompileReason
    ) => {
        // у копии шаблона и у импорта свои файлы: картинки, классы, библиография
        await this.loaderService.loadFiles(project.projectId);
        await this.compilationService.runCompilation({ reason });
    };

    onRowClickedInProjectsList = async (projectId: string) => {
        this.track(Events.EVENT_PROJECT_OPENED, {
            project_id: projectId,
            source: 'list',
        });
        this.repository.setLocation(Routes.Project.replace(':id', projectId));
        await this.startupService.openProjectById(
            {
                isAuthenticated:
                    this.repository.userViewModelRepository.isAuthenticated(),
                id: this.repository.userViewModelRepository.id(),
                email: this.repository.userViewModelRepository.email(),
                privacyPolicyAccepted: false,
                crossBorderDataTransferPolicyAccepted: false,
                tokenBalance:
                    this.repository.userViewModelRepository.tokenBalance(),
            },
            projectId
        );
    };
}
