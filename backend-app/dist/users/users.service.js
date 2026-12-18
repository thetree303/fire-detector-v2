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
import { BadRequestException, ConflictException, Injectable, NotFoundException, } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { UserRole } from './enums/user-role.enum.js';
import { User } from './user.entity.js';
let UsersService = class UsersService {
    dataSource;
    usersRepo;
    constructor(dataSource, usersRepo) {
        this.dataSource = dataSource;
        this.usersRepo = usersRepo;
    }
    async listUsers() {
        const users = await this.usersRepo.find({ order: { userId: 'ASC' } });
        return {
            items: users.map((u) => this.serializeUser(u)),
        };
    }
    async createUser(dto) {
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
        }
        catch (err) {
            const pgCode = err instanceof QueryFailedError
                ? err.driverError?.code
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
    async updateUser(rawUserId, dto) {
        if (!/^\d+$/.test(rawUserId)) {
            throw new BadRequestException({
                code: 'INVALID_ID',
                message: 'user_id must be a positive integer',
            });
        }
        const updates = {};
        if (dto.full_name !== undefined)
            updates.fullName = dto.full_name.trim();
        if (dto.password !== undefined)
            updates.passwordHash = await bcrypt.hash(dto.password, 10);
        if (dto.role !== undefined)
            updates.role = dto.role;
        if (dto.is_active !== undefined)
            updates.isActive = dto.is_active;
        const updated = await this.dataSource.transaction(async (manager) => {
            const repo = manager.getRepository(User);
            const existing = await repo.findOneBy({ userId: rawUserId });
            if (!existing) {
                throw new NotFoundException({
                    code: 'USER_NOT_FOUND',
                    message: `User #${rawUserId} not found`,
                });
            }
            const nextRole = updates.role ?? existing.role;
            const nextActive = updates.isActive ?? existing.isActive;
            const removingAdminPower = existing.role === UserRole.ADMIN &&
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
    serializeUser(u) {
        return {
            user_id: Number(u.userId),
            username: u.username,
            full_name: u.fullName,
            role: u.role,
            is_active: u.isActive,
            created_at: u.createdAt.toISOString(),
        };
    }
};
UsersService = __decorate([
    Injectable(),
    __param(0, InjectDataSource()),
    __param(1, InjectRepository(User)),
    __metadata("design:paramtypes", [DataSource,
        Repository])
], UsersService);
export { UsersService };
//# sourceMappingURL=users.service.js.map