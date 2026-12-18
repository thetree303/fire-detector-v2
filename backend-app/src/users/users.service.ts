import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import { UserRole } from './enums/user-role.enum.js';
import { User } from './user.entity.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
  ) {}

  /** HÀM 1: Liệt kê toàn bộ tài khoản người dùng */
  async listUsers() {
    const users = await this.usersRepo.find({ order: { userId: 'ASC' } });
    return {
      items: users.map((u) => this.serializeUser(u)),
    };
  }

  /** HÀM 2: Tạo tài khoản mới (băm mật khẩu bằng bcrypt) */
  async createUser(dto: CreateUserDto) {
    const username = dto.username.trim();
    const passwordHash = await bcrypt.hash(dto.password, 10);

    try {
      const inserted = await this.usersRepo.insert({
        username,
        passwordHash,
        fullName: dto.full_name.trim(),
        role: dto.role,
        isActive: true,
      });
      const userId = String(inserted.identifiers[0]?.userId ?? '');
      const created = await this.usersRepo.findOneByOrFail({ userId });
      return this.serializeUser(created);
    } catch (err) {
      const pgCode =
        err instanceof QueryFailedError
          ? (err.driverError as { code?: string } | undefined)?.code
          : undefined;
      if (pgCode === '23505') {
        throw new ConflictException({
          code: 'USERNAME_EXISTS',
          message: `Username "${username}" already exists`,
        });
      }
      throw err;
    }
  }

  /** HÀM 3: Cập nhật thông tin tài khoản (chặn khóa hoặc hạ quyền ADMIN hoạt động cuối cùng) */
  async updateUser(rawUserId: string, dto: UpdateUserDto) {
    if (!/^\d+$/.test(rawUserId)) {
      throw new BadRequestException({
        code: 'INVALID_ID',
        message: 'user_id must be a positive integer',
      });
    }

    const updates: Partial<Pick<User, 'fullName' | 'passwordHash' | 'role' | 'isActive'>> = {};
    if (dto.full_name !== undefined) updates.fullName = dto.full_name.trim();
    if (dto.password !== undefined) updates.passwordHash = await bcrypt.hash(dto.password, 10);
    if (dto.role !== undefined) updates.role = dto.role;
    if (dto.is_active !== undefined) updates.isActive = dto.is_active;

    const updated = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(User);
      const existing = await repo.findOneBy({ userId: rawUserId });
      if (!existing) {
        throw new NotFoundException({
          code: 'USER_NOT_FOUND',
          message: `User #${rawUserId} not found`,
        });
      }

      // Kiểm tra an toàn: không cho phép vô hiệu hóa hoặc hạ quyền ADMIN duy nhất còn lại
      const nextRole = updates.role ?? existing.role;
      const nextActive = updates.isActive ?? existing.isActive;
      const removingAdminPower =
        existing.role === UserRole.ADMIN &&
        existing.isActive &&
        (nextRole !== UserRole.ADMIN || !nextActive);

      if (removingAdminPower) {
        const activeAdmins = await repo.countBy({ role: UserRole.ADMIN, isActive: true });
        if (activeAdmins <= 1) {
          throw new ConflictException({
            code: 'LAST_ADMIN_PROTECTED',
            message: 'Cannot demote or deactivate the last active ADMIN account',
          });
        }
      }

      if (Object.keys(updates).length > 0) {
        await repo.update({ userId: rawUserId }, updates);
      }

      return repo.findOneByOrFail({ userId: rawUserId });
    });

    return this.serializeUser(updated);
  }

  private serializeUser(u: User) {
    return {
      user_id: Number(u.userId),
      username: u.username,
      full_name: u.fullName,
      role: u.role,
      is_active: u.isActive,
      created_at: u.createdAt.toISOString(),
    };
  }
}
