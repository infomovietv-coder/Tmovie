interface CloudflareWebSocket extends WebSocket {
  accept(): void;
}

interface DurableObjectStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
}

interface DurableObjectState {
  storage: DurableObjectStorage;
}

declare const WebSocketPair: {
  new (): { 0: CloudflareWebSocket; 1: CloudflareWebSocket };
};

export interface WatchPartyParticipant {
  id: string;
  name: string;
  isHost: boolean;
  joinedAt: number;
}

export interface WatchPartyState {
  roomCode: string;
  mediaId: number;
  mediaType: 'movie' | 'tv';
  seasonNumber: number;
  episodeNumber: number;
  isPlaying: boolean;
  position: number;
  updatedAt: number;
}

interface Env {
  DB?: unknown;
}

export class WatchPartyRoom {
  private state: DurableObjectState;
  private sessions = new Map<CloudflareWebSocket, WatchPartyParticipant>();
  private roomState: WatchPartyState | null = null;

  constructor(state: DurableObjectState, _env: Env) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const url = new URL(request.url);
    const roomCode = url.searchParams.get('room') || 'UNKNOWN';
    const participantName = (url.searchParams.get('name') || 'Guest').slice(0, 32);
    const mediaId = Number(url.searchParams.get('mediaId') || 0);
    const mediaType = url.searchParams.get('mediaType') === 'tv' ? 'tv' : 'movie';
    const seasonNumber = Number(url.searchParams.get('season') || 0);
    const episodeNumber = Number(url.searchParams.get('episode') || 0);

    if (!this.roomState) {
      const stored = await this.state.storage.get<WatchPartyState>('roomState');
      this.roomState = stored || {
        roomCode,
        mediaId,
        mediaType,
        seasonNumber,
        episodeNumber,
        isPlaying: false,
        position: 0,
        updatedAt: Date.now(),
      };
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const participant: WatchPartyParticipant = {
      id: crypto.randomUUID(),
      name: participantName,
      isHost: this.sessions.size === 0,
      joinedAt: Date.now(),
    };
    this.sessions.set(server, participant);

    server.send(
      JSON.stringify({
        type: 'party:init',
        participant,
        state: this.roomState,
        participants: Array.from(this.sessions.values()),
      })
    );

    this.broadcast(
      {
        type: 'party:participants',
        participants: Array.from(this.sessions.values()),
      },
      server
    );

    server.addEventListener('message', async (event: MessageEvent) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (!this.roomState) return;
        if (msg.type === 'party:sync') {
          this.roomState = {
            ...this.roomState,
            isPlaying: Boolean(msg.isPlaying),
            position: Math.max(0, Number(msg.position) || 0),
            updatedAt: Date.now(),
          };
          await this.state.storage.put('roomState', this.roomState);
          this.broadcast(
            {
              type: 'party:sync',
              isPlaying: this.roomState.isPlaying,
              position: this.roomState.position,
              senderId: participant.id,
              senderName: participant.name,
              updatedAt: this.roomState.updatedAt,
            },
            server
          );
        } else if (msg.type === 'party:chat' && typeof msg.text === 'string') {
          const text = msg.text.trim().slice(0, 240);
          if (text) {
            this.broadcast({
              type: 'party:chat',
              id: crypto.randomUUID(),
              senderName: participant.name,
              text,
              createdAt: Date.now(),
            });
          }
        }
      } catch {
        // Ignore malformed WebSocket messages
      }
    });

    const cleanup = () => {
      if (this.sessions.delete(server)) {
        this.broadcast({
          type: 'party:participants',
          participants: Array.from(this.sessions.values()),
        });
      }
    };

    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: WebSocket });
  }

  private broadcast(payload: unknown, exclude?: CloudflareWebSocket) {
    const serialized = JSON.stringify(payload);
    for (const ws of this.sessions.keys()) {
      if (ws === exclude) continue;
      try {
        ws.send(serialized);
      } catch {
        this.sessions.delete(ws);
      }
    }
  }
}
