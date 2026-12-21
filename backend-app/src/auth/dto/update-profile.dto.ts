import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9_.-]{3,50}$/, {
    message: 'username must be 3..50 valid characters',
  })
  username?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'full_name must not be empty' })
  @MaxLength(100, { message: 'full_name must be at most 100 characters' })
  full_name?: string;
}
