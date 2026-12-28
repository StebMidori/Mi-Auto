'use strict';
(() => {
  if (window.top !== window.self) { document.body.textContent = ''; return; }   // no se abre dentro de otra página
  const VER = '1.2', BLOQUEO = 3 * 60e3, INACTIVO = 10 * 60e3, MAX_PIN = 5;
  const $ = q => document.querySelector(q), app = $('#app'), tapa = $('#tapa'), te = new TextEncoder(), td = new TextDecoder();

  /* ---------- Utilidades ---------- */
  function h(t, a, ...k) {
    const e = document.createElement(t);
    for (const [n, v] of Object.entries(a || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (n.startsWith('on')) e.addEventListener(n.slice(2), v);
      else if (n === 'value') e.value = v;
      else e.setAttribute(n, v === true ? '' : v);
    }
    for (const c of k.flat(9)) if (c !== null && c !== undefined && c !== false) e.append(c);
    return e;
  }
  const din = n => 'S/ ' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ent = n => Math.round(n).toLocaleString('en-US');
  const fec = f => f ? f.split('-').reverse().join('/') : '';
  const hoy = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const dia = f => Math.round(Date.parse(f + 'T00:00:00Z') / 864e5);
  const suma = r => (r.rep || 0) + (r.mo || 0) + (r.sd || 0);
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : hex(crypto.getRandomValues(new Uint8Array(16)));
  const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
  const b64 = b => { let s = ''; b = new Uint8Array(b); for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  function numero(s) {
    s = String(s || '').replace(/[\sS/]/g, ''); if (!s) return null;
    s = /^\d+,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
    return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) / 100 : NaN;
  }
  let avT;
  function aviso(t) { const a = $('#aviso'); a.replaceChildren(h('div', null, t)); clearTimeout(avT); avT = setTimeout(() => a.replaceChildren(), 4500); }

  /* ---------- Almacén local (cifrado) ---------- */
  const db = new Promise((ok, no) => { const r = indexedDB.open('mi-auto', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (m, f) => { const d = await db; return new Promise((ok, no) => { const t = d.transaction('k', m), r = f(t.objectStore('k')); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); };
  const lee = k => tx('readonly', s => s.get(k)), pon = (k, v) => tx('readwrite', s => s.put(v, k)), quita = k => tx('readwrite', s => s.delete(k));
  const aes = r => crypto.subtle.importKey('raw', r, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const cif = async (k, b) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv, c: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, b) }; };
  const des = (k, o) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: o.iv }, k, o.c);
  async function pbk(t, salt, it) {
    const k = await crypto.subtle.importKey('raw', te.encode(t.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations: it }, k, 256);
  }
  async function hk(m, info) {
    const k = await crypto.subtle.importKey('raw', m, 'HKDF', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: te.encode(info) }, k, 256);
  }
  let meta = null, raw = null, dk = null, tok = null, S = null, cola = [], F = null, tab = 'panel', filtro = { d: '', h: '', c: '' }, hojaAb = null, reto = null;
  const guarda = async (k, v) => { if (dk) await pon(k, await cif(dk, te.encode(JSON.stringify(v)))); };
  const abre = async k => { const o = await lee(k); return o ? JSON.parse(td.decode(await des(dk, o))) : null; };
  let mapa = {};                                                   // fotos ya subidas: evita perder el enlace si se edita durante la subida
  const real = r => typeof r === 'string' && r.startsWith('tmp:') && !cola.some(o => o.op === 'foto' && 'tmp:' + o.pid === r) ? mapa[r.slice(4)] || '' : r;
  const guardaTodo = async () => { await guarda('mapa', mapa); await guarda('estado', S); await guarda('cola', cola); };
  const guardaMeta = () => pon('meta', meta);

  /* ---------- Conexión con Google ---------- */
  const MSG = {
    red: 'No hay conexión con Google.', respuesta: 'Google no respondió como se esperaba. Revisa el enlace y que la implementación permita acceso a "Cualquier persona".',
    clave: 'La clave no es correcta.', bloqueado: 'Ingreso bloqueado por varios intentos fallidos.', sinclave: 'Primero crea la clave desde el menú Mantenimiento de tu hoja.',
    sinhoja: 'Falta preparar la hoja: usa el menú Mantenimiento > Preparar hoja.', codigo: 'El código no es correcto.', vencido: 'El código venció. Ingresa otra vez.',
    espera: 'Pediste varios códigos. Espera 10 minutos.', sesion: 'El acceso venció. Ingresa otra vez.', ocupado: 'La hoja está ocupada. Intenta de nuevo.',
    foto: 'No se pudo procesar la foto.', datos: 'Hay un dato que la hoja no aceptó.', interno: 'Hubo un error en la hoja. Intenta de nuevo.'
  };
  const decir = e => { let m = MSG[e.message] || MSG.interno; if (e.min) m += ' Intenta en ' + e.min + ' min.'; return m; };
  async function api(q, url) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 90e3); let r;
    try { r = await fetch(url || meta.url, { method: 'POST', body: JSON.stringify(q), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: ac.signal }); }
    catch (x) { throw new Error(navigator.onLine === false ? 'red' : 'respuesta'); } finally { clearTimeout(t); }
    let j; try { j = await r.json(); } catch (x) { throw new Error('respuesta'); }
    if (!j || !j.ok) { const e = new Error(j && j.e || 'interno'); e.min = j && j.min; throw e; }
    return j;
  }

  let sinc = false, estadoRed = '', gen = 0;
  async function sincroniza(ruido) {
    if (sinc || !dk) return;
    if (!tok) { estadoRed = 'Falta ingresar'; pinta(); return; }
    const g = gen; let bien = false, choque = false; sinc = true; estadoRed = 'Actualizando…'; pintaRed();
    try {
      for (const f of cola.filter(o => o.op === 'foto')) {
        const r = await api({ a: 'foto', t: tok, d: f.d }); if (g !== gen) return; mapa[f.pid] = r.id;
        const cam = x => { if (x && x.recibo === 'tmp:' + f.pid) x.recibo = r.id; };
        S.regs.forEach(cam); cola.forEach(o => cam(o.r)); cam(F); cola = cola.filter(o => o !== f); await guardaTodo();
      }
      do {
        cola.forEach(o => { if (o.op === 'reg') o.r.recibo = real(o.r.recibo); });
        const lote = cola.filter(o => o.op !== 'foto' && !o.mal).slice(0, 100);
        const r = await api({ a: 'sync', t: tok, ops: lote });
        if (g !== gen) return;
        const mal = (r.rechazos || []).map(x => { lote[x.i].mal = x.campo; return lote[x.i]; });
        cola = cola.filter(o => !lote.includes(o) || mal.includes(o));
        cola.forEach(o => { const x = o.op === 'reg' && !r.conflictos.includes(o.r.id) && !o.mal && lote.some(l => l.op === 'reg' && !l.mal && l.r.id === o.r.id) && r.regs.find(y => y.id === o.r.id); if (x) o.r.rev = x.rev; });
        S = { regs: r.regs, svcs: r.svcs, aj: r.aj, ts: Date.now() };
        cola.forEach(aplica); await guardaTodo();
        if (mal.length) choque = true, aviso('La hoja no aceptó el dato "' + mal[0].mal + '". Corrígelo en Más > Cambios por corregir.');
        if (r.conflictos.length) choque = true, aviso('Un registro cambió antes en otro equipo. Se mantuvo esa versión: revísalo.');
      } while (cola.some(o => o.op !== 'foto' && !o.mal) && !cola.some(o => o.op === 'foto'));
      estadoRed = ''; bien = true; if (ruido && !choque) aviso('Datos actualizados.');
    } catch (e) {
      if (g !== gen) return;
      estadoRed = e.message === 'red' ? 'Sin conexión' : e.message === 'sesion' ? 'Falta ingresar' : 'Sin actualizar';
      if (e.message === 'sesion') { tok = null; await quita('token'); }
      if (ruido || !['red', 'sesion', 'ocupado'].includes(e.message)) aviso(decir(e));
    } finally { if (g === gen) { sinc = false; if (dk) pinta(); if (bien && cola.some(o => !o.mal)) setTimeout(sincroniza, 50); } }
  }
  function aplica(o) {
    if (o.op === 'reg') { const i = S.regs.findIndex(r => r.id === o.r.id); if (i < 0) S.regs.push({ ...o.r }); else S.regs[i] = { ...o.r }; }
    if (o.op === 'svc') { const i = S.svcs.findIndex(s => s.servicio === o.s.servicio); if (i < 0) S.svcs.push({ web: '', nota: '', ...o.s }); else S.svcs[i] = { ...S.svcs[i], ...o.s }; }
    if (o.op === 'aj') S.aj[o.k] = o.v;
  }
  async function encola(...ops) {
    for (const o of ops) {
      if (o.op === 'reg') { // si el mismo registro ya espera, se reemplaza y conserva su versión base
        const p = !sinc && cola.find(x => x.op === 'reg' && x.r.id === o.r.id); if (p) { delete p.mal; p.r = { ...o.r, rev: p.r.rev }; aplica(p); continue; }
      }
      cola.push(o); aplica(o);
    }
    await guardaTodo(); pinta(); sincroniza();
  }

  /* ---------- Cálculos ---------- */
  const act = () => S.regs.filter(r => r.estado !== 'borrado');
  const orden = l => l.slice().sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id));
  const svc = n => S.svcs.find(s => s.servicio === n) || { icono: '📦', categoria: 'Otros', servicio: n };
  function kmHoy() {
    const p = act().filter(r => r.km > 0).map(r => ({ f: r.fecha, k: r.km })), o = Number(S.aj.odometro);
    if (o > 0 && S.aj.odometro_fecha) p.push({ f: S.aj.odometro_fecha, k: o });
    if (!p.length) return { km: 0, est: true, ult: 0 };
    const k = Math.max(...p.map(x => x.k)), f = p.filter(x => x.k === k).map(x => x.f).sort().pop();
    const v = p.filter(x => dia(x.f) >= dia(f) - 730).sort((a, b) => a.f.localeCompare(b.f) || a.k - b.k)[0];
    const dd = dia(f) - dia(v.f), r = dd > 0 ? (k - v.k) / dd : 0, d = Math.max(0, dia(hoy()) - dia(f));
    return { km: Math.round(k + r * d), est: d > 0 && r > 0, ult: k, f };
  }
  function masMeses(f, m) { const d = new Date(f + 'T00:00:00Z'), n = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m); d.setUTCDate(Math.min(n, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString().slice(0, 10); }
  function proximos() {
    const km = kmHoy().km, H = dia(hoy()), ad = Number(S.aj.aviso_dias) || 30, ak = Number(S.aj.aviso_km) || 500, A = act();
    return S.svcs.filter(s => s.km || s.meses).map(s => {
      const m = A.filter(r => r.servicio === s.servicio);
      const uf = [s.uf, ...m.map(r => r.fecha)].filter(Boolean).sort().pop() || '', uk = Math.max(0, s.uk || 0, ...m.map(r => r.km || 0));
      const vf = uf && s.meses ? masMeses(uf, s.meses) : '', vk = uk && s.km ? uk + s.km : s.vk || 0;
      const df = vf ? dia(vf) - H : null, dk = vk ? Math.round(vk - km) : null;
      const uso = Math.max(0, vf ? (H - dia(uf)) / (dia(vf) - dia(uf)) : 0, vk && s.km ? 1 - dk / s.km : 0);
      const e = !vf && !vk ? 'Sin registro' : (df !== null && df < 0) || (dk !== null && dk < 0) ? 'Vencido' : (df !== null && df <= ad) || (dk !== null && dk <= ak) ? 'Próximo' : 'Al día';
      return { s, uf, uk, vf, vk, df, dk, uso, e, p: { 'Vencido': 3000, 'Próximo': 2000, 'Al día': 1000, 'Sin registro': 0 }[e] + Math.min(900, uso * 100) };
    }).sort((a, b) => b.p - a.p);
  }
  const etq = e => h('span', { class: 'e ' + { 'Vencido': 'v', 'Próximo': 'p', 'Al día': 'd', 'Sin registro': 's' }[e] }, e);
  const dd = n => ent(n) + (n === 1 ? ' día' : ' días');
  function falta(x) {
    const o = [];
    if (x.df !== null) o.push(x.df < 0 ? `venció hace ${dd(-x.df)}` : x.df === 0 ? 'vence hoy' : (x.df === 1 ? 'falta ' : 'faltan ') + dd(x.df));
    if (x.dk !== null) o.push(x.dk < 0 ? `pasó por ${ent(-x.dk)} km` : `faltan ${ent(x.dk)} km`);
    return o.join(' · ') || 'Aún no lo registras';
  }

  /* ---------- Pantallas de acceso ---------- */
  const entrada = (...k) => app.replaceChildren(h('div', { class: 'ent' }, h('div', { class: 't' }, ...k)));
  const campo = (t, a) => { const i = h('input', a); return [h('label', null, t, i), i]; };
  const err = () => h('p', { class: 'err', role: 'alert' });
  const ocupa = async (b, e, f) => { if (b.disabled) return; const t = b.textContent; b.disabled = true; b.textContent = 'Un momento…'; e.textContent = ''; try { await f(); } catch (x) { e.textContent = x.txt || decir(x); } finally { b.disabled = false; b.textContent = t; } };
  const falla = t => { const e = new Error('x'); e.txt = t; return e; };
  const enter = (i, b) => i.addEventListener('keydown', e => { if (e.key === 'Enter') b.click(); });

  function pConfigurar() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), inst = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const [l, i] = campo('Enlace de tu hoja (termina en /exec)', { type: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://script.google.com/macros/s/…/exec' });
    const e = err(), b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => {
      const u = i.value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)) throw falla('El enlace debe empezar con https://script.google.com/macros/s/ y terminar en /exec.');
      const r = await api({ a: 'info' }, u); if (!r.salt) throw new Error('sinclave');
      meta = { url: u, salt: r.salt, iter: r.iter, fallos: 0 }; pIngreso();
    }) }, 'Conectar');
    enter(i, b);
    entrada(h('h1', null, '🚗 Mi auto'), h('p', { class: 'm' }, 'Conecta la app con tu hoja de Google. Se hace una vez por equipo.'),
      ios && !inst && h('p', { class: 'e p', style: null }, 'Primero toca Compartir > Agregar a inicio'), ios && !inst && h('p', { class: 'm' }, 'Después abre la app desde su icono y continúa ahí.'), l, e, b);
  }
  function pIngreso() {
    const [l, i] = campo('Clave', { type: 'password', autocomplete: 'current-password' });
    const [l2, n] = campo('Nombre de este equipo', { maxlength: 40, value: meta.eq || (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Celular' : 'PC') });
    const e = err(), b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => {
      if (!i.value) throw falla('Escribe tu clave.');
      const inf = await api({ a: 'info' }); if (!inf.salt) throw new Error('sinclave');
      if (inf.iter < 300000) throw new Error('respuesta');
      const m = await pbk(i.value, inf.salt, inf.iter), p = hex(await hk(m, 'ingreso'));
      meta.eq = n.value.trim() || 'Equipo';
      reto = { id: (await api({ a: 'ingreso', p, eq: meta.eq })).reto, m, salt: inf.salt, iter: inf.iter }; pCodigo();
    }) }, 'Ingresar');
    enter(i, b);
    entrada(h('h1', null, 'Ingresa con tu clave'), h('p', { class: 'm' }, 'Es la que creaste desde el menú de tu hoja.'), l, l2, e, b,
      dk ? h('button', { class: 'b l', onclick: pinta }, 'Volver') : h('button', { class: 'b l', onclick: async () => { if (!(await lee('meta'))) meta = null; meta ? inicia() : pConfigurar(); } }, 'Volver'));
  }
  function pCodigo() {
    const [l, i] = campo('Código de 6 dígitos', { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, class: 'pin' });
    const e = err(), b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => {
      const t = (await api({ a: 'codigo', reto: reto.id, c: i.value.trim() })).t, kp = await aes(await hk(reto.m, 'local'));
      meta.salt = reto.salt; meta.iter = reto.iter;
      if (!raw) {
        const w = meta.wClave; let r = null;
        if (w) try { r = new Uint8Array(await des(kp, w)); } catch (x) { }
        if (!r) { if (w) { await quita('estado'); await quita('cola'); await quita('borrador'); } r = crypto.getRandomValues(new Uint8Array(32)); delete meta.wPin; }
        raw = r; dk = await aes(raw); S = await abre('estado') || { regs: [], svcs: [], aj: {}, ts: 0 }; cola = await abre('cola') || []; mapa = await abre('mapa') || {};
      }
      meta.wClave = await cif(kp, raw); tok = t; reto = null; await guarda('token', tok);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
      if (meta.wPin) { await guardaMeta(); pinta(); sincroniza(true); } else pCrearPin();
    }) }, 'Verificar');
    enter(i, b);
    entrada(h('h1', null, 'Revisa tu correo'), h('p', { class: 'm' }, 'Enviamos un código a tu correo de Google. Vence en 10 minutos.'), l, e, b, h('button', { class: 'b l', onclick: pIngreso }, 'Volver'));
    i.focus();
  }
  const pinDebil = p => /^(\d)\1+$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p) || /^(\d\d\d)\1$/.test(p) || /^(\d\d)\1\1$/.test(p);
  function pCrearPin(volver) {
    const a = { type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'off', class: 'pin' }, [l, i] = campo('PIN de 6 dígitos', a), [l2, j] = campo('Repite el PIN', a);
    const e = err(), b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => {
      if (!/^\d{6}$/.test(i.value)) throw falla('Usa 6 dígitos.');
      if (pinDebil(i.value)) throw falla('Ese PIN es muy fácil de adivinar. Elige otro.');
      if (i.value !== j.value) throw falla('Los PIN no coinciden.');
      meta.sPin = hex(crypto.getRandomValues(new Uint8Array(16)));
      meta.wPin = await cif(await aes(await pbk(i.value, meta.sPin, 600000)), raw); meta.fallos = 0; await guardaMeta(); await guardaTodo(); pinta(); sincroniza();
    }) }, 'Guardar PIN');
    enter(j, b);
    entrada(h('h1', null, 'Crea un PIN'), h('p', { class: 'm' }, 'Lo pedirá la app al abrirse en este equipo.'), l, l2, e, b, volver && h('button', { class: 'b l', onclick: pinta }, 'Volver'));
  }
  async function entrar(r) {
    raw = r; dk = await aes(raw);
    S = await abre('estado') || { regs: [], svcs: [], aj: {}, ts: 0 }; cola = await abre('cola') || []; mapa = await abre('mapa') || {}; tok = await abre('token'); F = await abre('borrador');
    tab = 'panel'; pinta(); if (F) formulario(); sincroniza();
  }
  function pPin() {
    const [l, i] = campo('PIN', { type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'off', class: 'pin' });
    const e = err(), b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => {
      if (!/^\d{6}$/.test(i.value)) throw falla('Escribe los 6 dígitos.');
      meta.fallos = (meta.fallos || 0) + 1; await guardaMeta();                 // se cuenta antes de comprobar
      const k = await aes(await pbk(i.value, meta.sPin, 600000)); let r;
      try { r = new Uint8Array(await des(k, meta.wPin)); } catch (x) {
        i.value = '';
        if (meta.fallos >= MAX_PIN) { delete meta.wPin; await guardaMeta(); return pClaveLocal(); }
        throw falla(`PIN incorrecto. Te quedan ${MAX_PIN - meta.fallos} intentos.`);
      }
      meta.fallos = 0; await guardaMeta(); await entrar(r);
    }) }, 'Abrir');
    enter(i, b); i.addEventListener('input', () => { if (i.value.length === 6) b.click(); });
    entrada(h('h1', null, '🚗 Mi auto'), l, e, b, h('button', { class: 'b l', onclick: pClaveLocal }, 'Olvidé mi PIN'));
    i.focus();
  }
  function pClaveLocal() {
    const [l, i] = campo('Clave', { type: 'password', autocomplete: 'current-password' });
    const e = err(), b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => {
      const k = await aes(await hk(await pbk(i.value, meta.salt, meta.iter), 'local')); let r;
      try { r = new Uint8Array(await des(k, meta.wClave)); } catch (x) { throw falla('La clave no es correcta. Si la cambiaste en tu hoja, usa "Ingresar de nuevo".'); }
      raw = r; dk = await aes(raw); S = await abre('estado') || { regs: [], svcs: [], aj: {}, ts: 0 }; cola = await abre('cola') || []; mapa = await abre('mapa') || {}; tok = await abre('token'); pCrearPin();
    }) }, 'Continuar');
    enter(i, b);
    entrada(h('h1', null, 'Ingresa con tu clave'), h('p', { class: 'm' }, 'Tus datos siguen guardados. Después crearás un PIN nuevo.'), l, e, b,
      h('button', { class: 'b l', onclick: pIngreso }, 'Ingresar de nuevo'), meta.wPin && h('button', { class: 'b l', onclick: pPin }, 'Volver'));
  }
  function bloquea() { gen++; sinc = false; estadoRed = ''; raw = dk = tok = S = null; cola = []; mapa = {}; F = null; cierraHoja(true); app.replaceChildren(); inicia(); }
  function inicia() { if (!meta) pConfigurar(); else if (meta.wPin) pPin(); else if (meta.wClave) pClaveLocal(); else pIngreso(); }

  /* ---------- App ---------- */
  function pintaRed() { const e = $('#red'); if (e) e.textContent = red(); }
  const red = () => estadoRed || (cola.some(o => o.mal) ? cola.filter(o => o.mal).length + ' por corregir' : cola.length ? cola.length + ' por enviar' : S.ts ? 'Al día ' + new Date(S.ts).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : '');
  function pinta() {
    if (!dk || !S || !meta.wPin) return;
    const T = { panel: ['Panel', vPanel], historial: ['Historial', vHistorial], proximos: ['Próximos servicios', vProximos], mas: ['Más', vMas] }[tab], y = scrollY;
    const nb = (k, i, t, f) => h('button', { onclick: f || (() => { tab = k; pinta(); scrollTo(0, 0); }), 'aria-current': tab === k ? 'page' : null }, h('span', { 'aria-hidden': 'true' }, i), t);
    app.replaceChildren(
      h('header', { class: 'cab' }, h('div', { class: 'in' }, h('h1', null, S.aj.auto && tab === 'panel' ? S.aj.auto + (S.aj.placa ? ' · ' + S.aj.placa : '') : T[0], h('small', { id: 'red' }, red())),
        h('button', { onclick: () => tok ? sincroniza(true) : pIngreso(), 'aria-label': 'Actualizar datos' }, tok ? '↻ Actualizar' : 'Ingresar'))),
      h('main', null, T[1]()),
      h('nav', { 'aria-label': 'Secciones' }, h('div', { class: 'in' }, nb('panel', '📊', 'Panel'), nb('historial', '📋', 'Historial'), nb('nueva', '➕', 'Nueva', () => nuevaOrden()), nb('proximos', '⏰', 'Próximos'), nb('mas', '⚙️', 'Más'))));
    scrollTo(0, y);
  }
  const barras = l => { const m = Math.max(...l.map(x => x[1]), 1); return h('div', { class: 'barras' }, l.map(([t, v]) => { const i = h('i'); i.style.width = v / m * 100 + '%'; return h('div', null, h('span', null, t), i, h('b', null, din(v))); })); };
  const filaReg = r => { const s = svc(r.servicio); return h('button', { class: 'fila', onclick: () => detalle(r.id) }, h('span', { class: 'ic', 'aria-hidden': 'true' }, s.icono), h('span', { class: 'cu' }, h('b', null, r.servicio), h('br'), h('span', { class: 'm' }, [fec(r.fecha), r.km && ent(r.km) + ' km', r.taller].filter(Boolean).join(' · ') + (r.recibo ? ' 📎' : ''))), h('span', { class: 'mt' }, din(suma(r)))); };
  const filaProx = x => h('button', { class: 'fila', onclick: () => editaSvc(x.s, x) }, h('span', { class: 'ic', 'aria-hidden': 'true' }, x.s.icono), h('span', { class: 'cu' }, h('b', null, x.s.servicio), h('br'), h('span', { class: 'm' }, falta(x))), etq(x.e));
  const agrupa = (l, f) => { const o = {}; l.forEach(r => { const k = f(r); o[k] = (o[k] || 0) + suma(r); }); return Object.entries(o); };

  function vPanel() {
    const A = act(); if (!A.length) return [h('div', { class: 't' }, h('h3', null, 'Empieza aquí'), h('p', null, 'Registra tu primera orden o importa tu historial.'), h('button', { class: 'b o', onclick: () => nuevaOrden() }, 'Nueva orden'), botonImportar())];
    const tot = A.reduce((s, r) => s + suma(r), 0), an = hoy().slice(0, 4), k = kmHoy(), P = proximos(), ven = P.filter(x => x.e === 'Vencido').length, por = P.filter(x => x.e === 'Próximo').length;
    const kp = (t, v, m) => h('div', { class: 't' }, h('span', { class: 'm' }, t), h('b', null, v), h('span', { class: 'm' }, m));
    return [h('div', { class: 'kpi' }, kp('Gasto total', din(tot), A.length + ' registros'), kp('Gasto en ' + an, din(A.filter(r => r.fecha.startsWith(an)).reduce((s, r) => s + suma(r), 0)), ' '),
      h('button', { class: 't', onclick: odometro }, h('span', { class: 'm' }, 'Kilometraje'), h('b', null, ent(k.km) + ' km'), h('span', { class: 'm' }, k.est ? 'Estimado; último ' + ent(k.ult) : 'Al ' + fec(k.f)), h('span', { class: 'ac' }, '✏️ Actualizar')), kp('Gasto por km', k.km ? din(tot / k.km) : '–', 'Total ÷ km')),
      h('h2', null, `Lo más urgente: ${ven} vencidos, ${por} por vencer`), h('div', { class: 't' }, P.slice(0, 5).map(filaProx)),
      h('h2', null, 'Gasto por año'), h('div', { class: 't' }, barras(agrupa(A, r => r.fecha.slice(0, 4)).sort((a, b) => a[0].localeCompare(b[0])))),
      h('h2', null, 'Gasto por categoría'), h('div', { class: 't' }, barras(agrupa(A, r => svc(r.servicio).categoria).sort((a, b) => b[1] - a[1]))),
      h('h2', null, 'Últimos registros'), h('div', { class: 't' }, orden(A).slice(0, 5).map(filaReg))];
  }
  const filtrados = () => orden(act().filter(r => (!filtro.d || r.fecha >= filtro.d) && (!filtro.h || r.fecha <= filtro.h) && (!filtro.c || svc(r.servicio).categoria === filtro.c)));
  function vHistorial() {
    const cats = [...new Set(S.svcs.map(s => s.categoria))].sort(), L = filtrados(), cam = k => e => { filtro[k] = e.target.value; pinta(); };
    return [h('div', { class: 't' }, h('div', { class: 'dos' }, h('label', null, 'Desde', h('input', { type: 'date', value: filtro.d, onchange: cam('d') })), h('label', null, 'Hasta', h('input', { type: 'date', value: filtro.h, onchange: cam('h') }))),
      h('label', null, 'Categoría', h('select', { onchange: cam('c') }, h('option', { value: '' }, 'Todas'), cats.map(c => h('option', { value: c, selected: c === filtro.c }, c)))),
      h('div', { class: 'tot' }, h('span', null, L.length + ' registros'), h('span', null, din(L.reduce((s, r) => s + suma(r), 0)))),
      h('div', { class: 'dos' }, h('button', { class: 'b o', disabled: !L.length, onclick: aPdf }, 'Reporte PDF'), h('button', { class: 'b', disabled: !L.length, onclick: aExcel }, 'Excel'))),
      h('div', { class: 't' }, L.length ? L.map(filaReg) : h('p', { class: 'm' }, 'No hay registros con esos filtros.'))];
  }
  function vProximos() {
    const k = kmHoy();
    return [h('div', { class: 't' }, h('p', null, 'Kilometraje usado: ', h('b', null, ent(k.km) + ' km'), k.est ? ' (estimado)' : ''), h('button', { class: 'b l', onclick: odometro }, 'Actualizar mi kilometraje')),
      h('div', { class: 't' }, proximos().map(filaProx)), h('button', { class: 'b l', onclick: () => editaSvc(null) }, 'Agregar un servicio'), h('p', { class: 'm' }, 'Toca un servicio para ver la frecuencia recomendada o cambiar tu intervalo.')];
  }
  function vMas() {
    const pap = orden(S.regs.filter(r => r.estado === 'borrado')), pen = cola.length, mal = cola.filter(o => o.mal);
    return [mal.length > 0 && [h('h2', null, 'Cambios por corregir'), h('div', { class: 't' }, mal.map(o => h('div', { class: 'fila' }, h('span', { class: 'cu' }, h('b', null, o.op === 'reg' ? o.r.servicio + ' · ' + fec(o.r.fecha) : o.op === 'svc' ? o.s.servicio : 'Ajuste'), h('br'), h('span', { class: 'm' }, 'Revisa: ' + o.mal)),
        o.op === 'reg' && h('button', { class: 'b l', onclick: () => editar(o.r) }, 'Corregir'), h('button', { class: 'b x', onclick: () => { if (confirm('Se descartará solo este cambio. ¿Continuar?')) { cola = cola.filter(z => z !== o); guardaTodo().then(() => sincroniza(true)); } } }, 'Descartar'))))],
      h('h2', null, 'Datos'), h('div', { class: 't' }, h('button', { class: 'b l', onclick: datosAuto }, 'Datos del auto y avisos'), h('button', { class: 'b l', onclick: aExcelTodo }, 'Descargar todo en Excel'), botonImportar(),
      h('button', { class: 'b l', onclick: () => hoja('Papelera', pap.length ? pap.map(r => h('div', { class: 'fila' }, h('span', { class: 'cu' }, h('b', null, r.servicio), h('br'), h('span', { class: 'm' }, fec(r.fecha) + ' · ' + din(suma(r)))), h('button', { class: 'b l', onclick: async () => { await encola({ op: 'reg', r: { ...r, estado: 'activo' } }); cierraHoja(); aviso('Registro recuperado.'); } }, 'Recuperar'))) : h('p', null, 'No hay registros borrados.')) }, 'Papelera (' + pap.length + ')')),
      h('h2', null, 'Seguridad'), h('div', { class: 't' }, h('button', { class: 'b l', onclick: bloquea }, 'Bloquear ahora'), h('button', { class: 'b l', onclick: () => pCrearPin(true) }, 'Cambiar PIN'),
        pen > 0 && h('button', { class: 'b x', onclick: () => { if (confirm('Se perderán ' + pen + ' cambios que aún no llegan a tu hoja. ¿Descartarlos?')) { cola = []; guardaTodo().then(() => sincroniza(true)); } } }, 'Descartar ' + pen + ' cambios sin enviar'),
        h('button', { class: 'b x', onclick: salir }, 'Quitar la app de este equipo')),
      h('p', { class: 'm' }, 'Versión ' + VER + '. Tus datos están en tu hoja de Google y, cifrados, en este equipo.')];
  }
  async function salir() {
    if (!confirm((cola.length ? 'Hay ' + cola.length + ' cambios sin enviar que se perderán. ' : '') + 'Se borrarán los datos de este equipo. Tu hoja de Google no cambia. ¿Continuar?')) return;
    try { if (tok) await api({ a: 'salir', t: tok }); } catch (x) { }
    await tx('readwrite', s => s.clear()); meta = null; bloquea();
  }

  /* ---------- Ventanas ---------- */
  function hoja(t, ...k) {
    cierraHoja(true); const ant = document.activeElement;
    const c = h('button', { onclick: () => cierraHoja(), 'aria-label': 'Cerrar' }, '✕'), v = h('div', { class: 'vel' }, h('div', { class: 'hoja', role: 'dialog', 'aria-modal': 'true', 'aria-label': t }, h('header', null, h('h2', null, t), c), ...k));
    document.body.append(v); document.body.style.overflow = 'hidden'; hojaAb = { v, ant }; c.focus();
  }
  function cierraHoja(f) {
    if (!hojaAb) return;
    if (!f && F && (F.lineas.some(l => l.servicio || l.detalle || l.rep || l.mo || l.sd) || F.foto) && !confirm('¿Cerrar sin guardar?')) return;
    if (!f && F) { F = null; quita('borrador'); }
    hojaAb.v.remove(); document.body.style.overflow = ''; const a = hojaAb.ant; hojaAb = null; if (a && a.isConnected) a.focus();
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') cierraHoja(); });

  /* ---------- Órdenes ---------- */
  const linea = () => ({ servicio: '', detalle: '', rep: '', mo: '', sd: '' });
  function nuevaOrden() { F = { fecha: hoy(), km: '', taller: '', doc: '', notas: '', foto: '', recibo: '', lineas: [linea()] }; formulario(); }
  function editar(r) { F = { id: r.id, fecha: r.fecha, km: r.km ?? '', taller: r.taller, doc: r.doc, notas: r.notas, foto: '', recibo: r.recibo, lineas: [{ servicio: r.servicio, detalle: r.detalle, rep: r.rep ?? '', mo: r.mo ?? '', sd: r.sd ?? '' }] }; formulario(); }
  function formulario() {
    const e = err(), cu = h('div'), tot = h('span'), ft = h('div'), talleres = [...new Set(orden(act()).map(r => r.taller).filter(Boolean))].slice(0, 20), k = kmHoy();
    const c = (o, n, t, a) => h('label', null, t, h(a && a.area ? 'textarea' : 'input', { value: o[n], ...a, area: null, oninput: x => { o[n] = x.target.value; total(); } }));
    const mon = { inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00' };
    const total = () => { tot.textContent = din(F.lineas.reduce((s, l) => s + ['rep', 'mo', 'sd'].reduce((a, n) => a + (numero(l[n]) || 0), 0), 0)); };
    const lineas = () => {
      cu.replaceChildren(...F.lineas.map((l, i) => h('div', { class: 'linea' }, !F.id && h('header', null, 'Servicio ' + (i + 1), F.lineas.length > 1 && h('button', { onclick: () => { F.lineas.splice(i, 1); lineas(); } }, 'Quitar')),
        h('label', null, 'Servicio', h('select', { onchange: x => { l.servicio = x.target.value; } }, h('option', { value: '' }, 'Elige un servicio'), S.svcs.map(s => h('option', { value: s.servicio, selected: s.servicio === l.servicio }, s.icono + ' ' + s.servicio)), l.servicio && !S.svcs.some(s => s.servicio === l.servicio) && h('option', { value: l.servicio, selected: true }, l.servicio))),
        c(l, 'detalle', 'Detalle (opcional)', { maxlength: 200 }), h('div', { class: 'tres' }, c(l, 'rep', 'Repuestos', mon), c(l, 'mo', 'Mano de obra', mon), c(l, 'sd', 'Sin desglose', mon)))),
        !F.id && F.lineas.length < 12 && h('button', { class: 'b l', onclick: () => { F.lineas.push(linea()); lineas(); } }, '+ Agregar otro servicio')); total();
    };
    const foto = () => {
      const i = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { const a = i.files[0]; if (!a) return; e.textContent = 'Preparando foto…'; try { F.foto = await achica(a); F.recibo = ''; e.textContent = ''; } catch (x) { e.textContent = 'No se pudo leer esa imagen. Usa una foto JPG o PNG.'; } foto(); } });
      ft.replaceChildren(i, F.foto ? h('img', { class: 'img', src: 'data:image/jpeg;base64,' + F.foto, alt: 'Recibo elegido' }) : F.recibo ? h('p', { class: 'm' }, '📎 Tiene un recibo guardado.') : '',
        h('div', { class: F.foto || F.recibo ? 'dos' : '' }, h('button', { class: 'b l', onclick: () => i.click() }, F.foto || F.recibo ? 'Cambiar foto' : '📷 Agregar foto del recibo'), (F.foto || F.recibo) && h('button', { class: 'b x', onclick: () => { F.foto = F.recibo = ''; foto(); } }, 'Quitar foto')));
    };
    const b = h('button', { class: 'b o', onclick: () => ocupa(b, e, guardar) }, F.id ? 'Guardar cambios' : 'Guardar orden');
    hoja(F.id ? 'Editar registro' : 'Nueva orden', h('div', { class: 'dos' }, c(F, 'fecha', 'Fecha', { type: 'date', max: hoy() }), c(F, 'km', 'Kilometraje', { inputmode: 'numeric', autocomplete: 'off', placeholder: k.ult ? 'Último: ' + ent(k.ult) : '' })),
      c(F, 'taller', 'Taller (opcional)', { list: 'tall', maxlength: 80 }), h('datalist', { id: 'tall' }, talleres.map(t => h('option', { value: t }))), cu, c(F, 'doc', 'N° de documento (opcional)', { maxlength: 40 }), c(F, 'notas', 'Notas (opcional)', { area: true, maxlength: 500 }), ft,
      h('div', { class: 'tot' }, h('span', null, 'Total'), tot), e, b);
    lineas(); foto();
  }
  async function guardar() {
    const o = F, km = numero(o.km), k = kmHoy();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.fecha)) throw falla('Elige la fecha.');
    if (o.fecha > hoy()) throw falla('La fecha no puede ser futura.');
    if (Number.isNaN(km)) throw falla('El kilometraje debe ser un número.');
    if (km > 2e6) throw falla('El kilometraje es demasiado alto. Revísalo.');
    const ls = o.lineas.map((l, i) => {
      const m = ['rep', 'mo', 'sd'].map(n => numero(l[n]));
      if (!l.servicio) throw falla('Elige el servicio ' + (o.lineas.length > 1 ? 'de la línea ' + (i + 1) : '') + '.');
      if (m.some(Number.isNaN)) throw falla('Revisa los montos: usa solo números, por ejemplo 120.50.');
      if (m.some(v => v > 1e6)) throw falla('Hay un monto demasiado alto. Revísalo.');
      return { servicio: l.servicio, detalle: l.detalle.trim(), rep: m[0], mo: m[1], sd: m[2] };
    });
    if (!o.id && km === null && !confirm('No escribiste el kilometraje. ¿Guardar de todos modos?')) return;
    if (!o.id && km !== null && k.ult && km < k.ult && o.fecha >= k.f && !confirm(`El kilometraje es menor que el último registrado (${ent(k.ult)}). ¿Guardar de todos modos?`)) return;
    const ops = []; let rec = real(o.recibo || '');
    if (o.foto) { const pid = uid(); ops.push({ op: 'foto', pid, d: o.foto }); rec = 'tmp:' + pid; }
    const com = { fecha: o.fecha, km, taller: o.taller.trim(), doc: o.doc.trim(), notas: o.notas.trim(), recibo: rec, estado: 'activo' };
    if (o.id) { const a = S.regs.find(r => r.id === o.id); ops.push({ op: 'reg', r: { ...a, ...com, ...ls[0] } }); }
    else { const od = uid(); ls.forEach(l => ops.push({ op: 'reg', r: { id: uid(), orden: od, rev: 0, ...com, ...l } })); }
    F = null; await quita('borrador'); cierraHoja(true); await encola(...ops); aviso(o.id ? 'Cambios guardados.' : 'Orden guardada.');
  }
  async function achica(f) {  // reduce la foto y elimina sus datos ocultos (ubicación, modelo del equipo)
    const u = URL.createObjectURL(f);
    try {
      const im = new Image(); im.src = u; await im.decode(); let m = 1600, q = .8, s;
      do { const z = Math.min(1, m / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * z); c.height = Math.round(im.naturalHeight * z); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); s = c.toDataURL('image/jpeg', q).split(',')[1]; m *= .75; q = .7; } while (s.length > 2.5e6);
      if (!s) throw 0; return s;
    } finally { URL.revokeObjectURL(u); }
  }
  function detalle(id) {
    const r = S.regs.find(x => x.id === id); if (!r) return; const s = svc(r.servicio), im = h('div');
    const D = [['Fecha', fec(r.fecha)], ['Kilometraje', r.km && ent(r.km) + ' km'], ['Detalle', r.detalle], ['Repuestos', r.rep && din(r.rep)], ['Mano de obra', r.mo && din(r.mo)], ['Sin desglose', r.sd && din(r.sd)], ['Total', din(suma(r))], ['Taller', r.taller], ['Documento', r.doc], ['Notas', r.notas]];
    hoja(s.icono + ' ' + r.servicio, h('div', { class: 't' }, h('dl', { class: 'dat' }, D.filter(d => d[1]).map(d => [h('dt', null, d[0]), h('dd', null, d[1])]))), im,
      r.recibo && h('button', { class: 'b l', onclick: async e => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Abriendo…';
        try { const p = cola.find(o => o.op === 'foto' && 'tmp:' + o.pid === r.recibo), d = p ? p.d : (await api({ a: 'verfoto', t: tok, id: r.recibo })).d; im.replaceChildren(h('img', { class: 'img', src: 'data:image/jpeg;base64,' + d, alt: 'Recibo' })); b.remove(); } catch (x) { b.disabled = false; b.textContent = 'Ver recibo'; aviso(decir(x)); }
      } }, 'Ver recibo'),
      h('div', { class: 'dos' }, h('button', { class: 'b', onclick: () => editar(S.regs.find(x => x.id === id)) }, 'Editar'), h('button', { class: 'b x', onclick: async () => { if (!confirm('El registro irá a la papelera. ¿Continuar?')) return; const x = S.regs.find(y => y.id === id); cierraHoja(true); await encola({ op: 'reg', r: { ...x, estado: 'borrado' } }); aviso('Enviado a la papelera.'); } }, 'Borrar')));
  }

  /* ---------- Servicios y ajustes ---------- */
  function editaSvc(s, x) {
    const o = s ? { ...s, km: s.km ?? '', meses: s.meses ?? '', uk: s.uk ?? '', vk: s.vk ?? '', uf: s.uf || '' } : { icono: '🔧', servicio: '', categoria: 'Otros', km: '', meses: '', uf: '', uk: '', vk: '' }, e = err();
    const c = (n, t, a) => h('label', null, t, h('input', { value: o[n], ...a, oninput: v => { o[n] = v.target.value; } })), nu = { inputmode: 'numeric', autocomplete: 'off' };
    const cats = [...new Set(S.svcs.map(v => v.categoria).concat('Otros'))].sort();
    const b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => {
      const m = ['km', 'meses', 'uk', 'vk'].map(n => numero(o[n])); if (m.some(Number.isNaN)) throw falla('Usa solo números.');
      const nom = o.servicio.trim(); if (!nom) throw falla('Escribe el nombre del servicio.'); if (!s && S.svcs.some(v => v.servicio.toLowerCase() === nom.toLowerCase())) throw falla('Ese servicio ya existe.');
      cierraHoja(true); await encola({ op: 'svc', s: { icono: o.icono, servicio: nom, categoria: o.categoria, km: m[0], meses: m[1], uf: o.uf, uk: m[2], vk: m[3] } }); aviso('Servicio guardado.');
    }) }, 'Guardar');
    hoja(s ? s.icono + ' ' + s.servicio : 'Nuevo servicio',
      x && h('div', { class: 't' }, h('p', null, etq(x.e), ' ', falta(x)), h('dl', { class: 'dat' }, [['Última vez', [fec(x.uf), x.uk && ent(x.uk) + ' km'].filter(Boolean).join(' · ')], ['Vence', [fec(x.vf), x.vk && ent(x.vk) + ' km'].filter(Boolean).join(' o ')], ['Recomendado en internet', s.web]].filter(d => d[1]).map(d => [h('dt', null, d[0]), h('dd', null, d[1])])), s.nota && h('p', { class: 'm' }, s.nota)),
      !s && h('div', { class: 'dos' }, c('servicio', 'Nombre', { maxlength: 60 }), c('icono', 'Icono (emoji)', { maxlength: 8 })), !s && h('label', null, 'Categoría', h('select', { onchange: v => { o.categoria = v.target.value; } }, cats.map(v => h('option', { value: v, selected: v === o.categoria }, v)))),
      h('div', { class: 'dos' }, c('km', 'Cada cuántos km', nu), c('meses', 'Cada cuántos meses', nu)),
      s && h('details', null, h('summary', null, 'Ajuste manual'), h('p', { class: 'm' }, 'Úsalo si se hizo dentro de otro servicio o si el taller te dio un límite.'), h('div', { class: 'dos' }, c('uf', 'Última fecha', { type: 'date' }), c('uk', 'Último km', nu)), c('vk', 'Vence a los (km), según el taller', nu)), e, b);
  }
  function odometro() {
    const k = kmHoy(), an = Number(S.aj.odometro) || 0, o = { v: '', f: hoy() }, e = err();
    const b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => {
      const n = numero(o.v); if (!n || n > 2e6) throw falla('Escribe el kilometraje que marca tu tablero, por ejemplo 74500.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(o.f) || o.f > hoy()) throw falla('Elige una fecha que no sea futura.');
      const r = act().filter(x => x.km > 0), a = Math.max(0, ...r.filter(x => x.fecha <= o.f).map(x => x.km));   // se compara con tus órdenes; un kilometraje anterior mal escrito sí se puede corregir
      if (n < a) throw falla('Es menor que el de una orden ya registrada (' + ent(a) + ' km). Revisa el número o corrige esa orden en Historial.');
      const d = r.filter(x => x.fecha > o.f).map(x => x.km); if (d.length && n > Math.min(...d)) throw falla('Es mayor que el de una orden posterior a esa fecha (' + ent(Math.min(...d)) + ' km).');
      if (a && n - a > 30000 && !confirm(`Son ${ent(n - a)} km más que en tu última orden. ¿Es correcto?`)) return;
      cierraHoja(true); await encola({ op: 'aj', k: 'odometro', v: String(Math.round(n)) }, { op: 'aj', k: 'odometro_fecha', v: o.f }); aviso('Kilometraje actualizado. Tus próximos servicios se recalcularon.');
    }) }, 'Guardar kilometraje');
    const i = h('input', { inputmode: 'numeric', autocomplete: 'off', placeholder: k.km ? 'Estimado hoy: ' + ent(k.km) : '', oninput: x => { o.v = x.target.value; } }); enter(i, b);
    hoja('Actualizar kilometraje', h('p', { class: 'm' }, an && S.aj.odometro_fecha ? `Último que anotaste: ${ent(an)} km, el ${fec(S.aj.odometro_fecha)}.` : 'Escribe lo que marca tu tablero para que los avisos sean exactos.'),
      h('label', null, 'Kilometraje del tablero', i), h('label', null, 'Fecha de lectura', h('input', { type: 'date', max: hoy(), value: o.f, oninput: x => { o.f = x.target.value; } })), e, b);
    i.focus();
  }
  function datosAuto() {
    const C = [['auto', 'Auto'], ['placa', 'Placa'], ['anio', 'Año / modelo'], ['motor', 'Motor'], ['aviso_dias', 'Avisar cuántos días antes', 1], ['aviso_km', 'Avisar cuántos km antes', 1]], o = {}, e = err();
    const b = h('button', { class: 'b o', onclick: () => ocupa(b, e, async () => { for (const [k, , n] of C) if (n && k in o && Number.isNaN(numero(o[k]))) throw falla('Los avisos deben ser números.'); const ops = Object.entries(o).map(([k, v]) => ({ op: 'aj', k, v: v.trim() })); cierraHoja(true); if (ops.length) await encola(...ops); }) }, 'Guardar');
    hoja('Datos del auto', C.map(([k, t, n]) => h('label', null, t, h('input', { value: S.aj[k] || (n ? (k === 'aviso_km' ? '500' : '30') : ''), maxlength: 60, inputmode: n ? 'numeric' : null, oninput: x => { o[k] = x.target.value; } }))), e, b);
  }
  function botonImportar() {
    const i = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
      const a = i.files[0]; i.value = ''; if (!a) return;
      try {
        if (a.size > 3e7) throw 0; const d = JSON.parse(await a.text()); if (d.tipo !== 'historial-mantenimiento' || !Array.isArray(d.regs)) throw 0;
        const ya = new Set(S.regs.map(r => r.id)), nu = d.regs.filter(r => !ya.has(r.id)); if (!nu.length) return aviso('Ese historial ya está importado.');
        if (!S.svcs.length) return aviso('Espera a que termine la primera actualización e intenta otra vez.');
        if (!confirm(`Se agregarán ${nu.length} registros. ¿Continuar?`)) return;
        const pid = {}, ops = []; nu.forEach(r => { if (r.foto !== null && r.foto !== undefined && d.fotos[r.foto] && !pid[r.foto]) { pid[r.foto] = uid(); ops.push({ op: 'foto', pid: pid[r.foto], d: d.fotos[r.foto] }); } });
        nu.forEach(({ foto, ...r }) => ops.push({ op: 'reg', r: { ...r, rev: 0, estado: 'activo', recibo: pid[foto] ? 'tmp:' + pid[foto] : '' } }));
        Object.entries(d.ajustes || {}).forEach(([k, v]) => ops.push({ op: 'aj', k, v: String(v) }));
        (d.servicios || []).forEach(s => { const b = S.svcs.find(x => x.servicio === s.servicio); if (b) { const { web, nota, ...z } = b; ops.push({ op: 'svc', s: { ...z, ...s } }); } });
        await encola(...ops); aviso('Historial cargado. Se está enviando a tu hoja.');
      } catch (x) { aviso('Ese archivo no es un historial válido.'); }
    } });
    return [i, h('button', { class: 'b l', onclick: () => i.click() }, 'Importar historial')];
  }

  /* ---------- Reportes ---------- */
  async function entrega(blob, n) {
    const f = new File([blob], n, { type: blob.type });
    if (navigator.canShare && /iPhone|iPad|iPod|Android/.test(navigator.userAgent) && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (x) { if (x.name === 'AbortError') return; } }
    const u = URL.createObjectURL(blob), a = h('a', { href: u, download: n }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4);
  }
  function aPdf() {
    const L = filtrados().reverse(), T = k => L.reduce((s, r) => s + (k ? r[k] || 0 : suma(r)), 0), n = v => v ? din(v).slice(3) : '';
    entrega(Archivos.pdf({ titulo: 'Reporte de mantenimientos', sub: [S.aj.auto, S.aj.placa && 'Placa ' + S.aj.placa, 'Emitido el ' + fec(hoy()), 'Periodo: ' + (fec(filtro.d) || 'inicio') + ' a ' + (fec(filtro.h) || 'hoy'), 'Categoría: ' + (filtro.c || 'Todas')].filter(Boolean).join('  |  '),
      kpis: [['Registros', String(L.length)], ['Gasto total', din(T())], ['Repuestos', din(T('rep'))], ['Mano de obra', din(T('mo'))], ['Sin desglose', din(T('sd'))]],
      cols: [{ t: 'Fecha', w: 56 }, { t: 'Servicio', w: 122 }, { t: 'Detalle', w: 190 }, { t: 'Km', w: 48, d: 1 }, { t: 'Repuestos', w: 58, d: 1 }, { t: 'Mano de obra', w: 64, d: 1 }, { t: 'Sin desglose', w: 62, d: 1 }, { t: 'Total (S/)', w: 60, d: 1 }, { t: 'Taller', w: 118 }],
      filas: L.map(r => [fec(r.fecha), r.servicio, r.detalle, r.km ? ent(r.km) : '', n(r.rep), n(r.mo), n(r.sd), n(suma(r)) || '0.00', r.taller]) }), `Reporte mantenimiento ${hoy()}.pdf`);
  }
  function aExcelTodo() { filtro = { d: '', h: '', c: '' }; aExcel(); }
  function aExcel() {
    const L = filtrados().reverse(), n = L.length, P = proximos(), g = (l) => l.map(x => [x[0], Math.round(x[1] * 100) / 100]), t = L.reduce((s, r) => s + suma(r), 0);
    const sm = (c, k) => ({ f: `SUM(${c}2:${c}${n + 1})`, v: Math.round(L.reduce((s, r) => s + (k ? r[k] || 0 : suma(r)), 0) * 100) / 100 });
    entrega(Archivos.excel([
      { n: 'Registro', anchos: [12, 28, 42, 12, 13, 13, 13, 14, 24, 18, 44, 22, 9], cab: ['Fecha', 'Servicio', 'Detalle', 'Kilometraje', 'Repuestos', 'Mano de obra', 'Sin desglose', 'Total', 'Taller', 'Documento', 'Notas', 'Categoría', 'Recibo'], tipos: ['f', 't', 't', 'n', 'm', 'm', 'm', 'm', 't', 't', 't', 't', 't'],
        filas: L.map((r, i) => [r.fecha, r.servicio, r.detalle, r.km, r.rep, r.mo, r.sd, { f: `SUM(E${i + 2}:G${i + 2})`, v: suma(r) }, r.taller, r.doc, r.notas, svc(r.servicio).categoria, r.recibo ? 'Sí' : '']), total: ['Total', '', '', '', sm('E', 'rep'), sm('F', 'mo'), sm('G', 'sd'), sm('H')] },
      { n: 'Próximos', anchos: [30, 14, 13, 12, 13, 12, 13, 13, 26], cab: ['Servicio', 'Estado', 'Última fecha', 'Último km', 'Vence fecha', 'Vence km', 'Faltan días', 'Faltan km', 'Recomendado en internet'], tipos: ['t', 't', 'f', 'n', 'f', 'n', 'n', 'n', 't'], filas: P.map(x => [x.s.servicio, x.e, x.uf, x.uk || '', x.vf, x.vk || '', x.df, x.dk, x.s.web]) },
      { n: 'Resumen', anchos: [30, 16], cab: ['Concepto', 'Total (S/)'], tipos: ['t', 'm'], filas: [...g(agrupa(L, r => 'Año ' + r.fecha.slice(0, 4)).sort((a, b) => a[0].localeCompare(b[0]))), ...g(agrupa(L, r => svc(r.servicio).categoria).sort((a, b) => b[1] - a[1])), ['Gasto total', Math.round(t * 100) / 100]] }]), `Mantenimiento ${hoy()}.xlsx`);
  }

  /* ---------- Bloqueo automático ---------- */
  let t0 = 0, tI = Date.now();
  const oculta = () => { t0 = Date.now(); if (dk) { tapa.hidden = false; if (F && hojaAb) guarda('borrador', F); } };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return oculta();
    if (dk && t0 && Date.now() - t0 > BLOQUEO) bloquea(); else if (dk) sincroniza();
    tapa.hidden = true; tI = Date.now();
  });
  window.addEventListener('pagehide', oculta);
  window.addEventListener('pageshow', () => { tapa.hidden = true; });
  ['pointerdown', 'keydown'].forEach(e => document.addEventListener(e, () => { tI = Date.now(); }, { passive: true }));
  setInterval(() => { if (dk && meta.wPin && !document.hidden && Date.now() - tI > INACTIVO) { if (F && hojaAb) guarda('borrador', F).then(bloquea); else bloquea(); } }, 15e3);
  window.addEventListener('online', () => sincroniza());

  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') navigator.serviceWorker.register('sw.js').catch(() => { });
  if (!window.isSecureContext || !crypto.subtle) entrada(h('h1', null, 'Abre la app con https'), h('p', null, 'Por seguridad, solo funciona en una dirección que empiece con https.'));
  else lee('meta').then(m => { meta = m || null; inicia(); }).catch(() => entrada(h('h1', null, 'No se puede guardar en este navegador'), h('p', null, 'Sal del modo privado e intenta otra vez.')));
})();
