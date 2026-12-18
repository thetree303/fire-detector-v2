import { type ArgumentsHost, type ExceptionFilter, HttpException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
export declare class HttpExceptionFilter implements ExceptionFilter {
    catch(exception: HttpException | QueryFailedError, host: ArgumentsHost): void;
}
