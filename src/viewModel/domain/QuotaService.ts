import { QuotaViolation } from '../../model/rpi';
import {
    Events,
    ObserverService,
} from '../../model/service/ObserverService.ts';
import { QuotaOperation, ViewModelRepository } from '../repository';
import { logBreadcrumb } from '../utils/logBreadcrumb.ts';
import { trackEvent } from '../utils/observerContext.ts';

/**
 * Автосохранение повторяется на каждую правку, и окно всплывало бы после
 * каждой паузы в наборе. Для них окно показывается один раз, пока операция
 * снова не пройдёт
 */
const REPEATING_OPERATIONS: QuotaOperation[] = ['save_program', 'save_file'];

/**
 * GH-322: сервер отказал по квоте и ничего не сохранил. Человеку окно с тем,
 * какая квота превышена, со значением и пределом, и предложением написать в
 * поддержку, чтобы квоту подняли
 */
export class QuotaService {
    private shownUntilSuccess = new Set<QuotaOperation>();

    constructor(
        private repository: ViewModelRepository,
        private observerService: ObserverService
    ) {}

    onQuotaExceeded = (
        operation: QuotaOperation,
        quotas: QuotaViolation[]
    ): void => {
        const kinds = quotas.map((quota) => quota.kind);
        logBreadcrumb('quota', 'exceeded', { operation, kinds }, 'warning');
        trackEvent(
            this.observerService,
            this.repository,
            Events.EVENT_QUOTA_EXCEEDED,
            {
                operation,
                kinds: kinds.join(','),
                ...(quotas.length === 0 ? { unparsed: true } : {}),
            }
        );
        if (this.shownUntilSuccess.has(operation)) {
            return;
        }
        if (REPEATING_OPERATIONS.includes(operation)) {
            this.shownUntilSuccess.add(operation);
        }
        this.repository.settingsViewModelRepository.setQuotaNotice({
            operation,
            quotas,
        });
    };

    /** Операция прошла: следующий отказ снова покажет окно */
    onSucceeded = (operation: QuotaOperation): void => {
        this.shownUntilSuccess.delete(operation);
    };
}
