export const BUILD_INFO = __BUILD_INFO__ as unknown as BuildInfo;

export interface BuildInfo {
    major: string;
    minor: string;
}

const version = `v${BUILD_INFO.major}`;
const uri = '';

export const URLS = {
    compile: `${uri}/api/${version}/public/compile`,
    compilePdf: `${uri}/api/${version}/public/compile/pdf`,
    compileProject: `${uri}/api/${version}/public/project/{id}/compile`,
    compileProjectPdf: `${uri}/api/${version}/public/project/{id}/compile/pdf`,
    navigationDocToPdf: `${uri}/api/${version}/public/project/{id}/navigation/pdf`,
    navigationPdfToDoc: `${uri}/api/${version}/public/project/{id}/navigation/doc`,
    hunkMarks: `${uri}/api/${version}/public/project/{id}/navigation/hunks`,
    getAllProjects: `${uri}/api/${version}/public/project/all`,
    getDefaultProject: `${uri}/api/${version}/public/project/default`,
    blogExampleProgram: `${uri}/api/${version}/public/blog/{slug}/program`,
    createProject: `${uri}/api/${version}/public/project/create`,
    cloneProject: `${uri}/api/${version}/public/project/{id}/clone`,
    importProject: `${uri}/api/${version}/public/project/import`,
    listTemplates: `${uri}/api/${version}/public/templates`,
    deleteProject: `${uri}/api/${version}/public/project/{id}/delete`,
    exportProject: `${uri}/api/${version}/public/project/{id}/export`,
    exportProjectTex: `${uri}/api/${version}/public/project/{id}/export/tex`,
    getProject: `${uri}/api/${version}/public/project/{id}/get`,
    setProgram: `${uri}/api/${version}/public/project/{id}/program`,
    setTitle: `${uri}/api/${version}/public/project/{id}/title`,
    setVisibility: `${uri}/api/${version}/public/project/{id}/visibility`,
    setType: `${uri}/api/${version}/public/project/{id}/type`,
    setTags: `${uri}/api/${version}/public/project/{id}/tags`,
    listHunks: `${uri}/api/${version}/public/project/{id}/hunk`,
    deleteHunk: `${uri}/api/${version}/public/project/{id}/hunk/{hunkId}`,
    agentHistory: `${uri}/api/${version}/public/project/{id}/history`,
    agentHistoryEntry: `${uri}/api/${version}/public/project/{id}/history/{entryId}`,
    agentStatus: `${uri}/api/${version}/public/project/{id}/agent/status`,

    filesGetList: `${uri}/api/${version}/public/project/{id}/file/list`,
    uploadFile: `${uri}/api/${version}/public/project/{id}/file/upload`,
    renameFile: `${uri}/api/${version}/public/project/{id}/file/rename`,
    deleteFile: `${uri}/api/${version}/public/project/{id}/file/delete`,
    renameFolder: `${uri}/api/${version}/public/project/{id}/file/folder/rename`,
    deleteFolder: `${uri}/api/${version}/public/project/{id}/file/folder/delete`,

    UserInfo: `${uri}/api/${version}/public/user-info`,
    PrivacyPolicyAcceptance: `${uri}/api/${version}/public/privacy-policy/accept`,
    CrossBorderDataTransferPolicyAcceptance: `${uri}/api/${version}/public/cross-border-data-transfer-policy/accept`,
    S3File: `https://files.labkeeper.io/`,
    Email: `${uri}/api/${version}/public/email`,
    Code: `${uri}/api/${version}/public/code`,
    Password: `${uri}/api/${version}/public/password`,
    Contact: `${uri}/api/${version}/public/contact`,
    billingPricing: `${uri}/api/${version}/public/billing/pricing`,
    speechRecognize: `${uri}/api/${version}/public/speech/recognize`,
    billingPurchases: `${uri}/api/${version}/public/billing/purchases`,

    FormLogin: `${uri}/api/${version}/sec/formlogin`,
    OauthCode: `${uri}/api/${version}/sec/login/oauth2/code`,
    YandexOidcLogin: `${uri}/api/${version}/sec/oauth2/authorization/yandex`,
    Logout: `/api/${version}/sec/logout`,
};

export const WS_URLS = {
    projectAgent: `/api/${version}/ws/project/{id}`,
    unauthorizedAgent: `/api/${version}/ws/prompt`,
};

/**
 * Все URL в проекте относительные, куки сессии ездят за счёт общего origin.
 * Конструктору WebSocket этого мало, ему нужна явная схема.
 */
export const wsUrl = (path: string): string =>
    `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${path}`;

type SecretsShape = {
    yandexCaptchaSiteKey: string;
    sentryDsn: string;
    yandexMetrikaKey: string;
    openpanelClientId: string;
    openpanelApiUrl: string;
};

declare global {
    interface Window {
        __SECRETS__?: Partial<SecretsShape>;
        ym?: (counter: string, method: string, value: string) => void;
    }
}

const DEFAULT_SECRETS: SecretsShape = {
    yandexCaptchaSiteKey: '',
    sentryDsn: '',
    yandexMetrikaKey: '',
    openpanelClientId: '',
    openpanelApiUrl: '',
};

export const Secrets: SecretsShape = {
    ...DEFAULT_SECRETS,
    ...(typeof window !== 'undefined' && window.__SECRETS__
        ? window.__SECRETS__
        : {}),
};

export const Providers = ['yandex'];
