/*****************************************************************
 * BRANDAHOLIC STORE CHECKLIST — FRONT END  (app.js)
 * Ctrl+F anchors: CONFIG | API | SPLASH | LOGIN | LOAD | RENDER | PHOTO | EVENTS
 *****************************************************************/

// ===================== CONFIG =====================
const API_URL = 'https://script.google.com/macros/s/AKfycbzCcMD64pvDNVyNy90rht78hfwbzBGfWmFSBkbaOAgR7LYTNyvD-A597oTtP1nVFcrv/exec';   // <-- Apps Script /exec URL
const BRAND = 'BRANDAHOLIC';
const SESSION_KEY = 'bc_session';
const AUTO_REFRESH_MS = 60000;
// =================== CONFIG END ===================

const $ = (id) => document.getElementById(id);
const state = { token: '', name: '', role: '', view: 'mine', section: 'Open', data: null, pending: null, staffFilter: '' };

// ===================== API =====================
async function api(action, data = {}) {
  // text/plain body (no custom headers) = no CORS preflight, which Apps Script cannot answer
  const res = await fetch(API_URL, { method: 'POST', body: JSON.stringify(Object.assign({ action, token: state.token }, data)) });
  let j;
  try { j = await res.json(); } catch (e) { throw new Error('Server not reachable. Check internet.'); }
  if (!j.ok && j.error === 'SESSION_EXPIRED') { doLogout(true); throw new Error('Session expired. Log in again.'); }
  if (!j.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}

// ===================== SPLASH =====================
function runSplash() {
  return new Promise((resolve) => {
    const splash = $('splash');
    if (sessionStorage.getItem('bc_splash')) { splash.remove(); return resolve(); }
    const word = $('signWord');
    const STEP = 170, START = 250;
    [...BRAND].forEach((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch;
      word.appendChild(s);
      setTimeout(() => s.classList.add('on'), START + i * STEP);
    });
    const afterWord = START + BRAND.length * STEP + 250;
    setTimeout(() => { $('tagline').classList.add('show'); $('loadbar').classList.add('show'); }, afterWord);
    setTimeout(() => $('loadbar').classList.add('run'), afterWord + 50);
    setTimeout(() => {
      splash.classList.add('fade');
      sessionStorage.setItem('bc_splash', '1');
      setTimeout(() => { splash.remove(); }, 550);
      resolve();
    }, afterWord + 1250);
  });
}

// ===================== LOGIN =====================
async function showLogin() {
  $('appScreen').classList.add('hidden');
  $('loginScreen').classList.remove('hidden');
  $('loginErr').textContent = '';
  try {
    const r = await api('staffList');
    $('loginName').innerHTML = '<option value="">Select your name</option>' +
      r.names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    const last = localStorage.getItem('bc_lastName');
    if (last && r.names.includes(last)) $('loginName').value = last;
  } catch (e) {
    $('loginName').innerHTML = '<option value="">Could not load names</option>';
    $('loginErr').textContent = e.message;
  }
}

async function doLogin() {
  const name = $('loginName').value;
  const pin = $('loginPin').value.trim();
  $('loginErr').textContent = '';
  if (!name) { $('loginErr').textContent = 'Select your name.'; return; }
  if (!pin) { $('loginErr').textContent = 'Enter your PIN.'; return; }
  const btn = $('loginBtn');
  btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const r = await api('login', { name, pin });
    state.token = r.token; state.name = r.name; state.role = r.role;
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token: r.token, name: r.name, role: r.role }));
    localStorage.setItem('bc_lastName', r.name);
    $('loginPin').value = '';
    openApp();
  } catch (e) {
    $('loginErr').textContent = e.message;
  } finally {
    btn.disabled = false; btn.textContent = 'Log in';
  }
}

function doLogout(silent) {
  if (!silent && state.token) api('logout').catch(() => {});
  state.token = ''; state.data = null;
  localStorage.removeItem(SESSION_KEY);
  showLogin();
}

function openApp() {
  $('loginScreen').classList.add('hidden');
  $('appScreen').classList.remove('hidden');
  $('hello').textContent = `Hi ${state.name}` + (state.role === 'Admin' ? ' · Admin' : '');
  $('viewTabs').classList.toggle('hidden', state.role !== 'Admin');
  if (state.role === 'Admin') { state.view = 'admin'; setActive('viewTabs', 'view', 'admin'); }
  syncAdminBar();
  load();
}

// ===================== LOAD =====================
let loading = false;
async function load(quiet) {
  if (loading || !state.token) return;
  loading = true;
  if (!quiet && !state.data) $('list').innerHTML = '<div class="empty">Loading tasks…</div>';
  try {
    if (state.view === 'admin') {
      state.data = await api('adminView', { date: $('adminDate').value || '' });
      if (!$('adminDate').value) $('adminDate').value = state.data.date;
      fillStaffFilter(state.data.staff);
    } else {
      state.data = await api('myTasks');
    }
    render();
    $('lastSync').textContent = 'Updated ' + (state.data.serverTime || '');
  } catch (e) {
    if (!quiet) $('list').innerHTML = `<div class="empty">${esc(e.message)}<br><br><button class="btn" onclick="load()">Try again</button></div>`;
  } finally {
    loading = false;
  }
}

function fillStaffFilter(staff) {
  const sel = $('staffFilter');
  const cur = state.staffFilter;
  sel.innerHTML = '<option value="">All staff</option>' + staff.map((s) => `<option value="${esc(s.name)}">${esc(s.name)}</option>`).join('');
  sel.value = staff.some((s) => s.name === cur) ? cur : '';
  state.staffFilter = sel.value;
}

// ===================== RENDER =====================
function render() {
  const d = state.data;
  if (!d) return;
  const isAdminView = state.view === 'admin';
  let tasks = d.tasks.filter((t) => t.section === state.section);
  if (isAdminView && state.staffFilter) tasks = tasks.filter((t) => splitDoers(t.doers).includes(state.staffFilter.toLowerCase()));
  tasks.sort((a, b) => mins(a.deadline) - mins(b.deadline));

  // summary for current section
  const c = count(tasks);
  $('summary').innerHTML =
    metric('m-done', c.Done, 'Done') + metric('m-late', c.Late, 'Late') +
    metric('m-pend', c.Pending + c['In Progress'], 'Pending') + metric('m-over', c.Overdue + c['Not Done'], isPast() ? 'Not done' : 'Overdue');

  // staff table (admin)
  $('staffTable').innerHTML = isAdminView && !state.staffFilter ? staffTable(d.tasks.filter((t) => t.section === state.section)) : '';

  if (!tasks.length) {
    $('list').innerHTML = `<div class="empty">No ${state.section === 'Open' ? 'store open' : 'store closing'} tasks ${isAdminView ? 'for this view' : 'for you today'}.</div>`;
    return;
  }
  $('list').innerHTML = tasks.map((t) => card(t, isAdminView)).join('');
}

function card(t, readOnly) {
  const rule = t.photoRule;
  const done = t.status === 'Done' || t.status === 'Late';
  const canAct = !readOnly && !done && t.date === (state.data.today || state.data.date) && !isPast();
  const who = done ? ` · by ${esc(t.afterBy)} at ${esc(t.afterTime)}` : '';
  let photos = '';
  if (rule === 'Both') photos = `<div class="photos">${ph(t.beforeThumb, t.beforeUrl, 'Before', t.beforeTime)}${ph(t.afterThumb, t.afterUrl, 'After', t.afterTime)}</div>`;
  else if (rule === 'After') photos = `<div class="photos one">${ph(t.afterThumb, t.afterUrl, 'Photo', t.afterTime)}</div>`;

  let actions = '';
  if (canAct) {
    if (rule === 'Both') {
      actions = `<div class="actions">
        <button class="btn ${t.beforeUrl ? '' : 'primary'}" ${t.beforeUrl ? 'disabled' : ''} onclick="takePhoto('${t.logId}','before')">&#128247; ${t.beforeUrl ? 'Before added' : 'Before photo'}</button>
        <button class="btn ${t.beforeUrl ? 'primary' : ''}" onclick="takePhoto('${t.logId}','after')">&#128247; After photo</button></div>`;
    } else if (rule === 'After') {
      actions = `<div class="actions"><button class="btn primary" onclick="takePhoto('${t.logId}','after')">&#128247; Take photo and finish</button></div>`;
    } else {
      actions = `<div class="actions"><button class="btn primary" onclick="markDone('${t.logId}')">&#10003; Mark as done</button></div>`;
    }
  }
  return `<div class="card" id="c_${t.logId}">
    <div class="card-top">
      <div><div class="task-name">${esc(t.task)}</div>
        <div class="meta">${t.deadline ? '&#9200; ' + esc(t.deadline) : 'No deadline'} · ${esc(t.doers.replace(/,/g, ', '))}${who}</div></div>
      <span class="badge s-${t.status.replace(/\s/g, '')}">${esc(t.status)}</span>
    </div>${photos}${actions}</div>`;
}

function ph(thumb, url, label, time) {
  if (!url) return `<div class="ph">${label}<br>not added</div>`;
  return `<div class="ph"><img src="${esc(thumb)}" alt="${label} photo" loading="lazy"
      onclick="openViewer('${esc(url)}')" onerror="this.outerHTML='<a href=&quot;${esc(url)}&quot; target=&quot;_blank&quot;>View ${label}</a>'">
    <div class="cap">${label}${time ? ' · ' + esc(time) : ''}</div></div>`;
}

function staffTable(tasks) {
  const map = {};
  tasks.forEach((t) => splitDoersRaw(t.doers).forEach((n) => {
    const k = n.toLowerCase();
    if (!map[k]) map[k] = { name: n, total: 0, done: 0, late: 0, open: 0, bad: 0 };
    const m = map[k]; m.total++;
    if (t.status === 'Done') m.done++;
    else if (t.status === 'Late') m.late++;
    else if (t.status === 'Overdue' || t.status === 'Not Done') m.bad++;
    else m.open++;
  }));
  const rows = Object.values(map).sort((a, b) => b.bad - a.bad || a.name.localeCompare(b.name));
  if (!rows.length) return '';
  return `<table class="stable"><tr><th>Staff</th><th>Tasks</th><th>Done</th><th>Late</th><th>Open</th><th>${isPast() ? 'Missed' : 'Overdue'}</th></tr>` +
    rows.map((r) => `<tr class="click" onclick="pickStaff('${esc(r.name)}')"><td>${esc(r.name)}</td><td>${r.total}</td>
      <td style="color:var(--green)">${r.done}</td><td style="color:var(--yellow)">${r.late}</td><td>${r.open}</td>
      <td style="color:var(--red)">${r.bad}</td></tr>`).join('') + '</table>';
}

function metric(cls, n, label) { return `<div class="metric ${cls}"><b>${n}</b><span>${label}</span></div>`; }
function count(tasks) {
  const c = { Done: 0, Late: 0, Pending: 0, 'In Progress': 0, Overdue: 0, 'Not Done': 0 };
  tasks.forEach((t) => { c[t.status] = (c[t.status] || 0) + 1; });
  return c;
}
function isPast() { return state.view === 'admin' && state.data && state.data.today && state.data.date < state.data.today; }

// ===================== PHOTO =====================
function takePhoto(logId, kind) {
  state.pending = { logId, kind };
  const inp = $('camInput');
  inp.value = '';
  inp.click();
}

async function onPhotoPicked(e) {
  const file = e.target.files && e.target.files[0];
  const p = state.pending;
  state.pending = null;
  if (!file || !p) return;
  const cardEl = $('c_' + p.logId);
  if (cardEl) cardEl.classList.add('busy');
  try {
    const t = state.data.tasks.find((x) => x.logId === p.logId);
    const image = await compressAndStamp(file, `${BRAND} · ${t ? t.task : ''} · ${p.kind.toUpperCase()} · ${state.name}`);
    const r = await api('upload', { logId: p.logId, kind: p.kind, image });
    replaceTask(r.task);
    toast(p.kind === 'before' ? 'Before photo saved. Add the after photo when the work is done.' :
      (r.task.status === 'Late' ? 'Saved, but marked Late (after deadline).' : 'Task done. Well done!'));
  } catch (err) {
    toast(err.message, true);
    if (cardEl) cardEl.classList.remove('busy');
  }
}

async function markDone(logId) {
  const cardEl = $('c_' + logId);
  if (cardEl) cardEl.classList.add('busy');
  try {
    const r = await api('upload', { logId, kind: 'done' });
    replaceTask(r.task);
    toast(r.task.status === 'Late' ? 'Marked done, but Late.' : 'Task done.');
  } catch (err) {
    toast(err.message, true);
    if (cardEl) cardEl.classList.remove('busy');
  }
}

function replaceTask(task) {
  const i = state.data.tasks.findIndex((x) => x.logId === task.logId);
  if (i >= 0) state.data.tasks[i] = task;
  render();
}

/** Shrinks the photo to max 1280px, adds a date/time/name strip at the bottom, returns JPEG data URL. */
function compressAndStamp(file, label) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const MAX = 1280;
      const s = Math.min(1, MAX / Math.max(img.width, img.height));
      const w = Math.round(img.width * s), h = Math.round(img.height * s);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const fs = Math.max(14, Math.round(w / 45));
      const band = fs * 2.6;
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.fillRect(0, h - band, w, band);
      ctx.fillStyle = '#ffd98a';
      ctx.font = `600 ${fs}px Inter, sans-serif`;
      ctx.fillText(label.slice(0, 80), fs * 0.6, h - band + fs * 1.1);
      ctx.fillStyle = '#ffffff';
      ctx.font = `${fs}px Inter, sans-serif`;
      ctx.fillText(new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }), fs * 0.6, h - band + fs * 2.2);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the photo. Try again.')); };
    img.src = url;
  });
}

function openViewer(url) {
  const id = (url.match(/\/d\/([\w-]+)/) || [])[1];
  $('viewerImg').src = id ? `https://drive.google.com/thumbnail?id=${id}&sz=w1600` : url;
  $('viewerLink').href = url;
  $('viewer').classList.remove('hidden');
}

// ===================== HELPERS =====================
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
function splitDoersRaw(d) { return String(d || '').split(/[,\/]/).map((x) => x.trim()).filter(Boolean); }
function splitDoers(d) { return splitDoersRaw(d).map((x) => x.toLowerCase()); }
function mins(s) {
  const m = String(s || '').trim().toUpperCase().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!m) return 9999;
  let h = +m[1]; if (m[3] === 'PM' && h < 12) h += 12; if (m[3] === 'AM' && h === 12) h = 0;
  return h * 60 + +m[2];
}
let toastTimer;
function toast(msg, bad) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast on' + (bad ? ' bad' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 3200);
}
function setActive(containerId, attr, value) {
  document.querySelectorAll(`#${containerId} button`).forEach((b) => b.classList.toggle('active', b.dataset[attr] === value));
}
function syncAdminBar() { $('adminBar').classList.toggle('hidden', state.view !== 'admin'); }
function pickStaff(name) { state.staffFilter = name; $('staffFilter').value = name; render(); }

// ===================== EVENTS =====================
$('loginBtn').addEventListener('click', doLogin);
$('loginPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
$('loginPin').addEventListener('input', () => { $('loginErr').textContent = ''; });
$('loginName').addEventListener('change', () => { $('loginErr').textContent = ''; });
$('logoutBtn').addEventListener('click', () => doLogout(false));
$('refreshBtn').addEventListener('click', () => load());
$('camInput').addEventListener('change', onPhotoPicked);
$('viewerClose').addEventListener('click', () => $('viewer').classList.add('hidden'));
$('viewer').addEventListener('click', (e) => { if (e.target.id === 'viewer') $('viewer').classList.add('hidden'); });
$('adminDate').addEventListener('change', () => { state.data = null; load(); });
$('staffFilter').addEventListener('change', (e) => { state.staffFilter = e.target.value; render(); });
document.querySelectorAll('#sectionTabs button').forEach((b) => b.addEventListener('click', () => {
  state.section = b.dataset.sec; setActive('sectionTabs', 'sec', state.section); render();
}));
document.querySelectorAll('#viewTabs button').forEach((b) => b.addEventListener('click', () => {
  state.view = b.dataset.view; state.data = null; setActive('viewTabs', 'view', state.view); syncAdminBar(); load();
}));
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(true); });
setInterval(() => { if (!document.hidden) load(true); }, AUTO_REFRESH_MS);

// auto-open the Closing tab in the evening
if (new Date().getHours() >= 21) { state.section = 'Close'; setActive('sectionTabs', 'sec', 'Close'); }

// service worker (installable app)
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

// ===================== START =====================
(async function start() {
  await runSplash();
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (s && s.token) { Object.assign(state, s); openApp(); return; }
  } catch (e) { /* ignore */ }
  showLogin();
})();
