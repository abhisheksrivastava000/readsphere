import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { json, raw } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.enableCors();
  const config = app.get(ConfigService);
  const port = config.get<number>('PORT') || 3000;

  app.use('/payments/stripe/webhook', raw({ type: 'application/json' }));
  app.use('/payments/razorpay/webhook', raw({ type: 'application/json' }));
  app.use(json({ limit: '5mb' }));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));

  await app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`);
  });
}
bootstrap();
