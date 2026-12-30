import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const UNITS = ['books', 'minutes', 'pages'];
const PERIODS = ['year', 'month', 'day'];

export class CreatePassageDto {
  @IsIn(['HIGHLIGHT', 'QUOTE'])
  kind: 'HIGHLIGHT' | 'QUOTE';

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  bookId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  bookTitle: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  author?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  chapter?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  color?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  text: string;
}

export const BOOK_LIST_KINDS = ['SHELF', 'WISHLIST', 'BOOKMARK'] as const;

export class SaveBookListDto {
  @IsIn(BOOK_LIST_KINDS)
  kind: (typeof BOOK_LIST_KINDS)[number];

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  bookId: string;
}

export class SaveNoteDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  subtitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100000)
  body?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  authors?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  bookId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  bookTitle?: string;
}

export class UpdateGoalDto {
  @IsInt()
  @Min(1)
  @Max(365)
  target: number;

  @IsIn(UNITS)
  unit: string;

  @IsIn(PERIODS)
  period: string;
}

export class LogSessionDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  amount?: number;

  @IsOptional()
  @IsIn(UNITS)
  unit?: string;
}

export class CreateBookRequestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  author?: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  bio?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  razorpayAccountId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  stripeAccountId?: string | null;
}

export class SaveProgressDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  position: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  percent: number;
}

export class UpsertRatingDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;
}

export class CreateBookCommentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body: string;
}
