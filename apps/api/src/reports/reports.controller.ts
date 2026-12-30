import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateContentReportDto } from './dto/create-content-report.dto';
import { ReportsService } from './reports.service';

type AuthedRequest = Request & { user: { id: string; email: string; role: string } };

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  createReport(@Req() req: AuthedRequest, @Body() dto: CreateContentReportDto) {
    return this.reports.createReport(req.user.id, dto);
  }
}
