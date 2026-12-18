import { AuthService } from './auth.service.js';
import { RegisterFcmTokenDto, RevokeFcmTokenDto } from './dto/fcm-token.dto.js';
import { LoginDto } from './dto/login.dto.js';
import type { AuthenticatedUser } from './interfaces/jwt-payload.interface.js';
export declare class AuthController {
    private readonly authService;
    constructor(authService: AuthService);
    login(dto: LoginDto): Promise<{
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
    registerFcmToken(user: AuthenticatedUser, dto: RegisterFcmTokenDto): Promise<{
        ok: boolean;
    }>;
    revokeFcmToken(user: AuthenticatedUser, dto: RevokeFcmTokenDto): Promise<void>;
}
