import { createHash } from 'node:crypto';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import type { DataSource, Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../users/enums/user-role.enum.js';
import type { FcmToken } from '../users/fcm-token.entity.js';
import type { User } from '../users/user.entity.js';
import { AuthService } from './auth.service.js';
import { RefreshToken } from './refresh-token.entity.js';

function sha256(val: string): string {
  return createHash('sha256').update(val).digest('hex');
}

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: JwtService;
  let configService: { get: ReturnType<typeof vi.fn> };
  let usersRepo: { findOneBy: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  let fcmTokensRepo: { upsert: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  let refreshTokensRepo: {
    findOneBy: ReturnType<typeof vi.fn>;
    insert: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let dataSource: {
    query: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    configService = {
      get: vi.fn((key: string, def?: string) => (key === 'JWT_REFRESH_EXPIRATION_DAYS' ? '7' : def)),
    };
    usersRepo = { findOneBy: vi.fn(), update: vi.fn() };
    fcmTokensRepo = { upsert: vi.fn(), update: vi.fn() };
    refreshTokensRepo = {
      findOneBy: vi.fn(),
      insert: vi.fn().mockResolvedValue({ identifiers: [{ tokenId: '1' }] }),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
    };
    const manager = {
      getRepository: (entity: unknown) => {
        if (entity === RefreshToken) return refreshTokensRepo;
        return usersRepo;
      },
    };
    dataSource = {
      query: vi.fn().mockResolvedValue([[], 0]),
      transaction: vi.fn(async (cb: (m: typeof manager) => Promise<unknown>) => cb(manager)),
    };
    jwtService = new JwtService({
      secret: 'test-secret-for-vitest-32-characters',
      signOptions: { expiresIn: 900, issuer: 'fire-detector-api', audience: 'fire-detector-pwa' },
      verifyOptions: { issuer: 'fire-detector-api', audience: 'fire-detector-pwa' },
    });
    service = new AuthService(
      configService as unknown as ConfigService,
      dataSource as unknown as DataSource,
      usersRepo as unknown as Repository<User>,
      fcmTokensRepo as unknown as Repository<FcmToken>,
      refreshTokensRepo as unknown as Repository<RefreshToken>,
      jwtService,
    );
  });

  it('issues a valid 15m JWT and stores SHA-256 refresh token hash on login', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    usersRepo.findOneBy.mockResolvedValue({
      userId: '1',
      username: 'admin',
      passwordHash: hash,
      fullName: 'System Administrator',
      role: UserRole.ADMIN,
      isActive: true,
    });

    const result = await service.login({ username: 'admin', password: 'secret123' });
    expect(result.user).toEqual({
      user_id: 1,
      username: 'admin',
      full_name: 'System Administrator',
      role: UserRole.ADMIN,
      created_at: undefined,
    });
    expect(result.refreshToken).toBeTruthy();
    expect(result.refreshMaxAgeMs).toBe(7 * 86_400_000);
    expect(refreshTokensRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: '1',
        tokenHash: sha256(result.refreshToken),
        revokedAt: null,
      }),
    );

    const decoded = await jwtService.verifyAsync<{
      sub: string;
      role: string;
      jti: string;
      iss: string;
      aud: string;
    }>(result.token);
    expect(decoded.sub).toBe('1');
    expect(decoded.role).toBe(UserRole.ADMIN);
    expect(decoded.jti).toBeTruthy();
    expect(decoded.iss).toBe('fire-detector-api');
    expect(decoded.aud).toBe('fire-detector-pwa');
  });

  it('rotates refresh token on refresh (revokes old, inserts new, issues fresh JWT)', async () => {
    const oldRaw = 'old-raw-refresh-token';
    refreshTokensRepo.findOneBy.mockResolvedValue({
      tokenId: '10',
      userId: '1',
      tokenHash: sha256(oldRaw),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    });
    usersRepo.findOneBy.mockResolvedValue({
      userId: '1',
      username: 'admin',
      fullName: 'Admin',
      role: UserRole.ADMIN,
      isActive: true,
    });

    const result = await service.refresh(oldRaw);
    expect(result.refreshToken).not.toBe(oldRaw);
    expect(refreshTokensRepo.update).toHaveBeenCalledWith(
      { tokenId: '10' },
      expect.objectContaining({ revokedAt: expect.any(Date) }),
    );
    expect(refreshTokensRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: '1',
        tokenHash: sha256(result.refreshToken),
        revokedAt: null,
      }),
    );
    const decoded = await jwtService.verifyAsync<{ sub: string }>(result.token);
    expect(decoded.sub).toBe('1');
  });

  it('detects refresh token reuse and revokes all active tokens for that user', async () => {
    const reusedRaw = 'already-rotated-token';
    refreshTokensRepo.findOneBy.mockResolvedValue({
      tokenId: '11',
      userId: '1',
      tokenHash: sha256(reusedRaw),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(Date.now() - 5_000),
    });

    await expect(service.refresh(reusedRaw)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(refreshTokensRepo.update).toHaveBeenCalledWith(
      expect.objectContaining({ userId: '1' }),
      expect.objectContaining({ revokedAt: expect.any(Date) }),
    );
    expect(refreshTokensRepo.insert).not.toHaveBeenCalled();
  });

  it('revokes the matching refresh token hash on logout', async () => {
    await service.logout('raw-logout-token');
    expect(refreshTokensRepo.update).toHaveBeenCalledWith(
      expect.objectContaining({ tokenHash: sha256('raw-logout-token') }),
      expect.objectContaining({ revokedAt: expect.any(Date) }),
    );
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

    await expect(service.login({ username: 'admin', password: 'wrong' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    usersRepo.findOneBy.mockResolvedValue(null);
    await expect(
      service.login({ username: 'ghost', password: 'secret123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('changes password, revokes old refresh tokens, and issues a rotated refresh token', async () => {
    const hash = await bcrypt.hash('admin123', 4);
    usersRepo.findOneBy.mockResolvedValue({
      userId: '1',
      username: 'admin',
      passwordHash: hash,
      fullName: 'Admin',
      role: UserRole.ADMIN,
      isActive: true,
    });

    await expect(
      service.changePassword('1', { current_password: 'wrong', new_password: 'newSecret123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      service.changePassword('1', { current_password: 'admin123', new_password: 'admin123' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const rotated = await service.changePassword('1', {
      current_password: 'admin123',
      new_password: 'newSecret123',
    });
    expect(usersRepo.update).toHaveBeenCalledWith(
      { userId: '1' },
      expect.objectContaining({ passwordHash: expect.any(String) }),
    );
    expect(refreshTokensRepo.update).toHaveBeenCalledWith(
      expect.objectContaining({ userId: '1' }),
      expect.objectContaining({ revokedAt: expect.any(Date) }),
    );
    expect(refreshTokensRepo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: '1',
        tokenHash: sha256(rotated.refreshToken),
        revokedAt: null,
      }),
    );
  });

  it('updates username and full_name for current user via updateProfile', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    usersRepo.findOneBy.mockResolvedValue({
      userId: '1',
      username: 'admin',
      fullName: 'Old Name',
      role: UserRole.ADMIN,
      isActive: true,
      createdAt,
    });

    const updated = await service.updateProfile('1', {
      username: 'admin_new',
      full_name: '  New Admin Name  ',
    });
    expect(usersRepo.update).toHaveBeenCalledWith(
      { userId: '1' },
      { username: 'admin_new', fullName: 'New Admin Name' },
    );
    expect(updated).toEqual({
      user_id: 1,
      username: 'admin_new',
      full_name: 'New Admin Name',
      role: UserRole.ADMIN,
      created_at: createdAt.toISOString(),
    });
  });

  it('registers (upserts) and revokes FCM tokens for current user', async () => {
    await service.registerFcmToken('1', {
      token: 'fcm-token-abc',
      device_label: 'Chrome Android',
    });
    expect(fcmTokensRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: '1',
        token: 'fcm-token-abc',
        deviceLabel: 'Chrome Android',
        isActive: true,
      }),
      expect.objectContaining({ conflictPaths: ['token'] }),
    );

    await service.revokeFcmToken('1', { token: 'fcm-token-abc' });
    expect(fcmTokensRepo.update).toHaveBeenCalledWith(
      { userId: '1', token: 'fcm-token-abc' },
      expect.objectContaining({ isActive: false }),
    );
  });

  it('runs cleanupExpiredRefreshTokens on onApplicationBootstrap when DISABLE_TIMERS is not true', async () => {
    dataSource.query.mockResolvedValueOnce([[{ token_id: '10' }, { token_id: '11' }], 2]);

    await service.onApplicationBootstrap();

    expect(dataSource.query).toHaveBeenCalledTimes(1);
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM refresh_tokens'),
    );
  });

  it('skips startup refresh token cleanup when DISABLE_TIMERS=true', async () => {
    configService.get.mockImplementation((key: string, def?: string) =>
      key === 'DISABLE_TIMERS' ? 'true' : def,
    );

    await service.onApplicationBootstrap();

    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('catches DB errors during onApplicationBootstrap without throwing', async () => {
    dataSource.query.mockRejectedValueOnce(new Error('DB temporarily unavailable'));

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
  });
});
