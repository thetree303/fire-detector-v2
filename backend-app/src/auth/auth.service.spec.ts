import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import type { Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../users/enums/user-role.enum.js';
import type { FcmToken } from '../users/fcm-token.entity.js';
import type { User } from '../users/user.entity.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: JwtService;
  let usersRepo: { findOneBy: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  let fcmTokensRepo: { upsert: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    usersRepo = { findOneBy: vi.fn(), update: vi.fn() };
    fcmTokensRepo = { upsert: vi.fn(), update: vi.fn() };
    jwtService = new JwtService({
      secret: 'test-secret-for-vitest-32-characters',
      signOptions: { expiresIn: 3600, issuer: 'fire-detector-api', audience: 'fire-detector-pwa' },
      verifyOptions: { issuer: 'fire-detector-api', audience: 'fire-detector-pwa' },
    });
    service = new AuthService(
      usersRepo as unknown as Repository<User>,
      fcmTokensRepo as unknown as Repository<FcmToken>,
      jwtService,
    );
  });

  it('issues a valid 1h JWT with jti, iss, and aud on valid credentials', async () => {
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
    });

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

  it('changes password only when current_password matches and differs from new_password', async () => {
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

    await service.changePassword('1', {
      current_password: 'admin123',
      new_password: 'newSecret123',
    });
    expect(usersRepo.update).toHaveBeenCalledWith(
      { userId: '1' },
      expect.objectContaining({ passwordHash: expect.any(String) }),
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
});
