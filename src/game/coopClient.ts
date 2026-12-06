import {
  CoopCombatEvent,
  CoopConnectionStatus,
  CoopPlayerNetState,
  CoopRoomState,
  CoopWorldSnapshot,
} from './types';

export interface CoopClientCallbacks {
  onStatusChange?: (status: CoopConnectionStatus) => void;
  onRoomUpdate?: (
    room: CoopRoomState | null,
    meta: {
      clientId: string | null;
      localSlotIndex: number;
      isHost: boolean;
      dropIn?: boolean;
      notice?: string;
    }
  ) => void;
  onRunStarted?: (room: CoopRoomState) => void;
  onReturnedLobby?: (room: CoopRoomState) => void;
  onPeerDropIn?: (peer: {
    clientId: string;
    slotIndex: number;
    displayName: string;
    characterId: string;
  }) => void;
  onWorldSnapshot?: (snapshot: CoopWorldSnapshot) => void;
  onPlayerState?: (slotIndex: number, state: CoopPlayerNetState) => void;
  onCombatEvent?: (fromSlot: number, event: CoopCombatEvent) => void;
  onError?: (message: string) => void;
}

export class CoopClient {
  private ws: WebSocket | null = null;
  private status: CoopConnectionStatus = 'offline';
  private clientId: string | null = null;
  private localSlotIndex = 0;
  private isHost = false;
  private room: CoopRoomState | null = null;
  private callbacks: CoopClientCallbacks = {};
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private pendingAction: (() => void) | null = null;
  private lastJoinCreds: {
    code: string;
    displayName: string;
    characterId: string;
  } | null = null;
  private intentionalClose = false;

  public setCallbacks(cbs: CoopClientCallbacks) {
    this.callbacks = cbs;
  }

  public getStatus(): CoopConnectionStatus {
    return this.status;
  }

  public getRoom(): CoopRoomState | null {
    return this.room;
  }

  public getLocalSlotIndex(): number {
    return this.localSlotIndex;
  }

  public getIsHost(): boolean {
    return this.isHost;
  }

  public getClientId(): string | null {
    return this.clientId;
  }

  private setStatus(next: CoopConnectionStatus) {
    if (this.status === next) return;
    this.status = next;
    this.callbacks.onStatusChange?.(next);
  }

  private buildWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/coop`;
  }

  private ensureSocket(onOpenAction: () => void) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      onOpenAction();
      return;
    }
    this.pendingAction = onOpenAction;
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }

    this.intentionalClose = false;
    this.setStatus('connecting');

    try {
      const ws = new WebSocket(this.buildWsUrl());
      this.ws = ws;

      ws.onopen = () => {
        this.setStatus('connected');
        this.startPing();
        const action = this.pendingAction;
        this.pendingAction = null;
        action?.();
      };

      ws.onmessage = (evt) => {
        this.handleRawMessage(String(evt.data));
      };

      ws.onerror = () => {
        this.callbacks.onError?.('Could not reach co-op server. Check your connection.');
      };

      ws.onclose = () => {
        this.stopPing();
        this.ws = null;
        if (this.intentionalClose) {
          this.setStatus('offline');
          return;
        }
        // Auto-reconnect if we were inside a room
        if (this.room && this.lastJoinCreds) {
          this.setStatus('reconnecting');
          if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = window.setTimeout(() => {
            if (!this.lastJoinCreds) return;
            const creds = this.lastJoinCreds;
            this.joinRoom(creds.code, creds.displayName, creds.characterId);
          }, 1800);
        } else {
          this.setStatus('offline');
        }
      };
    } catch {
      this.setStatus('offline');
      this.callbacks.onError?.('WebSocket co-op connection failed.');
    }
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.sendRaw({ type: 'ping', t: Date.now() });
    }, 12000);
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private sendRaw(payload: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public hostRoom(displayName: string, characterId: string) {
    this.lastJoinCreds = null;
    this.ensureSocket(() => {
      this.sendRaw({ type: 'host_room', displayName, characterId });
    });
  }

  public joinRoom(code: string, displayName: string, characterId: string) {
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) {
      this.callbacks.onError?.('Enter a valid 6-character room code.');
      return;
    }
    this.lastJoinCreds = { code: clean, displayName, characterId };
    this.ensureSocket(() => {
      this.sendRaw({ type: 'join_room', code: clean, displayName, characterId });
    });
  }

  public leaveRoom() {
    this.intentionalClose = true;
    this.lastJoinCreds = null;
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.sendRaw({ type: 'leave_room' });
    this.room = null;
    this.isHost = false;
    this.localSlotIndex = 0;
    this.stopPing();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.setStatus('offline');
    this.callbacks.onRoomUpdate?.(null, {
      clientId: this.clientId,
      localSlotIndex: 0,
      isHost: false,
    });
  }

  public updateCharacter(characterId: string) {
    if (!this.room) return;
    if (this.lastJoinCreds) this.lastJoinCreds.characterId = characterId;
    this.sendRaw({ type: 'update_character', characterId });
  }

  public startRun() {
    if (!this.room || !this.isHost) return;
    this.sendRaw({ type: 'start_run' });
  }

  public returnLobby() {
    if (!this.room || !this.isHost) return;
    this.sendRaw({ type: 'return_lobby' });
  }

  public sendWorldSnapshot(snapshot: CoopWorldSnapshot) {
    if (!this.room || !this.isHost) return;
    this.sendRaw({ type: 'world_snapshot', snapshot });
  }

  public sendPlayerState(state: CoopPlayerNetState) {
    if (!this.room) return;
    this.sendRaw({ type: 'player_state', state });
  }

  public sendCombatEvent(event: CoopCombatEvent) {
    if (!this.room) return;
    this.sendRaw({ type: 'combat_event', event });
  }

  private handleRawMessage(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type;
    if (type === 'welcome' && typeof msg.clientId === 'string') {
      this.clientId = msg.clientId;
      return;
    }

    if (type === 'room_error' && typeof msg.message === 'string') {
      this.callbacks.onError?.(msg.message);
      return;
    }

    if (type === 'room_joined' && msg.room && typeof msg.room === 'object') {
      const room = msg.room as CoopRoomState;
      this.room = room;
      if (typeof msg.clientId === 'string') this.clientId = msg.clientId;
      if (typeof msg.slotIndex === 'number') this.localSlotIndex = msg.slotIndex;
      this.isHost = Boolean(msg.isHost);
      const dropIn = Boolean(msg.dropIn);
      this.callbacks.onRoomUpdate?.(room, {
        clientId: this.clientId,
        localSlotIndex: this.localSlotIndex,
        isHost: this.isHost,
        dropIn,
        notice: dropIn
          ? `Dropped into Room ${room.code} (Floor ${room.floor})`
          : this.isHost
            ? `Hosting Room ${room.code}`
            : `Joined Room ${room.code}`,
      });
      return;
    }

    if (type === 'room_state' && msg.room && typeof msg.room === 'object') {
      const room = msg.room as CoopRoomState;
      this.room = room;
      this.isHost = room.hostId === this.clientId;
      const selfMember = room.members.find((m) => m.clientId === this.clientId);
      if (selfMember) this.localSlotIndex = selfMember.slotIndex;

      let notice: string | undefined;
      const evt = msg.event as
        | {
            kind?: string;
            displayName?: string;
            promotedHostId?: string | null;
          }
        | undefined;
      if (evt?.kind === 'member_joined') {
        notice = `${evt.displayName ?? 'A friend'} joined the squad`;
      } else if (evt?.kind === 'member_drop_in') {
        notice = `${evt.displayName ?? 'A friend'} dropped into the fight!`;
      } else if (evt?.kind === 'member_left') {
        notice =
          evt.promotedHostId === this.clientId
            ? `${evt.displayName ?? 'Host'} left — you are now Host`
            : `${evt.displayName ?? 'A survivor'} left the squad`;
      }

      this.callbacks.onRoomUpdate?.(room, {
        clientId: this.clientId,
        localSlotIndex: this.localSlotIndex,
        isHost: this.isHost,
        notice,
      });
      return;
    }

    if (type === 'room_left') {
      this.room = null;
      this.isHost = false;
      this.localSlotIndex = 0;
      this.callbacks.onRoomUpdate?.(null, {
        clientId: this.clientId,
        localSlotIndex: 0,
        isHost: false,
      });
      return;
    }

    if (type === 'run_started' && msg.room && typeof msg.room === 'object') {
      const room = msg.room as CoopRoomState;
      this.room = room;
      this.callbacks.onRunStarted?.(room);
      return;
    }

    if (type === 'returned_lobby' && msg.room && typeof msg.room === 'object') {
      const room = msg.room as CoopRoomState;
      this.room = room;
      this.callbacks.onReturnedLobby?.(room);
      return;
    }

    if (type === 'peer_drop_in') {
      if (
        typeof msg.clientId === 'string' &&
        typeof msg.slotIndex === 'number' &&
        typeof msg.displayName === 'string' &&
        typeof msg.characterId === 'string'
      ) {
        this.callbacks.onPeerDropIn?.({
          clientId: msg.clientId,
          slotIndex: msg.slotIndex,
          displayName: msg.displayName,
          characterId: msg.characterId,
        });
      }
      return;
    }

    if (type === 'world_snapshot' && msg.snapshot && typeof msg.snapshot === 'object') {
      this.callbacks.onWorldSnapshot?.(msg.snapshot as CoopWorldSnapshot);
      return;
    }

    if (
      type === 'player_state' &&
      typeof msg.slotIndex === 'number' &&
      msg.state &&
      typeof msg.state === 'object'
    ) {
      this.callbacks.onPlayerState?.(msg.slotIndex, msg.state as CoopPlayerNetState);
      return;
    }

    if (
      type === 'combat_event' &&
      typeof msg.fromSlot === 'number' &&
      msg.event &&
      typeof msg.event === 'object'
    ) {
      this.callbacks.onCombatEvent?.(msg.fromSlot, msg.event as CoopCombatEvent);
    }
  }

  public dispose() {
    this.leaveRoom();
  }
}

export const coopClient = new CoopClient();
