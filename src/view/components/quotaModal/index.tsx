import { useDispatch, useSelector } from 'react-redux';

import { Modal } from '../modal';
import { Typography } from '../typography';
import { Button } from '../button';
import { colors } from '../../styles/colors';
import {
    useCurrentLanguage,
    useDictionary,
} from '../../store/selectors/translations';
import { AppDispatch, StorageState } from '../../store';
import {
    setContactDraft,
    setQuotaNotice,
    setShowContactModal,
} from '../../store/slices/settings';
import { describeQuota } from '../../../viewModel/utils/quota.ts';
import { controller } from '../../../main.tsx';
import { Events } from '../../../model/service/ObserverService.ts';
import './style.scss';

/**
 * GH-322: сервер отказал по квоте. Окно говорит, что не получилось, какая
 * квота превышена и насколько, и предлагает написать в поддержку: форма
 * связи открывается с готовым письмом
 */
export const QuotaExceededModal = () => {
    const dispatch = useDispatch<AppDispatch>();
    const notice = useSelector(
        (state: StorageState) => state.settings.quotaNotice
    );
    const projectId = useSelector(
        (state: StorageState) => state.project.project?.projectId
    );
    const texts = useSelector(useDictionary).quota_modal;
    const language = useSelector(useCurrentLanguage);

    const close = () => dispatch(setQuotaNotice(null));

    if (!notice) {
        return null;
    }
    const lines = notice.quotas.map((quota) =>
        describeQuota(quota, texts, language)
    );

    const contactSupport = () => {
        controller.trackUiEvent(Events.EVENT_QUOTA_SUPPORT_CLICKED, {
            operation: notice.operation,
            kinds: notice.quotas.map((quota) => quota.kind).join(','),
        });
        dispatch(
            setContactDraft({
                subject: texts.draft_subject,
                body: [
                    texts.draft_intro,
                    ...lines,
                    ...(projectId
                        ? [texts.draft_project.replace('{project}', projectId)]
                        : []),
                ].join('\n'),
            })
        );
        close();
        dispatch(setShowContactModal(true));
    };

    return (
        <Modal showModal onClose={close}>
            <div
                className="quota-modal"
                role="alertdialog"
                aria-label={texts.title}
            >
                <Typography
                    text={texts.title}
                    type="h2"
                    color={colors.gray10}
                />
                <p className="quota-modal__operation">
                    {texts.operations[notice.operation]}
                </p>
                {lines.length ? (
                    <ul className="quota-modal__quotas">
                        {lines.map((line) => (
                            <li key={line}>{line}</li>
                        ))}
                    </ul>
                ) : (
                    <p className="quota-modal__operation">{texts.no_details}</p>
                )}
                <p className="quota-modal__support">{texts.support}</p>
                <div className="quota-modal__actions">
                    <Button
                        classname="quota-modal__button"
                        onPress={contactSupport}
                        title={texts.contact}
                        color="blue"
                        rounded
                        minimize={false}
                    />
                    <Button
                        classname="quota-modal__button"
                        onPress={close}
                        title={texts.close}
                        color="gray"
                        rounded
                        minimize={false}
                    />
                </div>
            </div>
        </Modal>
    );
};
