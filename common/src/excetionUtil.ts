import {ID_NOT_EXIST_EXCEPTION, ResultCode} from "./ResultCode";
import {ResultApiException} from "./CustomException";

/**
 * 检测数据是否存在,并抛出指定异常
 * @param obj 目标
 * @param code 默认异常是ID_NOT_EXIST_EXCEPTION,如果传入null只返回结果不抛异常
 */
export function checkEmptyById<T>(obj: T | null | undefined, code?: ResultCode | null,): asserts obj is T {
    let noEmpty = true;

    if (obj === undefined || obj === null) {
        noEmpty = false;
    } else if (Array.isArray(obj)) {
        noEmpty = obj.length > 0;
    } else if (obj instanceof Map || obj instanceof Set) {
        noEmpty = obj.size > 0;
    }
    checkException(!noEmpty, code ?? ID_NOT_EXIST_EXCEPTION);
}

/**
 * 抛异常
 * @param failed 值,false抛异常
 * @param code 异常
 */
export function checkException(failed: boolean, code: ResultCode | null) {
    if (failed && code !== null) {
        throw new ResultApiException(code);
    }
    return failed;
}