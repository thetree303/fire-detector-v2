var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
import { BadRequestException, Injectable, NotFoundException, UnauthorizedException, } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Repository } from 'typeorm';
import { FcmToken } from '../users/fcm-token.entity.js';
import { User } from '../users/user.entity.js';
import { getJwtSecret } from './guards/jwt-auth.guard.js';
const DUMMY_HASH = '$2b$10$C6UzMDM.H6dfI/f/IKcEe.1M8u1u2O4yV1eG0Q8rP0b5z2q6r4f8S';
let AuthService = class AuthService {
    usersRepo;
    fcmTokensRepo;
    constructor(usersRepo, fcmTokensRepo) {
        this.usersRepo = usersRepo;
        this.fcmTokensRepo = fcmTokensRepo;
    }
    async login(username, password) {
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
        const payload = {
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
    async getMe(userId) {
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
    async registerFcmToken(userId, token, deviceLabel) {
        if (typeof token !== 'string' || token.trim().length === 0 || token.trim().length > 512) {
            throw new BadRequestException({
                error: { code: 'INVALID_TOKEN', message: 'A valid FCM token (1..512 chars) is required' },
            });
        }
        const cleanToken = token.trim();
        const label = typeof deviceLabel === 'string' && deviceLabel.trim().length > 0
            ? deviceLabel.trim().slice(0, 100)
            : null;
        await this.fcmTokensRepo.upsert({
            userId,
            token: cleanToken,
            deviceLabel: label,
            isActive: true,
            updatedAt: new Date(),
        }, { conflictPaths: ['token'], skipUpdateIfNoValuesChanged: false });
    }
    async revokeFcmToken(userId, token) {
        if (typeof token !== 'string' || token.trim().length === 0) {
            throw new BadRequestException({
                error: { code: 'INVALID_TOKEN', message: 'FCM token is required' },
            });
        }
        await this.fcmTokensRepo.update({ userId, token: token.trim() }, { isActive: false, updatedAt: new Date() });
    }
};
AuthService = __decorate([
    Injectable(),
    __param(0, InjectRepository(User)),
    __param(1, InjectRepository(FcmToken)),
    __metadata("design:paramtypes", [Repository,
        Repository])
], AuthService);
export { AuthService };
//# sourceMappingURL=auth.service.js.map