import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { DataSource, IsNull, QueryFailedError, Repository } from 'typeorm';
import { extractReturningRows } from '../common/utils/pg-returning.util.js';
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
import { RefreshToken } from './refresh-token.entity.js';

const MS_PER_DAY = 86_400_000;

@Injectable()
export class AuthService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(FcmToken)
    private readonly fcmTokensRepo: Repository<FcmToken>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokensRepo: Repository<RefreshToken>,
    private readonly jwtService: JwtService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get<string>('DISABLE_TIMERS') === 'true') return;
    try {
      const deleted = await this.cleanupExpiredRefreshTokens();
      if (deleted === 0) {
        this.logger.log(
          'Startup refresh_tokens cleanup complete (0 expired/revoked tokens)',
        );
      }
    } catch (err: unknown) {
      this.logger.warn(
        `Startup refresh_tokens cleanup failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private hashRefreshToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }

  private getRefreshMaxAgeMs(): number {
    const days = Number(
      this.config.get<string>('JWT_REFRESH_EXPIRATION_DAYS', '7'),
    );
    const validDays = Number.isFinite(days) && days > 0 ? days : 7;
    return validDays * MS_PER_DAY;
  }

  private signAccessToken(user: User): Promise<string> {
    const payload: JwtPayload = {
      sub: user.userId,
      username: user.username,
      role: user.role,
    };
    return this.jwtService.signAsync(payload, { jwtid: randomUUID() });
  }

  private serializeAuthUser(user: User) {
    return {
      user_id: Number(user.userId),
      username: user.username,
      full_name: user.fullName,
      role: user.role,
      created_at: user.createdAt ? user.createdAt.toISOString() : undefined,
    };
  }

  /** HÀM 1: Đăng nhập — kiểm tra mật khẩu, cấp Access Token (15p) và Refresh Token (7 ngày) */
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

    const token = await this.signAccessToken(user);
    const refreshMaxAgeMs = this.getRefreshMaxAgeMs();
    const refreshToken = randomBytes(48).toString('hex');

    await this.refreshTokensRepo.insert({
      userId: user.userId,
      tokenHash: this.hashRefreshToken(refreshToken),
      expiresAt: new Date(Date.now() + refreshMaxAgeMs),
      revokedAt: null,
    });

    return {
      token,
      user: this.serializeAuthUser(user),
      refreshToken,
      refreshMaxAgeMs,
    };
  }

  /** HÀM 2: Cấp lại Access Token từ Refresh Token cookie (xoay vòng + phát hiện tái sử dụng) */
  async refresh(rawRefreshToken: string | undefined) {
    const cleanToken = rawRefreshToken?.trim();
    if (!cleanToken) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Missing refresh token',
      });
    }

    const tokenHash = this.hashRefreshToken(cleanToken);
    const refreshMaxAgeMs = this.getRefreshMaxAgeMs();
    const now = new Date();

    const result = await this.dataSource.transaction(async (manager) => {
      const rtRepo = manager.getRepository(RefreshToken);
      const userRepo = manager.getRepository(User);

      const existing = await rtRepo.findOneBy({ tokenHash });
      if (!existing) {
        throw new UnauthorizedException({
          code: 'INVALID_REFRESH_TOKEN',
          message: 'Invalid refresh token',
        });
      }

      // Phát hiện tái sử dụng Refresh Token đã thu hồi -> thu hồi toàn bộ phiên của user đó
      if (existing.revokedAt !== null) {
        await rtRepo.update(
          { userId: existing.userId, revokedAt: IsNull() },
          { revokedAt: now },
        );
        this.logger.warn(
          `Refresh token reuse detected for user #${existing.userId}; revoked all active sessions`,
        );
        throw new UnauthorizedException({
          code: 'REFRESH_TOKEN_REUSED',
          message: 'Refresh token has already been used',
        });
      }

      if (existing.expiresAt.getTime() <= now.getTime()) {
        throw new UnauthorizedException({
          code: 'REFRESH_TOKEN_EXPIRED',
          message: 'Refresh token expired',
        });
      }

      const user = await userRepo.findOneBy({ userId: existing.userId });
      if (!user || !user.isActive) {
        await rtRepo.update({ tokenId: existing.tokenId }, { revokedAt: now });
        throw new UnauthorizedException({
          code: 'USER_INACTIVE',
          message: 'Account is inactive',
        });
      }

      // Xoay vòng (rotation): thu hồi token cũ và tạo cặp token mới
      await rtRepo.update({ tokenId: existing.tokenId }, { revokedAt: now });

      const nextRaw = randomBytes(48).toString('hex');
      await rtRepo.insert({
        userId: user.userId,
        tokenHash: this.hashRefreshToken(nextRaw),
        expiresAt: new Date(now.getTime() + refreshMaxAgeMs),
        revokedAt: null,
      });

      const token = await this.signAccessToken(user);
      return {
        token,
        user: this.serializeAuthUser(user),
        refreshToken: nextRaw,
        refreshMaxAgeMs,
      };
    });

    return result;
  }

  /** HÀM 3: Đăng xuất — thu hồi Refresh Token hiện tại trong DB */
  async logout(rawRefreshToken: string | undefined): Promise<void> {
    const cleanToken = rawRefreshToken?.trim();
    if (!cleanToken) return;

    await this.refreshTokensRepo.update(
      { tokenHash: this.hashRefreshToken(cleanToken), revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  /** HÀM 4: Lấy thông tin người dùng hiện tại từ JWT */
  async getMe(userId: string) {
    const user = await this.usersRepo.findOneBy({ userId });
    if (!user || !user.isActive) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Authenticated user not found or inactive',
      });
    }

    return this.serializeAuthUser(user);
  }

  /** HÀM 5: Cập nhật hồ sơ bản thân (cho phép đổi username và full_name) */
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

  /** HÀM 6: Đổi mật khẩu — thu hồi toàn bộ refresh token cũ và cấp cookie mới cho phiên hiện tại */
  async changePassword(userId: string, dto: ChangePasswordDto) {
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
    const refreshMaxAgeMs = this.getRefreshMaxAgeMs();
    const nextRefreshToken = randomBytes(48).toString('hex');
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(User).update({ userId }, { passwordHash });
      const rtRepo = manager.getRepository(RefreshToken);
      await rtRepo.update({ userId, revokedAt: IsNull() }, { revokedAt: now });
      await rtRepo.insert({
        userId,
        tokenHash: this.hashRefreshToken(nextRefreshToken),
        expiresAt: new Date(now.getTime() + refreshMaxAgeMs),
        revokedAt: null,
      });
    });

    return { refreshToken: nextRefreshToken, refreshMaxAgeMs };
  }

  /** HÀM 7: Đăng ký / cập nhật FCM token khi người dùng mở PWA */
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

  /** HÀM 8: Vô hiệu hóa FCM token khi người dùng đăng xuất để ngừng nhận thông báo */
  async revokeFcmToken(userId: string, dto: RevokeFcmTokenDto): Promise<void> {
    await this.fcmTokensRepo.update(
      { userId, token: dto.token.trim() },
      { isActive: false, updatedAt: new Date() },
    );
  }

  /** JOB ĐỊNH KỲ (3h sáng mỗi ngày & khi khởi động): Dọn refresh token đã hết hạn hoặc thu hồi quá 7 ngày */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupExpiredRefreshTokens(): Promise<number> {
    const raw: unknown = await this.dataSource.query(
      `DELETE FROM refresh_tokens
        WHERE expires_at < NOW()
           OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '7 days')
       RETURNING token_id`,
    );
    const deleted = extractReturningRows<{ token_id: string }>(raw).length;
    this.logger.debug(`Cleaned up ${deleted} expired/revoked refresh token(s)`);
    return deleted;
  }
}
