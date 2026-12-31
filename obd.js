// Lettura OBD2 da un adattatore ELM327 Bluetooth LE. Solo lettura, tranne clear() che cancella gli errori motore.
(() => {
const U = x => `0000${x}-0000-1000-8000-00805f9b34fb`, SV = [U('fff0'), U('ffe0'), '49535343-fe7d-4ae5-8fa9-9fafd205e455', U('18f0'), 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'];
const wait = ms => new Promise(r => setTimeout(r, ms));
const w = (a, i = 0) => a[i] * 256 + a[i + 1], sh = u => u.length > 8 ? u.slice(4, 8) : u;
// PID standard: [byte attesi, conversione]
const PID = { '04': ['load', 1, a => a[0] / 2.55], '05': ['co', 1, a => a[0] - 40], '0B': ['map', 1, a => a[0]], '0C': ['rpm', 2, a => w(a) / 4], '0D': ['vel', 1, a => a[0]], '0F': ['ia', 1, a => a[0] - 40], '10': ['maf', 2, a => w(a) / 100], '23': ['rail', 2, a => w(a) / 10], '24': ['lam', 2, a => w(a) / 32768], '2F': ['fuel', 1, a => a[0] / 2.55], '33': ['baro', 1, a => a[0]], '34': ['lam', 2, a => w(a) / 32768], '46': ['amb', 1, a => a[0] - 40], '49': ['ped', 1, a => a[0] / 2.55], '5C': ['oil', 1, a => a[0] - 40], '5E': ['lh', 2, a => w(a) / 20], '78': ['egt', 3, a => a[0] & 1 ? w(a, 1) / 10 - 40 : null], '7C': ['dpfT', 3, a => a[0] & 1 ? w(a, 1) / 10 - 40 : null], '11': ['thr', 1, a => a[0] / 2.55], '1F': ['runS', 2, a => w(a)], '21': ['milKm', 2, a => w(a)], '2C': ['egr', 1, a => a[0] / 2.55], '2D': ['egrErr', 1, a => (a[0] - 128) / 1.28], '30': ['warm', 1, a => a[0]], '31': ['clrKm', 2, a => w(a)], '42': ['mv', 2, a => w(a) / 1000], '4D': ['milMin', 2, a => w(a)], '4E': ['clrMin', 2, a => w(a)], '61': ['tqd', 1, a => a[0] - 125], '62': ['tq', 1, a => a[0] - 125], '63': ['tqRef', 2, a => w(a)], '3C': ['cat', 2, a => w(a) / 10 - 40] };
class OBD {
  constructor(ev) { this.ev = ev; this.log = []; this.v = {}; this.sup = new Set(); this.on = false; }
  note(s) { this.log.push(new Date().toLocaleTimeString('it-IT') + ' ' + s); if (this.log.length > 400) this.log.splice(20, 1); }
  async connect(dev) {
    this.note('Browser: ' + navigator.userAgent.slice(-70));
    const d = this.dev = dev || await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SV });
    this.note((dev ? 'Ricollego: ' : 'Scelto: ') + (d.name || 'senza nome')); this.ev.state('Collegamento a ' + (d.name || 'adattatore'));
    d.addEventListener('gattserverdisconnected', this.lost = () => { if (!this.closing) { this.on = false; this.note('Bluetooth scollegato'); this.fail?.(Error('scollegato')); this.ev.lost(); } });
    const g = await (dev ? Promise.race([d.gatt.connect(), wait(20000).then(() => { throw Error('fuori portata'); })]) : d.gatt.connect()), list = []; 
    for (const s of SV) { try { const v = await g.getPrimaryService(s), c = await v.getCharacteristics(); this.note('Servizio ' + sh(s) + ': ' + c.map(x => sh(x.uuid) + (x.properties.notify || x.properties.indicate ? 'N' : '') + (x.properties.write || x.properties.writeWithoutResponse ? 'W' : '')).join(' ')); 
      for (const n of c.filter(x => x.properties.notify || x.properties.indicate)) for (const o of c.filter(x => x.properties.write || x.properties.writeWithoutResponse)) list.push([n, o, n === o ? 1 : 0]); } catch { } }
    if (!list.length) throw Error('nessun canale');
    list.sort((a, b) => a[2] - b[2]); let ok = false; this.rx = '';
    for (const [n, o] of list) { try { const h = e => { this.rx += new TextDecoder().decode(e.target.value); this.pump(); }; n.addEventListener('characteristicvaluechanged', h); await n.startNotifications(); this.wc = o; await wait(200); const r = await this.cmd('ATI', 1800).catch(() => ''); if (/ELM|OBD|STN|V\d|\d\.\d/i.test(r)) { ok = true; this.note('Canale ' + sh(n.uuid) + '/' + sh(o.uuid)); break; } n.removeEventListener('characteristicvaluechanged', h); await n.stopNotifications().catch(() => { }); } catch (e) { this.note('Canale scartato: ' + e.message); } }
    if (!ok) throw Error('non risponde');
    this.ev.state('Preparo l\'adattatore'); await this.cmd('ATZ', 4000).catch(() => ''); await wait(400);
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH1', 'ATAT1', 'ATSP6']) await this.cmd(c, 2000).catch(() => '');
    this.ev.state('Cerco la centralina motore'); let r = await this.ask('0100', 6000);
    if (!r) { await this.cmd('ATSP0'); r = await this.ask('0100', 15000); }
    if (!r) throw Error('auto muta');
    for (const b of ['00', '20', '40', '60', '80', 'A0']) { const a = b === '00' ? r : await this.ask('01' + b, 3000); if (!a) break; for (let i = 0; i < 32; i++) if (a[2 + (i >> 3)] >> (7 - i % 8) & 1) this.sup.add((parseInt(b, 16) + i + 1).toString(16).toUpperCase().padStart(2, '0')); if (!this.sup.has((parseInt(b, 16) + 32).toString(16).toUpperCase())) break; }
    this.note('Dati supportati: ' + [...this.sup].join(' '));
    // Telaio: letto ma non scritto nel registro
    this.hush = true; try { const m = OBD.parse(await this.cmd('0902', 5000)).find(b => b[0] === 0x49 && b[1] === 2); if (m) this.vin = String.fromCharCode(...m.slice(3).filter(x => x > 47 && x < 91)).slice(-17); } catch { } this.hush = false; this.note(this.vin ? 'Telaio letto' : 'Telaio non disponibile');
    // Dati diesel avanzati: per ora solo annotati grezzi nel registro, per decodificarli sulla tua auto
    for (const p of ['69', '6B', '70', '73', '74', '77', '7A', '7B', '83', '8B']) if (this.sup.has(p)) await this.cmd('01' + p, 2500).catch(() => '');
    this.on = true; this.loop();
  }
  pump() { const i = this.rx.indexOf('>'); if (i < 0) return; const s = this.rx.slice(0, i); this.rx = this.rx.slice(i + 1); const d = this.done; this.done = this.fail = null; d?.(s.replace(/\0/g, '').trim()); }
  // Una richiesta alla volta: l'ELM327 non ne accetta due insieme
  cmd(c, ms = 1500) { const p = (this.q || Promise.resolve()).catch(() => { }).then(() => new Promise(async (ok, no) => { this.rx = ''; const t = setTimeout(() => { this.done = this.fail = null; this.note(c + ' → nessuna risposta'); no(Error('timeout')); }, ms); this.done = s => { clearTimeout(t); if (!this.hush && (!this.on || !/^(01|ATRV)/.test(c) || !this.quiet)) this.note(c + ' → ' + s.replace(/[\r\n]+/g, ' | ').slice(0, 160)); ok(s); }; this.fail = e => { clearTimeout(t); this.done = this.fail = null; no(e); };
      try { const b = new TextEncoder().encode(c + '\r'), o = this.wc; for (let i = 0; i < b.length; i += 20) { const k = b.slice(i, i + 20); if (o.properties.writeWithoutResponse && o.writeValueWithoutResponse) await o.writeValueWithoutResponse(k); else if (o.writeValueWithResponse) await o.writeValueWithResponse(k); else await o.writeValue(k); } } catch (e) { this.fail?.(e); } })); this.q = p; return p; }
  // Ricompone le risposte CAN (anche su più frame) e restituisce i byte della centralina motore
  static parse(s) { const E = {}; for (const l of s.split(/[\r\n]+/)) { const h = l.replace(/\s/g, ''); if (!/^[0-9A-F]+$/i.test(h) || h.length < 7) continue; const n = /^18DA/i.test(h) ? 8 : 3, id = h.slice(0, n), b = h.slice(n).match(/../g)?.map(x => parseInt(x, 16)); if (!b) continue; const e = E[id] ||= { d: [], len: 0, m: [] }, t = b[0] >> 4; if (t === 0) e.m.push(b.slice(1, 1 + (b[0] & 15))); else if (t === 1) { e.len = (b[0] & 15) * 256 + b[1]; e.d = b.slice(2); } else if (t === 2 && e.len) { e.d.push(...b.slice(1)); if (e.d.length >= e.len) { e.m.push(e.d.slice(0, e.len)); e.len = 0; } } } const k = Object.keys(E); const id = k.find(x => /^7E8$|10$/i.test(x)) || k[0]; return id ? E[id].m : []; }
  async ask(c, ms) { try { const m = OBD.parse(await this.cmd(c, ms)), want = parseInt(c.slice(0, 2), 16) + 64; return m.find(b => b[0] === want && (c.length < 4 || b[1] === parseInt(c.slice(2, 4), 16))) || null; } catch { return null; } }
  async read(p) { const [k, n, f] = PID[p], a = await this.ask('01' + p); if (!a || a.length < 2 + n) return false; const x = f(a.slice(2)); if (x != null) { this.v[k] = x; this.at = performance.now(); } return true; }
  async loop() {
    const has = p => this.sup.has(p), fast = ['0B', '49', '10', '0B', '23', '04'].filter(has), slow = ['05', '0F', '24', '34', '2F', '33', '46', '5C', '5E', '78', '7C', '3C', '11', '2C', '2D', '42', '61', '62'].filter(has).filter((p, i, a) => p !== '34' || !a.includes('24')), bad = {}, rare = ['1F', '21', '30', '31', '4D', '4E', '63'].filter(has); let i = 0, miss = 0; this.note('Leggo: ' + ['0C', '0D', ...new Set(fast), ...slow].join(' '));
    while (this.on) { let any = false; for (const p of ['0C', '0D', fast[i % (fast.length || 1)], i % 3 ? null : slow[i / 3 % (slow.length || 1)]]) { if (!p || !this.on || bad[p] > 4) continue; if (await this.read(p)) { bad[p] = 0; any = true; this.ev.data(this.v); } else if (any) bad[p] = (bad[p] || 0) + 1; if (this.job) { const j = this.job; this.job = null; await j(); } }
      if (i % 40 === 0) for (const p of rare) { if (!this.on) break; await this.read(p); }
      if (i % 14 === 0) { const r = await this.cmd('ATRV').catch(() => ''), m = r.match(/(\d+\.\d+)/); if (m) { this.v.ba = +m[1]; this.ev.data(this.v); } }
      this.quiet = i > 14; miss = any ? 0 : miss + 1; if (miss === 4) { this.v = { ba: this.v.ba }; this.quiet = false; this.ev.silent(); } if (!any) await wait(700); i++; } }
  // Infila un lavoro tra una lettura e l'altra
  run(f) { return new Promise((ok, no) => { if (!this.on) return no(Error('scollegato')); this.job = () => f().then(ok, no); }); }
  codes() { return this.run(async () => { const D = {}; let answered = false; const get = async (m, tipo) => { const r = await this.cmd(m, 4000).catch(() => ''); for (const b of OBD.parse(r)) if (b[0] === parseInt(m, 16) + 64) { answered = true; for (let i = 2; i + 1 < b.length; i += 2) { if (!b[i] && !b[i + 1]) continue; const c = 'PCBU'[b[i] >> 6] + (b[i] >> 4 & 3) + (b[i] & 15).toString(16).toUpperCase() + b[i + 1].toString(16).toUpperCase().padStart(2, '0'); D[c] ||= tipo; } } if (/NO DATA/i.test(r)) answered ||= m === '03'; };
      await get('03', 'Confermato'); await get('07', 'In attesa di conferma'); await get('0A', 'Permanente'); let fr = null; if (Object.keys(D).length) { const z = async (p, f) => { const a = await this.ask('02' + p + '00', 2500); return a && a.length > 3 ? f(a.slice(3)) : null; }; const c = await z('02', a => 'PCBU'[a[0] >> 6] + (a[0] >> 4 & 3) + (a[0] & 15).toString(16).toUpperCase() + a[1].toString(16).toUpperCase().padStart(2, '0')); if (c && c !== 'P0000') fr = { c, rpm: await z('0C', PID['0C'][2]), co: await z('05', PID['05'][2]), vel: await z('0D', PID['0D'][2]) }; }
      const m = await this.ask('0101', 2500); let mon = null, mil = null; if (m) { const [a, b, c, d] = m.slice(2); mil = !!(a & 128); mon = []; const add = (n, s, i) => s && mon.push([n, !i]); add('Alimentazione', b & 2, b & 32); add('Componenti', b & 4, b & 64); if (b & 8) { add('Catalizzatore', c & 1, d & 1); add('Ossidi di azoto', c & 2, d & 2); add('Turbo', c & 8, d & 8); add('Sensori di scarico', c & 32, d & 32); add('Filtro DPF', c & 64, d & 64); add('EGR', c & 128, d & 128); } }
      return { ok: answered, list: Object.entries(D), fr, mon, mil }; }); }
  static extAll(s, a) { if (a === 0x12) s = String(s).split(/[\r\n]+/).map(l => (l = l.trim()).startsWith('7E8') ? '612F1' + l.slice(3) : l).join('\r'); const id = (0x600 + a).toString(16).toUpperCase(), M = []; let cur = null;
    for (const l of s.split(/[\r\n]+/)) { const h = l.replace(/\s/g, '').toUpperCase(); if (!h.startsWith(id) || !/^[0-9A-F]+$/.test(h)) continue; let b = h.slice(3).match(/../g)?.map(x => parseInt(x, 16)) || []; if (b[0] === 0xF1) b = b.slice(1); const t = b[0] >> 4;
      if (t === 0) M.push(b.slice(1, 1 + (b[0] & 15))); else if (t === 1) { cur = { len: (b[0] & 15) * 256 + b[1], d: b.slice(2) }; M.push(cur.d); } else if (t === 2 && cur) { cur.d.push(...b.slice(1)); if (cur.d.length >= cur.len) { cur.d.length = cur.len; cur = null; } } }
    return M; }
  // Risposta di una centralina BMW (indirizzamento esteso): righe con ID 6xx, byte F1 del tester, poi i dati
  static ext(s, a) { const M = OBD.extAll(s, a); return M.find(m => m[0] !== 0x7F) || M.at(-1) || null; }
  async normal() { const c = (x, ms) => this.cmd(x, ms || 2000).catch(() => ''); await c('ATD'); for (const x of ['ATE0', 'ATL0', 'ATS0', 'ATH1', 'ATAT1', 'ATSP6']) await c(x); const back = !!(await this.ask('0100', 6000)); this.note(back ? 'Lettura normale ripristinata' : 'Lettura normale NON ripristinata'); return back; }
  async target(a) { if (a === 0x01) { this.note('Airbag escluso'); return false; } const h = a.toString(16).toUpperCase().padStart(2, '0'); for (const x of a === 0x12 ? ['ATSH7E0', 'ATCRA7E8', 'ATAT1', 'ATST19'] : ['ATSH6F1', 'ATCRA6' + h, 'ATCEA' + h, 'ATFCSH6F1', 'ATFCSD' + h + '300000', 'ATFCSM1', 'ATAT1', 'ATST19']) if (!/OK/i.test(await this.cmd(x, 1500).catch(() => ''))) { this.note(x + ' rifiutato'); return false; } return true; }
  // Cerca quali identificativi la centralina sa leggere, uno per uno. Solo lettura (servizio 22).
  sweep(a, from, to, progress) { return this.run(async () => { const hx = (n, l = 2) => n.toString(16).toUpperCase().padStart(l, '0'), hits = []; this.stop = false; this.note('--- Cerca valori, centralina ' + hx(a) + ', da ' + hx(from, 4) + ' a ' + hx(to, 4) + ' ---');
      if (!await this.target(a)) { await this.normal(); return { err: 'mode' }; } let miss = 0, n = 0, d = from; this.hush = true;
      try { for (; d <= to && this.on && !this.stop; d++) { if (n++ % 16 === 0) progress((d - from) / (to - from + 1), hits.length); const m = OBD.ext(await this.cmd('22' + hx(d, 4), 900).catch(() => ''), a); if (!m) { if (++miss > 25) break; continue; } miss = 0; if (m[0] === 0x62) { const v = m.slice(3).map(x => hx(x)).join(''); hits.push([d, v]); this.log.push(hx(a) + ' ' + hx(d, 4) + ' → ' + v.slice(0, 120)); } } } finally { this.hush = false; }
      const silent = miss > 25; this.note((silent ? 'La centralina ha smesso di rispondere a ' : this.stop ? 'Fermato a ' : 'Finito a ') + hx(Math.min(d, to), 4) + '. Valori trovati: ' + hits.length); const back = await this.normal(); return { hits, back, silent, stopped: this.stop }; }); }
  // Lettura continua e veloce di pochi valori di una centralina (sensori di parcheggio)
  poll(a, dids, tick) { return this.run(async () => { const hx = (n, l = 2) => n.toString(16).toUpperCase().padStart(l, '0'), V = new Map(); this.stop = false; this.note('--- Lettura continua, centralina ' + hx(a) + ' ---');
      if (!await this.target(a)) { await this.normal(); return { err: 'mode' }; } let miss = 0, n = 0; this.hush = true;
      try { while (this.on && !this.stop && miss <= 12) { for (const d of dids) { if (this.stop || !this.on) break; const m = OBD.ext(await this.cmd('22' + hx(d, 4), 700).catch(() => ''), a); if (m && m[0] === 0x62) { miss = 0; V.set(d, m[3]); } else { miss++; V.set(d, null); } } n++; tick(V); } } finally { this.hush = false; }
      this.note('Letture fatte: ' + n + (miss > 12 ? ', la centralina non risponde più' : '')); const back = await this.normal(); return { back, silent: miss > 12 }; }); }
  // Rilegge in continuazione i valori trovati e li separa per situazione (flag 0 o 1), per vedere quali seguono l'ostacolo
  watch(a, dids, flag, tick) { return this.run(async () => { const hx = (n, l = 2) => n.toString(16).toUpperCase().padStart(l, '0'), T = new Map(), top = m => [...m].sort((x, y) => y[1] - x[1]).map(x => x[0]); this.stop = false; this.note('--- Osserva cambiamenti, centralina ' + hx(a) + ', ' + dids.length + ' valori ---');
      if (!await this.target(a)) { await this.normal(); return { err: 'mode' }; } let miss = 0; const pass = [0, 0]; this.hush = true;
      const rows = () => [...T].map(([d, e]) => { const A = top(e.s[0]), B = top(e.s[1]), n = new Set([...A, ...B]).size; return n < 2 ? null : [d, e.last, A.length && B.length && A[0] !== B[0] && n <= 12 ? 1 : 0, A, B]; }).filter(Boolean), all = () => [...T].map(([d, e]) => [d, e.last]);
      try { while (this.on && !this.stop && miss < 40) { const f = flag() ? 1 : 0, t0 = performance.now(); for (const d of dids) { if (!this.on || this.stop) break; const m = OBD.ext(await this.cmd('22' + hx(d, 4), 900).catch(() => ''), a); if (!m || m[0] !== 0x62) { miss++; continue; } miss = 0; const v = m.slice(3).map(x => hx(x)).join(''); let e = T.get(d); if (!e) T.set(d, e = { s: [new Map(), new Map()], last: v }); e.last = v; if ((flag() ? 1 : 0) === f) e.s[f].set(v, (e.s[f].get(v) || 0) + 1); } if (!this.stop) pass[f]++; tick(pass, (performance.now() - t0) / 1000, rows(), all()); } } finally { this.hush = false; }
      for (const r of rows()) this.log.push(hx(a) + ' ' + hx(r[0], 4) + (r[2] ? ' CANDIDATO' : ' varia') + ' | normale: ' + r[3].slice(0, 5).join(' ').slice(0, 150) + ' | prova: ' + r[4].slice(0, 5).join(' ').slice(0, 150));
      this.note('Letture normali ' + pass[0] + ', durante la prova ' + pass[1]); const back = await this.normal(); return { back, pass }; }); }
  halt() { this.stop = true; }
  // Chiede a ogni indirizzo chi è (lettura dell'identificativo F150). Solo lettura.
  explore(progress) { return this.run(async () => {
      const c = (x, ms) => this.cmd(x, ms || 1500).catch(() => ''), hx = a => a.toString(16).toUpperCase().padStart(2, '0'), found = [];
      this.note('--- Esplora centraline ---'); if (!/6/.test(await c('ATDPN'))) { this.note('Protocollo non adatto'); return { err: 'proto' }; }
      await c('ATSH6F1'); await c('ATCF600'); await c('ATCM700'); await c('ATST30'); await c('ATAT0');
      let cea = /OK/i.test(await c('ATCEA12')); if (!cea) { await c('ATCAF0'); this.note('Senza indirizzo esteso: provo in modo grezzo'); }
      this.hush = true;
      try { for (let a = 2; a < 0x80 && this.on; a++) { progress(a / 127); if (a === 0x71) continue; let r; if (cea) { await c('ATCEA' + hx(a)); r = await c('22F150', 1300); } else r = await c(hx(a) + '0322F150000000', 1300);
          const d = OBD.ext(r, a); if (d) { const ok = d[0] === 0x62; found.push({ a, ok, id: ok ? d.slice(3).map(hx).join('') : '' }); this.log.push('Centralina ' + hx(a) + ' → ' + r.replace(/[\r\n]+/g, ' | ').slice(0, 80)); } } }
      finally { this.hush = false; }
      this.note('Trovate: ' + (found.map(x => hx(x.a)).join(' ') || 'nessuna'));
      // Prova di una risposta lunga dalla centralina motore: serve per i passi successivi
      if (cea && found.some(x => x.a === 0x12)) { for (const x of ['ATCEA12', 'ATCRA612', 'ATFCSH6F1', 'ATFCSD12300000', 'ATFCSM1']) await c(x); await c('22F101', 3000); }
      // Riporta l'adattatore alla lettura normale
      const back = await this.normal();
      return { found, cea, back }; }); }
  clear() { return this.run(async () => { const r = await this.cmd('04', 6000).catch(() => ''); return OBD.parse(r).some(b => b[0] === 0x44); }); }
  close() { this.closing = true; this.on = false; try { this.dev?.gatt.disconnect(); } catch { } }
}
window.OBD = OBD;
window.DTC = Object.fromEntries(`P0016|Fase albero a camme e albero motore non allineata
P0030|Riscaldatore della sonda lambda prima del catalizzatore, circuito
P0031|Riscaldatore della sonda lambda prima del catalizzatore, segnale basso
P0032|Riscaldatore della sonda lambda prima del catalizzatore, segnale alto
P0036|Riscaldatore della sonda lambda dopo il catalizzatore, circuito
P0053|Riscaldatore della sonda lambda, resistenza fuori valore
P0045|Comando del turbo, circuito
P0087|Pressione del gasolio troppo bassa
P0088|Pressione del gasolio troppo alta
P0093|Grossa perdita nel circuito gasolio
P0100|Misuratore massa aria, circuito
P0101|Misuratore massa aria, valore non plausibile
P0102|Misuratore massa aria, segnale basso
P0103|Misuratore massa aria, segnale alto
P0106|Sensore pressione di aspirazione, valore non plausibile
P0112|Sensore temperatura aria, segnale basso
P0113|Sensore temperatura aria, segnale alto
P0116|Sensore temperatura liquido, valore non plausibile
P0117|Sensore temperatura liquido, segnale basso
P0118|Sensore temperatura liquido, segnale alto
P0128|Il motore resta sotto temperatura: spesso è il termostato
P0130|Sonda lambda prima del catalizzatore, circuito
P0131|Sonda lambda prima del catalizzatore, segnale basso
P0132|Sonda lambda prima del catalizzatore, segnale alto
P0133|Sonda lambda prima del catalizzatore, risposta lenta
P0134|Sonda lambda prima del catalizzatore, nessuna attività
P0135|Riscaldatore della sonda lambda prima del catalizzatore, malfunzionamento
P0191|Sensore pressione gasolio, valore non plausibile
P0201|Iniettore 1, circuito
P0202|Iniettore 2, circuito
P0203|Iniettore 3, circuito
P0204|Iniettore 4, circuito
P0234|Pressione turbo troppo alta
P0299|Pressione turbo troppo bassa
P0300|Accensione irregolare su più cilindri
P0335|Sensore giri motore, circuito
P0340|Sensore albero a camme, circuito
P0380|Circuito candelette
P0381|Spia candelette, circuito
P0400|Ricircolo gas (EGR), malfunzionamento
P0401|Ricircolo gas (EGR) insufficiente
P0402|Ricircolo gas (EGR) eccessivo
P0403|Valvola EGR, circuito
P0420|Efficienza del catalizzatore bassa
P0470|Sensore pressione gas di scarico
P0471|Sensore pressione gas di scarico, valore non plausibile
P0480|Ventola del radiatore, circuito
P0544|Sensore temperatura gas di scarico
P0562|Tensione della batteria bassa
P0563|Tensione della batteria alta
P0670|Centralina candelette, circuito
P0671|Candeletta cilindro 1
P0672|Candeletta cilindro 2
P0673|Candeletta cilindro 3
P0674|Candeletta cilindro 4
P2002|Efficienza del filtro DPF bassa
P2015|Farfalle collettore di aspirazione, posizione non plausibile
P2263|Prestazioni del sistema turbo
P2452|Sensore pressione differenziale DPF, circuito
P2453|Sensore pressione differenziale DPF, valore non plausibile
P2458|Durata rigenerazione DPF
P2463|Filtro DPF: troppa fuliggine accumulata`.split('\n').map(l => l.split('|')));
})();
