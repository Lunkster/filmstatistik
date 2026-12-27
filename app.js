// Filmstatistik – vilka regissörer, skådespelare, genrer, bolag och länder jag gillar.
// Data: schemat film i Supabase (vyerna v_*, s_person). Se Obsidian: Film och serier - Datamodell.
import { api, allaRader, rpc, glomCache, login, logout, inloggad, esc, fmt, tecken, enc } from './lib.js';
import { saknarAdress, loginFel } from './reserv.js';
import { lasZip } from './zip.js';
import { renderNyheter } from './nyheter.js';
import { renderFilm } from './filmsida.js';
import { renderOnskelista } from './onskelista.js';
import { renderLaggTill, tagEmotDelning } from './laggtill.js';
import { renderTips } from './tips.js';
import { renderSok } from './sok.js';

const VERSION = '0.11.2';
const app = document.getElementById('app');
const tipsEl = document.getElementById('tips');
const ROLLER = [
  ['regi', 'Regi'], ['skådespelare', 'Skådespelare'], ['manus', 'Manus'], ['förlaga', 'Förlaga'],
  ['producent', 'Producent'], ['exekutiv producent', 'Exekutiv producent'], ['foto', 'Foto'], ['musik', 'Musik'], ['klipp', 'Klipp'],
];
const tmdbUrl = (typ, id) => `https://www.themoviedb.org/${typ === 'serie' ? 'tv' : 'movie'}/${id}`;
// Länk till filmsidan i appen; saknas film_id går länken till TMDB
const filmLank = (f) => (f.film_id ? `<a href="#/film/${f.film_id}">${esc(f.titel)}</a>` : f.tmdb_id ? `<a href="${tmdbUrl(f.typ, f.tmdb_id)}" target="_blank" rel="noopener">${esc(f.titel)}</a>` : esc(f.titel));

// ---------- vems betyg ----------
let vem = (() => { try { return localStorage.getItem('filmstatistik-vem') || 'Henrik'; } catch { return 'Henrik'; } })();
const vemSel = document.getElementById('vem');
vemSel.addEventListener('change', () => { vem = vemSel.value; try { localStorage.setItem('filmstatistik-vem', vem); } catch { /* */ } visa(); });
async function laddaAnvandare() {
  const a = await api('anvandare?select=namn&order=id');
  const namn = [...a.map((x) => x.namn), ...(a.length > 1 ? [ALLA] : [])];
  vemSel.innerHTML = namn.map((n) => `<option${n === vem ? ' selected' : ''}>${esc(n)}</option>`).join('');
  anvandarNamn = a.map((x) => x.namn);
  if (!namn.includes(vem)) { vem = namn[0]; vemSel.value = vem; }
  document.querySelector('.vem').hidden = a.length < 2;
}
const V = () => `anvandare=eq.${enc(vem)}`;
const ALLA = 'Alla';
let anvandarNamn = [];
const vems = () => (vem === ALLA ? 'Era gemensamma betyg (snittet av de av er som sett filmen)' : `${esc(vem)}s betyg`);

// ---------- hjälp ----------
function stjarnor(b) {
  if (b == null) return '–';
  const hel = Math.floor(b), halv = b - hel >= 0.5;
  return `<span class="stjarnor" title="${fmt(b, 1)}">${'★'.repeat(hel)}${halv ? '½' : ''}</span>`;
}
// liten stapel för skillnad mot mitt snitt: blå = bättre, röd = sämre
function diffStapel(d, max = 1) {
  if (d == null) return '–';
  const w = Math.min(60, Math.round((Math.abs(d) / max) * 60));
  const farg = d >= 0 ? 'var(--pos)' : 'var(--neg)';
  return `<span class="diff">${tecken(d)} <span class="stapel${d < 0 ? ' neg' : ''}" style="width:${w}px;background:${farg}"></span></span>`;
}
function tips(e, html) {
  if (!html) { tipsEl.hidden = true; return; }
  tipsEl.innerHTML = html; tipsEl.hidden = false;
  const x = Math.min(e.clientX + 14, innerWidth - tipsEl.offsetWidth - 8);
  const y = Math.min(e.clientY + 14, innerHeight - tipsEl.offsetHeight - 8);
  tipsEl.style.left = `${x}px`; tipsEl.style.top = `${y}px`;
}
function kopplaTips(rot) {
  rot.querySelectorAll('[data-tips]').forEach((el) => {
    el.addEventListener('mousemove', (e) => tips(e, el.dataset.tips));
    el.addEventListener('mouseleave', () => tips(null, null));
  });
}
const params = () => new URLSearchParams(location.hash.split('?')[1] || '');
function satt(nyckel, varde) {
  const p = params(); if (varde === '' || varde == null) p.delete(nyckel); else p.set(nyckel, varde);
  const bas = location.hash.split('?')[0] || '#/';
  history.replaceState(null, '', `${bas}${p.toString() ? `?${p}` : ''}`);
}

// Stapeldiagram (en serie): [{etikett, varde, tips}]
function stapelDiagram(data, { hojd = 180, format = (v) => fmt(v) } = {}) {
  const W = 640, H = hojd, ml = 36, mb = 26, mt = 14;
  const max = Math.max(1, ...data.map((d) => d.varde));
  const steg = niceSteg(max);
  const top = Math.ceil(max / steg) * steg;
  const bw = (W - ml) / data.length;
  const y = (v) => mt + (H - mt - mb) * (1 - v / top);
  let s = `<svg class="diagram" viewBox="0 0 ${W} ${H}" role="img">`;
  for (let v = 0; v <= top; v += steg) s += `<line class="grid" x1="${ml}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${ml - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  data.forEach((d, i) => {
    const x = ml + i * bw + 2, w = Math.max(2, bw - 4), yy = y(d.varde), h = Math.max(0, y(0) - yy);
    const r = Math.min(4, w / 2, h);
    s += `<path d="M${x},${y(0)} V${yy + r} q0,-${r} ${r},-${r} H${x + w - r} q${r},0 ${r},${r} V${y(0)} Z" fill="var(--serie)"/>`;
    s += `<rect x="${ml + i * bw}" y="${mt}" width="${bw}" height="${H - mt - mb}" fill="transparent" data-tips="${esc(d.tips ?? `<b>${esc(d.etikett)}</b><br>${format(d.varde)}`)}"/>`;
    s += `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${esc(d.etikett)}</text>`;
  });
  return `${s}<line class="axel" x1="${ml}" x2="${W}" y1="${y(0)}" y2="${y(0)}"/></svg>`;
}
function niceSteg(max) { const r = max / 4, p = 10 ** Math.floor(Math.log10(r)); return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= r); }

// Liggande staplar för skillnad mot mitt snitt (diverging, nolla i mitten)
function diffDiagram(rader) {
  const W = 640, rad = 22, ml = 170, H = rader.length * rad + 24;
  const max = Math.max(0.5, ...rader.map((r) => Math.abs(r.diff)));
  const mid = ml + (W - ml) / 2, sk = (W - ml) / 2 / max;
  let s = `<svg class="diagram" viewBox="0 0 ${W} ${H}" role="img">`;
  rader.forEach((r, i) => {
    const yy = i * rad + 4, w = Math.abs(r.diff) * sk, x = r.diff >= 0 ? mid : mid - w;
    s += `<text x="${ml - 8}" y="${yy + 14}" text-anchor="end">${esc(r.namn)}</text>`;
    s += `<rect x="${x}" y="${yy + 3}" width="${Math.max(1, w)}" height="${rad - 8}" rx="4" fill="${r.diff >= 0 ? 'var(--pos)' : 'var(--neg)'}"/>`;
    s += `<rect x="0" y="${yy}" width="${W}" height="${rad}" fill="transparent" data-tips="${esc(r.tips)}"/>`;
  });
  s += `<line class="axel" x1="${mid}" x2="${mid}" y1="0" y2="${H - 20}"/>`;
  s += `<text x="${mid - 6}" y="${H - 4}" text-anchor="end">← sämre än mitt snitt</text><text x="${mid + 6}" y="${H - 4}">bättre →</text>`;
  return `${s}</svg>`;
}

// Sorterbar tabell: kolumner [{nyckel, rubrik, num, html(rad)}]
function tabell(rader, kol, { sort, upp = false, klick } = {}) {
  const id = `t${Math.random().toString(36).slice(2, 8)}`;
  let s = sort, u = upp;
  const rita = () => {
    const r = [...rader];
    if (s) r.sort((a, b) => { const x = a[s], y = b[s]; const c = (x ?? -Infinity) < (y ?? -Infinity) ? -1 : (x ?? -Infinity) > (y ?? -Infinity) ? 1 : 0; return u ? c : -c; });
    return `<thead><tr>${kol.map((k) => `<th class="${k.num ? 'num' : ''}${k.nyckel === s ? ` sorterad${u ? ' upp' : ''}` : ''}" ${k.nyckel ? `data-sort="${k.nyckel}"` : ''}>${k.rubrik}</th>`).join('')}</tr></thead>
      <tbody>${r.map((rad, i) => `<tr data-i="${rader.indexOf(rad)}"${klick ? ' class="klickbar"' : ''}>${kol.map((k) => `<td class="${k.num ? 'num' : ''}">${k.html ? k.html(rad) : esc(rad[k.nyckel])}</td>`).join('')}</tr>`).join('')}</tbody>`;
  };
  setTimeout(() => {
    const t = document.getElementById(id); if (!t) return;
    t.addEventListener('click', async (e) => {
      const th = e.target.closest('th[data-sort]');
      if (th) { const n = th.dataset.sort; if (n === s) u = !u; else { s = n; u = false; } t.innerHTML = rita(); return; }
      const tr = e.target.closest('tr[data-i]');
      if (tr && klick && !e.target.closest('a')) {
        const nasta = tr.nextElementSibling;
        if (nasta?.classList.contains('detalj')) { nasta.remove(); return; }
        const d = document.createElement('tr'); d.className = 'detalj';
        d.innerHTML = `<td colspan="${kol.length}"><span class="muted">Laddar …</span></td>`;
        tr.after(d);
        try { d.firstElementChild.innerHTML = await klick(rader[tr.dataset.i]); } catch (err) { d.firstElementChild.innerHTML = `<span class="fel">${esc(err.message)}</span>`; }
      }
    });
  });
  return `<div class="tabell-wrap"><table id="${id}">${rita()}</table></div>`;
}
const filmlista = (filmer) => filmer.length ? `<ul class="lista-filmer">${filmer.map((f) => `<li>${stjarnor(f.betyg)} ${filmLank(f)} <span class="muted">${f.ar ?? ''}${f.karaktar ? ` · ${esc(f.karaktar)}` : ''}</span></li>`).join('')}</ul>` : '<span class="muted">Inga filmer.</span>';

// ---------- sidor ----------
async function oversikt() {
  const [filmer, regi, skad, snitt] = await Promise.all([
    allaRader(`v_film?${V()}&select=film_id,betyg,ar,datum,tmdb_betyg_5&order=film_id`),
    api(`s_person?${V()}&roll=eq.regi&antal_filmer=gte.3&order=justerat_betyg.desc&limit=8&select=namn,antal_filmer,snittbetyg,justerat_betyg,person_tmdb_id`),
    api(`s_person?${V()}&roll=eq.${enc('skådespelare')}&viktat_antal=gte.3&order=justerat_betyg.desc&limit=8&select=namn,antal_filmer,viktat_snitt,justerat_betyg,person_tmdb_id`),
    api(`v_snitt?select=anvandare_id,snitt,antal`),
  ]);
  const n = filmer.length;
  const medel = n ? filmer.reduce((a, f) => a + Number(f.betyg), 0) / n : null;
  const fordelning = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((b) => ({ etikett: fmt(b, b % 1 ? 1 : 0), varde: filmer.filter((f) => Math.round(Number(f.betyg) * 2) / 2 === b).length }))
    .filter((d, i, a) => d.varde > 0 || (i > 0 && i < a.length - 1));
  const dec = new Map();
  filmer.forEach((f) => { if (!f.ar) return; const k = Math.floor(f.ar / 10) * 10; const d = dec.get(k) ?? { n: 0, s: 0, t: 0, tn: 0 }; d.n++; d.s += Number(f.betyg); if (f.tmdb_betyg_5 != null) { d.t += Number(f.tmdb_betyg_5); d.tn++; } dec.set(k, d); });
  const decData = [...dec.entries()].sort((a, b) => a[0] - b[0]).map(([k, d]) => ({ etikett: `${k}`, varde: d.n,
    tips: `<b>${k}-talet</b><br>${fmt(d.n)} filmer<br>Mitt snitt ${fmt(d.s / d.n, 2)}<br>TMDB-snitt ${d.tn ? fmt(d.t / d.tn, 2) : '–'}` }));
  const forsta = filmer.map((f) => f.datum).filter(Boolean).sort()[0];
  const topp = (rader, falt, roll) => `<ol class="topp">${rader.map((r) => `<li><a href="https://www.themoviedb.org/person/${r.person_tmdb_id}" target="_blank" rel="noopener">${esc(r.namn)}</a> <button class="lank" data-pid="${r.person_tmdb_id}" data-roll="${esc(roll)}" aria-expanded="false">${fmt(r.antal_filmer)} filmer</button> <span class="muted">snitt ${fmt(r[falt], 2)}</span></li>`).join('')}</ol>`;
  app.innerHTML = `
    <h1>Översikt</h1><p class="muted">${vems()}. Betygen kommer från Letterboxd; datumen från Filmtipset.</p>
    <div class="tiles">
      <div class="tile"><div class="v">${fmt(n)}</div><div class="k">filmer och serier</div></div>
      <div class="tile"><div class="v">${fmt(medel, 2)}</div><div class="k">snittbetyg</div></div>
      <div class="tile"><div class="v">${fmt(filmer.filter((f) => Number(f.betyg) >= 5).length)}</div><div class="k">femmor</div></div>
      <div class="tile"><div class="v">${fmt(filmer.filter((f) => Number(f.betyg) <= 1).length)}</div><div class="k">ettor eller lägre</div></div>
      <div class="tile"><div class="v liten">${forsta ?? '–'}</div><div class="k">första betyget</div></div>
    </div>
    <div class="rutnat">
      <div class="kort"><h2>Betygsfördelning</h2>${stapelDiagram(fordelning, { format: (v) => `${fmt(v)} filmer` })}</div>
      <div class="kort"><h2>Filmer per decennium</h2>${stapelDiagram(decData)}</div>
    </div>
    <div class="rutnat" style="margin-top:1rem">
      <div class="kort"><h2>Regissörer ${vem === ALLA ? 'vi' : 'jag'} gillar mest</h2>${topp(regi, 'snittbetyg', 'regi')}<a href="#/personer?roll=regi">Alla regissörer →</a></div>
      <div class="kort"><h2>Skådespelare ${vem === ALLA ? 'vi' : 'jag'} gillar mest</h2>${topp(skad, 'viktat_snitt', 'skådespelare')}<a href="#/personer?roll=sk%C3%A5despelare">Alla skådespelare →</a></div>
    </div>
    <p class="muted">Topplistorna använder <b>justerat betyg</b>: som om man också sett tre filmer med sitt eget snittbetyg${snitt.length ? '' : ''}, så att en enda femma inte hamnar överst. Skådespelare viktas efter rollens storlek (1 för de tre första i rollistan, 0,5 för plats 4–10, 0,2 därefter).</p>`;
  kopplaTips(app);
  app.querySelectorAll('ol.topp button[data-pid]').forEach((b) => b.addEventListener('click', async () => {
    const li = b.closest('li'), oppen = li.querySelector('.topp-filmer');
    if (oppen) { oppen.remove(); b.setAttribute('aria-expanded', 'false'); return; }
    const d = document.createElement('div'); d.className = 'topp-filmer'; d.innerHTML = '<span class="muted">Laddar …</span>';
    li.append(d); b.setAttribute('aria-expanded', 'true');
    try { d.innerHTML = await personFilmer(b.dataset.pid, b.dataset.roll); } catch (err) { d.innerHTML = `<span class="fel">${esc(err.message)}</span>`; }
  }));
}

// Filmerna en person är med i (i en viss roll), med betyg för den valda användaren
async function personFilmer(pid, roll) {
  const fp = await api(`film_person?person_id=eq.${pid}&roll=eq.${enc(roll)}&select=film_id,karaktar,ordning`);
  if (!fp.length) return '<span class="muted">Inga filmer.</span>';
  const f = await api(`v_film?${V()}&film_id=in.(${fp.map((x) => x.film_id).join(',')})&select=film_id,titel,ar,betyg,typ,tmdb_id&order=betyg.desc,ar.asc`);
  const kar = new Map(fp.map((x) => [x.film_id, x.karaktar]));
  return filmlista(f.map((x) => ({ ...x, karaktar: kar.get(x.film_id) })));
}

async function personer() {
  const p = params();
  const roll = p.get('roll') || 'regi', min = Number(p.get('min') || 3), ordn = p.get('ordning') || 'bast', sok = p.get('sok') || '';
  const skad = roll === 'skådespelare';
  const filter = `${V()}&roll=eq.${enc(roll)}&${skad ? 'viktat_antal' : 'antal_filmer'}=gte.${min}${sok ? `&namn=ilike.*${enc(sok)}*` : ''}`;
  const rader = await api(`s_person?${filter}&order=justerat_betyg.${ordn === 'bast' ? 'desc' : 'asc'}&limit=100&select=namn,person_tmdb_id,antal_filmer,viktat_antal,snittbetyg,viktat_snitt,justerat_betyg,diff_mot_ditt_snitt`);
  app.innerHTML = `
    <h1>Personer</h1>
    <div class="filter">
      <label>Roll <select id="f-roll">${ROLLER.map(([v, t]) => `<option value="${v}"${v === roll ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Minst <input id="f-min" type="number" min="1" max="50" value="${min}" style="width:4.5em"> ${skad ? 'viktade filmer' : 'filmer'}</label>
      <span class="knappar"><button data-o="bast" class="${ordn === 'bast' ? 'aktiv' : ''}">Bäst</button><button data-o="samst" class="${ordn === 'samst' ? 'aktiv' : ''}">Sämst</button></span>
      <label>Sök <input id="f-sok" type="search" value="${esc(sok)}" placeholder="namn"></label>
    </div>
    ${rader.length ? tabell(rader, [
      { rubrik: '#', html: (r) => `<span class="muted">${rader.indexOf(r) + 1}</span>` },
      { nyckel: 'namn', rubrik: 'Namn', html: (r) => `<a href="https://www.themoviedb.org/person/${r.person_tmdb_id}" target="_blank" rel="noopener">${esc(r.namn)}</a>` },
      { nyckel: 'antal_filmer', rubrik: 'Filmer', num: true, html: (r) => fmt(r.antal_filmer) },
      ...(skad ? [{ nyckel: 'viktat_antal', rubrik: 'Viktat', num: true, html: (r) => fmt(r.viktat_antal, 1) }] : []),
      { nyckel: skad ? 'viktat_snitt' : 'snittbetyg', rubrik: skad ? 'Viktat snitt' : 'Snitt', num: true, html: (r) => fmt(skad ? r.viktat_snitt : r.snittbetyg, 2) },
      { nyckel: 'justerat_betyg', rubrik: 'Justerat', num: true, html: (r) => fmt(r.justerat_betyg, 2) },
      { nyckel: 'diff_mot_ditt_snitt', rubrik: 'Mot mitt snitt', html: (r) => diffStapel(r.diff_mot_ditt_snitt) },
    ], { klick: (r) => personFilmer(r.person_tmdb_id, roll) }) : '<p class="muted">Inga personer med de inställningarna.</p>'}
    <p class="muted">Klicka på en rad för att se filmerna. Visar högst 100.</p>`;
  const ga = () => visa();
  document.getElementById('f-roll').onchange = (e) => { satt('roll', e.target.value); satt('min', e.target.value === 'skådespelare' ? 3 : 3); ga(); };
  document.getElementById('f-min').onchange = (e) => { satt('min', e.target.value); ga(); };
  let t; document.getElementById('f-sok').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { satt('sok', e.target.value.trim()); ga(); }, 350); };
  app.querySelectorAll('.knappar button').forEach((b) => { b.onclick = () => { satt('ordning', b.dataset.o); ga(); }; });
}

async function genrer() {
  const rader = await api(`v_genre?${V()}&order=diff_mot_ditt_snitt.desc&select=genre,antal,snittbetyg,diff_mot_ditt_snitt`);
  app.innerHTML = `
    <h1>Genrer</h1><p class="muted">En film kan ha flera genrer. Skillnaden är justerad som topplistorna, så små genrer dras mot mitt snitt.</p>
    <div class="kort">${diffDiagram(rader.filter((r) => r.antal >= 3).map((r) => ({ namn: r.genre, diff: Number(r.diff_mot_ditt_snitt), tips: `<b>${esc(r.genre)}</b><br>${fmt(r.antal)} filmer<br>Snitt ${fmt(r.snittbetyg, 2)}<br>Mot mitt snitt ${tecken(r.diff_mot_ditt_snitt)}` })))}</div>
    <h2>Tabell</h2>
    ${tabell(rader, [
      { nyckel: 'genre', rubrik: 'Genre' },
      { nyckel: 'antal', rubrik: 'Filmer', num: true, html: (r) => fmt(r.antal) },
      { nyckel: 'snittbetyg', rubrik: 'Snitt', num: true, html: (r) => fmt(r.snittbetyg, 2) },
      { nyckel: 'diff_mot_ditt_snitt', rubrik: 'Mot mitt snitt', html: (r) => diffStapel(r.diff_mot_ditt_snitt) },
    ], { sort: 'diff_mot_ditt_snitt', klick: (r) => filmerFor('film_genre', 'genre_id', 'genre', r.genre) })}`;
  kopplaTips(app);
}

async function filmerFor(koppling, faltId, tabellNamn, namn) {
  const g = await api(`${tabellNamn}?namn=eq.${enc(namn)}&select=tmdb_id`);
  if (!g.length) return '<span class="muted">Inga filmer.</span>';
  const kopp = await allaRader(`${koppling}?${faltId}=in.(${g.map((x) => x.tmdb_id).join(',')})&select=film_id&order=film_id`);
  const ids = [...new Set(kopp.map((x) => x.film_id))];
  const ut = [];
  for (let i = 0; i < ids.length; i += 150) ut.push(...await api(`v_film?${V()}&film_id=in.(${ids.slice(i, i + 150).join(',')})&select=film_id,titel,ar,betyg,typ,tmdb_id&order=betyg.desc,ar.asc`));
  ut.sort((a, b) => b.betyg - a.betyg || (a.ar ?? 0) - (b.ar ?? 0));
  return filmlista(ut);
}

async function filmerForLand(iso) {
  const kopp = await allaRader(`v_film_land?land=eq.${enc(iso)}&select=film_id&order=film_id`);
  const ids = [...new Set(kopp.map((x) => x.film_id))];
  const ut = [];
  for (let i = 0; i < ids.length; i += 150) ut.push(...await api(`v_film?${V()}&film_id=in.(${ids.slice(i, i + 150).join(',')})&select=film_id,titel,ar,betyg,typ,tmdb_id&order=betyg.desc,ar.asc`));
  ut.sort((a, b) => b.betyg - a.betyg || (a.ar ?? 0) - (b.ar ?? 0));
  return filmlista(ut);
}

async function bolag() {
  const p = params(); const min = Number(p.get('min') || 5), sok = p.get('sok') || '';
  const rader = await api(`v_bolag?${V()}&antal=gte.${min}${sok ? `&bolag=ilike.*${enc(sok)}*` : ''}&order=diff_mot_ditt_snitt.desc&limit=300&select=bolag,land,antal,snittbetyg,diff_mot_ditt_snitt`);
  app.innerHTML = `
    <h1>Bolag</h1><p class="muted">Produktionsbolag (och tv-kanaler för serier).</p>
    <div class="filter">
      <label>Minst <input id="f-min" type="number" min="1" max="50" value="${min}" style="width:4.5em"> filmer</label>
      <label>Sök <input id="f-sok" type="search" value="${esc(sok)}" placeholder="bolag"></label>
    </div>
    ${tabell(rader, [
      { nyckel: 'bolag', rubrik: 'Bolag' },
      { nyckel: 'land', rubrik: 'Land', html: (r) => esc(r.land ?? '') },
      { nyckel: 'antal', rubrik: 'Filmer', num: true, html: (r) => fmt(r.antal) },
      { nyckel: 'snittbetyg', rubrik: 'Snitt', num: true, html: (r) => fmt(r.snittbetyg, 2) },
      { nyckel: 'diff_mot_ditt_snitt', rubrik: 'Mot mitt snitt', html: (r) => diffStapel(r.diff_mot_ditt_snitt) },
    ], { sort: 'diff_mot_ditt_snitt', klick: (r) => filmerFor('film_bolag', 'bolag_id', 'bolag', r.bolag) })}`;
  document.getElementById('f-min').onchange = (e) => { satt('min', e.target.value); visa(); };
  let t; document.getElementById('f-sok').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { satt('sok', e.target.value.trim()); visa(); }, 350); };
}

let kartData = null;
// historiska landskoder i TMDB
const HISTORISKA = { SU: 'Sovjetunionen', YU: 'Jugoslavien', AN: 'Nederländska Antillerna', CS: 'Tjeckoslovakien', DD: 'Östtyskland', XC: 'Tjeckoslovakien', XG: 'Östtyskland' };
const ANTAL_STEG = [[1, '#104281'], [2, '#1c5cab'], [4, '#2a78d6'], [11, '#5598e7'], [31, '#86b6ef'], [101, '#b7d3f6']];
const DIFF_STEG = [[-Infinity, '#e66767'], [-0.5, '#b55553'], [-0.2, '#7d4542'], [-0.07, '#383835'], [0.07, '#24497a'], [0.2, '#2d65ab'], [0.5, '#3987e5']];
const steg = (lista, v) => lista.reduce((farg, [grans, f]) => (v >= grans ? f : farg), lista[0][1]);

async function lander() {
  const p = params(); const lage = p.get('visa') || 'antal';
  if (!kartData) kartData = await fetch(`karta.json?v=${VERSION}`).then((r) => r.json());
  const rader = await api(`v_land?${V()}&order=antal.desc&select=land,antal,snittbetyg,maxbetyg,minbetyg,diff_mot_ditt_snitt`);
  const per = new Map(rader.map((r) => [r.land, r]));
  const namn = new Map(kartData.lander.map((l) => [l.iso, l.namn]));
  const landNamn = (iso) => namn.get(iso) ?? HISTORISKA[iso] ?? iso;
  const tipsFor = (iso) => { const r = per.get(iso); return r ? `<b>${esc(landNamn(iso))}</b><br>${fmt(r.antal)} filmer<br>Snitt ${fmt(r.snittbetyg, 2)} · max ${fmt(r.maxbetyg, 1)} · min ${fmt(r.minbetyg, 1)}<br>Mot mitt snitt ${tecken(r.diff_mot_ditt_snitt)}` : `<b>${esc(landNamn(iso))}</b><br>inga filmer`; };
  const fargFor = (iso) => { const r = per.get(iso); if (!r) return '#2a2724'; return lage === 'antal' ? steg(ANTAL_STEG, r.antal) : steg(DIFF_STEG, Number(r.diff_mot_ditt_snitt)); };
  const karta = `<svg class="diagram karta" viewBox="0 0 ${kartData.w} ${kartData.h}" role="img" aria-label="Världskarta">${kartData.lander.map((l) => `<path d="${l.d}" fill="${fargFor(l.iso)}" data-tips="${esc(tipsFor(l.iso))}"/>`).join('')}</svg>`;
  const forkl = lage === 'antal'
    ? `<div class="forklaring">Antal filmer: <span class="skala">${ANTAL_STEG.map(([, f]) => `<span style="background:${f}"></span>`).join('')}</span> 1 · 2–3 · 4–10 · 11–30 · 31–100 · fler</div>`
    : `<div class="forklaring">Mot mitt snitt: <span class="skala">${DIFF_STEG.map(([, f]) => `<span style="background:${f}"></span>`).join('')}</span> sämre ← ± → bättre (justerat, så länder med få filmer hamnar nära mitten)</div>`;
  app.innerHTML = `
    <h1>Länder</h1><p class="muted">Produktionsland enligt TMDB. En film kan ha flera länder.</p>
    <div class="filter"><span class="knappar"><button data-v="antal" class="${lage === 'antal' ? 'aktiv' : ''}">Antal filmer</button><button data-v="betyg" class="${lage === 'betyg' ? 'aktiv' : ''}">Betyg</button></span></div>
    <div class="kort">${karta}${forkl}</div>
    <h2>Tabell</h2>
    ${tabell(rader.map((r) => ({ ...r, namn: landNamn(r.land) })), [
      { nyckel: 'namn', rubrik: 'Land' },
      { nyckel: 'antal', rubrik: 'Filmer', num: true, html: (r) => fmt(r.antal) },
      { nyckel: 'snittbetyg', rubrik: 'Snitt', num: true, html: (r) => fmt(r.snittbetyg, 2) },
      { nyckel: 'maxbetyg', rubrik: 'Max', num: true, html: (r) => fmt(r.maxbetyg, 1) },
      { nyckel: 'minbetyg', rubrik: 'Min', num: true, html: (r) => fmt(r.minbetyg, 1) },
      { nyckel: 'diff_mot_ditt_snitt', rubrik: 'Mot mitt snitt', html: (r) => diffStapel(r.diff_mot_ditt_snitt) },
    ], { sort: 'antal', klick: (r) => filmerForLand(r.land) })}`;
  app.querySelectorAll('.knappar button').forEach((b) => { b.onclick = () => { satt('visa', b.dataset.v); visa(); }; });
  kopplaTips(app);
}

async function filmer() {
  const sok = params().get('sok') || '';
  const alla = await allaRader(`v_film?${V()}&select=film_id,titel,originaltitel,ar,betyg,tmdb_betyg_5,diff_mot_tmdb,datum,typ,tmdb_id,letterboxd_uri&order=film_id`);
  // Visningsdatum från dagboken; saknas det visas betygsdatumet dämpat
  let sedd = new Map();
  try { sedd = new Map((await allaRader(`v_film_sedd?${V()}&select=film_id,sedd&order=film_id`)).map((r) => [r.film_id, r.sedd])); } catch { /* vyn saknas ännu */ }
  alla.forEach((f) => { f.sedd = sedd.get(f.film_id) ?? null; f.sedd_sort = f.sedd ?? f.datum; });
  // Filmer markerade som sedda i Letterboxd men utan dagboksinlägg (läget vid senaste exporten)
  let saknas = [];
  try { saknas = await api(`v_utan_dagbok?${V()}&select=titel,ar,betyg,letterboxd_uri&order=titel`); } catch { /* vyn saknas ännu */ }
  const saknasHtml = saknas.length ? `<details class="kort" style="margin:.5rem 0 1rem"><summary>Saknar dagbok i Letterboxd (${fmt(saknas.length)})</summary>
      <p class="muted">Sedda eller betygsatta utan dagboksinlägg, enligt senaste exporten. Öppna filmen i Letterboxd och logga den med datum.</p>
      <ul class="lista-filmer">${saknas.map((f) => `<li>${f.betyg != null ? `${stjarnor(f.betyg)} ` : ''}<a href="${esc(f.letterboxd_uri)}" target="_blank" rel="noopener">${esc(f.titel)}</a> <span class="muted">${f.ar ?? ''}</span></li>`).join('')}</ul></details>` : '';
  const q = sok.toLowerCase();
  const rader = q ? alla.filter((f) => `${f.titel} ${f.originaltitel}`.toLowerCase().includes(q)) : alla;
  app.innerHTML = `
    <h1>Filmer</h1>
    ${saknasHtml}
    <div class="filter"><label>Sök <input id="f-sok" type="search" value="${esc(sok)}" placeholder="titel"></label><span class="muted">${fmt(rader.length)} av ${fmt(alla.length)}</span></div>
    ${tabell(rader, [
      { nyckel: 'titel', rubrik: 'Titel', html: (f) => `${filmLank(f)}${f.originaltitel && f.originaltitel !== f.titel ? ` <span class="muted">${esc(f.originaltitel)}</span>` : ''}${f.typ === 'serie' ? ' <span class="muted">(serie)</span>' : ''}` },
      { nyckel: 'ar', rubrik: 'År', num: true, html: (f) => f.ar ?? '–' },
      { nyckel: 'betyg', rubrik: 'Mitt betyg', html: (f) => f.letterboxd_uri ? `<a href="${esc(f.letterboxd_uri)}" target="_blank" rel="noopener" style="text-decoration:none">${stjarnor(f.betyg)}</a>` : stjarnor(f.betyg) },
      { nyckel: 'tmdb_betyg_5', rubrik: 'TMDB', num: true, html: (f) => fmt(f.tmdb_betyg_5, 1) },
      { nyckel: 'diff_mot_tmdb', rubrik: 'Mot TMDB', html: (f) => diffStapel(f.diff_mot_tmdb == null ? null : Number(f.diff_mot_tmdb), 2) },
      { nyckel: 'sedd_sort', rubrik: 'Sedd', html: (f) => f.sedd ?? (f.datum ? `<span class="muted" title="Visningsdatum saknas, visar betygsdatum">${f.datum}</span>` : '–') },
    ], { sort: 'sedd_sort' })}`;
  let t; const inp = document.getElementById('f-sok');
  inp.oninput = (e) => { clearTimeout(t); t = setTimeout(() => { satt('sok', e.target.value.trim()); visa().then(() => { const i = document.getElementById('f-sok'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 350); };
}

function inloggning(fel = '') {
  document.querySelector('.tabs').hidden = true; document.querySelector('.sok-ikon').hidden = true; document.querySelector('.vem').hidden = true; document.getElementById('loggaut').hidden = true;
  app.innerHTML = `<form class="login" id="login"><h1>Filmstatistik</h1><label for="kod">Kod</label>
    <input id="kod" type="password" autocomplete="current-password" required autofocus>
    <button class="prim" type="submit">Logga in</button>${fel ? `<p class="fel">${esc(fel)}</p>` : ''}</form>`;
  document.getElementById('login').onsubmit = async (e) => {
    e.preventDefault();
    let ok;
    try { ok = await login(document.getElementById('kod').value); } catch { return inloggning(loginFel()); }
    if (ok) visa(); else inloggning('Fel kod.');
  };
}

async function tittat() {
  const [manader, taggar] = await Promise.all([
    api(`v_tittat_manad?${V()}&select=manad,antal,omtittar&order=manad`),
    api(`v_tagg?${V()}&select=tagg,typ,visas_som,antal,snittbetyg&order=antal.desc`),
  ]);
  if (!manader.length) { app.innerHTML = `<h1>Tittat</h1><p class="muted">Inga loggningar med visningsdatum för ${vem === ALLA ? 'er' : esc(vem)} ännu.</p>`; return; }
  const tot = manader.reduce((s, m) => s + m.antal, 0), om = manader.reduce((s, m) => s + m.omtittar, 0);
  const perAr = new Map();
  manader.forEach((m) => { const ar = m.manad.slice(0, 4); perAr.set(ar, (perAr.get(ar) ?? 0) + m.antal); });
  const arData = [...perAr.entries()].map(([ar, n]) => ({ etikett: ar, varde: n, tips: `<b>${ar}</b><br>${fmt(n)} loggade visningar` }));
  const bio = taggar.find((t) => t.tagg === 'på bio');
  const TYPER = [['plats', 'Var'], ['sallskap', 'Med vem'], ['format', 'Format'], ['amne', 'Ämne'], ['ovrigt', 'Övrigt']];
  const lista = (tagg) => async () => {
    const rader = await api(`v_loggning?${V()}&taggar=cs.${enc(`{"${tagg}"}`)}&order=datum.desc&limit=300&select=film_id,titel,ar,datum,betyg,tmdb_id,typ`);
    return rader.length ? `<ul class="lista-filmer">${rader.map((f) => `<li>${f.betyg != null ? `${stjarnor(f.betyg)} ` : ''}${filmLank(f)} <span class="muted">${f.ar ?? ''} · ${f.datum ?? ''}</span></li>`).join('')}</ul>` : '<span class="muted">Inga filmer.</span>';
  };
  const tabeller = TYPER.map(([typ, rubrik]) => {
    const rader = taggar.filter((t) => t.typ === typ);
    if (!rader.length) return '';
    return `<h2>${rubrik}</h2>` + tabell(rader, [
      { nyckel: 'visas_som', rubrik: 'Etikett' },
      { nyckel: 'antal', rubrik: 'Visningar', num: true, html: (r) => fmt(r.antal) },
      { nyckel: 'snittbetyg', rubrik: 'Snittbetyg', num: true, html: (r) => fmt(r.snittbetyg, 2) },
    ], { sort: 'antal', klick: (r) => lista(r.tagg)() });
  }).join('');
  app.innerHTML = `
    <h1>Tittat</h1><p class="muted">${vem === ALLA ? 'Era loggade visningar (sett tillsammans samma dag räknas en gång)' : `${esc(vem)}s loggade visningar`} i Letterboxd, med datum och etiketter. Klicka på en rad för att se filmerna.</p>
    <div class="tiles">
      <div class="tile"><div class="v">${fmt(tot)}</div><div class="k">loggade visningar</div></div>
      <div class="tile"><div class="v">${fmt(om)}</div><div class="k">omtittar</div></div>
      ${bio ? `<div class="tile"><div class="v">${fmt(bio.antal)}</div><div class="k">på bio</div></div>` : ''}
    </div>
    <div class="kort"><h2>Visningar per år</h2>${stapelDiagram(arData, { format: (v) => `${fmt(v)} visningar` })}</div>
    ${tabeller}`;
  kopplaTips(app);
}

// ---------- importera Letterboxd-export ----------
async function importera() {
  const val = anvandarNamn;
  app.innerHTML = `
    <h1>Importera</h1>
    <p class="muted">Ladda upp din export från Letterboxd som den är, som zip-fil. Betyg, dagbok, etiketter och önskelista uppdateras. Filerna läses i webbläsaren och bara betyg, dagbok och önskelista skickas vidare.</p>
    <div class="kort imp">
      <div id="imp-exp"></div>
      <label>Vems export? <select id="imp-vem">${val.map((v) => `<option${v === vem ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label>Fil <input type="file" id="imp-fil" accept=".zip,.csv" multiple></label>
      <div id="imp-info" class="muted"></div>
      <div><button class="prim" id="imp-knapp" disabled>Importera</button></div>
      <div id="imp-res" aria-live="polite"></div>
    </div>
    <div id="nytt" class="nytt-under"></div>`;
  renderNyheter(document.getElementById('nytt'), VERSION).catch(() => {});
  const EXP = 'https://letterboxd.com/data/export/';
  const mobil = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // iPadOS ger sig ut för att vara en Mac
  document.getElementById('imp-exp').innerHTML = `
    <div class="knappar-rad"><a class="knapp prim" href="${EXP}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Hämta export från Letterboxd</a>
    ${mobil ? '<button type="button" id="imp-kopiera">Kopiera länk</button>' : ''}</div>
    <p class="muted">Är du inloggad på Letterboxd börjar zip-filen laddas ner direkt. ${mobil ? 'Öppnas Letterboxd-appen i stället: tryck Kopiera länk och klistra in adressen i webbläsarens adressfält. ' : ''}Välj sedan filen här nedanför.</p>`;
  const kopiera = document.getElementById('imp-kopiera');
  if (kopiera) kopiera.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(EXP); kopiera.textContent = 'Kopierad, klistra in i webbläsaren'; }
    catch { kopiera.insertAdjacentHTML('afterend', `<p><code>${EXP}</code></p>`); }
  });
  const fil = document.getElementById('imp-fil'), info = document.getElementById('imp-info'),
    knapp = document.getElementById('imp-knapp'), res = document.getElementById('imp-res');
  let data = null;
  const rader = (t) => (t ? Math.max(0, t.trim().split(/\r?\n/).length - 1) : 0);
  fil.addEventListener('change', async () => {
    data = null; knapp.disabled = true; res.innerHTML = ''; info.textContent = '';
    try {
      let ratings = null, diary = null, watchlist = null;
      for (const f of fil.files) {
        if (/\.zip$/i.test(f.name)) {
          const z = await lasZip(await f.arrayBuffer());
          const hitta = (n) => z.namn.filter((x) => x === n || x.endsWith(`/${n}`)).sort((a, b) => a.length - b.length)[0];
          ratings = (await z.text(hitta('ratings.csv'))) ?? ratings;
          diary = (await z.text(hitta('diary.csv'))) ?? diary;
          watchlist = (await z.text(hitta('watchlist.csv'))) ?? watchlist;
        } else if (/^ratings.*\.csv$/i.test(f.name)) ratings = await f.text();
        else if (/^diary.*\.csv$/i.test(f.name)) diary = await f.text();
        else if (/^watchlist.*\.csv$/i.test(f.name)) watchlist = await f.text();
      }
      if (!ratings) throw new Error('Hittade ingen ratings.csv i filen.');
      data = { ratings, diary, watchlist };
      info.textContent = `Hittade ${fmt(rader(ratings))} betyg, ${fmt(rader(diary))} dagboksposter och ${fmt(rader(watchlist))} filmer på önskelistan.`;
      knapp.disabled = false;
    } catch (e) { info.innerHTML = `<span class="fel">${esc(e.message)}</span>`; }
  });
  knapp.addEventListener('click', async () => {
    if (!data) return;
    const vemImp = document.getElementById('imp-vem').value;
    knapp.disabled = true; res.innerHTML = '<p class="muted">Importerar …</p>';
    try {
      const r = await rpc('importera_export', { _anvandare: vemImp, _ratings: data.ratings, _diary: data.diary ?? '' });
      let onske = null;
      if (data.watchlist != null) {
        try { onske = await rpc('importera_onskelista', { _anvandare: vemImp, _watchlist: data.watchlist }); } catch (e) { onske = { fel: e.message }; }
      }
      glomCache();
      const nya = r.nya_titlar ?? [];
      res.innerHTML = `
        <div class="tiles">
          <div class="tile"><div class="v">${fmt(r.betyg_nya)}</div><div class="k">nya betyg</div></div>
          <div class="tile"><div class="v">${fmt(r.betyg_andrade)}</div><div class="k">ändrade betyg</div></div>
          <div class="tile"><div class="v">${fmt(r.betyg_borttagna)}</div><div class="k">borttagna betyg</div></div>
          <div class="tile"><div class="v">${fmt(r.loggningar_nya)}</div><div class="k">nya loggningar</div></div>
          ${onske && !onske.fel ? `<div class="tile"><div class="v">${fmt(onske.onskelista)}</div><div class="k">på önskelistan</div></div>` : ''}
        </div>
        ${onske?.fel ? `<p class="fel">Önskelistan kunde inte importeras: ${esc(onske.fel)}</p>` : ''}
        ${nya.length ? `<p>Nya betyg: ${nya.slice(0, 40).map(esc).join(', ')}${nya.length > 40 ? ` och ${fmt(nya.length - 40)} till` : ''}.</p>` : ''}
        <p class="muted">Nya filmer kopplas till TMDB i bakgrunden, det tar några minuter. Statistiken uppdateras av nattjobbet, eller direkt vid nästa sidladdning för betyg och dagbok.</p>`;
    } catch (e) { res.innerHTML = `<p class="fel">${esc(e.message)}</p>`; }
    knapp.disabled = false;
  });
}

const SIDOR = { film: () => renderFilm(app, routeDelar()[1] ?? '', { stjarnor, vem: () => vem }), onskelista: () => renderOnskelista(app, { vem: () => vem, params, satt, visa }), 'lagg-till': () => renderLaggTill(app, { vem: () => vem, params }), tips: () => renderTips(app, { vem: () => vem, params, satt, visa }), sok: () => renderSok(app, { params, satt, stjarnor }), '': oversikt, personer, genrer, bolag, lander, filmer, tittat, importera, nyheter: async () => { await importera(); document.getElementById('nytt')?.scrollIntoView(); } };
let visarNr = 0;
const routeDelar = () => { const d = (location.hash.replace(/^#\/?/, '').split('?')[0] || '').split('/'); d[0] = d[0] || ''; return d; };
async function visa() {
  if (saknarAdress) return;   // reserv.js frågar efter adressen
  const route = routeDelar()[0];
  if (route === 'logga-ut') { logout(); history.replaceState(null, '', '#/'); }
  if (!inloggad()) return inloggning();
  document.querySelector('.tabs').hidden = false; document.querySelector('.sok-ikon').hidden = false; document.getElementById('loggaut').hidden = false;
  document.querySelector('.sok-ikon').classList.toggle('aktiv', route === 'sok');
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('aktiv', a.dataset.route === ({ 'lagg-till': 'onskelista', nyheter: 'importera', film: '' }[route] ?? route)));
  const nr = ++visarNr;
  try {
    if (!vemSel.options.length) await laddaAnvandare();
    const sida = SIDOR[route] ?? oversikt;
    const nyckel = routeDelar().join('/');
    if (!app.firstElementChild || app.dataset.route !== nyckel) app.innerHTML = '<p class="muted center">Laddar …</p>';
    app.dataset.route = nyckel;
    if (route === 'film') scrollTo(0, 0);
    await sida();
    if (nr !== visarNr) return;
  } catch (err) {
    if (err.status === 401) return inloggning('Logga in igen.');
    app.innerHTML = `<p class="fel">Kunde inte hämta data: ${esc(err.message)}</p>`;
  }
}
window.addEventListener('hashchange', () => visa());
document.getElementById('version').textContent = `v${VERSION}`;
tagEmotDelning();
visa();
