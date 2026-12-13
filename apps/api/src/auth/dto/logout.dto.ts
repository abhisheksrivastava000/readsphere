import { IsString, Length } from 'class-validator';

export class LogoutDto {
  @IsString()
  @Length(10, 5000)
  refreshToken: string;
}
