import { DatabaseSync } from 'node:sqlite';

export interface StoredEvent {
  id: string;
  type: string;
  startedAt: string;
  endedAt: string | null;
  confidence: number;
  alerted: boolean;
  /** Only for system events: what went wrong. */
  reason: string | null;
  /** Only for forbidden-zone events: the name of the zone the dog is in. */
  zone: string | null;
}

interface Row {
  id: string;
  type: string;
  started_at: string;
  ended_at: string | null;
  confidence: number;
  alerted: number;
  reason: string | null;
  zone: string | null;
}

const toEvent = (row: Row): StoredEvent => ({
  id: row.id,
  type: row.type,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  confidence: row.confidence,
  alerted: row.alerted === 1,
  reason: row.reason,
  zone: row.zone,
});

export function createEventStore(databasePath: string) {
  const db = new DatabaseSync(databasePath);
  db.exec(`
    create table if not exists events (
      id text primary key,
      type text not null,
      started_at text not null,
      ended_at text,
      confidence real not null,
      alerted integer not null default 0,
      reason text,
      zone text
    );
    create table if not exists sessions (
      id integer primary key autoincrement,
      started_at text not null,
      ended_at text
    );
  `);
  // Databases made before zones existed lack the column.
  const columns = db.prepare('pragma table_info(events)').all() as unknown as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'zone')) db.exec('alter table events add column zone text');

  return {
    insert(event: StoredEvent) {
      db.prepare(
        'insert into events (id, type, started_at, ended_at, confidence, alerted, reason, zone) values (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        event.id,
        event.type,
        event.startedAt,
        event.endedAt,
        event.confidence,
        event.alerted ? 1 : 0,
        event.reason,
        event.zone,
      );
    },
    get(id: string): StoredEvent | undefined {
      const row = db.prepare('select * from events where id = ?').get(id) as unknown as Row | undefined;
      return row && toEvent(row);
    },
    update(id: string, changes: { endedAt?: string; confidence?: number }) {
      db.prepare('update events set ended_at = coalesce(?, ended_at), confidence = coalesce(?, confidence) where id = ?').run(
        changes.endedAt ?? null,
        changes.confidence ?? null,
        id,
      );
    },
    markAlerted(id: string) {
      db.prepare('update events set alerted = 1 where id = ?').run(id);
    },
    startSession(startedAt: string): number {
      const result = db.prepare('insert into sessions (started_at) values (?)').run(startedAt);
      return Number(result.lastInsertRowid);
    },
    /** Ends the session and every event still open: nothing can still be going on once it stops. */
    endSession(id: number, endedAt: string) {
      db.prepare('update sessions set ended_at = ? where id = ?').run(endedAt, id);
      db.prepare('update events set ended_at = ? where ended_at is null').run(endedAt);
    },
    list(): StoredEvent[] {
      const rows = db.prepare('select * from events order by started_at desc').all() as unknown as Row[];
      return rows.map(toEvent);
    },
    close() {
      db.close();
    },
  };
}
