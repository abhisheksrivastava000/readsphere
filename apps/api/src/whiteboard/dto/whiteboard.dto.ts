import { ArrayMaxSize, IsArray, IsEmail, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateWhiteboardDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  elements?: unknown[];

  @IsOptional()
  @IsObject()
  appState?: Record<string, unknown>;
}

export class AddCollaboratorDto {
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class UpdateWhiteboardDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  elements?: unknown[];

  @IsOptional()
  @IsObject()
  appState?: Record<string, unknown>;
}
