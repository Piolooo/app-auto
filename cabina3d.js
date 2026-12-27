// Abitacolo 3D originale. Uso: Cabina3D.start(canvas, () => ({f,p,o,vel,rpm,co,gear})) ; Cabina3D.stop()
(() => {
const T = window.THREE, V = (x, y, z) => new T.Vector3(x, y, z);
let on = false, app = null;
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- Texture procedurali ---------- */
function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }
function tex(c, srgb, rx = 1, ry = rx) { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; }
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// Da mappa di altezza a normal map, ripetibile sui bordi
function normal(n, H, k) {
  return canvas(n, n, x => { const d = x.createImageData(n, n), g = (a, b) => H[((b + n) % n) * n + (a + n) % n];
    for (let y = 0; y < n; y++) for (let a = 0; a < n; a++) { const dx = (g(a - 1, y) - g(a + 1, y)) * k, dy = (g(a, y - 1) - g(a, y + 1)) * k, l = Math.hypot(dx, dy, 1), i = (y * n + a) * 4;
      d.data[i] = 127 + 127 * dx / l; d.data[i + 1] = 127 - 127 * dy / l; d.data[i + 2] = 127 + 127 / l; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); });
}
// Grana della pelle: celle irregolari
function leatherH(n, cells) { const g = n / cells, P = []; for (let i = 0; i < cells * cells; i++) P.push([rnd(), rnd()]); const H = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const cx = Math.floor(x / g), cy = Math.floor(y / g); let a = 9, b = 9;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = P[((cy + j + cells) % cells) * cells + (cx + i + cells) % cells], d = Math.hypot(cx + i + q[0] - x / g, cy + j + q[1] - y / g); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
    H[y * n + x] = Math.min(1, (b - a) * 3.2); } return H; }
function noiseH(n, stretch) { const H = new Float32Array(n * n); for (let y = 0; y < n; y++) { let v = 0; for (let x = 0; x < n; x++) { v = stretch ? v * .97 + rnd() * .03 : rnd(); H[y * n + x] = v; } } return H; }

/* ---------- Geometrie ---------- */
function rr(w, h, r) { const s = new T.Shape(), x = -w / 2, y = -h / 2; r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4); s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; }
function rbox(w, h, d, r = .012, bev = Math.min(r, d / 2.2)) { const g = new T.ExtrudeGeometry(rr(w - 2 * bev, h - 2 * bev, r), { depth: d - 2 * bev, bevelSize: bev, bevelThickness: bev, bevelSegments: 5, curveSegments: 8 }); g.translate(0, 0, -(d - 2 * bev) / 2); return g; }
const bend = x => .1 * (x / .76) ** 2;
// Profilo (z,y) estruso per tutta la larghezza della plancia e incurvato verso le porte
function sweep(pts, x0, x1, smooth) { const s = new T.Shape(); if (smooth) { s.moveTo(...pts[0]); s.splineThru(pts.slice(1).map(p => new T.Vector2(...p))); } else pts.forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p));
  const L = x1 - x0, g = new T.ExtrudeGeometry(s, { depth: L, steps: 36, bevelEnabled: false, curveSegments: 40 }); g.rotateY(-Math.PI / 2); g.translate(x1, 0, 0);
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + bend(p.getX(i))); 
  const u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i), p.getZ(i) + p.getY(i)); g.computeVertexNormals(); return g; }

function build(cv, state) {
  const R = new T.WebGLRenderer({ canvas: cv, antialias: false, powerPreference: 'high-performance' });
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false; R.toneMapping = T.NoToneMapping;
  const S = new T.Scene(); S.background = new T.Color(0x070d18); S.fog = new T.FogExp2(0x0d1826, .017);
  const cam = new T.PerspectiveCamera(60, 1, .05, 220);

  /* Ambiente notturno per i riflessi PBR */
  { const e = new T.Scene(); e.background = new T.Color(0x05080d); const add = (c, i, w, h, x, y, z) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); e.add(m); };
    add(0x6f94c4, 2.2, 7, 2, 0, 2.6, -6); add(0xffc88a, 9, .8, .8, -4, 2.6, -4); add(0xffc88a, 9, .8, .8, 4.4, 2.4, -3); add(0x9ab6d8, 1.6, 3, 3, -6, 1, 1); add(0x9ab6d8, 1.6, 3, 3, 6, 1, 1); add(0xdfe9f5, 1.2, 4, 1, 0, 5, 2);
    const g = new T.PMREMGenerator(R); S.environment = g.fromScene(e, .03).texture; g.dispose(); }

  /* Materiali PBR */
  const nl = normal(512, leatherH(512, 46), 1.5), na = normal(256, noiseH(256), .55), nc = normal(256, noiseH(256), 2.2), nb = normal(256, noiseH(256, 1), 1.4);
  const std = o => new T.MeshPhysicalMaterial({ envMapIntensity: .8, ...o });
  const lea = std({ color: 0x15191b, roughness: .5, normalMap: tex(nl, 0, 5), normalScale: new T.Vector2(.55, .55) });
  const cream = std({ color: 0x9c917d, roughness: .5, normalMap: tex(nl, 0, 8), normalScale: new T.Vector2(.32, .32) });
  const alc = std({ color: 0x14181a, roughness: .96, normalMap: tex(na, 0, 7), sheen: 1, sheenRoughness: .55, sheenColor: new T.Color(0x3b4549) });
  const soft = std({ color: 0x1b2022, roughness: .82, normalMap: tex(nl, 0, 11), normalScale: new T.Vector2(.35, .35) });
  const plast = std({ color: 0x0c0f10, roughness: .62 }), glossy = std({ color: 0x050607, roughness: .16, clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: .9 });
  const metal = std({ color: 0xaeb7ba, metalness: 1, roughness: .32, normalMap: tex(nb, 0, 3), normalScale: new T.Vector2(.18, .18), envMapIntensity: 1.3 }), chrome = std({ color: 0xd6dcde, metalness: 1, roughness: .12, envMapIntensity: 1.4 });
  const carpet = std({ color: 0x24292b, roughness: 1, normalMap: tex(nc, 0, 4) }), matM = std({ color: 0x1a1f21, roughness: 1, normalMap: tex(nc, 0, 7) });
  const add = (g, m, x = 0, y = 0, z = 0, par = S) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; par.add(o); return o; };

  /* GPU instancing: cuciture, lamelle, zigrinature e gommini in poche draw call */
  const bag = {}, dm = new T.Object3D(); const put = (k, x, y, z, rx = 0, ry = 0, rz = 0, s = [1, 1, 1], par) => { dm.position.set(x, y, z); dm.rotation.set(rx, ry, rz); dm.scale.set(...s); dm.updateMatrix(); const m = dm.matrix.clone(); if (par) { par.updateMatrixWorld(true); m.premultiply(par.matrixWorld); } (bag[k] ||= []).push(m); };
  const stitch = (curve, n, par) => { for (let i = 0; i < n; i++) { const a = curve.getPointAt((i + .2) / n), b = curve.getPointAt((i + .8) / n); dm.position.copy(a).add(b).multiplyScalar(.5); dm.scale.set(1, 1, a.distanceTo(b)); dm.lookAt(b.clone().sub(a).add(dm.position)); dm.updateMatrix(); const m = dm.matrix.clone(); if (par) { par.updateMatrixWorld(true); m.premultiply(par.matrixWorld); } (bag.st ||= []).push(m); } };
  const curve = a => new T.CatmullRomCurve3(a.map(p => V(...p)));

  /* Plancia */
  add(sweep([[-1.42, .79], [-1.2, .835], [-.95, .835], [-.8, .815], [-.735, .775], [-.74, .735], [-.9, .72], [-1.42, .7]], -.8, .8, true), soft);
  stitch(curve(Array.from({ length: 25 }, (_, i) => { const x = -.74 + i * 1.48 / 24; return [x, .812, -.782 + bend(x)]; })), 92);
  add(sweep([[-.86, .735], [-.72, .735], [-.695, .722], [-.688, .69], [-.695, .658], [-.72, .645], [-.86, .645]], -.8, .8), alc);
  add(sweep([[-.95, .645], [-.73, .645], [-.722, .6], [-.74, .53], [-.8, .49], [-.95, .48]], -.8, .8), lea);
  { const g = add(rbox(.42, .07, .012, .014), lea, .47, .537, -.705); g.rotation.y = -.16; g.rotation.x = -.12; const h = add(rbox(.09, .01, .012, .005), chrome, .47, .558, -.695); h.rotation.y = -.16; }

  /* Bocchette esagonali */
  const hex = (w, h, k) => { const s = new T.Shape(), a = w / 2, b = h / 2, c = b * .8; [[-a, 0], [-a + c, b], [a - c, b], [a, 0], [a - c, -b], [-a + c, -b]].forEach((p, i) => i ? s.lineTo(p[0] * k, p[1] * k) : s.moveTo(p[0] * k, p[1] * k)); s.closePath(); return s; };
  for (const [x, w] of [[-.665, .13], [-.115, .16], [.115, .16], [.665, .13]]) { const G = new T.Group(); G.position.set(x, x > .5 ? .655 : .69, (x > .5 ? -.668 : -.683) + bend(x)); G.rotation.y = -Math.atan(2 * .1 * x / .5776); S.add(G);
    const o = hex(w, .058, 1); o.holes.push(hex(w - .012, .046, 1)); add(new T.ExtrudeGeometry(o, { depth: .007, bevelSize: .0015, bevelThickness: .0015, bevelSegments: 3 }), chrome, 0, 0, 0, G);
    add(new T.ShapeGeometry(hex(w - .01, .048, 1)), new T.MeshStandardMaterial({ color: 0x010202, roughness: 1 }), 0, 0, .0015, G);
    for (let i = -2; i <= 2; i++) put('sl', 0, i * .0088, .005, .45, 0, 0, [w - .03 - Math.abs(i) * .013, 1, 1], G); add(rbox(.011, .03, .01, .004), metal, 0, 0, .009, G); }

  /* Schermo e quadro con dati dell'app */
  const mk = (w, h) => { const c = canvas(w, h, () => { }), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return { c, x: c.getContext('2d'), t }; };
  const s1 = mk(768, 320), s2 = mk(512, 224), scr = t => new T.MeshStandardMaterial({ color: 0, roughness: .12, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .95 });
  { const G = new T.Group(); G.position.set(0, .885, -.8); G.rotation.x = -.1; S.add(G); add(rbox(.335, .15, .014, .012), glossy, 0, 0, 0, G); const p = add(new T.PlaneGeometry(.318, .133), scr(s1.t), 0, 0, .0076, G); p.castShadow = false; add(rbox(.1, .08, .04, .01), plast, 0, -.09, -.02, G); }
  { const G = new T.Group(); G.position.set(-.375, .83, -.84); S.add(G); const hood = new T.Shape(); hood.moveTo(-.17, -.03); hood.bezierCurveTo(-.17, .1, -.1, .105, 0, .105); hood.bezierCurveTo(.1, .105, .17, .1, .17, -.03); const ho = new T.Path(); ho.moveTo(-.152, -.04); ho.bezierCurveTo(-.152, .085, -.09, .09, 0, .09); ho.bezierCurveTo(.09, .09, .152, .085, .152, -.04); hood.lineTo(.152, -.03); hood.bezierCurveTo(.152, .085, .09, .09, 0, .09); hood.bezierCurveTo(-.09, .09, -.152, .085, -.152, -.03); hood.closePath();
    add(new T.ExtrudeGeometry(hood, { depth: .13, bevelSize: .004, bevelThickness: .006, bevelSegments: 4, curveSegments: 24 }), alc, 0, 0, -.05, G); const p = add(new T.PlaneGeometry(.29, .125), scr(s2.t), 0, .025, -.03, G); p.rotation.x = -.12; p.castShadow = false; }
  const draw = q => { let x = s1.x; const g = x.createLinearGradient(0, 0, 768, 320); g.addColorStop(0, '#0b2a33'); g.addColorStop(1, '#0a1720'); x.fillStyle = g; x.fillRect(0, 0, 768, 320); x.strokeStyle = '#1d4a55'; x.lineWidth = 10; x.lineCap = 'round'; for (const l of [[0, 210, 768, 120], [180, 0, 260, 320], [470, 0, 430, 320], [0, 60, 768, 290]]) { x.beginPath(); x.moveTo(l[0], l[1]); x.lineTo(l[2], l[3]); x.stroke(); }
    x.strokeStyle = '#6fe3d0'; x.lineWidth = 12; x.beginPath(); x.moveTo(240, 320); x.bezierCurveTo(230, 200, 400, 240, 450, 150); x.lineTo(470, 0); x.stroke(); x.fillStyle = '#fff'; x.beginPath(); x.arc(450, 150, 13, 0, 7); x.fill();
    x.fillStyle = '#07131add'; x.fillRect(548, 0, 220, 320); x.fillStyle = '#eefaf6'; x.font = '600 74px "Saira Semi Condensed",Arial'; x.fillText(Math.round(q.co) + '°', 572, 96); x.font = '26px "Saira Semi Condensed",Arial'; x.fillStyle = '#9cc4bd'; x.fillText('Liquido', 574, 130); x.fillStyle = q.f; x.fillRect(574, 176, 78, 78); x.fillStyle = q.p; x.fillRect(666, 176, 78, 78); x.fillStyle = '#9cc4bd'; x.fillText('Fibra', 574, 288); x.fillText('Piedi', 666, 288); s1.t.needsUpdate = true;
    x = s2.x; x.fillStyle = '#04090b'; x.fillRect(0, 0, 512, 224); const arc = (cx, a, c) => { x.lineWidth = 13; x.strokeStyle = '#17292d'; x.beginPath(); x.arc(cx, 124, 78, 2.5, 6.92); x.stroke(); x.strokeStyle = c; x.beginPath(); x.arc(cx, 124, 78, 2.5, 2.5 + 4.42 * Math.max(.01, Math.min(1, a))); x.stroke(); }; arc(110, q.rpm / 5500, '#ff8a70'); arc(402, q.vel / 200, '#8fe9dc'); x.fillStyle = '#f3faf7'; x.textAlign = 'center'; x.font = '600 52px "Saira Semi Condensed",Arial'; x.fillText((q.rpm / 1000).toFixed(1), 110, 140); x.fillText(Math.round(q.vel), 402, 140); x.font = '600 80px "Saira Semi Condensed",Arial'; x.fillText(q.gear || 'N', 256, 148); x.textAlign = 'left'; s2.t.needsUpdate = true; };

  /* Clima */
  { const G = new T.Group(); G.position.set(0, .585, -.722); G.rotation.x = -.1; S.add(G); add(rbox(.34, .092, .016, .012), glossy, 0, 0, 0, G);
    for (const x of [-.118, .118]) { const c = add(new T.CylinderGeometry(.027, .029, .026, 48), metal, x, .008, .02, G); c.rotation.x = Math.PI / 2; const d = add(new T.CylinderGeometry(.02, .02, .002, 40), glossy, x, .008, .0335, G); d.rotation.x = Math.PI / 2; for (let i = 0; i < 40; i++) { const a = i / 40 * 6.283; put('kn', x + Math.cos(a) * .0285, .008 + Math.sin(a) * .0285, .021, 0, 0, a, [1, 1, 1], G); } const t = add(new T.TorusGeometry(.031, .0012, 8, 48), new T.MeshStandardMaterial({ color: 0, emissive: x < 0 ? 0x7cc4ee : 0xff8a70, emissiveIntensity: 1.6 }), x, .008, .0095, G); t.castShadow = false; }
    for (let i = 0; i < 5; i++) { add(rbox(.024, .02, .008, .004), plast, -.06 + i * .03, .018, .011, G); const l = add(new T.PlaneGeometry(.011, .0022), new T.MeshBasicMaterial({ color: i === 2 ? 0xff6a4a : 0xdff5ef }), -.06 + i * .03, .018, .0156, G); l.castShadow = false; }
    add(rbox(.14, .012, .008, .005), chrome, 0, -.018, .01, G); }

  /* Volante */
  const W = new T.Group(); W.position.set(-.375, .755, -.5); W.rotation.x = -.38; S.add(W);
  { const P = []; for (let i = 0; i < 40; i++) { const a = i / 40 * 6.28318, c = Math.cos(a), s = Math.sin(a), k = 1 / Math.pow(Math.abs(c) ** 2.9 + Math.abs(s) ** 2.9, 1 / 2.9); P.push(V(c * k * .178, s < 0 ? s * k * .15 : s * k * .165, 0)); }
    const rim = new T.CatmullRomCurve3(P, true), g = new T.TubeGeometry(rim, 160, .0155, 18, true), m = lea.clone(); m.normalMap = tex(nl, 0, 22, 2); add(g, m, 0, 0, 0, W);
    const inner = new T.CatmullRomCurve3(P.map(p => p.clone().multiplyScalar(.918).setZ(.0075)), true); stitch(inner, 130, W);
    const mark = add(rbox(.02, .036, .036, .004), new T.MeshStandardMaterial({ color: 0xff7a5c, roughness: .6 }), 0, .1655, 0, W);
    add(rbox(.115, .09, .045, .028), lea, 0, -.004, .012, W); add(rbox(.05, .005, .004, .002), chrome, 0, -.004, .036, W);
    for (const k of [-1, 1]) { const sp = add(rbox(.12, .034, .018, .01), glossy, k * .108, .002, .004, W); for (let i = 0; i < 3; i++) add(rbox(.017, .017, .006, .005), metal, k * (.078 + i * .024), .003, .015, W); const f = add(rbox(.02, .1, .014, .006), metal, k * .045, -.085, .002, W); f.rotation.z = k * .32; }
    const col = add(new T.CylinderGeometry(.04, .055, .3, 28), plast, 0, -.01, -.16, W); col.rotation.x = Math.PI / 2; for (const k of [-1, 1]) { const l = add(new T.CylinderGeometry(.006, .009, .15, 14), plast, k * .1, .03, -.075, W); l.rotation.z = Math.PI / 2 - k * .15; } }

  /* Console, cambio, portabicchieri, bracciolo */
  { const s = new T.Shape([[-.95, .1], [-.95, .5], [-.76, .5], [-.58, .425], [-.1, .395], [.7, .395], [.7, .1]].map(p => new T.Vector2(...p))), g = new T.ExtrudeGeometry(s, { depth: .19, steps: 1, bevelSize: .014, bevelThickness: .014, bevelSegments: 5 }); g.rotateY(-Math.PI / 2); g.translate(.095, 0, 0); add(g, lea);
    const top = add(rbox(.168, .46, .012, .02), glossy, 0, .413, -.31); top.rotation.x = -Math.PI / 2 + .055;
    for (const k of [-1, 1]) { stitch(curve([[k * .1, .447, -.58], [k * .1, .41, -.1], [k * .1, .409, .35]]), 60); }
    const fr = rr(.125, .15, .02); fr.holes.push(rr(.107, .132, .014)); const fm = add(new T.ExtrudeGeometry(fr, { depth: .006, bevelSize: .002, bevelThickness: .002, bevelSegments: 3 }), chrome, 0, .424, -.41); fm.rotation.x = -Math.PI / 2 + .055;
    const pts = [[.054, 0], [.05, .016], [.037, .04], [.024, .066], [.014, .09], [.011, .1]].map(p => new T.Vector2(...p)), bt = new T.LatheGeometry(pts, 72), bp = bt.attributes.position; for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), z = bp.getZ(i), a = Math.atan2(z, x), k = 1 + .09 * Math.sin(a * 9 + bp.getY(i) * 40) * (1 - bp.getY(i) / .11); bp.setXYZ(i, x * k, bp.getY(i), z * k * 1.12); } bt.computeVertexNormals(); add(bt, alc, 0, .428, -.41);
    add(new T.CylinderGeometry(.0075, .009, .07, 20), chrome, 0, .55, -.41); const kn = add(new T.SphereGeometry(.027, 40, 28), metal, 0, .595, -.41); kn.scale.y = 1.12; add(new T.CylinderGeometry(.0165, .0165, .003, 36), glossy, 0, .6245, -.41); const ln = (x, z, w, d) => { const o = add(new T.BoxGeometry(w, .0006, d), new T.MeshBasicMaterial({ color: 0xdfe8e6 }), x, .6264, -.41 + z); o.castShadow = false; }; ln(-.007, 0, .0013, .016); ln(0, 0, .0013, .016); ln(.007, 0, .0013, .016); ln(0, 0, .0155, .0013);
    for (const z of [-.245, -.16]) { const t = add(new T.TorusGeometry(.036, .003, 12, 56), chrome, 0, .4165, z); t.rotation.x = Math.PI / 2; const h = add(new T.CylinderGeometry(.034, .032, .003, 48), new T.MeshStandardMaterial({ color: 0x020303, roughness: .9 }), 0, .4155, z); h.castShadow = false; }
    const ar = add(rbox(.17, .36, .06, .03, .022), cream, 0, .455, .18); ar.rotation.x = -Math.PI / 2; for (const k of [-1, 1]) stitch(curve([[k * .062, .4865, .03], [k * .062, .4865, .34]]), 38); }

  /* Pavimento, tappetini, pedaliera */
  { const fl = add(new T.PlaneGeometry(1.6, 2, 1, 1), carpet, 0, .1, -.35); fl.rotation.x = -Math.PI / 2; const fw = add(new T.PlaneGeometry(1.6, .5), carpet, 0, .26, -1.07); fw.rotation.x = -.55;
    for (const k of [-1, 1]) { const m = add(rbox(.42, .5, .014, .05), matM, k * .395, .112, -.62); m.rotation.x = -Math.PI / 2; const a = .19, b = .23; stitch(curve([[k * .395 - a, .1205, -.62 - b], [k * .395 - a, .1205, -.62 + b]]), 44); stitch(curve([[k * .395 + a, .1205, -.62 - b], [k * .395 + a, .1205, -.62 + b]]), 44); stitch(curve([[k * .395 - a, .1205, -.62 - b], [k * .395 + a, .1205, -.62 - b]]), 36); }
    for (const [x, w, h] of [[-.5, .062, .06], [-.4, .07, .06], [-.265, .046, .13]]) { const G = new T.Group(); G.position.set(x, .25, -.83); G.rotation.x = -.62; S.add(G); add(rbox(w, h, .008, .008), metal, 0, 0, 0, G); const nx = w > .06 ? 4 : 2, ny = h > .1 ? 7 : 3; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) put('gu', (i - (nx - 1) / 2) * .0145, (j - (ny - 1) / 2) * .0165, .006, Math.PI / 2, 0, 0, [1, 1, 1], G); const r = add(rbox(.012, .2, .014, .004), plast, 0, .11, -.02, G); r.rotation.x = .2; } }

  add(rbox(2, .62, .04, .01), carpet, 0, .36, -1.0); for (const k of [-1, 1]) add(rbox(.1, .6, .5, .02), carpet, k * .82, .36, -.86);

  /* Sedili: cuscini e schienali imbottiti */
  const pad = (w, h, d, puff, m) => { const g = new T.BoxGeometry(w, h, d, 44, 44, 16), p = g.attributes.position, N0 = g.attributes.normal.array.slice(); for (let i = 0; i < p.count; i++) { let x = p.getX(i) / (w / 2), y = p.getY(i) / (h / 2), z = p.getZ(i) / (d / 2); const q = Math.pow(Math.abs(x) ** 5 + Math.abs(y) ** 5 + Math.abs(z) ** 5, 1 / 5) || 1, mx = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)); x *= mx / q; y *= mx / q; z *= mx / q; const ch = z > .4 ? puff * Math.abs(Math.sin(y * 9)) * (Math.abs(x) < .6 ? 1 : 0) : 0, bol = z > 0 ? .55 * Math.max(0, Math.abs(x) - .55) : 0; p.setXYZ(i, x * w / 2, y * h / 2, z * d / 2 * (1 + bol) + ch); } g.computeVertexNormals(); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) Math.abs(N0[i * 3]) > .5 ? u.setXY(i, p.getZ(i), p.getY(i)) : Math.abs(N0[i * 3 + 1]) > .5 ? u.setXY(i, p.getX(i), p.getZ(i)) : u.setXY(i, p.getX(i), p.getY(i)); return new T.Mesh(g, m); };
  for (const k of [-1, 1]) { const c = pad(.5, .5, .15, .008, cream); c.rotation.x = -Math.PI / 2 + .1; c.position.set(k * .395, .33, .02); const b = pad(.48, .56, .13, .008, cream); b.rotation.x = -.2; b.rotation.y = Math.PI; b.position.set(k * .415, .62, .33); for (const o of [c, b]) { o.castShadow = o.receiveShadow = true; S.add(o); } }

  /* Porte, montanti, tetto, specchietto */
  for (const k of [-1, 1]) { const d = add(rbox(1.9, .74, .06, .05), lea, k * .82, .46, -.1); d.rotation.y = -k * Math.PI / 2; const i = add(rbox(.8, .22, .03, .05), cream, k * .785, .62, -.12); i.rotation.y = -k * Math.PI / 2; const a = add(rbox(.62, .07, .09, .03), cream, k * .755, .52, -.1); a.rotation.y = -k * Math.PI / 2; const h = add(rbox(.16, .022, .016, .008), chrome, k * .762, .68, -.33); h.rotation.y = -k * Math.PI / 2;
    const p = new T.TubeGeometry(curve([[k * .82, .8, -1.32], [k * .77, 1.06, -.86], [k * .68, 1.3, -.34], [k * .64, 1.36, .5]]), 40, .042, 14); const m = alc.clone(); m.normalMap = tex(na, 0, 22, 4); add(p, m); }
  { const g = new T.PlaneGeometry(1.42, 1.5, 24, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, -.07 * (p.getX(i) / .7) ** 2); g.computeVertexNormals(); const r = add(g, new T.MeshPhysicalMaterial({ color: 0x17191b, roughness: 1, side: T.DoubleSide, normalMap: tex(na, 0, 6), envMapIntensity: .4 }), 0, 1.4, .36); r.rotation.x = -Math.PI / 2; const hb = add(rbox(1.4, .06, .14, .02), alc, 0, 1.375, -.36);
    const mb = add(rbox(.24, .066, .024, .03), glossy, 0, 1.225, -.5); mb.rotation.x = .16; const mg = add(new T.ShapeGeometry(rr(.224, .052, .024), 12), new T.MeshStandardMaterial({ color: 0x8fa6b8, metalness: 1, roughness: .04, envMapIntensity: 1.2 }), 0, 1.2245, -.4865); mg.rotation.x = .16; add(new T.CylinderGeometry(.008, .008, .1, 12), plast, 0, 1.29, -.52);
    for (const k of [-1, 1]) { const v = add(rbox(.42, .15, .016, .02), alc, k * .37, 1.31, -.4); v.rotation.x = -1.2; } }

  const inst = (k, g, m, sh) => { if (!bag[k]) return; const o = new T.InstancedMesh(g, m, bag[k].length); bag[k].forEach((q, i) => o.setMatrixAt(i, q)); o.castShadow = !!sh; o.receiveShadow = true; o.frustumCulled = false; S.add(o); };
  inst('st', new T.BoxGeometry(.0021, .0016, 1), std({ color: 0xcfc6b2, roughness: .8 })); inst('sl', rbox(1, .0022, .014, .0008), plast); inst('kn', new T.BoxGeometry(.0018, .0014, .022), metal); inst('gu', new T.CylinderGeometry(.0042, .0046, .004, 14), std({ color: 0x090b0c, roughness: .9 }));

  /* Curva della fibra, ricavata dalla foto dell'auto (raddrizzata e normalizzata) */
  const FC = new T.CatmullRomCurve3([[0, 0], [.055, .062], [.137, .145], [.21, .187], [.35, .229], [.485, .262], [.62, .285], [.82, .312], [1, .334]].map(q => V(.19 + q[0] ** 1.12 * .6, .576 + q[1] * .47, 0)), false, 'centripetal'), onDash = (t, dz = 0, dy = 0) => { const q = FC.getPointAt(t); return V(q.x, q.y + dy, -.684 + bend(q.x) + dz); };
  // Due pannelli a filo che si incontrano nella fessura: la fibra ci sta incassata dentro
  { const NX = 120, NY = 18, sur = (f, m) => { const g = new T.PlaneGeometry(1, 1, NX, NY), q = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < q.count; i++) { const o = f(u.getX(i), u.getY(i)); q.setXYZ(i, o.x, o.y, o.z); } for (let i = 0; i < q.count; i++) u.setXY(i, q.getX(i), q.getY(i)); g.computeVertexNormals(); return add(g, m); };
    const slot = d => -.0085 * Math.exp(-((d / .0055) ** 2)), mU = lea.clone(), mL = std({ color: 0x4b4f4e, roughness: .8, normalMap: tex(na, 0, 7), sheen: .6, sheenRoughness: .5, sheenColor: new T.Color(0x6a7070) }); mU.side = mL.side = T.DoubleSide;
    const lo = t => .57 + .022 * t, ez = t => Math.min(1, t / .06);
    sur((t, v) => { const a = onDash(t), h = .746 - a.y, d = h * v * v; return V(a.x, a.y + d, a.z + slot(d) - .03 * Math.pow(v, 14)); }, mU);
    sur((t, v) => { const a = onDash(t), h = a.y - lo(t), w = 1 - (1 - v) ** 2, d = h * (1 - w); return V(a.x, a.y - d, a.z + slot(d) + .013 * ez(t) * Math.sin(Math.PI * Math.min(1, d / Math.max(h, .001))) ** .8); }, mL);
    // Fondo della fessura e bordi che chiudono i pannelli verso la plancia
    const strip = (pts, m) => { const n = pts.length, q = [], ix = []; pts.forEach(a => q.push(a.x, a.y, a.z, a.x, a.y, a.z - .06)); for (let i = 0; i < n - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(q, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(n * 4), 2)); g.setIndex(ix); g.computeVertexNormals(); const k = m.clone(); k.side = T.DoubleSide; k.normalMap = null; add(g, k); };
    strip(Array.from({ length: 61 }, (_, i) => { const t = i / 60, a = onDash(t); return V(a.x, lo(t), a.z); }), mL); strip([onDash(0), V(.19, .7, -.684 + bend(.19)), V(.19, .73, -.688 + bend(.19)), V(.19, .746, -.712 + bend(.19))], mU); strip([V(.19, lo(0), -.684 + bend(.19)), onDash(0)], mL); }

  /* Fibra ottica emissiva e luci */
  const fibM = new T.MeshBasicMaterial({ color: 0xffffff }), fc = new T.CatmullRomCurve3(Array.from({ length: 40 }, (_, i) => onDash(.02 + i / 39 * .98, -.0048))); const fib = add(new T.TubeGeometry(fc, 160, .0036, 10), fibM); fib.castShadow = fib.receiveShadow = false;
  const fl = [.1, .38, .66, .92].map(t => { const l = new T.PointLight(0xffffff, 0, 1.1, 1.8); l.position.copy(onDash(t, .04, 0)); S.add(l); return l; });
  const ledM = new T.MeshBasicMaterial({ color: 0xffffff }), FX = { '-1': -.335, 1: .47 }, foot = [-1, 1].map(k => { const o = add(rbox(.2, .006, .012, .002), ledM, FX[k], .484, -.79); o.castShadow = o.receiveShadow = false; const l = new T.SpotLight(0xffffff, 0, 2, 1.12, .9, 1.4); l.position.set(FX[k], .478, -.79); l.target.position.set(FX[k], .1, -.6); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -.0006; l.shadow.normalBias = .004; l.shadow.camera.near = .02; l.shadow.camera.far = 1.8; l.shadow.radius = 5; S.add(l, l.target); const b = new T.PointLight(0xffffff, 0, 1.2, 1.7); b.position.set(k * .4, .24, -.55); S.add(b); return [l, b]; });
  const moon = new T.DirectionalLight(0x9fbde6, .75); moon.position.set(1.6, 3.2, -3.4); moon.target.position.set(-.1, .5, -.2); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: .5, far: 8 }); moon.shadow.bias = -.0008; moon.shadow.normalBias = .01; moon.shadow.radius = 4; S.add(moon, moon.target);
  S.add(new T.HemisphereLight(0x8aa6c8, 0x2a251d, .95)); const sg = new T.PointLight(0x9fe6dc, .1, 1.4, 1.8); sg.position.set(0, .9, -.68); S.add(sg); const dome = new T.PointLight(0xffe2bd, .5, 2.6, 1.5); dome.position.set(0, 1.2, .15); S.add(dome);

  /* Luce volumetrica: coni additivi con sfumatura e pulviscolo */
  const vol = (c, i) => new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { c: { value: new T.Color(c) }, i: { value: i }, t: { value: 0 } },
    vertexShader: 'varying vec3 n,v,w;varying float h;void main(){vec4 q=vec4(position,1.);vec3 m=normal;\n#ifdef USE_INSTANCING\nq=instanceMatrix*q;\n#endif\nh=uv.y;w=(modelMatrix*q).xyz;vec4 e=modelViewMatrix*q;n=normalize(normalMatrix*m);v=normalize(-e.xyz);gl_Position=projectionMatrix*e;}',
    fragmentShader: 'uniform vec3 c;uniform float i,t;varying vec3 n,v,w;varying float h;float r(vec3 p){return fract(sin(dot(floor(p),vec3(12.9,78.2,37.7)))*43758.5);}float s(vec3 p){vec3 f=fract(p),o=floor(p);f=f*f*(3.-2.*f);float a=mix(mix(mix(r(o),r(o+vec3(1,0,0)),f.x),mix(r(o+vec3(0,1,0)),r(o+vec3(1,1,0)),f.x),f.y),mix(mix(r(o+vec3(0,0,1)),r(o+vec3(1,0,1)),f.x),mix(r(o+vec3(0,1,1)),r(o+vec3(1,1,1)),f.x),f.y),f.z);return a;}void main(){float a=pow(clamp(abs(dot(n,v)),0.,1.),2.2)*pow(clamp(h,0.,1.),1.6)*(.55+.45*s(w*9.+vec3(t*.15,-t*.1,t*.12)));gl_FragColor=vec4(c*a*i,a);}' });
  const vf = [-1, 1].map(k => { const m = vol(0xffffff, 0), o = new T.Mesh(new T.CylinderGeometry(.1, .27, .36, 40, 1, true), m); o.scale.z = .7; o.position.set(FX[k], .3, -.7); o.rotation.x = -.35; o.renderOrder = 5; S.add(o); return m; });

  /* Strada in movimento, istanziata */
  const LEN = 170, road = new T.Mesh(new T.PlaneGeometry(13, 220), new T.MeshStandardMaterial({ roughness: .42, map: tex(canvas(256, 512, (x, w, h) => { x.fillStyle = '#14171a'; x.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { const v = 14 + rnd() * 26; x.fillStyle = `rgb(${v},${v + 1},${v + 3})`; x.fillRect(rnd() * w, rnd() * h, 2, 2); } x.fillStyle = '#c9ccc6'; x.fillRect(125, 40, 6, 220); x.fillRect(12, 0, 5, h); x.fillRect(239, 0, 5, h); }), 1, 1, 18) })); road.rotation.x = -Math.PI / 2; road.position.set(1.6, -.42, -112); S.add(road);
  const winT = canvas(256, 512, (x, w, h) => { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); for (let a = 0; a < 8; a++) for (let b = 0; b < 16; b++) if (rnd() < .42) { x.fillStyle = ['#ffcf8f', '#ffdfb0', '#bcd6ff', '#ffb870'][Math.floor(rnd() * 4)]; x.globalAlpha = .25 + rnd() * .75; x.fillRect(a * 32 + 7, b * 32 + 7, 17, 20); } x.globalAlpha = 1; });
  const NB = 44, blg = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0x1b2430, roughness: .9, emissive: 0xffffff, emissiveMap: tex(winT, 1), emissiveIntensity: .5 }), NB), B = Array.from({ length: NB }, (_, i) => ({ x: (i % 2 ? 1 : -1) * (13 + rnd() * 7) + 1.6, z: Math.floor(i / 2) * LEN / (NB / 2), w: 6 + rnd() * 3, h: 7 + rnd() * 16 }));
  const NL = 28, lamp = new T.InstancedMesh(new T.SphereGeometry(.17, 14, 10), new T.MeshBasicMaterial({ color: new T.Color(0xffb765).multiplyScalar(9) }), NL), pole = new T.InstancedMesh(new T.CylinderGeometry(.05, .08, 6, 8), plast, NL), lv = vol(0xffa850, .16), beam = new T.InstancedMesh(new T.CylinderGeometry(.15, 2.6, 6, 28, 1, true), lv, NL);
  const NC = 10, tail = new T.InstancedMesh(new T.BoxGeometry(.42, .14, .06), new T.MeshBasicMaterial({ color: new T.Color(0xff1f14).multiplyScalar(6) }), NC * 2), carB = new T.InstancedMesh(rbox(1.75, 1.2, .8, .3), new T.MeshStandardMaterial({ color: 0x10151a, roughness: .35, metalness: .6 }), NC); for (const o of [blg, lamp, pole, beam, tail, carB]) { o.frustumCulled = false; S.add(o); }
  const set = (o, i, x, y, z, a = 1, b = 1, c = 1) => { dm.position.set(x, y, z); dm.rotation.set(0, 0, 0); dm.scale.set(a, b, c); dm.updateMatrix(); o.setMatrixAt(i, dm.matrix); };
  const wrap = z => -(((z % LEN) + LEN) % LEN) - 1; 
  const world = d => { B.forEach((b, i) => set(blg, i, b.x, b.h / 2 - .5, wrap(b.z - d) - 3, b.w, b.h, 7)); for (let i = 0; i < NL; i++) { const x = (i % 2 ? 1 : -1) * 6.9 + 1.6, z = wrap(Math.floor(i / 2) * LEN / (NL / 2) - d) - 3; set(lamp, i, x - Math.sign(x - 1.6) * .5, 5.5, z, 1.7, .55, 1); set(pole, i, x, 2.6, z); set(beam, i, x - Math.sign(x - 1.6) * .5, 2.5, z); }
    for (let i = 0; i < NC; i++) { const z = -16 - i * 14, x = i % 3 ? (i % 2 ? 6.6 : -3.4) : .2; const Z = i % 3 ? wrap(-z - d) - 6 : z - 6; set(carB, i, x, .3, Z); set(tail, i * 2, x - .62, .42, Z + .46); set(tail, i * 2 + 1, x + .62, .42, Z + .46); } for (const o of [blg, lamp, pole, beam, tail, carB]) o.instanceMatrix.needsUpdate = true; road.material.map.offset.y = d / 220 * 18 % 1; };
  { const gl = new T.Mesh(new T.PlaneGeometry(1.5, .78), new T.MeshPhysicalMaterial({ color: 0x0a1014, roughness: .03, transparent: true, opacity: .1, depthWrite: false, envMapIntensity: 1.5, side: T.DoubleSide })); gl.position.set(0, 1.07, -.88); gl.rotation.x = -1.02; S.add(gl); }

  /* Post: HDR, motion blur per pixel dalla profondità, bloom a piramide, ACES */
  const HF = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter }, rt = new T.WebGLRenderTarget(4, 4, { ...HF, samples: 4 }); rt.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType); const mb = new T.WebGLRenderTarget(4, 4, { ...HF, depthBuffer: false }), pyr = [0, 1, 2, 3, 4].map(() => new T.WebGLRenderTarget(4, 4, { ...HF, depthBuffer: false })), upR = [0, 1, 2, 3].map(() => new T.WebGLRenderTarget(4, 4, { ...HF, depthBuffer: false }));
  const qs = new T.Scene(), qc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), qm = new T.Mesh(new T.PlaneGeometry(2, 2)); qm.frustumCulled = false; qs.add(qm);
  const pass = (fs, u) => new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])), vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;' + fs });
  const run = (m, to) => { qm.material = m; R.setRenderTarget(to); R.render(qs, qc); };
  const pM = pass('uniform sampler2D a,d;uniform mat4 inv,prev;uniform float mv,k;float D(vec2 p){return texture2D(d,p).x;}void main(){float z=D(u);vec4 w=inv*vec4(vec3(u,z)*2.-1.,1.);w/=w.w;float far=step(w.z,-2.2);vec4 q=prev*vec4(w.xyz-vec3(0.,0.,mv)*far,1.);vec2 v=(u-(q.xy/q.w*.5+.5))*k;float l=length(v);v*=min(1.,.07/max(l,1e-5));vec3 s=texture2D(a,u).rgb;float n=1.;float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5;for(int i=1;i<=12;i++){vec2 p=u+v*((float(i)+j)/12.-.5);float ok=far>.5?step(.9775,D(p)):1.;vec3 c=texture2D(a,p).rgb;s+=min(c,vec3(12.))*ok;n+=ok;}s/=n;if(!(s.r+s.g+s.b<1e4))s=vec3(0.);gl_FragColor=vec4(s,1.);}', { a: rt.texture, d: rt.depthTexture, inv: new T.Matrix4(), prev: new T.Matrix4(), mv: 0, k: 1 });
  const pD = pass('uniform sampler2D a;uniform vec2 t;uniform float th;void main(){vec3 c=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){float w=(x==0?2.:1.)*(y==0?2.:1.);c+=min(texture2D(a,u+vec2(x,y)*t).rgb,vec3(20.))*w;}c/=16.;float l=max(c.r,max(c.g,c.b));c*=smoothstep(th,th*2.+.001,l);gl_FragColor=vec4(c,1.);}', { a: null, t: new T.Vector2(), th: 0 });
  const pU = pass('uniform sampler2D a,b;uniform vec2 t;void main(){vec3 c=vec3(0.);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){float w=(x==0?2.:1.)*(y==0?2.:1.);c+=texture2D(a,u+vec2(x,y)*t).rgb*w;}gl_FragColor=vec4(c/16.*.85+texture2D(b,u).rgb,1.);}', { a: null, b: null, t: new T.Vector2() });
  const pF = pass('uniform sampler2D a,b;uniform float t,ex;vec3 A(vec3 x){x*=.62;return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}void main(){vec3 c=texture2D(a,u).rgb+texture2D(b,u).rgb*.2;vec2 q=u-.5;c*=ex*(1.-dot(q,q)*.75);c=A(c);c=mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));c+=(fract(sin(dot(gl_FragCoord.xy+t,vec2(12.9898,78.233)))*43758.5)-.5)*.018;gl_FragColor=vec4(c,1.);}', { a: mb.texture, b: upR[0].texture, t: 0, ex: 1.75 });
  let W0 = 0, H0 = 0, ratio = Math.min(devicePixelRatio || 1, 1.75); const size = () => { const w = Math.round(cv.clientWidth * ratio), h = Math.round(cv.clientHeight * ratio); if (!w || (w === W0 && h === H0)) return; W0 = w; H0 = h; R.setPixelRatio(1); R.setSize(w, h, false); rt.setSize(w, h); mb.setSize(w, h); pyr.forEach((r, i) => r.setSize(Math.max(2, w >> i + 1), Math.max(2, h >> i + 1))); upR.forEach((r, i) => r.setSize(Math.max(2, w >> i + 1), Math.max(2, h >> i + 1))); cam.aspect = w / h; cam.updateProjectionMatrix(); };

  /* Sguardo: trascina per guardarti intorno */
  let yaw = 0, pit = 0, ty = 0, tp = 0, dn = null; cv.onpointerdown = e => { dn = [e.clientX, e.clientY, ty, tp]; }; const mv = e => { if (!dn) return; ty = Math.max(-.62, Math.min(.62, dn[2] + (e.clientX - dn[0]) * .004)); if (e.pointerType === 'mouse') tp = Math.max(-.3, Math.min(.2, dn[3] + (e.clientY - dn[1]) * .003)); }, up = () => { dn = null; }; addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up); cv.ondblclick = () => { ty = tp = 0; };
  const inv = new T.Matrix4(), prev = new T.Matrix4(), cur = new T.Matrix4(), cf = new T.Color(), cp = new T.Color(); let dist = 0, last = 0, tDraw = -9, first = true, raf = 0, slow = 0, fr = 0;
  function frame(ms) { if (!on) return; raf = requestAnimationFrame(frame); if (ms - last < 30) return; const dt = Math.min(.1, (ms - last) / 1000 || .033); last = ms; size(); if (!W0) return; const q = state(), t = ms / 1000;
    // Se il telefono fatica, abbassa la risoluzione
    if (++fr > 20 && dt > .055) { if (++slow > 25 && ratio > .9) { ratio *= .82; slow = 0; W0 = 0; } } else slow = Math.max(0, slow - 1);
    if (t - tDraw > .5) { tDraw = t; draw(q); } const v = still ? 0 : q.vel / 3.6; dist += v * dt; world(dist);
    const I = Math.pow(q.o, 1.4); cf.set(q.f); cp.set(q.p); fibM.color.copy(cf).lerp(new T.Color(1, 1, 1), .12).multiplyScalar(I * 7); ledM.color.copy(cp).lerp(new T.Color(1, 1, 1), .15).multiplyScalar(I * 6); fl.forEach(l => { l.color.copy(cf); l.intensity = I * .085; }); foot.forEach(([l, b]) => { l.color.copy(cp); l.intensity = I * 4; b.color.copy(cp); b.intensity = I * .3; }); vf.forEach(m => { m.uniforms.c.value.copy(cp); m.uniforms.i.value = I * .32; m.uniforms.t.value = t; }); lv.uniforms.t.value = t;
    yaw += (ty - yaw) * .14; pit += (tp - pit) * .14; const sh = v ? Math.sin(t * 7.3) * .0006 + Math.sin(t * 11.1) * .0004 : 0; cam.position.set(Math.sin(yaw) * .06, 1.13 + sh, .66); cam.lookAt(cam.position.x + Math.sin(yaw) * 1.6 + (yaw ? 0 : 0), .72 + pit * 1.2 + sh, .66 - Math.cos(yaw) * 1.5); cam.updateMatrixWorld();
    cur.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); inv.copy(cur).invert(); if (first) { prev.copy(cur); R.shadowMap.needsUpdate = true; first = false; }
    R.setRenderTarget(rt); R.render(S, cam); const m = pM.uniforms; m.inv.value.copy(inv); m.prev.value.copy(prev); m.mv.value = v * dt; m.k.value = still ? 0 : Math.min(1.4, .024 / dt * 1.3); run(pM, mb); prev.copy(cur);
    let src = mb; pyr.forEach((r, i) => { pD.uniforms.a.value = src.texture; pD.uniforms.t.value.set(1 / src.width, 1 / src.height); pD.uniforms.th.value = i ? 0 : .8; run(pD, r); src = r; }); for (let i = 3; i >= 0; i--) { const lo = i === 3 ? pyr[4] : upR[i + 1]; pU.uniforms.a.value = lo.texture; pU.uniforms.b.value = pyr[i].texture; pU.uniforms.t.value.set(1 / lo.width, 1 / lo.height); run(pU, upR[i]); } pF.uniforms.t.value = t % 10; run(pF, null); cv.dataset.frame = fr; }
  return { go() { last = 0; raf = requestAnimationFrame(frame); }, halt() { cancelAnimationFrame(raf); } };
}
window.Cabina3D = {
  start(cv, state) { if (on) return true; if (!app) app = build(cv, state); on = true; app.go(); return true; },
  stop() { on = false; app?.halt(); }
};
})();
