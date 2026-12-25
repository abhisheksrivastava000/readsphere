import { IsString, Length, Matches } from 'class-validator';

export class SaveRazorpayCredentialsDto {
  @IsString()
  @Matches(/^rzp_(live|test)_[A-Za-z0-9]{4,}$/, {
    message: 'Razorpay Key ID must start with rzp_live_ or rzp_test_.',
  })
  keyId: string;

  @IsString()
  @Length(8, 200)
  keySecret: string;

  @IsString()
  @Length(6, 200)
  webhookSecret: string;
}

export class SaveStripeCredentialsDto {
  @IsString()
  @Matches(/^pk_(live|test)_[A-Za-z0-9]{6,}$/, {
    message: 'Stripe publishable key must start with pk_live_ or pk_test_.',
  })
  publishableKey: string;

  @IsString()
  @Matches(/^rk_(live|test)_[A-Za-z0-9]{6,}$/, {
    message: 'Use a Stripe restricted key that starts with rk_live_ or rk_test_. Do not enter a full secret key.',
  })
  restrictedKey: string;

  @IsString()
  @Matches(/^whsec_[A-Za-z0-9_]{6,}$/, {
    message: 'Stripe webhook signing secret must start with whsec_.',
  })
  webhookSecret: string;
}
