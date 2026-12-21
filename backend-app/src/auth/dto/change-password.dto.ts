import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'current_password is required' })
  current_password!: string;

  @IsString()
  @MinLength(6, { message: 'new_password must be at least 6 characters' })
  new_password!: string;
}
