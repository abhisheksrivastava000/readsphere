import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WhiteboardService } from './whiteboard.service';

const now = new Date('2026-12-27T10:00:00Z');

const board = {
  id: 'board-1',
  userId: 'user-1',
  title: 'Story map',
  elements: [],
  appState: { background: '#ffffff', grid: false },
  elementCount: 0,
  shareToken: null as string | null,
  createdAt: now,
  updatedAt: now,
};

const rect = {
  id: 'shape-1',
  type: 'rect',
  x: 10,
  y: 20,
  width: 120,
  height: 80,
  angle: 0,
  strokeColor: '#1e1e1e',
  backgroundColor: 'transparent',
  fillStyle: 'solid',
  strokeWidth: 2,
  strokeStyle: 'solid',
  opacity: 1,
  roughness: 1,
  seed: 42,
};

describe('WhiteboardService', () => {
  const prisma = {
    whiteboard: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    user: { findFirst: jest.fn() },
    whiteboardCollaborator: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
  } as unknown as PrismaService;
  const service = new WhiteboardService(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.whiteboard.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });
  });

  it('creates an empty board with defaults and no extra fields', async () => {
    (prisma.whiteboard.create as jest.Mock).mockResolvedValue({ ...board, title: 'Untitled board' });

    const result = await service.create('user-1', { title: '   ' });

    expect(prisma.whiteboard.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        title: 'Untitled board',
        elements: [],
        appState: { background: '#ffffff', grid: false },
        elementCount: 0,
      },
    });
    expect(result).toMatchObject({
      title: 'Untitled board',
      elements: [],
      appState: { background: '#ffffff', grid: false },
      shared: false,
      shareToken: null,
    });
  });

  it('keeps known element fields and removes unknown ones', async () => {
    (prisma.whiteboard.create as jest.Mock).mockResolvedValue({
      ...board,
      elements: [rect],
      elementCount: 1,
    });

    const result = await service.create('user-1', {
      title: 'Story map',
      elements: [{ ...rect, onclick: 'alert(1)', width: 120.4 }],
      appState: { background: '#fbf7ef', grid: true },
    });

    const saved = (prisma.whiteboard.create as jest.Mock).mock.calls[0][0].data;
    expect(saved.elementCount).toBe(1);
    expect(saved.elements[0]).toEqual({ ...rect, width: 120.4 });
    expect(saved.elements[0]).not.toHaveProperty('onclick');
    expect(saved.appState).toEqual({ background: '#fbf7ef', grid: true });
    expect(result.elementCount).toBe(1);
  });

  it('rejects unknown element types and duplicate ids', async () => {
    await expect(service.create('user-1', { elements: [{ ...rect, type: 'script' }] }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create('user-1', { elements: [rect, { ...rect }] }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.whiteboard.create).not.toHaveBeenCalled();
  });

  it('rejects unsafe colors, bad image sources and bad canvas settings', async () => {
    await expect(service.create('user-1', { elements: [{ ...rect, strokeColor: 'url(javascript:1)' }] }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create('user-1', { elements: [{ ...rect, type: 'image', src: 'https://evil.test/x.png' }] }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create('user-1', { appState: { background: 'red; background:url(x)' } }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.whiteboard.create).not.toHaveBeenCalled();
  });

  it('accepts normalized line points and text elements', async () => {
    (prisma.whiteboard.create as jest.Mock).mockResolvedValue({ ...board });
    const line = { ...rect, id: 'line-1', type: 'arrow', points: [[0, 0], [1, 1]], width: 0, height: 0 };
    const text = { id: 'text-1', type: 'text', x: 0, y: 0, width: 120, height: 28, text: 'Hello', fontSize: 24, fontFamily: 'hand' };

    await service.create('user-1', { elements: [line, text] });

    const saved = (prisma.whiteboard.create as jest.Mock).mock.calls[0][0].data;
    expect(saved.elements[0].points).toEqual([[0, 0], [1, 1]]);
    expect(saved.elements[1]).toMatchObject({ text: 'Hello', fontSize: 24, fontFamily: 'hand' });
    await expect(service.create('user-1', { elements: [{ ...text, text: '' }] }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create('user-1', { elements: [{ ...line, points: [[0, 0], [2, 2]] }] }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks access to a board owned by another user', async () => {
    (prisma.whiteboard.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(service.get('user-2', 'board-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update('user-2', 'board-1', { title: 'Mine' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('user-2', 'board-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.whiteboard.update).not.toHaveBeenCalled();
  });

  it('returns a board only for the owner and updates its element count', async () => {
    (prisma.whiteboard.findFirst as jest.Mock).mockResolvedValue({
      ...board,
      appState: { background: '#fbf7ef', grid: true },
    });
    (prisma.whiteboard.update as jest.Mock).mockResolvedValue({
      ...board,
      title: 'New title',
      elements: [rect],
      elementCount: 1,
      appState: { background: '#fbf7ef', grid: false },
    });

    const result = await service.update('user-1', 'board-1', {
      title: '  New title  ',
      elements: [rect],
      appState: { grid: false },
    });

    expect(prisma.whiteboard.findFirst).toHaveBeenCalledWith({
      where: { id: 'board-1', OR: [{ userId: 'user-1' }, { collaborators: { some: { userId: 'user-1' } } }] },
    });
    expect(prisma.whiteboard.update).toHaveBeenCalledWith({
      where: { id: 'board-1' },
      data: expect.objectContaining({
        title: 'New title',
        elementCount: 1,
        appState: { background: '#fbf7ef', grid: false },
      }),
    });
    expect(result).toMatchObject({ title: 'New title', elementCount: 1, elements: [rect] });
  });

  it('deletes only own boards', async () => {
    (prisma.whiteboard.deleteMany as jest.Mock).mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    await expect(service.remove('user-1', 'board-1')).resolves.toEqual({ success: true });
    await expect(service.remove('user-1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.whiteboard.deleteMany).toHaveBeenCalledWith({ where: { id: 'board-1', userId: 'user-1' } });
  });

  it('creates a share link once and removes it on unshare', async () => {
    (prisma.whiteboard.findFirst as jest.Mock).mockResolvedValue(board);
    (prisma.whiteboard.update as jest.Mock).mockResolvedValue({ ...board, shareToken: 'token-1' });

    const shared = await service.share('user-1', 'board-1');
    const token = (prisma.whiteboard.update as jest.Mock).mock.calls[0][0].data.shareToken;
    expect(typeof token).toBe('string');
    expect(token.length).toBeGreaterThanOrEqual(20);
    expect(shared).toEqual({ shareToken: 'token-1', shared: true });

    (prisma.whiteboard.findFirst as jest.Mock).mockResolvedValue({ ...board, shareToken: 'existing-token' });
    (prisma.whiteboard.update as jest.Mock).mockClear();
    await expect(service.share('user-1', 'board-1')).resolves.toEqual({ shareToken: 'existing-token', shared: true });
    expect(prisma.whiteboard.update).not.toHaveBeenCalled();

    (prisma.whiteboard.update as jest.Mock).mockClear();
    await expect(service.unshare('user-1', 'board-1')).resolves.toEqual({ shared: false });
    expect(prisma.whiteboard.update).toHaveBeenCalledWith({ where: { id: 'board-1' }, data: { shareToken: null } });
  });

  it('lets a collaborator read and update a board but not manage sharing', async () => {
    (prisma.whiteboard.findFirst as jest.Mock).mockResolvedValue(board);
    (prisma.whiteboard.update as jest.Mock).mockResolvedValue({ ...board, title: 'Edited together' });

    const view = await service.get('user-2', 'board-1');
    expect(view).toMatchObject({ title: 'Story map', isOwner: false, shareToken: null });
    await expect(service.update('user-2', 'board-1', { title: 'Edited together' })).resolves.toMatchObject({ title: 'Edited together' });

    (prisma.whiteboard.findFirst as jest.Mock).mockResolvedValue(null);
    await expect(service.share('user-2', 'board-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('invites and removes a collaborator by email', async () => {
    (prisma.whiteboard.findFirst as jest.Mock).mockResolvedValue(board);
    (prisma.user.findFirst as jest.Mock).mockResolvedValueOnce({ id: 'user-2' });
    (prisma.whiteboardCollaborator.upsert as jest.Mock).mockResolvedValue({ id: 'collab-1' });
    (prisma.whiteboardCollaborator.findMany as jest.Mock).mockResolvedValue([
      { id: 'collab-1', userId: 'user-2', createdAt: now, user: { id: 'user-2', email: 'bob@example.com', profile: { name: 'Bob' } } },
    ]);

    const added = await service.addCollaborator('user-1', 'board-1', 'BOB@example.com');
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { email: { equals: 'BOB@example.com', mode: 'insensitive' } },
      select: { id: true },
    });
    expect(prisma.whiteboardCollaborator.upsert).toHaveBeenCalledWith({
      where: { whiteboardId_userId: { whiteboardId: 'board-1', userId: 'user-2' } },
      create: { whiteboardId: 'board-1', userId: 'user-2' },
      update: {},
    });
    expect(added).toEqual([{ id: 'collab-1', userId: 'user-2', email: 'bob@example.com', name: 'Bob', createdAt: now }]);

    await expect(service.removeCollaborator('user-1', 'board-1', 'user-2')).resolves.toEqual(added);
    expect(prisma.whiteboardCollaborator.deleteMany).toHaveBeenCalledWith({ where: { whiteboardId: 'board-1', userId: 'user-2' } });

    (prisma.user.findFirst as jest.Mock).mockResolvedValueOnce({ id: 'user-1' });
    await expect(service.addCollaborator('user-1', 'board-1', 'owner@example.com')).rejects.toBeInstanceOf(BadRequestException);
    (prisma.user.findFirst as jest.Mock).mockResolvedValue(null);
    await expect(service.addCollaborator('user-1', 'board-1', 'nobody@example.com')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('list includes boards shared with a collaborator', async () => {
    (prisma.whiteboard.findMany as jest.Mock).mockResolvedValue([board]);

    const list = await service.list('user-2');

    expect(prisma.whiteboard.findMany).toHaveBeenCalledWith({
      where: { OR: [{ userId: 'user-2' }, { collaborators: { some: { userId: 'user-2' } } }] },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    expect(list[0]).toMatchObject({ id: 'board-1', isOwner: false });
  });

  it('serves a shared board read-only by token', async () => {
    (prisma.whiteboard.findUnique as jest.Mock)
      .mockResolvedValueOnce({ ...board, shareToken: 'token-1', elements: [rect], elementCount: 1 })
      .mockResolvedValueOnce(null);

    const shared = await service.getShared('token-1');
    expect(prisma.whiteboard.findUnique).toHaveBeenCalledWith({ where: { shareToken: 'token-1' } });
    expect(shared).toEqual({
      id: 'board-1',
      title: 'Story map',
      elements: [rect],
      appState: { background: '#ffffff', grid: false },
      updatedAt: now,
    });
    expect(shared).not.toHaveProperty('shareToken');
    await expect(service.getShared('gone')).rejects.toBeInstanceOf(NotFoundException);
  });
});
