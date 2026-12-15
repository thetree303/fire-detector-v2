import { Repository } from 'typeorm';
import { FcmToken } from '../users/fcm-token.entity.js';
import { User } from '../users/user.entity.js';
export declare class AuthService {
    private readonly usersRepo;
    private readonly fcmTokensRepo;
    constructor(usersRepo: Repository<User>, fcmTokensRepo: Repository<FcmToken>);
    login(username: unknown, password: unknown): Promise<{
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
    registerFcmToken(userId: string, token: unknown, deviceLabel: unknown): Promise<void>;
    revokeFcmToken(userId: string, token: unknown): Promise<void>;
}
