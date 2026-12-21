import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { QueryFailedError, Repository } from 'typeorm';
import { FcmToken } from '../users/fcm-token.entity.js';
import { User } from '../users/user.entity.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type {
  RegisterFcmTokenDto,
  RevokeFcmTokenDto,
} from './dto/fcm-token.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';
import type { JwtPayload } from './interfaces/jwt-payload.interface.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(FcmToken)
    private readonly fcmTokensRepo: Repository<FcmToken>,
    private readonly jwtService: JwtService,
  ) {}

  /** HÀM 1: Đăng nhập - kiểm tra tài khoản, mật khẩu và cấp JWT (có jti, iss, aud) */
  async login(dto: LoginDto) {
    const user = await this.usersRepo.findOneBy({
      username: dto.username.trim(),
    });
    const passwordValid = user
      ? await bcrypt.compare(dto.password, user.passwordHash)
      : false;

    if (!user || !user.isActive || !passwordValid) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid username or password',
      });
    }

    const payload: JwtPayload = {
      sub: user.userId,
      username: user.username,
      role: user.role,
    };

    const token = await this.jwtService.signAsync(payload, {
      jwtid: randomUUID(),
    });

    return {
      token,
      user: {
        user_id: Number(user.userId),
        username: user.username,
        full_name: user.fullName,
        role: user.role,
      },
    };
  }

  /** HÀM 2: Lấy thông tin người dùng hiện tại từ JWT */
  async getMe(userId: string) {
    const user = await this.usersRepo.findOneBy({ userId });
    if (!user || !user.isActive) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Authenticated user not found or inactive',
      });
    }

    return {
      user_id: Number(user.userId),
      username: user.username,
      full_name: user.fullName,
      role: user.role,
      created_at: user.createdAt ? user.createdAt.toISOString() : undefined,
    };
  }

  /** HÀM 2B: Cập nhật hồ sơ bản thân (cho phép đổi username và full_name) */
  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.usersRepo.findOneBy({ userId });
    if (!user || !user.isActive) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Authenticated user not found or inactive',
      });
    }

    const updates: Partial<Pick<User, 'username' | 'fullName'>> = {};
    if (dto.username !== undefined) {
      updates.username = dto.username.trim();
    }
    if (dto.full_name !== undefined) {
      const fullName = dto.full_name.trim();
      if (!fullName) {
        throw new BadRequestException({
          code: 'INVALID_FULL_NAME',
          message: 'full_name must not be blank',
        });
      }
      updates.fullName = fullName;
    }

    if (Object.keys(updates).length > 0) {
      try {
        await this.usersRepo.update({ userId }, updates);
      } catch (err) {
        const pgCode =
          err instanceof QueryFailedError
            ? (err.driverError as { code?: string } | undefined)?.code
            : undefined;
        if (pgCode === '23505') {
          throw new ConflictException({
            code: 'USERNAME_EXISTS',
            message: `Username "${updates.username ?? ''}" already exists`,
          });
        }
        throw err;
      }
    }

    return {
      user_id: Number(user.userId),
      username: updates.username ?? user.username,
      full_name: updates.fullName ?? user.fullName,
      role: user.role,
      created_at: user.createdAt ? user.createdAt.toISOString() : undefined,
    };
  }

  /** HÀM 3: Đổi mật khẩu của tài khoản đang đăng nhập (khắc phục mật khẩu mặc định OWASP I1/I9) */
  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.usersRepo.findOneBy({ userId });
    if (!user || !user.isActive) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Authenticated user not found or inactive',
      });
    }

    const currentValid = await bcrypt.compare(
      dto.current_password,
      user.passwordHash,
    );
    if (!currentValid) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Current password is incorrect',
      });
    }

    if (dto.new_password === dto.current_password) {
      throw new BadRequestException({
        code: 'SAME_PASSWORD',
        message: 'New password must differ from current password',
      });
    }

    const passwordHash = await bcrypt.hash(dto.new_password, 10);
    await this.usersRepo.update({ userId }, { passwordHash });
  }

  /** HÀM 4: Đăng ký / cập nhật FCM token khi người dùng mở PWA */
  async registerFcmToken(
    userId: string,
    dto: RegisterFcmTokenDto,
  ): Promise<void> {
    const label = dto.device_label?.trim() || null;

    await this.fcmTokensRepo.upsert(
      {
        userId,
        token: dto.token.trim(),
        deviceLabel: label,
        isActive: true,
        updatedAt: new Date(),
      },
      { conflictPaths: ['token'], skipUpdateIfNoValuesChanged: false },
    );
  }

  /** HÀM 5: Vô hiệu hóa FCM token khi người dùng đăng xuất để ngừng nhận thông báo */
  async revokeFcmToken(userId: string, dto: RevokeFcmTokenDto): Promise<void> {
    await this.fcmTokensRepo.update(
      { userId, token: dto.token.trim() },
      { isActive: false, updatedAt: new Date() },
    );
  }
}
