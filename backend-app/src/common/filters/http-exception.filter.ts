import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { QueryFailedError } from 'typeorm';

const STATUS_CODE_MAP: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'VALIDATION_ERROR',
  [HttpStatus.TOO_MANY_REQUESTS]: 'TOO_MANY_REQUESTS',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

/**
 * Filter toàn cục: chuẩn hóa mọi lỗi HTTP và lỗi trùng khóa DB (PostgreSQL 23505)
 * về đúng format JSON chuẩn của dự án: { "error": { "code": "...", "message": "..." } }.
 */
@Catch(HttpException, QueryFailedError)
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException | QueryFailedError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    // Lỗi trùng khóa duy nhất từ PostgreSQL (unique_violation = 23505)
    if (exception instanceof QueryFailedError) {
      const pgCode = (exception.driverError as { code?: string } | undefined)?.code;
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

    // Nếu đã có sẵn dạng { error: { code, message } } thì giữ nguyên
    if (typeof raw === 'object' && raw !== null && 'error' in raw) {
      const inner = (raw as { error: unknown }).error;
      if (typeof inner === 'object' && inner !== null && 'code' in inner && 'message' in inner) {
        res.status(status).json(raw);
        return;
      }
    }

    let code = STATUS_CODE_MAP[status] ?? 'INTERNAL_ERROR';
    let message = exception.message;

    if (typeof raw === 'string') {
      message = raw;
    } else if (typeof raw === 'object' && raw !== null) {
      const body = raw as { code?: string; message?: string | string[] };
      if (typeof body.code === 'string') {
        code = body.code;
      }
      if (Array.isArray(body.message)) {
        code = 'VALIDATION_ERROR';
        message = body.message.join('; ');
      } else if (typeof body.message === 'string') {
        message = body.message;
      }
    }

    res.status(status).json({
      error: { code, message },
    });
  }
}
