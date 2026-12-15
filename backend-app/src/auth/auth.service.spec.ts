import { UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../users/enums/user-role.enum.js';
import type { FcmToken } from '../users/fcm-token.entity.js';
import type { User } from '../users/user.entity.js';
import { AuthService } from './auth.service.js';
import { getJwtSecret } from './guards/jwt-auth.guard.js';

describe('AuthService', () => {
  let service: AuthService;
  let usersRepo: { findOneBy: ReturnType<typeof vi.fn> };
  let fcmTokensRepo: { upsert: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    usersRepo = { findOneBy: vi.fn() };
    fcmTokensRepo = { upsert: vi.fn(), update: vi.fn() };
    service = new AuthService(
      usersRepo as unknown as Repository<User>,
      fcmTokensRepo as unknown as Repository<FcmToken>,
    );
  });

  it('issues a valid 8h JWT on valid credentials', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    usersRepo.findOneBy.mockResolvedValue({
      userId: '1',
      username: 'admin',
      passwordHash: hash,
      fullName: 'System Administrator',
      role: UserRole.ADMIN,
      isActive: true,
    });

    const result = await service.login('admin', 'secret123');
    expect(result.user).toEqual({
      user_id: 1,
      username: 'admin',
      full_name: 'System Administrator',
      role: UserRole.ADMIN,
    });

    const decoded = jwt.verify(result.token, getJwtSecret()) as { sub: string; role: string };
    expect(decoded.sub).toBe('1');
    expect(decoded.role).toBe(UserRole.ADMIN);
  });

  it('rejects wrong password or inactive account with 401', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    usersRepo.findOneBy.mockResolvedValue({
      userId: '1',
      username: 'admin',
      passwordHash: hash,
      fullName: 'Admin',
      role: UserRole.ADMIN,
      isActive: true,
    });

    await expect(service.login('admin', 'wrong')).rejects.toBeInstanceOf(UnauthorizedException);

    usersRepo.findOneBy.mockResolvedValue(null);
    await expect(service.login('ghost', 'secret123')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('registers (upserts) and revokes FCM tokens for current user', async () => {
    await service.registerFcmToken('1', 'fcm-token-abc', 'Chrome Android');
    expect(fcmTokensRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: '1',
        token: 'fcm-token-abc',
        deviceLabel: 'Chrome Android',
        isActive: true,
      }),
      expect.objectContaining({ conflictPaths: ['token'] }),
    );

    await service.revokeFcmToken('1', 'fcm-token-abc');
    expect(fcmTokensRepo.update).toHaveBeenCalledWith(
      { userId: '1', token: 'fcm-token-abc' },
      expect.objectContaining({ isActive: false }),
    );
  });
});
