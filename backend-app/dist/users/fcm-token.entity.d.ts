import { type Relation } from 'typeorm';
import { User } from './user.entity.js';
export declare class FcmToken {
    tokenId: string;
    userId: string;
    token: string;
    deviceLabel: string | null;
    isActive: boolean;
    updatedAt: Date;
    user: Relation<User>;
}
