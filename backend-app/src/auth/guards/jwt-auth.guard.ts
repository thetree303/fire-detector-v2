import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import type { AuthenticatedUser, JwtPayload } from '../interfaces/jwt-payload.interface.js';

export function getJwtSecret(): string {
  return process.env.JWT_SECRET || 'dev-change-this-jwt-secret-min-32-chars-2026';
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        error: { code: 'UNAUTHORIZED', message: 'Missing or invalid Authorization header' },
      });
    }

    const token = authHeader.slice(7).trim();
    try {
      const decoded = jwt.verify(token, getJwtSecret()) as JwtPayload;
      if (!decoded?.sub || !decoded?.username || !decoded?.role) {
        throw new Error('Invalid token payload');
      }
      req.user = {
        userId: String(decoded.sub),
        username: decoded.username,
        role: decoded.role,
      };
      return true;
    } catch {
      throw new UnauthorizedException({
        error: { code: 'UNAUTHORIZED', message: 'Invalid or expired access token' },
      });
    }
  }
}
