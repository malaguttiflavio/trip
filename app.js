// Trip companion. All trip data lives in a private GitHub repo (trip.json); this public code holds none.
// The token stays in this device's localStorage and is only sent to api.github.com.
{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const K = {token:'tripToken', repo:'tripRepo', cache:'tripCache', pending:'tripPending'};
const repoPattern = /^[\w.-]+\/[\w.-]+$/;
const FILE = 'trip.json';
const store = {get:k=>{try{return localStorage.getItem(k)}catch(e){return null}}, set:(k,v)=>{try{localStorage.setItem(k,v);return true}catch(e){return false}}, del:k=>{try{localStorage.removeItem(k)}catch(e){}}};

let trip = null, sha = null, pending = [], pushTimer = null, lastPull = null, editing = null, inFlight = null;
const items = () => trip ? trip.items : [];

const KINDS = {flight:'Flight',ground:'Ground',stay:'Stay',task:'To do',option:'Option',info:'Info'};
const STAT = {todo:'To do',booked:'Booked',done:'Done',option:'Option',best:'Best bet',info:'Info'};
const ts = i => i.date ? new Date(i.date+'T'+(i.time||'00:00')+':00'+(i.tz||'+01:00')).getTime() : NaN;
const sortT = (a,b) => {const x=ts(a),y=ts(b); if(isNaN(x)&&isNaN(y)) return (a.order??0)-(b.order??0); if(isNaN(x)) return 1; if(isNaN(y)) return -1; return x-y};
const isOption = i => i.status==='option' || i.status==='best';
const fmtDay = d => new Date(d+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short'});
const note = t => { $('#status').textContent = t || '' };

// ---------- GitHub sync ----------
const repo = () => store.get(K.repo) || '';
const token = () => store.get(K.token);
const repoAPI = () => `https://api.github.com/repos/${repo()}`;
const api = () => `${repoAPI()}/contents/${FILE}`;
const hdr = () => ({Authorization:'Bearer '+token(), Accept:'application/vnd.github+json'});
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g,'')), c => c.charCodeAt(0)));
const b64enc = s => { const b = new TextEncoder().encode(s); let x=''; for (let i=0;i<b.length;i+=0x8000) x += String.fromCharCode(...b.subarray(i,i+0x8000)); return btoa(x) };

async function requirePrivateRepo(){
  if (!repoPattern.test(repo())) throw new Error('Use owner/repo for the data repository.');
  const r = await fetch(repoAPI(), {headers:hdr(), cache:'no-store'});
  if (!r.ok) throw new Error('Cannot verify the data repo ('+r.status+'). Check your token and repository access.');
  const data = await r.json();
  if (data.private !== true || data.visibility !== 'private') throw new Error('Sync paused: make the data repo private in GitHub Settings.');
}
async function pull(){
  await requirePrivateRepo();
  const r = await fetch(api(), {headers:hdr(), cache:'no-store'});
  if (r.status===404) throw new Error('Could not find '+FILE+' in '+repo()+'.');
  if (!r.ok) throw new Error('GitHub answered '+r.status);
  const j = await r.json();
  const fresh = JSON.parse(b64dec(j.content));
  if (!Array.isArray(fresh.items)) throw new Error('The trip file is missing its items list.');
  pending.forEach(op => apply(fresh, op));
  sha = j.sha;
  trip = fresh; lastPull = new Date();
  store.set(K.cache, JSON.stringify(trip));
}
function apply(t, op){
  const i = t.items.findIndex(x => x.id===op.id);
  if (op.del) { if (i>=0) t.items.splice(i,1); return }
  if (op.patch) { if (i>=0) t.items[i] = {...t.items[i], ...op.patch}; return }
  if (i>=0) t.items[i] = op.item; else t.items.push(op.item);
}
function saveQueue(){
  return store.set(K.pending, JSON.stringify({repo:repo(), ops:pending}));
}
function change(op){
  apply(trip, op); pending.push(op);
  const saved = saveQueue();
  if (saved) store.set(K.cache, JSON.stringify(trip));
  render();
  clearTimeout(pushTimer); pushTimer = setTimeout(sync, 1200);
  note(saved ? 'Saving…' : 'Saving… Keep this page open: this device could not store your edit.');
}
async function push(){
  // Always start from the latest version, with the local queue already applied.
  for (let attempt=0; pending.length; attempt++){
    const sending = pending.slice();
    trip.updated = new Date().toISOString();
    const body = {message:'Update from trip app', content:b64enc(JSON.stringify(trip,null,1)), sha};
    const r = await fetch(api(), {method:'PUT', headers:hdr(), body:JSON.stringify(body)});
    if (r.status===409 || r.status===422) {
      if (attempt>=1) throw new Error('The data repo rejected the write ('+r.status+'). Check that your token has Contents: Read and write.');
      await pull();
      continue;
    }
    if (!r.ok) throw new Error('GitHub answered '+r.status+' while saving.');
    pending = pending.slice(sending.length);
    saveQueue();
    store.set(K.cache, JSON.stringify(trip));
    return;
  }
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
    <a class="btn sm" href="#refs">Booking codes</a><a class="btn sm" href="#timeline">Day by day</a></div>
    <details ${gaps.length?'open':''}><summary style="margin-top:14px;cursor:pointer;color:var(--sunink);font-weight:600">${gaps.length} travel steps to confirm</summary>
    ${gaps.map(i=>`<div class="row" style="border-top:1px solid var(--line);padding:6px 0">
      <div style="flex:1"><div class="sm-mute">${esc(i.date?fmtDay(i.date):'No date')}</div><b>${esc(i.title)}</b></div>
      <button class="btn sm" data-edit="${esc(i.id)}">Update</button></div>`).join('')}
    </details><p class="sm-mute">Update each leg when arranged. Checking off a task leaves its booking status unchanged.</p></div>
`;
}
function itemHTML(i){
  const ft = [i.from,i.to].filter(Boolean).join(' → ');
  return `<div class="item"><div class="tm">${esc(i.time||'–')}${i.time?'<small>'+esc(zone(i.tz))+'</small>':''}${i.end?`<small>→ ${esc(i.end)} ${esc(zone(i.endTz||i.tz))}</small>`:''}</div><div class="it">
  <h3>${esc(i.title)} ${unresolved(i)?'<span class="pill todo">Proposed</span>':pill(i.status)}</h3>${ft?`<div class="ft">${esc(ft)}</div>`:''}
  ${i.detail?`<div class="dt">${esc(i.detail)}</div>`:''}
  <div class="row">${links(i)}<span class="kind">${esc(KINDS[i.kind]||i.kind)}</span>${i.ref?`<span class="ref">${esc(i.ref)}</span><button class="btn sm" data-copy="${esc(i.ref)}">Copy</button>`:''}<button class="btn sm" data-edit="${esc(i.id)}">Edit</button></div></div></div>`;
}
// ---------- timeline ----------
const addDays = (d,n) => { const x=new Date(d+'T12:00:00Z'); x.setUTCDate(x.getUTCDate()+n); return x.toISOString().slice(0,10) };
const fmtShort = d => new Date(d+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
const localToday = () => { const n=new Date(); return n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0') };
function linkList(list){
  const seen = new Set();
  return list.filter(l => l && /^https:\/\//.test(l.url) && !seen.has(l.url) && seen.add(l.url)).map(l =>
    `<a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(l.url)}">${esc(l.label)} ↗</a>`).join(' ');
}
function timeline(days, keys, plan, tasks){
  const dated = plan.filter(i => i.date && !isOption(i));
  if (!dated.length) return '<p class="note">No plan items yet.</p>';
  const dates = dated.map(i=>i.date).sort(), first = dates[0], last = dates[dates.length-1];
  const stays = dated.filter(i=>i.kind==='stay').sort(sortT);
  const stayOn = d => { let s=null; for (const x of stays) if (x.date<=d) s=x; return s };
  const meta = trip.days || {}, today = localToday();
  const all = []; for (let d=first; d<=last; d=addDays(d,1)) all.push(d);
  const dayNo = d => all.indexOf(d)+1;
  const dayList = d => { const l=[...(days[d]||[])]; tasks.filter(i=>i.date===d && i.status!=='done' && !l.includes(i)).forEach(i=>l.push(i)); return l.sort((a,b)=>a.time && !b.time?-1:b.time && !a.time?1:sortT(a,b)) };
  const busy = d => dayList(d).length || (meta[d]||{}).summary;
  const sleepLine = d => d===last ? 'Home' : (stayOn(d)||{}).title || '';
  const chips = all.filter(busy).map(k=>`<button class="btn sm" data-day="${esc(k)}">${esc(fmtShort(k))}</button>`).join('');
  let html = `<p class="sm-mute">Local times · WET in Portugal · CET one hour ahead. Proposed times are estimates.</p><div class="row">${chips}</div>`;
  for (let n=0; n<all.length; ) {
    const d = all[n];
    if (!busy(d)) {
      let k = 1; while (n+k<all.length-1 && !busy(all[n+k])) k++;
      const e = all[n+k-1], s = stayOn(d), isToday = today>=d && today<=e;
      html += `<div class="tl quiet ${isToday?'today':''}"><h2>${esc(k>1?fmtShort(d)+' – '+fmtShort(e):fmtDay(d))}<span>Day ${n+1}${k>1?'–'+(n+k):''}${isToday?' · Today':''}</span></h2>
        <p class="sum">${esc(s ? 'Free '+(k>1?'days':'day')+' · sleep at '+s.title : 'Free day')}</p>
        ${s && (s.links||[]).length ? `<div class="row">${linkList(s.links)}</div>` : ''}</div>`;
      n += k; continue;
    }
    const m = meta[d] || {}, list = dayList(d), lks = linkList(m.links||[]), sl = sleepLine(d);
    html += `<div class="day ${d===today?'today':''}" id="day-${esc(d)}" style="scroll-margin-top:72px"><h2>${esc(fmtDay(d))}<span>Day ${dayNo(d)}${d===today?' · Today':''} · ${list.length} item${list.length===1?'':'s'}</span></h2>
      <div class="dayinfo">${m.summary?`<p class="sum">${esc(m.summary)}</p>`:''}${sl?`<div class="sm-mute">Sleep: <b>${esc(sl)}</b></div>`:''}${lks?`<div class="row">${lks}</div>`:''}</div>
      ${list.filter(i=>!isOption(i)).map(i=>i.kind==='task'?checkRow(i):itemHTML(i)).join('')}
      ${list.some(isOption) ? '<h3 class="option-label">Route options · not booked</h3>' + list.filter(isOption).map(itemHTML).join('') : ''}</div>`;
    n++;
  }
  if (days['']) html += `<div class="day" id="day-"><h2>Not scheduled yet<span>${days[''].length} items</span></h2>${days[''].map(i=>i.kind==='task'?checkRow(i):itemHTML(i)).join('')}</div>`;
  return html;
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
  $('#plan').innerHTML = overview(plan,tasks);
  $('#timeline').innerHTML = timeline(days,keys,plan,tasks);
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
const VIEWS = ['plan','timeline','arrival','todo','refs','sync'];
function route(){
  const connected = !!token() && !!trip;
  $('#setup').hidden = connected; $('#nav').hidden = !connected;
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'plan';
  VIEWS.forEach(x => { $('#v-'+x).hidden = !connected || x!==v });
  document.querySelectorAll('#tabs a').forEach(a => { if (a.getAttribute('href')==='#'+v) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current') });
}
addEventListener('hashchange', () => { route(); window.scrollTo(0,0); if (location.hash==='#timeline') document.querySelector('#timeline .today')?.scrollIntoView() });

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
  change({id:it.id, patch:{status:t.checked?'done':'todo'}});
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
  if (!editing) { o.id = 'u-'+Date.now().toString(36); o.order = items().length; o.group = o.kind==='task'?'todo':o.kind==='option'&&!o.date?'arrival':o.kind==='info'&&!o.date?'info':'plan' }
  if (editing) {
    const patch = Object.fromEntries([...F.elements].filter(el => el.name && o[el.name] !== (editing[el.name] ?? '')).map(el => [el.name,o[el.name]]));
    if (Object.keys(patch).length) change({id:o.id, patch});
  } else change({id:o.id, item:o});
  closeForm();
});
$('#del').addEventListener('click', () => {
  if (!editing) return; const b = $('#del');
  if (b.dataset.sure!=='1') { b.dataset.sure='1'; b.textContent='Tap again to delete'; return }
  change({id:editing.id, del:true}); closeForm();
});
$('#add').addEventListener('click', () => openForm(null));
$('#refresh').addEventListener('click', () => { note('Refreshing…'); sync(); });
$('#disconnect').addEventListener('click', () => {
  const b = $('#disconnect');
  if (b.dataset.sure!=='1') { b.dataset.sure='1'; b.textContent=pending.length ? 'Tap again: also discards unsynced edits' : 'Tap again: removes the token and saved copy'; return }
  [K.token, K.cache, K.pending].forEach(store.del); trip = null; sha = null; pending = [];
  location.hash = ''; location.reload();
});
$('#connect').addEventListener('click', async () => {
  const t = $('#token').value.trim(), r = $('#repo').value.trim(), msg = $('#setupmsg');
  if (!t) { msg.textContent = 'Paste the token first.'; return }
  if (!repoPattern.test(r)) { msg.textContent = 'Enter the private data repo as owner/repo.'; return }
  if (r !== repo()) { [K.cache,K.pending].forEach(store.del); trip = null; pending = []; }
  store.set(K.token, t); store.set(K.repo, r); msg.textContent = 'Connecting…';
  $('#connect').disabled = true;
  try { await pull(); $('#token').value=''; msg.textContent=''; render(); route(); if (pending.length) sync() }
  catch(e) { store.del(K.token); msg.textContent = "Couldn't connect: " + e.message }
  finally { $('#connect').disabled = false; }
});

// ---------- start ----------
$('#repo').value = repo();
try { const c = JSON.parse(store.get(K.cache)||'null'); if (c && Array.isArray(c.items)) trip = c } catch(_) {}
try {
  const q = JSON.parse(store.get(K.pending)||'null');
  if (q?.repo === repo() && Array.isArray(q.ops)) pending = q.ops;
} catch(_) {}
if (trip) pending.forEach(op => apply(trip,op));
render(); route();
function sync(){
  if (!token() || inFlight) return inFlight;
  inFlight = (async () => {
    let ok = false;
    try { await pull(); await push(); ok = true; note(''); render(); route() }
    catch(e) {
      const queued = pending.length ? (saveQueue() ? ' Edits are queued on this device.' : ' Keep this page open to preserve your unsaved edits.') : '';
      note((trip ? 'Showing the copy on this device. ' : '') + e.message + queued);
    }
    finally {
      inFlight = null;
      if (ok && pending.length) { clearTimeout(pushTimer); pushTimer = setTimeout(sync, 250); }
    }
  })();
  return inFlight;
}
sync();
addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (document.visibilityState==='visible') sync() });
setInterval(renderNext, 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
}
