import { PrismaClient, Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';

loadEnv({ path: resolve(__dirname, '../../../infra/.env') });

const prisma = new PrismaClient();

async function main() {
  const superAdminEmail = process.env.ADMIN_EMAIL?.trim();
  const superAdminPassword = process.env.ADMIN_PASSWORD;
  if (!superAdminEmail || !superAdminPassword) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in infra/.env before seeding.');
  }
  if (superAdminPassword.length < 12) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters long.');
  }
  const passwordHash = await argon2.hash(superAdminPassword);
  await prisma.user.upsert({
    where: { email: superAdminEmail },
    create: {
      email: superAdminEmail,
      passwordHash,
      role: Role.SUPER_ADMIN,
      emailVerifiedAt: new Date(),
    },
    update: {
      passwordHash,
      role: Role.SUPER_ADMIN,
      emailVerifiedAt: new Date(),
    },
  });
  console.log('✅ Super-admin credentials synchronized from environment');

  const moderatorEmail = process.env.SPACE_ADMIN_EMAIL?.trim() || 'moderator@example.com';
  const moderatorPassword = process.env.SPACE_ADMIN_PASSWORD || 'ModeratorPassword1';
  if (moderatorPassword.length < 12) {
    throw new Error('SPACE_ADMIN_PASSWORD must be at least 12 characters long.');
  }
  const moderatorPasswordHash = await argon2.hash(moderatorPassword);
  const moderator = await prisma.user.upsert({
    where: { email: moderatorEmail },
    create: {
      email: moderatorEmail,
      passwordHash: moderatorPasswordHash,
      role: Role.ADMIN,
      emailVerifiedAt: new Date(),
      profile: {
        create: {
          name: 'Maya',
          bio: 'Book lover and evening reader.',
        },
      },
    },
    update: {
      passwordHash: moderatorPasswordHash,
      role: Role.ADMIN,
      emailVerifiedAt: new Date(),
    },
    include: { profile: true },
  });
  if (!moderator.profile) {
    await prisma.userProfile.create({
      data: { userId: moderator.id, name: 'Maya', bio: 'Book lover and evening reader.' },
    });
  }
  console.log('✅ Space moderator account ready');

  const customers = [
    { email: 'alice@example.com', password: 'AlicePassword1' },
    { email: 'bob@example.com', password: 'BobPassword1' },
  ];
  for (const customer of customers) {
    const customerExists = await prisma.user.findUnique({ where: { email: customer.email } });
    if (!customerExists) {
      const passwordHash = await argon2.hash(customer.password);
      await prisma.user.create({
        data: { email: customer.email, passwordHash, role: Role.CUSTOMER, emailVerifiedAt: new Date() },
      });
      console.log(`✅ Customer ${customer.email} created`);
    }
  }

  const sampleBook = await prisma.book.findFirst({ where: { title: 'Sample Book' } });
  if (!sampleBook) {
    await prisma.book.create({
      data: {
        title: 'Sample Book',
        description: 'A sample e‑book for development testing.',
      },
    });
    console.log('✅ Sample book created');
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
