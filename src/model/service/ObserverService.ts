export const Events = {
    EVENT_CREATE_MD_SEGMENT: 'create_md',
    EVENT_CREATE_COMP_SEGMENT: 'create_comp',
    EVENT_CREATE_LATEX_SEGMENT: 'create_latex',
    EVENT_CREATE_ASCIIMATH_SEGMENT: 'create_ascii',
    // GH-171: mermaid, plantuml и drawio, какой из них, скажет segment_type
    EVENT_CREATE_DIAGRAM_SEGMENT: 'create_diagram',
    EVENT_RUN: 'start_run',
    // GH-219: сборка без нажатия «Выполнить», причина в параметре reason
    EVENT_AUTO_RUN: 'auto_run',
    EVENT_ERROR: 'run_error',
    EVENT_MOVE_SEGMENT: 'segment_move',
    EVENT_INSERT_SEGMENT_BETWEEN: 'segment_insert_between',
    EVENT_PRINT: 'print_doc',
    // GH-315: «Сохранить PDF» после сборки с ошибками, в action что выбрал человек
    EVENT_SAVE_PDF_WARNING: 'save_pdf_warning',
    // GH-316: подсказка к частой ошибке LaTeX появилась в панели ошибок и её кнопка сработала
    EVENT_LATEX_HINT_SHOWN: 'latex_hint_shown',
    EVENT_LATEX_HINT_FIX: 'latex_hint_fix',
    // GH-342: в формулу или Markdown вставили код LaTeX, предложили сменить тип сегмента
    EVENT_SEGMENT_TYPE_SUGGESTED: 'segment_type_suggested',
    EVENT_SEGMENT_TYPE_CHANGED: 'segment_type_changed',
    // GH-337: проект держит прогон агента, который ведёт не эта вкладка; в phase
    // обнаружение, ожидание раз в 10 секунд и освобождение. Не путать с project_locked (423)
    EVENT_PROJECT_AGENT_BUSY: 'project_agent_busy',
    EVENT_QR_V1: 'qr_v1',
    EVENT_PAYMENT_REQUIRED: 'payment_required',
    EVENT_PAYMENT_STARTED: 'payment_started',
    EVENT_PAYMENT_SUCCESS: 'payment_success',
    EVENT_CREATE_PROJECT: 'create_project',
    EVENT_AGENT_STARTED: 'agent_started',
    EVENT_AGENT_FINISHED: 'agent_finished',
    EVENT_AGENT_TIMEOUT: 'agent_timeout',
    // GH-271: голосовой ввод в поле агента
    EVENT_VOICE_INPUT_STARTED: 'voice_input_started',
    EVENT_VOICE_INPUT_RECOGNIZED: 'voice_input_recognized',
    EVENT_VOICE_INPUT_FAILED: 'voice_input_failed',
    FRONTEND_ERROR: 'frontend_error',
    EVENT_RPI_UNKNOWN: 'rpi_unknown',
    // GH-326: запрос ушёл, а ответа сервера нет: связь оборвалась
    EVENT_RPI_NETWORK_ERROR: 'rpi_network_error',
    // GH-270: стартовый запрос ответил 403. Наш сервер на них 403 не отдаёт: это
    // браузер краулера, которому robots.txt закрыл /api/. Название запроса в request
    EVENT_MAYBE_CRAWLER: 'maybe_crawler',

    EVENT_PAGE_VIEWED: 'page_viewed',

    EVENT_AUTH_MODAL_OPENED: 'auth_modal_opened',
    EVENT_AUTH_MODAL_CLOSED: 'auth_modal_closed',
    EVENT_LOGIN_SUBMITTED: 'login_submitted',
    EVENT_LOGIN_SUCCEEDED: 'login_succeeded',
    EVENT_LOGIN_FAILED: 'login_failed',
    EVENT_OAUTH_STARTED: 'oauth_started',
    EVENT_REGISTRATION_STARTED: 'registration_started',
    EVENT_FORGOT_PASSWORD_STARTED: 'forgot_password_started',
    EVENT_AUTH_EMAIL_SENT: 'auth_email_sent',
    EVENT_AUTH_CODE_SUBMITTED: 'auth_code_submitted',
    EVENT_AUTH_PASSWORD_SET: 'auth_password_set',
    // GH-302: nginx ограничил частоту входа и регистрации, в endpoint какой запрос получил 429
    EVENT_AUTH_RATE_LIMITED: 'auth_rate_limited',
    EVENT_LOGOUT_CONFIRMED: 'logout_confirmed',
    EVENT_PRIVACY_POLICY_ACCEPTED: 'privacy_policy_accepted',
    // GH-253: SmartCaptcha не загрузилась, причина в параметре reason
    EVENT_CAPTCHA_FAILED: 'captcha_failed',

    EVENT_CREATE_PROJECT_CLICKED: 'create_project_clicked',
    EVENT_PROJECT_CREATE_FAILED: 'project_create_failed',
    EVENT_PROJECT_OPENED: 'project_opened',
    EVENT_PROJECT_DELETED: 'project_deleted',
    // GH-211: архив проекта, format labkeeper или tex
    EVENT_PROJECT_EXPORTED: 'project_exported',
    EVENT_PROJECT_DELETE_CANCELLED: 'project_delete_cancelled',
    EVENT_PROJECT_TITLE_CHANGED: 'project_title_changed',
    EVENT_BACK_TO_PROJECTS: 'back_to_projects',
    // сервер ответил 423 или агент остановился с Locked: проект занят прогоном агента
    EVENT_PROJECT_LOCKED: 'project_locked',

    EVENT_COMPILE_SUCCEEDED: 'compile_succeeded',
    EVENT_COMPILE_FAILED: 'compile_failed',
    EVENT_SYNC_TO_PDF: 'sync_to_pdf',
    EVENT_SYNC_TO_EDITOR: 'sync_to_editor',
    EVENT_COMPILE_ERROR_CLICKED: 'compile_error_clicked',
    EVENT_SEND_ERRORS_TO_AGENT: 'send_errors_to_agent',
    EVENT_EDIT_BLOCKED: 'edit_blocked',

    EVENT_SEGMENT_DELETED: 'segment_deleted',
    EVENT_SEGMENT_VISIBILITY_CHANGED: 'segment_visibility_changed',
    EVENT_PROJECT_MODE_CHANGED: 'project_mode_changed',
    EVENT_ROUND_STRATEGY_CHANGED: 'round_strategy_changed',
    EVENT_LATEX_COMPILER_CHANGED: 'latex_compiler_changed',
    EVENT_FILES_DROPPED_INTO_SEGMENT: 'files_dropped_into_segment',
    // вставка из буфера обмена в сегмент, не чаще трёх событий в минуту
    EVENT_SEGMENT_PASTED: 'segment_pasted',

    EVENT_FILE_MANAGER_OPENED: 'file_manager_opened',
    EVENT_FILE_MANAGER_CLOSED: 'file_manager_closed',
    EVENT_FILE_UPLOADED: 'file_uploaded',
    // GH-319: файл, вставленный в сегмент, и куда легла его разметка
    EVENT_SEGMENT_FILE_INSERTED: 'segment_file_inserted',
    // GH-319: целый документ из файла .tex перенесён в сегменты кнопкой над файлом
    EVENT_TEX_DOCUMENT_MOVED_TO_SEGMENTS: 'tex_document_moved_to_segments',
    // файл отклонён до отправки на сервер: не тот формат или больше лимита
    EVENT_FILE_UPLOAD_REJECTED: 'file_upload_rejected',
    EVENT_FILE_CREATED: 'file_created',
    EVENT_FOLDER_CREATED: 'folder_created',
    EVENT_FILE_OPENED: 'file_opened',
    EVENT_FILE_RENAMED: 'file_renamed',
    EVENT_FOLDER_RENAMED: 'folder_renamed',
    EVENT_FILE_DELETED: 'file_deleted',
    EVENT_FOLDER_DELETED: 'folder_deleted',
    EVENT_FILES_MOVED: 'files_moved',

    EVENT_AGENT_PROMPT_SUBMITTED: 'agent_prompt_submitted',
    EVENT_AGENT_FAILED: 'agent_failed',
    // сокет агента не открылся ни с первой попытки, ни с повтора
    EVENT_AGENT_CONNECT_FAILED: 'agent_connect_failed',
    EVENT_AGENT_ABORTED: 'agent_aborted',
    EVENT_AGENT_SETTINGS_CHANGED: 'agent_settings_changed',
    EVENT_CHAT_HISTORY_CLEARED: 'chat_history_cleared',
    EVENT_AGENT_CHECKPOINT_ACCEPTED: 'agent_checkpoint_accepted',
    EVENT_AGENT_CHECKPOINT_REVERTED: 'agent_checkpoint_reverted',
    EVENT_AGENT_CHECKPOINT_AUTO_ACCEPTED: 'agent_checkpoint_auto_accepted',
    EVENT_AGENT_CHANGE_CLICKED: 'agent_change_clicked',
    EVENT_CROSS_BORDER_CONSENT_SHOWN: 'cross_border_consent_shown',
    EVENT_CROSS_BORDER_CONSENT_ACCEPTED: 'cross_border_consent_accepted',
    EVENT_CROSS_BORDER_CONSENT_DISMISSED: 'cross_border_consent_dismissed',
    EVENT_BUY_TOKENS_FROM_CHAT: 'buy_tokens_from_chat',
    EVENT_VIEWER_TAB_CHANGED: 'viewer_tab_changed',
    // режим, где на странице остаются только агент и PDF
    EVENT_AGENT_MODE_ENTERED: 'agent_mode_entered',
    EVENT_AGENT_MODE_LEFT: 'agent_mode_left',
    // PDF после прогона агента не встал на его правку: навигация не удалась
    EVENT_AGENT_PDF_SCROLL_FAILED: 'agent_pdf_scroll_failed',
    // GH-190: сервер не отдал места правок агента в PDF (не 200), отметок нет, код в параметре code
    EVENT_PDF_HUNK_REQUEST_FAILED: 'pdf_hunk_request_failed',
    // клик по файлу в ряду над запросом агента дописал его в запрос
    EVENT_AGENT_FILE_MENTIONED: 'agent_file_mentioned',
    EVENT_MOBILE_VIEW_CHANGED: 'mobile_view_changed',
    // сработало сочетание клавиш страницы проекта, код в параметре hotkey
    EVENT_HOTKEY_USED: 'hotkey_used',

    EVENT_HUNK_ACCEPTED: 'hunk_accepted',
    EVENT_HUNK_REVERTED: 'hunk_reverted',
    EVENT_HUNKS_ACCEPTED_ALL: 'hunks_accepted_all',
    EVENT_HUNKS_REVERTED_ALL: 'hunks_reverted_all',

    EVENT_SHARE_MODAL_OPENED: 'share_modal_opened',
    EVENT_PROJECT_VISIBILITY_CHANGED: 'project_visibility_changed',
    EVENT_SHARE_LINK_COPIED: 'share_link_copied',
    EVENT_PROJECT_CLONED: 'project_cloned',
    EVENT_PROJECT_TAGS_CHANGED: 'project_tags_changed',
    // в списке проектов сменили поиск, фильтр или сортировку
    EVENT_PROJECTS_FILTERED: 'projects_filtered',

    EVENT_TOKEN_PACKAGE_SELECTED: 'token_package_selected',
    EVENT_PAYMENT_WIDGET_FAILED: 'payment_widget_failed',
    // GH-331: окно оплаты на /tokens: закрыто (какие галочки отмечены), нажата «Оплатить»,
    // покупку создать не вышло (код ответа)
    EVENT_PAYMENT_MODAL_CLOSED: 'payment_modal_closed',
    EVENT_PAYMENT_PAY_CLICKED: 'payment_pay_clicked',
    EVENT_PAYMENT_PURCHASE_FAILED: 'payment_purchase_failed',
    EVENT_TOKENS_TOPUP_CLICKED: 'tokens_topup_clicked',

    EVENT_LANGUAGE_CHANGED: 'language_changed',
    EVENT_MENU_ITEM_CLICKED: 'menu_item_clicked',
    EVENT_GITHUB_CLICKED: 'github_clicked',
    EVENT_TOUR_STARTED: 'tour_started',
    EVENT_CONTACT_MODAL_OPENED: 'contact_modal_opened',
    EVENT_CONTACT_FORM_SUBMITTED: 'contact_form_submitted',
    EVENT_EDITOR_OPENED_FROM_MARKETING: 'editor_opened_from_marketing',
} as const;

export type EventValues = (typeof Events)[keyof typeof Events];

// Only the main business goals go to Metrika: a compilation, an agent run and a payment.
// Everything else goes to OpenPanel.
export const METRIKA_EVENTS: ReadonlySet<string> = new Set([
    Events.EVENT_RUN,
    Events.EVENT_AGENT_STARTED,
    Events.EVENT_PAYMENT_SUCCESS,
]);

export const OPENPANEL_EVENT_NAMES: Record<string, string> = {
    [Events.EVENT_CREATE_MD_SEGMENT]: 'Segment added',
    [Events.EVENT_CREATE_COMP_SEGMENT]: 'Segment added',
    [Events.EVENT_CREATE_LATEX_SEGMENT]: 'Segment added',
    [Events.EVENT_CREATE_ASCIIMATH_SEGMENT]: 'Segment added',
    [Events.EVENT_CREATE_DIAGRAM_SEGMENT]: 'Segment added',
    [Events.EVENT_INSERT_SEGMENT_BETWEEN]: 'Segment added',
    [Events.EVENT_RUN]: 'Run clicked',
    [Events.EVENT_AUTO_RUN]: 'Auto run',
    [Events.EVENT_ERROR]: 'Run error',
    [Events.EVENT_MOVE_SEGMENT]: 'Segment moved',
    [Events.EVENT_PRINT]: 'Save PDF clicked',
    [Events.EVENT_SAVE_PDF_WARNING]: 'Save PDF warning',
    [Events.EVENT_LATEX_HINT_SHOWN]: 'LaTeX hint shown',
    [Events.EVENT_LATEX_HINT_FIX]: 'LaTeX hint fix applied',
    [Events.EVENT_SEGMENT_TYPE_SUGGESTED]: 'Segment type suggested',
    [Events.EVENT_SEGMENT_TYPE_CHANGED]: 'Segment type changed',
    [Events.EVENT_PROJECT_AGENT_BUSY]: 'Project busy with agent',
    [Events.EVENT_QR_V1]: 'QR v1',
    [Events.EVENT_PAYMENT_REQUIRED]: 'Payment required',
    [Events.EVENT_PAYMENT_STARTED]: 'Payment started',
    [Events.EVENT_PAYMENT_SUCCESS]: 'Payment succeeded',
    [Events.EVENT_CREATE_PROJECT]: 'Project created',
    [Events.EVENT_AGENT_STARTED]: 'Agent started',
    [Events.EVENT_AGENT_FINISHED]: 'Agent finished',
    [Events.EVENT_AGENT_TIMEOUT]: 'Agent timeout',
    [Events.EVENT_VOICE_INPUT_STARTED]: 'Voice input started',
    [Events.EVENT_VOICE_INPUT_RECOGNIZED]: 'Voice input recognized',
    [Events.EVENT_VOICE_INPUT_FAILED]: 'Voice input failed',
    [Events.FRONTEND_ERROR]: 'Frontend error',
    [Events.EVENT_RPI_UNKNOWN]: 'RPI unknown',
    [Events.EVENT_RPI_NETWORK_ERROR]: 'RPI network error',
    [Events.EVENT_MAYBE_CRAWLER]: 'Maybe crawler',
    [Events.EVENT_PAGE_VIEWED]: 'Page viewed',
    [Events.EVENT_AUTH_MODAL_OPENED]: 'Auth modal opened',
    [Events.EVENT_AUTH_MODAL_CLOSED]: 'Auth modal closed',
    [Events.EVENT_LOGIN_SUBMITTED]: 'Login submitted',
    [Events.EVENT_LOGIN_SUCCEEDED]: 'Login succeeded',
    [Events.EVENT_LOGIN_FAILED]: 'Login failed',
    [Events.EVENT_OAUTH_STARTED]: 'OAuth started',
    [Events.EVENT_REGISTRATION_STARTED]: 'Registration started',
    [Events.EVENT_FORGOT_PASSWORD_STARTED]: 'Forgot password started',
    [Events.EVENT_AUTH_EMAIL_SENT]: 'Auth email sent',
    [Events.EVENT_AUTH_CODE_SUBMITTED]: 'Auth code submitted',
    [Events.EVENT_AUTH_PASSWORD_SET]: 'Auth password set',
    [Events.EVENT_AUTH_RATE_LIMITED]: 'Auth rate limited',
    [Events.EVENT_LOGOUT_CONFIRMED]: 'Logout confirmed',
    [Events.EVENT_PRIVACY_POLICY_ACCEPTED]: 'Privacy policy accepted',
    [Events.EVENT_CAPTCHA_FAILED]: 'Captcha failed',
    [Events.EVENT_CREATE_PROJECT_CLICKED]: 'Create project clicked',
    [Events.EVENT_PROJECT_CREATE_FAILED]: 'Project create failed',
    [Events.EVENT_PROJECT_OPENED]: 'Project opened',
    [Events.EVENT_PROJECT_DELETED]: 'Project deleted',
    [Events.EVENT_PROJECT_EXPORTED]: 'Project exported',
    [Events.EVENT_PROJECT_DELETE_CANCELLED]: 'Project delete cancelled',
    [Events.EVENT_PROJECT_TITLE_CHANGED]: 'Project title changed',
    [Events.EVENT_BACK_TO_PROJECTS]: 'Back to projects',
    [Events.EVENT_PROJECT_LOCKED]: 'Project locked',
    [Events.EVENT_COMPILE_SUCCEEDED]: 'Compile succeeded',
    [Events.EVENT_COMPILE_FAILED]: 'Compile failed',
    [Events.EVENT_SYNC_TO_PDF]: 'Sync to PDF',
    [Events.EVENT_SYNC_TO_EDITOR]: 'Sync to editor',
    [Events.EVENT_COMPILE_ERROR_CLICKED]: 'Compile error clicked',
    [Events.EVENT_SEND_ERRORS_TO_AGENT]: 'Send errors to agent',
    [Events.EVENT_EDIT_BLOCKED]: 'Edit blocked',
    [Events.EVENT_SEGMENT_DELETED]: 'Segment deleted',
    [Events.EVENT_SEGMENT_VISIBILITY_CHANGED]: 'Segment visibility changed',
    [Events.EVENT_PROJECT_MODE_CHANGED]: 'Project mode changed',
    [Events.EVENT_ROUND_STRATEGY_CHANGED]: 'Round strategy changed',
    [Events.EVENT_LATEX_COMPILER_CHANGED]: 'LaTeX compiler changed',
    [Events.EVENT_FILES_DROPPED_INTO_SEGMENT]: 'Files dropped into segment',
    [Events.EVENT_SEGMENT_PASTED]: 'Segment pasted',
    [Events.EVENT_FILE_MANAGER_OPENED]: 'File manager opened',
    [Events.EVENT_FILE_MANAGER_CLOSED]: 'File manager closed',
    [Events.EVENT_FILE_UPLOADED]: 'File uploaded',
    [Events.EVENT_SEGMENT_FILE_INSERTED]: 'Segment file inserted',
    [Events.EVENT_TEX_DOCUMENT_MOVED_TO_SEGMENTS]:
        'Tex document moved to segments',
    [Events.EVENT_FILE_UPLOAD_REJECTED]: 'File upload rejected',
    [Events.EVENT_FILE_CREATED]: 'File created',
    [Events.EVENT_FOLDER_CREATED]: 'Folder created',
    [Events.EVENT_FILE_OPENED]: 'File opened',
    [Events.EVENT_FILE_RENAMED]: 'File renamed',
    [Events.EVENT_FOLDER_RENAMED]: 'Folder renamed',
    [Events.EVENT_FILE_DELETED]: 'File deleted',
    [Events.EVENT_FOLDER_DELETED]: 'Folder deleted',
    [Events.EVENT_FILES_MOVED]: 'Files moved',
    [Events.EVENT_AGENT_PROMPT_SUBMITTED]: 'Agent prompt submitted',
    [Events.EVENT_AGENT_FAILED]: 'Agent failed',
    [Events.EVENT_AGENT_CONNECT_FAILED]: 'Agent connect failed',
    [Events.EVENT_AGENT_ABORTED]: 'Agent aborted',
    [Events.EVENT_AGENT_SETTINGS_CHANGED]: 'Agent settings changed',
    [Events.EVENT_CHAT_HISTORY_CLEARED]: 'Chat history cleared',
    [Events.EVENT_AGENT_CHECKPOINT_ACCEPTED]: 'Agent checkpoint accepted',
    [Events.EVENT_AGENT_CHECKPOINT_REVERTED]: 'Agent checkpoint reverted',
    [Events.EVENT_AGENT_CHECKPOINT_AUTO_ACCEPTED]:
        'Agent checkpoint auto accepted',
    [Events.EVENT_AGENT_CHANGE_CLICKED]: 'Agent change clicked',
    [Events.EVENT_CROSS_BORDER_CONSENT_SHOWN]: 'Cross-border consent shown',
    [Events.EVENT_CROSS_BORDER_CONSENT_ACCEPTED]:
        'Cross-border consent accepted',
    [Events.EVENT_CROSS_BORDER_CONSENT_DISMISSED]:
        'Cross-border consent dismissed',
    [Events.EVENT_BUY_TOKENS_FROM_CHAT]: 'Buy tokens from chat',
    [Events.EVENT_VIEWER_TAB_CHANGED]: 'Viewer tab changed',
    [Events.EVENT_AGENT_MODE_ENTERED]: 'Agent mode entered',
    [Events.EVENT_AGENT_MODE_LEFT]: 'Agent mode left',
    [Events.EVENT_AGENT_PDF_SCROLL_FAILED]: 'Agent PDF scroll failed',
    [Events.EVENT_PDF_HUNK_REQUEST_FAILED]: 'PDF hunk request failed',
    [Events.EVENT_AGENT_FILE_MENTIONED]: 'Agent file mentioned',
    [Events.EVENT_MOBILE_VIEW_CHANGED]: 'Mobile view changed',
    [Events.EVENT_HOTKEY_USED]: 'Hotkey used',
    [Events.EVENT_HUNK_ACCEPTED]: 'Hunk accepted',
    [Events.EVENT_HUNK_REVERTED]: 'Hunk reverted',
    [Events.EVENT_HUNKS_ACCEPTED_ALL]: 'Hunks accepted all',
    [Events.EVENT_HUNKS_REVERTED_ALL]: 'Hunks reverted all',
    [Events.EVENT_SHARE_MODAL_OPENED]: 'Share modal opened',
    [Events.EVENT_PROJECT_VISIBILITY_CHANGED]: 'Project visibility changed',
    [Events.EVENT_SHARE_LINK_COPIED]: 'Share link copied',
    [Events.EVENT_PROJECT_CLONED]: 'Project cloned',
    [Events.EVENT_PROJECT_TAGS_CHANGED]: 'Project tags changed',
    [Events.EVENT_PROJECTS_FILTERED]: 'Projects filtered',
    [Events.EVENT_TOKEN_PACKAGE_SELECTED]: 'Token package selected',
    [Events.EVENT_PAYMENT_WIDGET_FAILED]: 'Payment widget failed',
    [Events.EVENT_PAYMENT_MODAL_CLOSED]: 'Payment modal closed',
    [Events.EVENT_PAYMENT_PAY_CLICKED]: 'Payment pay clicked',
    [Events.EVENT_PAYMENT_PURCHASE_FAILED]: 'Payment purchase failed',
    [Events.EVENT_TOKENS_TOPUP_CLICKED]: 'Tokens top-up clicked',
    [Events.EVENT_LANGUAGE_CHANGED]: 'Language changed',
    [Events.EVENT_MENU_ITEM_CLICKED]: 'Menu item clicked',
    [Events.EVENT_GITHUB_CLICKED]: 'GitHub clicked',
    [Events.EVENT_TOUR_STARTED]: 'Tour started',
    [Events.EVENT_CONTACT_MODAL_OPENED]: 'Contact modal opened',
    [Events.EVENT_CONTACT_FORM_SUBMITTED]: 'Contact form submitted',
    [Events.EVENT_EDITOR_OPENED_FROM_MARKETING]: 'Editor opened from marketing',
};

export const States = {
    /** Чем закончился последний прогон агента: без этого в воронке видно только «закончился» */
    STATE_AGENT_STOP_REASON: 'agent_stop_reason',
    /** GH-250: язык интерфейса с начала сессии и после каждой смены */
    STATE_LANGUAGE: 'language',
    STATE_ONLINE: 'is_logged',
    STATE_EMAIL: 'email',
    STATE_PROJECT: 'project',
    USER_ID: 'UserID',
};

/*
События, которые отправляются в яндекс метрику.
Важно, что ключ счетчика нужно менять не только тут,
но и в index.html.

Правильная передача ключа счетчика на фронтенд вынесена в отдельную задачу.
https://github.com/Labkeeper-team/TypeThree/issues/199
 */

export type ObserverEventProperties = Record<string, unknown>;

export interface ObserverService {
    init: (userId?: string) => void | Promise<void>;
    onEvent: (event: string, properties?: ObserverEventProperties) => void;
    setUserState: (name: string, value: string) => void;
    // сессию заводит аналитика, значит она же и обязана закрыть её при выходе
    onLogout: () => void;
}

export const mockObserver = (): ObserverService => ({
    init: () => {},
    onEvent: () => {},
    setUserState: () => {},
    onLogout: () => {},
});

export class CompositeObserver implements ObserverService {
    constructor(private readonly observers: ObserverService[]) {}

    async init(userId?: string) {
        await Promise.all(
            this.observers.map((observer) => observer.init(userId))
        );
    }

    onEvent(event: string, properties?: ObserverEventProperties) {
        this.observers.forEach((observer) =>
            observer.onEvent(event, properties)
        );
    }

    setUserState(name: string, value: string) {
        this.observers.forEach((observer) =>
            observer.setUserState(name, value)
        );
    }

    onLogout() {
        this.observers.forEach((observer) => observer.onLogout());
    }
}
