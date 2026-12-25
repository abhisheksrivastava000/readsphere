import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateArticleDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  subtitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200000)
  body?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISHED'])
  status?: 'DRAFT' | 'PUBLISHED';

  @IsOptional()
  @IsIn(['everyone', 'subscribers', 'paid'])
  visibility?: string;

  @IsOptional()
  @IsIn(['everyone', 'subscribers', 'none'])
  commentPermission?: string;

  @IsOptional()
  @IsIn(['top', 'newest', 'oldest'])
  commentOrder?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  draftToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  socialTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  socialDescription?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  seoDescription?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50000)
  priceCents?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5000000)
  priceInrCents?: number;

  @IsOptional()
  @IsIn(['USD', 'INR'])
  currency?: string;
}

export class UpdateArticleDto extends CreateArticleDto {}

export class CreateArticleCommentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  body: string;
}
