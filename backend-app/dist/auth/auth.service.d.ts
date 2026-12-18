import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import { FcmToken } from '../users/fcm-token.entity.js';
import { User } from '../users/user.entity.js';
import type { RegisterFcmTokenDto, RevokeFcmTokenDto } from './dto/fcm-token.dto.js';
import type { LoginDto } from './dto/login.dto.js';
export declare class AuthService {
    private readonly usersRepo;
    private readonly fcmTokensRepo;
    private readonly jwtService;
    constructor(usersRepo: Repository<User>, fcmTokensRepo: Repository<FcmToken>, jwtService: JwtService);
    login(dto: LoginDto): Promise<{
        token: string;
        user: {
            user_id: number;
            username: string;
            full_name: string;
            role: import("../users/enums/user-role.enum.js").UserRole;
        };
    }>;
    getMe(userId: string): Promise<{
        user_id: number;
        username: string;
        full_name: string;
        role: import("../users/enums/user-role.enum.js").UserRole;
    }>;
    registerFcmToken(userId: string, dto: RegisterFcmTokenDto): Promise<void>;
    revokeFcmToken(userId: string, dto: RevokeFcmTokenDto): Promise<void>;
}
