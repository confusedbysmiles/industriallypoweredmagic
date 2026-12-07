// Serving a board: the stored page, plus a small script that hands it the
// shared state and a strip across the top with the way back.
//
// A board page opts in by checking for window.IPM:
//   store(k, v)  -> IPM.store(k, v)   same contract as localStorage get/set/remove
//   me()         -> IPM.me            the signed-in person's first name
//   document 'ipm-sync' event          fired when someone else's changes arrive
// A page that doesn't know about IPM still loads; it just keeps its own
// browser storage.

import { BASE, esc } from "./pages";

/** JSON that is safe inside a <script> element. */
function scriptJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
}

const SYNC = `(function(){var I=window.IPM,s=I.state,inflight=0,failed=false;
var url=I.base+'/api/b/'+encodeURIComponent(I.board)+'/state';
function bar(t,bad){var el=document.getElementById('ipm-status');if(el){el.textContent=t;el.style.color=bad?'#ff9a8a':''}}
function send(k,v){inflight++;bar('Saving…');
  fetch(url,{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:k,value:v})})
  .then(function(r){if(r.status===401){failed=true;bar('Signed out: reload to sign in again. That change was not saved.',1);return}
    if(!r.ok)throw new Error(r.status);failed=false;bar('Saved')})
  .catch(function(){failed=true;bar('Not saved (no connection?). Reload before carrying on.',1)})
  .then(function(){inflight--})}
I.store=function(k,v){if(v===undefined)return Object.prototype.hasOwnProperty.call(s,k)?s[k]:null;
  if(v===null){if(!(k in s))return;delete s[k];send(k,null)}else{v=String(v);if(s[k]===v)return;s[k]=v;send(k,v)}};
function pull(){if(inflight||failed)return;fetch(url,{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(d){
  if(!d||inflight)return;var a=JSON.stringify(s),b=JSON.stringify(d.state);if(a===b)return;
  Object.keys(s).forEach(function(k){delete s[k]});Object.keys(d.state).forEach(function(k){s[k]=d.state[k]});
  document.dispatchEvent(new Event('ipm-sync'));bar('Updated')}).catch(function(){})}
setInterval(function(){if(!document.hidden)pull()},20000);
document.addEventListener('visibilitychange',function(){if(!document.hidden)pull()});
I.importOld=function(){var t=prompt('Paste the ticks exported from your old copy of this page (Export ticks button):');if(!t)return;
  var e;try{e=JSON.parse(t)}catch(x){alert('That isn\\'t the exported text.');return}
  fetch(I.base+'/api/b/'+encodeURIComponent(I.board)+'/import',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({entries:e})})
  .then(function(r){return r.json()}).then(function(d){alert(d.added+' added. Anything already ticked here was left alone.');location.reload()})
  .catch(function(){alert('Import failed.')})};
})();`;

const STRIP_CSS = `#ipm-strip{position:relative;z-index:50;display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;padding:6px 16px;
background:#0c0d0f;border-bottom:1px solid #6d5324;font:14px/1.4 Spectral,Georgia,serif;color:#a8a396}
#ipm-strip a{color:#ecc06a;text-decoration:none}#ipm-strip button{font:inherit;font-size:13px;background:none;border:1px solid #262a30;
color:#a8a396;border-radius:6px;padding:1px 8px;cursor:pointer}#ipm-status{margin-left:auto}`;

export function renderBoard(html: string, board: string, me: string, state: Record<string, string>): string {
  const head = `<script>window.IPM=${scriptJson({ board, me, state, base: BASE })};${SYNC}</script>
<style>${STRIP_CSS}</style><meta name="robots" content="noindex,nofollow">`;
  const strip = `<div id="ipm-strip"><a href="${BASE}/">← Workshop</a><span>Shared board · signed in as ${esc(me)}</span>
<button type="button" onclick="IPM.importOld()">Import old ticks</button><span id="ipm-status"></span></div>`;
  // The shim must run before the page's own scripts, so it goes at the top of <head>.
  let out = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + head) : head + html;
  out = /<body[^>]*>/i.test(out) ? out.replace(/<body[^>]*>/i, (m) => m + strip) : out + strip;
  return out;
}
