import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AdminService } from './admin.service';
import { CreateBookDto } from './dto/create-book.dto';
import { RejectStudioProjectDto, ReviewStudioProjectDto } from './dto/review-studio.dto';
import { ResolveReportDto } from './dto/resolve-report.dto';
import { MarkPayoutSentDto } from './dto/mark-payout-sent.dto';
import { RefundOrderDto } from './dto/refund-order.dto';

type AdminRequest = Request & { user: { id: string; email: string; role: Role } };

function actorFrom(request: AdminRequest) {
  return {
    id: request.user.id,
    email: request.user.email,
    ip: request.ip || request.socket?.remoteAddress || undefined,
  };
}

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('stats')
  getStats() {
    return this.adminService.getStats();
  }

  @Get('overview')
  getOverview() {
    return this.adminService.getOverview();
  }

  @Get('books')
  listBooks() {
    return this.adminService.listBooks();
  }

  @Post('books')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 50 * 1024 * 1024 },
    }),
  )
  createBook(@Body() dto: CreateBookDto, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Upload a PDF or EPUB file');
    return this.adminService.createBook(dto, file);
  }

  @Delete('books/:id')
  deleteBook(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.deleteBook(id, actorFrom(request));
  }

  @Get('users')
  listUsers() {
    return this.adminService.listUsers();
  }

  @Delete('users/:id')
  deleteUser(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.deleteUser(id, request.user.id, request.user.role, actorFrom(request));
  }

  @Patch('users/:id/block')
  blockUser(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.setUserBlocked(id, true, request.user.id, request.user.role, actorFrom(request));
  }

  @Patch('users/:id/unblock')
  unblockUser(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.setUserBlocked(id, false, request.user.id, request.user.role, actorFrom(request));
  }

  @Get('posts')
  listPosts() {
    return this.adminService.listPosts();
  }

  @Delete('posts/:id')
  deletePost(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.deletePost(id, actorFrom(request));
  }

  @Get('comments')
  listComments() {
    return this.adminService.listComments();
  }

  @Delete('comments/:id')
  deleteComment(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.deleteComment(id, actorFrom(request));
  }

  @Get('requests')
  listRequests() {
    return this.adminService.listRequests();
  }

  @Delete('requests/:id')
  deleteRequest(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.deleteRequest(id, actorFrom(request));
  }

  @Get('studio')
  listStudioProjects() {
    return this.adminService.listStudioProjects();
  }

  @Post('studio/:id/approve')
  approveStudioProject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewStudioProjectDto,
    @Req() request: AdminRequest,
  ) {
    return this.adminService.approveStudioProject(id, dto, actorFrom(request));
  }

  @Post('studio/:id/reject')
  rejectStudioProject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectStudioProjectDto,
    @Req() request: AdminRequest,
  ) {
    return this.adminService.rejectStudioProject(id, dto.note, actorFrom(request));
  }

  @Get('audit-logs')
  listAuditLogs() {
    return this.adminService.listAuditLogs();
  }

  @Get('orders')
  listOrders(@Query('status') status?: string) {
    return this.adminService.listOrders(status);
  }

  @Post('orders/:id/refund')
  refundOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundOrderDto,
    @Req() request: AdminRequest,
  ) {
    return this.adminService.refundOrder(id, dto, actorFrom(request));
  }

  @Get('payouts')
  listPayouts(@Query('status') status?: string) {
    return this.adminService.listPayouts(status);
  }

  @Post('payouts/:id/sent')
  markPayoutSent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkPayoutSentDto,
    @Req() request: AdminRequest,
  ) {
    return this.adminService.markPayoutSent(id, dto, actorFrom(request));
  }

  @Get('reports')
  listReports(@Query('status') status?: string) {
    return this.adminService.listReports(status);
  }

  @Patch('reports/:id')
  resolveReport(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveReportDto,
    @Req() request: AdminRequest,
  ) {
    return this.adminService.resolveReport(id, dto, actorFrom(request));
  }
}
