import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class VerifyEmailDto {
  @IsString()
  @MinLength(20)
  @MaxLength(256)
  token: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  email: string;
}

export class ResetPasswordDto {
  @IsString()
  @MinLength(20)
  @MaxLength(256)
  token: string;

  @IsString()
  @MinLength(10)
  @MaxLength(200)
  password: string;
}

export class EnableTwoFactorDto {
  @IsString()
  @MinLength(6)
  @MaxLength(32)
  code: string;
}

export class VerifyTwoFactorDto {
  @IsString()
  @MinLength(20)
  challengeToken: string;

  @IsString()
  @MinLength(6)
  @MaxLength(32)
  code: string;
}
