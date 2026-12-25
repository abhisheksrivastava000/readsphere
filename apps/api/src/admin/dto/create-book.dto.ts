import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';

export class CreateBookDto {
  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  author!: string;

  @IsString()
  @IsNotEmpty()
  genre!: string;

  @IsOptional()
  @IsString()
  subtitle?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  tagline?: string;

  @IsNumberString()
  @Matches(/^(?=.*[1-9])\d+(?:\.\d{1,2})?$/)
  price!: string;

  @IsNumberString()
  @Matches(/^(?=.*[1-9])\d+(?:\.\d{1,2})?$/)
  priceInr!: string;

  @IsOptional()
  @IsNumberString()
  @Matches(/^(?=.*[1-9])\d+(?:\.\d{1,2})?$/)
  audiobookPrice?: string;

  @IsOptional()
  @IsNumberString()
  @Matches(/^(?=.*[1-9])\d+(?:\.\d{1,2})?$/)
  audiobookPriceInr?: string;

  @IsOptional()
  @IsIn(['USD', 'INR'])
  currency?: 'USD' | 'INR';

  @IsOptional()
  @IsString()
  isbn?: string;

  @IsOptional()
  @IsDateString()
  publishedAt?: string;
}
