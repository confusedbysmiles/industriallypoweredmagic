// Everything the worker reads or writes, behind one small interface so the
// tests can run against memory instead of D1.

export type Status = "pending" | "approved" | "denied";

export interface User {
  email: string;
  name: string;
  status: Status;
  is_admin: number;
  created_at: string;
  last_seen: string | null;
  decided_by: string | null;
  decided_at: string | null;
}

export interface Board {
  slug: string;
  title: string;
  book: string;
  updated_at: string;
  updated_by: string;
}

export interface Store {
  getUser(email: string): Promise<User | null>;
  /** Creates the row if it's new; otherwise refreshes the name and last_seen. Returns the row as it now stands. */
  upsertUser(email: string, name: string, bootstrapAdmin: boolean): Promise<User>;
  listUsers(): Promise<User[]>;
  setStatus(email: string, status: Status, by: string): Promise<void>;
  setAdmin(email: string, isAdmin: boolean): Promise<void>;
  deleteUser(email: string): Promise<void>;

  listBoards(): Promise<Board[]>;
  getBoard(slug: string): Promise<Board | null>;

  getState(board: string): Promise<Record<string, string>>;
  putState(board: string, key: string, value: string | null, who: string): Promise<void>;
  /** Writes only the keys the board doesn't have yet. Returns how many were added. */
  importState(board: string, entries: Record<string, string>, who: string): Promise<number>;
}

const iso = () => new Date().toISOString();

export class D1Store implements Store {
  constructor(private db: D1Database) {}

  getUser(email: string) {
    return this.db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<User>();
  }

  async upsertUser(email: string, name: string, bootstrapAdmin: boolean) {
    const now = iso();
    await this.db
      .prepare(
        `INSERT INTO users (email, name, status, is_admin, created_at, last_seen, decided_by, decided_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7)
         ON CONFLICT(email) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen`,
      )
      .bind(email, name, bootstrapAdmin ? "approved" : "pending", bootstrapAdmin ? 1 : 0, now,
        bootstrapAdmin ? "ADMIN_EMAILS" : null, bootstrapAdmin ? now : null)
      .run();
    if (bootstrapAdmin) {
      // Someone on ADMIN_EMAILS is always let in, even if an earlier row says otherwise.
      await this.db.prepare("UPDATE users SET status = 'approved', is_admin = 1 WHERE email = ?").bind(email).run();
    }
    return (await this.getUser(email))!;
  }

  async listUsers() {
    const r = await this.db
      .prepare("SELECT * FROM users ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, created_at")
      .all<User>();
    return r.results;
  }

  async setStatus(email: string, status: Status, by: string) {
    await this.db
      .prepare("UPDATE users SET status = ?, decided_by = ?, decided_at = ?, is_admin = CASE WHEN ? = 'approved' THEN is_admin ELSE 0 END WHERE email = ?")
      .bind(status, by, iso(), status, email)
      .run();
  }

  async setAdmin(email: string, isAdmin: boolean) {
    await this.db.prepare("UPDATE users SET is_admin = ? WHERE email = ? AND status = 'approved'").bind(isAdmin ? 1 : 0, email).run();
  }

  async deleteUser(email: string) {
    await this.db.prepare("DELETE FROM users WHERE email = ?").bind(email).run();
  }

  async listBoards() {
    return (await this.db.prepare("SELECT * FROM boards ORDER BY book, title").all<Board>()).results;
  }

  getBoard(slug: string) {
    return this.db.prepare("SELECT * FROM boards WHERE slug = ?").bind(slug).first<Board>();
  }

  async getState(board: string) {
    const r = await this.db.prepare("SELECT key, value FROM board_state WHERE board = ?").bind(board).all<{ key: string; value: string }>();
    return Object.fromEntries(r.results.map((row) => [row.key, row.value]));
  }

  async putState(board: string, key: string, value: string | null, who: string) {
    if (value === null) {
      await this.db.prepare("DELETE FROM board_state WHERE board = ? AND key = ?").bind(board, key).run();
    } else {
      await this.db
        .prepare(
          `INSERT INTO board_state (board, key, value, who, at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(board, key) DO UPDATE SET value = excluded.value, who = excluded.who, at = excluded.at`,
        )
        .bind(board, key, value, who, iso())
        .run();
    }
  }

  async importState(board: string, entries: Record<string, string>, who: string) {
    const now = iso();
    const stmts = Object.entries(entries).map(([k, v]) =>
      this.db.prepare("INSERT OR IGNORE INTO board_state (board, key, value, who, at) VALUES (?, ?, ?, ?, ?)").bind(board, k, v, who, now),
    );
    if (!stmts.length) return 0;
    const results = await this.db.batch(stmts);
    return results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  }
}
