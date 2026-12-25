import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class SaveStudioProjectDto {
  @IsOptional()
  @IsString()
  id?: string;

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
  @MaxLength(200000)
  body?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  authors?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  genre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  tagline?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  isbn?: string;

  @IsOptional()
  @IsDateString()
  publishedAt?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99999900)
  priceCents?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99999900)
  priceInrCents?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99999900)
  audiobookPriceCents?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99999900)
  audiobookPriceInrCents?: number | null;

  @IsOptional()
  @IsIn(['USD', 'INR'])
  currency?: string;
}
