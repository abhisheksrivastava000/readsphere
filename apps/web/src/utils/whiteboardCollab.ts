import { useEffect, useRef, useState } from 'react';
import type { BoardAppState, BoardElement } from '../whiteboard/engine';

type CollabBoard = {
  id: string;
  title: string;
  elements: BoardElement[];
  appState: BoardAppState;
};

type CollabSnapshot = {
  title: string;
  elements: BoardElement[];
  appState: BoardAppState;
};

type CollabMessage = {
  type?: string;
  board?: CollabBoard;
  presence?: number;
  count?: number;
  message?: string;
};

type WhiteboardCollab = {
  send: (snapshot: CollabSnapshot) => void;
  close: () => void;
};

function normalizeTitle(title: string) {
  return title.trim() || 'Untitled board';
}

function normalizeSnapshot(snapshot: CollabSnapshot): CollabSnapshot {
  return { ...snapshot, title: normalizeTitle(snapshot.title) };
}

function serialize(snapshot: CollabSnapshot) {
  return JSON.stringify(normalizeSnapshot(snapshot));
}

function connectWhiteboardCollab(
  boardId: string,
  handlers: {
    onStatus: (connected: boolean) => void;
    onPresence: (count: number) => void;
    onBoard: (board: CollabBoard) => void;
    onError: (message: string) => void;
  },
): WhiteboardCollab {
  const token = window.sessionStorage.getItem('readsphere-access-token');
  if (!token) return { send: () => undefined, close: () => undefined };
  const base = (import.meta.env.VITE_API_URL || window.location.origin).replace(/\/+$/, '').replace(/^http/, 'ws');
  let socket: WebSocket | null = null;
  let retry: number | null = null;
  let closed = false;
  let joined = false;

  const connect = () => {
    if (closed) return;
    socket = new WebSocket(`${base}/ws/whiteboards`);
    socket.onopen = () => socket?.send(JSON.stringify({ type: 'join', boardId, token }));
    socket.onmessage = (event) => {
      let message: CollabMessage;
      try {
        message = JSON.parse(String(event.data)) as CollabMessage;
      } catch {
        return;
      }
      if (message.type === 'init' && message.board) {
        joined = true;
        handlers.onStatus(true);
        handlers.onBoard(message.board);
        handlers.onPresence(message.presence ?? 1);
      } else if (message.type === 'board' && message.board) {
        handlers.onBoard(message.board);
      } else if (message.type === 'presence' && typeof message.count === 'number') {
        handlers.onPresence(message.count);
      } else if (message.type === 'error' && message.message) {
        handlers.onError(message.message);
      }
    };
    socket.onclose = () => {
      joined = false;
      handlers.onStatus(false);
      socket = null;
      if (!closed) retry = window.setTimeout(connect, 3000);
    };
    socket.onerror = () => socket?.close();
  };

  connect();
  return {
    send(snapshot) {
      if (socket?.readyState === WebSocket.OPEN && joined) {
        socket.send(JSON.stringify({ type: 'update', ...snapshot }));
      }
    },
    close() {
      closed = true;
      if (retry !== null) window.clearTimeout(retry);
      socket?.close();
      socket = null;
    },
  };
}

export function useWhiteboardCollab({
  boardId,
  enabled,
  title,
  elements,
  appState,
  onRemote,
  onError,
}: {
  boardId: string;
  enabled: boolean;
  title: string;
  elements: BoardElement[];
  appState: BoardAppState;
  onRemote: (board: CollabBoard) => void;
  onError: (message: string) => void;
}) {
  const [live, setLive] = useState(false);
  const [count, setCount] = useState(0);
  const collabRef = useRef<WhiteboardCollab | null>(null);
  const lastSyncRef = useRef('');
  const timerRef = useRef<number | null>(null);
  const snapshotRef = useRef({ title, elements, appState });
  snapshotRef.current = { title, elements, appState };
  const handlersRef = useRef({ onRemote, onError });
  handlersRef.current = { onRemote, onError };

  useEffect(() => {
    if (!enabled || !boardId) return;
    lastSyncRef.current = serialize(snapshotRef.current);
    const collab = connectWhiteboardCollab(boardId, {
      onStatus: setLive,
      onPresence: setCount,
      onBoard: (board) => {
        const next = { ...board, title: normalizeTitle(board.title) };
        lastSyncRef.current = serialize(next);
        handlersRef.current.onRemote(next);
      },
      onError: (message) => handlersRef.current.onError(message),
    });
    collabRef.current = collab;
    return () => {
      collab.close();
      collabRef.current = null;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setLive(false);
      setCount(0);
    };
  }, [enabled, boardId]);

  useEffect(() => {
    if (!enabled || !collabRef.current) return;
    const snapshot = normalizeSnapshot({ title, elements, appState });
    const serialized = JSON.stringify(snapshot);
    if (serialized === lastSyncRef.current) return;
    lastSyncRef.current = serialized;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      collabRef.current?.send(snapshot);
    }, 120);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [enabled, title, elements, appState]);

  return { live, count };
}
