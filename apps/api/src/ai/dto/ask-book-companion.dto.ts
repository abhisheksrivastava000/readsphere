import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class AskBookCompanionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(6_000)
  context!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1_000)
  question!: string;
}
