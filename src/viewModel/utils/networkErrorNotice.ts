import { RequestResult, Rpi } from '../../model/rpi';
import { ViewModelRepository } from '../repository';
import { unlessLeavingPage } from './unlessLeavingPage.ts';

/** Одно сообщение на экране, сколько бы запросов ни оборвалось подряд */
export const NETWORK_ERROR_TOAST_ID = 'network-error';

const isNetworkFailure = (answer: unknown): boolean =>
    (answer as Partial<RequestResult> | undefined)?.isNetworkError === true;

/**
 * GH-337: фоновый опрос, которого человек не просил. Без связи он
 * повторяется сам, и сообщение о сети всплывало бы раз за разом
 */
const SILENT_METHODS = new Set<string | symbol>(['getAgentStatusRequest']);

/**
 * GH-326: ответа сервера нет вовсе, и это одна причина для любого запроса.
 * Сервисы получают Rpi, который о такой ошибке говорит общим сообщением.
 * Свой текст к ней сервис добавляет, только если ему есть что сказать сверх
 * этого, например что архив не загрузился
 */
export const withNetworkErrorNotice = (
    rpi: Rpi,
    repository: ViewModelRepository
): Rpi =>
    new Proxy(rpi, {
        get(target, property) {
            const value = Reflect.get(target, property);
            if (typeof value !== 'function') {
                return value;
            }
            return (...args: unknown[]) => {
                const result: unknown = value.apply(target, args);
                if (!(result instanceof Promise)) {
                    return result;
                }
                return result.then((answer: unknown) => {
                    if (
                        isNetworkFailure(answer) &&
                        !SILENT_METHODS.has(property)
                    ) {
                        unlessLeavingPage(() =>
                            repository.toast(
                                repository.dictionary.filemanager.errors
                                    .noNetwork,
                                'error',
                                { id: NETWORK_ERROR_TOAST_ID }
                            )
                        );
                    }
                    return answer;
                });
            };
        },
    });
