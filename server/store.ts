import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { initialState, type State } from './domain.js';
export class Store {
  private db: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS campaign_snapshot (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);');
  }
  load(): State {
    const row = this.db.prepare('SELECT body FROM campaign_snapshot WHERE id=1').get() as { body: string } | undefined;
    const state = row ? JSON.parse(row.body) as State : initialState();
    if (state.status === 'running') state.status = 'paused';
    return state;
  }
  save(state: State) { this.db.prepare('INSERT INTO campaign_snapshot(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').run(JSON.stringify(state)); }
  close() { this.db.close(); }
}
