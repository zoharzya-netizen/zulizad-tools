/* Zulizad Simple Inventory, Barcode Scanner, Photo Capture & Pricing */
(function () {
  'use strict';

  const STORAGE_KEY = 'zulizad_inventory_v2';
  const DRAFT_KEY = 'zulizad_rec_draft_v2';
  const OLD_STORAGE_KEY = 'zulizad_inventory_v1';
  const CLOUD_API = 'https://zulizad-inventory-api.najmi-voice-worker.workers.dev';
  const CLOUD_KEY_STORE = 'zulizad_cloud_key_v1';
  const CLOUD_SYNC_STORE = 'zulizad_cloud_sync_at_v1';
  const VAT_RATE = 0.18;

  function readCloudKey() {
    const pick = (str) => {
      if (!str) return '';
      const m = str.match(/(?:^|[#?&])k=([^&#]+)/);
      return m ? decodeURIComponent(m[1]).trim() : '';
    };
    const fromUrl = pick(location.hash) || pick(location.search);
    if (fromUrl) {
      try { localStorage.setItem(CLOUD_KEY_STORE, fromUrl); } catch {}
      return fromUrl;
    }
    try { return localStorage.getItem(CLOUD_KEY_STORE) || ''; } catch { return ''; }
  }

  let cloudKey = readCloudKey();
  let lastCloudSyncAt = Number(localStorage.getItem(CLOUD_SYNC_STORE) || '0');
  let cloudPushTimer = null;
  let cloudDirty = false;
  let cloudBusy = false;

  function setCloudBadge(kind, text) {
    const el = document.getElementById('cloudStatus');
    if (!el) return;
    const styles = {
      synced:  { bg: '#0c3b2e', fg: '#86efac' },
      syncing: { bg: '#0c2d42', fg: '#bae6fd' },
      offline: { bg: '#3b240c', fg: '#fde68a' },
      local:   { bg: 'rgba(255,255,255,.14)', fg: '#d7eef5' }
    };
    const s = styles[kind] || styles.local;
    el.textContent = text;
    el.style.background = s.bg;
    el.style.color = s.fg;
  }

  async function pushCloud() {
    if (!cloudKey || cloudBusy) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setCloudBadge('offline', 'ממתין לרשת');
      return;
    }
    cloudBusy = true;
    cloudDirty = false;
    setCloudBadge('syncing', 'שומר בענן…');
    try {
      const res = await fetch(CLOUD_API + '/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Zulizad-Key': cloudKey },
        body: JSON.stringify({ state })
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || 'push_failed');
      if (j.updatedAt) {
        lastCloudSyncAt = Number(j.updatedAt);
        try { localStorage.setItem(CLOUD_SYNC_STORE, String(lastCloudSyncAt)); } catch {}
      }
      setCloudBadge('synced', 'מסונכרן בענן');
    } catch {
      cloudDirty = true;
      setCloudBadge('offline', 'שמור מקומית (אופליין)');
    } finally {
      cloudBusy = false;
      if (cloudDirty) scheduleCloudPush(4000);
    }
  }

  function scheduleCloudPush(delayMs = 450) {
    if (!cloudKey) return;
    cloudDirty = true;
    clearTimeout(cloudPushTimer);
    cloudPushTimer = setTimeout(pushCloud, delayMs);
  }

  async function pullCloud(initial = false) {
    if (!cloudKey) {
      setCloudBadge('local', 'מצב מקומי (פתח מהקישור המשותף)');
      return;
    }
    if (cloudDirty) {
      await pushCloud();
      return;
    }
    if (cloudBusy) return;
    cloudBusy = true;
    if (initial) setCloudBadge('syncing', 'טוען מהענן…');
    try {
      const since = initial ? 0 : lastCloudSyncAt;
      const res = await fetch(CLOUD_API + '/state?since=' + encodeURIComponent(String(since)), {
        headers: { 'X-Zulizad-Key': cloudKey }
      });
      if (res.status === 401) {
        setCloudBadge('offline', 'מפתח ענן לא תקין');
        return;
      }
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || 'pull_failed');
      if (j.unchanged) {
        setCloudBadge('synced', 'מסונכרן בענן');
        return;
      }
      const cloudState = j.state || { products: [], reconciliations: [] };
      const cloudAt = Number(j.updatedAt || 0);
      if (cloudAt === 0 && (state.products.length > 0 || state.reconciliations.length > 0)) {
        // First-time seed from local device into empty cloud
        cloudBusy = false;
        await pushCloud();
        return;
      }
      if (cloudAt > 0 && (cloudAt !== lastCloudSyncAt || initial)) {
        state = {
          products: Array.isArray(cloudState.products) ? cloudState.products : [],
          reconciliations: Array.isArray(cloudState.reconciliations) ? cloudState.reconciliations : []
        };
        lastCloudSyncAt = cloudAt;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          localStorage.setItem(CLOUD_SYNC_STORE, String(lastCloudSyncAt));
        } catch {}
        renderAll();
      }
      setCloudBadge('synced', 'מסונכרן בענן');
    } catch {
      setCloudBadge('offline', 'מקומי (אין רשת)');
    } finally {
      cloudBusy = false;
    }
  }

  let state = loadState();
  let recDraft = loadRecDraft();
  let currentPhotoData = '';
  let html5QrScanner = null;
  let scanCallback = null;
  let scanHandled = false;
  let toastTimer = null;

  function loadRecDraft() {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') || {}; } catch { return {}; }
  }
  function saveRecDraft() {
    try {
      if (Object.keys(recDraft).length) localStorage.setItem(DRAFT_KEY, JSON.stringify(recDraft));
      else localStorage.removeItem(DRAFT_KEY);
    } catch {}
  }
  function safePhotoSrc(src) {
    return typeof src === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(src) ? src : '';
  }

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function fmtMoney(n) {
    return (Number(n) || 0).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₪';
  }

  function fmtNum(n, dec = 0) {
    return (Number(n) || 0).toLocaleString('he-IL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function escHtml(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function uid(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5);
  }

  function marginPct(cost, price) {
    const p = Number(price) || 0;
    const c = Number(cost) || 0;
    return p > 0 ? ((p - c) / p) * 100 : 0;
  }

  function showToast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.products)) {
          return {
            products: parsed.products,
            reconciliations: Array.isArray(parsed.reconciliations) ? parsed.reconciliations : []
          };
        }
      }
      // Migrate non-sample products from v1 if any
      const oldRaw = localStorage.getItem(OLD_STORAGE_KEY);
      if (oldRaw) {
        const old = JSON.parse(oldRaw);
        if (old && !old.isSample && Array.isArray(old.products) && old.products.length) {
          return { products: old.products, reconciliations: old.reconciliations || [] };
        }
      }
    } catch (e) {
      console.error(e);
    }
    return { products: [], reconciliations: [] };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      scheduleCloudPush();
      return true;
    } catch (e) {
      showToast('האחסון במכשיר מלא — מומלץ לבצע גיבוי JSON ולמחוק תמונות ישנות');
      return false;
    }
  }

  // Image compression (Canvas -> ~20KB JPEG so many product photos fit easily in localStorage)
  function compressImage(file, maxSide = 360, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Read failed'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Image load failed'));
        img.onload = () => {
          let w = img.width, h = img.height;
          if (w > h && w > maxSide) { h = Math.round((h * maxSide) / w); w = maxSide; }
          else if (h >= w && h > maxSide) { w = Math.round((w * maxSide) / h); h = maxSide; }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  function setPhotoPreview(dataUrl) {
    currentPhotoData = dataUrl || '';
    const box = $('#photoPreview');
    if (currentPhotoData) {
      box.innerHTML = `<img src="${currentPhotoData}" alt="תמונת מוצר">`;
      $('#btnRemovePhoto').hidden = false;
    } else {
      box.innerHTML = '<svg class="ic big-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg><span>אין תמונה</span>';
      $('#btnRemovePhoto').hidden = true;
    }
  }

  // Camera Barcode Scanner (works on iPhone Safari + Android Chrome via html5-qrcode)
  async function openScanner(onDetected) {
    scanCallback = onDetected;
    scanHandled = false;
    const dlg = $('#scannerDialog');
    $('#scannerHint').textContent = 'מפעיל מצלמה אחורית... כוון לברקוד';
    dlg.showModal();

    if (typeof Html5Qrcode === 'undefined') {
      $('#scannerHint').textContent = 'סורק המצלמה דורש חיבור אינטרנט בטעינה הראשונה. ניתן גם להקליד את הברקוד ידנית.';
      return;
    }

    try {
      await stopScanner();
      const formats = (typeof Html5QrcodeSupportedFormats !== 'undefined') ? [
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.QR_CODE
      ] : undefined;
      html5QrScanner = new Html5Qrcode('scannerReader', { formatsToSupport: formats, useBarCodeDetectorIfSupported: true, verbose: false });
      await html5QrScanner.start(
        { facingMode: 'environment' },
        {
          fps: 12,
          qrbox: (w, h) => ({ width: Math.max(180, Math.min(280, Math.floor(w * 0.82))), height: Math.max(100, Math.min(150, Math.floor(h * 0.42))) })
        },
        async (decodedText) => {
          if (scanHandled) return;
          const code = String(decodedText || '').trim();
          if (!code) return;
          scanHandled = true;
          if (navigator.vibrate) navigator.vibrate(80);
          await closeScanner();
          if (scanCallback) scanCallback(code);
        },
        () => {}
      );
      $('#scannerHint').textContent = 'כוון את הברקוד בתוך המסגרת — הסריקה אוטומטית';
    } catch (err) {
      $('#scannerHint').textContent = 'לא ניתן לפתוח מצלמה (בדוק אישור מצלמה בדפדפן ושהאתר פתוח ב-HTTPS).';
    }
  }

  async function stopScanner() {
    if (html5QrScanner) {
      const inst = html5QrScanner;
      html5QrScanner = null;
      try {
        if (inst.isScanning) await inst.stop();
        inst.clear();
      } catch (e) {}
    }
  }

  async function closeScanner() {
    await stopScanner();
    const dlg = $('#scannerDialog');
    if (dlg.open) dlg.close();
  }

  // Render All
  function renderAll() {
    $('#badgeProducts').textContent = state.products.length;
    refreshCategories();
    renderSummary();
    renderInventory();
    renderReconciliation();
    renderPricelist();
    renderCalculator();
  }

  function refreshCategories() {
    const cats = Array.from(new Set(state.products.map((p) => p.category).filter(Boolean))).sort();
    const sel = $('#invFilterCategory');
    const prev = sel.value;
    sel.innerHTML = '<option value="">כל הקטגוריות</option>' + cats.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    if (cats.includes(prev)) sel.value = prev;
  }

  function renderSummary() {
    let totalCost = 0, totalSale = 0, totalCartons = 0;
    state.products.forEach((p) => {
      const units = p.qtyCartons * p.unitsPerCarton;
      totalCost += units * p.costUnit;
      totalSale += units * (p.priceStore || p.priceWholesale || 0);
      totalCartons += p.qtyCartons;
    });
    const estProfit = totalSale - totalCost;
    $('#summaryKpis').innerHTML = `
      <div class="kpi lead"><small>שווי מלאי (עלות)</small><strong>${fmtMoney(totalCost)}</strong></div>
      <div class="kpi ok"><small>שווי מכירה משוער</small><strong>${fmtMoney(totalSale)}</strong></div>
      <div class="kpi"><small>רווח צפוי מהמלאי</small><strong>${fmtMoney(estProfit)}</strong></div>
      <div class="kpi"><small>סה"כ במלאי</small><strong>${fmtNum(totalCartons, 1)} קרט'</strong></div>
    `;
  }

  function renderInventory() {
    const q = ($('#invSearch').value || '').trim().toLowerCase();
    const cat = $('#invFilterCategory').value;
    const container = $('#inventoryList');

    const list = state.products.filter((p) => {
      if (cat && p.category !== cat) return false;
      if (q) {
        const hay = `${p.name} ${p.barcode || ''} ${p.supplier || ''} ${p.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!state.products.length) {
      container.innerHTML = `
        <div class="empty-box" style="grid-column:1/-1">
          <strong>עדיין אין מוצרים ברשימה</strong>
          <span>סרוק ברקוד של מוצר שקנית או לחץ על "מוצר חדש" כדי לצלם ולהכניס מחיר וכמות.</span>
          <div class="empty-actions">
            <button type="button" class="btn sand" id="btnEmptyScan">סרוק ברקוד עכשיו</button>
            <button type="button" class="btn primary" id="btnEmptyAdd">הוסף מוצר חדש</button>
          </div>
        </div>
      `;
      return;
    }

    if (!list.length) {
      container.innerHTML = '<div class="empty-box" style="grid-column:1/-1"><strong>לא נמצאו מוצרים תואמים</strong>נסה חיפוש אחר.</div>';
      return;
    }

    container.innerHTML = list.map((p) => {
      const m = marginPct(p.costUnit, p.priceStore);
      const mCls = m >= 18 ? 'ok' : m >= 15 ? 'warn' : 'crit';
      const safeImg = safePhotoSrc(p.photo);
      const thumb = safeImg
        ? `<img src="${safeImg}" alt="${escHtml(p.name)}" class="p-thumb">`
        : `<div class="p-thumb"><svg class="ic" viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></div>`;

      return `
        <article class="p-card">
          <div class="p-top">
            ${thumb}
            <div class="p-meta">
              <div class="p-name">${escHtml(p.name)}</div>
              <div class="p-sub">${p.barcode ? escHtml(p.barcode) + ' · ' : ''}${p.unitsPerCarton} יח'/קרט'${p.category ? ' · ' + escHtml(p.category) : ''}</div>
              ${p.expiry ? `<div class="p-sub">תוקף: ${escHtml(p.expiry)}</div>` : ''}
            </div>
            <span class="chip ${mCls} num">${m.toFixed(0)}%</span>
          </div>
          <div class="p-prices">
            <div><small>עלות יח'</small><strong>${fmtMoney(p.costUnit)}</strong></div>
            <div><small>מחסן</small><strong>${fmtMoney(p.priceWholesale)}</strong></div>
            <div><small>חנות</small><strong>${fmtMoney(p.priceStore)}</strong></div>
          </div>
          <div class="p-foot">
            <div class="qty-stepper">
              <button type="button" class="btn sm" data-step="-1" data-pid="${p.id}" aria-label="הורד קרטון">-</button>
              <span class="qty-val">${fmtNum(p.qtyCartons, 1)} קרט'</span>
              <button type="button" class="btn sm" data-step="1" data-pid="${p.id}" aria-label="הוסף קרטון">+</button>
            </div>
            <button type="button" class="btn sm" data-edit="${p.id}">עריכה</button>
          </div>
        </article>
      `;
    }).join('');
  }

  // Reconciliation
  function rowDiff(p, d) {
    if (!d || d.actual === '' || d.actual === undefined) return { counted: false, actual: p.qtyCartons, diff: 0, val: 0 };
    const actual = Math.max(0, parseFloat(d.actual) || 0);
    const diff = Number((actual - p.qtyCartons).toFixed(2));
    const val = diff * p.unitsPerCarton * p.costUnit;
    return { counted: true, actual, diff, val };
  }

  function renderReconciliation() {
    const onlyDiffs = $('#recOnlyDiffs').checked;
    const tbody = $('#recTbody');
    let counted = 0, diffCount = 0, surplus = 0, shortage = 0;
    const rows = [];

    state.products.forEach((p) => {
      const d = recDraft[p.id] || { actual: '', note: '' };
      const r = rowDiff(p, d);
      if (r.counted) counted++;
      if (r.counted && Math.abs(r.diff) >= 0.01) {
        diffCount++;
        if (r.val > 0) surplus += r.val;
        else shortage += r.val;
      }
      if (onlyDiffs && (!r.counted || Math.abs(r.diff) < 0.01)) return;

      const cls = !r.counted ? '' : r.diff < -0.01 ? 'row-diff-neg' : r.diff > 0.01 ? 'row-diff-pos' : '';
      const diffTxt = !r.counted ? '—' : Math.abs(r.diff) < 0.01 ? '<span class="chip ok">תואם</span>' : `<strong style="color:${r.diff < 0 ? 'var(--crit)' : 'var(--ok)'}">${r.diff > 0 ? '+' : ''}${fmtNum(r.diff, 1)}</strong>`;
      const valTxt = !r.counted || Math.abs(r.diff) < 0.01 ? '—' : `<strong style="color:${r.val < 0 ? 'var(--crit)' : 'var(--ok)'}">${r.val > 0 ? '+' : ''}${fmtMoney(r.val)}</strong>`;
      const img = p.photo ? `<img src="${p.photo}" class="mini-thumb" alt="">` : '';

      rows.push(`
        <tr data-rec-row="${p.id}" class="${cls}">
          <td>${img}<strong>${escHtml(p.name)}</strong>${p.barcode ? `<div class="p-sub">${escHtml(p.barcode)}</div>` : ''}</td>
          <td class="num-col"><strong>${fmtNum(p.qtyCartons, 1)}</strong></td>
          <td class="num-col"><input type="number" step="0.5" min="0" class="rec-input" data-rec="actual" data-pid="${p.id}" value="${escHtml(d.actual)}" placeholder="${fmtNum(p.qtyCartons, 1)}"></td>
          <td class="num-col">${diffTxt}</td>
          <td class="num-col">${valTxt}</td>
          <td><input type="text" class="rec-note" data-rec="note" data-pid="${p.id}" value="${escHtml(d.note)}" placeholder="פגום / דוגמאות..."></td>
        </tr>
      `);
    });

    tbody.innerHTML = rows.length
      ? rows.join('')
      : '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--muted)">אין מוצרים להצגה בספירה.</td></tr>';

    updateRecKpis(counted, diffCount, surplus, shortage);

    $('#recHistoryList').innerHTML = state.reconciliations.length
      ? `<div class="hist-list">${state.reconciliations.map((h) => `
          <div class="hist-item">
            <div>
              <strong>ספירה מתאריך ${escHtml(h.date)}</strong>
              <small>סופר: ${escHtml(h.counter)} · ${h.counted} מוצרים · ${h.diffs} פערים</small>
            </div>
            <span class="chip ${h.netVal < 0 ? 'crit' : h.netVal > 0 ? 'ok' : 'ok'} num">${h.netVal > 0 ? '+' : ''}${fmtMoney(h.netVal)}</span>
          </div>
        `).join('')}</div>`
      : '<p class="lede">עדיין לא אושרו ספירות.</p>';
  }

  function updateRecKpis(counted, diffCount, surplus, shortage) {
    const net = surplus + shortage;
    $('#recKpis').innerHTML = `
      <div class="kpi lead"><small>נספרו</small><strong>${counted} / ${state.products.length}</strong></div>
      <div class="kpi ${diffCount > 0 ? 'warn' : 'ok'}"><small>פערים</small><strong>${diffCount}</strong></div>
      <div class="kpi ok"><small>עודפים</small><strong>+${fmtMoney(surplus)}</strong></div>
      <div class="kpi ${shortage < 0 ? 'crit' : ''}"><small>חוסרים</small><strong>${fmtMoney(shortage)}</strong></div>
      <div class="kpi ${net < 0 ? 'crit' : net > 0 ? 'ok' : ''}"><small>פער נטו</small><strong>${net > 0 ? '+' : ''}${fmtMoney(net)}</strong></div>
    `;
    const b = $('#badgeDiffs');
    b.textContent = diffCount;
    b.hidden = diffCount === 0;
  }

  function recalcRecSummaryLive() {
    let counted = 0, diffCount = 0, surplus = 0, shortage = 0;
    state.products.forEach((p) => {
      const r = rowDiff(p, recDraft[p.id]);
      if (r.counted) counted++;
      if (r.counted && Math.abs(r.diff) >= 0.01) {
        diffCount++;
        if (r.val > 0) surplus += r.val;
        else shortage += r.val;
      }
    });
    updateRecKpis(counted, diffCount, surplus, shortage);
  }

  function focusRecByCode(code) {
    const q = String(code || '').trim().toLowerCase();
    if (!q) return;
    const p = state.products.find((x) => x.barcode && x.barcode.toLowerCase() === q)
      || state.products.find((x) => x.name.toLowerCase().includes(q));
    if (!p) {
      showToast(`לא נמצא מוצר עם ברקוד "${code}"`);
      return;
    }
    if ($('#recOnlyDiffs').checked && !document.querySelector(`[data-rec-row="${p.id}"]`)) {
      $('#recOnlyDiffs').checked = false;
      renderReconciliation();
    }
    const row = document.querySelector(`[data-rec-row="${p.id}"]`);
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      row.classList.remove('row-flash');
      void row.offsetWidth;
      row.classList.add('row-flash');
      const inp = row.querySelector('[data-rec="actual"]');
      if (inp) { inp.focus(); inp.select(); }
    }
  }

  // Pricelist & Calculator
  function getPricelistRows() {
    const tier = $('#plTier').value;
    const vatMult = $('#plVat').value === 'incl' ? 1 + VAT_RATE : 1;
    const discMult = 1 - Math.min(50, Math.max(0, parseFloat($('#plDiscount').value) || 0)) / 100;
    return state.products.map((p) => {
      const base = tier === 'wholesale' ? (p.priceWholesale || p.priceStore) : (p.priceStore || p.priceWholesale);
      const unit = base * discMult * vatMult;
      return { ...p, unit, carton: unit * p.unitsPerCarton };
    });
  }

  function renderPricelist() {
    const rows = getPricelistRows();
    const tbody = $('#pricelistTbody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:24px;color:var(--muted)">הוסף מוצרים כדי להפיק מחירון.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map((r) => `
      <tr>
        <td>${r.photo ? `<img src="${r.photo}" class="mini-thumb" alt="">` : ''}<strong>${escHtml(r.name)}</strong></td>
        <td class="num-col">${r.unitsPerCarton}</td>
        <td class="num-col"><strong>${fmtMoney(r.unit)}</strong></td>
        <td class="num-col">${fmtMoney(r.carton)}</td>
      </tr>
    `).join('');
  }

  function renderCalculator() {
    const cost = parseFloat($('#cCost').value) || 0;
    const upc = Math.max(1, parseInt($('#cUnits').value, 10) || 1);
    const mStore = Math.min(80, Math.max(1, parseFloat($('#cMarginStore').value) || 20));
    const mWh = Math.min(80, Math.max(1, parseFloat($('#cMarginWholesale').value) || 15));
    const shelf = parseFloat($('#cShelf').value) || 0;

    const pStore = cost / (1 - mStore / 100);
    const pWh = cost / (1 - mWh / 100);
    const pStoreVat = pStore * (1 + VAT_RATE);

    let verdictHtml = '';
    if (shelf > 0) {
      const diffPct = ((shelf - pStoreVat) / shelf) * 100;
      const cls = diffPct >= 15 ? 'ok' : diffPct >= 8 ? 'warn' : 'crit';
      verdictHtml = `<div class="verdict ${cls}">מחיר לחנות כולל מע"מ (${fmtMoney(pStoreVat)}) ${diffPct >= 0 ? `זול מהמדף ב-${diffPct.toFixed(1)}%` : `יקר מהמדף ב-${Math.abs(diffPct).toFixed(1)}%`}</div>`;
    }

    $('#calcOut').innerHTML = `
      <div class="calc-stats">
        <div class="calc-stat"><small>עלות לקרטון</small><strong>${fmtMoney(cost * upc)}</strong></div>
        <div class="calc-stat"><small>מומלץ למחסן (${mWh}%)</small><strong>${fmtMoney(pWh)}</strong></div>
        <div class="calc-stat"><small>מומלץ לחנות (${mStore}%)</small><strong>${fmtMoney(pStore)}</strong></div>
        <div class="calc-stat"><small>קרטון לחנות</small><strong>${fmtMoney(pStore * upc)}</strong></div>
      </div>
      ${verdictHtml}
    `;
  }

  // Print PDFs
  function printPricelistPdf() {
    const rows = getPricelistRows();
    const tierLabel = $('#plTier').value === 'wholesale' ? 'מחירון מחסנים' : 'מחירון חנויות';
    const vatLabel = $('#plVat').value === 'incl' ? 'כולל מע"מ (18%)' : 'לפני מע"מ';
    $('#printSheet').innerHTML = `
      <div class="ps-header">
        <div class="ps-brand">
          <img src="icon.svg" alt="זוליזאד">
          <div>
            <h1>זוליזאד יבוא ושיווק בע"מ — ${tierLabel}</h1>
            <p>${vatLabel} · תאריך: ${todayStr()}</p>
          </div>
        </div>
        <div class="ps-meta">
          <strong>Ali Alziadna &amp; Zoher Alziadna</strong><br>
          זוהיר: 055-4600666 | עלי: 055-4423666<br>
          zoher@zuli-zad.com
        </div>
      </div>
      <table class="ps-table">
        <thead>
          <tr><th>תמונה</th><th>שם המוצר</th><th>ברקוד</th><th>יח' בקרטון</th><th>מחיר ליח'</th><th>מחיר לקרטון</th></tr>
        </thead>
        <tbody>
          ${rows.map((r) => `
            <tr>
              <td>${r.photo ? `<img src="${r.photo}" class="ps-img" alt="">` : '—'}</td>
              <td><strong>${escHtml(r.name)}</strong></td>
              <td class="num">${escHtml(r.barcode || '—')}</td>
              <td class="num">${r.unitsPerCarton}</td>
              <td class="num"><strong>${fmtMoney(r.unit)}</strong></td>
              <td class="num">${fmtMoney(r.carton)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="ps-footer">
        <span>זוליזאד יבוא ושיווק בע"מ · ח.פ 517416806</span>
        <span>ט.ל.ח · בכפוף לזמינות במלאי</span>
      </div>
    `;
    window.print();
  }

  function printReconciliationPdf() {
    const date = $('#recDate').value || todayStr();
    const counter = $('#recCounter').value || 'זוהיר';
    $('#printSheet').innerHTML = `
      <div class="ps-header">
        <div class="ps-brand">
          <img src="icon.svg" alt="זוליזאד">
          <div>
            <h1>דוח התאמת מלאי — זוליזאד</h1>
            <p>תאריך: ${escHtml(date)} · נספר ע"י: ${escHtml(counter)}</p>
          </div>
        </div>
        <div class="ps-meta"><strong>זוליזאד יבוא ושיווק בע"מ</strong><br>ח.פ 517416806</div>
      </div>
      <table class="ps-table">
        <thead>
          <tr><th>מוצר</th><th>ברקוד</th><th>במערכת</th><th>בפועל</th><th>פער</th><th>שווי פער</th><th>הערה</th></tr>
        </thead>
        <tbody>
          ${state.products.map((p) => {
            const d = recDraft[p.id] || { actual: '', note: '' };
            const r = rowDiff(p, d);
            return `
              <tr>
                <td><strong>${escHtml(p.name)}</strong></td>
                <td class="num">${escHtml(p.barcode || '—')}</td>
                <td class="num">${fmtNum(p.qtyCartons, 1)}</td>
                <td class="num">${r.counted ? fmtNum(r.actual, 1) : '_____'}</td>
                <td class="num">${r.counted ? (r.diff > 0 ? '+' : '') + fmtNum(r.diff, 1) : '—'}</td>
                <td class="num">${r.counted ? fmtMoney(r.val) : '—'}</td>
                <td>${escHtml(d.note || '—')}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
      <div class="ps-footer">
        <span>חתימת סופר: ___________________</span>
        <span>אישור הנהלה: ___________________</span>
      </div>
    `;
    window.print();
  }

  // Modal
  function openProductModal(productId, prefillBarcode = '') {
    const dlg = $('#productDialog');
    if (productId) {
      const p = state.products.find((x) => x.id === productId);
      if (!p) return;
      $('#productModalTitle').textContent = 'עריכת מוצר';
      $('#pId').value = p.id;
      $('#pBarcode').value = p.barcode || '';
      $('#pName').value = p.name;
      $('#pCategory').value = p.category || '';
      $('#pSupplier').value = p.supplier || '';
      $('#pQtyCartons').value = p.qtyCartons;
      $('#pUnitsPerCarton').value = p.unitsPerCarton || 12;
      $('#pCostUnit').value = p.costUnit;
      $('#pPriceWholesale').value = p.priceWholesale || 0;
      $('#pPriceStore').value = p.priceStore;
      $('#pExpiry').value = p.expiry || '';
      setPhotoPreview(p.photo || '');
      $('#btnDeleteProduct').hidden = false;
    } else {
      $('#productModalTitle').textContent = 'מוצר חדש';
      $('#productForm').reset();
      $('#pId').value = '';
      $('#pBarcode').value = prefillBarcode;
      $('#pQtyCartons').value = 1;
      $('#pUnitsPerCarton').value = 12;
      setPhotoPreview('');
      $('#btnDeleteProduct').hidden = true;
    }
    dlg.showModal();
  }

  function handleQuickBarcode(code) {
    const existing = state.products.find((p) => p.barcode && p.barcode.toLowerCase() === code.toLowerCase());
    if (existing) {
      showToast(`נמצא: ${existing.name}`);
      openProductModal(existing.id);
    } else {
      showToast(`ברקוד חדש: ${code} — הוסף שם ומחיר`);
      openProductModal(null, code);
    }
  }

  function downloadFile(name, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // Events
  function bindEvents() {
    $$('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('.tab').forEach((b) => b.setAttribute('aria-selected', b === btn ? 'true' : 'false'));
        $$('.panel').forEach((p) => { p.hidden = p.id !== `panel-${btn.dataset.tab}`; });
      });
    });

    $('#btnQuickScan').addEventListener('click', () => openScanner(handleQuickBarcode));
    $('#btnAddProduct').addEventListener('click', () => openProductModal(null));
    $('#btnScanInModal').addEventListener('click', () => {
      openScanner((code) => {
        $('#pBarcode').value = code;
        showToast(`ברקוד נסרק: ${code}`);
      });
    });
    $('#btnCloseScanner').addEventListener('click', closeScanner);
    $('#btnCancelScanner').addEventListener('click', closeScanner);
    $('#scannerDialog').addEventListener('close', () => { stopScanner(); });
    $('#scannerDialog').addEventListener('cancel', () => { stopScanner(); });

    // Photo capture & gallery
    $('#btnTakePhoto').addEventListener('click', () => $('#inputCameraPhoto').click());
    $('#btnPickPhoto').addEventListener('click', () => $('#inputGalleryPhoto').click());
    $('#btnRemovePhoto').addEventListener('click', () => setPhotoPreview(''));

    const onPhotoPicked = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await compressImage(file);
        setPhotoPreview(dataUrl);
        showToast('התמונה נוספה');
      } catch (err) {
        showToast('שגיאה בטעינת התמונה');
      }
      e.target.value = '';
    };
    $('#inputCameraPhoto').addEventListener('change', onPhotoPicked);
    $('#inputGalleryPhoto').addEventListener('change', onPhotoPicked);

    // Product modal save / delete
    $('#btnCloseProduct').addEventListener('click', () => $('#productDialog').close());
    $('#btnCancelProduct').addEventListener('click', () => $('#productDialog').close());
    $('#btnDeleteProduct').addEventListener('click', () => {
      const id = $('#pId').value;
      if (!id || !confirm('למחוק את המוצר?')) return;
      state.products = state.products.filter((p) => p.id !== id);
      delete recDraft[id];
      if (!saveState()) return;
      renderAll();
      $('#productDialog').close();
      showToast('המוצר נמחק');
    });

    $('#productForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('#pId').value;
      const payload = {
        id: id || uid('p'),
        barcode: $('#pBarcode').value.trim(),
        name: $('#pName').value.trim(),
        category: $('#pCategory').value.trim(),
        supplier: $('#pSupplier').value.trim(),
        qtyCartons: Math.max(0, parseFloat($('#pQtyCartons').value) || 0),
        unitsPerCarton: Math.max(1, parseInt($('#pUnitsPerCarton').value, 10) || 1),
        costUnit: Math.max(0, parseFloat($('#pCostUnit').value) || 0),
        priceWholesale: Math.max(0, parseFloat($('#pPriceWholesale').value) || 0),
        priceStore: Math.max(0, parseFloat($('#pPriceStore').value) || 0),
        expiry: $('#pExpiry').value,
        photo: currentPhotoData
      };
      if (id) {
        const idx = state.products.findIndex((x) => x.id === id);
        if (idx >= 0) state.products[idx] = payload;
        showToast('המוצר עודכן');
      } else {
        state.products.unshift(payload);
        showToast('מוצר חדש נשמר');
      }
      if (!saveState()) return;
      renderAll();
      $('#productDialog').close();
    });

    // Inventory list delegation
    $('#inventoryList').addEventListener('click', (e) => {
      if (e.target.id === 'btnEmptyScan') { openScanner(handleQuickBarcode); return; }
      if (e.target.id === 'btnEmptyAdd') { openProductModal(null); return; }

      const editBtn = e.target.closest('[data-edit]');
      if (editBtn) { openProductModal(editBtn.dataset.edit); return; }

      const stepBtn = e.target.closest('[data-step]');
      if (stepBtn) {
        const p = state.products.find((x) => x.id === stepBtn.dataset.pid);
        if (!p) return;
        const delta = parseFloat(stepBtn.dataset.step) || 0;
        p.qtyCartons = Math.max(0, Number((p.qtyCartons + delta).toFixed(1)));
        saveState();
        renderAll();
      }
    });

    $('#invSearch').addEventListener('input', renderInventory);
    $('#invFilterCategory').addEventListener('change', renderInventory);

    // Reconciliation events
    $('#btnRecCameraScan').addEventListener('click', () => openScanner(focusRecByCode));
    $('#recScanInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        focusRecByCode(e.target.value);
        e.target.value = '';
      }
    });
    $('#recOnlyDiffs').addEventListener('change', renderReconciliation);

    $('#recTbody').addEventListener('input', (e) => {
      const pid = e.target.dataset.pid;
      const field = e.target.dataset.rec;
      if (!pid || !field) return;
      if (!recDraft[pid]) recDraft[pid] = { actual: '', note: '' };
      recDraft[pid][field] = e.target.value;
      saveRecDraft();
      if (field === 'actual') {
        const p = state.products.find((x) => x.id === pid);
        const row = e.target.closest('tr');
        if (p && row) {
          const r = rowDiff(p, recDraft[pid]);
          row.className = !r.counted ? '' : r.diff < -0.01 ? 'row-diff-neg' : r.diff > 0.01 ? 'row-diff-pos' : '';
          row.children[3].innerHTML = !r.counted ? '—' : Math.abs(r.diff) < 0.01 ? '<span class="chip ok">תואם</span>' : `<strong style="color:${r.diff < 0 ? 'var(--crit)' : 'var(--ok)'}">${r.diff > 0 ? '+' : ''}${fmtNum(r.diff, 1)}</strong>`;
          row.children[4].innerHTML = !r.counted || Math.abs(r.diff) < 0.01 ? '—' : `<strong style="color:${r.val < 0 ? 'var(--crit)' : 'var(--ok)'}">${r.val > 0 ? '+' : ''}${fmtMoney(r.val)}</strong>`;
        }
        recalcRecSummaryLive();
      }
    });

    $('#btnRecMatchAll').addEventListener('click', () => {
      state.products.forEach((p) => { recDraft[p.id] = { actual: String(p.qtyCartons), note: recDraft[p.id]?.note || '' }; });
      saveRecDraft();
      renderReconciliation();
      showToast('כל המוצרים סומנו כתואמים');
    });
    $('#btnRecReset').addEventListener('click', () => { recDraft = {}; saveRecDraft(); renderReconciliation(); });
    $('#btnRecPrint').addEventListener('click', printReconciliationPdf);
    $('#btnRecCommit').addEventListener('click', () => {
      const counted = state.products.filter((p) => rowDiff(p, recDraft[p.id]).counted);
      if (!counted.length) { showToast('לא הוזנה כמות באף מוצר'); return; }
      let diffs = 0, netVal = 0;
      counted.forEach((p) => {
        const r = rowDiff(p, recDraft[p.id]);
        if (Math.abs(r.diff) >= 0.01) { diffs++; netVal += r.val; }
      });
      if (!confirm(`לאשר ספירה (${counted.length} מוצרים, ${diffs} פערים, פער נטו ${fmtMoney(netVal)}) ולעדכן מלאי?`)) return;
      counted.forEach((p) => {
        const r = rowDiff(p, recDraft[p.id]);
        p.qtyCartons = r.actual;
      });
      state.reconciliations.unshift({
        id: uid('rec'),
        date: $('#recDate').value || todayStr(),
        counter: ($('#recCounter').value || 'זוהיר').trim(),
        counted: counted.length,
        diffs,
        netVal: Number(netVal.toFixed(2))
      });
      recDraft = {};
      saveRecDraft();
      saveState();
      renderAll();
      showToast('המלאי עודכן לפי הספירה!');
    });

    // Pricelist & Calculator
    ['#plTier', '#plVat', '#plDiscount'].forEach((s) => {
      $(s).addEventListener('input', renderPricelist);
      $(s).addEventListener('change', renderPricelist);
    });
    $('#calcForm').addEventListener('input', renderCalculator);
    $('#btnPrintPricelist').addEventListener('click', printPricelistPdf);
    $('#btnCopyWhatsapp').addEventListener('click', () => {
      const rows = getPricelistRows();
      const tier = $('#plTier').value === 'wholesale' ? 'מחירון מחסנים' : 'מחירון חנויות';
      const vat = $('#plVat').value === 'incl' ? 'כולל מע"מ' : 'לפני מע"מ';
      const lines = [`*זוליזאד יבוא ושיווק בע"מ — ${tier}* (${vat})`, ''];
      rows.forEach((r) => lines.push(`• *${r.name}* — ${r.unit.toFixed(2)} ₪ ליח' (${r.carton.toFixed(2)} ₪ לקרטון של ${r.unitsPerCarton})`));
      lines.push('', 'להזמנות: זוהיר 0554600666 | עלי 0554423666');
      navigator.clipboard.writeText(lines.join('\n')).then(
        () => showToast('המחירון הועתק לוואטסאפ'),
        () => showToast('לא ניתן להעתיק בדפדפן זה')
      );
    });

    // Export CSV / Backup / Restore / Theme
    $('#btnExportCsv').addEventListener('click', () => {
      const lines = ['ברקוד,שם מוצר,קטגוריה,ספק,כמות קרטונים,יחידות בקרטון,עלות יחידה,מחיר מחסן,מחיר חנות,תוקף'];
      state.products.forEach((p) => {
        const row = [p.barcode, p.name, p.category, p.supplier, p.qtyCartons, p.unitsPerCarton, p.costUnit, p.priceWholesale, p.priceStore, p.expiry]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',');
        lines.push(row);
      });
      downloadFile(`zulizad-inventory-${todayStr()}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
      showToast('קובץ אקסל (CSV) נשמר');
    });

    $('#btnExportBackup').addEventListener('click', () => {
      downloadFile(`zulizad-backup-${todayStr()}.json`, JSON.stringify(state), 'application/json');
      showToast('גיבוי נשמר למכשיר');
    });
    $('#btnRestoreBackup').addEventListener('click', () => $('#fileRestore').click());
    $('#fileRestore').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const parsed = JSON.parse(String(r.result));
          if (!Array.isArray(parsed.products)) throw new Error();
          if (!confirm(`לשחזר ${parsed.products.length} מוצרים מהגיבוי? פעולה זו תחליף את המלאי הנוכחי.`)) return;
          state = { products: parsed.products, reconciliations: parsed.reconciliations || [] };
          recDraft = {};
          saveRecDraft();
          if (saveState()) {
            renderAll();
            showToast('הגיבוי שוחזר בהצלחה');
          }
        } catch { showToast('קובץ גיבוי לא תקין'); }
      };
      r.readAsText(file);
      e.target.value = '';
    });

    $('#btnTheme').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('zulizad_theme', next);
    });
  }

  // Init
  const savedTheme = localStorage.getItem('zulizad_theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
  $('#recDate').value = todayStr();
  bindEvents();
  renderAll();
  pullCloud(true);
  setInterval(() => { if (!document.hidden) pullCloud(false); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pullCloud(false); });
  window.addEventListener('online', () => { if (cloudDirty) pushCloud(); else pullCloud(false); });
})();
