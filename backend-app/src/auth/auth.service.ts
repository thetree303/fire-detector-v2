import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { FcmToken } from '../users/fcm-token.entity.js';
import { User } from '../users/user.entity.js';
import type { RegisterFcmTokenDto, RevokeFcmTokenDto } from './dto/fcm-token.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { JwtPayload } from './interfaces/jwt-payload.interface.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(FcmToken) private readonly fcmTokensRepo: Repository<FcmToken>,
    private readonly jwtService: JwtService,
  ) {}

  /** HÀM 1: Đăng nhập — kiểm tra tài khoản, mật khẩu và cấp JWT */
  async login(dto: LoginDto) {
    const user = await this.usersRepo.findOneBy({ username: dto.username.trim() });
    const passwordValid = user ? await bcrypt.compare(dto.password, user.passwordHash) : false;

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

    const token = await this.jwtService.signAsync(payload);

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
    };
  }

  /** HÀM 3: Đăng ký / cập nhật FCM token khi người dùng mở PWA */
  async registerFcmToken(userId: string, dto: RegisterFcmTokenDto): Promise<void> {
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

  /** HÀM 4: Vô hiệu hóa FCM token khi người dùng đăng xuất để ngừng nhận thông báo */
  async revokeFcmToken(userId: string, dto: RevokeFcmTokenDto): Promise<void> {
    await this.fcmTokensRepo.update(
      { userId, token: dto.token.trim() },
      { isActive: false, updatedAt: new Date() },
    );
  }
}
