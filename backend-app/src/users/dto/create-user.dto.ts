import { IsEnum, IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { UserRole } from '../enums/user-role.enum.js';

export class CreateUserDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9_.-]{3,50}$/, {
    message: 'username must be 3..50 valid characters',
  })
  username!: string;

  @IsString()
  @MinLength(6, { message: 'password must be at least 6 characters' })
  password!: string;

  @IsString()
  @IsNotEmpty({ message: 'full_name is required' })
  @MaxLength(100)
  full_name!: string;

  @IsEnum(UserRole, { message: 'role must be ADMIN or OPERATOR' })
  role!: UserRole;
}
