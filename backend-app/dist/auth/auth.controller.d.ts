import { AuthService } from './auth.service.js';
import type { AuthenticatedUser } from './interfaces/jwt-payload.interface.js';
export declare class AuthController {
    private readonly authService;
    constructor(authService: AuthService);
    login(body: {
        username?: unknown;
        password?: unknown;
    }): Promise<{
        token: string;
        user: {
            user_id: number;
            username: string;
            full_name: string;
            role: import("../users/enums/user-role.enum.js").UserRole;
        };
    }>;
    getMe(user: AuthenticatedUser): Promise<{
        user_id: number;
        username: string;
        full_name: string;
        role: import("../users/enums/user-role.enum.js").UserRole;
    }>;
    registerFcmToken(user: AuthenticatedUser, body: {
        token?: unknown;
        device_label?: unknown;
    }): Promise<{
        ok: boolean;
    }>;
    revokeFcmToken(user: AuthenticatedUser, body: {
        token?: unknown;
    }): Promise<void>;
}
