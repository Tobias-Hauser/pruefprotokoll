// Prüfprotokoll DGUV V3: ortsveränderliche elektrische Geräte prüfen und dokumentieren
// Zwei Modi:
//   • Server: gemeinsames Konto von MechatronikerDev, alle im Team sehen dieselben Geräte
//   • Demo:   ohne Anmeldung, Daten nur im eigenen Browser
// Die Grenzwerte und die Bewertung stehen hier und im Server gleich. Gespeichert zählt die Bewertung des Servers.
'use strict';

const LOKAL = location.port === '8766';
const API = LOKAL ? 'http://localhost:8093/wartung-api' : '/api';
const TOKEN_KEY = 'md-token';
const DEMO_KEY = 'pruefprotokoll-demo-v1';
const DEMO_AKTIV = 'pruefprotokoll-demo';
const DEMO_AUS = 'pruefprotokoll-demo-aus'; // Demo in dieser Sitzung bewusst beendet
const ssGet = k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
const ssSet = (k, v) => { try { k && v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k); } catch (e) { /* egal */ } };
const MESSGERAET_KEY = 'pruefprotokoll-messgeraet';
const BALD_TAGE = 30;
const IN_SHELL = (() => { try { return window.top !== window && window.top.location.host === location.host; } catch (e) { return false; } })();
const OBEN = pfad => { try { (window.top || window).location.href = '/' + pfad; } catch (e) { location.href = '/' + pfad; } };

// ---------- Fachliche Grundlagen ----------
const SICHTPRUEFUNG = [
  ['gehaeuse', 'Gehäuse unbeschädigt, keine Brand- oder Schmorspuren'],
  ['leitung', 'Anschlussleitung unbeschädigt, keine Knicke, Quetschungen oder Flickstellen'],
  ['stecker', 'Stecker unbeschädigt, Kontakte und Schutzkontakt in Ordnung'],
  ['zugentlastung', 'Zugentlastung und Knickschutz wirksam'],
  ['schalter', 'Schalter, Bedienteile und Sicherungshalter in Ordnung'],
  ['abdeckungen', 'Schutzabdeckungen vollständig, keine unzulässigen Eingriffe oder Umbauten'],
  ['aufschriften', 'Typschild und Sicherheitsaufschriften vorhanden und lesbar'],
  ['zustand', 'Keine Verschmutzung oder Feuchtigkeit, Lüftungsöffnungen frei']
];
const PRUEFARTEN = ['Wiederholungsprüfung', 'Prüfung nach Instandsetzung', 'Erstprüfung'];
const MESSUNGEN = {
  rpe: { name: 'Schutzleiterwiderstand', kurz: 'R(PE)', einheit: 'Ω',
    hilfe: 'Zwischen Schutzkontakt des Steckers und berührbaren leitfähigen Teilen. Prüfstrom mindestens 200 mA, Leitung während der Messung abschnittsweise bewegen.' },
  riso: { name: 'Isolationswiderstand', kurz: 'R(ISO)', einheit: 'MΩ',
    hilfe: 'Zwischen L und N (gebrückt) und Schutzleiter bzw. berührbaren Teilen. Gerät eingeschaltet, Prüfspannung 500 V DC.' },
  ipe: { name: 'Schutzleiterstrom', kurz: 'I(PE)', einheit: 'mA',
    hilfe: 'Differenzstrom- oder direktes Verfahren bei Netzspannung, Gerät in Betrieb. Ersatz, wenn die Isolationsmessung nicht möglich ist, z. B. wegen elektronischer Schalter.' },
  ib: { name: 'Berührungsstrom', kurz: 'I(B)', einheit: 'mA',
    hilfe: 'An berührbaren leitfähigen Teilen ohne Schutzleiteranschluss, z. B. Schrauben oder Metallteile am Gehäuse. Gerät in Betrieb.' }
};
const SK_TEXT = {
  I: ['Schutzklasse I', 'mit Schutzleiter, z. B. Verlängerungsleitung, Kabeltrommel, Wasserkocher, Heizlüfter'],
  II: ['Schutzklasse II', 'schutzisoliert, Doppelquadrat auf dem Typschild'],
  III: ['Schutzklasse III', 'Schutzkleinspannung, z. B. Handleuchten 24 V am Sicherheitstransformator']
};
const FRISTEN = [
  [3, '3 Monate', 'Baustellen'],
  [6, '6 Monate', 'Richtwert DGUV V3'],
  [12, '12 Monate', 'Werkstatt, Fertigung (Höchstwert bei Fehlerquote unter 2 %)'],
  [24, '24 Monate', 'Büro (Höchstwert bei Fehlerquote unter 2 %)']
];

function grenzwerte(sk, laenge = 0, heizKw = 0) {
  if (sk === 'I') {
    const rpe = laenge <= 5 ? 0.3 : Math.min(1, Math.round((0.3 + 0.1 * Math.ceil((laenge - 5) / 7.5 - 1e-9)) * 100) / 100);
    return { rpe: { max: rpe }, riso: { min: heizKw > 0 ? 0.3 : 1 }, ipe: { max: heizKw > 3.5 ? Math.min(10, Math.round(heizKw * 100) / 100) : 3.5 } };
  }
  if (sk === 'II') return { riso: { min: 2 }, ib: { max: 0.5 } };
  return { riso: { min: 0.25 } };
}
function grenzBegruendung(g, k) {
  if (k === 'rpe') return Number(g.laenge) <= 5 ? 'Leitung bis 5 m' : `Leitung ${zahl(g.laenge)} m: 0,3 Ω plus 0,1 Ω je weitere 7,5 m, höchstens 1 Ω`;
  if (k === 'riso') return g.schutzklasse === 'I' ? (Number(g.heiz_kw) > 0 ? 'Schutzklasse I mit Heizelementen' : 'Schutzklasse I') : g.schutzklasse === 'II' ? 'Schutzklasse II' : 'Schutzklasse III, Prüfspannung 250 V DC';
  if (k === 'ipe') return Number(g.heiz_kw) > 3.5 ? `Heizleistung ${zahl(g.heiz_kw)} kW: 1 mA je kW, höchstens 10 mA` : 'Schutzklasse I';
  return 'an berührbaren leitfähigen Teilen';
}
const pflichtMessungen = sk => sk === 'I' ? [['rpe'], ['riso', 'ipe']] : sk === 'II' ? [['riso', 'ib']] : [['riso']];
const zahlLesen = v => { if (v === null || v === undefined || String(v).trim() === '') return null; const z = Number(String(v).replace(',', '.')); return Number.isFinite(z) && z >= 0 && z < 1e6 ? z : NaN; };

// Gleiche Bewertung wie im Server
function bewerten(g, messwerte, sicht, funktion) {
  const gw = grenzwerte(g.schutzklasse, Number(g.laenge) || 0, Number(g.heiz_kw) || 0);
  const werte = {}, probleme = [];
  for (const k of Object.keys(gw)) {
    const z = zahlLesen(messwerte[k]);
    if (Number.isNaN(z)) probleme.push(`${MESSUNGEN[k].name}: keine gültige Zahl`);
    else if (z !== null) werte[k] = z;
  }
  const fehlend = pflichtMessungen(g.schutzklasse).filter(gr => !gr.some(k => k in werte)).map(gr => gr.map(k => MESSUNGEN[k].name).join(' oder '));
  const auswertung = Object.entries(gw).filter(([k]) => k in werte).map(([k, x]) => {
    const w = werte[k], art = 'max' in x ? 'max' : 'min', grenze = x[art];
    return { messung: k, name: MESSUNGEN[k].name, einheit: MESSUNGEN[k].einheit, wert: w, grenze, art, ok: art === 'max' ? w <= grenze : w >= grenze };
  });
  const maengel = SICHTPRUEFUNG.filter(([k]) => sicht[k] === false).map(([k]) => k);
  const offen = SICHTPRUEFUNG.filter(([k]) => sicht[k] !== true && sicht[k] !== false).length;
  const vollstaendig = !fehlend.length && !offen && (funktion === true || funktion === false) && !probleme.length;
  const bestanden = vollstaendig && !maengel.length && funktion === true && auswertung.every(a => a.ok);
  return { gw, auswertung, maengel, offen, fehlend, probleme, vollstaendig, bestanden };
}

// ---------- Helfer ----------
const $ = q => document.querySelector(q);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* egal */ } };
const lsDel = k => { try { localStorage.removeItem(k); } catch (e) { /* egal */ } };
const heuteISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fmt = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const monatJahr = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' }) : '';
const zahl = z => Number(z).toLocaleString('de-DE', { maximumFractionDigits: 3 });
function monateDazu(iso, monate) {
  const [j, m, t] = iso.split('-').map(Number);
  const ziel = new Date(Date.UTC(j, m - 1 + monate, 1));
  const letzter = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  ziel.setUTCDate(Math.min(t, letzter));
  return ziel.toISOString().slice(0, 10);
}
function toast(text, fehler) {
  const el = $('#toast'); el.textContent = text; el.classList.toggle('fehler-toast', !!fehler); el.classList.add('zeigen');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('zeigen'), 4200);
}

// ---------- Zustand ----------
let modus = null;   // 'server' | 'demo' | null
let ich = null;
let daten = { geraete: [], pruefungen: [], betrieb: { name: '', adresse: '' } };
let filterStatus = '';
const darf = recht => modus === 'demo' || !!(ich && (ich.rechte || []).includes(recht));

async function api(methode, pfad, body) {
  const t = lsGet(TOKEN_KEY);
  const r = await fetch(API + pfad, { method: methode, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && t && pfad !== '/ich') { setTimeout(start, 0); throw new Error(j.fehler || 'Bitte neu anmelden'); }
  if (!r.ok) throw new Error(j.fehler || 'Fehler ' + r.status);
  return j;
}

// ---------- Demo ----------
function tageZurueck(n) { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); }
function demoDaten() {
  const geraete = [
    { id: 'G-001', bezeichnung: 'Bohrhammer', hersteller: 'Bosch', typ: 'GBH 2-26', seriennr: '826004512', standort: 'Werkstatt', schutzklasse: 'II', laenge: 0, heiz_kw: 0, intervall: 12 },
    { id: 'G-002', bezeichnung: 'Kabeltrommel 50 m', hersteller: 'Brennenstuhl', typ: 'Garant IP44', seriennr: '', standort: 'Lager', schutzklasse: 'I', laenge: 50, heiz_kw: 0, intervall: 6 },
    { id: 'G-003', bezeichnung: 'Wasserkocher', hersteller: 'WMF', typ: 'Lono', seriennr: '', standort: 'Pausenraum', schutzklasse: 'I', laenge: 0.8, heiz_kw: 2.4, intervall: 24 },
    { id: 'G-004', bezeichnung: 'Winkelschleifer', hersteller: 'Makita', typ: 'GA5030', seriennr: '0184213', standort: 'Werkstatt', schutzklasse: 'II', laenge: 0, heiz_kw: 0, intervall: 12 },
    { id: 'G-005', bezeichnung: 'Heizlüfter', hersteller: 'Stiebel Eltron', typ: 'CK 20', seriennr: '', standort: 'Halle 2', schutzklasse: 'I', laenge: 1.8, heiz_kw: 2, intervall: 12 },
    { id: 'G-006', bezeichnung: 'Handleuchte 24 V', hersteller: 'Brennenstuhl', typ: 'HL 24', seriennr: '', standort: 'Instandhaltung', schutzklasse: 'III', laenge: 0, heiz_kw: 0, intervall: 12 }
  ].map(g => ({ ...g, erstellt: tageZurueck(400), aktiv: true, ausgesondert: '' }));
  const alleOk = Object.fromEntries(SICHTPRUEFUNG.map(([k]) => [k, true]));
  const pr = (id, geraet, tage, art, mw, sicht, funktion, bemerkung) => {
    const g = geraete.find(x => x.id === geraet), datum = tageZurueck(tage);
    const b = bewerten(g, mw, sicht, funktion);
    return { id, geraet, datum, art, pruefer: 'T. Hauser', position: 'Elektrofachkraft', messgeraet: 'Benning ST 760', sicht, funktion,
      auswertung: b.auswertung, ergebnis: b.bestanden ? 'bestanden' : 'nicht bestanden', bemerkung: bemerkung || '', naechste: b.bestanden ? monateDazu(datum, g.intervall) : null };
  };
  return {
    geraete,
    pruefungen: [
      pr(1, 'G-001', 420, 'Erstprüfung', { riso: '310' }, alleOk, true),
      pr(2, 'G-001', 52, 'Wiederholungsprüfung', { riso: '285', ib: '0.02' }, alleOk, true),
      pr(3, 'G-002', 188, 'Wiederholungsprüfung', { rpe: '0.71', riso: '120' }, alleOk, true),
      pr(4, 'G-003', 300, 'Wiederholungsprüfung', { rpe: '0.08', ipe: '0.35' }, alleOk, true),
      pr(5, 'G-004', 20, 'Wiederholungsprüfung', { riso: '1.4' }, { ...alleOk, leitung: false }, true, 'Mantel der Anschlussleitung beschädigt, Isolation zu gering. Gerät gesperrt, Leitung wird getauscht.'),
      pr(6, 'G-005', 345, 'Wiederholungsprüfung', { rpe: '0.12', riso: '45' }, alleOk, true)
    ].reverse(),
    betrieb: { name: 'Musterbetrieb GmbH', adresse: 'Musterstraße 1, 12345 Musterstadt' }
  };
}
function demoLaden() { try { const d = JSON.parse(lsGet(DEMO_KEY)); if (d && d.geraete) return d; } catch (e) { /* neu */ } return demoDaten(); }
const demoSpeichern = () => lsSet(DEMO_KEY, JSON.stringify(daten));

const store = {
  async laden() { daten = modus === 'server' ? await api('GET', '/pruef/daten') : demoLaden(); },
  async neuesGeraet(g) {
    if (modus === 'server') return (await api('POST', '/pruef/geraete', g)).id;
    const max = daten.geraete.reduce((m, x) => Math.max(m, parseInt(x.id.slice(2), 10) || 0), 0);
    const id = 'G-' + String(max + 1).padStart(3, '0');
    daten.geraete.push({ ...normGeraet(g), id, erstellt: heuteISO(), aktiv: true, ausgesondert: '' }); demoSpeichern(); return id;
  },
  async geraetAendern(id, g) {
    if (modus === 'server') return api('POST', '/pruef/geraete/' + id, g);
    Object.assign(daten.geraete.find(x => x.id === id), normGeraet(g)); demoSpeichern();
  },
  async aussondern(id, grund) {
    if (modus === 'server') return api('POST', `/pruef/geraete/${id}/aussondern`, { grund });
    const g = daten.geraete.find(x => x.id === id); g.aktiv = false; g.ausgesondert = `${heuteISO()}: ${grund} (Demo)`; demoSpeichern();
  },
  async pruefung(id, body) {
    if (modus === 'server') return api('POST', `/pruef/geraete/${id}/pruefung`, body);
    const g = daten.geraete.find(x => x.id === id);
    const b = bewerten(g, body.messwerte, body.sicht, body.funktion);
    if (!b.vollstaendig) throw new Error('Prüfung unvollständig');
    if (!b.bestanden && !body.bemerkung) throw new Error('Bei nicht bestandener Prüfung bitte den Mangel und die Maßnahme beschreiben');
    const pid = daten.pruefungen.reduce((m, p) => Math.max(m, p.id), 0) + 1;
    daten.pruefungen.unshift({ id: pid, geraet: id, datum: body.datum, art: body.art, pruefer: 'Demo-Prüfer', position: 'Elektrofachkraft', messgeraet: body.messgeraet,
      sicht: body.sicht, funktion: body.funktion, auswertung: b.auswertung, ergebnis: b.bestanden ? 'bestanden' : 'nicht bestanden', bemerkung: body.bemerkung,
      naechste: b.bestanden ? monateDazu(body.datum, g.intervall) : null });
    demoSpeichern(); return { id: pid };
  }
};
function normGeraet(g) {
  const sk = g.schutzklasse;
  return { bezeichnung: g.bezeichnung, hersteller: g.hersteller, typ: g.typ, seriennr: g.seriennr, standort: g.standort, schutzklasse: sk,
    laenge: sk === 'I' ? zahlLesen(g.laenge) || 0 : 0, heiz_kw: sk === 'I' ? zahlLesen(g.heiz_kw) || 0 : 0, intervall: Number(g.intervall) };
}

// ---------- Status ----------
const verlauf = id => daten.pruefungen.filter(p => p.geraet === id).sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id);
function zustand(g) {
  if (!g.aktiv) return { s: 'aus', text: 'Ausgesondert' };
  const l = verlauf(g.id)[0];
  if (!l) return { s: 'neu', text: 'Noch nicht geprüft' };
  if (l.ergebnis !== 'bestanden') return { s: 'gesperrt', text: 'Gesperrt', letzte: l };
  const h = new Date(heuteISO() + 'T12:00:00'), n = new Date(l.naechste + 'T12:00:00');
  const rest = Math.round((n - h) / 86400000);
  if (rest < 0) return { s: 'faellig', text: 'Überfällig', rest, letzte: l };
  if (rest <= BALD_TAGE) return { s: 'bald', text: 'Bald fällig', rest, letzte: l };
  return { s: 'ok', text: 'Geprüft', rest, letzte: l };
}
const statusBadge = z => `<span class="status ${z.s}">${esc(z.text)}</span>`;

// ---------- Ansichten ----------
function navAktiv(view) {
  document.querySelectorAll('#nav [data-view]').forEach(a => a.classList.toggle('aktiv', a.dataset.view === view));
}
function kopf() {
  $('#nav').hidden = !modus;
  $('#navNeu').hidden = !darf('anlagen');
  $('#demoHinweis').hidden = modus !== 'demo';
  $('#demoEnde').hidden = modus !== 'demo';
  $('#untertitel').textContent = modus === 'server'
    ? `${ich.firma || 'Mein Betrieb'} · ${ich.name}${ich.position ? ' (' + ich.position + ')' : ''}${darf('pruefen') ? '' : ' · nur Lesen, Prüfen nicht freigegeben'}`
    : 'Ortsveränderliche elektrische Geräte prüfen und dokumentieren';
}

function ansichtStart() {
  navAktiv('');
  $('#inhalt').innerHTML = `
    <div class="start">
      <div>
        <p class="kennung">Modul WZ-03</p>
        <h2>Geräteprüfung nach DGUV V3, sauber dokumentiert</h2>
        <p>Jedes ortsveränderliche Gerät bekommt eine Prüfplakette mit QR-Code. Beim Prüfen gibst du die Messwerte ein, die Grenzwerte nach DIN EN 50699 werden passend zu Schutzklasse, Leitungslänge und Heizleistung automatisch angewendet.</p>
        <ul>
          <li>Sichtprüfung, Messungen und Funktionsprüfung Schritt für Schritt</li>
          <li>Grenzwertprüfung live: R(PE), R(ISO), I(PE), I(B)</li>
          <li>Druckfertiges Prüfprotokoll und vollständige Historie pro Gerät</li>
          <li>Nur Mitarbeiter mit dem Recht „Prüfen“ dürfen Prüfungen eintragen</li>
          <li>Prüffristen mit Ampel, gesperrte Geräte sofort sichtbar</li>
        </ul>
        <button class="btn btn-primaer" id="demoStart">Demo ansehen (ohne Anmeldung)</button>
      </div>
      <div class="karte">
        <div class="karte-kopf"><h3>Im Team arbeiten</h3></div>
        <div class="karte-inhalt">
          <p class="meta">Mit einem kostenlosen Konto sehen alle im Betrieb dieselben Geräte und Protokolle. Wer prüfen darf, legst du im Team fest.</p>
          <div class="zeile" style="margin-top:14px">
            <button class="btn btn-primaer" id="mdRegistrieren">Registrieren</button>
            <button class="btn btn-linie" id="mdAnmelden">Anmelden</button>
          </div>
        </div>
      </div>
    </div>`;
  $('#demoStart').onclick = () => { lsSet(DEMO_AKTIV, '1'); ssSet(DEMO_AUS, ''); start(); };
  $('#mdRegistrieren').onclick = () => OBEN('#/registrieren');
  $('#mdAnmelden').onclick = () => OBEN('#/anmelden');
}

function ansichtUebersicht() {
  navAktiv('uebersicht');
  const aktiv = daten.geraete.filter(g => g.aktiv);
  const z = { faellig: 0, bald: 0, gesperrt: 0, ok: 0 };
  aktiv.forEach(g => { const s = zustand(g).s; z[s === 'neu' ? 'faellig' : s]++; });
  $('#inhalt').innerHTML = `
    <div class="kpis">
      <button class="kpi faellig" data-f="faellig"><b>${z.faellig}</b><span>Überfällig oder neu</span></button>
      <button class="kpi bald" data-f="bald"><b>${z.bald}</b><span>Fällig in ${BALD_TAGE} Tagen</span></button>
      <button class="kpi gesperrt" data-f="gesperrt"><b>${z.gesperrt}</b><span>Gesperrt</span></button>
      <button class="kpi ok" data-f="ok"><b>${z.ok}</b><span>Geprüft</span></button>
    </div>
    <div class="filter">
      <input id="suche" type="search" placeholder="Gerät, Standort, Hersteller oder Nummer suchen" aria-label="Suchen">
      <select id="filter" aria-label="Status filtern">
        <option value="">Alle aktiven Geräte</option><option value="faellig">Überfällig oder neu</option><option value="bald">Bald fällig</option>
        <option value="gesperrt">Gesperrt</option><option value="ok">Geprüft</option><option value="aus">Ausgesondert</option>
      </select>
    </div>
    <div class="liste" id="liste"></div>`;
  const zeichne = () => {
    const q = $('#suche').value.toLowerCase();
    document.querySelectorAll('.kpi').forEach(k => k.classList.toggle('gewaehlt', k.dataset.f === filterStatus));
    const rang = { gesperrt: 0, neu: 1, faellig: 1, bald: 2, ok: 3, aus: 4 };
    const liste = daten.geraete
      .map(g => ({ g, z: zustand(g) }))
      .filter(({ g, z }) => filterStatus === 'aus' ? !g.aktiv : g.aktiv && (!filterStatus || z.s === filterStatus || (filterStatus === 'faellig' && z.s === 'neu')))
      .filter(({ g }) => [g.id, g.bezeichnung, g.standort, g.hersteller, g.typ, g.seriennr].join(' ').toLowerCase().includes(q))
      .sort((a, b) => rang[a.z.s] - rang[b.z.s] || (a.z.rest ?? 0) - (b.z.rest ?? 0));
    $('#liste').innerHTML = liste.map(({ g, z }) => {
      const info = z.s === 'neu' ? 'Erstprüfung offen' : z.s === 'gesperrt' ? `Letzte Prüfung am ${fmt(z.letzte.datum)} nicht bestanden` : z.s === 'aus' ? 'Ausgesondert'
        : z.rest < 0 ? `Seit ${-z.rest} Tagen überfällig (fällig ${fmt(z.letzte.naechste)})` : `Nächste Prüfung ${fmt(z.letzte.naechste)}`;
      return `<a class="geraet ${z.s}" href="#geraet=${esc(g.id)}">
        <span class="gid">${esc(g.id)}</span>
        <h3>${esc(g.bezeichnung)}${g.hersteller ? ` <span class="meta">· ${esc(g.hersteller)}</span>` : ''}</h3>
        <span class="meta">${esc(g.standort)} · SK ${esc(g.schutzklasse)} · ${esc(info)}</span>
        ${statusBadge(z)}</a>`;
    }).join('') || `<div class="karte leer"><p class="meta">${daten.geraete.length ? 'Keine Geräte für diese Auswahl.' : 'Noch keine Geräte angelegt.'}</p>${!daten.geraete.length && darf('anlagen') ? '<a class="btn btn-primaer" href="#neu">Erstes Gerät anlegen</a>' : ''}</div>`;
  };
  $('#filter').value = filterStatus;
  $('#suche').oninput = zeichne;
  $('#filter').onchange = e => { filterStatus = e.target.value; zeichne(); };
  document.querySelectorAll('.kpi').forEach(k => k.onclick = () => { filterStatus = filterStatus === k.dataset.f ? '' : k.dataset.f; $('#filter').value = filterStatus; zeichne(); });
  zeichne();
}

function grenzTabelle(g) {
  const gw = grenzwerte(g.schutzklasse, Number(g.laenge) || 0, Number(g.heiz_kw) || 0);
  return `<table class="tabelle"><thead><tr><th>Messung</th><th>Grenzwert</th><th>Grundlage</th></tr></thead><tbody>
    ${Object.entries(gw).map(([k, x]) => `<tr><td>${esc(MESSUNGEN[k].name)} <span class="meta">${MESSUNGEN[k].kurz}</span></td>
      <td class="zahl">${'max' in x ? '≤ ' + zahl(x.max) : '≥ ' + zahl(x.min)} ${MESSUNGEN[k].einheit}</td><td class="meta">${esc(grenzBegruendung(g, k))}</td></tr>`).join('')}
    </tbody></table>
    <p class="meta" style="margin:10px 0 0">Pflicht: ${pflichtMessungen(g.schutzklasse).map(gr => gr.map(k => MESSUNGEN[k].kurz).join(' oder ')).join(' und ')}</p>`;
}

function ansichtGeraet(id) {
  navAktiv('');
  const g = daten.geraete.find(x => x.id === id);
  if (!g) { $('#inhalt').innerHTML = '<div class="karte leer"><p>Gerät nicht gefunden.</p><a class="btn btn-linie" href="#">Zur Geräteliste</a></div>'; return; }
  const z = zustand(g), hist = verlauf(id);
  const bis = z.letzte && z.letzte.ergebnis === 'bestanden' ? monatJahr(z.letzte.naechste) : null;
  $('#inhalt').innerHTML = `
    <p class="nicht-drucken"><a class="link" href="#">← Zur Geräteliste</a></p>
    <div class="detail-raster">
      <div class="karte">
        <div class="karte-kopf"><h2>${esc(g.bezeichnung)}</h2>${statusBadge(z)}</div>
        <div class="karte-inhalt">
          <dl class="daten">
            <div><dt>Gerätenummer</dt><dd class="mono" style="font-size:.9rem">${esc(g.id)}</dd></div>
            <div><dt>Hersteller und Typ</dt><dd>${esc([g.hersteller, g.typ].filter(Boolean).join(' ') || 'nicht angegeben')}</dd></div>
            ${g.seriennr ? `<div><dt>Seriennummer</dt><dd>${esc(g.seriennr)}</dd></div>` : ''}
            <div><dt>Standort</dt><dd>${esc(g.standort)}</dd></div>
            <div><dt>Schutzklasse</dt><dd>${esc(SK_TEXT[g.schutzklasse][0])}${g.schutzklasse === 'I' ? ` · Leitung ${zahl(g.laenge)} m${Number(g.heiz_kw) > 0 ? ` · Heizleistung ${zahl(g.heiz_kw)} kW` : ''}` : ''}</dd></div>
            <div><dt>Prüffrist</dt><dd>alle ${Number(g.intervall)} Monate</dd></div>
            <div><dt>Letzte Prüfung</dt><dd>${z.letzte ? `${fmt(z.letzte.datum)}, ${esc(z.letzte.ergebnis)}` : 'noch keine'}</dd></div>
            ${z.letzte && z.letzte.naechste ? `<div><dt>Nächste Prüfung</dt><dd><b>${fmt(z.letzte.naechste)}</b>${z.rest < 0 ? ` (seit ${-z.rest} Tagen überfällig)` : ''}</dd></div>` : ''}
            ${!g.aktiv ? `<div><dt>Ausgesondert</dt><dd>${esc(g.ausgesondert)}</dd></div>` : ''}
          </dl>
          ${z.s === 'gesperrt' ? '<p class="fehler" style="margin-top:12px">Letzte Prüfung nicht bestanden. Gerät nicht benutzen, bis eine neue Prüfung bestanden ist.</p>' : ''}
          <div class="zeile nicht-drucken" style="margin-top:16px">
            ${g.aktiv && darf('pruefen') ? `<a class="btn btn-primaer" href="#pruefen=${esc(g.id)}">Prüfung durchführen</a>` : ''}
            ${g.aktiv && darf('anlagen') ? `<a class="btn btn-linie" href="#bearbeiten=${esc(g.id)}">Bearbeiten</a>` : ''}
            <button class="btn btn-linie" id="plaketteDruck">Prüfplakette drucken</button>
            ${g.aktiv && darf('loeschen') ? '<button class="btn btn-linie" id="aussondern">Aussondern</button>' : ''}
          </div>
          <div id="aussondernBox"></div>
        </div>
      </div>
      <div class="abschnitt plakette-bereich" style="margin-top:0">
        <div class="plakette">
          <div class="qr" id="qr"></div>
          <div>
            <span class="p-id">${esc(g.id)}</span>
            <b>${esc(g.bezeichnung)}</b>
            <span class="meta" style="color:#5f6770">${esc(g.standort)}</span>
            <div class="p-bis">${bis ? `Nächste Prüfung<strong>${bis}</strong>` : z.s === 'gesperrt' ? '<strong style="color:#d62f2f">Gesperrt</strong>' : 'Noch nicht geprüft'}</div>
          </div>
        </div>
        <p class="meta" style="margin:8px 0 0">QR-Code scannen öffnet dieses Gerät mit allen Protokollen.</p>
      </div>
    </div>
    <div class="karte abschnitt">
      <div class="karte-kopf"><h3>Grenzwerte für dieses Gerät</h3><span class="tag meta">DIN EN 50699</span></div>
      <div class="karte-inhalt tabelle-huelle">${grenzTabelle(g)}</div>
    </div>
    <div class="karte abschnitt">
      <div class="karte-kopf"><h3>Prüfhistorie</h3><span class="meta">${hist.length} ${hist.length === 1 ? 'Prüfung' : 'Prüfungen'}</span></div>
      <div class="tabelle-huelle">${hist.length ? `<table class="tabelle"><thead><tr><th>Datum</th><th>Art</th><th>Ergebnis</th><th>Prüfer</th><th>Messwerte</th></tr></thead><tbody>
        ${hist.map(p => `<tr class="klickbar" data-p="${Number(p.id)}"><td class="zahl">${fmt(p.datum)}</td><td>${esc(p.art)}</td>
          <td><span class="bewertung ${p.ergebnis === 'bestanden' ? 'gut' : 'schlecht'}">${esc(p.ergebnis)}</span></td><td>${esc(p.pruefer)}</td>
          <td class="zahl">${p.auswertung.map(a => `${MESSUNGEN[a.messung].kurz} ${zahl(a.wert)} ${a.einheit}`).join(' · ')}</td></tr>`).join('')}
        </tbody></table>` : '<p class="meta karte-inhalt" style="margin:0">Noch keine Prüfungen. Die erste Prüfung legt die Frist fest.</p>'}</div>
    </div>`;
  new QRCode($('#qr'), { text: location.origin + '/pruefprotokoll/#geraet=' + g.id, width: 240, height: 240, correctLevel: QRCode.CorrectLevel.M });
  document.querySelectorAll('tr[data-p]').forEach(tr => tr.onclick = () => { location.hash = 'protokoll=' + tr.dataset.p; });
  $('#plaketteDruck').onclick = () => { document.body.classList.add('nur-plakette'); window.print(); document.body.classList.remove('nur-plakette'); };
  const a = $('#aussondern');
  if (a) a.onclick = () => {
    $('#aussondernBox').innerHTML = `<form class="formular" id="fa" style="margin-top:16px;border-top:1px solid var(--linie);padding-top:16px">
      <label>Grund für das Aussondern<input name="grund" required maxlength="200" placeholder="z. B. Gehäuse gebrochen, Reparatur unwirtschaftlich"></label>
      <p class="meta" style="margin:0">Das Gerät wird nicht gelöscht. Die Prüfprotokolle bleiben als Nachweis erhalten.</p>
      <div class="zeile"><button class="btn btn-rot" type="submit">Gerät aussondern</button><button class="btn btn-linie" type="button" id="faAbbruch">Abbrechen</button></div></form>`;
    $('#faAbbruch').onclick = () => { $('#aussondernBox').innerHTML = ''; };
    $('#fa').onsubmit = e => { e.preventDefault(); ausfuehren(() => store.aussondern(g.id, e.target.grund.value.trim()), 'Gerät ausgesondert'); };
  };
}

function ansichtGeraetForm(id) {
  navAktiv(id ? '' : 'neu');
  if (!darf('anlagen')) { $('#inhalt').innerHTML = '<div class="karte leer"><p>Dafür fehlt dir das Recht „Anlagen anlegen“.</p></div>'; return; }
  const g = id ? daten.geraete.find(x => x.id === id) : null;
  if (id && !g) { location.hash = ''; return; }
  const v = g || { schutzklasse: 'I', laenge: 1.5, heiz_kw: 0, intervall: 6 };
  $('#inhalt').innerHTML = `
    ${g ? `<p><a class="link" href="#geraet=${esc(g.id)}">← Zurück zum Gerät</a></p>` : ''}
    <div class="karte">
      <div class="karte-kopf"><h2>${g ? 'Gerät bearbeiten' : 'Neues Gerät'}</h2>${g ? `<span class="tag meta">${esc(g.id)}</span>` : ''}</div>
      <form class="karte-inhalt formular" id="fg">
        <div class="zwei">
          <label>Bezeichnung<input name="bezeichnung" required maxlength="100" placeholder="z. B. Bohrmaschine" value="${esc(v.bezeichnung)}"></label>
          <label>Standort<input name="standort" required maxlength="100" placeholder="z. B. Werkstatt" value="${esc(v.standort)}"></label>
        </div>
        <div class="drei">
          <label>Hersteller<input name="hersteller" maxlength="80" value="${esc(v.hersteller)}"></label>
          <label>Typ<input name="typ" maxlength="80" value="${esc(v.typ)}"></label>
          <label>Seriennummer<input name="seriennr" maxlength="60" value="${esc(v.seriennr)}"></label>
        </div>
        <div class="feld"><span class="feld-titel">Schutzklasse (steht auf dem Typschild)</span>
          <div class="sk-wahl">${Object.entries(SK_TEXT).map(([k, t]) => `<label><input type="radio" name="schutzklasse" value="${k}" ${v.schutzklasse === k ? 'checked' : ''}><b>${t[0]}</b><small class="meta">${t[1]}</small></label>`).join('')}</div>
        </div>
        <div class="zwei" id="skEins">
          <label>Länge der Anschlussleitung in m<input name="laenge" inputmode="decimal" value="${esc(zahl(v.laenge || 0))}"><span class="hilfe">Bestimmt den Grenzwert für den Schutzleiterwiderstand. Bei Verlängerungen die Gesamtlänge.</span></label>
          <label>Heizleistung in kW<input name="heiz_kw" inputmode="decimal" value="${esc(zahl(v.heiz_kw || 0))}"><span class="hilfe">0, wenn das Gerät keine Heizelemente hat. Ändert die Grenzwerte für Isolation und Schutzleiterstrom.</span></label>
        </div>
        <div class="feld"><span class="feld-titel">Prüffrist</span>
          <div class="chips" id="fristChips">${FRISTEN.map(f => `<button type="button" class="chip" data-m="${f[0]}" title="${esc(f[2])}">${f[1]}</button>`).join('')}</div>
          <label style="max-width:220px">Monate<input name="intervall" type="number" min="1" max="48" required value="${Number(v.intervall)}"></label>
          <span class="hilfe meta" id="fristHinweis"></span>
        </div>
        <div class="zeile"><button class="btn btn-primaer" type="submit">${g ? 'Änderungen speichern' : 'Gerät anlegen'}</button>${g ? `<a class="btn btn-linie" href="#geraet=${esc(g.id)}">Abbrechen</a>` : ''}</div>
        ${g ? '<p class="meta" style="margin:0">Bereits gespeicherte Protokolle behalten die Grenzwerte, die beim Prüfen galten.</p>' : ''}
      </form>
    </div>`;
  const form = $('#fg');
  const skWechsel = () => { $('#skEins').hidden = form.schutzklasse.value !== 'I'; };
  const frist = () => {
    const m = Number(form.intervall.value);
    document.querySelectorAll('#fristChips .chip').forEach(c => c.classList.toggle('gewaehlt', Number(c.dataset.m) === m));
    const f = FRISTEN.find(x => x[0] === m);
    $('#fristHinweis').textContent = f ? f[2] : m > 24 ? 'Länger als die Höchstwerte der DGUV Information 203-071. Nur mit Gefährdungsbeurteilung.' : '';
  };
  form.addEventListener('change', e => { if (e.target.name === 'schutzklasse') skWechsel(); });
  form.intervall.oninput = frist;
  document.querySelectorAll('#fristChips .chip').forEach(c => c.onclick = () => { form.intervall.value = c.dataset.m; frist(); });
  skWechsel(); frist();
  form.onsubmit = e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    if (d.schutzklasse === 'I' && (Number.isNaN(zahlLesen(d.laenge)) || Number.isNaN(zahlLesen(d.heiz_kw)))) { toast('Bitte Leitungslänge und Heizleistung als Zahl eingeben', true); return; }
    const body = { ...d, laenge: String(zahlLesen(d.laenge) || 0), heiz_kw: String(zahlLesen(d.heiz_kw) || 0), intervall: Number(d.intervall) };
    if (g) ausfuehren(() => store.geraetAendern(g.id, body), 'Gerät gespeichert', '#geraet=' + g.id);
    else { let nid; ausfuehren(async () => { nid = await store.neuesGeraet(body); }, 'Gerät angelegt', () => '#geraet=' + nid); }
  };
}

function ansichtPruefen(id) {
  navAktiv('');
  const g = daten.geraete.find(x => x.id === id);
  if (!g || !g.aktiv) { location.hash = ''; return; }
  if (!darf('pruefen')) {
    $('#inhalt').innerHTML = `<div class="karte leer"><p><b>Keine Berechtigung zum Prüfen.</b></p><p class="meta">Prüfungen dürfen nur Elektrofachkräfte eintragen, denen der Chef das Recht „Prüfen“ gegeben hat.</p><a class="btn btn-linie" href="#geraet=${esc(g.id)}">Zurück zum Gerät</a></div>`;
    return;
  }
  const gw = grenzwerte(g.schutzklasse, Number(g.laenge) || 0, Number(g.heiz_kw) || 0);
  const letzteArt = verlauf(id).length ? 'Wiederholungsprüfung' : 'Erstprüfung';
  $('#inhalt').innerHTML = `
    <p><a class="link" href="#geraet=${esc(g.id)}">← Zurück zum Gerät</a></p>
    <form class="karte" id="fp" novalidate>
      <div class="karte-kopf"><h2>Prüfung: ${esc(g.bezeichnung)}</h2><span class="tag meta">${esc(g.id)} · SK ${esc(g.schutzklasse)}</span></div>
      <div class="karte-inhalt formular">
        <div class="drei">
          <label>Art der Prüfung<select name="art">${PRUEFARTEN.map(a => `<option ${a === letzteArt ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
          <label>Prüfdatum<input name="datum" type="date" required max="${heuteISO()}" value="${heuteISO()}"></label>
          <label>Messgerät<input name="messgeraet" maxlength="120" placeholder="z. B. Benning ST 760, SN 1234" value="${esc(lsGet(MESSGERAET_KEY) || '')}"></label>
        </div>

        <div class="schritt"><h3><span class="schritt-nr">01</span>Sichtprüfung</h3>
          <p class="meta" style="margin:4px 0 6px">Vor jeder Messung. Ein Mangel genügt, damit das Gerät die Prüfung nicht besteht.</p>
          ${SICHTPRUEFUNG.map(([k, t]) => `<div class="sicht-zeile"><span>${esc(t)}</span>
            <div class="wahl gut-schlecht" role="radiogroup" aria-label="${esc(t)}"><label><input type="radio" name="s_${k}" value="1">i. O.</label><label><input type="radio" name="s_${k}" value="0">Mangel</label></div></div>`).join('')}
          <button type="button" class="link" id="alleOk" style="margin-top:8px">Alle Punkte i. O.</button>
        </div>

        <div class="schritt"><h3><span class="schritt-nr">02</span>Messungen</h3>
          <p class="pflicht-hinweis">Pflicht für Schutzklasse ${esc(g.schutzklasse)}: ${pflichtMessungen(g.schutzklasse).map(gr => gr.map(k => MESSUNGEN[k].name).join(' oder ')).join(', dazu ')}.</p>
          ${Object.entries(gw).map(([k, x]) => `<div class="mess">
            <div class="mess-name"><b>${MESSUNGEN[k].name} ${MESSUNGEN[k].kurz}</b><small>${esc(MESSUNGEN[k].hilfe)}</small></div>
            <div class="mess-eingabe"><input name="m_${k}" inputmode="decimal" autocomplete="off" aria-label="${MESSUNGEN[k].name}"><span>${MESSUNGEN[k].einheit}</span></div>
            <div class="mess-urteil" id="u_${k}"><span class="gw">${'max' in x ? '≤ ' + zahl(x.max) : '≥ ' + zahl(x.min)} ${MESSUNGEN[k].einheit}</span><span class="wert">nicht gemessen</span></div>
          </div>`).join('')}
        </div>

        <div class="schritt"><h3><span class="schritt-nr">03</span>Funktionsprüfung</h3>
          <div class="sicht-zeile"><span>Gerät läuft bestimmungsgemäß, Schalter und Sicherheitseinrichtungen wirken</span>
            <div class="wahl gut-schlecht"><label><input type="radio" name="funktion" value="1">i. O.</label><label><input type="radio" name="funktion" value="0">nicht i. O.</label></div></div>
        </div>

        <label>Bemerkung, Mangel und Maßnahme<textarea name="bemerkung" maxlength="500" placeholder="Bei nicht bestandener Prüfung Pflicht, z. B. Leitung beschädigt, Gerät gesperrt, Leitung wird getauscht"></textarea></label>
        <div class="ergebnis" id="ergebnis"></div>
        <div class="zeile"><button class="btn btn-primaer" type="submit" id="speichern">Prüfung speichern</button><a class="btn btn-linie" href="#geraet=${esc(g.id)}">Abbrechen</a></div>
        <p class="meta" style="margin:0">Gespeicherte Protokolle lassen sich nicht mehr ändern. Prüfer: ${esc(modus === 'server' ? ich.name : 'Demo-Prüfer')}</p>
      </div>
    </form>`;
  const form = $('#fp');
  const lesen = () => {
    const sicht = {}; SICHTPRUEFUNG.forEach(([k]) => { const r = form.querySelector(`input[name=s_${k}]:checked`); sicht[k] = r ? r.value === '1' : null; });
    const fr = form.querySelector('input[name=funktion]:checked');
    const messwerte = {}; Object.keys(gw).forEach(k => { messwerte[k] = form['m_' + k].value.trim(); });
    return { sicht, funktion: fr ? fr.value === '1' : null, messwerte };
  };
  const aktualisieren = () => {
    const { sicht, funktion, messwerte } = lesen();
    const b = bewerten(g, messwerte, sicht, funktion);
    for (const k of Object.keys(gw)) {
      const a = b.auswertung.find(x => x.messung === k), z = zahlLesen(messwerte[k]);
      $(`#u_${k} .wert`).innerHTML = Number.isNaN(z) ? '<span class="schlecht">keine Zahl</span>' : !a ? 'nicht gemessen' : a.ok ? '<span class="gut">✓ eingehalten</span>' : '<span class="schlecht">✗ überschritten</span>';
      if (a && !a.ok && a.art === 'min') $(`#u_${k} .wert`).innerHTML = '<span class="schlecht">✗ zu gering</span>';
    }
    const box = $('#ergebnis'), gruende = [];
    b.maengel.forEach(k => gruende.push('Sichtprüfung: ' + SICHTPRUEFUNG.find(x => x[0] === k)[1]));
    b.auswertung.filter(a => !a.ok).forEach(a => gruende.push(`${a.name} ${zahl(a.wert)} ${a.einheit}, erlaubt ${a.art === 'max' ? 'höchstens' : 'mindestens'} ${zahl(a.grenze)} ${a.einheit}`));
    if (funktion === false) gruende.push('Funktionsprüfung nicht in Ordnung');
    const offen = [];
    if (b.offen) offen.push(`${b.offen} Punkt${b.offen > 1 ? 'e' : ''} der Sichtprüfung offen`);
    b.fehlend.forEach(f => offen.push('Messung fehlt: ' + f));
    b.probleme.forEach(p => offen.push(p));
    if (funktion === null) offen.push('Funktionsprüfung offen');
    if (gruende.length) {
      box.className = 'ergebnis schlecht';
      box.innerHTML = `<b>Nicht bestanden</b><span>Gerät sperren und kennzeichnen.</span><ul>${gruende.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${offen.length ? `<p class="meta" style="margin:8px 0 0">Noch offen: ${esc(offen.join(', '))}</p>` : ''}`;
    } else if (!b.vollstaendig) {
      box.className = 'ergebnis';
      box.innerHTML = `<b>Prüfung läuft</b><ul>${offen.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    } else {
      box.className = 'ergebnis gut';
      box.innerHTML = `<b>Bestanden</b><span>Alle Punkte in Ordnung. Nächste Prüfung am ${fmt(monateDazu(form.datum.value || heuteISO(), Number(g.intervall)))}.</span>`;
    }
    $('#speichern').disabled = !b.vollstaendig;
    $('#speichern').className = 'btn ' + (b.vollstaendig && !b.bestanden ? 'btn-rot' : 'btn-primaer');
    $('#speichern').textContent = b.vollstaendig && !b.bestanden ? 'Als nicht bestanden speichern' : 'Prüfung speichern';
    return b;
  };
  form.addEventListener('input', aktualisieren);
  form.addEventListener('change', aktualisieren);
  $('#alleOk').onclick = () => { SICHTPRUEFUNG.forEach(([k]) => { form.querySelector(`input[name=s_${k}][value="1"]`).checked = true; }); aktualisieren(); };
  aktualisieren();
  form.onsubmit = e => {
    e.preventDefault();
    const b = aktualisieren();
    if (!b.vollstaendig) return;
    const bemerkung = form.bemerkung.value.trim();
    if (!b.bestanden && !bemerkung) { toast('Bitte Mangel und Maßnahme unter Bemerkung eintragen', true); form.bemerkung.focus(); return; }
    const { sicht, funktion, messwerte } = lesen();
    const messgeraet = form.messgeraet.value.trim();
    lsSet(MESSGERAET_KEY, messgeraet);
    let pid;
    ausfuehren(async () => {
      pid = (await store.pruefung(g.id, { art: form.art.value, datum: form.datum.value, messgeraet, sicht, funktion, messwerte, bemerkung })).id;
    }, b.bestanden ? 'Prüfung bestanden und gespeichert' : 'Prüfung gespeichert: nicht bestanden, Gerät gesperrt', () => '#protokoll=' + pid);
  };
}

function ansichtProtokoll(pid) {
  navAktiv('');
  const p = daten.pruefungen.find(x => String(x.id) === String(pid));
  const g = p && daten.geraete.find(x => x.id === p.geraet);
  if (!p || !g) { $('#inhalt').innerHTML = '<div class="karte leer"><p>Protokoll nicht gefunden.</p><a class="btn btn-linie" href="#">Zur Geräteliste</a></div>'; return; }
  const norm = p.art === 'Prüfung nach Instandsetzung' ? 'DIN EN 50678 (VDE 0701)' : 'DIN EN 50699 (VDE 0702)';
  const gut = p.ergebnis === 'bestanden';
  $('#inhalt').innerHTML = `
    <div class="zeile nicht-drucken" style="margin-bottom:14px"><a class="link" href="#geraet=${esc(g.id)}">← Zurück zum Gerät</a><span style="flex:1"></span><button class="btn btn-primaer" id="drucken">Protokoll drucken oder als PDF speichern</button></div>
    <article class="protokoll">
      <div class="p-kopf">
        <div><h2>Prüfprotokoll<br>elektrisches Betriebsmittel</h2><p class="p-norm">DGUV Vorschrift 3 · ${norm}</p></div>
        <div class="p-nr">Protokoll Nr. ${esc(g.id)}-${String(p.id).padStart(4, '0')}<br>${fmt(p.datum)}</div>
      </div>
      <div class="p-raster">
        <div><h3>Betrieb</h3><dl class="daten"><div><dt>Name</dt><dd>${esc(daten.betrieb.name || 'nicht angegeben')}</dd></div>${daten.betrieb.adresse ? `<div><dt>Anschrift</dt><dd>${esc(daten.betrieb.adresse)}</dd></div>` : ''}</dl></div>
        <div><h3>Prüfung</h3><dl class="daten"><div><dt>Art</dt><dd>${esc(p.art)}</dd></div><div><dt>Prüfer</dt><dd>${esc(p.pruefer)}${p.position ? ', ' + esc(p.position) : ''}</dd></div><div><dt>Messgerät</dt><dd>${esc(p.messgeraet || 'nicht angegeben')}</dd></div></dl></div>
      </div>
      <h3>Prüfling</h3>
      <dl class="daten p-raster">
        <div><dt>Gerätenummer</dt><dd>${esc(g.id)}</dd></div><div><dt>Bezeichnung</dt><dd>${esc(g.bezeichnung)}</dd></div>
        <div><dt>Hersteller, Typ</dt><dd>${esc([g.hersteller, g.typ].filter(Boolean).join(' ') || 'nicht angegeben')}</dd></div><div><dt>Seriennummer</dt><dd>${esc(g.seriennr || 'nicht angegeben')}</dd></div>
        <div><dt>Standort</dt><dd>${esc(g.standort)}</dd></div><div><dt>Schutzklasse</dt><dd>${esc(g.schutzklasse)}</dd></div>
      </dl>
      <h3>Sichtprüfung</h3>
      <table class="tabelle"><tbody>${SICHTPRUEFUNG.map(([k, t]) => `<tr><td>${esc(t)}</td><td class="bewertung ${p.sicht[k] ? 'gut' : 'schlecht'}" style="width:110px">${p.sicht[k] ? 'i. O.' : 'Mangel'}</td></tr>`).join('')}</tbody></table>
      <h3>Messungen</h3>
      <table class="tabelle"><thead><tr><th>Messung</th><th>Messwert</th><th>Grenzwert</th><th>Bewertung</th></tr></thead><tbody>
        ${p.auswertung.map(a => `<tr><td>${esc(a.name)} ${MESSUNGEN[a.messung].kurz}</td><td class="zahl">${zahl(a.wert)} ${a.einheit}</td><td class="zahl">${a.art === 'max' ? '≤' : '≥'} ${zahl(a.grenze)} ${a.einheit}</td><td class="bewertung ${a.ok ? 'gut' : 'schlecht'}">${a.ok ? 'i. O.' : 'nicht i. O.'}</td></tr>`).join('')}
      </tbody></table>
      <h3>Funktionsprüfung</h3>
      <table class="tabelle"><tbody><tr><td>Gerät läuft bestimmungsgemäß, Schalter und Sicherheitseinrichtungen wirken</td><td class="bewertung ${p.funktion ? 'gut' : 'schlecht'}" style="width:110px">${p.funktion ? 'i. O.' : 'nicht i. O.'}</td></tr></tbody></table>
      ${p.bemerkung ? `<h3>Bemerkung</h3><p style="margin:0">${esc(p.bemerkung)}</p>` : ''}
      <div class="p-ergebnis">
        <div class="p-box ${gut ? 'gut' : 'schlecht'}"><span>Ergebnis</span><b>${gut ? 'Bestanden' : 'Nicht bestanden'}</b>${gut ? '' : '<small>Gerät gesperrt, nicht benutzen</small>'}</div>
        <div class="p-box"><span>Nächste Prüfung</span><b>${gut ? fmt(p.naechste) : 'nach Instandsetzung'}</b></div>
      </div>
      <div class="p-unterschrift"><div>Ort, Datum</div><div>Unterschrift Prüfer (Elektrofachkraft)</div></div>
    </article>`;
  $('#drucken').onclick = () => window.print();
}

// ---------- Ablauf ----------
async function ausfuehren(fn, meldung, naechster) {
  try {
    await fn();
    await store.laden();
    const ziel = typeof naechster === 'function' ? naechster() : naechster;
    if (ziel !== undefined && location.hash !== ziel) location.hash = ziel; else route();
    if (meldung) setTimeout(() => toast(meldung), 30);
  } catch (e) { toast(e.message === 'Failed to fetch' ? 'Server nicht erreichbar. Bitte später erneut versuchen.' : e.message, true); }
}

function route() {
  if (!modus) { ansichtStart(); return; }
  const h = decodeURIComponent(location.hash.slice(1));
  const [art, wert] = h.split('=');
  if (art === 'geraet') ansichtGeraet(wert);
  else if (art === 'pruefen') ansichtPruefen(wert);
  else if (art === 'protokoll') ansichtProtokoll(wert);
  else if (art === 'bearbeiten') ansichtGeraetForm(wert);
  else if (art === 'neu') ansichtGeraetForm(null);
  else ansichtUebersicht();
  window.scrollTo(0, 0);
}

async function start() {
  modus = null; ich = null;
  if (lsGet(TOKEN_KEY)) { try { ich = await api('GET', '/ich'); modus = 'server'; lsDel(DEMO_AKTIV); } catch (e) { /* Token ungültig */ } }
  // Ohne Anmeldung startet direkt die Demo mit Beispieldaten
  if (!modus && (lsGet(DEMO_AKTIV) || !ssGet(DEMO_AUS))) modus = 'demo';
  if (modus) { try { await store.laden(); } catch (e) { toast(e.message, true); } }
  kopf();
  route();
}

$('#demoEnde').onclick = () => { lsDel(DEMO_AKTIV); ssSet(DEMO_AUS, '1'); start(); };
$('#demoReset').onclick = () => { lsDel(DEMO_KEY); ausfuehren(async () => {}, 'Demo zurückgesetzt', ''); };
window.addEventListener('hashchange', route);
window.addEventListener('storage', e => { if (e.key === TOKEN_KEY) start(); });
if (IN_SHELL) document.documentElement.classList.add('in-shell');
if (new URLSearchParams(location.search).has('demo') && !lsGet(TOKEN_KEY)) lsSet(DEMO_AKTIV, '1');
start();
