// ---------- Mi año corriendo: resumen anual en imagen o video ----------
// Usa las carreras guardadas (state.runs) y los récords. Todo se dibuja en un canvas
// en el propio dispositivo; no se envía nada a ningún lado.

const WR_THEMES = {
  oscuro: { bg: '#0b0d0f', card: '#1a1d21', text: '#f5f5f7', muted: '#9a9aa2', accent: '#2fcf85', accentRgb: '47,207,133', empty: '#24282d', lineRgb: '235,235,240', lineAlpha: 0.8, hot: '#2fcf85' },
  claro:  { bg: '#f4f4f6', card: '#ffffff', text: '#111114', muted: '#6d6d75', accent: '#12995a', accentRgb: '18,153,90', empty: '#e3e3e8', lineRgb: '40,40,46', lineAlpha: 0.7, hot: '#12995a' },
  verde:  { bg: '#0c6b40', card: '#1a7a4e', text: '#ffffff', muted: '#c4e6d5', accent: '#ffffff', accentRgb: '255,255,255', empty: '#1a7a4e', lineRgb: '225,245,235', lineAlpha: 0.7, hot: '#ffd34d' },
  naranja: { bg: '#1b1a1c', card: '#29282b', text: '#ffffff', muted: '#a3a1a6', accent: '#ff6a1f', accentRgb: '255,106,31', empty: '#312f33', lineRgb: '240,238,242', lineAlpha: 0.8, hot: '#ff5a14' },
};
const WR_SIZES = { feed: [1080, 1440], historia: [1080, 1920] };
const WR_VIDEO_S = 10;  // duración del video
const wrAnimS = () => RT_TPLS.includes(wr.tpl) ? RT_END : 4.5; // segundo en que ya está todo dibujado
const wr = { year: 0, size: 'feed', tpl: '', theme: 'naranja', stats: null, raf: 0, busy: false, video: null };

function wrStats(year) {
  const today = new Date(), isCurrent = year === today.getFullYear();
  const cut = isCurrent ? `${pad(today.getMonth() + 1)}-${pad(today.getDate())}` : '12-31';
  const runs = state.runs.filter(r => +r.date.slice(0, 4) === year);
  const sum = (list, f) => list.reduce((a, r) => a + (f(r) || 0), 0);
  const months = Array(12).fill(0), days = {};
  runs.forEach(r => {
    months[+r.date.slice(5, 7) - 1] += r.km;
    days[r.date] = (days[r.date] || 0) + r.km;
  });
  const timed = runs.filter(r => r.seconds), hr = runs.filter(r => r.hrAvg && r.seconds);
  const km = sum(runs, r => r.km), sec = sum(timed, r => r.seconds);
  // Se compara con el mismo tramo del año anterior (hasta la misma fecha)
  const prevKm = sum(state.runs.filter(r => +r.date.slice(0, 4) === year - 1 && r.date.slice(5) <= cut), r => r.km);
  const bests = allDists().map(d => {
    const t = timed.filter(r => r.km >= d.km * MATCH_MIN && r.km <= d.km * MATCH_MAX).map(r => r.seconds);
    const rec = state.records[d.id];
    if (rec && +(rec.date || '').slice(0, 4) === year) t.push(rec.seconds);
    return t.length ? { label: d.label, s: Math.min(...t) } : null;
  }).filter(Boolean).slice(-4);
  return {
    rt: rtPrepare(runs),
    year, km, n: runs.length, sec, months, days, bests, prevKm,
    pace: sec ? sec / sum(timed, r => r.km) : 0,
    longest: Math.max(0, ...runs.map(r => r.km)),
    kcal: sum(runs, r => r.kcal),
    hr: hr.length ? Math.round(sum(hr, r => r.hrAvg * r.seconds) / sum(hr, r => r.seconds)) : 0,
    activeDays: Object.keys(days).length,
    bestMonth: km ? months.indexOf(Math.max(...months)) : -1,
  };
}

function wrDraw(ctx, W, H, s, th, tpl, t) {
  const M = 80, CW = W - M * 2, story = H > 1500;
  const top = story ? 230 : 84;
  const font = (px, w = 400) => `${w} ${px}px "SamsungOne", Roboto, system-ui, "Segoe UI", sans-serif`;
  const ease = (start, dur) => { const x = Math.min(1, Math.max(0, (t - start) / dur)); return 1 - (1 - x) ** 3; };
  // Escribe un texto y lo achica si no entra en el ancho indicado
  const text = (str, x, y, px, { w = 400, color = th.text, align = 'left', max = CW, alpha = 1 } = {}) => {
    ctx.font = font(px, w);
    const m = ctx.measureText(str).width;
    if (m > max) ctx.font = font(px * max / m, w);
    ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.fillText(str, x, y);
    ctx.globalAlpha = 1;
  };
  const box = (x, y, w, h, r, color, alpha = 1) => {
    ctx.globalAlpha = alpha; ctx.fillStyle = color;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
    ctx.globalAlpha = 1;
  };
  const card = (x, y, w, h, value, label, a) => {
    const dy = (1 - a) * 30;
    box(x, y + dy, w, h, 32, th.card, a);
    text(value, x + w / 2, y + dy + h * 0.52, 46, { w: 700, align: 'center', max: w - 32, alpha: a });
    text(label, x + w / 2, y + dy + h * 0.52 + 44, 26, { color: th.muted, align: 'center', max: w - 32, alpha: a });
  };

  ctx.fillStyle = th.bg; ctx.fillRect(0, 0, W, H);

  if (RT_TPLS.includes(tpl) && s.rt.longest) {
    rtDraw(ctx, W, H, s, th, tpl, t, { font, text });
    return text('Mis Tiempos', W / 2, H - (story ? 210 : 44), 26, { w: 600, color: th.muted, align: 'center', alpha: ease(3.6, 0.6) });
  }

  // Encabezado
  const h0 = ease(0, 0.6);
  text('Mi año corriendo', M, top + 36, 42, { w: 600, alpha: h0 });
  text(String(s.year), W - M, top + 36, 42, { w: 700, color: th.accent, align: 'right', alpha: h0 });

  // Total de km (sube contando)
  const cal = tpl === 'calendario';
  const big = cal ? 170 : 230, yKm = top + (cal ? 215 : 280);
  const shown = s.km * ease(0.2, 1.8);
  const target = fmtKm(s.km);
  ctx.font = font(big, 700);
  const px = Math.min(big, big * (CW - 140) / ctx.measureText(target).width);
  ctx.font = font(px, 700);
  const numW = ctx.measureText(t >= 2 ? target : fmtKm(shown)).width;
  text(t >= 2 ? target : fmtKm(shown), M - 6, yKm, px, { w: 700, alpha: ease(0.1, 0.4) });
  text('km', M + numW + 14, yKm, 64, { w: 600, color: th.accent, alpha: ease(0.1, 0.4) });
  let sub = `${s.n} ${s.n === 1 ? 'carrera' : 'carreras'} en ${s.activeDays} ${s.activeDays === 1 ? 'día' : 'días'}`;
  if (s.prevKm > 0) {
    const diff = Math.round((s.km / s.prevKm - 1) * 100);
    sub += ` · ${diff >= 0 ? '+' : '−'}${Math.abs(diff)} % que en ${s.year - 1}`;
  }
  text(sub, M, yKm + 62, 34, { color: th.muted, alpha: ease(0.8, 0.6) });

  const g = 20;
  let y = yKm + (story ? 130 : 105);

  if (cal) {
    // Doce meses; cada cuadradito es un día y su intensidad depende de los km
    const cols = 4, gap = 32, mw = (CW - gap * (cols - 1)) / cols, cell = mw / 7;
    const rowH = 44 + cell * 6 + (story ? 56 : 16);
    for (let m = 0; m < 12; m++) {
      const x0 = M + (m % cols) * (mw + gap), y0 = y + Math.floor(m / cols) * rowH;
      const a = ease(0.6 + m * 0.18, 0.6);
      text(MESES[m].slice(0, 3), x0, y0 + 26, 28, { w: 600, color: m === s.bestMonth ? th.accent : th.muted, alpha: a });
      const first = (new Date(s.year, m, 1).getDay() + 6) % 7, nDays = new Date(s.year, m + 1, 0).getDate();
      for (let d = 1; d <= nDays; d++) {
        const p = first + d - 1, dayKm = s.days[`${s.year}-${pad(m + 1)}-${pad(d)}`] || 0;
        const color = !dayKm ? th.empty : `rgba(${th.accentRgb},${dayKm < 5 ? 0.45 : dayKm < 10 ? 0.7 : 1})`;
        box(x0 + (p % 7) * cell + 2, y0 + 44 + Math.floor(p / 7) * cell + 2, cell - 4, cell - 4, 7, color, a);
      }
    }
    y += rowH * 3 + (story ? 0 : 4);
    // Referencia de colores
    const la = ease(2.8, 0.6);
    let lx = M;
    [['menos de 5 km', 0.45], ['5 a 10 km', 0.7], ['10 km o más', 1]].forEach(([label, op]) => {
      box(lx, y, 24, 24, 7, `rgba(${th.accentRgb},${op})`, la);
      text(label, lx + 36, y + 21, 26, { color: th.muted, alpha: la });
      ctx.font = font(26);
      lx += 36 + ctx.measureText(label).width + 40;
    });
    y += story ? 80 : 54;
    const w3 = (CW - g * 2) / 3, ch = story ? 160 : 136;
    [[s.pace ? fmtPace(s.pace, 1) : '—', 'Ritmo promedio'], [`${fmtKm(s.longest)} km`, 'Carrera más larga'], [s.sec ? wrHours(s.sec) : '—', 'Tiempo corriendo']]
      .forEach(([v, l], i) => card(M + i * (w3 + g), y, w3, ch, v, l, ease(3 + i * 0.2, 0.6)));
    y += ch;
  } else {
    // Km por mes
    const bh = story ? 330 : 290, slot = CW / 12, max = Math.max(...s.months, 1);
    s.months.forEach((km, i) => {
      const a = ease(1 + i * 0.09, 0.8), cx = M + slot * i + slot / 2, best = i === s.bestMonth;
      const h = km ? Math.max(8, km / max * (bh - 44)) * a : 4;
      box(cx - 22, y + bh - h, 44, h, km ? [10, 10, 0, 0] : 2, km ? `rgba(${th.accentRgb},${best ? 1 : 0.5})` : th.empty);
      if (best) text(fmtKm(km), cx, y + bh - h - 14, 28, { w: 700, align: 'center', alpha: a, max: slot * 1.8 });
      text(MESES[i][0], cx, y + bh + 38, 26, { w: best ? 700 : 400, color: best ? th.accent : th.muted, align: 'center' });
    });
    y += bh + (story ? 90 : 68);
    // Datos del año
    const w3 = (CW - g * 2) / 3, ch = story ? 170 : 138;
    [[s.sec ? wrHours(s.sec) : '—', 'Tiempo corriendo'], [s.pace ? fmtPace(s.pace, 1) : '—', 'Ritmo promedio'],
     [`${fmtKm(s.longest)} km`, 'Carrera más larga'], [s.bestMonth >= 0 ? MESES[s.bestMonth] : '—', 'Mejor mes'],
     [s.hr ? `${s.hr} lpm` : '—', 'Pulso promedio'], [s.kcal ? Math.round(s.kcal).toLocaleString('es-AR') : '—', 'Calorías']]
      .forEach(([v, l], i) => card(M + (i % 3) * (w3 + g), y + Math.floor(i / 3) * (ch + g), w3, ch, v, l, ease(2 + i * 0.15, 0.6)));
    y += ch * 2 + g + (story ? 76 : 58);
    // Mejores tiempos del año
    if (s.bests.length) {
      const a = ease(3.1, 0.6), bw = CW / s.bests.length;
      text('Mejores tiempos del año', M, y, 30, { w: 600, color: th.muted, alpha: a });
      s.bests.forEach((b, i) => {
        const a2 = ease(3.3 + i * 0.15, 0.6);
        text(fmtTime(b.s), M + bw * i, y + 68, 52, { w: 700, max: bw - 20, alpha: a2 });
        text(b.label, M + bw * i, y + 106, 28, { color: th.accent, max: bw - 20, alpha: a2 });
      });
    }
  }
  text('Mis Tiempos', W / 2, H - (story ? 210 : 44), 26, { w: 600, color: th.muted, align: 'center', alpha: ease(3.6, 0.6) });
}
function wrHours(sec) {
  const h = Math.floor(sec / 3600), m = Math.round(sec % 3600 / 60);
  return m === 60 ? `${h + 1} h` : h ? `${h} h ${m} min` : `${m} min`;
}

// ---------- Vista previa ----------
const wrCanvas = $('wrCanvas'), wrCtx = wrCanvas.getContext('2d');
const wrPaint = t => wrDraw(wrCtx, wrCanvas.width, wrCanvas.height, wr.stats, WR_THEMES[wr.theme], wr.tpl, t);
function wrPlay() {
  cancelAnimationFrame(wr.raf);
  if (wr.busy) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return wrPaint(WR_VIDEO_S);
  const t0 = performance.now();
  const step = now => {
    const t = Math.max(0, (now - t0) / 1000);
    wrPaint(t);
    if (t < wrAnimS() && $('wrDlg').open) wr.raf = requestAnimationFrame(step);
  };
  wr.raf = requestAnimationFrame(step);
}
function wrRefresh() {
  wr.video = null; $('wrShareVideo').classList.add('hidden');
  wr.stats = wrStats(wr.year);
  [wrCanvas.width, wrCanvas.height] = WR_SIZES[wr.size];
  const withGps = wr.stats.rt.routes.length, need = RT_TPLS.includes(wr.tpl) && !withGps;
  $('wrNeed').classList.toggle('hidden', !need);
  $('wrNeedText').textContent = `Esta animación dibuja tus recorridos GPS y en ${wr.year} todavía no hay ninguno guardado. Importá tu archivo de Google Fit o de Samsung Health: se agregan a tus carreras sin duplicarlas. Mientras tanto ves el Resumen.`;
  document.querySelectorAll('#wrDlg [data-wr]').forEach(b => {
    const on = wr[b.dataset.wr] === b.dataset.v;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
  });
  wrCanvas.setAttribute('aria-label', `Resumen ${wr.year}: ${fmtKm(wr.stats.km)} km en ${wr.stats.n} carreras`);
  wrPlay();
}
$('wrOpen').addEventListener('click', () => {
  const years = [...new Set(state.runs.map(r => +r.date.slice(0, 4)))].sort((a, b) => b - a);
  if (!years.length) return toast('Primero agregá o importá carreras');
  if (!years.includes(wr.year)) wr.year = years[0];
  if (!wr.tpl) wr.tpl = state.runs.some(r => r.route) ? 'meses' : 'resumen';
  $('wrYear').innerHTML = years.map(y => `<option ${y === wr.year ? 'selected' : ''}>${y}</option>`).join('');
  $('wrDlg').showModal();
  wrRefresh();
});
$('wrYear').addEventListener('change', e => { wr.year = +e.target.value; wrRefresh(); });
$('wrDlg').addEventListener('click', e => {
  const b = e.target.closest('[data-wr]');
  if (b) { wr[b.dataset.wr] = b.dataset.v; wrRefresh(); }
});
wrCanvas.addEventListener('click', wrPlay);
$('wrNeedBtn').addEventListener('click', () => { $('wrDlg').close(); $('shDlg').showModal(); });
$('wrNeedGf').addEventListener('click', () => { $('wrDlg').close(); $('gfDlg').showModal(); });

// ---------- Guardar y compartir ----------
const wrName = ext => `mi-anio-corriendo-${wr.year}.${ext}`;
function wrDownload(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function wrShare(file) {
  if (!navigator.canShare?.({ files: [file] })) { wrDownload(file); return toast('Guardado en Descargas'); }
  try { await navigator.share({ files: [file] }); }
  catch (err) { if (err.name !== 'AbortError') { wrDownload(file); toast('Guardado en Descargas'); } }
}
function wrImage() {
  cancelAnimationFrame(wr.raf);
  wrPaint(WR_VIDEO_S);
  return new Promise((ok, fail) => wrCanvas.toBlob(b =>
    b ? ok(new File([b], wrName('png'), { type: 'image/png' })) : fail(new Error('imagen')), 'image/png'));
}
$('wrSave').addEventListener('click', async () => {
  try { wrDownload(await wrImage()); toast('Imagen guardada en Descargas'); } catch { toast('No se pudo crear la imagen'); }
});
$('wrShare').addEventListener('click', async () => {
  try { await wrShare(await wrImage()); } catch { toast('No se pudo crear la imagen'); }
});
$('wrShareVideo').addEventListener('click', () => { if (wr.video) wrShare(wr.video); });

// Graba la animación del canvas. Hay que dejar la app abierta mientras graba.
function wrRecord(onProgress) {
  const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
    .find(m => window.MediaRecorder?.isTypeSupported(m));
  if (!type || !wrCanvas.captureStream) return Promise.reject(new Error('soporte'));
  return new Promise((ok, fail) => {
    wrPaint(0);
    const stream = wrCanvas.captureStream(30), chunks = [];
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
    let error = null, raf = 0;
    const finish = err => { error = error || err; cancelAnimationFrame(raf); if (rec.state !== 'inactive') rec.stop(); };
    const onHide = () => { if (document.hidden) finish(new Error('oculta')); };
    const onClose = () => finish(new Error('cancelado'));
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onerror = () => finish(new Error('grabacion'));
    rec.onstop = () => {
      stream.getTracks().forEach(tr => tr.stop());
      document.removeEventListener('visibilitychange', onHide);
      $('wrDlg').removeEventListener('close', onClose);
      if (error || !chunks.length) return fail(error || new Error('grabacion'));
      const mime = type.split(';')[0];
      ok(new File(chunks, wrName(mime === 'video/mp4' ? 'mp4' : 'webm'), { type: mime }));
    };
    document.addEventListener('visibilitychange', onHide);
    $('wrDlg').addEventListener('close', onClose);
    rec.start(500);
    const t0 = performance.now();
    const step = now => {
      const t = Math.max(0, (now - t0) / 1000);
      wrPaint(t); onProgress(Math.min(99, Math.floor(t / WR_VIDEO_S * 100)));
      if (t < WR_VIDEO_S) raf = requestAnimationFrame(step); else finish();
    };
    raf = requestAnimationFrame(step);
  });
}
$('wrVideo').addEventListener('click', async () => {
  if (wr.busy) return;
  cancelAnimationFrame(wr.raf);
  wr.busy = true;
  const controls = $('wrDlg').querySelectorAll('.wr-ctl button, .wr-ctl select');
  controls.forEach(c => c.disabled = true);
  try {
    wr.video = await wrRecord(p => { $('wrVideo').textContent = `Grabando… ${p}%`; });
    wrDownload(wr.video);
    $('wrShareVideo').classList.remove('hidden');
    toast('Video guardado en Descargas');
  } catch (err) {
    if (err.message !== 'cancelado') toast({ soporte: 'Tu navegador no permite grabar video', oculta: 'Dejá la app abierta mientras graba' }[err.message] || 'No se pudo grabar el video');
  } finally {
    wr.busy = false;
    controls.forEach(c => c.disabled = false);
    $('wrVideo').textContent = 'Guardar video';
  }
});
