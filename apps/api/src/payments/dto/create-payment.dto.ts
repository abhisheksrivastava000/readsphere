import { IsUUID } from 'class-validator';

export class CreatePaymentDto {
  @IsUUID()
  bookId: string;
}
