import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export const CHECKOUT_KINDS = ['EBOOK', 'RENT_EBOOK', 'RENT_AUDIO', 'AUDIOBOOK', 'SUBSCRIPTION', 'ARTICLE', 'AI_TOKENS'] as const;
export const SUBSCRIPTION_PLAN_IDS = ['MONTHLY', 'YEARLY'] as const;
export const TOKEN_PACK_IDS = ['TOKENS_50', 'TOKENS_250'] as const;

export class CreatePaymentDto {
  @IsOptional()
  @IsUUID()
  bookId?: string;

  @IsOptional()
  @IsUUID()
  articleId?: string;

  @IsOptional()
  @IsIn(CHECKOUT_KINDS)
  kind?: (typeof CHECKOUT_KINDS)[number];

  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(30)
  days?: number;

  @IsOptional()
  @IsIn(SUBSCRIPTION_PLAN_IDS)
  plan?: (typeof SUBSCRIPTION_PLAN_IDS)[number];

  @IsOptional()
  @IsIn(TOKEN_PACK_IDS)
  tokenPack?: (typeof TOKEN_PACK_IDS)[number];

  @IsOptional()
  @IsIn(['USD', 'INR'])
  currency?: 'USD' | 'INR';
}
