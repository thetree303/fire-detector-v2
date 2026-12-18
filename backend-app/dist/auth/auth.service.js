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
import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { FcmToken } from '../users/fcm-token.entity.js';
import { User } from '../users/user.entity.js';
let AuthService = class AuthService {
    usersRepo;
    fcmTokensRepo;
    jwtService;
    constructor(usersRepo, fcmTokensRepo, jwtService) {
        this.usersRepo = usersRepo;
        this.fcmTokensRepo = fcmTokensRepo;
        this.jwtService = jwtService;
    }
    async login(dto) {
        const user = await this.usersRepo.findOneBy({ username: dto.username.trim() });
        const passwordValid = user ? await bcrypt.compare(dto.password, user.passwordHash) : false;
        if (!user || !user.isActive || !passwordValid) {
            throw new UnauthorizedException({
                code: 'INVALID_CREDENTIALS',
                message: 'Invalid username or password',
            });
        }
        const payload = {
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
    async getMe(userId) {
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
    async registerFcmToken(userId, dto) {
        const label = dto.device_label?.trim() || null;
        await this.fcmTokensRepo.upsert({
            userId,
            token: dto.token.trim(),
            deviceLabel: label,
            isActive: true,
            updatedAt: new Date(),
        }, { conflictPaths: ['token'], skipUpdateIfNoValuesChanged: false });
    }
    async revokeFcmToken(userId, dto) {
        await this.fcmTokensRepo.update({ userId, token: dto.token.trim() }, { isActive: false, updatedAt: new Date() });
    }
};
AuthService = __decorate([
    Injectable(),
    __param(0, InjectRepository(User)),
    __param(1, InjectRepository(FcmToken)),
    __metadata("design:paramtypes", [Repository,
        Repository,
        JwtService])
], AuthService);
export { AuthService };
//# sourceMappingURL=auth.service.js.map