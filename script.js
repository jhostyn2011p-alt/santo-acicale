'use strict';

/* =========================================================
   Santo Acicale · Lógica del sitio y de la agenda
   ========================================================= */

/* ---------- CONFIGURACIÓN (edita solo esta parte) ---------- */
const CONFIG = {
  businessName: 'Santo Acicale',
  adminName: 'Nicolás Ramírez',

  // WhatsApp del administrador: código de país + número, sin "+" ni espacios.
  // Ejemplo Colombia: 573001234567 (aquí va el número real de Nicolás)
  adminWhatsApp: '573147359160',

  // URL de la aplicación web de Google Apps Script (ver Code.gs).
  // Si se deja vacía, la agenda funciona en MODO DEMOSTRACIÓN (solo en este navegador).
  apiUrl: 'https://script.google.com/macros/s/AKfycbyk3Qq_J1Sv56Cfln2w2Ni6bQ_cN2jRouXXsyaFTGdl01_flP2JVlPu1ayE6qbgtAKZ/exec',

  // Versión de los documentos legales (Términos y Política de Privacidad).
  // Cámbiala cada vez que modifiques esos documentos; debe coincidir con LEGAL_VERSION en Code.gs.
  legalVersion: '2026-12-11',

  timeZone: 'America/Bogota',
  slotMinutes: 120,        // duración de cada cita
  minLeadMinutes: 120,    // anticipación mínima para agendar
  daysAhead: 14,          // cuántos días hacia adelante se puede agendar

  // Horarios por día de la semana (0 = domingo … 6 = sábado). [apertura, cierre]
  // Lunes a viernes: solo en la tarde. Sábados y domingos: todo el día.
  hours: {
    0: ['08:00', '19:00'],
    1: ['12:00', '19:00'],
    2: ['12:00', '19:00'],
    3: ['12:00', '19:00'],
    4: ['12:00', '19:00'],
    5: ['12:00', '19:00'],
    6: ['08:00', '19:00']
  }
};
/* ----------------------------------------------------------- */

const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const DAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTH_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

/* ---------- Utilidades de fecha y hora ---------- */
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = (x) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
const fmt12 = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

// Fecha y hora actuales en la zona horaria del negocio (no la del dispositivo)
function nowInZone() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CONFIG.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

function dateParts(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

function addDays(dateStr, n) {
  const { y, m, d } = dateParts(dateStr);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function longDate(dateStr) {
  const { d, m, dow } = dateParts(dateStr);
  return `${DAY_NAMES[dow]} ${d} de ${MONTH_LONG[m - 1]}`;
}

function slotsFor(dateStr) {
  const range = CONFIG.hours[dateParts(dateStr).dow];
  if (!range) return [];
  const [open, close] = range.map(toMin);
  const out = [];
  for (let t = open; t + CONFIG.slotMinutes <= close; t += CONFIG.slotMinutes) out.push(fromMin(t));
  return out;
}

function isPast(dateStr, time) {
  const now = nowInZone();
  if (dateStr < now.date) return true;
  if (dateStr > now.date) return false;
  return toMin(time) < now.minutes + CONFIG.minLeadMinutes;
}

/* ---------- Almacenamiento / API ---------- */
const DEMO_KEY = 'sa_demo_bookings';
const demoRead = () => { try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || []; } catch (e) { return []; } };
const demoWrite = (list) => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(list)); } catch (e) { /* sin almacenamiento */ } };

async function fetchBooked(dateStr) {
  if (!CONFIG.apiUrl) return demoRead().filter((b) => b.date === dateStr).map((b) => b.time);
  const res = await fetch(`${CONFIG.apiUrl}?action=slots&date=${encodeURIComponent(dateStr)}`);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'API');
  return data.booked;
}

async function createBooking(payload) {
  if (!CONFIG.apiUrl) {
    const list = demoRead();
    if (list.some((b) => b.date === payload.date && b.time === payload.time)) return { ok: false, error: 'SLOT_TAKEN' };
    list.push({ date: payload.date, time: payload.time });
    demoWrite(list);
    return { ok: true, id: 'DEMO' };
  }
  // "text/plain" evita la solicitud previa (preflight) de CORS que Apps Script no soporta
  const res = await fetch(CONFIG.apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

/* ---------- WhatsApp ---------- */
function waLink(text) {
  return `https://wa.me/${CONFIG.adminWhatsApp}?text=${encodeURIComponent(text)}`;
}

function setupWhatsAppLinks() {
  $$('[data-wa]').forEach((a) => { a.href = waLink(a.dataset.waText || 'Hola Nicolás'); });

  $('#waForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#waName').value.trim();
    const msg = $('#waMsg').value.trim();
    if (!name || !msg) return;
    window.open(waLink(`Hola Nicolás, soy ${name}. ${msg}`), '_blank', 'noopener');
  });
}

/* ---------- Estado de atención y horarios ---------- */
function updateOpenStatus() {
  const now = nowInZone();
  const { dow } = dateParts(now.date);
  const today = CONFIG.hours[dow];
  let text = '';

  if (today) {
    const [open, close] = today.map(toMin);
    if (now.minutes >= open && now.minutes < close) text = `Hoy atendemos hasta las ${fmt12(today[1])}`;
    else if (now.minutes < open) text = `Hoy atendemos desde las ${fmt12(today[0])}`;
  }
  if (!text) {
    for (let i = 1; i <= 7; i++) {
      const next = CONFIG.hours[(dow + i) % 7];
      if (next) {
        const label = i === 1 ? 'Mañana' : `El ${DAY_NAMES[(dow + i) % 7].toLowerCase()}`;
        text = `${label} atendemos desde las ${fmt12(next[0])}`;
        break;
      }
    }
  }
  $('#openStatus').textContent = text ? `${text} · Servicio a domicilio` : 'Servicio a domicilio';
}

function renderHours() {
  const { dow: todayDow } = dateParts(nowInZone().date);
  const list = $('#hoursList');
  list.innerHTML = '';
  [1, 2, 3, 4, 5, 6, 0].forEach((d) => {
    const li = el('li', d === todayDow ? 'today' : '');
    li.append(el('span', '', DAY_NAMES[d]));
    const r = CONFIG.hours[d];
    li.append(el('span', '', r ? `${fmt12(r[0])} – ${fmt12(r[1])}` : 'Cerrado'));
    list.append(li);
  });
}

/* ---------- Agenda ---------- */
const form = $('#bookingForm');
let slotsToken = 0;

function renderDays() {
  const today = nowInZone().date;
  const wrap = $('#days');
  wrap.innerHTML = '';

  for (let i = 0; i <= CONFIG.daysAhead; i++) {
    const ds = addDays(today, i);
    const { d, m, dow } = dateParts(ds);
    const noSlots = slotsFor(ds).every((t) => isPast(ds, t));

    const label = el('label', 'day');
    const input = el('input');
    input.type = 'radio';
    input.name = 'day';
    input.value = ds;
    input.disabled = noSlots;
    input.setAttribute('aria-label', longDate(ds));
    input.addEventListener('change', () => loadSlots(ds));

    const box = el('span', 'day-box');
    box.append(el('small', '', i === 0 ? 'Hoy' : DAY_SHORT[dow]), el('strong', '', String(d)), el('em', '', MONTH_SHORT[m - 1]));

    label.append(input, box);
    wrap.append(label);
  }
}

async function loadSlots(dateStr) {
  const token = ++slotsToken;
  const box = $('#slots');
  const hint = $('#slotsHint');
  box.innerHTML = '';
  hint.textContent = 'Consultando horas disponibles…';

  let booked;
  try {
    booked = await fetchBooked(dateStr);
  } catch (err) {
    if (token !== slotsToken) return;
    hint.textContent = 'No pudimos consultar la agenda. Revisa tu conexión e inténtalo de nuevo.';
    return;
  }
  if (token !== slotsToken) return;

  let free = 0;
  slotsFor(dateStr).forEach((t) => {
    const taken = booked.includes(t);
    const disabled = taken || isPast(dateStr, t);
    if (!disabled) free++;

    const label = el('label', 'slot');
    const input = el('input');
    input.type = 'radio';
    input.name = 'slot';
    input.value = t;
    input.disabled = disabled;
    input.setAttribute('aria-label', `${fmt12(t)}${taken ? ', ocupada' : disabled ? ', no disponible' : ''}`);
    label.title = taken ? 'Ocupada' : disabled ? 'No disponible' : 'Disponible';
    label.append(input, el('span', 'slot-box', fmt12(t)));
    box.append(label);
  });

  hint.textContent = free
    ? `${free} ${free === 1 ? 'hora disponible' : 'horas disponibles'}. Las horas tachadas ya están ocupadas.`
    : 'No quedan horas libres este día. Prueba con otro día.';
}

function populateServices() {
  const select = $('#service');
  $$('.service-card').forEach((card) => {
    const opt = el('option', '', `${card.dataset.service} · ${card.dataset.price}`);
    opt.value = card.dataset.service;
    select.append(opt);
  });
  $$('[data-pick]').forEach((a) => {
    a.addEventListener('click', () => {
      const name = a.closest('.service-card').dataset.service;
      select.value = name;
    });
  });
}

function normalizePhone(raw) {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('57')) digits = digits.slice(2);
  return digits;
}

function readForm() {
  return {
    date: (form.querySelector('input[name="day"]:checked') || {}).value || '',
    time: (form.querySelector('input[name="slot"]:checked') || {}).value || '',
    name: $('#name').value.trim(),
    age: $('#age').value.trim(),
    phone: normalizePhone($('#phone').value),
    service: $('#service').value,
    address: $('#address').value.trim(),
    notes: $('#notes').value.trim(),
    acceptTerms: $('#acceptTerms').checked,
    acceptPrivacy: $('#acceptPrivacy').checked,
    guardianConsent: $('#guardianConsent').checked,
    website: $('#website').value
  };
}

/* Texto exacto de cada casilla tal como la vio la persona (queda guardado como prueba) */
function consentProof(d) {
  const text = (id) => $(id).closest('label').textContent.replace(/\s+/g, ' ').replace(' (se abre en una pestaña nueva)', '').trim();
  const proof = {
    legalVersion: CONFIG.legalVersion,
    termsText: text('#acceptTerms'),
    privacyText: text('#acceptPrivacy'),
    guardianText: isMinor(d.age) ? text('#guardianConsent') : '',
    userAgent: navigator.userAgent.slice(0, 200),
    language: navigator.language || '',
    page: location.origin === 'null' ? location.pathname : location.origin + location.pathname,
    clientTime: new Date().toISOString()
  };
  return proof;
}

const isMinor = (age) => { const n = Number(age); return Number.isInteger(n) && n >= 5 && n < 18; };

function syncGuardianRow() {
  const row = $('#guardianRow');
  const minor = isMinor($('#age').value);
  row.hidden = !minor;
  $('#guardianConsent').required = minor;
  if (!minor) $('#guardianConsent').checked = false;
}

function validate(d) {
  if (!d.date) return { field: 'days', message: 'Elige el día de tu cita.' };
  if (!d.time) return { field: 'slots', message: 'Elige una hora disponible.' };
  if (d.name.length < 3) return { field: 'name', message: 'Escribe tu nombre completo.' };
  const age = Number(d.age);
  if (!Number.isInteger(age) || age < 5 || age > 99) return { field: 'age', message: 'Escribe una edad válida (entre 5 y 99).' };
  if (!/^3\d{9}$/.test(d.phone)) return { field: 'phone', message: 'Escribe un celular colombiano válido de 10 dígitos (ej. 300 123 4567).' };
  if (!d.service) return { field: 'service', message: 'Selecciona un servicio.' };
  if (d.address.length < 6) return { field: 'address', message: 'Indica la dirección donde quieres el servicio.' };
  if (!d.acceptTerms) return { field: 'acceptTerms', message: 'Debes aceptar los Términos y Condiciones para agendar.' };
  if (!d.acceptPrivacy) return { field: 'acceptPrivacy', message: 'Debes aceptar la Política de Privacidad para agendar.' };
  if (isMinor(d.age) && !d.guardianConsent) return { field: 'guardianConsent', message: 'Para menores de 18 años, un padre, madre o representante legal debe dar su autorización.' };
  return null;
}

function setStatus(msg, type) {
  const s = $('#formStatus');
  s.textContent = msg;
  s.className = 'status' + (type ? ' ' + type : '');
}

function setBusy(busy) {
  const btn = $('#submitBtn');
  btn.disabled = busy;
  btn.textContent = busy ? 'Agendando…' : 'Confirmar cita';
}

function showConfirmation(d) {
  const summary = $('#cfSummary');
  summary.innerHTML = '';
  [
    ['Fecha', longDate(d.date)],
    ['Hora', fmt12(d.time)],
    ['Servicio', d.service],
    ['Nombre', d.name],
    ['Teléfono', d.phone],
    ['Lugar del servicio', d.address]
  ].forEach(([k, v]) => {
    const row = el('div');
    row.append(el('dt', '', k), el('dd', '', v));
    summary.append(row);
  });

  $('#cfNote').textContent = CONFIG.apiUrl
    ? `${CONFIG.adminName} ya recibió los detalles de tu cita y te contactará por WhatsApp para confirmar la llegada. Si quieres, también puedes enviárselos tú.`
    : 'Modo demostración: esta cita no fue enviada al administrador porque el servidor aún no está configurado.';

  const msg = [
    `Hola ${CONFIG.adminName.split(' ')[0]}, soy ${d.name}. Agendé una cita en ${CONFIG.businessName}:`,
    `📅 ${longDate(d.date)}`,
    `🕒 ${fmt12(d.time)}`,
    `✂️ ${d.service}`,
    `📍 ${d.address}`,
    `📞 ${d.phone}`
  ].join('\n');
  $('#cfWa').href = waLink(msg);

  form.hidden = true;
  const box = $('#confirmation');
  box.hidden = false;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  box.focus({ preventScroll: true });
}

function resetBooking() {
  form.reset();
  syncGuardianRow();
  form.hidden = false;
  $('#confirmation').hidden = true;
  $('#slots').innerHTML = '<p class="hint">Primero elige un día.</p>';
  $('#slotsHint').textContent = '';
  setStatus('');
  renderDays();
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function setupBooking() {
  renderHours();
  renderDays();
  populateServices();
  if (!CONFIG.apiUrl) $('#demoNote').hidden = false;
  $('#age').addEventListener('input', syncGuardianRow);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    setStatus('');
    $$('.invalid', form).forEach((n) => n.classList.remove('invalid'));

    const data = readForm();
    if (data.website) return; // robot detectado por el campo trampa

    const err = validate(data);
    if (err) {
      setStatus(err.message, 'error');
      const target = document.getElementById(err.field);
      if (target) {
        target.classList.add('invalid');
        if (['days', 'slots'].includes(err.field)) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        else target.focus();
      }
      return;
    }

    setBusy(true);
    try {
      const res = await createBooking({ ...data, age: Number(data.age), consentProof: consentProof(data) });
      if (res && res.ok) {
        showConfirmation(data);
      } else if (res && res.error === 'SLOT_TAKEN') {
        await loadSlots(data.date);
        setStatus('Esa hora acaba de ser reservada por otra persona. Elige otra hora disponible.', 'error');
      } else {
        setStatus((res && res.message) || 'No pudimos agendar tu cita. Inténtalo de nuevo en unos minutos.', 'error');
      }
    } catch (err2) {
      setStatus('Error de conexión. Revisa tu internet e inténtalo de nuevo.', 'error');
    } finally {
      setBusy(false);
    }
  });

  $('#cfAgain').addEventListener('click', resetBooking);
}

/* ---------- Interfaz general ---------- */
function setupUI() {
  const header = $('.site-header');
  const toggle = $('.nav-toggle');
  const menu = $('#menu');

  const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  toggle.addEventListener('click', () => {
    const open = menu.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
  });
  menu.addEventListener('click', (e) => {
    if (e.target.closest('a')) {
      menu.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    }
  });

  $('#year').textContent = new Date().getFullYear();

  const items = $$('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.12 });
    items.forEach((i) => io.observe(i));
  } else {
    items.forEach((i) => i.classList.add('in'));
  }
}

document.addEventListener('DOMContentLoaded', () => {
  setupUI();
  setupWhatsAppLinks();
  updateOpenStatus();
  setupBooking();
});