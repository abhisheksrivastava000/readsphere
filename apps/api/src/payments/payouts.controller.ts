import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PayoutsService } from './payouts.service';
import { SaveRazorpayCredentialsDto, SaveStripeCredentialsDto } from './dto/payout.dto';

type AuthenticatedRequest = Request & { user: { id: string; email: string } };

@Controller('payments/payout')
export class PayoutsController {
  constructor(private readonly payoutsService: PayoutsService) {}

  @UseGuards(JwtAuthGuard)
  @Get('settings')
  getSettings(@Req() req: AuthenticatedRequest) {
    return this.payoutsService.getSettings(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Put('credentials/razorpay')
  saveRazorpayCredentials(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SaveRazorpayCredentialsDto,
  ) {
    return this.payoutsService.saveRazorpayCredentials(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Put('credentials/stripe')
  saveStripeCredentials(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SaveStripeCredentialsDto,
  ) {
    return this.payoutsService.saveStripeCredentials(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':provider')
  disconnect(@Req() req: AuthenticatedRequest, @Param('provider') provider: string) {
    return this.payoutsService.disconnect(req.user.id, provider);
  }

  @UseGuards(JwtAuthGuard)
  @Post('connect/:provider/start')
  startConnect(@Req() req: AuthenticatedRequest, @Param('provider') provider: string) {
    return this.payoutsService.startConnect(req.user.id, req.user.email, provider);
  }

  @Get('connect/razorpay/callback')
  async razorpayCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() response: Response,
  ) {
    const url = await this.payoutsService.handleRazorpayCallback({ code, state, error });
    return response.redirect(url);
  }

  @Get('connect/stripe/return')
  async stripeReturn(
    @Query('state') state: string | undefined,
    @Res() response: Response,
  ) {
    const url = await this.payoutsService.handleStripeReturn(state);
    return response.redirect(url);
  }

  @Get('connect/stripe/refresh')
  async stripeRefresh(
    @Query('state') state: string | undefined,
    @Res() response: Response,
  ) {
    const url = await this.payoutsService.handleStripeRefresh(state);
    return response.redirect(url);
  }
}
