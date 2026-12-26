// ---------- Recorridos GPS ----------
// Al importar se guarda solo la FORMA del recorrido: metros respecto del punto de
// salida, simplificados. No se guarda ni se muestra la ubicación real.

const ROUTE_MAX = 260; // puntos máximos guardados por carrera

// Douglas-Peucker: deja los puntos que definen la forma. pts = [[x,y],…]
function simplifyPath(pts, tol) {
  const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, L = dx * dx + dy * dy;
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax, py = pts[i][1] - ay;
      const k = L ? Math.max(0, Math.min(1, (px * dx + py * dy) / L)) : 0;
      const d = (px - k * dx) ** 2 + (py - k * dy) ** 2;
      if (d > far) { far = d; at = i; }
    }
    if (far > tol * tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyTo(pts, max, tol) {
  let out = simplifyPath(pts, tol);
  while (out.length > max) { tol *= 1.4; out = simplifyPath(pts, tol); }
  return out;
}
// En pista se repite la misma vuelta muchas veces: alcanza con las primeras para ver la forma
function trimPath(pts, maxLen) {
  let len = 0;
  const i = pts.findIndex((p, k) => k && (len += Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1])) > maxLen);
  return i < 0 ? pts : pts.slice(0, i + 1);
}
// De puntos {lat, lon} a [x0, y0, x1, y1, …] en metros (x = este, y = norte)
function routeFromPoints(points) {
  const ok = points.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && (p.lat || p.lon));
  if (ok.length < 8) return undefined;
  const { lat, lon } = ok[0], ky = 111320, kx = ky * Math.cos(lat * Math.PI / 180);
  const pts = [];
  for (const p of ok) {
    const x = (p.lon - lon) * kx, y = (p.lat - lat) * ky, last = pts[pts.length - 1];
    if (Math.hypot(x, y) > 150000) continue; // punto GPS imposible
    if (!last || Math.hypot(x - last[0], y - last[1]) >= 3) pts.push([x, y]);
  }
  if (pts.length < 8) return undefined;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const span = Math.max(...xs.map(Math.abs), ...ys.map(Math.abs));
  if (span < 30) return undefined; // cinta o GPS quieto
  return simplifyTo(trimPath(pts, span * 40), ROUTE_MAX, Math.max(3, span / 400)).flatMap(([x, y]) => [Math.round(x), Math.round(y)]);
}
// Columna location_data de Samsung Health
function routeFromSamsung(text) {
  if (!text || text.length < 20) return undefined;
  let arr;
  try { arr = JSON.parse(text); } catch { return undefined; }
  if (!Array.isArray(arr)) return undefined;
  return routeFromPoints(arr.filter(e => e && typeof e.latitude === 'number' && typeof e.longitude === 'number')
    .sort((a, b) => (a.start_time || 0) - (b.start_time || 0))
    .map(e => ({ lat: e.latitude, lon: e.longitude })));
}

// ---------- Animaciones con los recorridos ----------
const RT_TPLS = ['meses', 'vuelo', 'capas', 'trazos'];
const RT_END = 8.6; // segundo en que la animación ya terminó

// Prepara los recorridos del año: centrados y llevados a un círculo de radio 1
function rtPrepare(runs) {
  const sorted = [...runs].sort((a, b) => (a.start || Date.parse(a.date)) - (b.start || Date.parse(b.date)));
  let km = 0, sec = 0;
  const all = sorted.map((r, i) => ({ r, i, m: +r.date.slice(5, 7) - 1, km: km += r.km, sec: sec += r.seconds || 0 }));
  const routes = all.filter(a => a.r.route?.length >= 8).map(a => {
    const p = [];
    for (let k = 0; k < a.r.route.length; k += 2) p.push([a.r.route[k], -a.r.route[k + 1]]);
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const R = Math.max(...p.map(q => Math.hypot(q[0] - cx, q[1] - cy))) || 1;
    const full = p.map(q => [(q[0] - cx) / R, (q[1] - cy) / R]);
    return { ...a, full, lite: simplifyTo(trimPath(full, 14), 48, 0.02) };
  });
  // Lugar de cada recorrido sobre la esfera: repartidos parejo y cerca de la celda de su mes,
  // para que al juntarse los meses no se crucen todos
  const dirs = routes.map((_, k) => {
    const y = 2 * (k + 0.5) / routes.length - 1, s = Math.sqrt(1 - y * y), a = k * 2.39996;
    return [s * Math.cos(a), y, s * Math.sin(a)];
  });
  for (let row = 0, k = 0; row < 4; row++) {
    const own = routes.filter(o => Math.floor(o.m / 3) === row).sort((a, b) => a.m % 3 - b.m % 3);
    const spots = dirs.slice(k, k += own.length).sort((a, b) => a[0] - b[0]);
    own.forEach((o, i) => { o.dir = spots[i]; });
  }
  const longest = routes.reduce((b, o) => !b || o.r.km > b.r.km ? o : b, null);
  return { all, routes, longest, flight: rtFlight(routes, longest) };
}
// Vuelo: une hasta 14 carreras del año en un solo camino, una detrás de la otra
function rtFlight(routes, longest) {
  if (!routes.length) return null;
  const n = Math.min(14, routes.length), picks = [];
  for (let i = 0; i < n; i++) picks.push(routes[Math.round(i * (routes.length - 1) / Math.max(1, n - 1))]);
  const path = [];
  let ox = 0, oy = 0, len = 0;
  picks.forEach(o => {
    const [sx, sy] = o.lite[0];
    let used = 0;
    for (const [x, y] of o.lite) {
      const q = [ox + x - sx, oy + y - sy], last = path[path.length - 1];
      const d = last ? Math.hypot(q[0] - last[0], q[1] - last[1]) : 0;
      if (used + d > 3.2) break; // tramo parecido para todas
      used += d; len += d; path.push([q[0], q[1], len]);
    }
    [ox, oy] = path[path.length - 1];
  });
  // El resto de las carreras queda alrededor del camino, según su lugar en el año
  const around = routes.map((o, k) => {
    const c = rtAt(path, len * (k + 0.5) / routes.length), a = k * 2.39996, d = 0.25 + 0.5 * ((k * 0.618) % 1);
    return { o, x: c[0] + Math.cos(a) * d, y: c[1] + Math.sin(a) * d, at: (k + 0.5) / routes.length };
  });
  return { path, len, around };
}
function rtAt(path, l) {
  let a = 0, b = path.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (path[m][2] <= l) a = m; else b = m; }
  const p = path[a], q = path[b], k = q[2] > p[2] ? Math.min(1, Math.max(0, (l - p[2]) / (q[2] - p[2]))) : 0;
  return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
}

// Capa guardada: las líneas que ya quedaron fijas no se vuelven a dibujar en cada cuadro
let rtLayer = { key: '', n: 0, c: null };
function rtFixed(ctx, key, upto, draw) {
  const { width, height } = ctx.canvas;
  if (rtLayer.key !== key || rtLayer.n > upto || rtLayer.c.width !== width || rtLayer.c.height !== height) {
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    rtLayer = { key, n: 0, c };
  }
  const lx = rtLayer.c.getContext('2d');
  lx.lineJoin = lx.lineCap = 'round';
  for (; rtLayer.n < upto; rtLayer.n++) draw(lx, rtLayer.n);
  return rtLayer.c;
}

function rtDraw(ctx, W, H, s, th, tpl, t, { font, text }) {
  const D = s.rt, M = 80, story = H > 1500, n = D.all.length;
  const art = story ? { y: 330, h: 1000 } : { y: 160, h: 850 };
  const cx = W / 2, cy = art.y + art.h / 2, R = Math.min(W - M * 2, art.h) / 2 - 10;
  const clamp = x => Math.min(1, Math.max(0, x));
  const ease = (start, dur) => 1 - (1 - clamp((t - start) / dur)) ** 3;
  const smooth = (start, dur) => { const x = clamp((t - start) / dur); return x * x * (3 - 2 * x); };
  const buildEnd = tpl === 'meses' ? 4.8 : 6.2;
  const u = clamp((t - 0.2) / (buildEnd - 0.2)), pos = u * n;
  const head = D.all[Math.min(n - 1, Math.max(0, Math.ceil(pos) - 1))];
  const line = `rgba(${th.lineRgb},`, hot = th.hot;

  // Traza un recorrido (o su primera parte, si part < 1)
  const trace = (c, pts, x, y, r, part = 1) => {
    const m = (pts.length - 1) * part, full = Math.floor(m);
    c.beginPath(); c.moveTo(x + pts[0][0] * r, y + pts[0][1] * r);
    for (let i = 1; i <= full; i++) c.lineTo(x + pts[i][0] * r, y + pts[i][1] * r);
    if (full < pts.length - 1) {
      const k = m - full, a = pts[full], b = pts[full + 1];
      c.lineTo(x + (a[0] + (b[0] - a[0]) * k) * r, y + (a[1] + (b[1] - a[1]) * k) * r);
    }
  };
  const stroke = (c, color, w, alpha = 1) => { c.globalAlpha = alpha; c.strokeStyle = color; c.lineWidth = w; c.stroke(); c.globalAlpha = 1; };
  const glow = (w, alpha = 1) => { stroke(ctx, hot, w * 3.2, 0.16 * alpha); stroke(ctx, hot, w * 1.9, 0.28 * alpha); stroke(ctx, hot, w, alpha); };
  const dot = (x, y, r) => { ctx.fillStyle = th.text; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  // La carrera más larga, dibujándose sobre el resto
  const drawLongest = (start, dur) => {
    const part = smooth(start, dur);
    if (!part) return;
    const p = D.longest.full;
    trace(ctx, p, cx, cy, R * 0.92, part); glow(11);
    const m = (p.length - 1) * part, i = Math.min(p.length - 2, Math.floor(m)), k = m - i;
    if (part < 1) dot(cx + (p[i][0] + (p[i + 1][0] - p[i][0]) * k) * R * 0.92, cy + (p[i][1] + (p[i + 1][1] - p[i][1]) * k) * R * 0.92, 10);
  };
  // Montón de recorridos, uno arriba del otro
  const pile = (key, upto) => rtFixed(ctx, key, upto, (c, i) => {
    trace(c, D.routes[i].lite, cx, cy, R); stroke(c, line + '1)', 2.2, th.lineAlpha * Math.min(1, 14 / Math.sqrt(D.routes.length * 4)));
  });
  const key = [tpl, s.year, th.bg, th.hot, D.routes.length, n].join();
  const settled = lag => { let k = 0; while (k < D.routes.length && D.routes[k].i + lag <= pos) k++; return k; };
  let finalAt = 6.6;

  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  if (tpl === 'meses') {
    // Un montón de recorridos por mes; al completarse el año se juntan en una esfera que gira
    const cw = (W - M * 2) / 3, ch = art.h / 4, r = Math.min(cw, ch) / 2 - (story ? 24 : 18);
    const cell = m => [M + cw * (m % 3) + cw / 2, art.y + ch * Math.floor(m / 3) + ch / 2 + 10];
    const mt = u * 12, morph = smooth(4.9, 1.5);
    finalAt = 6.7;
    for (let m = 0; m < 12; m++) {
      const [x, y] = cell(m);
      text(MESES[m].slice(0, 3), x - cw / 2 + 4, y - ch / 2 + 32, 24, { w: 600, color: th.muted, alpha: (1 - morph) * (mt >= m ? 1 : 0.35) });
    }
    if (!morph) {
      const doneM = Math.floor(mt), lay = rtFixed(ctx, key, D.routes.filter(o => o.m < doneM).length, (c, i) => {
        const o = D.routes[i], [x, y] = cell(o.m); trace(c, o.lite, x, y, r); stroke(c, line + '1)', 1.8, th.lineAlpha * 0.75);
      });
      ctx.drawImage(lay, 0, 0);
      const now = D.routes.filter(o => o.m === doneM), f = (mt - doneM) * 1.25;
      now.forEach((o, k) => {
        const part = clamp((f - 0.5 * k / now.length) * 2);
        if (!part) return;
        const [x, y] = cell(o.m); trace(ctx, o.lite, x, y, r, part); stroke(ctx, hot, 2.6, 0.9);
      });
    } else {
      const spin = (t - 4.9) * 0.55, cs = Math.cos(spin), sn = Math.sin(spin), front = new Path2D(), back = new Path2D();
      for (const o of D.routes) {
        const [x0, y0] = cell(o.m), [dx, dy, dz] = o.dir;
        const h = Math.hypot(dx, dz) || 1, ex = [dz / h, 0, -dx / h];                 // tangente este
        const ny = [dy * ex[2], dz * ex[0] - dx * ex[2], -dy * ex[0]];                // tangente norte
        const q = o.lite.map(([px, py]) => {
          const a = 0.8, X = dx + a * (px * ex[0] + py * ny[0]), Y = dy + a * py * ny[1], Z = dz + a * (px * ex[2] + py * ny[2]);
          const L = Math.hypot(X, Y, Z), gx = (X * cs + Z * sn) / L, gz = (Z * cs - X * sn) / L;
          return [(x0 + px * r) * (1 - morph) + (cx + gx * R) * morph, (y0 + py * r) * (1 - morph) + (cy + Y / L * R) * morph, gz];
        });
        for (let i = 1; i < q.length; i++) {
          const path = q[i][2] + q[i - 1][2] >= 0 ? front : back;
          path.moveTo(q[i - 1][0], q[i - 1][1]); path.lineTo(q[i][0], q[i][1]);
        }
      }
      const dim = 1 - 0.45 * smooth(finalAt, 0.8);
      ctx.lineWidth = 1.8; ctx.strokeStyle = line + '1)';
      ctx.globalAlpha = th.lineAlpha * dim * (0.75 - 0.5 * morph); ctx.stroke(back);
      ctx.globalAlpha = th.lineAlpha * dim * 0.75; ctx.stroke(front);
      ctx.globalAlpha = 1;
    }
  } else if (tpl === 'capas') {
    // Todos los recorridos del año, uno encima del otro
    const lag = Math.max(1.5, n * 0.07), done = settled(lag);
    ctx.globalAlpha = 1 - 0.4 * smooth(finalAt, 0.8);
    ctx.drawImage(pile(key, t >= buildEnd + 0.4 ? D.routes.length : done), 0, 0);
    ctx.globalAlpha = 1;
    const out = 1 - smooth(buildEnd, 0.4);
    for (let k = done; out && k < D.routes.length; k++) {
      const part = clamp((pos - D.routes[k].i) / lag * 1.4);
      if (part <= 0) break;
      trace(ctx, D.routes[k].lite, cx, cy, R, part); stroke(ctx, hot, 4, 0.9 * out);
    }
  } else if (tpl === 'trazos') {
    // Un dibujito por carrera, en orden, como si fueran letras
    const cols = Math.max(4, Math.ceil(Math.sqrt(D.routes.length * (W - M * 2) / art.h))), rows = Math.ceil(D.routes.length / cols);
    const cw = (W - M * 2) / cols, ch = Math.min(cw, art.h / rows), r = Math.min(cw, ch) * 0.38;
    const at = k => [M + cw * (k % cols) + cw / 2, art.y + ch * Math.floor(k / cols) + ch / 2];
    const lag = Math.max(1, n * 0.05), done = settled(lag), lw = Math.max(2, Math.min(5, r / 9));
    const lay = rtFixed(ctx, key, done, (c, i) => { trace(c, D.routes[i].lite, ...at(i), r); stroke(c, line + '1)', lw, th.lineAlpha); });
    ctx.globalAlpha = 1 - 0.78 * smooth(finalAt - 0.2, 0.7);
    ctx.drawImage(lay, 0, 0);
    ctx.globalAlpha = 1;
    const out = 1 - smooth(buildEnd, 0.4);
    for (let k = done; k < D.routes.length; k++) {
      const part = clamp((pos - D.routes[k].i) / lag * 1.6);
      if (part <= 0) break;
      trace(ctx, D.routes[k].lite, ...at(k), r, part); stroke(ctx, hot, lw * 1.3, Math.max(out, 0));
    }
    if (t > buildEnd && done < D.routes.length) // las últimas pasan al color de las demás
      for (let k = done; k < D.routes.length; k++) { trace(ctx, D.routes[k].lite, ...at(k), r); stroke(ctx, line + '1)', lw, th.lineAlpha * (1 - out) * (1 - 0.78 * smooth(finalAt - 0.2, 0.7))); }
  } else {
    // Vuelo: la cámara sigue al corredor y las demás carreras pasan alrededor
    const F = D.flight, away = smooth(buildEnd, 0.6);
    if (away < 1) {
      const l = F.len * u, me = rtAt(F.path, l);
      // Rumbo promediado, para que las esquinas no sacudan la cámara
      let hx = 0, hy = 0;
      for (let k = 1; k <= 6; k++) { const a = rtAt(F.path, l + k * 0.12), b = rtAt(F.path, l - k * 0.12); hx += a[0] - b[0]; hy += a[1] - b[1]; }
      const ang = Math.atan2(hx, -hy), ca = Math.cos(ang), sa = Math.sin(ang), Z = R * 0.95, tilt = 0.55;
      const proj = (x, y) => { // plano inclinado visto desde atrás
        const dx = x - me[0], dy = y - me[1], X = dx * ca + dy * sa, Y = dy * ca - dx * sa, w = 1 - Y * tilt;
        return w > 0.12 ? [cx + X / w * Z, cy + R * 0.12 + Y / w * Z * 0.8, w] : null;
      };
      const poly = pts => { ctx.beginPath(); let pen = false; for (const p of pts) { const q = proj(p[0], p[1]); if (!q) { pen = false; continue; } pen ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); pen = true; } };
      ctx.save();
      ctx.beginPath(); ctx.rect(0, art.y - 20, W, art.h + 40); ctx.clip();
      const zoom = 1 - away;
      for (const g of F.around) {
        const age = u - g.at;
        if (age < -0.02 || age > 0.13) continue;
        const a = clamp((age + 0.02) / 0.03) * clamp((0.13 - age) / 0.05), isNew = age < 0.012;
        poly(g.o.lite.map(p => [g.x + p[0], g.y + p[1]]));
        if (isNew) { stroke(ctx, hot, 14, 0.18 * a * zoom); stroke(ctx, hot, 5, 0.75 * a * zoom); }
        else stroke(ctx, line + '1)', 2.4, th.lineAlpha * a * zoom);
      }
      // Estela del corredor: más ancha cuanto más cerca de la cámara
      const tail = []; for (let k = 40; k >= 0; k--) if (l - k * 0.04 >= 0) tail.push(proj(...rtAt(F.path, l - k * 0.04)));
      for (const [mul, al] of [[3, 0.18], [1, 1]]) for (let i = 1; i < tail.length; i++) {
        const a = tail[i - 1], b = tail[i]; if (!a || !b) continue;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        stroke(ctx, hot, Math.min(46, 11 / b[2]) * mul, al * zoom * (0.25 + 0.75 * i / tail.length));
      }
      const q = proj(...me); ctx.globalAlpha = zoom; dot(q[0], q[1], 11); ctx.globalAlpha = 1;
      ctx.restore();
    }
    if (away) {
      ctx.globalAlpha = away * (1 - 0.4 * smooth(finalAt, 0.8));
      ctx.drawImage(pile(key, D.routes.length), 0, 0);
      ctx.globalAlpha = 1;
    }
  }
  drawLongest(finalAt, 1.6);
  ctx.restore();

  // Textos: año, mes en curso (o la carrera más larga al final) y contador
  const top = story ? 266 : 100, end = ease(finalAt + 0.2, 0.5), [, mm, dd] = head.r.date.split('-');
  text(String(s.year), M, top, 34, { w: 700, alpha: ease(0, 0.4) });
  text(tpl === 'trazos' ? `${+dd} ${MESES[+mm - 1].slice(0, 3)}` : MESES[tpl === 'meses' ? Math.min(11, Math.floor(u * 12)) : head.m],
    W - M, top, 34, { w: 600, align: 'right', alpha: ease(0, 0.4) * (1 - ease(finalAt - 0.4, 0.4)) });
  const L = D.longest.r;
  text(`Más larga: ${+L.date.slice(8)} ${MESES[+L.date.slice(5, 7) - 1].slice(0, 3)} · ${fmtKm(L.km)} km`, W - M, top, 34, { w: 700, color: hot, align: 'right', alpha: end, max: 700 });

  const yNum = story ? 1510 : 1190, done = t >= buildEnd;
  // En «meses» el contador avanza por mes; en las demás, carrera por carrera
  let cnt, km, sec;
  if (tpl === 'meses') {
    const mt = u * 12, before = D.all.filter(a => a.m < Math.floor(mt)), cur = D.all.filter(a => a.m === Math.floor(mt));
    cnt = before.length + Math.floor(cur.length * (mt % 1));
  } else cnt = Math.floor(pos);
  if (done) cnt = n;
  km = cnt ? D.all[cnt - 1].km : 0; sec = cnt ? D.all[cnt - 1].sec : 0;
  const num = done ? fmtKm(s.km) : Math.floor(km).toLocaleString('es-AR');
  ctx.font = font(190, 800);
  const px = Math.min(190, 190 * (W - M * 2 - 130) / ctx.measureText(done ? num : fmtKm(s.km)).width);
  ctx.font = font(px, 800);
  const nw = ctx.measureText(num).width;
  text(num, M - 6, yNum, px, { w: 800 });
  text('km', M + nw + 14, yNum, 60, { w: 700, color: hot, alpha: ease(buildEnd, 0.4) });
  const row = [`${cnt} ${cnt === 1 ? 'carrera' : 'carreras'}`, sec ? wrHours(sec) : '', s.pace ? fmtPace(s.pace, 1) : ''];
  text(row[0], M, yNum + 70, 32, { color: th.muted });
  text(row[1], W / 2, yNum + 70, 32, { color: th.muted, align: 'center' });
  text(row[2], W - M, yNum + 70, 32, { color: th.muted, align: 'right' });
}
