import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';

@Controller('me')
export class MeController {
  constructor(private readonly prisma: PrismaService) {}

  @UseGuards(JwtAuthGuard)
  @Get('profile')
  getProfile(@Req() req: Request) {
    // req.user is populated by JwtStrategy.validate
    return req.user;
  }

  @UseGuards(JwtAuthGuard)
  @Get('library')
  async getLibrary(@Req() req: Request & { user: { id: string } }) {
    const items = await this.prisma.libraryItem.findMany({
      where: { userId: req.user.id },
      orderBy: { purchasedAt: 'desc' },
      select: {
        bookId: true,
        purchasedAt: true,
        book: {
          select: {
            id: true,
            title: true,
            author: true,
            genre: true,
            description: true,
            tagline: true,
            priceCents: true,
            audiobookPriceCents: true,
            currency: true,
            files: { select: { format: true } },
          },
        },
      },
    });
    return items;
  }
}
