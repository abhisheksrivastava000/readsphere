import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';
import { BookStorageService } from './book-storage.service';

describe('AdminService', () => {
  const prismaMock = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };
  const storageMock = {} as BookStorageService;
  const service = new AdminService(prismaMock as unknown as PrismaService, storageMock);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('prevents an administrator from blocking their own account', async () => {
    await expect(
      service.setUserBlocked('admin-id', true, 'admin-id', Role.ADMIN),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('prevents a non-super-admin from blocking a super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'root-id', role: Role.SUPER_ADMIN });

    await expect(
      service.setUserBlocked('root-id', true, 'admin-id', Role.ADMIN),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('allows an administrator to block a reader account', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'reader-id', role: Role.CUSTOMER });
    prismaMock.user.update.mockResolvedValue({
      id: 'reader-id',
      email: 'reader@example.com',
      role: Role.CUSTOMER,
      isBlocked: true,
    });

    await expect(
      service.setUserBlocked('reader-id', true, 'admin-id', Role.ADMIN),
    ).resolves.toMatchObject({ id: 'reader-id', isBlocked: true });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'reader-id' },
      data: { isBlocked: true },
      select: { id: true, email: true, role: true, isBlocked: true },
    });
  });
});
