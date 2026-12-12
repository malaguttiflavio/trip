// Trip companion. All trip data lives in a private GitHub repo (trip.json); this public code holds none.
// The token stays in this device's localStorage and is only sent to api.github.com.
{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const K = {token:'tripToken', repo:'tripRepo', cache:'tripCache'};
const DEFAULT_REPO = 'malaguttiflavio/trip-data';
const FILE = 'trip.json';
const store = {get:k=>{try{return localStorage.getItem(k)}catch(e){return null}}, set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}, del:k=>{try{localStorage.removeItem(k)}catch(e){}}};

let trip = null, sha = null, pending = [], pushTimer = null, lastPull = null, editing = null;
const items = () => trip ? trip.items : [];

const KINDS = {flight:'Flight',ground:'Ground',stay:'Stay',task:'To do',option:'Option',info:'Info'};
const STAT = {todo:'To do',booked:'Booked',done:'Done',option:'Option',best:'Best bet',info:'Info'};
const ts = i => i.date ? new Date(i.date+'T'+(i.time||'00:00')+':00'+(i.tz||'+01:00')).getTime() : NaN;
const sortT = (a,b) => {const x=ts(a),y=ts(b); if(isNaN(x)&&isNaN(y)) return (a.order??0)-(b.order??0); if(isNaN(x)) return 1; if(isNaN(y)) return -1; return x-y};
const fmtDay = d => new Date(d+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short'});
const note = t => { $('#status').textContent = t || '' };

// ---------- GitHub sync ----------
const repo = () => store.get(K.repo) || DEFAULT_REPO;
const token = () => store.get(K.token);
const api = () => `https://api.github.com/repos/${repo()}/contents/${FILE}`;
const hdr = () => ({Authorization:'Bearer '+token(), Accept:'application/vnd.github+json'});
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g,'')), c => c.charCodeAt(0)));
const b64enc = s => { const b = new TextEncoder().encode(s); let x=''; for (let i=0;i<b.length;i+=0x8000) x += String.fromCharCode(...b.subarray(i,i+0x8000)); return btoa(x) };

async function pull(){
  const r = await fetch(api()+'?_='+Date.now(), {headers:hdr(), cache:'no-store'});
  if (r.status===401 || r.status===403) throw new Error('The token was refused ('+r.status+'). Check it has Contents read/write on '+repo()+'.');
  if (r.status===404) throw new Error('Could not find '+FILE+' in '+repo()+'.');
  if (!r.ok) throw new Error('GitHub answered '+r.status);
  const j = await r.json();
  sha = j.sha;
  const fresh = JSON.parse(b64dec(j.content));
  pending.forEach(op => apply(fresh, op));   // keep edits not yet saved
  trip = fresh; lastPull = new Date();
  store.set(K.cache, JSON.stringify(trip));
}
function apply(t, op){
  const i = t.items.findIndex(x => x.id===op.id);
  if (op.del) { if (i>=0) t.items.splice(i,1); return }
  if (i>=0) t.items[i] = op.item; else t.items.push(op.item);
}
const queueKey = () => 'tripQueue:'+repo();
function saveQueue(){
  if (pending.length) store.set(queueKey(),JSON.stringify(pending));
  else store.del(queueKey());
}
function change(op){
  apply(trip, op); pending.push(op); saveQueue();
  store.set(K.cache, JSON.stringify(trip)); render();
  clearTimeout(pushTimer); pushTimer = setTimeout(push, 1200);
  note('Saving…');
}
async function push(retry=true){
  if (!pending.length || !token()) return;
  if (!sha) { try { await pull() } catch(e) { note('Waiting to sync offline changes'); return } }
  const sending = pending.slice();
  trip.updated = new Date().toISOString();
  const body = {message:'Update from trip app', content:b64enc(JSON.stringify(trip,null,1)), sha};
  try{
    const r = await fetch(api(), {method:'PUT', headers:hdr(), body:JSON.stringify(body)});
    if (r.status===409 || r.status===422) { if (retry) { await pull(); return push(false) } throw new Error('Someone else changed the trip at the same moment. Tap Refresh and try again.') }
    if (!r.ok) throw new Error('GitHub answered '+r.status);
    sha = (await r.json()).content.sha;
    pending = pending.filter(op => !sending.includes(op)); saveQueue();
    note(''); render();
  }catch(e){ note('Not saved yet: '+e.message+' It will retry when you reopen the app.') }
}

// ---------- rendering ----------
function pill(s){ return s ? `<span class="pill ${esc(s)}">${esc(STAT[s]||s)}</span>` : '' }

const zone = z => z === '+00:00' ? 'WET' : z === '+01:00' ? 'CET' : z || '';
const unresolved = i => i.group==='plan' && ['flight','ground','stay'].includes(i.kind)
  && !['booked','done'].includes(i.status);
const links = i => (i.links||[]).filter(l=>/^https:\/\//.test(l.url))
  .map(l=>`<a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(l.url)}">${esc(l.label)} ↗</a>`).join(' ');
function checkRow(i){
  const when = [i.date && fmtDay(i.date),i.time && i.time+' '+zone(i.tz)].filter(Boolean).join(' · ');
  return `<div class="task ${i.status==='done'?'done':''}">
    <input type="checkbox" aria-label="${esc(i.title)}" data-tick="${esc(i.id)}" ${i.status==='done'?'checked':''}>
    <div><div class="sm-mute">${esc(when||'Unscheduled')}</div><h3>${esc(i.title)}</h3>
    ${i.detail ? '<div class="dt">'+esc(i.detail)+'</div>':''}${links(i)}</div>
    <button class="btn sm" data-edit="${esc(i.id)}">Edit</button></div>`;
}
function overview(plan,tasks){
  const gaps=plan.filter(unresolved);
  const open=tasks.filter(i=>i.status!=='done');
  const now=Date.now();
  const imminent=open.find(i=>i.time && ts(i)>=now-30*60000 && ts(i)<=now+6*3600000);
  const first=imminent||open[0];
  return `<div class="box">
    <h2>${imminent?'Travel checkpoint':first?'Next checklist item':'Checklist clear'}</h2>
    ${first?checkRow(first):''}
    <div class="row"><a class="btn sm" href="#todo">${open.length} open tasks</a>
    <a class="btn sm" href="#refs">Booking codes</a></div>
    <details ${gaps.length?'open':''}><summary style="margin-top:14px;cursor:pointer;color:var(--sunink);font-weight:600">${gaps.length} travel steps to confirm</summary>
    ${gaps.map(i=>`<div class="row" style="border-top:1px solid var(--line);padding:6px 0">
      <div style="flex:1"><div class="sm-mute">${esc(i.date?fmtDay(i.date):'No date')}</div><b>${esc(i.title)}</b></div>
      <button class="btn sm" data-edit="${esc(i.id)}">Update</button></div>`).join('')}
    </details><p class="sm-mute">Update each leg when arranged. Checking off a task leaves its booking status unchanged.</p></div>
    <p class="sm-mute">Local times · WET in Portugal · CET one hour ahead. Proposed times are estimates.</p>`;
}
function itemHTML(i){
  const ft = [i.from,i.to].filter(Boolean).join(' → ');
  return `<div class="item"><div class="tm">${esc(i.time||'–')}${i.time?'<small>'+esc(zone(i.tz))+'</small>':''}${i.end?`<small>→ ${esc(i.end)} ${esc(zone(i.endTz||i.tz))}</small>`:''}</div><div class="it">
  <h3>${esc(i.title)} ${unresolved(i)?'<span class="pill todo">Proposed</span>':pill(i.status)}</h3>${ft?`<div class="ft">${esc(ft)}</div>`:''}
  ${i.detail?`<div class="dt">${esc(i.detail)}</div>`:''}
  <div class="row">${links(i)}<span class="kind">${esc(KINDS[i.kind]||i.kind)}</span>${i.ref?`<span class="ref">${esc(i.ref)}</span><button class="btn sm" data-copy="${esc(i.ref)}">Copy</button>`:''}<button class="btn sm" data-edit="${esc(i.id)}">Edit</button></div></div></div>`;
}
function render(){
  if (!trip) return;
  $('#title').textContent = trip.title || 'Trip';
  document.title = trip.title || 'Trip';
  $('#subtitle').textContent = trip.subtitle || '';
  const plan = items().filter(i => i.group==='plan').sort(sortT);
  const tasks = items().filter(i=>i.kind==='task' && i.group!=='archive').sort(sortT);
  const days = {}; plan.forEach(i => { (days[i.date||''] ??= []).push(i) });
  const timedTasks=tasks.filter(i=>i.date && i.time && i.status!=='done' && days[i.date]);
  timedTasks.forEach(i=>days[i.date].push(i));
  for (const day of Object.values(days)) day.sort((a,b)=>a.time && !b.time?-1:b.time && !a.time?1:sortT(a,b));
  const keys = Object.keys(days).sort((a,b) => !a?1:!b?-1:a.localeCompare(b));
  $('#plan').innerHTML = overview(plan,tasks) + '<div class="row">'+keys.map(k=>`<button class="btn sm" data-day="${esc(k)}">${esc(k?fmtDay(k).split(',').pop(): 'Undated')}</button>`).join('')+'</div>' + keys.map(k => `<div class="day" id="day-${esc(k)}" style="scroll-margin-top:72px"><h2>${k?esc(fmtDay(k)):'Not scheduled yet'}<span>${days[k].length} item${days[k].length>1?'s':''}</span></h2>${days[k].map(i=>i.kind==='task'?checkRow(i):itemHTML).join('')}</div>`).join('') || '<p class="note">No plan items yet.</p>';
  const a = trip.arrival || {};
  $('#a-intro').textContent = a.intro || ''; $('#a-verdict').textContent = a.verdict || ''; $('#a-note').textContent = a.note || '';
  $('#a-verdict').hidden = !a.verdict;
  const rank = {best:0,option:1,info:2};
  $('#arrival').innerHTML = items().filter(i => i.group==='arrival').sort((x,y) => (rank[x.status]??3)-(rank[y.status]??3)).map(itemHTML).join('');
  const open = tasks.filter(i=>i.status!=='done');
  const done = tasks.filter(i=>i.status==='done');
  $('#todo').innerHTML = `<p class="lead"><b>${open.length}</b> open of ${tasks.length} · Dates are action targets</p>`
    + open.map(checkRow).join('') + '<details><summary>Completed ('+done.length+')</summary>'+done.map(checkRow).join('')+'</details>';
  const refs = items().filter(i => i.ref && i.kind!=='task').sort(sortT);
  $('#refs').innerHTML = refs.map(i => `<tr><td><b>${esc(i.title)}</b><div class="sm-mute">${esc([i.date&&fmtDay(i.date), i.from&&i.to&&i.from+' → '+i.to, i.group==='refs'&&i.detail].filter(Boolean).join(' · '))}</div></td><td><span class="ref">${esc(i.ref)}</span></td><td><button class="btn sm" data-copy="${esc(i.ref)}">Copy</button></td></tr>`).join('');
  $('#info').innerHTML = '<h2 style="margin-top:26px">Good to know</h2>' + items().filter(i => i.group==='info').map(itemHTML).join('');
  const r = trip.route || [];
  $('#route').innerHTML = r.map((s,n) => {
    const g = (s.requires||[s.gapUntilDone]).some(id=>id && !items().some(i=>i.id===id && ['booked','done'].includes(i.status)));
    return `${n?`<span class="leg ${g?'gap':''}"></span>`:''}<div class="stop"><span class="dot"></span><b>${esc(s.name)}</b><small>${esc(s.sub||'')}</small></div>`}).join('');
  renderNext();
  $('#syncinfo').textContent = `Connected to ${repo()}.` + (lastPull ? ` Last refreshed ${lastPull.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}.` : ' Showing the copy saved on this device.') + (pending.length ? ` ${pending.length} change${pending.length>1?'s':''} waiting to save.` : '');
}
function renderNext(){
  const now = Date.now();
  if (!trip || !token()) { $('#next').hidden=true; return }
  const due=items().filter(i=>i.kind==='task' && i.status!=='done' && i.time && ts(i)>=now-30*60000 && ts(i)<=now+6*3600000).sort(sortT)[0];
  const up = items().filter(i => i.group==='plan' && i.time && ts(i)>now && i.status==='booked').sort(sortT)[0];
  const open = items().filter(i => i.kind==='task' && i.status!=='done').length;
  const el = $('#next'); el.hidden = false;
  if (due) {
    el.innerHTML = `<span class="k">Checklist · ${esc(fmtDay(due.date))} · ${esc(due.time)} ${esc(zone(due.tz))}</span><span class="t">${esc(due.title)}</span><a style="color:white" href="#todo">Review open tasks</a>`;
    return;
  }
  if (!up) { el.innerHTML = `<span class="k">Next up</span><span class="t">No timed bookings ahead</span>`; return }
  const d = ts(up)-now, days = Math.floor(d/864e5), h = Math.floor(d%864e5/36e5), m = Math.floor(d%36e5/6e4);
  const c = days ? `in ${days} day${days>1?'s':''} ${h} h` : h ? `in ${h} h ${m} min` : `in ${m} min`;
  el.innerHTML = `<span class="k">Next confirmed · ${esc(fmtDay(up.date))} ${esc(up.time)} ${esc(zone(up.tz))}</span><span class="t">${esc(up.title)}${up.from&&up.to?' · '+esc(up.from)+' → '+esc(up.to):''}</span><span class="c">${c} · ${open} open to-do${open===1?'':'s'}</span>`;
}

// ---------- views ----------
const VIEWS = ['plan','arrival','todo','refs','sync'];
function route(){
  const connected = !!token() && !!trip;
  $('#setup').hidden = connected; $('#nav').hidden = !connected;
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'plan';
  VIEWS.forEach(x => { $('#v-'+x).hidden = !connected || x!==v });
  document.querySelectorAll('#tabs a').forEach(a => { if (a.getAttribute('href')==='#'+v) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current') });
}
addEventListener('hashchange', () => { route(); window.scrollTo(0,0) });

// ---------- events ----------
document.addEventListener('click', async e => {
  const jump=e.target.closest('[data-day]');
  if (jump) { document.getElementById('day-'+jump.dataset.day)?.scrollIntoView(); return }
  const c = e.target.closest('[data-copy]');
  if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); c.textContent='Copied' } catch(_) { c.textContent='Select & copy' } setTimeout(() => c.textContent='Copy', 1600); return }
  const ed = e.target.closest('[data-edit]');
  if (ed) openForm(items().find(i => i.id===ed.dataset.edit));
});
document.addEventListener('change', e => {
  const t = e.target.closest('[data-tick]'); if (!t) return;
  const it = items().find(i => i.id===t.dataset.tick); if (!it) return;
  change({id:it.id, item:{...it, status:t.checked?'done':'todo'}});
});
const F = $('#form');
function openForm(i){
  editing = i || null; $('#ftitle').textContent = i ? 'Edit item' : 'New item';
  const v = i || {kind:'task', status:'todo', tz:'+01:00'};
  for (const el of F.elements) if (el.name) el.value = v[el.name] ?? '';
  $('#del').hidden = !i; $('#sheet').hidden = false;
}
function closeForm(){ $('#sheet').hidden = true; editing = null; const b=$('#del'); b.dataset.sure=''; b.textContent='Delete' }
$('#cancel').addEventListener('click', closeForm);
$('#sheet').addEventListener('click', e => { if (e.target.id==='sheet') closeForm() });
addEventListener('keydown', e => { if (e.key==='Escape' && !$('#sheet').hidden) closeForm() });
F.addEventListener('submit', e => {
  e.preventDefault();
  const o = {...(editing||{})};
  for (const el of F.elements) if (el.name) o[el.name] = el.value.trim();
  if (!editing) { o.id = 'u-'+Date.now().toString(36); o.order = items().length; o.group = o.kind==='task'?'todo':o.kind==='option'?'arrival':o.kind==='info'&&!o.date?'info':'plan' }
  change({id:o.id, item:o}); closeForm();
});
$('#del').addEventListener('click', () => {
  if (!editing) return; const b = $('#del');
  if (b.dataset.sure!=='1') { b.dataset.sure='1'; b.textContent='Tap again to delete'; return }
  change({id:editing.id, del:true}); closeForm();
});
$('#add').addEventListener('click', () => openForm(null));
$('#refresh').addEventListener('click', async () => {
  note('Refreshing…');
  try { if (!sha && pending.length) await pull(); await push(); if (pending.length) return; await pull(); note(''); render() } catch(e) { note(e.message) }
});
$('#disconnect').addEventListener('click', () => {
  const b = $('#disconnect');
  if (b.dataset.sure!=='1') { b.dataset.sure='1'; b.textContent='Tap again: removes the token and saved copy from this device'; return }
  clearTimeout(pushTimer);
  [queueKey(), K.token, K.cache].forEach(store.del); trip = null; sha = null; pending = [];
  location.hash = ''; location.reload();
});
$('#connect').addEventListener('click', async () => {
  const t = $('#token').value.trim(), r = $('#repo').value.trim() || DEFAULT_REPO, msg = $('#setupmsg');
  if (!t) { msg.textContent = 'Paste the token first.'; return }
  store.set(K.token, t); store.set(K.repo, r); msg.textContent = 'Connecting…';
  try { await pull(); $('#token').value=''; msg.textContent=''; render(); route() }
  catch(e) { store.del(K.token); msg.textContent = "Couldn't connect: " + e.message }
});

// ---------- start ----------
$('#repo').value = repo();
try { const c = JSON.parse(store.get(K.cache)||'null'); if (c && Array.isArray(c.items)) trip = c } catch(_) {}
try {
  const saved=JSON.parse(store.get(queueKey())||'[]');
  if (token() && trip && Array.isArray(saved)) {
    pending=saved;
    pending.forEach(op=>apply(trip,op));
    if (pending.length) note('Offline edits waiting to sync');
  }
} catch (_) {}
render(); route();
async function sync(){
  if (!token()) return;
  try { if (!sha && pending.length) await pull(); await push(); if (pending.length) return; await pull(); note(''); render(); route() }
  catch(e) { note((trip ? 'Showing the copy saved on this device. ' : '') + e.message) }
}
addEventListener('online',sync);
sync();
document.addEventListener('visibilitychange', () => { if (document.visibilityState==='visible') sync() });
setInterval(renderNext, 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
}
