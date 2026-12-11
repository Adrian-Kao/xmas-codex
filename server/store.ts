// 資料保存：SQLite（Node 內建 node:sqlite），一個檔案搞定，不需要 Docker 或資料庫服務。
// 活動整份存成 JSON；記憶體快取目前用到的活動。Node 單執行緒 + 同步寫入，不會有同時寫入的競態。
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Tx } from './game/logic.ts';
import { fail, type Activity, type Player, type StrokeDocument } from './game/types.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EMPTY_STROKES: StrokeDocument = { version: 1, strokes: [] };

export interface MediaRecord { id: string; activity_id: string; member_id: string; purpose: 'drawing' | 'wishlist-image' | 'gift-image'; resource_id: string; mime: string; file: string; created_at: string }

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export class Store {
  readonly dataDir: string;
  readonly mediaDir: string;
  private db: DatabaseSync;
  private cache = new Map<string, Activity>();
  private listeners = new Map<string, Set<() => void>>();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.mediaDir = join(dataDir, 'media');
    mkdirSync(this.mediaDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, 'giftexchange.db'));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activities (id TEXT PRIMARY KEY, join_code TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS memberships (activity_id TEXT NOT NULL, player_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (activity_id, player_id));
      CREATE INDEX IF NOT EXISTS memberships_player ON memberships(player_id, created_at DESC, activity_id DESC);
      CREATE TABLE IF NOT EXISTS strokes (drawing_id TEXT PRIMARY KEY, activity_id TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, activity_id TEXT NOT NULL, member_id TEXT NOT NULL, purpose TEXT NOT NULL, resource_id TEXT NOT NULL, mime TEXT NOT NULL, file TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS request_keys (player_id TEXT NOT NULL, request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, activity_id TEXT NOT NULL, PRIMARY KEY (player_id, request_id));
    `);
  }

  close() { this.db.close(); }

  // ---------- 玩家身分 ----------

  createPlayer(displayName: string): { player: Player; token: string } {
    const player = { id: randomUUID(), display_name: displayName };
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO players (id, token_hash, display_name, created_at) VALUES (?, ?, ?, ?)').run(player.id, hashToken(token), displayName, new Date().toISOString());
    return { player, token };
  }

  playerByToken(token: unknown): Player | null {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const row = this.db.prepare('SELECT id, display_name FROM players WHERE token_hash = ?').get(hashToken(token)) as Player | undefined;
    return row ? { id: row.id, display_name: row.display_name } : null;
  }

  // ---------- 活動 ----------

  private load(id: string): Activity | null {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const row = this.db.prepare('SELECT data FROM activities WHERE id = ?').get(id) as { data: string } | undefined;
    if (!row) return null;
    const activity = JSON.parse(row.data) as Activity;
    this.cache.set(id, activity);
    return activity;
  }

  hasActivity(id: string) { return this.load(id) !== null; }

  activityIdByCode(code: string): string | null {
    const row = this.db.prepare('SELECT id FROM activities WHERE join_code = ?').get(code) as { id: string } | undefined;
    return row?.id ?? null;
  }

  newJoinCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 8; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.activityIdByCode(code)) return code;
    }
    return fail('INTERNAL_ERROR');
  }

  private write(a: Activity, strokes: Map<string, StrokeDocument>, insert: boolean) {
    const now = new Date().toISOString(), data = JSON.stringify(a);
    this.db.exec('BEGIN');
    try {
      if (insert) this.db.prepare('INSERT INTO activities (id, join_code, created_at, data, updated_at) VALUES (?, ?, ?, ?, ?)').run(a.id, a.join_code, a.created_at, data, now);
      else this.db.prepare('UPDATE activities SET data = ?, updated_at = ? WHERE id = ?').run(data, now, a.id);
      this.db.prepare('DELETE FROM memberships WHERE activity_id = ?').run(a.id);
      const add = this.db.prepare('INSERT INTO memberships (activity_id, player_id, created_at) VALUES (?, ?, ?)');
      for (const m of a.members) if (m.status === 'active') add.run(a.id, m.player_id, a.created_at);
      const saveStrokes = this.db.prepare('INSERT INTO strokes (drawing_id, activity_id, data) VALUES (?, ?, ?) ON CONFLICT(drawing_id) DO UPDATE SET data = excluded.data');
      for (const [drawingId, doc] of strokes) saveStrokes.run(drawingId, a.id, JSON.stringify(doc));
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    this.cache.set(a.id, a);
  }

  insertActivity(a: Activity, playerId: string, requestId: string, fingerprint: string) {
    this.write(a, new Map(), true);
    this.db.prepare('INSERT INTO request_keys (player_id, request_id, fingerprint, activity_id) VALUES (?, ?, ?, ?)').run(playerId, requestId, fingerprint, a.id);
  }

  requestKey(playerId: string, requestId: string) {
    return this.db.prepare('SELECT fingerprint, activity_id FROM request_keys WHERE player_id = ? AND request_id = ?').get(playerId, requestId) as { fingerprint: string; activity_id: string } | undefined;
  }

  private strokesFor(drawingId: string): StrokeDocument {
    const row = this.db.prepare('SELECT data FROM strokes WHERE drawing_id = ?').get(drawingId) as { data: string } | undefined;
    return row ? JSON.parse(row.data) as StrokeDocument : EMPTY_STROKES;
  }

  /**
   * 在一個活動上執行一個操作。寫入操作先在副本上改，成功才整份寫回；
   * 中途失敗就丟掉副本，等同資料庫交易回滾。版本變動時通知連線中的 Colyseus 房間。
   */
  transact<T>(activityId: string, player: Player, write: boolean, fn: (tx: Tx) => T): T {
    const current = this.load(activityId);
    if (!current) fail('ROOM_NOT_FOUND_OR_FORBIDDEN');
    const a = write ? structuredClone(current) : current;
    const pending = new Map<string, StrokeDocument>();
    const tx: Tx = {
      player, a, now: new Date().toISOString(),
      getStrokes: id => pending.get(id) ?? this.strokesFor(id),
      setStrokes: (id, doc) => { pending.set(id, doc); },
    };
    const result = fn(tx);
    if (write) {
      this.write(a, pending, false);
      if (a.revision !== current.revision) this.emit(a.id);
    }
    return result;
  }

  listRooms(playerId: string, filter: 'all' | 'active' | 'history', cursor: string | null, limit: number) {
    const rows = this.db.prepare('SELECT activity_id FROM memberships WHERE player_id = ? ORDER BY created_at DESC, activity_id DESC').all(playerId) as { activity_id: string }[];
    const result = [];
    let skipping = cursor !== null;
    for (const { activity_id } of rows) {
      if (skipping) { if (activity_id === cursor) skipping = false; continue; }
      const a = this.load(activity_id)!;
      const m = a.members.find(x => x.player_id === playerId && x.status === 'active');
      if (!m) continue;
      const active = ['waiting', 'collecting', 'drawing', 'assigned', 'preparing', 'revealing'].includes(a.status);
      if (filter === 'active' && !active) continue;
      if (filter === 'history' && active) continue;
      result.push({ id: a.id, name: a.name, game_mode: a.game_mode, status: a.status, role: m.role, nickname: m.nickname, created_at: a.created_at, revealed_at: a.revealed_at });
      if (result.length === limit) break;
    }
    return { rooms: result, next_cursor: result.length === limit ? result[result.length - 1].id : null };
  }

  // ---------- 圖片 ----------

  addMedia(record: MediaRecord) {
    this.db.prepare('INSERT INTO media (id, activity_id, member_id, purpose, resource_id, mime, file, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(record.id, record.activity_id, record.member_id, record.purpose, record.resource_id, record.mime, record.file, record.created_at);
  }

  removeMedia(id: string) { this.db.prepare('DELETE FROM media WHERE id = ?').run(id); }

  media(id: string): MediaRecord | null {
    return (this.db.prepare('SELECT * FROM media WHERE id = ?').get(id) as unknown as MediaRecord | undefined) ?? null;
  }

  recentUploads(playerId: string, sinceIso: string): number {
    // member_id 是活動內的成員 ID；用 memberships 對回玩家。
    const rows = this.db.prepare('SELECT activity_id, member_id FROM media WHERE created_at > ?').all(sinceIso) as { activity_id: string; member_id: string }[];
    return rows.filter(r => this.load(r.activity_id)?.members.some(m => m.id === r.member_id && m.player_id === playerId)).length;
  }

  // ---------- 即時通知 ----------

  onChange(activityId: string, listener: () => void) {
    let set = this.listeners.get(activityId);
    if (!set) this.listeners.set(activityId, set = new Set());
    set.add(listener);
    return () => { set.delete(listener); if (!set.size) this.listeners.delete(activityId); };
  }

  private emit(activityId: string) {
    for (const listener of this.listeners.get(activityId) ?? []) {
      try { listener(); } catch (error) { console.error(error); }
    }
  }
}
