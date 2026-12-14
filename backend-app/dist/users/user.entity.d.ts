import { type Relation } from 'typeorm';
import { UserRole } from './enums/user-role.enum.js';
import { FcmToken } from './fcm-token.entity.js';
export declare class User {
    userId: string;
    username: string;
    passwordHash: string;
    fullName: string;
    role: UserRole;
    isActive: boolean;
    createdAt: Date;
    fcmTokens: Relation<FcmToken[]>;
}
