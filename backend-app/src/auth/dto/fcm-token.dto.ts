import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class RegisterFcmTokenDto {
  @IsString()
  @IsNotEmpty({ message: 'FCM token is required' })
  @MaxLength(512, { message: 'FCM token must be at most 512 characters' })
  token!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  device_label?: string;
}

export class RevokeFcmTokenDto {
  @IsString()
  @IsNotEmpty({ message: 'FCM token is required' })
  token!: string;
}
