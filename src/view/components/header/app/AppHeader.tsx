import { useDispatch, useSelector } from 'react-redux';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';

import { Button } from '../../button';
import { HeaderLogo } from '../logo';
import { ShareButton } from '../share';
import { GithubLink } from '../github';
import { Back } from '../back';
import {
    useCurrentProject,
    useIsProjectReadonly,
    useUser,
} from '../../../store/selectors/program';
import {
    useCurrentLanguage,
    useDictionary,
} from '../../../store/selectors/translations';
import { Select } from '../../select';
import { ProjectTitle } from '../projectTitle';
import { Language, LANGUAGE_NAMES } from '../../../../viewModel/dictionaries';
import { AuthModal } from '../../../pages/project/auth';
import { ShareModal } from '../share/modal';
import { AppDispatch } from '../../../store';
import { HeaderMenu } from '../menu';
import { controller } from '../../../../main.tsx';
import { Events } from '../../../../model/service/ObserverService.ts';
import { ContactModal } from '../contact/modal';
import { QuotaExceededModal } from '../../quotaModal';
import { Routes } from '../../../../viewModel/routes.ts';
import { MobileViewSwitcher } from '../mobileViewSwitcher';
import { useIsMobile } from '../../../hooks/useMobile';
import { PlusIcon } from '../../../icons';

import '../style.scss';
import { PrivacyPolicyAcceptanceModal } from '../../../pages/project/modals/privacy-policy-acceptance';
import { CrossBorderConsentModal } from '../../../pages/project/modals/cross-border-consent';

const languageOptions = (['en', 'ru', 'zh'] as const).map((value) => ({
    label: LANGUAGE_NAMES[value],
    value,
}));

export const AppHeader = () => {
    const dispatch = useDispatch<AppDispatch>();
    const location = useLocation();
    const navigate = useNavigate();
    const dictionary = useSelector(useDictionary);
    const language = useSelector(useCurrentLanguage);
    const { isAuthenticated, tokenBalance } = useSelector(useUser);
    const projectIsReadonly = useSelector(useIsProjectReadonly);
    const project = useSelector(useCurrentProject);
    const isMobile = useIsMobile();

    const isProjectPage = location.pathname.startsWith('/project/');
    // GH-276: последний открытый проект остаётся в хранилище и после ухода
    // со страницы. Название и «Поделиться» относятся к проекту из адреса:
    // в списке проектов их нет, а у только что открытого проекта не мелькает
    // название прежнего, пока новый грузится
    const pageProjectId = (
        matchPath(Routes.Project, location.pathname) ??
        matchPath(Routes.ProjectAgent, location.pathname)
    )?.params.id;
    const showProject =
        project !== undefined && pageProjectId === project.projectId;
    const showMobileViewSwitcher = isProjectPage && isMobile;

    const onLanguageChange = (lang: unknown) => {
        const next = lang as Language;
        dispatch(controller.onLanguageSelectedRequest(next));
    };

    const onLoginClick = () => {
        dispatch(controller.onAuthButtonClickedRequest('header'));
    };

    return (
        <>
            <div className="labkeeper_header-shell">
                <div className="labkeeper_header">
                    <div className="labkeeper_header__left">
                        {isProjectPage &&
                        !location.pathname.includes('default') ? (
                            <Back />
                        ) : null}
                        <HeaderLogo />
                        {!isMobile ? (
                            <div className="labkeeper_header__language">
                                <Select
                                    options={languageOptions}
                                    onChange={onLanguageChange}
                                    value={language}
                                />
                            </div>
                        ) : null}
                        {/* на телефоне ссылка уезжает в меню: место в шапке нужно названию проекта */}
                        {!isMobile ? <GithubLink /> : null}
                    </div>
                    <div className="labkeeper_header__center">
                        {showProject ? (
                            <ProjectTitle isMobile={isMobile} />
                        ) : null}
                        {showProject && !projectIsReadonly && !isMobile ? (
                            <ShareButton />
                        ) : null}
                    </div>
                    <div className="labkeeper_header__right">
                        {isAuthenticated && !isMobile ? (
                            <div className="header-tokens">
                                <span className="header-tokens__label">
                                    {dictionary.header_menu.tokens}:{' '}
                                    <span className="header-tokens__count">
                                        {tokenBalance}
                                    </span>
                                </span>
                                <button
                                    className="header-tokens__add"
                                    type="button"
                                    onClick={() => {
                                        controller.trackUiEvent(
                                            Events.EVENT_TOKENS_TOPUP_CLICKED,
                                            { source: 'header' }
                                        );
                                        navigate(Routes.Tokens);
                                    }}
                                    aria-label={
                                        dictionary.header_menu.top_up_balance
                                    }
                                >
                                    {/* GH-299: знак шрифта Firefox на macOS ставил ниже центра */}
                                    <PlusIcon
                                        className="header-tokens__add-icon"
                                        aria-hidden
                                    />
                                </button>
                            </div>
                        ) : null}
                        {!isAuthenticated ? (
                            <Button
                                title={dictionary.login}
                                rounded
                                classname="login-button"
                                onPress={onLoginClick}
                                minimize
                                color="inherit"
                            />
                        ) : null}
                        <HeaderMenu />
                    </div>
                </div>
                {showMobileViewSwitcher ? <MobileViewSwitcher /> : null}
            </div>
            <AuthModal />
            <ShareModal />
            <ContactModal />
            <QuotaExceededModal />
            <PrivacyPolicyAcceptanceModal />
            <CrossBorderConsentModal />
        </>
    );
};
