// Asistente de voz: escucha el micrófono, envía el texto a Apps Script y lee la respuesta.
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const chat = $('chat'), entrada = $('entrada'), parcial = $('parcial');
  const btnMic = $('btnMic'), chkVoz = $('chkVoz'), dlg = $('dlgAjustes');

  /* ---------- Ajustes guardados en este navegador ---------- */
  const leer = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* modo privado */ } };
  let cfg = { url: leer('av_url'), pin: leer('av_pin') };
  chkVoz.checked = leer('av_voz') !== 'no';
  chkVoz.addEventListener('change', () => guardar('av_voz', chkVoz.checked ? 'si' : 'no'));

  function abrirAjustes() {
    $('cfgUrl').value = cfg.url;
    $('cfgPin').value = cfg.pin;
    dlg.showModal();
  }
  $('btnAjustes').addEventListener('click', abrirAjustes);
  $('btnCancelar').addEventListener('click', () => dlg.close());
  $('formAjustes').addEventListener('submit', e => {
    const url = $('cfgUrl').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(url)) {
      e.preventDefault();
      alert('La URL debe verse así: https://script.google.com/macros/s/…/exec');
      return;
    }
    cfg = { url: url, pin: $('cfgPin').value.trim() };
    guardar('av_url', cfg.url);
    guardar('av_pin', cfg.pin);
    enviar(null, 'resumen');
  });

  /* ---------- Chat ---------- */
  function burbuja(texto, quien, extra) {
    const div = document.createElement('div');
    div.className = 'msg ' + quien + (extra ? ' ' + extra : '');
    div.textContent = texto;
    chat.appendChild(div);
    div.scrollIntoView({ behavior: 'smooth', block: 'end' });
    return div;
  }

  function pintarItems(div, items) {
    if (!items || !items.length) return;
    const ul = document.createElement('ul');
    ul.className = 'items';
    items.slice(0, 10).forEach(t => {
      const li = document.createElement('li');
      li.textContent = t.id + '. ' + t.peticion;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = [t.alerta, t.prioridad && 'Prioridad ' + t.prioridad, t.limite && 'Vence ' + t.limite, t.categoria]
        .filter(Boolean).join(' · ');
      li.appendChild(meta);
      ul.appendChild(li);
    });
    div.appendChild(ul);
  }

  async function enviar(texto, accion) {
    if (!cfg.url) { abrirAjustes(); return; }
    if (texto) burbuja(texto, 'yo');
    const espera = burbuja('Pensando…', 'bot', 'pensando');
    try {
      // Content-Type text/plain evita la verificación CORS previa, que Apps Script no responde.
      const r = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ texto: texto || '', accion: accion || '', pin: cfg.pin })
      });
      const data = await r.json();
      espera.remove();
      const div = burbuja(data.reply || 'Sin respuesta.', 'bot', data.ok === false ? 'error' : '');
      pintarItems(div, data.items);
      hablar(data.reply);
    } catch (err) {
      espera.remove();
      burbuja('No pude conectarme con Apps Script. Revisa la URL en Ajustes y que la implementación tenga acceso para "Cualquier usuario". (' + err.message + ')', 'bot', 'error');
    }
  }

  $('formTexto').addEventListener('submit', e => {
    e.preventDefault();
    const t = entrada.value.trim();
    if (!t) return;
    entrada.value = '';
    enviar(t);
  });
  document.querySelectorAll('.chip').forEach(b => b.addEventListener('click', () => enviar(b.textContent)));

  /* ---------- Voz de salida ---------- */
  let vozEs = null;
  function elegirVoz() {
    const voces = speechSynthesis.getVoices();
    vozEs = voces.find(v => /es[-_](CO|419|MX|US)/i.test(v.lang)) || voces.find(v => /^es/i.test(v.lang)) || null;
  }
  if ('speechSynthesis' in window) {
    elegirVoz();
    speechSynthesis.onvoiceschanged = elegirVoz;
  }
  function hablar(texto) {
    if (!chkVoz.checked || !texto || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto.replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, ''));
    u.lang = vozEs ? vozEs.lang : 'es-CO';
    if (vozEs) u.voice = vozEs;
    u.rate = 1.05;
    speechSynthesis.speak(u);
  }

  /* ---------- Micrófono (Web Speech API) ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, escuchando = false, finalTxt = '';

  if (!SR) {
    btnMic.disabled = true;
    btnMic.title = 'Este navegador no soporta reconocimiento de voz. Usa Chrome o Edge.';
    parcial.textContent = 'Tu navegador no reconoce voz; usa Chrome o Edge, o escribe.';
  } else {
    rec = new SR();
    rec.lang = 'es-CO';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => { escuchando = true; finalTxt = ''; btnMic.classList.add('escuchando'); parcial.textContent = 'Te escucho…'; };
    rec.onresult = ev => {
      let interino = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalTxt += t; else interino += t;
      }
      parcial.textContent = (finalTxt + ' ' + interino).trim();
    };
    rec.onerror = ev => {
      const msgs = {
        'not-allowed': 'Permiso de micrófono denegado. Actívalo en el candado de la barra de direcciones.',
        'no-speech': 'No escuché nada. Intenta de nuevo.',
        'audio-capture': 'No encontré un micrófono.',
        'network': 'El reconocimiento de voz necesita internet.'
      };
      parcial.textContent = msgs[ev.error] || 'Error de voz: ' + ev.error;
    };
    rec.onend = () => {
      escuchando = false;
      btnMic.classList.remove('escuchando');
      const t = finalTxt.trim();
      if (t) { parcial.textContent = ''; enviar(t); }
    };

    btnMic.addEventListener('click', () => {
      if (escuchando) { rec.stop(); return; }
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      try { rec.start(); } catch (e) { /* ya estaba iniciado */ }
    });
  }

  /* ---------- Inicio ---------- */
  burbuja('Hola 👋 Toca el micrófono y dime, por ejemplo: "Anota pagar el predial para el viernes, prioridad alta", o pregúntame "¿qué me falta?".', 'bot');
  if (cfg.url) enviar(null, 'resumen'); else abrirAjustes();
})();
