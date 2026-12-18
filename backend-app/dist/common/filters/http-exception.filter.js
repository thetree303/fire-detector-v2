var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Catch, HttpException, HttpStatus, } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
const STATUS_CODE_MAP = {
    [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
    [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
    [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
    [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
    [HttpStatus.CONFLICT]: 'CONFLICT',
    [HttpStatus.UNPROCESSABLE_ENTITY]: 'VALIDATION_ERROR',
    [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};
let HttpExceptionFilter = class HttpExceptionFilter {
    catch(exception, host) {
        const res = host.switchToHttp().getResponse();
        if (exception instanceof QueryFailedError) {
            const pgCode = exception.driverError?.code;
            if (pgCode === '23505') {
                res.status(HttpStatus.CONFLICT).json({
                    error: { code: 'CONFLICT', message: 'Resource already exists' },
                });
                return;
            }
            res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
                error: { code: 'DATABASE_ERROR', message: 'Database query failed' },
            });
            return;
        }
        const status = exception.getStatus();
        const raw = exception.getResponse();
        if (typeof raw === 'object' && raw !== null && 'error' in raw) {
            const inner = raw.error;
            if (typeof inner === 'object' && inner !== null && 'code' in inner && 'message' in inner) {
                res.status(status).json(raw);
                return;
            }
        }
        let code = STATUS_CODE_MAP[status] ?? 'INTERNAL_ERROR';
        let message = exception.message;
        if (typeof raw === 'string') {
            message = raw;
        }
        else if (typeof raw === 'object' && raw !== null) {
            const body = raw;
            if (typeof body.code === 'string') {
                code = body.code;
            }
            if (Array.isArray(body.message)) {
                code = 'VALIDATION_ERROR';
                message = body.message.join('; ');
            }
            else if (typeof body.message === 'string') {
                message = body.message;
            }
        }
        res.status(status).json({
            error: { code, message },
        });
    }
};
HttpExceptionFilter = __decorate([
    Catch(HttpException, QueryFailedError)
], HttpExceptionFilter);
export { HttpExceptionFilter };
//# sourceMappingURL=http-exception.filter.js.map