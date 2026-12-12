/**
 * Santo Acicale · Backend de la agenda (Google Apps Script)
 *
 * Qué hace:
 *  - Guarda cada cita en una hoja de Google Sheets ("Citas").
 *  - Informa qué horas ya están ocupadas para que la página las bloquee.
 *  - Evita citas dobles (bloqueo de concurrencia + validación en el servidor).
 *  - Envía un correo con el informe de cada cita al administrador (Nicolás Ramírez).
 *  - Registra en la hoja "Consentimientos" cuándo y cómo aceptó cada persona los Términos y la Política de Privacidad.
 *
 * Instalación: ver instrucciones al final de este archivo.
 */

const CONFIG = {
  ADMIN_EMAIL: 'CORREO_DE_NICOLAS@gmail.com', // <- cambia por el correo real de Nicolás
  SHEET_NAME: 'Citas',
  CONSENT_SHEET_NAME: 'Consentimientos',
  // Versión vigente de los Términos y la Política de Privacidad. Debe coincidir con legalVersion en script.js.
  // Cámbiala en ambos archivos cada vez que modifiques los documentos legales.
  LEGAL_VERSION: '2026-12-11',
  TIMEZONE: 'America/Bogota',
  SLOT_MINUTES: 60,
  MIN_LEAD_MINUTES: 120,
  DAYS_AHEAD: 14,
  // Debe coincidir con los horarios de script.js (0 = domingo … 6 = sábado)
  HOURS: {
    0: ['08:00', '19:00'],
    1: ['12:00', '19:00'],
    2: ['12:00', '19:00'],
    3: ['12:00', '19:00'],
    4: ['12:00', '19:00'],
    5: ['12:00', '19:00'],
    6: ['08:00', '19:00']
  }
};

const HEADERS = ['Creada', 'ID', 'Fecha', 'Hora', 'Nombre', 'Edad', 'Teléfono', 'Dirección', 'Servicio', 'Observaciones', 'Estado'];
const CONSENT_HEADERS = [
  'Fecha y hora (servidor)', 'ID cita', 'Nombre', 'Teléfono', 'Edad', 'Versión documentos',
  'Términos y Condiciones', 'Política de Privacidad', 'Autorización representante legal',
  'Texto aceptado: Términos', 'Texto aceptado: Privacidad', 'Texto aceptado: representante',
  'Método', 'Página', 'Idioma', 'Navegador', 'Hora del dispositivo'
];
const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/* ---------- Puntos de entrada ---------- */

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.action === 'slots') {
      const date = String(p.date || '');
      if (!isValidDate_(date)) return json_({ ok: false, error: 'BAD_DATE' });
      return json_({ ok: true, booked: bookedFor_(date) });
    }
    return json_({ ok: true, service: 'Agenda Santo Acicale' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'SERVER' });
  }
}

function doPost(e) {
  let lock;
  let booking = null;
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.website) return json_({ ok: true }); // campo trampa anti-spam

    const v = validate_(body);
    if (!v.ok) return json_(v);
    const d = v.data;

    lock = LockService.getScriptLock();
    lock.waitLock(15000);

    if (bookedFor_(d.date).indexOf(d.time) !== -1) return json_({ ok: false, error: 'SLOT_TAKEN' });

    const id = Utilities.getUuid().slice(0, 8).toUpperCase();
    getSheet_().appendRow([
      Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
      id, d.date, d.time,
      safe_(d.name), d.age, d.phone, safe_(d.address), safe_(d.service), safe_(d.notes),
      'Confirmada'
    ]);
    getConsentSheet_().appendRow([
      Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
      id, safe_(d.name), d.phone, d.age, d.consent.legalVersion,
      'Aceptó', 'Aceptó', d.consent.guardian ? 'Aceptó' : 'No aplica (mayor de edad)',
      safe_(d.consent.termsText), safe_(d.consent.privacyText), safe_(d.consent.guardianText),
      'Casilla en formulario web de agenda', safe_(d.consent.page), safe_(d.consent.language),
      safe_(d.consent.userAgent), safe_(d.consent.clientTime)
    ]);
    SpreadsheetApp.flush();
    booking = { id: id, data: d };
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'SERVER', message: 'No pudimos agendar tu cita. Inténtalo de nuevo.' });
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }

  // El correo se envía fuera del bloqueo; si falla, la cita igual queda guardada.
  try {
    notifyAdmin_(booking.id, booking.data);
  } catch (mailErr) {
    console.error('No se pudo enviar el correo: ' + mailErr);
  }
  return json_({ ok: true, id: booking.id });
}

/** Ejecuta esta función UNA vez desde el editor para autorizar permisos y crear la hoja. */
function setup() {
  getSheet_();
  getConsentSheet_();
  MailApp.getRemainingDailyQuota();
}

/* ---------- Hoja de cálculo ---------- */

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.SHEET_NAME);
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    // Texto plano para que Sheets no convierta fechas/horas/teléfonos
    sh.getRange('B:D').setNumberFormat('@');
    sh.getRange('G:G').setNumberFormat('@');
  }
  return sh;
}

/** Hoja de registro de aceptaciones (prueba de cuándo y cómo aceptó cada persona). */
function getConsentSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(CONFIG.CONSENT_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.CONSENT_SHEET_NAME);
    sh.appendRow(CONSENT_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, CONSENT_HEADERS.length).setFontWeight('bold');
    sh.getRange('B:D').setNumberFormat('@');
    // Aviso al editar: este registro es una evidencia y no debe modificarse a mano
    sh.protect().setDescription('Registro de consentimientos: no editar').setWarningOnly(true);
  }
  return sh;
}

/** Horas ocupadas de una fecha (las citas con Estado "Cancelada" liberan la hora). */
function bookedFor_(date) {
  const sh = getSheet_();
  if (sh.getLastRow() < 2) return [];
  const rows = sh.getDataRange().getDisplayValues();
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][2] === date && String(rows[i][10]).toLowerCase() !== 'cancelada') out.push(rows[i][3]);
  }
  return out;
}

/* ---------- Validación ---------- */

function validate_(b) {
  const fail = (message) => ({ ok: false, error: 'VALIDATION', message: message });
  const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

  const d = {
    date: str(b.date, 10),
    time: str(b.time, 5),
    name: str(b.name, 80),
    age: Number(b.age),
    phone: String(b.phone || '').replace(/\D/g, ''),
    address: str(b.address, 160),
    service: str(b.service, 80),
    notes: str(b.notes, 300)
  };
  if (d.phone.length === 12 && d.phone.indexOf('57') === 0) d.phone = d.phone.slice(2);

  if (b.acceptTerms !== true) return fail('Debes aceptar los Términos y Condiciones.');
  if (b.acceptPrivacy !== true) return fail('Debes aceptar la Política de Privacidad.');
  if (!isValidDate_(d.date)) return fail('Fecha inválida.');
  if (d.name.length < 3) return fail('Nombre inválido.');
  if (!(d.age >= 5 && d.age <= 99) || Math.floor(d.age) !== d.age) return fail('Edad inválida.');
  if (!/^3\d{9}$/.test(d.phone)) return fail('Teléfono inválido.');
  if (d.address.length < 6) return fail('Dirección inválida.');
  if (!d.service) return fail('Servicio inválido.');
  if (d.age < 18 && b.guardianConsent !== true) return fail('Para menores de 18 años se requiere la autorización de un representante legal.');

  // Prueba de aceptación enviada por la página
  const proof = b.consentProof || {};
  if (String(proof.legalVersion || '') !== CONFIG.LEGAL_VERSION) {
    return fail('Los documentos legales cambiaron. Recarga la página e inténtalo de nuevo.');
  }
  d.consent = {
    legalVersion: CONFIG.LEGAL_VERSION,
    guardian: d.age < 18,
    termsText: str(proof.termsText, 400),
    privacyText: str(proof.privacyText, 400),
    guardianText: d.age < 18 ? str(proof.guardianText, 500) : '',
    page: str(proof.page, 200),
    language: str(proof.language, 20),
    userAgent: str(proof.userAgent, 200),
    clientTime: str(proof.clientTime, 30)
  };

  // Fecha dentro de la ventana permitida
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const last = addDays_(today, CONFIG.DAYS_AHEAD);
  if (d.date < today || d.date > last) return fail('La fecha está fuera del rango permitido.');

  // La hora debe existir en el horario de ese día
  if (slotsFor_(d.date).indexOf(d.time) === -1) return fail('Esa hora no está disponible ese día.');

  // Anticipación mínima si es hoy
  if (d.date === today) {
    const nowMin = toMin_(Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'HH:mm'));
    if (toMin_(d.time) < nowMin + CONFIG.MIN_LEAD_MINUTES) return fail('Esa hora ya no está disponible.');
  }
  return { ok: true, data: d };
}

/* ---------- Correo al administrador ---------- */

function notifyAdmin_(id, d) {
  const parts = d.date.split('-').map(Number);
  const dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
  const fecha = DAY_NAMES[dow] + ' ' + d.date;
  const sheetUrl = SpreadsheetApp.getActiveSpreadsheet().getUrl();

  const body = [
    'Nueva cita a domicilio agendada desde la página web.',
    '',
    'ID: ' + id,
    'Fecha: ' + fecha,
    'Hora: ' + d.time,
    'Servicio: ' + d.service,
    '',
    'Cliente: ' + d.name,
    'Edad: ' + d.age,
    'Teléfono: ' + d.phone,
    'Lugar del servicio: ' + d.address,
    'Observaciones: ' + (d.notes || '—'),
    '',
    'Aceptó Términos y Política de Privacidad (versión ' + d.consent.legalVersion + ')' + (d.consent.guardian ? ' · MENOR DE EDAD: autorización de representante legal registrada' : '') + '.',
    '',
    'Escribirle por WhatsApp: https://wa.me/57' + d.phone,
    'Ver agenda completa: ' + sheetUrl,
    '',
    'Para cancelar una cita y liberar la hora, escribe "Cancelada" en la columna Estado de la hoja.'
  ].join('\n');

  MailApp.sendEmail({
    to: CONFIG.ADMIN_EMAIL,
    subject: 'Nueva cita ' + d.date + ' ' + d.time + ' · ' + d.name,
    body: body,
    name: 'Agenda Santo Acicale'
  });
}

/* ---------- Utilidades ---------- */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function isValidDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const p = s.split('-').map(Number);
  const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return dt.getUTCFullYear() === p[0] && dt.getUTCMonth() === p[1] - 1 && dt.getUTCDate() === p[2];
}

function addDays_(s, n) {
  const p = s.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
}

function toMin_(t) {
  const p = t.split(':').map(Number);
  return p[0] * 60 + p[1];
}

function fromMin_(x) {
  return ('0' + Math.floor(x / 60)).slice(-2) + ':' + ('0' + (x % 60)).slice(-2);
}

function slotsFor_(date) {
  const p = date.split('-').map(Number);
  const dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  const range = CONFIG.HOURS[dow];
  if (!range) return [];
  const out = [];
  for (let t = toMin_(range[0]); t + CONFIG.SLOT_MINUTES <= toMin_(range[1]); t += CONFIG.SLOT_MINUTES) out.push(fromMin_(t));
  return out;
}

/** Evita que Sheets interprete texto como fórmula (=, +, -, @). */
function safe_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/* =========================================================
 * INSTALACIÓN (una sola vez)
 * 1. Crea una hoja nueva en Google Sheets (sheets.new) con la cuenta de Nicolás.
 * 2. Menú Extensiones > Apps Script. Borra el contenido y pega este archivo completo.
 * 3. Cambia ADMIN_EMAIL por el correo de Nicolás.
 * 4. Selecciona la función "setup" y pulsa Ejecutar. Acepta los permisos (crea las hojas "Citas" y "Consentimientos").
 * 5. Implementar > Nueva implementación > Tipo: Aplicación web
 *      - Ejecutar como: Yo
 *      - Quién tiene acceso: Cualquier persona
 *    Copia la URL que termina en /exec.
 * 6. Pega esa URL en CONFIG.apiUrl dentro de script.js.
 * 7. Si cambias este código después, usa Implementar > Administrar implementaciones >
 *    Editar > Nueva versión, para que la URL siga igual.
 * ========================================================= */