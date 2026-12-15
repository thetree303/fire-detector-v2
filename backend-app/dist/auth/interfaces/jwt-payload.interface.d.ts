import type { UserRole } from '../../users/enums/user-role.enum.js';
export interface JwtPayload {
    sub: string;
    username: string;
    role: UserRole;
}
export interface AuthenticatedUser {
    userId: string;
    username: string;
    role: UserRole;
}
