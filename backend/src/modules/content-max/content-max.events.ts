import { Injectable } from '@nestjs/common';
import { SyncState, Totals, VideoStatus } from './content-max.types';

export type ContentMaxEvent =
  | { type: 'source'; sourceId: string; totals: Totals; added: number; sync: SyncState; lastCheckedAt: string }
  | { type: 'progress'; videoKey: string; videoId: string; status: VideoStatus; watchedPct: number };

interface Client {
  userId: string;
  sourceId: string;
  send: (event: ContentMaxEvent) => void;
}

/** Everyone who has Content Max on screen right now. */
@Injectable()
export class ContentMaxEvents {
  private readonly clients = new Set<Client>();

  public subscribe(userId: string, sourceId: string, send: Client['send']): () => void {
    const client = { userId, sourceId, send };
    this.clients.add(client);
    return () => void this.clients.delete(client);
  }

  public emit(userId: string, event: ContentMaxEvent): void {
    for (const client of this.clients) if (client.userId === userId) client.send(event);
  }

  public isOpen(sourceId: string): boolean {
    return [...this.clients].some((client) => client.sourceId === sourceId);
  }

  public isConnected(userId: string): boolean {
    return [...this.clients].some((client) => client.userId === userId);
  }
}
