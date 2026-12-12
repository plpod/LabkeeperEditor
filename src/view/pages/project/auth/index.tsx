import { Typography } from '../../../components/typography';
import { colors } from '../../../styles/colors.ts';
import { Button } from '../../../components/button';
import { YandexLogoIcon } from '../../../icons';
import { Modal } from '../../../components/modal';
import { useSelector, useDispatch } from 'react-redux';
import { useDictionary } from '../../../store/selectors/translations.ts';
import { Input } from '../../../components/input';
import { useState, ChangeEvent, useMemo, useEffect } from 'react';
import { setCurrentView } from '../../../store/slices/auth';
import { StorageState } from '../../../store';
import { AppDispatch } from '../../../store';
import { AuthCaptcha } from './authCaptcha.tsx';
import { AuthErrorMessage } from './authErrorMessage.tsx';
import { Providers, Secrets, URLS } from '../../../../constants.ts';
import { controller } from '../../../../main.tsx';
import { isValidEmail, isValidPassword, normalizeEmail } from './validation.ts';

/**
 * Капча нужна, только когда задан ключ SmartCaptcha и нет токена обхода.
 * Без ключа сервер капчу тоже не проверяет: вход и регистрация идут без неё
 */
const captchaRequired = (state: StorageState) =>
    !!Secrets.yandexCaptchaSiteKey &&
    state.settings.captchaBypassToken === undefined;

// Компонент спиннера загрузки
const LoadingSpinner = () => (
    <div
        style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(255, 255, 255, 0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
        }}
    >
        <div
            style={{
                width: '40px',
                height: '40px',
                border: '4px solid #f3f3f3',
                borderTop: '4px solid #007bff',
                borderRadius: '50%',
                animation: 'spin 1s linear infinite',
            }}
        />
        <style>
            {`
                @keyframes spin {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
            `}
        </style>
    </div>
);

const LoginView = () => {
    const dispatch = useDispatch<AppDispatch>();

    // State
    const [login, setLogin] = useState('');
    const [password, setPassword] = useState('');
    const [token, setToken] = useState('');
    const [isLoginTouched, setIsLoginTouched] = useState(false);
    const [captchaInstanceKey, setCaptchaInstanceKey] = useState(0);

    // Selectors
    const dictionary = useSelector(useDictionary);
    const loginRequest = useSelector(
        (state: StorageState) => state.auth.loginRequest
    );
    const showCaptcha = useSelector(captchaRequired);
    const loginReason = useSelector(
        (state: StorageState) => state.auth.loginReason
    );

    const errorMessage = useMemo((): string => {
        if (loginRequest === 'bad_credentials') {
            return dictionary.authorization.errors.credentialsError;
        }
        if (loginRequest === 'oauth_error') {
            return dictionary.authorization.errors.oauthError;
        }
        if (loginRequest === 'oauth_no_email') {
            return dictionary.authorization.errors.oauthNoEmail;
        }
        if (loginRequest === 'tooManyRequests') {
            return dictionary.authorization.errors.tooManyRequests;
        }
        if (loginRequest === 'unknownError') {
            return dictionary.authorization.errors.unknownError;
        }
        return '';
    }, [loginRequest, dictionary]);

    const isLoading = loginRequest === 'loading';
    const normalizedLogin = normalizeEmail(login);
    const loginEmailError =
        login && !isValidEmail(login)
            ? dictionary.authorization.errors.invalidEmail
            : '';

    useEffect(() => {
        if (loginRequest === 'bad_credentials' && showCaptcha) {
            // Сброс капчи после неудачного входа; отложенный setState избегает sync flush в effect.
            queueMicrotask(() => {
                setToken('');
                setCaptchaInstanceKey((prev) => prev + 1);
            });
        }
    }, [loginRequest, showCaptcha]);

    return (
        <div
            className="auth-modal"
            style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '40px',
                position: 'relative',
            }}
        >
            <div style={{ textAlign: 'center', marginBottom: '32px' }}>
                <Typography
                    className="auth-header"
                    color={colors.gray10}
                    type="h2"
                    text={dictionary.authorization.title}
                />
            </div>
            {/* GH-224: окно открылось само, без объяснения его закрывали и уходили */}
            {loginReason ? (
                <p className="auth-modal__reason" role="note">
                    {dictionary.authorization.login_reasons[loginReason]}
                </p>
            ) : null}
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '20px',
                }}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (isLoading) {
                            return;
                        }
                        const userName: string =
                            e.currentTarget.elements['username'].value;
                        const password: string =
                            e.currentTarget.elements['password'].value;
                        const captcha: string | undefined =
                            e.currentTarget.elements['captcha']?.value;

                        if (!isValidEmail(userName)) {
                            setIsLoginTouched(true);
                            return;
                        }

                        dispatch(
                            controller.onFormLoginClickedRequest({
                                userName: normalizeEmail(userName),
                                password: password,
                                captcha: captcha,
                            })
                        );
                    }}
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '20px',
                    }}
                >
                    <Input
                        required={true}
                        name={'username'}
                        value={login}
                        onChange={(e: ChangeEvent<HTMLInputElement>) =>
                            setLogin(e.target.value)
                        }
                        onBlur={() => setIsLoginTouched(true)}
                        placeholder={dictionary.authorization.loginInput}
                        type="email"
                        disabled={isLoading}
                        error={
                            isLoginTouched && loginEmailError
                                ? loginEmailError
                                : undefined
                        }
                    />
                    <Input
                        required={true}
                        name={'password'}
                        value={password}
                        onChange={(e: ChangeEvent<HTMLInputElement>) =>
                            setPassword(e.target.value)
                        }
                        placeholder={dictionary.authorization.password}
                        type="password"
                        disabled={isLoading}
                    />
                    {showCaptcha && (
                        <input required hidden value={token} name="captcha" />
                    )}
                    {errorMessage && (
                        <AuthErrorMessage text={errorMessage} centered />
                    )}
                    {showCaptcha && (
                        <AuthCaptcha
                            form="login"
                            resetKey={captchaInstanceKey}
                            onToken={setToken}
                        />
                    )}
                    <Button
                        classname="full-width"
                        title={dictionary.authorization.login}
                        color="blue"
                        disabled={
                            (!token && showCaptcha) ||
                            isLoading ||
                            !isValidEmail(normalizedLogin) ||
                            !password
                        }
                        rounded
                        type="rounded"
                        minimize={false}
                        buttonType="submit"
                    />
                </form>
                <div
                    style={{
                        display: 'flex',
                        gap: '12px',
                        justifyContent: 'center',
                        width: '100%',
                    }}
                >
                    <Button
                        classname="full-width"
                        title={dictionary.authorization.registration}
                        color="blue"
                        rounded
                        type="rounded"
                        minimize={true}
                        disabled={isLoading}
                        onPress={() => {
                            dispatch(
                                controller.onRegistrationButtonClickedRequest()
                            );
                        }}
                    />
                    <Button
                        classname="full-width"
                        title={dictionary.authorization.forgotPassword}
                        color="blue"
                        rounded
                        type="rounded"
                        minimize={true}
                        disabled={isLoading}
                        onPress={() => {
                            dispatch(
                                controller.onForgotPasswordButtonClickedRequest()
                            );
                        }}
                    />
                </div>
                <div
                    style={{
                        width: '100%',
                        height: '1px',
                        backgroundColor: colors.gray40,
                        margin: '16px 0',
                        position: 'relative',
                    }}
                >
                    <div
                        style={{
                            position: 'absolute',
                            top: '50%',
                            left: '50%',
                            transform: 'translate(-50%, -50%)',
                            backgroundColor: '#fff',
                            padding: '0 16px',
                        }}
                    >
                        <Typography
                            color={colors.gray40}
                            type="body"
                            text={dictionary.or}
                        />
                    </div>
                </div>
                <div
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px',
                    }}
                >
                    {Providers?.map((provider) => (
                        <Button
                            key={provider}
                            classname="full-width"
                            title={`${dictionary.authorization.loginVia} ${provider}`}
                            color="blue"
                            rounded
                            type="rounded"
                            titleIcon={
                                provider.toLowerCase() === 'yandex'
                                    ? () => <YandexLogoIcon />
                                    : undefined
                            }
                            minimize={false}
                            disabled={isLoading}
                            onPress={() => {
                                dispatch(controller.onOauthLoginRequest());
                                window.location =
                                    URLS.YandexOidcLogin as unknown as string &
                                        Location;
                            }}
                        />
                    ))}
                </div>
            </div>
            {isLoading && <LoadingSpinner />}
        </div>
    );
};

const EmailView = () => {
    const [email, setEmail] = useState('');
    const [agreementAccepted, setAgreementAccepted] = useState(false);
    const dispatch = useDispatch<AppDispatch>();
    const status = useSelector(
        (state: StorageState) => state.auth.emailRequest
    );
    const isRegistration = useSelector(
        (state: StorageState) => state.auth.isRegistration
    );
    const dictionary = useSelector(useDictionary);
    const [token, setToken] = useState('');
    const [captchaInstanceKey, setCaptchaInstanceKey] = useState(0);
    const [isEmailTouched, setIsEmailTouched] = useState(false);
    const showCaptcha = useSelector(captchaRequired);

    const isLoading = status === 'loading';
    const normalizedEmail = normalizeEmail(email);
    const emailFormatError =
        email && !isValidEmail(email)
            ? dictionary.authorization.errors.invalidEmail
            : '';

    useEffect(() => {
        queueMicrotask(() => {
            setAgreementAccepted(false);
        });
    }, [isRegistration]);

    useEffect(() => {
        if (
            (status === 'userExists' ||
                status === 'userNotFound' ||
                status === 'validationError' ||
                status === 'captchaError' ||
                status === 'unknownError') &&
            showCaptcha
        ) {
            queueMicrotask(() => {
                setToken('');
                setCaptchaInstanceKey((prev) => prev + 1);
            });
        }
    }, [status, showCaptcha]);

    const handleSubmit = async () => {
        if (!email || (isRegistration && !agreementAccepted)) {
            return;
        }
        if (!isValidEmail(email)) {
            setIsEmailTouched(true);
            return;
        }
        dispatch(
            controller.onEmailSendButtonClickedRequest({
                email: normalizedEmail,
                captcha: showCaptcha ? token : undefined,
            })
        );
    };

    const getErrorMessage = () => {
        if (status === 'userExists') {
            return dictionary.authorization.errors.userExists;
        }
        if (status === 'userNotFound') {
            return dictionary.authorization.errors.userNotFound;
        }
        if (status === 'validationError') {
            return dictionary.authorization.errors.invalidEmail;
        }
        if (status === 'captchaError') {
            return dictionary.authorization.errors.captchaError;
        }
        if (status === 'tooManyRequests') {
            return dictionary.authorization.errors.tooManyRequests;
        }
        if (status === 'unknownError') {
            return dictionary.authorization.errors.unknownError;
        }
        return '';
    };

    return (
        <div
            className="auth-modal"
            style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '30px 40px',
                position: 'relative',
            }}
        >
            <Typography
                className="auth-header"
                color={colors.gray10}
                type="h2"
                text={dictionary.authorization.views.email}
            />
            <Typography
                color={colors.gray20}
                type="body"
                text={dictionary.authorization.views.emailSubtitle}
                style={{ marginTop: '16px' }}
            />
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 16,
                    marginTop: 16,
                }}
            >
                <Input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => setIsEmailTouched(true)}
                    placeholder="Email"
                    type="email"
                    disabled={status === 'loading'}
                    error={
                        isEmailTouched && emailFormatError
                            ? emailFormatError
                            : undefined
                    }
                />
                {isRegistration && (
                    <label
                        style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 8,
                            color: colors.gray20,
                            fontSize: 12,
                            lineHeight: '16px',
                        }}
                    >
                        <input
                            type="checkbox"
                            checked={agreementAccepted}
                            onChange={(e) =>
                                setAgreementAccepted(e.target.checked)
                            }
                            disabled={status === 'loading'}
                            style={{ marginTop: 1 }}
                        />
                        <span>
                            {dictionary.authorization.personalDataAgreement}
                            <br />
                            <a href="/privacy">
                                {
                                    dictionary.authorization
                                        .personalDataPolicyLink
                                }
                            </a>{' '}
                            {dictionary.authorization.personalDataAgreementAnd}{' '}
                            <a href="/soglas">
                                {
                                    dictionary.authorization
                                        .personalDataConsentLink
                                }
                            </a>
                        </span>
                    </label>
                )}
                {showCaptcha && (
                    <AuthCaptcha
                        form="email"
                        resetKey={captchaInstanceKey}
                        onToken={setToken}
                    />
                )}
                {getErrorMessage() && (
                    <AuthErrorMessage text={getErrorMessage()} />
                )}
                <Button
                    classname="full-width"
                    title={dictionary.authorization.sendCode}
                    color="blue"
                    rounded
                    type="rounded"
                    minimize={false}
                    onPress={handleSubmit}
                    disabled={
                        status === 'loading' ||
                        (!token && showCaptcha) ||
                        !isValidEmail(normalizedEmail) ||
                        (isRegistration && !agreementAccepted)
                    }
                />
            </div>
            {isLoading && <LoadingSpinner />}
        </div>
    );
};

const CodeView = () => {
    const [code, setCode] = useState('');
    const dispatch = useDispatch<AppDispatch>();
    const status = useSelector(
        (state: StorageState) => state.auth.codeCheckRequest
    );
    const dictionary = useSelector(useDictionary);

    const isLoading = status === 'loading';

    const handleSubmit = async () => {
        if (!code) {
            return;
        }
        dispatch(controller.onSendCodeButtonClickedRequest({ code: code }));
    };

    return (
        <div
            className="auth-modal"
            style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '30px 40px',
                position: 'relative',
            }}
        >
            <Typography
                className="auth-header"
                color={colors.gray10}
                type="h2"
                text={dictionary.authorization.views.code}
            />
            <Typography
                color={colors.gray20}
                type="body"
                text={dictionary.authorization.views.codeSubtitle}
                style={{ marginTop: '16px' }}
            />
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 16,
                    marginTop: 16,
                }}
            >
                <Input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={dictionary.authorization.confirmCode}
                    type="text"
                    disabled={status === 'loading'}
                />
                {status === 'invalid' && (
                    <AuthErrorMessage
                        text={dictionary.authorization.errors.invalidCode}
                    />
                )}
                {status === 'tooManyRequests' && (
                    <AuthErrorMessage
                        text={dictionary.authorization.errors.tooManyRequests}
                    />
                )}
                {status === 'unknownError' && (
                    <AuthErrorMessage
                        text={dictionary.authorization.errors.unknownError}
                    />
                )}
                <Button
                    classname="full-width"
                    title={dictionary.authorization.confirmCode}
                    color="blue"
                    rounded
                    type="rounded"
                    minimize={false}
                    onPress={handleSubmit}
                    disabled={status === 'loading' || code.length === 0}
                />
            </div>
            {isLoading && <LoadingSpinner />}
        </div>
    );
};

const PasswordView = () => {
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [localError, setLocalError] = useState('');
    const dispatch = useDispatch<AppDispatch>();
    const status = useSelector(
        (state: StorageState) => state.auth.passwordSetRequest
    );
    const currentEmail = useSelector(
        (state: StorageState) => state.auth.currentEmail
    );
    const verifiedCode = useSelector(
        (state: StorageState) => state.auth.lastVerifiedCode
    );
    const dictionary = useSelector(useDictionary);

    const isLoading = status === 'loading';

    const handleSubmit = async () => {
        if (!password || !confirmPassword || !currentEmail || !verifiedCode) {
            setLocalError(dictionary.authorization.errors.fillAllFields);
            return;
        }
        if (password !== confirmPassword) {
            setLocalError(dictionary.authorization.errors.passwordsDontMatch);
            return;
        }
        if (!isValidPassword(password)) {
            setLocalError(dictionary.authorization.errors.invalidPassword);
            return;
        }
        setLocalError('');
        dispatch(
            controller.onSendPasswordButtonClickedRequest({
                password,
            })
        );
    };

    const getErrorMessage = () => {
        if (localError) return localError;
        if (status === 'userExists') {
            return dictionary.authorization.errors.userExists;
        }
        if (status === 'userNotFound') {
            return dictionary.authorization.errors.userNotFound;
        }
        if (status === 'validationError') {
            return dictionary.authorization.errors.passwordSetError;
        }
        if (status === 'tooManyRequests') {
            return dictionary.authorization.errors.tooManyRequests;
        }
        if (status === 'unknownError') {
            return dictionary.authorization.errors.unknownError;
        }
        return '';
    };

    return (
        <div
            className="auth-modal"
            style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '30px 40px',
                position: 'relative',
            }}
        >
            <Typography
                className="auth-header"
                color={colors.gray10}
                type="h2"
                text={dictionary.authorization.views.password}
            />
            <Typography
                color={colors.gray20}
                type="body"
                text={dictionary.authorization.views.passwordSubtitle}
                style={{ marginTop: '16px' }}
            />
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 16,
                    marginTop: 16,
                }}
            >
                <Input
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={dictionary.authorization.password}
                    type="password"
                    disabled={status === 'loading'}
                />
                <Input
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={dictionary.authorization.confirmPassword}
                    type="password"
                    disabled={status === 'loading'}
                />
                {getErrorMessage() && (
                    <AuthErrorMessage text={getErrorMessage()} />
                )}
                <Button
                    classname="full-width"
                    title={dictionary.authorization.save}
                    color="blue"
                    rounded
                    type="rounded"
                    minimize={false}
                    onPress={handleSubmit}
                    disabled={status === 'loading'}
                />
            </div>
            {isLoading && <LoadingSpinner />}
        </div>
    );
};

const SuccessView = () => {
    const dictionary = useSelector(useDictionary);
    const dispatch = useDispatch<AppDispatch>();

    return (
        <div
            className="auth-modal"
            style={{
                display: 'flex',
                flexDirection: 'column',
                padding: '30px 40px',
            }}
        >
            <div style={{ textAlign: 'center' }}>
                <Typography
                    className="auth-header"
                    color={colors.gray10}
                    type="h2"
                    text={dictionary.authorization.views.success}
                />
                <Typography
                    color={colors.gray20}
                    type="body"
                    text={dictionary.authorization.views.successSubtitle}
                    style={{ marginTop: '16px' }}
                />
            </div>
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 16,
                    marginTop: 16,
                    alignItems: 'center',
                }}
            >
                <Button
                    classname="full-width"
                    title={dictionary.authorization.continue}
                    color="blue"
                    rounded
                    type="rounded"
                    minimize={false}
                    onPress={() => dispatch(setCurrentView('login'))}
                />
            </div>
        </div>
    );
};

export const AuthModal = () => {
    const currentView = useSelector(
        (state: StorageState) => state.auth.currentView
    );
    const emailRequest = useSelector(
        (state: StorageState) => state.auth.emailRequest
    );
    const dispatch = useDispatch<AppDispatch>();
    const dictionary = useSelector(useDictionary);
    const [closeConfirmationRequested, setCloseConfirmationRequested] =
        useState(false);

    const authProcessStarted =
        (currentView === 'email' && emailRequest !== 'unknown') ||
        currentView === 'code' ||
        currentView === 'password';
    const showCloseConfirmation =
        closeConfirmationRequested && authProcessStarted;

    const closeAuth = (interrupted = false) => {
        setCloseConfirmationRequested(false);
        dispatch(controller.onAuthClosedRequest(interrupted));
    };

    const requestClose = () => {
        if (authProcessStarted) {
            setCloseConfirmationRequested(true);
            return;
        }

        closeAuth();
    };

    const renderView = () => {
        switch (currentView) {
            case 'login':
                return <LoginView />;
            case 'email':
                return <EmailView />;
            case 'code':
                return <CodeView />;
            case 'password':
                return <PasswordView />;
            case 'success':
                return <SuccessView />;
            default:
                return <></>;
        }
    };

    useEffect(() => {
        if (currentView !== 'closed') {
            // YandexRtbFloorAd('R-A-16459386-2');
        }
    }, [currentView]);

    useEffect(() => {
        if (!authProcessStarted && closeConfirmationRequested) {
            queueMicrotask(() => setCloseConfirmationRequested(false));
        }
    }, [authProcessStarted, closeConfirmationRequested]);

    return (
        <>
            <Modal
                showModal={currentView !== 'closed'}
                focusKey={currentView}
                closeable={!showCloseConfirmation}
                onClose={requestClose}
            >
                {renderView()}
            </Modal>
            <Modal
                showModal={showCloseConfirmation}
                onClose={() => setCloseConfirmationRequested(false)}
            >
                <div
                    style={{
                        padding: '30px 40px 40px',
                        display: 'flex',
                        flexDirection: 'column',
                        textAlign: 'center',
                        maxWidth: 420,
                    }}
                >
                    <Typography
                        text={dictionary.authorization.closeConfirmation.title}
                        type="h2"
                        color={colors.gray10}
                    />
                    <Typography
                        text={
                            dictionary.authorization.closeConfirmation
                                .description
                        }
                        type="body"
                        color={colors.gray20}
                        style={{ marginTop: 16 }}
                    />
                    <Button
                        classname="full-width"
                        onPress={() => setCloseConfirmationRequested(false)}
                        title={
                            dictionary.authorization.closeConfirmation.continue
                        }
                        color="blue"
                        rounded
                        minimize={false}
                        style={{ marginTop: 24 }}
                    />
                    <Button
                        classname="full-width"
                        onPress={() => closeAuth(true)}
                        title={
                            dictionary.authorization.closeConfirmation.interrupt
                        }
                        color="gray"
                        rounded
                        minimize={false}
                        style={{ marginTop: 11 }}
                    />
                </div>
            </Modal>
        </>
    );
};
