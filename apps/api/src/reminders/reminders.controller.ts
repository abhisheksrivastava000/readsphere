import { Body, Controller, Get, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UpdateReminderDto } from './dto/reminder.dto';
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
}
