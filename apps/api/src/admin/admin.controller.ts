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

type AdminRequest = Request & { user: { id: string; role: Role } };

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('stats')
  getStats() {
    return this.adminService.getStats();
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
  deleteBook(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.deleteBook(id);
  }

  @Get('users')
  listUsers() {
    return this.adminService.listUsers();
  }

  @Delete('users/:id')
  deleteUser(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.deleteUser(id, request.user.id, request.user.role);
  }

  @Patch('users/:id/block')
  blockUser(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.setUserBlocked(id, true, request.user.id, request.user.role);
  }

  @Patch('users/:id/unblock')
  unblockUser(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.adminService.setUserBlocked(id, false, request.user.id, request.user.role);
  }

  @Get('posts')
  listPosts() {
    return this.adminService.listPosts();
  }

  @Delete('posts/:id')
  deletePost(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.deletePost(id);
  }

  @Get('comments')
  listComments() {
    return this.adminService.listComments();
  }

  @Delete('comments/:id')
  deleteComment(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.deleteComment(id);
  }

  @Get('requests')
  listRequests() {
    return this.adminService.listRequests();
  }

  @Delete('requests/:id')
  deleteRequest(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.deleteRequest(id);
  }
}
