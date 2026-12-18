import { UserRole } from '../enums/user-role.enum.js';
export declare class UpdateUserDto {
    full_name?: string;
    password?: string;
    role?: UserRole;
    is_active?: boolean;
}
