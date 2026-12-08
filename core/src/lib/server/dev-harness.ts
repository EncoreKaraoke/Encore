// The /harness pages: two iframes and a bare WS client, for eyeballing cross-client queue sync without
// standing up the SvelteKit app. Hand-written markup rather than Svelte components ON PURPOSE — the point is
// to exercise the wire protocol with nothing of the real client in the way, so a bug here cannot be the
// client's. Kept out of server.ts because the Bun entry's job is transport, not markup.
//
// UNSTYLED ON PURPOSE: no `var(--token)` is reachable from a string the Bun entry writes, and a page that does not
// ship needs no look, so it carries layout only and the browser's defaults (DS-16 scans all of src/, ENC-CLN-002).
// `server.ts` mounts /harness and /harness/phone only behind ENCORE_DEV_HARNESS=1, off by default on every box
// including a dev one.

export function harnessHtml(): string {
	return `<!doctype html><meta charset=utf-8><title>Encore — sync harness</title>
<style>body{margin:0}.row{display:flex;height:80vh}iframe{flex:1;height:100%}</style>
<h1>🎤 Encore sync harness — add a song in either pane; it must appear in BOTH over WS</h1>
<div class=row><iframe src="/harness/phone?who=Maya"></iframe><iframe src="/harness/phone?who=Sam"></iframe></div>`;
}

export function phoneHtml(): string {
	return `<!doctype html><meta charset=utf-8><title>phone</title>
<style>pre{white-space:pre-wrap}</style>
<div class=who id=who></div>
<div id=add></div>
<ul id=q></ul><pre id=raw></pre>
<script type=module>
const who = new URLSearchParams(location.search).get('who')||'me';
document.getElementById('who').textContent = 'Connected as '+who;
// minimal client-minted ULID
const ulid=()=>{const E='0123456789ABCDEFGHJKMNPQRSTVWXYZ';let t=Date.now(),s='';for(let i=9;i>=0;i--){s=E[t%32]+s;t=Math.floor(t/32)}for(let i=0;i<16;i++)s+=E[Math.floor(Math.random()*32)];return s};
let turns=new Map(),order=[],rev=0;
const ws=new WebSocket((location.protocol==='https:'?'wss':'ws')+'://'+location.host+'/ws?role=phone');
ws.onopen=()=>ws.send(JSON.stringify({t:'hello'}));
// The D-01 payload: a RoomSnapshot, then deltas (03 D-01).
ws.onmessage=ev=>{const f=JSON.parse(ev.data);
 if(f.t==='snapshot'){turns=new Map(f.room.turns.map(t=>[t.id,t]));order=f.room.turns.map(t=>t.id);rev=f.rev}
 if(f.t==='delta'){rev=f.rev;for(const d of f.d){
  if(d.type==='turn.upsert')turns.set(d.turn.id,d.turn);
  if(d.type==='turn.remove')turns.delete(d.id);
  if(d.type==='line.order')order=d.ids}}
 render()};
function add(mediaId){const id=ulid();const entry={id,mediaId,singerId:who,status:'queued',rotationSeq:9e15,addedAt:Date.now()};
 // optimistic
 turns.set(id,{id,songId:mediaId,singer:{singerId:who},place:null});order=[...order,id];render();
 ws.send(JSON.stringify({type:'queue:command',command:{clientOpId:ulid(),op:{op:'line.add',entry}}}));}
function render(){const rows=order.map(id=>turns.get(id)).filter(Boolean);
 document.getElementById('q').innerHTML=rows.map(t=>'<li>#'+t.place+' · '+t.songId+' <span class=who>('+t.singer.singerId+')</span></li>').join('');
 document.getElementById('raw').textContent='rev='+rev+'  turns='+rows.length;}
// One button per song this box can actually queue. These were three hardcoded ids that server.ts seeded into
// every catalog on boot; with that seed gone a fixed id would add an entry the hub refuses as unknown media.
// Built with createElement rather than innerHTML because a title is third-party text, and wired through a
// closure rather than an onclick ATTRIBUTE: this is a module script, so add() is not on window and the old
// inline onclick="add(...)" could only ever have thrown ReferenceError.
// (No backticks in here — this whole page is a TS template literal, so one would end the string.)
const host=document.getElementById('add');
fetch('/api/library').then(r=>r.json()).then(d=>{
 const songs=(d.library??[]).slice(0,6);
 if(!songs.length){host.textContent='No ready songs in the catalog. Process one, or drop files in MEDIA_DIR/library.';return}
 for(const m of songs){const b=document.createElement('button');b.textContent='＋ '+m.title;b.onclick=()=>add(m.id);host.append(b)}
}).catch(e=>{host.textContent='Could not read /api/library: '+e.message});
</script>`;
}
