import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { IncomingMessage, Server } from 'node:http';
import { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateWhiteboardDto } from './dto/whiteboard.dto';
import { WhiteboardService } from './whiteboard.service';

const WS_PATH = '/ws/whiteboards';

type ClientInfo = { boardId: string; userId: string };

@Injectable()
export class WhiteboardGateway implements OnModuleInit, OnModuleDestroy {
  private wss?: WebSocketServer;
  private server?: Server;
  private readonly clients = new Map<WebSocket, ClientInfo>();

  constructor(
    private readonly host: HttpAdapterHost,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly whiteboards: WhiteboardService,
  ) {}

  onModuleInit() {
    const server = this.host.httpAdapter?.getHttpServer?.() as Server | undefined;
    if (!server) return;
    this.server = server;
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on('connection', (ws) => this.onConnection(ws));
    server.on('upgrade', this.onUpgrade);
  }

  onModuleDestroy() {
    this.server?.off('upgrade', this.onUpgrade);
    for (const client of this.wss?.clients ?? []) client.terminate();
    this.wss?.close();
    this.clients.clear();
  }

  private onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname !== WS_PATH) return;
    this.wss?.handleUpgrade(request, socket, head, (ws) => this.wss?.emit('connection', ws, request));
  };

  private onConnection(ws: WebSocket) {
    ws.on('message', (data) => {
      void this.onMessage(ws, data.toString()).catch((error: unknown) => {
        this.send(ws, { type: 'error', message: error instanceof Error ? error.message : 'Whiteboard sync failed.' });
      });
    });
    ws.on('close', () => this.leave(ws));
    ws.on('error', () => this.leave(ws));
  }

  private async onMessage(ws: WebSocket, raw: string) {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new Error('Invalid message.');
    }
    if (message.type === 'join') {
      if (typeof message.boardId !== 'string' || typeof message.token !== 'string') {
        throw new Error('Join needs a board and a token.');
      }
      const payload = await this.jwt.verifyAsync<{ sub?: string }>(message.token);
      if (!payload.sub) throw new Error('Invalid session.');
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { isBlocked: true } });
      if (!user || user.isBlocked) throw new Error('This account cannot edit boards.');
      const board = await this.whiteboards.get(payload.sub, message.boardId);
      this.leave(ws);
      this.clients.set(ws, { boardId: message.boardId, userId: payload.sub });
      this.send(ws, { type: 'init', board, presence: this.roomSize(message.boardId) });
      this.broadcastPresence(message.boardId);
      return;
    }
    if (message.type === 'update') {
      const client = this.clients.get(ws);
      if (!client) throw new Error('Join a board first.');
      const dto = this.readUpdate(message);
      const board = await this.whiteboards.update(client.userId, client.boardId, dto);
      for (const peer of this.clients.keys()) {
        if (peer !== ws && this.clients.get(peer)?.boardId === client.boardId) {
          this.send(peer, { type: 'board', board });
        }
      }
    }
  }

  private readUpdate(message: Record<string, unknown>): UpdateWhiteboardDto {
    const dto: UpdateWhiteboardDto = {};
    if (message.title !== undefined) {
      if (typeof message.title !== 'string') throw new Error('Board title must be text.');
      dto.title = message.title;
    }
    if (message.elements !== undefined) {
      if (!Array.isArray(message.elements)) throw new Error('Elements must be a list.');
      dto.elements = message.elements;
    }
    if (message.appState !== undefined) {
      if (!message.appState || typeof message.appState !== 'object' || Array.isArray(message.appState)) {
        throw new Error('Canvas settings must be an object.');
      }
      dto.appState = message.appState as Record<string, unknown>;
    }
    return dto;
  }

  private leave(ws: WebSocket) {
    const client = this.clients.get(ws);
    if (!client) return;
    this.clients.delete(ws);
    this.broadcastPresence(client.boardId);
  }

  private roomSize(boardId: string) {
    let size = 0;
    for (const client of this.clients.values()) if (client.boardId === boardId) size += 1;
    return size;
  }

  private broadcastPresence(boardId: string) {
    const message = JSON.stringify({ type: 'presence', count: this.roomSize(boardId) });
    for (const [peer, client] of this.clients) {
      if (client.boardId === boardId && peer.readyState === WebSocket.OPEN) peer.send(message);
    }
  }

  private send(ws: WebSocket, message: unknown) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  }
}
