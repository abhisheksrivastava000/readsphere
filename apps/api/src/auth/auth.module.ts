import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService, ConfigModule } from '@nestjs/config';
import { JwtStrategy } from './jwt.strategy';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { VerifiedEmailGuard } from './verified-email.guard';
import { AuthThrottleService } from './auth-throttle.service';
import { MailService } from './mail.service';

@Module({
  imports: [
    ConfigModule,
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_ACCESS_SECRET'),
        signOptions: { expiresIn: '15m' },
      }),
    }),
    PrismaModule,
    StorageModule,
  ],
  providers: [
    AuthService,
    AuthThrottleService,
    MailService,
    JwtStrategy,
    JwtAuthGuard,
    RolesGuard,
    VerifiedEmailGuard,
  ],
  controllers: [AuthController],
  exports: [AuthService, AuthThrottleService, MailService, JwtAuthGuard, RolesGuard, VerifiedEmailGuard, JwtModule],
})
export class AuthModule {}
