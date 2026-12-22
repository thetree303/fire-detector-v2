import { ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { DataSource, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { ListUsersQueryDto } from './dto/list-users-query.dto.js';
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

  it('transforms is_active boolean query strings properly in ListUsersQueryDto', async () => {
    const falseDto = plainToInstance(ListUsersQueryDto, { is_active: 'false' });
    expect(falseDto.is_active).toBe(false);
    expect(await validate(falseDto)).toHaveLength(0);

    const trueDto = plainToInstance(ListUsersQueryDto, { is_active: 'true' });
    expect(trueDto.is_active).toBe(true);
    expect(await validate(trueDto)).toHaveLength(0);

    const invalidDto = plainToInstance(ListUsersQueryDto, { is_active: 'invalid' });
    expect((await validate(invalidDto)).length).toBeGreaterThan(0);
  });

  it('lists paginated users with filters', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const qb = {
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getManyAndCount: vi.fn().mockResolvedValue([
        [
          {
            userId: '2',
            username: 'operator01',
            fullName: 'Operator One',
            role: UserRole.OPERATOR,
            isActive: false,
            createdAt,
          },
        ],
        1,
      ]),
    };

    const service = new UsersService(
      {} as DataSource,
      { createQueryBuilder: vi.fn().mockReturnValue(qb) } as unknown as Repository<User>,
    );

    const res = await service.listUsers({
      search: ' oper ',
      role: UserRole.OPERATOR,
      is_active: false,
      page: 1,
      page_size: 10,
    });

    expect(qb.andWhere).toHaveBeenCalledWith('(u.username ILIKE :q OR u.fullName ILIKE :q)', {
      q: '%oper%',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('u.role = :role', { role: UserRole.OPERATOR });
    expect(qb.andWhere).toHaveBeenCalledWith('u.isActive = :isActive', { isActive: false });
    expect(res.total).toBe(1);
    expect(res.page).toBe(1);
    expect(res.page_size).toBe(10);
    expect(res.items[0].username).toBe('operator01');
  });
});
