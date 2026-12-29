import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

export class UpdateReminderDto {
  @IsBoolean()
  enabled: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  hour?: number;

  @IsOptional()
  @IsInt()
  @Min(-840)
  @Max(840)
  utcOffset?: number;
}
