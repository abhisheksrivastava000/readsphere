import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateWhiteboardDto, UpdateWhiteboardDto } from './dto/whiteboard.dto';

const ELEMENT_TYPES = new Set(['rect', 'diamond', 'ellipse', 'arrow', 'line', 'draw', 'text', 'image']);
const FILL_STYLES = new Set(['none', 'hachure', 'cross-hatch', 'solid']);
const STROKE_STYLES = new Set(['solid', 'dashed', 'dotted']);
const FONT_FAMILIES = new Set(['hand', 'normal', 'serif', 'mono']);
const COLOR_PATTERN = /^(#[0-9a-f]{3,8}|transparent)$/i;
const IMAGE_SOURCE_PATTERN = /^(https?:\/\/[^\s]+)?\/space\/media\/[0-9a-f-]{36}$/i;
const MAX_ELEMENTS = 2000;
const MAX_POINTS = 10000;
const MAX_BOARD_BYTES = 2_000_000;
const DEFAULT_APP_STATE = { background: '#ffffff', grid: false };

type BoardAppState = { background: string; grid: boolean };
type CleanElement = Record<string, unknown>;

type WhiteboardRecord = {
  id: string;
  userId: string;
  title: string;
  elements: Prisma.JsonValue;
  appState: Prisma.JsonValue | null;
  elementCount: number;
  shareToken: string | null;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class WhiteboardService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const boards = await this.prisma.whiteboard.findMany({
      where: { OR: [{ userId }, { collaborators: { some: { userId } } }] },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return boards.map((board) => this.toSummary(board, userId));
  }

  async create(userId: string, dto: CreateWhiteboardDto) {
    const elements = dto.elements === undefined ? [] : this.sanitizeElements(dto.elements);
    const appState = dto.appState === undefined ? DEFAULT_APP_STATE : this.sanitizeAppState(dto.appState);
    const board = await this.prisma.whiteboard.create({
      data: {
        userId,
        title: this.normalizeTitle(dto.title),
        elements: elements as Prisma.InputJsonValue,
        appState: appState as Prisma.InputJsonValue,
        elementCount: elements.length,
      },
    });
    return this.toView(board as WhiteboardRecord, userId);
  }

  async get(userId: string, id: string) {
    return this.toView(await this.requireEditable(userId, id), userId);
  }

  async update(userId: string, id: string, dto: UpdateWhiteboardDto) {
    const board = await this.requireEditable(userId, id);
    const data: Prisma.WhiteboardUpdateInput = {};
    if (dto.title !== undefined) data.title = this.normalizeTitle(dto.title);
    if (dto.elements !== undefined) {
      const elements = this.sanitizeElements(dto.elements);
      data.elements = elements as Prisma.InputJsonValue;
      data.elementCount = elements.length;
    }
    if (dto.appState !== undefined) {
      const current = this.currentAppState(board.appState);
      data.appState = this.sanitizeAppState({ ...current, ...dto.appState }) as Prisma.InputJsonValue;
    }
    const updated = await this.prisma.whiteboard.update({ where: { id: board.id }, data });
    return this.toView(updated as WhiteboardRecord, userId);
  }

  async remove(userId: string, id: string) {
    const result = await this.prisma.whiteboard.deleteMany({ where: { id, userId } });
    if (!result.count) throw new NotFoundException('Board not found');
    return { success: true };
  }

  async share(userId: string, id: string) {
    const board = await this.requireOwned(userId, id);
    if (board.shareToken) return { shareToken: board.shareToken, shared: true };
    const shareToken = randomBytes(18).toString('base64url');
    const updated = await this.prisma.whiteboard.update({ where: { id: board.id }, data: { shareToken } });
    return { shareToken: updated.shareToken, shared: true };
  }

  async unshare(userId: string, id: string) {
    const board = await this.requireOwned(userId, id);
    if (board.shareToken) {
      await this.prisma.whiteboard.update({ where: { id: board.id }, data: { shareToken: null } });
    }
    return { shared: false };
  }

  async listCollaborators(userId: string, id: string) {
    await this.requireOwned(userId, id);
    return this.collaboratorsFor(id);
  }

  async addCollaborator(userId: string, id: string, rawEmail: string) {
    await this.requireOwned(userId, id);
    const email = rawEmail.trim();
    const target = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('No ReadSphere account uses that email.');
    if (target.id === userId) throw new BadRequestException('You already own this board.');
    await this.prisma.whiteboardCollaborator.upsert({
      where: { whiteboardId_userId: { whiteboardId: id, userId: target.id } },
      create: { whiteboardId: id, userId: target.id },
      update: {},
    });
    return this.collaboratorsFor(id);
  }

  async removeCollaborator(userId: string, id: string, targetId: string) {
    await this.requireOwned(userId, id);
    await this.prisma.whiteboardCollaborator.deleteMany({ where: { whiteboardId: id, userId: targetId } });
    return this.collaboratorsFor(id);
  }

  private async collaboratorsFor(id: string) {
    const rows = await this.prisma.whiteboardCollaborator.findMany({
      where: { whiteboardId: id },
      include: { user: { select: { id: true, email: true, profile: { select: { name: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      email: row.user.email,
      name: row.user.profile?.name?.trim() || row.user.email.split('@')[0],
      createdAt: row.createdAt,
    }));
  }

  async getShared(token: string) {
    const trimmed = token.trim();
    if (!trimmed || trimmed.length > 100) throw new NotFoundException('Board not found');
    const board = await this.prisma.whiteboard.findUnique({ where: { shareToken: trimmed } });
    if (!board) throw new NotFoundException('This board is not shared, or the link is no longer active.');
    return {
      id: board.id,
      title: board.title,
      elements: Array.isArray(board.elements) ? board.elements : [],
      appState: this.currentAppState(board.appState),
      updatedAt: board.updatedAt,
    };
  }

  private async requireOwned(userId: string, id: string): Promise<WhiteboardRecord> {
    const board = await this.prisma.whiteboard.findFirst({ where: { id, userId } });
    if (!board) throw new NotFoundException('Board not found');
    return board as WhiteboardRecord;
  }

  private async requireEditable(userId: string, id: string): Promise<WhiteboardRecord> {
    const board = await this.prisma.whiteboard.findFirst({
      where: { id, OR: [{ userId }, { collaborators: { some: { userId } } }] },
    });
    if (!board) throw new NotFoundException('Board not found');
    return board as WhiteboardRecord;
  }

  private normalizeTitle(value?: string) {
    const title = (value ?? '').trim();
    if (title.length > 120) throw new BadRequestException('Board title must be 120 characters or fewer.');
    return title || 'Untitled board';
  }

  private currentAppState(value: Prisma.JsonValue | null): BoardAppState {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_APP_STATE };
    try {
      return this.sanitizeAppState(value as Record<string, unknown>);
    } catch {
      return { ...DEFAULT_APP_STATE };
    }
  }

  private sanitizeAppState(input: unknown): BoardAppState {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Canvas settings must be an object.');
    }
    const raw = input as Record<string, unknown>;
    const background = raw.background === undefined ? DEFAULT_APP_STATE.background : raw.background;
    if (typeof background !== 'string' || !COLOR_PATTERN.test(background)) {
      throw new BadRequestException('Choose a valid canvas background color.');
    }
    const grid = raw.grid === undefined ? false : raw.grid;
    if (typeof grid !== 'boolean') throw new BadRequestException('Grid must be true or false.');
    return { background, grid };
  }

  private sanitizeElements(input: unknown): CleanElement[] {
    if (!Array.isArray(input)) throw new BadRequestException('Elements must be a list.');
    if (input.length > MAX_ELEMENTS) {
      throw new BadRequestException(`A board can have at most ${MAX_ELEMENTS} elements.`);
    }
    const seen = new Set<string>();
    const elements = input.map((raw, index) => {
      const element = this.sanitizeElement(raw, index);
      if (seen.has(element.id as string)) {
        throw new BadRequestException('Every element on a board needs a unique id.');
      }
      seen.add(element.id as string);
      return element;
    });
    if (JSON.stringify(elements).length > MAX_BOARD_BYTES) {
      throw new BadRequestException('This board is too large to save. Remove some images or elements.');
    }
    return elements;
  }

  private sanitizeElement(input: unknown, index: number): CleanElement {
    const label = `Element ${index + 1}`;
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException(`${label} is not valid.`);
    }
    const raw = input as Record<string, unknown>;
    if (typeof raw.id !== 'string' || !raw.id.trim() || raw.id.length > 64) {
      throw new BadRequestException(`${label} needs an id.`);
    }
    if (typeof raw.type !== 'string' || !ELEMENT_TYPES.has(raw.type)) {
      throw new BadRequestException(`${label} has an unknown type.`);
    }
    const type = raw.type;
    const element: CleanElement = {
      id: raw.id,
      type,
      x: this.number(raw.x, `${label} x`, -1_000_000, 1_000_000),
      y: this.number(raw.y, `${label} y`, -1_000_000, 1_000_000),
      width: this.number(raw.width, `${label} width`, 0, 1_000_000),
      height: this.number(raw.height, `${label} height`, 0, 1_000_000),
      angle: this.optionalNumber(raw.angle, `${label} angle`, -1000, 1000, 0),
      strokeColor: this.color(raw.strokeColor, `${label} stroke color`, '#1e1e1e'),
      backgroundColor: this.color(raw.backgroundColor, `${label} background color`, 'transparent'),
      fillStyle: this.choice(raw.fillStyle, FILL_STYLES, 'solid', `${label} fill style`),
      strokeWidth: this.optionalNumber(raw.strokeWidth, `${label} stroke width`, 1, 32, 2),
      strokeStyle: this.choice(raw.strokeStyle, STROKE_STYLES, 'solid', `${label} stroke style`),
      opacity: this.optionalNumber(raw.opacity, `${label} opacity`, 0, 1, 1),
      roughness: this.optionalNumber(raw.roughness, `${label} roughness`, 0, 3, 1),
      seed: Math.trunc(this.optionalNumber(raw.seed, `${label} seed`, 0, 2_147_483_647, 1)),
    };

    if (type === 'text') {
      if (typeof raw.text !== 'string' || !raw.text.trim() || raw.text.length > 5000) {
        throw new BadRequestException(`${label} needs text of 1 to 5000 characters.`);
      }
      element.text = raw.text;
      element.fontSize = this.optionalNumber(raw.fontSize, `${label} font size`, 8, 300, 20);
      element.fontFamily = this.choice(raw.fontFamily, FONT_FAMILIES, 'hand', `${label} font family`);
    } else if (type === 'image') {
      if (typeof raw.src !== 'string' || raw.src.length > 500 || !IMAGE_SOURCE_PATTERN.test(raw.src)) {
        throw new BadRequestException(`${label} needs an uploaded image.`);
      }
      element.src = raw.src;
      if (typeof raw.name === 'string') element.name = raw.name.slice(0, 200);
    } else if (type === 'line' || type === 'arrow' || type === 'draw') {
      const points = this.points(raw.points, `${label} points`, type === 'draw' ? MAX_POINTS : 2);
      if (points.length < 2) throw new BadRequestException(`${label} needs at least two points.`);
      element.points = points;
    } else if (['rect', 'diamond', 'ellipse'].includes(type) && (element.width as number) < 1 && (element.height as number) < 1) {
      throw new BadRequestException(`${label} needs a width or height.`);
    }
    return element;
  }

  private points(value: unknown, label: string, max: number): number[][] {
    if (!Array.isArray(value) || value.length > max) {
      throw new BadRequestException(`${label} must be a list of up to ${max} points.`);
    }
    return value.map((point) => {
      if (!Array.isArray(point) || point.length !== 2) {
        throw new BadRequestException(`${label} contain invalid coordinates.`);
      }
      return [
        this.number(point[0], label, 0, 1),
        this.number(point[1], label, 0, 1),
      ];
    });
  }

  private number(value: unknown, label: string, min: number, max: number) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new BadRequestException(`${label} is out of range.`);
    }
    return value;
  }

  private optionalNumber(value: unknown, label: string, min: number, max: number, fallback: number) {
    if (value === undefined || value === null) return fallback;
    return this.number(value, label, min, max);
  }

  private color(value: unknown, label: string, fallback: string) {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== 'string' || !COLOR_PATTERN.test(value)) {
      throw new BadRequestException(`${label} must be a hex color or transparent.`);
    }
    return value;
  }

  private choice(value: unknown, allowed: Set<string>, fallback: string, label: string) {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== 'string' || !allowed.has(value)) {
      throw new BadRequestException(`${label} is not supported.`);
    }
    return value;
  }

  private toSummary(board: WhiteboardRecord, viewerId: string) {
    return {
      id: board.id,
      title: board.title,
      elementCount: board.elementCount,
      shared: Boolean(board.shareToken),
      isOwner: board.userId === viewerId,
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    };
  }

  private toView(board: WhiteboardRecord, viewerId: string) {
    return {
      ...this.toSummary(board, viewerId),
      elements: Array.isArray(board.elements) ? board.elements : [],
      appState: this.currentAppState(board.appState),
      shareToken: board.userId === viewerId ? board.shareToken : null,
    };
  }
}
