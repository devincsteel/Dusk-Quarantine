import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 100;
const MAX_PLAYERS_PER_ROOM = 4;
const MAX_PAYLOAD_BYTES = 64 * 1024;
const RATE_WINDOW_MS = 1000;
const MAX_MSGS_PER_WINDOW = 95;
const ROOM_IDLE_TTL_MS = 30 * 60 * 1000;

interface RoomMember {
  clientId: string;
  slotIndex: number;
  displayName: string;
  characterId: string;
  isHost: boolean;
  ws: WebSocket;
}

interface CoopRoom {
  code: string;
  phase: 'lobby' | 'playing';
  floor: number;
  wave: number;
  hostId: string;
  members: Map<string, RoomMember>;
  lastActivityAt: number;
}

interface SocketMeta {
  clientId: string;
  roomCode: string | null;
  windowStart: number;
  windowCount: number;
  alive: boolean;
}

const rooms = new Map<string, CoopRoom>();
const socketMeta = new WeakMap<WebSocket, SocketMeta>();

function sanitizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 8) return null;
  return cleaned;
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Survivor';
  const cleaned = raw.replace(/[\x00-\x1f\x7f<>]/g, '').trim().slice(0, 20);
  return cleaned || 'Survivor';
}

function sanitizeCharId(raw: unknown): string {
  if (typeof raw !== 'string') return 'vance_warden';
  const cleaned = raw.replace(/[^a-z0-9_]/gi, '').slice(0, 32);
  return cleaned || 'vance_warden';
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 30; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function serializeRoom(room: CoopRoom) {
  const members = Array.from(room.members.values())
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((m) => ({
      clientId: m.clientId,
      slotIndex: m.slotIndex,
      displayName: m.displayName,
      characterId: m.characterId,
      isHost: m.clientId === room.hostId,
    }));
  return {
    code: room.code,
    phase: room.phase,
    floor: room.floor,
    wave: room.wave,
    hostId: room.hostId,
    members,
  };
}

function safeSend(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: CoopRoom, payload: unknown, excludeClientId?: string) {
  const encoded = JSON.stringify(payload);
  for (const member of room.members.values()) {
    if (excludeClientId && member.clientId === excludeClientId) continue;
    if (member.ws.readyState === WebSocket.OPEN) {
      member.ws.send(encoded);
    }
  }
}

function allocateSlot(room: CoopRoom): number | null {
  const used = new Set<number>();
  for (const m of room.members.values()) used.add(m.slotIndex);
  for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) {
    if (!used.has(i)) return i;
  }
  return null;
}

function leaveCurrentRoom(ws: WebSocket) {
  const meta = socketMeta.get(ws);
  if (!meta || !meta.roomCode) return;

  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  const departing = room.members.get(meta.clientId);
  room.members.delete(meta.clientId);

  if (room.members.size === 0) {
    rooms.delete(room.code);
    return;
  }

  let promotedHostId: string | null = null;
  if (room.hostId === meta.clientId) {
    const nextMember = Array.from(room.members.values()).sort(
      (a, b) => a.slotIndex - b.slotIndex
    )[0];
    if (nextMember) {
      room.hostId = nextMember.clientId;
      nextMember.isHost = true;
      promotedHostId = nextMember.clientId;
    }
  }

  room.lastActivityAt = Date.now();
  broadcastRoom(room, {
    type: 'room_state',
    room: serializeRoom(room),
    event: departing
      ? {
          kind: 'member_left',
          slotIndex: departing.slotIndex,
          displayName: departing.displayName,
          promotedHostId,
        }
      : undefined,
  });
}

function pruneIdleRooms() {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.members.size === 0 || now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
      rooms.delete(code);
    }
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws/coop',
    maxPayload: MAX_PAYLOAD_BYTES,
  });

  const heartbeatInterval = setInterval(() => {
    pruneIdleRooms();
    for (const ws of wss.clients) {
      const meta = socketMeta.get(ws);
      if (!meta) continue;
      if (!meta.alive) {
        leaveCurrentRoom(ws);
        ws.terminate();
        continue;
      }
      meta.alive = false;
      ws.ping();
    }
  }, 20000);

  wss.on('close', () => clearInterval(heartbeatInterval));

  wss.on('connection', (ws) => {
    const clientId = crypto.randomBytes(8).toString('hex');
    const meta: SocketMeta = {
      clientId,
      roomCode: null,
      windowStart: Date.now(),
      windowCount: 0,
      alive: true,
    };
    socketMeta.set(ws, meta);

    safeSend(ws, { type: 'welcome', clientId });

    ws.on('pong', () => {
      meta.alive = true;
    });

    ws.on('message', (rawBuf) => {
      meta.alive = true;
      const now = Date.now();
      if (now - meta.windowStart > RATE_WINDOW_MS) {
        meta.windowStart = now;
        meta.windowCount = 0;
      }
      meta.windowCount++;
      if (meta.windowCount > MAX_MSGS_PER_WINDOW) {
        return;
      }

      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(rawBuf.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'ping') {
        safeSend(ws, { type: 'pong', t: typeof msg.t === 'number' ? msg.t : now });
        return;
      }

      if (type === 'host_room') {
        pruneIdleRooms();
        if (rooms.size >= MAX_ROOMS) {
          safeSend(ws, {
            type: 'room_error',
            message: 'Server room capacity reached. Try again shortly.',
          });
          return;
        }
        leaveCurrentRoom(ws);
        const code = generateRoomCode();
        const member: RoomMember = {
          clientId,
          slotIndex: 0,
          displayName: sanitizeName(msg.displayName),
          characterId: sanitizeCharId(msg.characterId),
          isHost: true,
          ws,
        };
        const room: CoopRoom = {
          code,
          phase: 'lobby',
          floor: 1,
          wave: 1,
          hostId: clientId,
          members: new Map([[clientId, member]]),
          lastActivityAt: now,
        };
        rooms.set(code, room);
        meta.roomCode = code;
        safeSend(ws, {
          type: 'room_joined',
          clientId,
          slotIndex: 0,
          isHost: true,
          room: serializeRoom(room),
        });
        return;
      }

      if (type === 'join_room') {
        const code = sanitizeCode(msg.code);
        if (!code) {
          safeSend(ws, {
            type: 'room_error',
            message: 'Enter a valid 6-character room code.',
          });
          return;
        }
        const room = rooms.get(code);
        if (!room) {
          safeSend(ws, {
            type: 'room_error',
            message: `Room "${code}" was not found. Double-check the code.`,
          });
          return;
        }
        if (room.members.size >= MAX_PLAYERS_PER_ROOM) {
          safeSend(ws, {
            type: 'room_error',
            message: `Room "${code}" is already full (4/4 players).`,
          });
          return;
        }
        leaveCurrentRoom(ws);
        const slotIndex = allocateSlot(room);
        if (slotIndex === null) {
          safeSend(ws, {
            type: 'room_error',
            message: `Room "${code}" has no open slots.`,
          });
          return;
        }
        const member: RoomMember = {
          clientId,
          slotIndex,
          displayName: sanitizeName(msg.displayName),
          characterId: sanitizeCharId(msg.characterId),
          isHost: false,
          ws,
        };
        room.members.set(clientId, member);
        room.lastActivityAt = now;
        meta.roomCode = code;

        const roomSnapshot = serializeRoom(room);
        safeSend(ws, {
          type: 'room_joined',
          clientId,
          slotIndex,
          isHost: false,
          dropIn: room.phase === 'playing',
          room: roomSnapshot,
        });

        broadcastRoom(
          room,
          {
            type: 'room_state',
            room: roomSnapshot,
            event: {
              kind: room.phase === 'playing' ? 'member_drop_in' : 'member_joined',
              slotIndex,
              displayName: member.displayName,
              characterId: member.characterId,
            },
          },
          clientId
        );

        // If joining mid-run, alert host immediately so host spawns & syncs full world state
        if (room.phase === 'playing') {
          const host = room.members.get(room.hostId);
          if (host) {
            safeSend(host.ws, {
              type: 'peer_drop_in',
              clientId,
              slotIndex,
              displayName: member.displayName,
              characterId: member.characterId,
            });
          }
        }
        return;
      }

      if (type === 'leave_room') {
        leaveCurrentRoom(ws);
        safeSend(ws, { type: 'room_left' });
        return;
      }

      // Remaining messages require active room membership
      if (!meta.roomCode) return;
      const room = rooms.get(meta.roomCode);
      if (!room) {
        meta.roomCode = null;
        return;
      }
      const sender = room.members.get(clientId);
      if (!sender) return;
      room.lastActivityAt = now;

      if (type === 'update_character') {
        sender.characterId = sanitizeCharId(msg.characterId);
        broadcastRoom(room, {
          type: 'room_state',
          room: serializeRoom(room),
        });
        return;
      }

      if (type === 'start_run') {
        if (room.hostId !== clientId) return;
        room.phase = 'playing';
        room.floor = 1;
        room.wave = 1;
        broadcastRoom(room, {
          type: 'run_started',
          room: serializeRoom(room),
        });
        return;
      }

      if (type === 'return_lobby') {
        if (room.hostId !== clientId) return;
        room.phase = 'lobby';
        broadcastRoom(room, {
          type: 'returned_lobby',
          room: serializeRoom(room),
        });
        return;
      }

      if (type === 'world_snapshot') {
        if (room.hostId !== clientId) return;
        const snap = msg.snapshot;
        if (!snap || typeof snap !== 'object') return;
        const snapObj = snap as Record<string, unknown>;
        if (typeof snapObj.floor === 'number') room.floor = snapObj.floor;
        if (typeof snapObj.wave === 'number') room.wave = snapObj.wave;
        broadcastRoom(
          room,
          {
            type: 'world_snapshot',
            snapshot: snap,
          },
          clientId
        );
        return;
      }

      if (type === 'player_state') {
        const state = msg.state;
        if (!state || typeof state !== 'object') return;
        broadcastRoom(
          room,
          {
            type: 'player_state',
            slotIndex: sender.slotIndex,
            clientId,
            state,
          },
          clientId
        );
        return;
      }

      if (type === 'combat_event') {
        const event = msg.event;
        if (!event || typeof event !== 'object') return;
        broadcastRoom(
          room,
          {
            type: 'combat_event',
            fromSlot: sender.slotIndex,
            clientId,
            event,
          },
          clientId
        );
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws);
    });

    ws.on('error', () => {
      leaveCurrentRoom(ws);
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Deadsector server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Deadsector server:', err);
  process.exit(1);
});
