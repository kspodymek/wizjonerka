// app.js - główny moduł, synchronizacja, modal, QR, powiadomienia
import * as Tasks from './components/tasks.js';
import * as Payments from './components/payments.js';
import * as Health from './components/health.js';
import * as Ideas from './components/ideas.js';
import * as Growth from './components/growth.js';

const STORAGE_KEY = 'wizjonerka_v2';
const DEFAULT_STATE = {
  tasks: [],
  payments: [],
  health: [],
  ideas: [],
  growth: [],
  meta: { lastSaved: null, notifications: false }
};

const state = loadState();

// global API
window.Wiz = { state, save, exportJSON, importJSON, registerChange };

// UI
const pages = document.querySelectorAll('.page');
document.querySelectorAll('.nav-btn').forEach(btn=>{
  btn.addEventListener('click', ()=> {
    document.querySelectorAll('.nav-btn').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    const t = btn.dataset.target;
    pages.forEach(p=> p.id === t ? p.classList.add('active') : p.classList.remove('active'));
  });
});

const modal = document.getElementById('modal');
const modalBody = document.getElementById('modalBody');
const modalTitle = document.getElementById('modalTitle');
document.getElementById('closeModal').addEventListener('click', ()=> modal.classList.add('hidden'));

function openModal(title, el){
  modalTitle.textContent = title;
  modalBody.innerHTML = '';
  if (typeof el === 'string') modalBody.innerHTML = el;
  else modalBody.appendChild(el);
  modal.classList.remove('hidden');
}
// expose openModal for components
document.querySelector('body').__openModal = openModal;

// Load / Save
function loadState(){
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try { return JSON.parse(raw); } catch(e){ console.error('load error', e); }
  }
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}
function save(){
  state.meta.lastSaved = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (window.BroadcastChannel) { try { const bc = new BroadcastChannel('wizjonerka_sync'); bc.postMessage({type:'sync'}); bc.close(); } catch(e){} }
}

// Export / Import
function exportJSON(){
  const data = JSON.stringify(state);
  const blob = new Blob([data], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'wizjonerka_backup.json'; a.click();
  URL.revokeObjectURL(url);
}
function importJSON(text){
  try {
    const obj = JSON.parse(text);
    Object.assign(state, obj);
    save();
    Tasks.renderAll(); Payments.renderAll(); Health.renderAll(); Ideas.renderAll(); Growth.renderAll();
    renderStart();
    alert('Import zakończony.');
  } catch(e){
    alert('Błąd importu: ' + e.message);
  }
}

// QR code generation (app URL or JSON)
function generateQRForData(){
  const wrap = document.getElementById('qrWrap');
  wrap.innerHTML = '';
  const data = JSON.stringify(state);
  const qr = document.createElement('div');
  try { new QRCode(qr, { text: data, width: 160, height: 160 }); } catch(e){ qr.textContent = 'QR unavailable'; }
  wrap.appendChild(qr);
}

// Notifications
function requestNotification(){
  if (!('Notification' in window)) { alert('Powiadomienia nieobsługiwane'); return; }
  Notification.requestPermission().then(p=>{
    if (p === 'granted') { state.meta.notifications = true; save(); scheduleDaily(); alert('Powiadomienia włączone.'); } else alert('Uprawnienia odrzucone.');
  });
}
function toggleNotifications(){
  if (state.meta.notifications) { state.meta.notifications = false; save(); alert('Powiadomienia wyłączone.'); } else requestNotification();
}
document.getElementById('btnNotifyToggle').addEventListener('click', toggleNotifications);

function scheduleDaily(){
  if (!state.meta.notifications) return;
  try { new Notification('Wizjonerka — Dzień', { body:'Sprawdź 1-3 najważniejsze zadania.' }); } catch(e){}
}

// UI buttons
document.getElementById('btnExport').addEventListener('click', exportJSON);
document.getElementById('btnImport').addEventListener('click', ()=> {
  const ta = document.createElement('textarea'); ta.style.width='100%'; ta.style.height='220px';
  ta.placeholder = 'Wklej JSON i kliknij Importuj';
  const btn = document.createElement('button'); btn.className='btn'; btn.textContent='Importuj';
  btn.addEventListener('click', ()=> { importJSON(ta.value); modal.classList.add('hidden'); });
  const wrap = document.createElement('div'); wrap.appendChild(ta); wrap.appendChild(btn);
  openModal('Import danych', wrap);
});

document.getElementById('btnSync').addEventListener('click', ()=> {
  if (navigator.share) {
    try { navigator.share({ title:'Wizjonerka backup', text: JSON.stringify(state) }); alert('Udostępniono dane.'); } catch(e){}
  } else {
    generateQRForData();
    alert('QR z danymi wygenerowany na dole strony. Skanuj telefonem i wklej JSON do importu.');
  }
});

// render start (overview)
function renderStart(){
  const startEl = document.getElementById('startList'); startEl.innerHTML = '';
  const list = [...state.tasks];
  list.sort((a,b)=> {
    if ((a.priority||4) !== (b.priority||4)) return (a.priority||4) - (b.priority||4);
    const ta = a.due ? new Date(a.due) : new Date(8640000000000000);
    const tb = b.due ? new Date(b.due) : new Date(8640000000000000);
    return ta - tb;
  });
  const pick = list.filter(t => t.q === 1).slice(0,3);
  if (pick.length === 0) pick.push(...list.slice(0,3));
  pick.forEach(t=>{
    const li = document.createElement('li'); li.className='task';
    li.innerHTML = `<div>${t.title || '(bez tytułu)'}</div><div class="badge ${badgeClass(t.priority)}">${badgeLabel(t.priority)}</div>`;
    startEl.appendChild(li);
  });

  const up = document.getElementById('upcomingPayments'); up.innerHTML = '';
  state.payments.sort((a,b)=> new Date(a.due||0) - new Date(b.due||0)).slice(0,5).forEach(p=>{
    const li = document.createElement('li'); li.className='payment';
    const days = daysUntil(p.due);
    const note = p.due ? (days>7 ? '🟢' : days>=1 ? '🟡' : '🔴') : '';
    li.innerHTML = `<div>${p.name} • ${p.amount || ''} zł</div><div>${p.due ? new Date(p.due).toLocaleDateString() : ''} ${note}</div>`;
    up.appendChild(li);
  });

  const todayEl = document.getElementById('todayTasks'); todayEl.innerHTML = '';
  const today = new Date(); today.setHours(0,0,0,0);
  state.tasks.filter(t=>{
    if (!t.due) return false;
    const d = new Date(t.due); d.setHours(0,0,0,0);
    return d.getTime() === today.getTime();
  }).forEach(t=>{
    const li = document.createElement('li'); li.className='task';
    li.innerHTML = `<div>${t.title}</div><div class="badge ${badgeClass(t.priority)}">${badgeLabel(t.priority)}</div>`;
    todayEl.appendChild(li);
  });
}

function daysUntil(dateStr){ if(!dateStr) return Infinity; const d=new Date(dateStr); d.setHours(0,0,0,0); const now=new Date(); now.setHours(0,0,0,0); return Math.round((d-now)/(1000*60*60*24)); }
function badgeClass(priority){ switch(priority){ case 1:return 'p-urgent'; case 2:return 'p-important'; case 3:return 'p-medium'; default:return 'p-low'; } }
function badgeLabel(priority){ return priority===1 ? '🔴' : priority===2 ? '🟠' : priority===3 ? '🟡' : '⚪'; }

// registerChange
function registerChange(){ save(); renderStart(); generateQRForData(); }
window.Wiz.registerChange = registerChange;

// init components
Tasks.init(state, window.Wiz);
Payments.init(state, window.Wiz);
Health.init(state, window.Wiz);
Ideas.init(state, window.Wiz);
Growth.init(state, window.Wiz);

renderStart();
generateQRForData();
