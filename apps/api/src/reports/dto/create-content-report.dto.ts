import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { REPORT_REASONS } from '../../chat/dto/chat.dto';

export const REPORT_TARGET_TYPES = ['ARTICLE', 'COMMENT', 'BOOK', 'WHITEBOARD'] as const;

export class CreateContentReportDto {
  @IsIn(REPORT_TARGET_TYPES)
  targetType: (typeof REPORT_TARGET_TYPES)[number];

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  targetId: string;

  @IsIn(REPORT_REASONS)
  reason: (typeof REPORT_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  detail?: string;
}
