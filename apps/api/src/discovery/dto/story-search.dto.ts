import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class StorySearchDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  query!: string;
}
