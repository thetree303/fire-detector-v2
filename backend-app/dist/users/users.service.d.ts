import { DataSource, Repository } from 'typeorm';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import { UserRole } from './enums/user-role.enum.js';
import { User } from './user.entity.js';
export declare class UsersService {
    private readonly dataSource;
    private readonly usersRepo;
    constructor(dataSource: DataSource, usersRepo: Repository<User>);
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
    updateUser(rawUserId: string, dto: UpdateUserDto): Promise<{
        user_id: number;
        username: string;
        full_name: string;
        role: UserRole;
        is_active: boolean;
        created_at: string;
    }>;
    private serializeUser;
}
