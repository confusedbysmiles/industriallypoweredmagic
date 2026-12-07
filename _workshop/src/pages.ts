// The workshop's own pages. Styled after the public site (charcoal, brass,
// Zilla Slab and Spectral), but self-contained: no shared stylesheet, no
// scripts, nothing from the Pages site.

import type { Board, User } from "./db";

export const BASE = "/workshop";

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const CSS = `
:root{--ink:#0c0d0f;--ink-2:#141619;--ink-3:#1d2025;--ink-4:#262a30;--paper:#efeae0;--paper-dim:#a8a396;--paper-faint:#767166;
--brass:#cf9d45;--brass-hi:#ecc06a;--brass-dim:#6d5324;--brass-ghost:rgba(207,157,69,.12);--arc:#7fd8ff;--danger:#ff9a8a}
*{box-sizing:border-box}html{color-scheme:dark}
body{margin:0;background:var(--ink);color:var(--paper);font:17px/1.55 Spectral,Georgia,serif;min-height:100vh}
a{color:var(--brass-hi)}
.wrap{max-width:860px;margin:0 auto;padding:24px 16px 64px}
header.top{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:baseline;justify-content:space-between;border-bottom:1px solid var(--brass-dim);padding-bottom:12px;margin-bottom:24px}
header.top .mark{font:600 20px/1.2 "Zilla Slab",Rockwell,Georgia,serif;letter-spacing:.02em;color:var(--brass);text-decoration:none}
header.top nav{display:flex;gap:14px;align-items:center;font-size:15px;color:var(--paper-dim)}
h1,h2{font-family:"Zilla Slab",Rockwell,Georgia,serif;font-weight:600;line-height:1.2}
h1{font-size:30px;margin:0 0 12px}h2{font-size:20px;margin:32px 0 10px;color:var(--brass)}
.muted{color:var(--paper-dim)}.faint{color:var(--paper-faint);font-size:14px}
.door{max-width:440px;margin:12vh auto 0;text-align:center;background:var(--ink-2);border:1px solid var(--ink-3);border-radius:14px;padding:32px 24px}
.btn{display:inline-flex;align-items:center;gap:10px;font:inherit;font-size:16px;padding:10px 18px;border-radius:8px;border:1px solid var(--brass);
background:var(--brass-ghost);color:var(--paper);cursor:pointer;text-decoration:none}
.btn:hover{border-color:var(--brass-hi);background:rgba(236,192,106,.18)}
.btn.small{font-size:14px;padding:4px 10px}.btn.quiet{border-color:var(--ink-4);background:transparent}
.btn.danger{border-color:#8a4a3f}
.err{color:var(--danger)}
ul.boards{list-style:none;padding:0;margin:0;display:grid;gap:10px}
ul.boards a{display:block;padding:14px 16px;background:var(--ink-2);border:1px solid var(--ink-3);border-radius:8px;text-decoration:none;color:var(--paper)}
ul.boards a:hover{border-color:var(--brass-dim)}
ul.boards .t{font:600 18px/1.3 "Zilla Slab",Georgia,serif}
table{width:100%;border-collapse:collapse;font-size:15px}
th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--ink-3);vertical-align:top}
th{color:var(--paper-dim);font-weight:400;font-size:13px;text-transform:uppercase;letter-spacing:.05em}
td form{display:inline}
.pill{font-size:12px;padding:1px 8px;border-radius:999px;border:1px solid var(--ink-4);color:var(--paper-dim);white-space:nowrap}
.pill.pending{border-color:var(--brass);color:var(--brass-hi)}.pill.approved{border-color:#3f7f9c;color:var(--arc)}
.actions{display:flex;flex-wrap:wrap;gap:6px}
@media (max-width:600px){td.when,th.when{display:none}}
`;

function shell(title: string, body: string, user?: User): string {
  const nav = user
    ? `<nav><a href="${BASE}/">Boards</a>${user.is_admin ? ` <a href="${BASE}/admin">People</a>` : ""}
       <span>${esc(user.name)}</span>
       <form method="post" action="${BASE}/auth/signout"><button class="btn small quiet">Sign out</button></form></nav>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Spectral:ital,wght@0,400;0,600;1,400&family=Zilla+Slab:wght@500;600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><div class="wrap">
${user ? `<header class="top"><a class="mark" href="${BASE}/">IPM Workshop</a>${nav}</header>` : ""}
${body}</div></body></html>`;
}

const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

export function signInPage(next: string, error?: string): string {
  return shell(
    "Workshop",
    `<div class="door"><h1>Workshop</h1>
<p class="muted">Industrially Powered Magic, behind the curtain.</p>
${error ? `<p class="err">${esc(error)}</p>` : ""}
<p><a class="btn" href="${BASE}/auth/google?next=${encodeURIComponent(next)}">${GOOGLE_G} Sign in with Google</a></p>
<p class="faint">Use your Industrially Powered Magic or Chronically Iconic Author Google account. New accounts wait for approval.</p></div>`,
  );
}

export function pendingPage(user: User): string {
  const denied = user.status === "denied";
  return shell(
    "Workshop",
    `<div class="door"><h1>${denied ? "Not approved" : "Waiting for approval"}</h1>
<p class="muted">${denied
      ? `This account (${esc(user.email)}) hasn't been given access.`
      : `You're signed in as ${esc(user.email)}. An admin needs to approve you before the boards open. This page will let you in once that's done.`}</p>
<form method="post" action="${BASE}/auth/signout"><button class="btn quiet">Sign out</button></form></div>`,
  );
}

export function homePage(user: User, boards: Board[]): string {
  const byBook = new Map<string, Board[]>();
  for (const b of boards) byBook.set(b.book || "Other", [...(byBook.get(b.book || "Other") ?? []), b]);
  const sections = [...byBook.entries()]
    .map(
      ([book, list]) => `<h2>${esc(book)}</h2><ul class="boards">${list
        .map(
          (b) => `<li><a href="${BASE}/b/${esc(b.slug)}"><span class="t">${esc(b.title)}</span><br>
<span class="faint">Updated ${esc(b.updated_at.slice(0, 10))}${b.updated_by ? ` by ${esc(b.updated_by)}` : ""}</span></a></li>`,
        )
        .join("")}</ul>`,
    )
    .join("");
  return shell(
    "Workshop",
    `<h1>Boards</h1>${sections || `<p class="muted">No boards yet. Publish one with <code>npm run publish-board</code> (see the workshop README).</p>`}`,
    user,
  );
}

export function adminPage(me: User, users: User[]): string {
  const rows = users
    .map((u) => {
      const self = u.email === me.email;
      const btn = (action: string, label: string, cls = "") =>
        `<form method="post" action="${BASE}/admin/users"><input type="hidden" name="email" value="${esc(u.email)}">
<input type="hidden" name="action" value="${action}"><button class="btn small ${cls}">${label}</button></form>`;
      const acts: string[] = [];
      if (!self) {
        if (u.status !== "approved") acts.push(btn("approve", "Approve"));
        if (u.status === "pending") acts.push(btn("deny", "Deny", "quiet"));
        if (u.status === "approved") acts.push(btn(u.is_admin ? "unadmin" : "admin", u.is_admin ? "Remove admin" : "Make admin", "quiet"));
        if (u.status === "approved") acts.push(btn("revoke", "Revoke", "danger"));
        if (u.status === "denied") acts.push(btn("delete", "Forget", "quiet"));
      }
      return `<tr><td>${esc(u.name)}<br><span class="faint">${esc(u.email)}</span></td>
<td><span class="pill ${u.status}">${u.status}${u.is_admin ? " · admin" : ""}</span></td>
<td class="when faint">${esc((u.last_seen ?? u.created_at).slice(0, 10))}</td>
<td><div class="actions">${acts.join("") || '<span class="faint">you</span>'}</div></td></tr>`;
    })
    .join("");
  const pending = users.filter((u) => u.status === "pending").length;
  return shell(
    "People · Workshop",
    `<h1>People</h1><p class="muted">${pending ? `${pending} waiting for approval.` : "Nobody waiting."}
Only Google Workspace accounts on the allowed domains can get this far; approving is the second lock.
Revoking takes effect on their next click.</p>
<table><thead><tr><th>Who</th><th>Status</th><th class="when">Last seen</th><th></th></tr></thead><tbody>${rows}</tbody></table>`,
    me,
  );
}

export function messagePage(title: string, text: string, user?: User): string {
  return shell(title, `<div class="door"><h1>${esc(title)}</h1><p class="muted">${esc(text)}</p>
<p><a class="btn quiet" href="${BASE}/">Back to the workshop</a></p></div>`, user);
}
