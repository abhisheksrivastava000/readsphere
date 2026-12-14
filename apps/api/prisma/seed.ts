import { PrismaClient, Role } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main() {
  const superAdminEmail = 'admin@example.com';
  const existing = await prisma.user.findUnique({ where: { email: superAdminEmail } });
  if (!existing) {
    const passwordHash = await argon2.hash('SuperSecret123');
    await prisma.user.create({
      data: {
        email: superAdminEmail,
        passwordHash,
        role: Role.SUPER_ADMIN,
      },
    });
    console.log('✅ Super admin created');
  } else {
    console.log('ℹ️ Super admin already exists');
  }

  const customers = [
    { email: 'alice@example.com', password: 'AlicePassword1' },
    { email: 'bob@example.com', password: 'BobPassword1' },
  ];
  for (const customer of customers) {
    const customerExists = await prisma.user.findUnique({ where: { email: customer.email } });
    if (!customerExists) {
      const passwordHash = await argon2.hash(customer.password);
      await prisma.user.create({
        data: { email: customer.email, passwordHash, role: Role.CUSTOMER },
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
