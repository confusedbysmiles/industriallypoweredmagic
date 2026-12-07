#!/usr/bin/env node
// Put a checklist page up on the workshop, or replace it. Ticks and notes
// already on the board are kept: they're stored apart from the page, keyed
// by the page's own tick ids.
//
//   npm run publish-board -- <slug> <file.html> --title "Posting tracker" --book "Scoop and Run"
//   npm run publish-board -- <slug> <file.html> ... --local     # into `wrangler dev`'s local storage
//   npm run publish-board -- --remove <slug>                    # takes the page down; its ticks stay in D1
//
// The page goes to KV (BOARDS, key board:<slug>), its listing to D1 (boards).
// Needs `npx wrangler login` on this machine.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const has = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};

const where = has("--local") ? "--local" : "--remote";
const removeSlug = flag("--remove");
const title = flag("--title");
const book = flag("--book") ?? "";
const gitName = () => { try { return execFileSync("git", ["config", "user.name"], { encoding: "utf8" }).trim().split(" ")[0]; } catch { return ""; } };
const by = flag("--by") ?? (gitName() || process.env.USER || "");
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const sql = (s) => `'${String(s).replace(/'/g, "''")}'`;

function wrangler(...a) {
  execFileSync("npx", ["wrangler", ...a], { stdio: "inherit" });
}

function d1(statement) {
  const dir = mkdtempSync(join(tmpdir(), "ipm-board-"));
  const file = join(dir, "q.sql");
  writeFileSync(file, statement);
  try {
    wrangler("d1", "execute", "ipm-workshop", where, "--file", file, "--yes");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (removeSlug) {
  if (!SLUG.test(removeSlug)) throw new Error(`Bad slug: ${removeSlug}`);
  wrangler("kv", "key", "delete", `board:${removeSlug}`, "--binding", "BOARDS", where);
  d1(`DELETE FROM boards WHERE slug = ${sql(removeSlug)};`);
  console.log(`Removed ${removeSlug}. Its ticks are still in board_state if it comes back under the same slug.`);
  process.exit(0);
}

const [slug, file] = args;
if (!slug || !file || !title) {
  console.error('Usage: npm run publish-board -- <slug> <file.html> --title "Title" [--book "Book"] [--local]');
  process.exit(1);
}
if (!SLUG.test(slug)) throw new Error(`Slug must be lowercase letters, digits and hyphens: ${slug}`);
const path = resolve(file);
if (!existsSync(path)) throw new Error(`No such file: ${path}`);
const size = statSync(path).size;
if (size > 20 * 1024 * 1024) throw new Error(`${file} is ${size} bytes; KV values stop at 25 MiB, keep boards well under that.`);

wrangler("kv", "key", "put", `board:${slug}`, "--path", path, "--binding", "BOARDS", where);
d1(
  `INSERT INTO boards (slug, title, book, updated_at, updated_by) VALUES (${sql(slug)}, ${sql(title)}, ${sql(book)}, ${sql(new Date().toISOString())}, ${sql(by)})
   ON CONFLICT(slug) DO UPDATE SET title = excluded.title, book = excluded.book, updated_at = excluded.updated_at, updated_by = excluded.updated_by;`,
);
console.log(`Published ${slug} (${Math.round(size / 1024)} KB) ${where === "--local" ? "locally" : "to the live workshop"}: /workshop/b/${slug}`);
