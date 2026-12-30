import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  currentPassword?: string;

  @IsString()
  @MinLength(10)
  @MaxLength(200)
  newPassword: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  refreshToken?: string;
}
