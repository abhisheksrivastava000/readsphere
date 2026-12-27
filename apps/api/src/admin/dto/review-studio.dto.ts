import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class ReviewStudioProjectDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99999900)
  priceCents?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99999900)
  priceInrCents?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99999900)
  audiobookPriceCents?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99999900)
  audiobookPriceInrCents?: number;
}

export class RejectStudioProjectDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
