import { IsNotEmpty, IsString, Matches } from 'class-validator';

export class VerifyRazorpayPaymentDto {
  @IsString()
  @IsNotEmpty()
  orderId: string;

  @IsString()
  @IsNotEmpty()
  paymentId: string;

  @Matches(/^[a-f\d]{64}$/i)
  signature: string;
}
