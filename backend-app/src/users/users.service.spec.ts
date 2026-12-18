import { ConflictException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { UserRole } from './enums/user-role.enum.js';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  it('blocks deactivating or demoting the last active ADMIN account', async () => {
    const repo = {
      findOneBy: vi.fn().mockResolvedValue({
        userId: '1',
        username: 'admin',
        fullName: 'Admin',
        role: UserRole.ADMIN,
        isActive: true,
        createdAt: new Date(),
      }),
      countBy: vi.fn().mockResolvedValue(1),
      update: vi.fn(),
    };

    const dataSource = {
      transaction: vi.fn(async (cb: (m: { getRepository: () => typeof repo }) => Promise<unknown>) =>
        cb({ getRepository: () => repo }),
      ),
    };

    const service = new UsersService(
      dataSource as unknown as DataSource,
      repo as unknown as Repository<User>,
    );

    await expect(service.updateUser('1', { is_active: false })).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.updateUser('1', { role: UserRole.OPERATOR })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(repo.update).not.toHaveBeenCalled();
  });
});
