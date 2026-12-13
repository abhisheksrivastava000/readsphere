import { IsString, Length } from 'class-validator';

export class RefreshTokenDto {
  @IsString()
  @Length(10, 5000) // arbitrary length bounds
  refreshToken: string;
}
