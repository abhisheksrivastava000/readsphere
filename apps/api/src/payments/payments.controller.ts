import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { VerifiedEmailGuard } from '../auth/verified-email.guard';
import { PaymentsService } from './payments.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { VerifyRazorpayPaymentDto } from './dto/verify-razorpay-payment.dto';

type AuthenticatedRequest = Request & { user: { id: string; email: string } };

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('options')
  getOptions(
    @Query('currency') currency?: string,
    @Query('bookId') bookId?: string,
    @Query('articleId') articleId?: string,
  ) {
    return this.paymentsService.getOptionsForCheckout(currency, { bookId, articleId });
  }

  @UseGuards(JwtAuthGuard, VerifiedEmailGuard)
  @Post('razorpay/orders')
  createRazorpayOrder(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreatePaymentDto,
  ) {
    return this.paymentsService.createRazorpayOrder(req.user, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post('razorpay/verify')
  verifyRazorpayPayment(
    @Req() req: AuthenticatedRequest,
    @Body() body: VerifyRazorpayPaymentDto,
  ) {
    return this.paymentsService.verifyRazorpayPayment(req.user.id, body);
  }

  @UseGuards(JwtAuthGuard, VerifiedEmailGuard)
  @Post('stripe/sessions')
  createStripeSession(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreatePaymentDto,
  ) {
    return this.paymentsService.createStripeSession(req.user, body);
  }

  @UseGuards(JwtAuthGuard)
  @Get('stripe/sessions/:sessionId')
  verifyStripeSession(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') sessionId: string,
  ) {
    return this.paymentsService.verifyStripeSession(req.user.id, sessionId);
  }

  @Post('stripe/webhook')
  handleStripeWebhook(
    @Req() req: Request,
    @Headers('stripe-signature') signature?: string,
  ) {
    return this.paymentsService.handleStripeWebhook(req.body, signature);
  }

  @Post('razorpay/webhook')
  handleRazorpayWebhook(
    @Req() req: Request,
    @Headers('x-razorpay-signature') signature?: string,
  ) {
    return this.paymentsService.handleRazorpayWebhook(req.body, signature);
  }
}
