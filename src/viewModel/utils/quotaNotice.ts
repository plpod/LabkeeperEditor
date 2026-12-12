import { RequestResult, Rpi } from '../../model/rpi';
import { QuotaOperation } from '../repository';
import { QuotaService } from '../domain/QuotaService.ts';
import { quotaExceededIn } from './quota.ts';

/** GH-322: запросы, которые сервер может отклонить кодом 422, и что человек делал */
const QUOTA_OPERATIONS: Partial<Record<keyof Rpi, QuotaOperation>> = {
    saveProgramRequest: 'save_program',
    // и загрузка, и сохранение текстового файла
    uploadFileRequest: 'save_file',
    createProjectRequest: 'create_project',
    getDefaultProjectRequest: 'create_project',
    cloneProjectRequest: 'clone_project',
    importProjectRequest: 'import_project',
    deleteHunkRequest: 'revert_change',
};

/**
 * GH-322: отказ по квоте одинаков для любой операции, поэтому окно о нём
 * открывает обёртка над Rpi, а не каждый сервис. Сервисы видят 422 как
 * обычный отказ и не добавляют к окну своё общее сообщение
 */
export const withQuotaNotice = (rpi: Rpi, quotaService: QuotaService): Rpi =>
    new Proxy(rpi, {
        get(target, property) {
            const value = Reflect.get(target, property);
            const operation = QUOTA_OPERATIONS[property as keyof Rpi];
            if (typeof value !== 'function' || !operation) {
                return value;
            }
            return (...args: unknown[]) => {
                const result: Promise<RequestResult<unknown>> = value.apply(
                    target,
                    args
                );
                return result.then((answer) => {
                    const quotas = quotaExceededIn(answer);
                    if (quotas) {
                        quotaService.onQuotaExceeded(operation, quotas);
                    } else if (answer.isOk) {
                        quotaService.onSucceeded(operation);
                    }
                    return answer;
                });
            };
        },
    });
