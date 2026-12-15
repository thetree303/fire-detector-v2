import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Repository } from 'typeorm';
import { FcmToken } from '../users/fcm-token.entity.js';
import { User } from '../users/user.entity.js';
import { getJwtSecret } from './guards/jwt-auth.guard.js';
import type { JwtPayload } from './interfaces/jwt-payload.interface.js';

// Precomputed dummy bcrypt hash for constant-time login comparison when username doesn't exist
const DUMMY_HASH = '$2b$10$C6UzMDM.H6dfI/f/IKcEe.1M8u1u2O4yV1eG0Q8rP0b5z2q6r4f8S';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(FcmToken) private readonly fcmTokensRepo: Repository<FcmToken>,
  ) {}

  async login(username: unknown, password: unknown) {
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      throw new BadRequestException({
        error: { code: 'INVALID_INPUT', message: 'username and password are required' },
      });
    }

    const user = await this.usersRepo.findOneBy({ username: username.trim() });
    const passwordValid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);

    if (!user || !user.isActive || !passwordValid) {
      throw new UnauthorizedException({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid username or password' },
      });
    }

    const payload: JwtPayload = {
      sub: user.userId,
      username: user.username,
      role: user.role,
    };

    const token = jwt.sign(payload, getJwtSecret(), { expiresIn: '8h' });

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

  async getMe(userId: string) {
    const user = await this.usersRepo.findOneBy({ userId });
    if (!user || !user.isActive) {
      throw new NotFoundException({
        error: { code: 'USER_NOT_FOUND', message: 'Authenticated user not found or inactive' },
      });
    }
    return {
      user_id: Number(user.userId),
      username: user.username,
      full_name: user.fullName,
      role: user.role,
    };
  }

  async registerFcmToken(userId: string, token: unknown, deviceLabel: unknown): Promise<void> {
    if (typeof token !== 'string' || token.trim().length === 0 || token.trim().length > 512) {
      throw new BadRequestException({
        error: { code: 'INVALID_TOKEN', message: 'A valid FCM token (1..512 chars) is required' },
      });
    }

    const cleanToken = token.trim();
    const label =
      typeof deviceLabel === 'string' && deviceLabel.trim().length > 0
        ? deviceLabel.trim().slice(0, 100)
        : null;

    await this.fcmTokensRepo.upsert(
      {
        userId,
        token: cleanToken,
        deviceLabel: label,
        isActive: true,
        updatedAt: new Date(),
      },
      { conflictPaths: ['token'], skipUpdateIfNoValuesChanged: false },
    );
  }

  async revokeFcmToken(userId: string, token: unknown): Promise<void> {
    if (typeof token !== 'string' || token.trim().length === 0) {
      throw new BadRequestException({
        error: { code: 'INVALID_TOKEN', message: 'FCM token is required' },
      });
    }

    await this.fcmTokensRepo.update(
      { userId, token: token.trim() },
      { isActive: false, updatedAt: new Date() },
    );
  }
}
