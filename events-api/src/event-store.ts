import { DatabaseSync } from 'node:sqlite';

export interface StoredEvent {
  id: string;
  type: string;
  startedAt: string;
  endedAt: string | null;
  confidence: number;
  alerted: boolean;
}

interface Row {
  id: string;
  type: string;
  started_at: string;
  ended_at: string | null;
  confidence: number;
  alerted: number;
}

const toEvent = (row: Row): StoredEvent => ({
  id: row.id,
  type: row.type,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  confidence: row.confidence,
  alerted: row.alerted === 1,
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
      alerted integer not null default 0
    )
  `);

  return {
    insert(event: StoredEvent) {
      db.prepare(
        'insert into events (id, type, started_at, ended_at, confidence, alerted) values (?, ?, ?, ?, ?, ?)',
      ).run(event.id, event.type, event.startedAt, event.endedAt, event.confidence, event.alerted ? 1 : 0);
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
    list(): StoredEvent[] {
      const rows = db.prepare('select * from events order by started_at desc').all() as unknown as Row[];
      return rows.map(toEvent);
    },
    close() {
      db.close();
    },
  };
}
