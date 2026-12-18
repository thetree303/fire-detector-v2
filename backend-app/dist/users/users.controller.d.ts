import { CreateUserDto } from './dto/create-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UserRole } from './enums/user-role.enum.js';
import { UsersService } from './users.service.js';
export declare class UsersController {
    private readonly usersService;
    constructor(usersService: UsersService);
    listUsers(): Promise<{
        items: {
            user_id: number;
            username: string;
            full_name: string;
            role: UserRole;
            is_active: boolean;
            created_at: string;
        }[];
    }>;
    createUser(dto: CreateUserDto): Promise<{
        user_id: number;
        username: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        created_at: string;
    }>;
    updateUser(userId: string, dto: UpdateUserDto): Promise<{
        user_id: number;
        username: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        created_at: string;
    }>;
}
