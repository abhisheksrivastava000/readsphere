import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class GenerateAudiobookDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500_000)
  text!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9_-]+$/)
  voiceId!: string;
}
