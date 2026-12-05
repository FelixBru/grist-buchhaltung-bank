/*
 * Grist Buchhaltung Bank – Custom Widget
 *
 * Zeigt eine Transaktion (Bankbuchung) an und legt per Tastatur das Gegenkonto
 * als Split an. Enter speichert und springt zur nächsten Transaktion.
 * Keine Abhängigkeiten außer der Grist-Plugin-API.
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Konfiguration
  // ---------------------------------------------------------------------------

  // Spalten der Tabelle, die das Widget anzeigt (Transactions).
  // Werden rechts im Grist-Panel zugeordnet.
  const COLUMNS = [
    { name: 'Datum', title: 'Datum', type: 'Date' },
    { name: 'Rechnungsnummer', title: 'Rechnungsnummer', type: 'Text' },
    { name: 'Betrag', title: 'Betrag', type: 'Numeric' },
    { name: 'Pruefen', title: 'Prüfen', type: 'Bool' },
    { name: 'Checked', title: 'Checked', type: 'Bool' },
    { name: 'Buchungstext', title: 'Buchungstext', type: 'Text' },
    { name: 'Notiz', title: 'Notiz', type: 'Text', optional: true,
      description: 'Freitext-Notiz zur Transaktion, z. B. "Notiz".' },
    { name: 'Splits', title: 'Splits (Referenzliste)', type: 'Any', optional: true,
      description: 'Referenzliste auf die Splits der Transaktion, z. B. "Splits". Ohne Zuordnung liest das Widget die Splits-Tabelle.' },
    { name: 'BankSplitId', title: 'Bank-Split-ID', type: 'Any', optional: true,
      description: 'ID des Bank-Splits, z. B. "bank_split_id". Ohne Zuordnung wird "is_bank_split" in Splits verwendet.' },
    { name: 'Offen', title: 'Offen (Enter-Reihenfolge)', type: 'Bool', optional: true,
      description: 'z. B. "Incomplete". Dann im Widget KEINEN Grist-Filter setzen: Das Widget bekommt alle ' +
        'Transaktionen, folgt jedem Klick in der Tabelle und springt mit Enter nur zu offenen Buchungen.' },
    { name: 'Gegenkonto', title: 'Gegenkonto (Anzeige)', type: 'Any', optional: true,
      description: 'Text mit dem Namen des Gegenkontos, z. B. "Gegenkonto".' },
  ];

  // Tabellen und Spalten außerhalb der Widget-Tabelle (über "Konfiguration öffnen" änderbar).
  const DEFAULT_CONFIG = {
    transactionsTable: 'Transactions',
    splitsTable: 'Splits',
    splitsTransactionCol: 'Transaction',
    splitsAccountCol: 'Account',
    splitsAmountCol: 'Betrag',
    splitsSignedAmountCol: 'Signed_Betrag',
    splitsIsBankCol: 'is_bank_split',
    accountsTable: 'Accounts',
    accountsNameCol: 'Kompletter_Name',
    accountsReadonlyCol: 'Schreibgeschutzt',
    accountsSignCol: 'Sign',
    accountsUsageCol: 'Splits',
    debug: '',
  };

  const CONFIG_FORM = [
    { heading: 'Transaktionen' },
    { key: 'transactionsTable', label: 'Tabelle' },
    { heading: 'Splits' },
    { key: 'splitsTable', label: 'Tabelle' },
    { key: 'splitsTransactionCol', label: 'Spalte Transaktion (Referenz)' },
    { key: 'splitsAccountCol', label: 'Spalte Konto (Referenz)' },
    { key: 'splitsAmountCol', label: 'Spalte Betrag' },
    { key: 'splitsSignedAmountCol', label: 'Spalte Betrag mit Vorzeichen' },
    { key: 'splitsIsBankCol', label: 'Spalte „ist Bank-Split“ (Ersatz für Bank-Split-ID)' },
    { heading: 'Konten' },
    { key: 'accountsTable', label: 'Tabelle' },
    { key: 'accountsNameCol', label: 'Spalte Anzeigename' },
    { key: 'accountsReadonlyCol', label: 'Spalte schreibgeschützt (leer = keine)' },
    { key: 'accountsSignCol', label: 'Spalte Vorzeichen (Sign)' },
    { key: 'accountsUsageCol', label: 'Spalte Splits (für Sortierung nach Häufigkeit)' },
    { heading: 'Fehlersuche' },
    { key: 'debug', label: 'Diagnose-Infos im Widget anzeigen', type: 'checkbox' },
  ];

  const MAX_LIST_ITEMS = 50;
  const ACCOUNTS_MAX_AGE_MS = 60 * 1000;
  const SPLITS_REFRESH_DELAY_MS = 400;

  // ---------------------------------------------------------------------------
  // Zustand
  // ---------------------------------------------------------------------------

  const state = {
    config: { ...DEFAULT_CONFIG },
    txTable: DEFAULT_CONFIG.transactionsTable,
    mappings: null,
    records: [],          // Transaktionen in der Reihenfolge des Widgets (Filter + Sortierung)
    current: null,        // angezeigte Transaktion
    lastIndex: 0,         // letzte bekannte Position von current in records …
    lastIndexFor: null,   // … und zu welcher Transaktion sie gehört
    accounts: [],             // wählbare Konten (ohne schreibgeschützte)
    allAccountsById: new Map(),
    accountsLoadedAt: 0,
    accountsLoading: null,
    // Splits-Cache: damit das hinterlegte Gegenkonto auch ohne optionale Zuordnung angezeigt wird
    splitsById: new Map(),    // id -> { tx, account, isBank }
    splitsByTx: new Map(),    // Transaktions-ID -> [Split-IDs]
    splitsLoaded: false,
    splitsLoadedAt: 0,
    splitsLoading: null,
    splitsTimer: null,
    // Eingaben
    original: { rn: '', notiz: '', gk: '' },
    rnDirty: false,
    notizDirty: false,
    gkDirty: false,
    selected: null,       // im Dropdown gewähltes Konto
    // Dropdown
    list: { open: false, items: [], index: -1 },
    busy: false,
    statusTimer: null,
    splitsError: '',
    started: false,
    pendingWrites: 0,
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    message: $('message'),
    app: $('app'),
    datum: $('datum'),
    rn: $('rechnungsnr'),
    notiz: $('notiz'),
    notizWrap: $('notiz-wrap'),
    counter: $('counter'),
    betrag: $('betrag'),
    pruefen: $('pruefen'),
    checked: $('checked'),
    status: $('status'),
    text: $('buchungstext'),
    diag: $('diag'),
    gk: $('gegenkonto'),
    list: $('gk-list'),
    settings: $('settings'),
    settingsForm: $('settings-form'),
  };

  // ---------------------------------------------------------------------------
  // Hilfsfunktionen
  // ---------------------------------------------------------------------------

  const dateFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
  const moneyFmt = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

  function formatDate(v) {
    if (v == null || v === '') return '';
    let d = null;
    if (v instanceof Date) d = v;
    else if (typeof v === 'number') d = new Date(v * 1000);           // Grist: Sekunden seit 1970
    else if (Array.isArray(v) && v[0] === 'd') d = new Date(v[1] * 1000);
    else if (typeof v === 'string') d = new Date(v);
    return d && !isNaN(d) ? dateFmt.format(d) : String(v);
  }

  function formatMoney(v) {
    return typeof v === 'number' && isFinite(v) ? moneyFmt.format(v) : '';
  }

  // Liest eine Referenzliste in allen Formaten, die Grist liefern kann:
  // [1,2] · ['L',1,2] · ['r','Splits',[1,2]] · {rowIds:[1,2]} · '[1,2]' · '1,2'
  function toIdList(v) {
    if (v == null || v === '') return [];
    if (typeof v === 'string') {
      const t = v.trim();
      if (t.startsWith('[')) {
        try { return toIdList(JSON.parse(t)); } catch (e) { return []; }
      }
      return t.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
    }
    if (typeof v === 'object' && !Array.isArray(v)) {
      if (Array.isArray(v.rowIds)) return toIdList(v.rowIds);
      return [];
    }
    if (!Array.isArray(v)) return [];
    let arr = v;
    if (arr[0] === 'L') arr = arr.slice(1);
    else if (arr[0] === 'r' && Array.isArray(arr[2])) arr = arr[2];
    return arr.map(toId).filter((n) => n > 0);
  }

  // Liest eine einzelne Referenz: 5 · '5' · ['R','Splits',5] · {rowId:5}
  function toId(v) {
    if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? v : 0;
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
    if (Array.isArray(v) && v[0] === 'R') return toId(v[2]);
    if (v && typeof v === 'object' && 'rowId' in v) return toId(v.rowId);
    return 0;
  }

  function str(v) {
    return v == null ? '' : String(v);
  }

  // Normalisiert Zeichen für die Suche, ohne die Länge zu ändern (für Hervorhebung).
  function normChar(c) {
    return c.normalize('NFD')[0].toLowerCase();
  }
  function normStr(s) {
    return Array.from(s, normChar).join('');
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  class UserError extends Error {}

  // ---------------------------------------------------------------------------
  // Grist-API laden
  // ---------------------------------------------------------------------------

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Konnte ' + src + ' nicht laden'));
      document.head.appendChild(s);
    });
  }

  // Lädt die API bevorzugt vom eigenen Grist-Server (passende Version, kein Drittanbieter),
  // sonst von docs.getgrist.com.
  async function loadGristApi() {
    if (window.grist) return;
    const candidates = [];
    try {
      if (document.referrer) candidates.push(new URL('/grist-plugin-api.js', document.referrer).href);
    } catch (e) { /* ignorieren */ }
    candidates.push('https://docs.getgrist.com/grist-plugin-api.js');
    for (const src of candidates) {
      try {
        await loadScript(src);
        if (window.grist) return;
      } catch (e) { /* nächsten Kandidaten versuchen */ }
    }
    throw new Error('Grist-Plugin-API konnte nicht geladen werden.');
  }

  // ---------------------------------------------------------------------------
  // Anzeige
  // ---------------------------------------------------------------------------

  function showMessage(html) {
    els.message.innerHTML = html;
    els.message.hidden = false;
    els.app.hidden = true;
  }

  function showApp() {
    if (!els.settings.hidden) return;
    els.message.hidden = true;
    els.app.hidden = false;
  }

  function setStatus(text, kind = '', sticky = false) {
    clearTimeout(state.statusTimer);
    els.status.textContent = text;
    els.status.className = 'status' + (kind ? ' ' + kind : '');
    els.status.title = text;
    if (text && !sticky && kind !== 'error') {
      state.statusTimer = setTimeout(() => setStatus(''), 2500);
    }
  }

  function mappingsComplete(m) {
    return !!m && COLUMNS.every((c) => c.optional || m[c.name]);
  }

  function toTx(raw) {
    const m = state.mappings || {};
    const v = (name) => (m[name] ? raw[m[name]] : undefined);
    const tx = {
      id: raw.id,
      rawSplits: v('Splits'),
      rawBank: v('BankSplitId'),
      refSplits: toIdList(v('Splits')),
      mappedBankId: toId(v('BankSplitId')),
      offen: m.Offen ? !!v('Offen') : true,
      datum: v('Datum'),
      rn: str(v('Rechnungsnummer')),
      notiz: str(v('Notiz')),
      betrag: v('Betrag'),
      pruefen: !!v('Pruefen'),
      checked: !!v('Checked'),
      text: str(v('Buchungstext')),
      gegenkonto: str(v('Gegenkonto')),
    };
    return withSplits(tx);
  }

  // Ermittelt Splits, Bank-Split und Gegen-Splits einer Transaktion.
  // fresh = nur die gerade frisch geladene Splits-Tabelle verwenden (vor dem Schreiben).
  function withSplits(tx, fresh = false) {
    const cached = state.splitsLoaded ? (state.splitsByTx.get(tx.id) || []) : null;
    let splits, source;
    if (fresh && cached) { splits = cached; source = 'Splits-Tabelle (frisch)'; }
    else if (tx.refSplits.length) { splits = tx.refSplits; source = 'Spalte Splits'; }
    else if (cached) { splits = cached; source = 'Splits-Tabelle'; }
    else { splits = []; source = 'noch nicht geladen'; }
    let bankId = splits.includes(tx.mappedBankId) ? tx.mappedBankId : 0;
    if (!bankId) bankId = splits.find((id) => state.splitsById.get(id) && state.splitsById.get(id).isBank) || 0;
    return { ...tx, splits, splitSource: source, bankId, counters: splits.filter((id) => id !== bankId) };
  }

  // Name des hinterlegten Gegenkontos (nur bei genau einem Gegen-Split), sonst ''.
  // Quelle 1: Splits-Cache + Kontenliste (genau der Name aus der Auswahlliste).
  // Quelle 2: zugeordnete Anzeige-Spalte "Gegenkonto".
  function gkDisplay(tx) {
    if (tx.counters.length !== 1) return '';
    // 1. Live-Wert aus Grist (Spalte "Gegenkonto"), ist immer aktuell
    const live = tx.gegenkonto.trim();
    if (live && !/^\d+ Gegenkonten$/.test(live)) return live;
    // 2. Splits-Cache + Kontenliste
    const split = state.splitsById.get(tx.counters[0]);
    const acc = split && state.allAccountsById.get(split.account);
    return acc ? acc.name : '';
  }

  function openRecords() {
    return state.records.filter((r) => r.offen);
  }

  function updateCounter() {
    const all = state.current ? state.records.findIndex((r) => r.id === state.current.id) : -1;
    if (all >= 0) { state.lastIndex = all; state.lastIndexFor = state.current.id; }
    const open = openRecords();
    const idx = state.current ? open.findIndex((r) => r.id === state.current.id) : -1;
    els.counter.textContent = `${idx >= 0 ? idx + 1 : '–'} / ${open.length} offen`;
  }

  // Zeigt eine Transaktion an. isNew = andere Transaktion als bisher (Eingaben zurücksetzen).
  function render(tx, isNew) {
    state.current = tx;
    els.datum.textContent = formatDate(tx.datum);
    els.betrag.textContent = formatMoney(tx.betrag);
    els.betrag.classList.toggle('negative', typeof tx.betrag === 'number' && tx.betrag < 0);
    els.pruefen.checked = tx.pruefen;
    els.checked.checked = tx.checked;
    els.text.textContent = tx.text;

    const multi = tx.counters.length > 1;
    els.gk.disabled = multi;
    els.gk.placeholder = multi
      ? `${tx.counters.length} Gegenkonten – bitte in der Splits-Tabelle bearbeiten`
      : (tx.counters.length === 1 && !gkDisplay(tx) && !(state.splitsLoaded && state.accountsLoadedAt)
        ? 'Gegenkonto wird geladen …' : 'Konto suchen …');

    if (isNew) {
      closeList();
      state.rnDirty = false;
      state.notizDirty = false;
      state.gkDirty = false;
      state.selected = null;
      els.gk.classList.remove('invalid');
      if (els.status.classList.contains('error')) setStatus('');
    }
    if (!state.rnDirty) {
      state.original.rn = tx.rn;
      if (els.rn.value !== tx.rn) els.rn.value = tx.rn;
    }
    const hasNotiz = notizMapped();
    els.notiz.disabled = !hasNotiz;
    els.notiz.placeholder = hasNotiz ? '' : 'Spalte „Notiz“ im Panel zuordnen';
    if (!state.notizDirty) {
      const n = hasNotiz ? tx.notiz : '';
      state.original.notiz = n;
      if (els.notiz.value !== n) els.notiz.value = n;
    }
    if (!state.gkDirty) {
      const g = gkDisplay(tx);
      state.original.gk = g;
      if (els.gk.value !== g) {
        els.gk.value = g;
        // Nachgeladener Name: markiert lassen, damit Tippen ihn ersetzt statt anzuhängen.
        if (document.activeElement === els.gk) els.gk.select();
      }
    }
    updateCounter();
    renderDiag();
    showApp();
    if (isNew) focusDefault();
  }

  // Zeigt, was das Widget über die aktuelle Transaktion weiß (Einstellungen → Fehlersuche).
  function renderDiag() {
    if (!state.config.debug || !state.current) { els.diag.hidden = true; return; }
    const tx = state.current;
    const acc = (id) => { const a = state.allAccountsById.get(id); return a ? a.name : `Konto #${id} (nicht gefunden)`; };
    const lines = [
      `Transaktion #${tx.id}   offen: ${tx.offen ? 'ja' : 'nein'}   Widget-Zeilen: ${state.records.length} (offen: ${openRecords().length})`,
      `Zuordnungen: ${JSON.stringify(state.mappings)}`,
      `Spalte Splits (roh): ${JSON.stringify(tx.rawSplits)}   Bank-Split-ID (roh): ${JSON.stringify(tx.rawBank)}`,
      `Splits laut ${tx.splitSource}: ${JSON.stringify(tx.splits)}   Bank-Split: ${tx.bankId || '–'}`,
      ...tx.splits.map((id) => {
        const sp = state.splitsById.get(id);
        return `  Split #${id}: ` + (sp ? `${acc(sp.account)}${sp.isBank ? '  [Bank]' : ''}${id === tx.bankId ? '  ← Bank-Split' : ''}` : 'nicht in der geladenen Splits-Tabelle');
      }),
      `Gegen-Splits: ${JSON.stringify(tx.counters)}   angezeigt: "${gkDisplay(tx)}"   Anzeige-Spalte: "${tx.gegenkonto}"`,
      `Geladen: ${state.splitsById.size} Splits, ${state.allAccountsById.size} Konten` +
        (state.splitsError ? `   Fehler Splits: ${state.splitsError}` : ''),
    ];
    els.diag.textContent = lines.join('\n');
    els.diag.hidden = false;
  }

  function notizMapped() {
    return !!(state.mappings && state.mappings.Notiz);
  }

  // Tab-Reihenfolge: Gegenkonto → Rechnungsnummer → Notiz → (von vorn). Gesperrte Felder werden übersprungen.
  function focusCycle(from, direction) {
    const order = [els.gk, els.rn, els.notiz].filter((el) => !el.disabled);
    if (!order.length) return;
    const i = order.indexOf(from);
    const next = order[((i < 0 ? 0 : i + direction) + order.length) % order.length];
    next.focus();
    next.select();
  }

  function focusDefault() {
    if (!document.hasFocus()) return;  // Fokus nicht aus Grist herausziehen
    const target = els.gk.disabled ? els.rn : els.gk;
    target.focus();
    target.select();
  }

  // ---------------------------------------------------------------------------
  // Konten und Suche
  // ---------------------------------------------------------------------------

  async function loadAccounts(force = false) {
    if (!force && state.accounts.length && Date.now() - state.accountsLoadedAt < ACCOUNTS_MAX_AGE_MS) return;
    if (state.accountsLoading) return state.accountsLoading;
    const c = state.config;
    state.accountsLoading = (async () => {
      try {
        const d = await grist.docApi.fetchTable(c.accountsTable);
        const col = (name) => (name && d[name]) || [];
        const names = col(c.accountsNameCol), ro = col(c.accountsReadonlyCol),
          sign = d[c.accountsSignCol], usage = col(c.accountsUsageCol);
        if (!d[c.accountsNameCol]) throw new UserError(`Spalte „${c.accountsNameCol}“ in „${c.accountsTable}“ nicht gefunden.`);
        const all = d.id.map((id, i) => {
          const name = str(names[i]).trim();
          return {
            id,
            name,
            norm: normStr(name),
            readonly: !!ro[i],
            sign: sign ? sign[i] : undefined,
            usage: toIdList(usage[i]).length,
          };
        }).filter((a) => a.name);
        state.allAccountsById = new Map(all.map((a) => [a.id, a]));
        state.accounts = all.filter((a) => !a.readonly);
        state.accountsLoadedAt = Date.now();
        rerenderCurrent();
      } catch (e) {
        setStatus('Konten konnten nicht geladen werden: ' + e.message, 'error');
      } finally {
        state.accountsLoading = null;
      }
    })();
    return state.accountsLoading;
  }

  // Lädt Transaktion, Konto und Bank-Kennzeichen aller Splits.
  async function loadSplits(force = false) {
    if (state.splitsLoading) {
      await state.splitsLoading;
      if (!force) return;
    }
    const c = state.config;
    state.splitsLoading = (async () => {
      try {
        const d = await grist.docApi.fetchTable(c.splitsTable);
        const txCol = d[c.splitsTransactionCol], accCol = d[c.splitsAccountCol];
        if (!txCol || !accCol) throw new UserError(`Spalten „${c.splitsTransactionCol}“/„${c.splitsAccountCol}“ in „${c.splitsTable}“ nicht gefunden.`);
        const bankCol = (c.splitsIsBankCol && d[c.splitsIsBankCol]) || [];
        const signedCol = (c.splitsSignedAmountCol && d[c.splitsSignedAmountCol]) || [];
        const byId = new Map(), byTx = new Map();
        d.id.forEach((id, i) => {
          const tx = toId(txCol[i]);
          byId.set(id, { tx, account: toId(accCol[i]), isBank: !!bankCol[i], signed: signedCol[i] });
          if (tx) {
            if (!byTx.has(tx)) byTx.set(tx, []);
            byTx.get(tx).push(id);
          }
        });
        state.splitsById = byId;
        state.splitsByTx = byTx;
        state.splitsLoaded = true;
        state.splitsLoadedAt = Date.now();
        state.splitsError = '';
        rerenderCurrent();
      } catch (e) {
        state.splitsError = e.message;
        setStatus('Splits konnten nicht geladen werden: ' + e.message, 'error');
      } finally {
        state.splitsLoading = null;
      }
    })();
    return state.splitsLoading;
  }

  function scheduleSplitsRefresh(delay = SPLITS_REFRESH_DELAY_MS) {
    clearTimeout(state.splitsTimer);
    state.splitsTimer = setTimeout(loadSplits, delay);
  }

  // Aktuelle Transaktion mit frischen Cache-Daten neu anzeigen (Eingaben bleiben unberührt).
  function rerenderCurrent() {
    if (!state.current || state.busy) return;
    const fresh = state.records.find((r) => r.id === state.current.id);
    // Rohdaten neu auswerten, damit Cache-Fallbacks greifen
    render(withSplits(fresh || state.current), false);
  }

  function byUsage(a, b) {
    return b.usage - a.usage || a.name.localeCompare(b.name, 'de', { numeric: true });
  }

  function search(query) {
    const tokens = normStr(query).split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      return { tokens, items: [...state.accounts].sort(byUsage).slice(0, MAX_LIST_ITEMS) };
    }
    const scored = [];
    for (const a of state.accounts) {
      let score = 0, ok = true;
      for (const t of tokens) {
        const pos = a.norm.indexOf(t);
        if (pos < 0) { ok = false; break; }
        if (pos === 0) score += 100;                                   // Anfang (Kontonummer)
        else if (/[\s\-_/.(]/.test(a.norm[pos - 1])) score += 10;      // Wortanfang
        else score += 1;
      }
      if (ok) scored.push({ a, score });
    }
    scored.sort((x, y) => y.score - x.score || byUsage(x.a, y.a));
    return { tokens, items: scored.slice(0, MAX_LIST_ITEMS).map((s) => s.a) };
  }

  function highlight(name, norm, tokens) {
    const mask = new Array(name.length).fill(false);
    for (const t of tokens) {
      let from = 0, pos;
      while ((pos = norm.indexOf(t, from)) >= 0) {
        for (let i = pos; i < pos + t.length; i++) mask[i] = true;
        from = pos + t.length;
      }
    }
    let out = '', open = false;
    for (let i = 0; i < name.length; i++) {
      if (mask[i] && !open) { out += '<mark>'; open = true; }
      if (!mask[i] && open) { out += '</mark>'; open = false; }
      out += escapeHtml(name[i]);
    }
    return out + (open ? '</mark>' : '');
  }

  // ---------------------------------------------------------------------------
  // Dropdown
  // ---------------------------------------------------------------------------

  function openList(query) {
    const { tokens, items } = search(query);
    state.list = { open: true, items, index: items.length ? 0 : -1 };
    els.list.innerHTML = items.length
      ? items.map((a, i) => `<li role="option" data-i="${i}" id="gk-opt-${i}">${highlight(a.name, a.norm, tokens)}</li>`).join('')
      : `<li class="empty">${state.accounts.length ? 'Kein passendes Konto' : 'Konten werden geladen …'}</li>`;
    els.list.hidden = false;
    els.gk.setAttribute('aria-expanded', 'true');
    placeList();
    markActive();
  }

  function closeList() {
    state.list = { open: false, items: [], index: -1 };
    els.list.hidden = true;
    els.list.innerHTML = '';
    els.gk.setAttribute('aria-expanded', 'false');
    els.gk.removeAttribute('aria-activedescendant');
  }

  // Öffnet die Liste nach oben, wenn unten zu wenig Platz ist.
  function placeList() {
    const r = els.gk.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const up = below < 160 && above > below;
    els.list.classList.toggle('up', up);
    els.list.style.maxHeight = Math.max(80, Math.min(320, up ? above : below)) + 'px';
  }

  function markActive() {
    const { index } = state.list;
    els.list.querySelectorAll('li[data-i]').forEach((li) => {
      const active = Number(li.dataset.i) === index;
      li.classList.toggle('active', active);
      li.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) {
        li.scrollIntoView({ block: 'nearest' });
        els.gk.setAttribute('aria-activedescendant', li.id);
      }
    });
  }

  function moveActive(delta) {
    const n = state.list.items.length;
    if (!n) return;
    state.list.index = (state.list.index + delta + n) % n;
    markActive();
  }

  function chooseActive() {
    const a = state.list.items[state.list.index];
    if (!a) return false;
    state.selected = a;
    state.gkDirty = els.gk.value !== a.name || state.gkDirty;
    els.gk.value = a.name;
    els.gk.classList.remove('invalid');
    closeList();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Speichern
  // ---------------------------------------------------------------------------

  function isDirty() {
    return state.rnDirty || state.notizDirty || state.gkDirty;
  }

  function snapshot() {
    return {
      rnDirty: state.rnDirty,
      rn: els.rn.value,
      notizDirty: state.notizDirty && notizMapped(),
      notiz: els.notiz.value,
      gkDirty: state.gkDirty,
      gk: els.gk.value.trim(),
      selected: state.selected,
      originalGk: state.original.gk,
    };
  }

  // Ermittelt das gewählte Konto. null = keine Änderung am Gegenkonto.
  function resolveAccount(snap) {
    if (!snap.gkDirty || !snap.gk || snap.gk === snap.originalGk) return { ok: true, account: null };
    if (snap.selected && snap.selected.name === snap.gk) return { ok: true, account: snap.selected };
    const t = normStr(snap.gk);
    const exact = state.accounts.find((a) => a.norm === t);
    if (exact) return { ok: true, account: exact };
    return { ok: false };
  }

  // Betrag für den Gegen-Split so, dass die Transaktion ausgeglichen ist
  // (gleiche Rechnung wie die Trigger-Formel _default_Betrag).
  async function balancedAmount(tx, splitId, account) {
    if (typeof account.sign !== 'boolean') return null;
    const known = (id) => { const sp = state.splitsById.get(id); return sp && typeof sp.signed === 'number'; };
    if (tx.splits.some((id) => id !== splitId && !known(id))) await loadSplits(true);  // selten nötig
    let sum = 0;
    for (const id of tx.splits) {
      if (id === splitId) continue;
      const sp = state.splitsById.get(id);
      if (!sp || typeof sp.signed !== 'number') return null;  // unbekannt: Betrag nicht anfassen
      sum += sp.signed;
    }
    const amount = -sum * (account.sign ? 1 : -1);
    return Math.round(amount * 1e6) / 1e6 + 0;  // +0 macht aus -0 eine 0
  }

  // Prüft die Eingaben und baut die Grist-Aktionen für eine Transaktion.
  // Im Normalfall ohne Nachladen: Splits und Bank-Split kommen live von Grist.
  async function buildActions(tx, snap, { strict }) {
    const c = state.config, m = state.mappings;
    const actions = [];
    // Nur wenn Grist die Splits nicht selbst liefert (Zuordnung fehlt) oder der Bank-Split
    // nicht erkennbar ist, die Splits-Tabelle frisch lesen.
    if (snap.gkDirty && resolveAccount(snap).account && !(tx.refSplits.length && tx.bankId)) {
      await loadSplits(true);
      if (!state.splitsLoaded) throw new Error('Splits-Tabelle konnte nicht gelesen werden.');
      tx = withSplits(tx, true);
    }

    const txFields = {};
    if (snap.rnDirty && snap.rn !== tx.rn) txFields[m.Rechnungsnummer] = snap.rn;
    if (snap.notizDirty && snap.notiz !== tx.notiz) txFields[m.Notiz] = snap.notiz;
    if (Object.keys(txFields).length) {
      actions.push(['UpdateRecord', state.txTable, tx.id, txFields]);
    }

    const res = resolveAccount(snap);
    if (!res.ok && strict) {
      throw new UserError(`Konto „${snap.gk}“ nicht gefunden – bitte aus der Liste wählen.`);
    }
    if (res.ok && res.account) {
      if (tx.splits.length && !tx.bankId) {
        // Ohne erkannten Bank-Split könnte sonst der Bank-Split selbst umgebucht werden.
        throw new UserError('Bank-Split dieser Transaktion nicht erkannt – Gegenkonto nicht geändert. ' +
          'Bitte Einstellungen → Fehlersuche prüfen.');
      }
      if (tx.counters.length > 1) {
        throw new UserError(`Diese Transaktion hat ${tx.counters.length} Gegenkonten – bitte in der Splits-Tabelle bearbeiten.`);
      }
      if (tx.counters.length === 0) {
        // Betrag füllt die Trigger-Formel in Splits.
        actions.push(['AddRecord', c.splitsTable, null, {
          [c.splitsTransactionCol]: tx.id,
          [c.splitsAccountCol]: res.account.id,
        }]);
      } else if (tx.counters.length === 1) {
        const splitId = tx.counters[0];
        const fields = { [c.splitsAccountCol]: res.account.id };
        try {
          const amount = await balancedAmount(tx, splitId, res.account);
          if (amount !== null) fields[c.splitsAmountCol] = amount;
        } catch (e) { /* Betrag bleibt unverändert */ }
        actions.push(['UpdateRecord', c.splitsTable, splitId, fields]);
      }
    }

    return actions;
  }

  // Schreibt die Aktionen in einem Schritt (ein Rückgängig-Schritt in Grist)
  // und hält den Splits-Cache ohne Nachladen aktuell.
  async function applyActions(tx, actions) {
    if (!actions.length) return 0;
    const result = await grist.docApi.applyUserActions(actions);
    const c = state.config;
    const ret = result && Array.isArray(result.retValues) ? result.retValues : [];
    let unknown = false;
    actions.forEach(([type, table, id, fields], i) => {
      if (table !== c.splitsTable) return;
      if (type === 'UpdateRecord' && state.splitsById.has(id)) {
        const sp = state.splitsById.get(id);
        if (c.splitsAccountCol in fields) sp.account = fields[c.splitsAccountCol];
        if (c.splitsAmountCol in fields) {
          const acc = state.allAccountsById.get(sp.account);
          sp.signed = acc && typeof acc.sign === 'boolean' ? fields[c.splitsAmountCol] * (acc.sign ? 1 : -1) : undefined;
        }
      } else if (type === 'AddRecord' && typeof ret[i] === 'number') {
        state.splitsById.set(ret[i], { tx: tx.id, account: fields[c.splitsAccountCol], isBank: false, signed: undefined });
        if (!state.splitsByTx.has(tx.id)) state.splitsByTx.set(tx.id, []);
        state.splitsByTx.get(tx.id).push(ret[i]);
      } else {
        unknown = true;
      }
    });
    if (unknown) scheduleSplitsRefresh(3000);  // ruhig im Hintergrund, nicht beim Weitertippen
    return actions.length;
  }

  async function commit(tx, snap, opts) {
    return applyActions(tx, await buildActions(tx, snap, opts));
  }

  function describeTx(tx) {
    const text = tx.text.length > 30 ? tx.text.slice(0, 30) + '…' : tx.text;
    return `${formatDate(tx.datum)} ${formatMoney(tx.betrag)} ${text}`.trim();
  }

  // direction: +1 = nächste, -1 = vorherige Transaktion
  function neighbourRecord(tx, direction) {
    const recs = state.records;
    const idx = recs.findIndex((r) => r.id === tx.id);
    if (idx >= 0) {
      // nächste offene Buchung in dieser Richtung (ohne Zuordnung "Offen" sind alle offen)
      for (let i = idx + direction; i >= 0 && i < recs.length; i += direction) {
        if (recs[i].offen) return recs[i];
      }
      return null;
    }
    // Aktuelle Transaktion ist gerade aus der Liste gefallen: Nachbarn über die alte Position finden
    // (die nachgerückte steht jetzt auf derselben Position, die vorherige eine davor).
    if (state.lastIndexFor === tx.id) {
      for (let i = direction > 0 ? state.lastIndex : state.lastIndex - 1; i >= 0 && i < recs.length; i += direction) {
        if (recs[i].offen) return recs[i];
      }
    }
    return null;  // Transaktion war nie in der Liste des Widgets (z. B. anders gefiltert)
  }

  // Enter: speichern und zur nächsten Transaktion, Shift+Enter: zur vorherigen.
  async function submit(direction = 1) {
    if (state.busy || !state.current) return;
    if (state.list.open && state.list.index >= 0) chooseActive();
    else closeList();

    const tx = state.current;
    const snap = snapshot();
    const next = neighbourRecord(tx, direction);

    state.busy = true;
    let actions;
    try {
      actions = await buildActions(tx, snap, { strict: true });   // prüft Konto, Bank-Split usw.
    } catch (e) {
      state.busy = false;
      if (e instanceof UserError) {
        els.gk.classList.add('invalid');
        els.gk.focus();
        els.gk.select();
      }
      setStatus(e instanceof UserError ? e.message : 'Fehler beim Speichern: ' + e.message, 'error');
      return;
    }
    state.busy = false;
    const n = actions.length;

    // Schreiben läuft parallel zum Weiterspringen. Schlägt es fehl, bleibt eine rote Meldung
    // mit der betroffenen Buchung stehen.
    if (n) {
      state.pendingWrites++;
      applyActions(tx, actions)
        .then(() => { if (!els.status.classList.contains('error')) setStatus('Gespeichert ✓', 'ok'); })
        .catch((e) => setStatus(`Nicht gespeichert – ${describeTx(tx)}: ${e.message}`, 'error'))
        .finally(() => { state.pendingWrites--; });
    }

    if (next && next.id !== tx.id) {
      render(next, true);
      focusDefault();
      grist.setCursorPos({ rowId: next.id }).catch(() => { /* Widget zeigt trotzdem die nächste */ });
    } else {
      state.rnDirty = false;
      state.notizDirty = false;
      state.gkDirty = false;
      state.selected = null;
      const inList = state.records.some((r) => r.id === tx.id) || state.lastIndexFor === tx.id;
      const where = !inList ? 'nicht in der Liste des Widgets'
        : (direction > 0 ? 'Ende der Liste' : 'Anfang der Liste');
      setStatus(n ? 'Gespeichert ✓ – ' + where : where[0].toUpperCase() + where.slice(1), 'ok');
      focusDefault();
    }
  }

  // Ungespeicherte Änderungen sichern, wenn der Fokus das Widget verlässt
  // oder in Grist eine andere Transaktion gewählt wird.
  async function autosave(tx) {
    if (!tx || !isDirty() || state.busy) return;
    const snap = snapshot();
    state.rnDirty = false;
    state.notizDirty = false;
    state.gkDirty = false;
    state.selected = null;
    try {
      const n = await commit(tx, snap, { strict: false });
      if (n) setStatus('Änderungen gespeichert ✓', 'ok');
      if (state.current && state.current.id === tx.id) {
        state.original.rn = snap.rn;
        if (snap.notizDirty) state.original.notiz = snap.notiz;
        const res = resolveAccount(snap);
        if (res.ok && res.account) state.original.gk = res.account.name;
      }
    } catch (e) {
      setStatus('Nicht gespeichert: ' + e.message, 'error');
    }
  }

  async function saveToggle(colName, checked, input) {
    const tx = state.current;
    if (!tx) return;
    try {
      await grist.docApi.applyUserActions([
        ['UpdateRecord', state.txTable, tx.id, { [state.mappings[colName]]: checked }],
      ]);
    } catch (e) {
      input.checked = !checked;
      setStatus('Fehler beim Speichern: ' + e.message, 'error');
    }
  }

  // ---------------------------------------------------------------------------
  // Tastatur und Maus
  // ---------------------------------------------------------------------------

  function onGkKeyDown(e) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!state.list.open) { loadAccounts(); openList(els.gk.value === state.original.gk ? '' : els.gk.value); }
        else moveActive(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (state.list.open) moveActive(-1);
        break;
      case 'Enter':
        e.preventDefault();
        submit(e.shiftKey ? -1 : 1);
        break;
      case 'Tab':
        e.preventDefault();
        if (state.list.open && state.gkDirty) chooseActive();
        else closeList();
        focusCycle(els.gk, e.shiftKey ? -1 : 1);
        break;
      case 'Escape':
        e.preventDefault();
        if (state.list.open) closeList();
        else {
          els.gk.value = state.original.gk;
          state.gkDirty = false;
          state.selected = null;
          els.gk.classList.remove('invalid');
          els.gk.select();
        }
        break;
    }
  }

  function onGkInput() {
    state.gkDirty = els.gk.value.trim() !== state.original.gk;
    state.selected = null;
    els.gk.classList.remove('invalid');
    if (els.status.classList.contains('error')) setStatus('');
    if (els.gk.value.trim()) {
      if (!state.accounts.length) loadAccounts().then(() => { if (state.list.open) openList(els.gk.value); });
      openList(els.gk.value);
    } else {
      closeList();
    }
  }

  // Tastatur für einfache Textfelder (Rechnungsnummer, Notiz).
  function textFieldKeyDown(el, key) {
    return (e) => {
      switch (e.key) {
        case 'Tab':
          e.preventDefault();
          focusCycle(el, e.shiftKey ? -1 : 1);
          break;
        case 'Enter':
          e.preventDefault();
          submit(e.shiftKey ? -1 : 1);
          break;
        case 'Escape':
          e.preventDefault();
          el.value = state.original[key];
          state[key + 'Dirty'] = false;
          el.select();
          break;
      }
    };
  }

  function bindEvents() {
    els.gk.addEventListener('keydown', onGkKeyDown);
    els.gk.addEventListener('input', onGkInput);
    els.gk.addEventListener('focus', () => {
      loadAccounts();
      // Halb getipptes Konto: Vorschlagsliste beim Zurückkommen wieder öffnen
      if (state.gkDirty && !state.selected && els.gk.value.trim()) openList(els.gk.value);
    });
    els.gk.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== els.gk) closeList(); }, 0));

    els.rn.addEventListener('keydown', textFieldKeyDown(els.rn, 'rn'));
    els.rn.addEventListener('input', () => { state.rnDirty = els.rn.value !== state.original.rn; });
    els.notiz.addEventListener('keydown', textFieldKeyDown(els.notiz, 'notiz'));
    els.notiz.addEventListener('input', () => { state.notizDirty = els.notiz.value !== state.original.notiz; });

    // Klick in die Liste: Konto übernehmen, Fokus bleibt im Feld.
    els.list.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const li = e.target.closest('li[data-i]');
      if (!li) return;
      state.list.index = Number(li.dataset.i);
      chooseActive();
      els.gk.focus();
    });

    els.pruefen.addEventListener('change', () => saveToggle('Pruefen', els.pruefen.checked, els.pruefen));
    els.checked.addEventListener('change', () => saveToggle('Checked', els.checked.checked, els.checked));

    // Klick irgendwo ins Widget (außer auf Bedienelemente): Fokus ins Gegenkonto.
    els.app.addEventListener('mouseup', (e) => {
      if (e.target.closest('input, label, li, button')) return;
      if (window.getSelection && String(window.getSelection())) return;  // Text markieren erlauben
      focusDefault();
    });

    // Schalter per Tastatur: Mac ⌃P / ⌃C, sonst Strg+Alt+P / Strg+Alt+C
    // (auf Windows/Linux sind Strg+P und Strg+C Drucken und Kopieren).
    document.addEventListener('keydown', (e) => {
      if (els.app.hidden || !state.current) return;
      const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
      const mods = mac ? (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey)
                       : (e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey);
      if (!mods) return;
      const key = e.code === 'KeyP' ? 'p' : e.code === 'KeyC' ? 'c' : '';
      if (!key) return;
      e.preventDefault();
      e.stopPropagation();
      const [input, col, label] = key === 'p'
        ? [els.pruefen, 'Pruefen', 'Prüfen'] : [els.checked, 'Checked', 'Checked'];
      input.checked = !input.checked;
      setStatus(`${label}: ${input.checked ? 'an' : 'aus'}`, 'ok');
      saveToggle(col, input.checked, input);
    }, true);

    // Tab außerhalb der Felder holt den Fokus zurück ins Widget-Feld.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && ![els.gk, els.rn, els.notiz].includes(e.target) && !els.app.hidden) {
        e.preventDefault();
        focusDefault();
      }
    });

    // Zurück ins Widget nach längerer Pause: Splits-Cache auffrischen (z. B. nach Änderungen in der Splits-Tabelle).
    window.addEventListener('focus', () => {
      if (state.splitsLoaded && Date.now() - state.splitsLoadedAt > 60 * 1000) scheduleSplitsRefresh(300);
    });

    // Fokus verlässt das Widget (Klick in Grist): Änderungen sichern.
    window.addEventListener('blur', () => { closeList(); autosave(state.current); });
  }

  // ---------------------------------------------------------------------------
  // Einstellungen
  // ---------------------------------------------------------------------------

  function showSettings() {
    const c = state.config;
    els.settingsForm.innerHTML = CONFIG_FORM.map((f) => f.heading
      ? `<h3>${escapeHtml(f.heading)}</h3>`
      : f.type === 'checkbox'
      ? `<label for="cfg-${f.key}">${escapeHtml(f.label)}</label>
         <input type="checkbox" id="cfg-${f.key}" data-key="${f.key}" ${c[f.key] ? 'checked' : ''}>`
      : `<label for="cfg-${f.key}">${escapeHtml(f.label)}</label>
         <input type="text" id="cfg-${f.key}" data-key="${f.key}" value="${escapeHtml(str(c[f.key]))}"
                placeholder="${escapeHtml(DEFAULT_CONFIG[f.key])}" spellcheck="false">`
    ).join('');
    els.app.hidden = true;
    els.message.hidden = true;
    els.settings.hidden = false;
  }

  function hideSettings() {
    els.settings.hidden = true;
    if (state.current) showApp();
    else showMessage('Lade …');
  }

  function bindSettings() {
    $('settings-cancel').addEventListener('click', hideSettings);
    $('settings-reset').addEventListener('click', () => {
      els.settingsForm.querySelectorAll('input[data-key]').forEach((i) => {
        if (i.type === 'checkbox') i.checked = !!DEFAULT_CONFIG[i.dataset.key];
        else i.value = DEFAULT_CONFIG[i.dataset.key];
      });
    });
    $('settings-save').addEventListener('click', async () => {
      const opts = {};
      els.settingsForm.querySelectorAll('input[data-key]').forEach((i) => {
        opts[i.dataset.key] = i.type === 'checkbox' ? (i.checked ? 'ja' : '') : i.value.trim();
      });
      try {
        await grist.setOptions({ config: opts });
        applyConfig(opts);
        hideSettings();
        setStatus('Einstellungen gespeichert ✓', 'ok');
      } catch (e) {
        alert('Einstellungen konnten nicht gespeichert werden: ' + e.message);
      }
    });
  }

  function applyConfig(cfg) {
    const merged = { ...DEFAULT_CONFIG };
    if (cfg) for (const k of Object.keys(DEFAULT_CONFIG)) if (typeof cfg[k] === 'string') merged[k] = cfg[k];
    // Leere Werte: nur bei optionalen Spalten erlaubt, sonst Standard.
    for (const k of Object.keys(merged)) {
      if (!merged[k] && !['accountsReadonlyCol', 'accountsSignCol', 'accountsUsageCol', 'splitsIsBankCol', 'debug'].includes(k)) merged[k] = DEFAULT_CONFIG[k];
    }
    state.config = merged;
    state.txTable = merged.transactionsTable;
    state.accountsLoadedAt = 0;
    loadAccounts(true);
    loadSplits();
    renderDiag();
  }

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------

  async function main() {
    bindEvents();
    bindSettings();

    if (window.top === window && !window.__GRIST_MOCK__) {
      showMessage('<strong>Dieses Widget läuft nur in Grist.</strong><br>' +
        'Füge in Grist ein Widget vom Typ „Benutzerdefiniert“ hinzu und trage die URL dieser Seite ein.');
      return;
    }

    try {
      await loadGristApi();
    } catch (e) {
      showMessage('<strong>Grist-API nicht erreichbar.</strong><br>' + escapeHtml(e.message));
      return;
    }

    grist.ready({
      requiredAccess: 'full',
      allowSelectBy: true,
      columns: COLUMNS,
      onEditOptions: showSettings,
    });

    grist.onOptions((options) => {
      applyConfig(options && options.config);
    });

    grist.onRecords((rows, mappings) => {
      state.mappings = mappings || null;
      if (!mappingsComplete(state.mappings)) {
        const missing = COLUMNS.filter((c) => !c.optional && !(state.mappings && state.mappings[c.name])).map((c) => c.title);
        showMessage('<strong>Bitte Spalten zuordnen.</strong><br>Rechts im Grist-Panel (Widget → Spalten) fehlt noch: ' +
          escapeHtml(missing.join(', ')));
        return;
      }
      state.records = rows.map(toTx);
      if (!state.splitsLoaded) loadSplits();
      else if (state.current && state.current.splits.some((id) => !state.splitsById.has(id))) scheduleSplitsRefresh(1500);
      if (!state.records.length) {
        state.current = null;
        showMessage('<strong>Keine offenen Transaktionen.</strong> 🎉');
        return;
      }
      if (!state.current && !state.started && state.mappings.Offen) {
        // Start: erste offene Buchung zeigen
        const first = openRecords()[0];
        if (first) {
          state.started = true;
          render(first, true);
          grist.setCursorPos({ rowId: first.id }).catch(() => {});
        }
      }
      if (state.current) {
        const fresh = state.records.find((r) => r.id === state.current.id);
        if (fresh) render(fresh, false);
        else updateCounter();
        showApp();
      }
    }, { includeColumns: 'normal' });

    grist.onRecord((raw, mappings) => {
      if (!raw) return;
      if (mappings) state.mappings = mappings;
      if (!mappingsComplete(state.mappings)) return;
      const tx = toTx(raw);
      if (state.busy) return;  // Während des Speicherns steuert submit() die Navigation.
      if (!state.started && state.mappings.Offen && !tx.offen && state.records.length) {
        // Beim Laden steht Grists Cursor oft auf einer fertigen Buchung: zur ersten offenen springen.
        const first = openRecords()[0];
        if (first) {
          state.started = true;
          render(first, true);
          grist.setCursorPos({ rowId: first.id }).catch(() => {});
          return;
        }
      }
      state.started = true;
      if (!state.current || tx.id !== state.current.id) {
        if (state.current && isDirty()) autosave(state.current);
        render(tx, true);
      } else {
        render(tx, false);
      }
    }, { includeColumns: 'normal' });
  }

  main();
})();
