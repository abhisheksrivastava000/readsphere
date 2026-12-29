import { Body, Controller, Delete, Get, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DeletePushSubscriptionDto, PushSubscriptionDto, UpdateReminderDto } from './dto/reminder.dto';
import { RemindersService } from './reminders.service';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('me/reminder')
@UseGuards(JwtAuthGuard)
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @Get()
  getSettings(@Req() req: AuthedRequest) {
    return this.reminders.getSettings(req.user.id);
  }

  @Put()
  updateSettings(@Req() req: AuthedRequest, @Body() dto: UpdateReminderDto) {
    return this.reminders.updateSettings(req.user.id, dto);
  }

  @Post('test')
  sendTest(@Req() req: AuthedRequest) {
    return this.reminders.sendTest(req.user.id);
  }

  @Get('push')
  getPushConfig() {
    return this.reminders.getPushConfig();
  }

  @Post('push')
  subscribe(@Req() req: AuthedRequest, @Body() dto: PushSubscriptionDto) {
    return this.reminders.savePushSubscription(req.user.id, dto);
  }

  @Delete('push')
  unsubscribe(@Req() req: AuthedRequest, @Body() dto: DeletePushSubscriptionDto) {
    return this.reminders.removePushSubscription(req.user.id, dto.endpoint);
  }
}
