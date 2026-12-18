import { IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { UserRole } from '../enums/user-role.enum.js';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  full_name?: string;

  @IsOptional()
  @IsString()
  @MinLength(6, { message: 'password must be at least 6 characters' })
  password?: string;

  @IsOptional()
  @IsEnum(UserRole, { message: 'role must be ADMIN or OPERATOR' })
  role?: UserRole;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}
