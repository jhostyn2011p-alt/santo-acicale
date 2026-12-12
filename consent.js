'use strict';

/* =========================================================
   Santo Acicale · Consentimiento de cookies y Google Analytics
   ---------------------------------------------------------
   - Las cookies NECESARIAS no requieren banner (el sitio solo guarda en tu navegador lo estrictamente
     indispensable para funcionar).
   - Google Analytics (cookies analíticas) NO se carga hasta que la persona lo acepte.
   - Mientras GA_MEASUREMENT_ID esté vacío, no se carga nada de Google y no se muestra el banner.
   ========================================================= */
(() => {
  /* ---------- CONFIGURACIÓN (edita solo esta parte) ---------- */
  // ID de medida de Google Analytics 4. Formato: 'G-XXXXXXXXXX'. Déjalo vacío para no usar Analytics.
  const GA_MEASUREMENT_ID = '';

  // Cambia esta versión cada vez que cambie la Política de Cookies: se volverá a pedir la elección.
  const POLICY_VERSION = '2026-12-11';
  const STORAGE_KEY = 'sa_cookie_consent';
  /* ----------------------------------------------------------- */

  const analyticsConfigured = /^G-[A-Z0-9]{6,}$/.test(GA_MEASUREMENT_ID);

  /* ---------- Almacenamiento de la elección ---------- */
  function readChoice() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return saved && saved.version === POLICY_VERSION ? saved : null;
    } catch (e) {
      return null;
    }
  }

  function saveChoice(analytics) {
    const choice = { analytics: Boolean(analytics), version: POLICY_VERSION, date: new Date().toISOString() };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(choice)); } catch (e) { /* sin almacenamiento */ }
    return choice;
  }

  /* ---------- Google Analytics ---------- */
  function loadAnalytics() {
    if (!analyticsConfigured || window.__saGaLoaded) return;
    window.__saGaLoaded = true;
    window['ga-disable-' + GA_MEASUREMENT_ID] = false;

    const tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_MEASUREMENT_ID);
    document.head.appendChild(tag);

    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA_MEASUREMENT_ID);
  }

  function stopAnalytics() {
    if (!analyticsConfigured) return;
    window['ga-disable-' + GA_MEASUREMENT_ID] = true; // Google deja de medir en esta página

    // Borra las cookies de Google Analytics (_ga y _ga_XXXX) del dominio y de su dominio padre
    const names = ['_ga', '_ga_' + GA_MEASUREMENT_ID.replace('G-', '')];
    const host = location.hostname.split('.');
    const domains = ['', location.hostname];
    if (host.length > 2) domains.push('.' + host.slice(-2).join('.'));
    names.forEach((n) => domains.forEach((d) => {
      document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + (d ? '; domain=' + d : '');
    }));
  }

  /* ---------- Banner ---------- */
  let banner = null;

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => node.setAttribute(k, v));
    if (text != null) node.textContent = text;
    return node;
  }

  function closeBanner() {
    if (banner) { banner.remove(); banner = null; }
  }

  function applyChoice(analytics) {
    saveChoice(analytics);
    if (analytics) loadAnalytics(); else stopAnalytics();
    closeBanner();
  }

  function openBanner() {
    if (!analyticsConfigured || banner) return;
    const current = readChoice();

    banner = el('div', { class: 'cookie-banner', role: 'dialog', 'aria-labelledby': 'ckTitle', 'aria-describedby': 'ckText', tabindex: '-1' });
    banner.append(el('h2', { id: 'ckTitle' }, 'Tu privacidad, tu decisión'));

    const text = el('p', { id: 'ckText' }, 'Usamos cookies necesarias para que el sitio funcione. Con tu permiso, también usamos cookies analíticas de Google Analytics para saber cuántas personas visitan la página y mejorarla. Puedes cambiar tu elección cuando quieras. ');
    const more = el('a', { href: 'cookies.html' }, 'Más información');
    text.append(more, '.');
    banner.append(text);

    const actions = el('div', { class: 'cookie-actions' });
    const reject = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Solo necesarias');
    const accept = el('button', { type: 'button', class: 'btn btn-primary' }, 'Aceptar analíticas');
    reject.addEventListener('click', () => applyChoice(false));
    accept.addEventListener('click', () => applyChoice(true));
    actions.append(reject, accept);
    banner.append(actions);

    if (current) banner.querySelector('.btn-' + (current.analytics ? 'primary' : 'ghost')).setAttribute('aria-describedby', 'ckTitle');
    document.body.append(banner);
    banner.focus({ preventScroll: true });

    banner.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeBanner();
    });
  }

  /* ---------- Arranque ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    const triggers = Array.from(document.querySelectorAll('[data-cookie-settings]'));

    if (!analyticsConfigured) {
      // Sin Analytics no hay cookies opcionales que gestionar: se oculta el botón del pie de página.
      triggers.forEach((t) => { const li = t.closest('li'); (li || t).remove(); });
      return;
    }

    triggers.forEach((t) => t.addEventListener('click', openBanner));

    const choice = readChoice();
    if (!choice) openBanner();
    else if (choice.analytics) loadAnalytics();
  });

  window.SantoConsent = { open: openBanner, analyticsEnabled: () => Boolean(readChoice() && readChoice().analytics) };
})();
