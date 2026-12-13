import { PrismaClient, Role } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main() {
  // Create Super Admin (if not exists)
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

  // Sample customers
  const customers = [
    { email: 'alice@example.com', password: 'AlicePassword1' },
    { email: 'bob@example.com', password: 'BobPassword1' },
  ];
  for (const cust of customers) {
    const exists = await prisma.user.findUnique({ where: { email: cust.email } });
    if (!exists) {
      const hash = await argon2.hash(cust.password);
      await prisma.user.create({
        data: { email: cust.email, passwordHash: hash, role: Role.CUSTOMER },
      });
      console.log(`✅ Customer ${cust.email} created`);
    }
  }

  // Sample book (minimal fields)
  const bookExists = await prisma.book.findFirst({ where: { title: 'Sample Book' } });
  if (!bookExists) {
    await prisma.book.create({
      data: {
        title: 'Sample Book',
        description: 'A sample e‑book for development testing.',
        // other optional fields omitted for brevity
      },
    });
    console.log('✅ Sample book created');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
