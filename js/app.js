import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, BUCKET } from './config.js';
import { CHECKLIST } from './data.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (s) => document.querySelector(s);
const state = new Map();
let session = null;

const slug = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 3500);
}

function setupTabs() {
  const tabs = [...document.querySelectorAll('[role=tab]')];
  const show = (tab) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    history.replaceState(null, '', '#' + tab.dataset.hash);
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t));
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      next.focus(); show(next);
    });
  });
  show(tabs.find((t) => '#' + t.dataset.hash === location.hash) || tabs[0]);
}

function renderChecklist() {
  const list = $('#list');
  for (const [group, items] of Object.entries(CHECKLIST)) {
    const art = el('article', 'month');
    art.append(el('h3', null, group));
    for (const item of items) {
      const label = el('label');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.dataset.id = slug(group + '-' + item);
      cb.dataset.name = item;
      cb.addEventListener('change', () => toggle(cb));
      label.append(cb, el('span', null, item));
      art.append(label);
    }
    list.append(art);
  }
}
const checks = () => [...document.querySelectorAll('#list input')];

function paint() {
  const cs = checks();
  cs.forEach((c) => { c.checked = !!state.get(c.dataset.id); c.disabled = !session; });
  const done = cs.filter((c) => c.checked).length;
  $('#count').textContent = `${done} de ${cs.length} itens`;
  $('#bar').style.width = (cs.length ? (done / cs.length) * 100 : 0) + '%';
}

async function loadStatus() {
  const { data, error } = await sb.from('checklist_status').select('item_id,checked');
  if (error) return toast('Não foi possível carregar o enxoval.', true);
  state.clear();
  data.forEach((r) => state.set(r.item_id, r.checked));
  paint();
}

async function toggle(cb) {
  if (!session) return paint();
  const prev = !cb.checked;
  state.set(cb.dataset.id, cb.checked);
  paint();
  const { error } = await sb.from('checklist_status')
    .upsert({ item_id: cb.dataset.id, checked: cb.checked, updated_at: new Date().toISOString() });
  if (error) { state.set(cb.dataset.id, prev); paint(); toast('Erro ao salvar. Tente novamente.', true); }
}

async function resetList() {
  if (!session || !confirm('Deseja limpar todas as marcações?')) return;
  const now = new Date().toISOString();
  const rows = checks().map((c) => ({ item_id: c.dataset.id, checked: false, updated_at: now }));
  const { error } = await sb.from('checklist_status').upsert(rows);
  if (error) return toast('Erro ao limpar marcações.', true);
  await loadStatus();
  toast('Marcações limpas.');
}

function shareWhatsApp() {
  const cs = checks();
  const done = cs.filter((c) => c.checked).length;
  const pending = cs.filter((c) => !c.checked).slice(0, 8).map((c) => '• ' + c.dataset.name).join('\n');
  const link = location.href.split('#')[0];
  const txt = `💙 Enxoval do Miguel\n✅ ${done} de ${cs.length} itens já adquiridos.\n\nPróximos itens:\n${pending || 'Tudo marcado! 🎉'}\n\nLista completa: ${link}`;
  window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank', 'noopener');
}

const photoUrl = (path) => sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
const fmtDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR');

function updateCard(u) {
  const art = el('article', 'update');
  art.append(el('h3', null, `Semana ${u.week}`));
  const meta = el('div', 'meta');
  if (u.exam_date) meta.append(el('span', 'chip', '📅 ' + fmtDate(u.exam_date)));
  if (u.size_cm != null) meta.append(el('span', 'chip', `📏 ${String(u.size_cm).replace('.', ',')} cm`));
  if (u.weight_g != null) meta.append(el('span', 'chip', `⚖️ ${u.weight_g} g`));
  if (meta.children.length) art.append(meta);
  if (u.notes) art.append(el('p', null, u.notes));
  if (u.photo_paths?.length) {
    const grid = el('div', 'photos');
    u.photo_paths.forEach((p, i) => {
      const a = el('a'); a.href = photoUrl(p); a.target = '_blank'; a.rel = 'noopener';
      const img = el('img'); img.src = a.href; img.loading = 'lazy';
      img.alt = `Ultrassom da semana ${u.week}, foto ${i + 1}`;
      a.append(img); grid.append(a);
    });
    art.append(grid);
  }
  if (session) {
    const del = el('button', 'btn danger', 'Excluir');
    del.type = 'button';
    del.style.marginTop = '12px';
    del.addEventListener('click', () => deleteUpdate(u));
    art.append(del);
  }
  return art;
}

async function loadUpdates() {
  const wrap = $('#timeline');
  const { data, error } = await sb.from('pregnancy_updates').select('*')
    .order('week', { ascending: false }).order('created_at', { ascending: false });
  if (error) return toast('Não foi possível carregar a gestação.', true);
  wrap.replaceChildren(...(data.length ? data.map(updateCard) : [el('p', 'note', 'Nenhuma atualização publicada ainda. 💙')]));
}

async function compress(file, max = 1600) {
  const img = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}

async function saveUpdate(e) {
  e.preventDefault();
  if (!session) return;
  const f = e.target;
  const btn = f.querySelector('[type=submit]');
  btn.disabled = true; btn.textContent = 'Salvando…';
  const uploaded = [];
  try {
    const files = [...f.photos.files];
    if (files.length > 6) throw new Error('Envie no máximo 6 fotos por atualização.');
    for (const file of files) {
      if (!file.type.startsWith('image/')) throw new Error('Envie apenas imagens.');
      const blob = await compress(file);
      const path = `semana-${f.week.value}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
      if (error) throw error;
      uploaded.push(path);
    }
    const num = (v) => (v === '' ? null : Number(v));
    const { error } = await sb.from('pregnancy_updates').insert({
      week: Number(f.week.value),
      exam_date: f.exam_date.value || null,
      size_cm: num(f.size_cm.value),
      weight_g: num(f.weight_g.value),
      notes: f.notes.value.trim() || null,
      photo_paths: uploaded
    });
    if (error) throw error;
    f.reset();
    toast('Atualização salva! 💙');
    loadUpdates();
  } catch (err) {
    if (uploaded.length) await sb.storage.from(BUCKET).remove(uploaded);
    toast(err.message || 'Erro ao salvar.', true);
  } finally {
    btn.disabled = false; btn.textContent = 'Salvar atualização';
  }
}

async function deleteUpdate(u) {
  if (!confirm(`Excluir a atualização da semana ${u.week}?`)) return;
  if (u.photo_paths?.length) await sb.storage.from(BUCKET).remove(u.photo_paths);
  const { error } = await sb.from('pregnancy_updates').delete().eq('id', u.id);
  if (error) return toast('Erro ao excluir.', true);
  toast('Atualização excluída.');
  loadUpdates();
}

function setupAuth() {
  const dlg = $('#loginDialog');
  $('#authBtn').addEventListener('click', async () => {
    if (session) { await sb.auth.signOut(); toast('Você saiu do modo edição.'); }
    else dlg.showModal();
  });
  $('#cancelLogin').addEventListener('click', () => dlg.close());
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value, password: f.password.value });
    if (error) return toast('Erro no login: ' + error.message, true);
    f.reset(); dlg.close(); toast('Modo edição ativado.');
  });
  sb.auth.onAuthStateChange((_evt, s) => {
    session = s;
    document.body.classList.toggle('is-editor', !!s);
    $('#authBtn').textContent = s ? 'Sair do modo edição' : 'Entrar para editar';
    paint();
    loadUpdates();
  });
}

setupTabs();
renderChecklist();
setupAuth();
loadStatus();
$('#shareBtn').addEventListener('click', shareWhatsApp);
$('#resetBtn').addEventListener('click', resetList);
$('#updateForm').addEventListener('submit', saveUpdate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadStatus(); });