import { UserRole } from '../enums/user-role.enum.js';
export declare class CreateUserDto {
    username: string;
    password: string;
    full_name: string;
    role: UserRole;
}
