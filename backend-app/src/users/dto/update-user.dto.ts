import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { UserRole } from '../enums/user-role.enum.js';

export class UpdateUserDto {
  @IsOptional()
  @IsEnum(UserRole, { message: 'role must be ADMIN or OPERATOR' })
  role?: UserRole;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}
