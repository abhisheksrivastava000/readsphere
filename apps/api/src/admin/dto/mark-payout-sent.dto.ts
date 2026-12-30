import { IsOptional, IsString, MaxLength } from 'class-validator';

export class MarkPayoutSentDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
