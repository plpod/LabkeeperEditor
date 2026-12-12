import { CompileError } from '../../model/domain.ts';
import { en } from './en.ts';
import { ru } from './ru.ts';
import { zh } from './zh.ts';

export type Language = 'ru' | 'en' | 'zh';

/** Разделы «На что тратятся токены» на странице токенов */
export type TokenUsageKey = 'agent' | 'compilation' | 'images' | 'voice';

export const LANGUAGES: readonly Language[] = ['ru', 'en', 'zh'];

export const isLanguage = (value: unknown): value is Language =>
    LANGUAGES.includes(value as Language);

/** Название языка на нём самом: так его находит человек, не знающий текущего */
export const LANGUAGE_NAMES: Record<Language, string> = {
    en: 'English',
    ru: 'Русский',
    zh: '中文',
};

export interface Translations {
    or: string;
    login: string;
    exit: string;
    delete: string;
    run: string;
    loading: string;
    no_comp_segment: string;
    add_segment: string;
    yes: string;
    no: string;

    warning_dontuselongvarioables: string;

    label_add_latex: string;
    label_add_asciimath: string;
    label_add_markdown: string;
    label_add_markdown_short: string;
    label_add_more: string;
    label_add_more_short: string;
    label_add_code: string;
    label_save_to_pdf: string;
    save_pdf_warning: {
        title: string;
        first_error: string;
        save_anyway: string;
        show_errors: string;
        fix_with_agent: string;
    };
    label_problems: string;

    short_segment: {
        md: string;
        computational: string;
        latex: string;
        asciimath: string;
        mermaid: string;
        plantuml: string;
        drawio: string;
    };

    /** GH-171: схемы mermaid, plantuml и drawio, которые рисует браузер */
    diagram: {
        loading: string;
        failed: string;
        bad_drawio_xml: string;
    };

    segment_error: {
        message: string;
        retry: string;
    };

    segment_divider: {
        add: string;
        computation: string;
        markdown: string;
        latex: string;
        asciimath: string;
        mermaid: string;
        plantuml: string;
        drawio: string;
    };
    latex_boundary: {
        header: string;
        footer: string;
        insert_hint: string;
    };

    /** GH-246: подсказка над файлом .tex о том, откуда собирается PDF */
    tex_entry_note: {
        /** GH-319: файл целый документ, \input его не подключит */
        full_document: string;
        full_document_conflict: string;
        move: string;
        move_hint: string;
        main_ignores_segments: string;
        /** {input}: строка \input с путём файла */
        not_included: string;
        include: string;
        include_hint: string;
    };

    interface_tour: {
        label: string;
        info_history_button: string;
        info_computed_segment: string;
        info_project_settings: string;
        info_run: string;
        info_result: string;
        info_pdf: string;
        info_error: string;
        info_add_markdown: string;
        info_canvas: string;
        info_mobile_navigation: string;
        info_agent_prompt: string;
        info_agent_files: string;
        info_agent_settings: string;
        info_enter_agent_mode: string;
        info_leave_agent_mode: string;
    };
    label_no_result_part1: string;
    label_no_result_part2: string; //Add the code or markdown and click "RUN"
    delete_modal: string;
    new_project: {
        title: string;
        back: string;
        name: string;
        project_type: string;
        type_latex: string;
        type_latex_hint: string;
        type_markdown: string;
        type_markdown_hint: string;
        type_from_template: string;
        type_from_archive: string;
        template: string;
        empty_project: string;
        empty_project_hint: string;
        archive: string;
        archive_hint: string;
        archive_choose: string;
        archive_replace: string;
        archive_remove: string;
        all_templates: string;
        /** Темы каталога, по которым его можно отфильтровать, как на сайте */
        categories: {
            labs: string;
            diploma: string;
            cv: string;
        };
        templates_loading: string;
        templates_error: string;
        templates_retry: string;
        template_page: string;
        agent_mode: string;
        agent_mode_hint: string;
        create: string;
        creating: string;
        error: {
            empty_name: string;
            too_many_projects: string;
            /** GH-322: подробности в окне квоты */
            quota_exceeded: string;
            template_unavailable: string;
            archive_invalid: string;
            archive_too_many_files: string;
            archive_too_big: string;
            archive_network: string;
            failed: string;
        };
    };
    rounding_mode: {
        label: string;
        without_round: string;
        first_digit: string;
        five_digits: string;
        one_digit: string;
        two_digits: string;
        three_digits: string;
        two_meaning_digits: string;
        three_meaning_digits: string;
    };
    latex_hints: {
        place: string;
        bracket_after_line_break: string;
        tikz_package_missing: string;
        text_after_end_document: string;
        foreach_in_axis: string;
        asbuk_counter: string;
        unclosed_environment: string;
        cyrillic_index: string;
        non_breaking_spaces: string;
        text_before_begin_document: string;
        package_without_preamble: string;
        preamble_in_body: string;
        fix_escape_bracket: string;
        fix_add_tikz: string;
        fix_add_asbuk_counter: string;
        fix_wrap_cyrillic_index: string;
        fix_replace_nbsp: string;
        command_already_defined: string;
        amssymb_conflict: string;
        math_in_macro: string;
        math_command_in_text: string;
        fix_renewcommand: string;
        fix_remove_amssymb: string;
        fix_ensuremath: string;
        cyrillic_without_t2a: string;
        unicode_character: string;
        double_superscript: string;
        listing_unicode: string;
        file_not_found: string;
        unknown_environment: string;
        font_without_cyrillic: string;
        fix_add_cyrillic_encoding: string;
        fix_replace_unicode: string;
        fix_double_superscript: string;
        fix_listings: string;
        fix_open_files: string;
        fix_rename_environment: string;
        fix_set_cyrillic_fonts: string;
        back_to_pdflatex: string;
        polyglossia_with_pdflatex: string;
        fix_use_pdflatex: string;
        fix_replace_polyglossia: string;
    };
    latex_compiler: {
        label: string;
        pdflatex: string;
        pdflatex_hint: string;
        xelatex: string;
        xelatex_hint: string;
        /** GH-278: подсказка в панели ошибок, когда пакету нужен XeTeX */
        requires_xelatex: string;
        switch_to_xelatex: string;
    };
    label_syntax_highlight: string;
    label_autocompilation: string;

    placeholder_search: string;
    projects: {
        label: string;
        title: string;
        last_modified: string;
        add: string;
        search_placeholder: string;
        created: string;
        /** Сортировка по названию в списке, например «Название, от А до Я» */
        sort_az: string;
        sort_za: string;
        type: string;
        access: string;
        public: string;
        private: string;
        all: string;
        tags: string;
        no_tags: string;
        shown: string;
        no_matches: string;
        reset_filters: string;
        empty_title: string;
        empty_text: string;
        link_copied: string;
        duplicated: string;
        actions: {
            menu: string;
            open_new_tab: string;
            rename: string;
            edit_tags: string;
            duplicate: string;
            make_public: string;
            make_private: string;
            copy_link: string;
            download: string;
            delete: string;
        };
        sidebar: {
            all_projects: string;
            public_projects: string;
            private_projects: string;
            new_tag: string;
            edit_tag: string;
            tag_menu: string;
            edit: string;
            tag_name: string;
            tag_color: string;
            tag_color_names: {
                blue: string;
                green: string;
                yellow: string;
                red: string;
                purple: string;
                teal: string;
                orange: string;
                gray: string;
                /** Цвет метки не из палитры */
                own: string;
            };
            tag_projects: string;
            tag_projects_hint: string;
            tag_exists: string;
            delete_tag_confirm: string;
        };
        tags_modal: {
            title: string;
            add_placeholder: string;
            add: string;
            empty: string;
            suggestions: string;
            save: string;
            cancel: string;
            duplicate: string;
            limit: string;
        };
        errors: {
            empty_name: string;
            sessionExpiredReload: string;
            tags_failed: string;
            visibility_failed: string;
            duplicate_failed: string;
            duplicate_tags_failed: string;
            download_failed: string;
            rename_failed: string;
            rename_busy: string;
            delete_failed: string;
            copy_link_failed: string;
            project_busy: string;
        };
    };
    segment: {
        code: string;
        markdown: string;
        latex: string;
        asciimath: string;
        visible: string;
        hide_assignment_with_values: string;
        hide_array: string;
        hide_value: string;
        hide_assignment: string;
        hide_infl: string;
        hide_general_formula: string;
        hide_infl_assignment: string;
        hide_infl_assignment_with_values: string;
        errors: {
            non_authorized_paste_image: string;
            /** GH-328: гость бросил в сегмент не картинку */
            non_authorized_paste_file: string;
            /** GH-328: класс или пакет лёг в проект под своим именем */
            file_uploaded_to_project: string;
            /** GH-319: картинка из преамбулы переехала за \begin{document} */
            image_moved_out_of_preamble: string;
            paste_file_not_supported: string;
            paste_file_unsupported: string;
            paste_file_kinds: {
                image: string;
                csv: string;
                tex: string;
                project_file: string;
                and: string;
            };
            paste_tex_markdown_project: string;
        };
        no_computation_result: string;
        run_to_view: string;
    };

    instructions: {
        label: string;
        adding_segment: string;
    };

    viewer: {
        no_pdf: string;
        /** Пока идёт сборка, а документа ещё нет: проект из шаблона собирается сам */
        compiling: string;
        pdf_loading: string;
        /** GH-190: плашка на панели PDF, пока ищутся места правок агента */
        agent_marks_loading: string;
        /** GH-190: подсказка при наведении на отметку правки агента */
        agent_mark_hint: string;
        mode: {
            label: string;
            markdown: string;
            latex: string;
        };
    };
    synctex: {
        to_pdf: string;
        to_editor: string;
        errors: {
            no_pdf: string;
            no_cursor: string;
            no_pdf_selection: string;
            failed: string;
            locked: string;
            missing: string;
        };
    };
    header_menu: {
        menu: string;
        templates: string;
        privacy_policy: string;
        tokens: string;
        top_up_balance: string;
        about: string;
        contact_us: string;
        my_projects: string;
        logout: string;
        logout_confirmation: string;
        share: string;
        language: string;
        change_language_to: string;
        github: string;
    };
    // GH-172: список сочетаний страницы проекта
    hotkeys: {
        open: string;
        title: string;
        /** слайд в карусели советов: полный список открывается ссылкой под пунктами */
        slide_more: string;
        sections: {
            project: string;
            editing: string;
            chat: string;
        };
        actions: {
            search_open: string;
            search_step: string;
            file_manager: string;
            sync_to_pdf: string;
            sync_to_editor: string;
            segment_step: string;
            add_latex: string;
            compile: string;
            send_errors_to_agent: string;
            viewer_pdf: string;
            viewer_chat: string;
            agent_mode: string;
            save: string;
            undo: string;
            redo: string;
            escape: string;
            chat_send: string;
            chat_newline: string;
            chat_mode: string;
        };
    };
    project_export: {
        label: string;
        labkeeper: string;
        labkeeper_hint: string;
        tex: string;
        tex_hint: string;
        preparing: string;
        program_errors: string;
        tex_latex_only: string;
    };
    agent_mode: {
        leave: string;
        enter: string;
        enter_hint: string;
        // заглушка результата до первой сборки: кнопки «Выполнить» в режиме нет
        no_pdf: string;
        // подпись колонки результата: в режиме агента это документ, а не PDF
        document: string;
    };
    agent_chat: {
        voice: {
            start: string;
            stop: string;
            recognizing: string;
            /** ${seconds} предел записи, ${cost} цена каждых начатых 15 секунд */
            price_hint: string;
            errors: {
                denied: string;
                no_microphone: string;
                unsupported: string;
                failed: string;
                too_short: string;
                nothing_heard: string;
                not_recognized: string;
                no_tokens: string;
                too_long: string;
                unavailable: string;
            };
        };
        tab_label: string;
        // вкладка результата: человеку важен документ, а не его формат
        pdf_tab_label: string;
        placeholder: string;
        // в режиме «Вопрос» поле подсказывает, что правок не будет
        placeholder_ask: string;
        mode_agent: string;
        mode_ask: string;
        // подсказка на кнопке режима: что делает текущий и как переключить
        mode_agent_hint: string;
        mode_ask_hint: string;
        resize_prompt: string;
        send: string;
        abort: string;
        disclaimer: string;
        result: string;
        error: string;
        notice: string;
        buy_tokens: string;
        guest_login_hint: string;
        guest_login_hint_limit: string;
        guest_login_action: string;
        clear_history: string;
        clear_history_confirm: string;
        clear_history_dont_ask: string;
        history_loading: string;
        history_error: string;
        history_clear_error: string;
        run_blocked: string;
        context_size: string;
        max_iterations: string;
        context_size_hint: string;
        max_iterations_hint: string;
        compilation: string;
        compilation_allowed: string;
        compilation_allowed_hint: string;
        /** GH-190: настройка отметок правок агента поверх PDF */
        pdf_marks: string;
        pdf_marks_shown: string;
        pdf_marks_hint: string;
        /** GH-323: подсказка целиком для Markdown-проекта, у него отметок нет */
        pdf_marks_hint_markdown: string;
        settings: string;
        settings_close: string;
        editing_locked: string;
        leave_confirm: string;
        send_errors: string;
        errors_prompt: string;
        errors_prompt_busy: string;
        errors_agent_running: string;
        event: {
            model_call: string;
            compile_started: string;
            compile_finished: string;
            compile_failed: string;
            add_segment: string;
            add_lines_to_segment: string;
            delete_lines_from_segment: string;
            add_file: string;
            add_lines_to_file: string;
            delete_lines_from_file: string;
            replace_text_in_segment: string;
            replace_text_in_file: string;
            add_segment_plain: string;
            add_lines_to_segment_plain: string;
            delete_lines_from_segment_plain: string;
            add_file_plain: string;
            add_lines_to_file_plain: string;
            delete_lines_from_file_plain: string;
            replace_text_in_segment_plain: string;
            replace_text_in_file_plain: string;
            delete_segment: string;
            delete_file: string;
            delete_segment_plain: string;
            delete_file_plain: string;
            set_segment_parameters: string;
            set_segment_parameters_plain: string;
            set_project_parameters: string;
            set_project_parameters_plain: string;
            list_workspace: string;
            read_segment: string;
            read_segments: string;
            search_segments: string;
            read_file: string;
            read_text_from_image: string;
            done: string;
            unknown_tool: string;
        };
        change: {
            segment: string;
            file: string;
            project: string;
            other: string;
            more: string;
        };
        stop: {
            ContextOverflow: string;
            IterationLimit: string;
            Timeout: string;
            UnauthorizedLimitExceeded: string;
            PaymentRequired: string;
            Locked: string;
            PromptTooLong: string;
            QuotaExceeded: string;
            UnknownError: string;
            /** GH-335: модель недоступна у провайдера */
            ProviderUnavailable: string;
            /** GH-320: агент упёрся в лимит сборок за прогон */
            compilation_limit: string;
            /** GH-320: гость упёрся в лимит для незарегистрированных */
            guest_partial_limit: string;
            guest_compilation_limit: string;
            timeout: string;
            disconnected: string;
            connect_failed: string;
            save_failed: string;
            save_locked: string;
            sync_failed: string;
            aborted: string;
            aborted_nothing: string;
            aborted_guest: string;
            aborted_unsynced: string;
        };
        context_usage: string;
        context_usage_hint: string;
        checkpoint: {
            region: string;
            accept: string;
            /** Число записей истории, которые уйдут: формы по Intl.PluralRules */
            revert_count: Record<'one' | 'few' | 'many' | 'other', string>;
            revert_plain: string;
            confirm_title: string;
            confirm_text: string;
            confirm_text_plain: string;
            confirm_dont_ask: string;
            cancel: string;
            history_failed: string;
            history_unavailable: string;
            /** Сколько правок в проекте, формы по Intl.PluralRules */
            changes_count: Record<'one' | 'few' | 'many' | 'other', string>;
            settings_title: string;
            mode_last: string;
            mode_range: string;
            mode_hint: string;
            confirm_setting: string;
        };
        steps_toggle: string;
        files: {
            drop_title: string;
            drop_hint: string;
            guest_hint: string;
            upload: string;
            // {name} это имя файла в проекте
            delete: string;
            // дописывается в запрос, {name} это имя файла в проекте
            mention: string;
        };
    };
    mobile_view: {
        files: string;
        editor: string;
        pdf: string;
        chat: string;
        to_agent: string;
    };
    tokens_page: {
        title: string;
        subtitle: string;
        balance_title: string;
        balance_caption: string;
        unauth_balance_caption: string;
        buy_title: string;
        buy_subtitle: string;
        buy_section_headline_lead: string;
        buy_section_headline_rest: string;
        buy_section_intro: string;
        buy_packages_heading: string;
        authenticated_buy_balance_prefix: string;
        package_quantity_label: string;
        package_card_subline_template: string;
        pricing_loading: string;
        pricing_error: string;
        pricing_empty: string;
        buy_button: string;
        popular: string;
        tokens_amount: string;
        free_benefits: {
            initial_label: string;
            initial_caption: string;
            refill_label: string;
            refill_caption: string;
        };
        usage_title: string;
        usage_items: {
            /** К какому разделу цен приписать строки тарифа */
            key: TokenUsageKey;
            heading: string;
            body: string;
            rateLines?: string[];
        }[];
        usage_rates: {
            latex_compilation: string;
            markdown_compilation: string;
            gpt_text_prompt: string;
            text_recognition: string;
            speech_recognition: string;
            speech_max_duration: string;
        };
        modal: {
            title: string;
            gateway_notice: string;
            consent_offer_prefix: string;
            consent_offer_link: string;
            consent_privacy_prefix: string;
            consent_privacy_link: string;
            consent_privacy_policy_prefix: string;
            consent_privacy_policy_link: string;
            pay_button: string;
            payment_loading: string;
            payment_error: string;
            widget_error: string;
        };
        navigation: {
            templates: string;
            tokens: string;
            blog: string;
            advantages: string;
            features: string;
            about: string;
            login: string;
            logout: string;
            editor: string;
            projects: string;
        };
        footer: {
            copyright: string;
            wiki_nav: string;
            nav_aria: string;
            contact_label: string;
        };
    };

    compile_error: {
        [CompileError.CODE_NO_END_QUOTES]: string;
        [CompileError.UNKNOWN_SYMBOL]: string;
        [CompileError.QUOTA_EXCEEDED]: string;
        [CompileError.OPERATOR_EXPECTED]: string;
        [CompileError.NUMBER_EXPECTED]: string;
        [CompileError.NAME_EXPECTED]: string;
        [CompileError.NO_SUCH_VARIABLE]: string;
        [CompileError.STRING_ARGUMENT_EXPECTED]: string;
        [CompileError.ARRAY_ARGUMENT_EXPECTED]: string;
        [CompileError.NO_SUCH_FUNCTION]: string;
        [CompileError.ARITHMETIC_ERROR]: string;
        [CompileError.CANCELED]: string;
        [CompileError.NOT_ENOUGH_WORKERS]: string;
        [CompileError.INCORRECT_ARGUMENTS_COUNT]: string;
        [CompileError.VARIABLE_INSERT_ERROR]: string;
        [CompileError.FILE_USAGE_NOT_ALLOWED]: string;
        [CompileError.TOO_MUCH_FILES]: string;
        [CompileError.INCORRECT_ARGUMENT_SIZE]: string;
        [CompileError.INCORRECT_ARGUMENT]: string;
        [CompileError.FUNCTION_HAS_NO_RETURN_VALUE]: string;
        [CompileError.MULTIPLE_ERROR]: string;
        [CompileError.LOGIN_REQUIRED]: string;
        [CompileError.LATEX_ERROR]: string;
        [CompileError.NAME_RESERVED]: string;
        [CompileError.INCORRECT_INFL_DEFINITION_ARRAY_SIZE]: string;
        [CompileError.INCORRECT_INFL_DEFINITION_VALUE_WITH_INFL]: string;
        [CompileError.ARRAY_HAVE_ONLY_ZERO_VALUES]: string;
    };

    error_common: {
        segment: string;
        file: string;
        common_errors: string;
        line: string;
        operator_expected: string;
        now: string;
        max: string;
        new_line: string;
        variable: string;
    };
    authorization: {
        /** GH-224: почему окно входа открылось само, текст стоит в окне */
        login_reasons: {
            /** сборке нужны файлы, сервер ответил 308 */
            files: string;
            /** дневной лимит сборок без входа для адреса, сервер ответил 425 */
            compile_limit: string;
            /** гость нажал «Клонировать» */
            clone: string;
            /** гость открыл менеджер файлов */
            file_manager: string;
        };
        title: string;
        loginVia: string;
        loginAndPasswoord: string;
        login: string;
        loginInput: string;
        password: string;
        registration: string;
        forgotPassword: string;
        sendCode: string;
        confirmCode: string;
        resendCode: string;
        save: string;
        confirmPassword: string;
        alreadyHaveAccount: string;
        createAccount: string;
        continue: string;
        closeConfirmation: {
            title: string;
            description: string;
            interrupt: string;
            continue: string;
        };
        personalDataAgreement: string;
        personalDataPolicyLink: string;
        personalDataAgreementAnd: string;
        personalDataConsentLink: string;
        captcha: {
            loadFailed: string;
            reloadCaptcha: string;
            reloadPage: string;
            expired: string;
        };
        views: {
            email: string;
            code: string;
            password: string;
            success: string;
            emailSubtitle: string;
            codeSubtitle: string;
            passwordSubtitle: string;
            successSubtitle: string;
        };
        errors: {
            userExists: string;
            userNotFound: string;
            invalidEmail: string;
            captchaError: string;
            invalidCode: string;
            invalidPassword: string;
            passwordsDontMatch: string;
            fillAllFields: string;
            passwordSetError: string;
            credentialsError: string;
            oauthError: string;
            oauthNoEmail: string;
            unknownError: string;
            tooManyRequests: string;
        };
    };
    loginModal: {
        submit: string;
        loginToProceed: string;
        description: string;
    };
    quota_definition: {
        1: string;
        2: string;
        3: string;
        4: string;
        5: string;
        6: string;
    };

    filemanager: {
        title: string;
        add: string;
        dropzoneTitle: string;
        root_folder: string;
        drop_to_root: string;
        drop_to_folder: string;
        upload_target: string;
        delete: string;
        edit: string;
        your_files: string;
        system_files: string;
        create_folder: string;
        create_file: string;
        empty: string;
        errors: {
            tooMuchFiles: string;
            tooBigFile: string;
            sessionExpired: string;
            noNetwork: string;
            internalError: string;
            notSupported: string;
            notEnoughRights: string;
            notFound: string;
            bad_name: string;
            fileAlreadyExists: string;
            rename_file_failed: string;
            rename_folder_failed: string;
            folder_locked: string;
            delete_file_failed: string;
            upload_failed: string;
        };
    };

    share_modal: {
        title: string;
        private_access: string;
        public_access: string;
        copy_link: string;
        link_copied: string;
        copy_error: string;
    };
    delete_files_modal: {
        title: string;
        agent_title: string;
        agent_file_used: string;
        agent_file_unused: string;
        agent_irreversible: string;
        delete: string;
        cancel: string;
    };
    privacy_policy_acceptance_modal: {
        title: string;
        description_prefix: string;
        privacy_policy: string;
        description_middle: string;
        personal_data_consent: string;
        description_suffix: string;
        accept: string;
        error: string;
    };
    cross_border_consent_modal: {
        title: string;
        consent_prefix: string;
        consent_link: string;
        consent_suffix: string;
        accept: string;
        cancel: string;
    };
    wiki: string;
    readonly_public_project: string;
    clone: string;
    /** GH-322: сервер отказал по квоте */
    quota_modal: {
        title: string;
        /** Первая строка окна: что не получилось */
        operations: {
            save_program: string;
            save_file: string;
            create_project: string;
            clone_project: string;
            import_project: string;
            revert_change: string;
            agent: string;
        };
        /** Строка квоты: {label}, {value}, {limit} */
        line: string;
        line_no_value: string;
        line_no_limit: string;
        kinds: Record<string, string>;
        unknown_kind: string;
        no_details: string;
        support: string;
        contact: string;
        close: string;
        bytes: { b: string; kb: string; mb: string; gb: string };
        draft_subject: string;
        draft_intro: string;
        draft_project: string;
    };

    contact_modal: {
        button: string;
        title: string;
        contact_email: string;
        contact_form: string;
        subject: string;
        subject_placeholder: string;
        message: string;
        message_placeholder: string;
        send: string;
        cancel: string;
        warn: string;
        err: string;
        agreement_prefix: string;
        privacy_policy: string;
        agreement_and: string;
        personal_data_consent: string;
    };
    /** От удалённой модалки GPT остался один текст: его показывает компиляция */
    prompt_modal: {
        errors: {
            payment_required: string;
        };
    };

    hunks: {
        accept: string;
        revert: string;
        accept_add: string;
        accept_all: string;
        revert_all: string;
        total_changes: string;
        new: string;
        deleted: string;
        collapse_bar: string;
        expand_bar: string;
        parameters_changed: string;
        /** GH-284: заголовок карточки и подсказка точки на кнопке настроек проекта */
        project_parameters_changed: string;
        project_parameters_badge: string;
        parameter_yes: string;
        parameter_no: string;
        errors: {
            accept_failed: string;
            revert_failed: string;
        };
    };

    contact_ok: string;
    contact_error: string;
}

export const dictionary: Record<Language, Translations> = {
    ru: ru,
    en: en,
    zh: zh,
};
