import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class VerifiedEmailGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      user?: { id: string; emailVerified?: boolean };
    }>();
    const userId = request.user?.id;
    if (!userId) throw new UnauthorizedException('Sign in to continue.');
    if (request.user?.emailVerified === true) return true;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { emailVerifiedAt: true, isBlocked: true },
    });
    if (!user || user.isBlocked) throw new UnauthorizedException('Sign in to continue.');
    if (!user.emailVerifiedAt) {
      throw new ForbiddenException('Verify your email address before you buy, rent, or subscribe.');
    }
    return true;
  }
}
