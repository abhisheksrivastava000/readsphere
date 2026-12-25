import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class SendBookChatDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2_000)
  message!: string;

  @IsOptional()
  @IsBoolean()
  spoilerSafe?: boolean;
}
