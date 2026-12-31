/* Zulizad Inventory Reconciliation & Pricing System */
(function () {
  'use strict';

  const STORAGE_KEY = 'zulizad_inventory_v1';
  const VAT_RATE = 0.18;
  const TORI_DAILY_PALLET_RATE = 9; // 9 ILS + VAT per pallet per day (T.L. Tori Rahat)

  const WAREHOUSES = [
    { id: 'millennium', name: 'מסוף מילניום אשדוד', note: 'תוקף עד 26.12.2027 · ללא הדבקת תוויות', dailyPalletRate: 0 },
    { id: 'tori_rahat', name: 'מחסן רהט (ט.ל טורי)', note: '9 ₪ + מע"מ למשטח/יום', dailyPalletRate: TORI_DAILY_PALLET_RATE },
    { id: 'rahat_shop', name: 'מחסן / חנות רהט', note: 'מלאי זמין להפצה מיידית', dailyPalletRate: 0 },
    { id: 'in_transit', name: 'בדרך בים / נמל אשדוד', note: 'מכולות לפני שחרור', dailyPalletRate: 0 }
  ];

  const DIFF_REASONS = [
    { id: '', label: '— בחר סיבה —' },
    { id: 'damage', label: 'פחת / קרטון פגום' },
    { id: 'expired', label: 'פג תוקף / הושמד' },
    { id: 'samples', label: 'דוגמאות ללקוחות' },
    { id: 'receiving_err', label: 'טעות קליטה / משלוח' },
    { id: 'unrecorded_sale', label: 'מכירה שלא נרשמה' },
    { id: 'shrinkage', label: 'חוסר לא מוסבר / אובדן' },
    { id: 'other', label: 'אחר' }
  ];

  const SAMPLE_PRODUCTS = [
    {
      id: 'p_sample_1',
      sku: 'ZZ-101',
      barcode: '5901112223331',
      name: 'חטיף תפו"א צילינדר דמוי פרינגלס 165 ג\' (הדגמה)',
      category: 'חטיפים',
      supplier: 'Lumar (פולין)',
      warehouse: 'tori_rahat',
      unitsPerCarton: 18,
      cartonsPerPallet: 48,
      qtyCartons: 120,
      minCartons: 25,
      costUnit: 3.85,
      priceWholesale: 4.55,
      priceStore: 4.95,
      shelfPrice: 8.90,
      expiry: '2027-11-15',
      halal: 'certified',
      hebrewLabel: 'ready'
    },
    {
      id: 'p_sample_2',
      sku: 'ZZ-102',
      barcode: '5997012345678',
      name: 'עוגיות חמאה ושוקולד Detki 180 ג\' (הדגמה)',
      category: 'עוגיות ומתוקים',
      supplier: 'Detki Keksz (הונגריה)',
      warehouse: 'millennium',
      unitsPerCarton: 24,
      cartonsPerPallet: 60,
      qtyCartons: 180,
      minCartons: 30,
      costUnit: 2.60,
      priceWholesale: 3.10,
      priceStore: 3.40,
      shelfPrice: 5.90,
      expiry: '2027-10-01',
      halal: 'certified',
      hebrewLabel: 'pending'
    },
    {
      id: 'p_sample_3',
      sku: 'ZZ-103',
      barcode: '7290011223344',
      name: 'רסק עגבניות 28% קופסה 400 ג\' (הדגמה)',
      category: 'שימורים ויבשים',
      supplier: 'החזרות ויסוצקי',
      warehouse: 'rahat_shop',
      unitsPerCarton: 24,
      cartonsPerPallet: 50,
      qtyCartons: 42,
      minCartons: 15,
      costUnit: 2.40,
      priceWholesale: 2.85,
      priceStore: 3.15,
      shelfPrice: 4.90,
      expiry: '2027-02-20',
      halal: 'pork_free',
      hebrewLabel: 'ready'
    },
    {
      id: 'p_sample_4',
      sku: 'ZZ-104',
      barcode: '7290099887766',
      name: 'ג\'ל כביסה מרוכז 3 ליטר (הדגמה)',
      category: 'ניקיון וכביסה',
      supplier: 'רכש מקומי',
      warehouse: 'tori_rahat',
      unitsPerCarton: 4,
      cartonsPerPallet: 36,
      qtyCartons: 65,
      minCartons: 20,
      costUnit: 14.50,
      priceWholesale: 17.20,
      priceStore: 18.90,
      shelfPrice: 29.90,
      expiry: '',
      halal: 'non_food',
      hebrewLabel: 'na'
    },
    {
      id: 'p_sample_5',
      sku: 'ZZ-105',
      barcode: '5905556667772',
      name: 'קורנפלקס פתיתי תירס 500 ג\' (הדגמה)',
      category: 'דגנים ופסטה',
      supplier: 'Adikam (פולין)',
      warehouse: 'in_transit',
      unitsPerCarton: 12,
      cartonsPerPallet: 40,
      qtyCartons: 90,
      minCartons: 20,
      costUnit: 5.20,
      priceWholesale: 5.90,
      priceStore: 6.40,
      shelfPrice: 10.90,
      expiry: '2027-12-30',
      halal: 'certified',
      hebrewLabel: 'pending'
    }
  ];

  // State
  let state = loadState();
  let sortState = { key: 'name', dir: 1 };
  let recDraft = {}; // { [productId]: { cartons: string, singles: string, reason: string, note: string } }
  let toastTimer = null;

  // Helpers
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function fmtMoney(n) {
    const v = Number(n) || 0;
    return v.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₪';
  }

  function fmtNum(n, dec = 0) {
    const v = Number(n) || 0;
    return v.toLocaleString('he-IL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function whName(id) {
    const found = WAREHOUSES.find((w) => w.id === id);
    return found ? found.name : id || 'לא משויך';
  }

  function daysUntil(dateStr) {
    if (!dateStr) return null;
    const t = new Date(dateStr + 'T00:00:00').getTime();
    if (Number.isNaN(t)) return null;
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.round((t - now.getTime()) / 86400000);
  }

  function calcMarginPct(cost, price) {
    const p = Number(price) || 0;
    const c = Number(cost) || 0;
    if (p <= 0) return 0;
    return ((p - c) / p) * 100;
  }

  function uid(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function showToast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  // Persistence
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.products)) {
          return {
            isSample: Boolean(parsed.isSample),
            products: parsed.products,
            movements: Array.isArray(parsed.movements) ? parsed.movements : [],
            reconciliations: Array.isArray(parsed.reconciliations) ? parsed.reconciliations : [],
            updatedAt: parsed.updatedAt || null
          };
        }
      }
    } catch (e) {
      console.error('Failed loading state:', e);
    }
    return {
      isSample: true,
      products: SAMPLE_PRODUCTS.map((p) => ({ ...p })),
      movements: [
        {
          id: 'm_sample_1',
          date: todayStr(),
          type: 'in',
          productId: 'p_sample_1',
          productName: SAMPLE_PRODUCTS[0].name,
          warehouse: 'tori_rahat',
          deltaCartons: 120,
          valueIls: 120 * 18 * 3.85,
          ref: 'מלאי פתיחה (הדגמה)'
        }
      ],
      reconciliations: [],
      updatedAt: new Date().toISOString()
    };
  }

  function saveState() {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      const t = new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
      $('#saveIndicator').textContent = `נשמר אוטומטית בדפדפן (${t})`;
    } catch (e) {
      $('#saveIndicator').textContent = 'שגיאה בשמירה מקומית — בצע גיבוי JSON';
    }
    $('#sampleBanner').hidden = !state.isSample;
  }

  // Populate static selects
  function initSelects() {
    const whOptions = WAREHOUSES.map((w) => `<option value="${w.id}">${escHtml(w.name)}</option>`).join('');
    $('#pWarehouse').innerHTML = whOptions;
    $('#movTargetWarehouse').innerHTML = whOptions;
    $('#invFilterWarehouse').innerHTML = '<option value="">כל המחסנים</option>' + whOptions;
    $('#recWarehouse').innerHTML = '<option value="">כל המחסנים</option>' + whOptions;

    $('#recDate').value = todayStr();
    $('#movDate').value = todayStr();
  }

  function refreshDynamicSelects() {
    const categories = Array.from(new Set(state.products.map((p) => p.category).filter(Boolean))).sort();
    const catOpts = '<option value="">כל הקטגוריות</option>' + categories.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    const prevInvCat = $('#invFilterCategory').value;
    const prevPlCat = $('#plCategory').value;
    $('#invFilterCategory').innerHTML = catOpts;
    $('#plCategory').innerHTML = catOpts;
    if (categories.includes(prevInvCat)) $('#invFilterCategory').value = prevInvCat;
    if (categories.includes(prevPlCat)) $('#plCategory').value = prevPlCat;

    const prodOpts = state.products.map((p) => `<option value="${p.id}">${escHtml(p.name)} (${escHtml(whName(p.warehouse))})</option>`).join('');
    const prevMov = $('#movProduct').value;
    const prevLc = $('#lcProduct').value;
    $('#movProduct').innerHTML = prodOpts || '<option value="">אין מוצרים במלאי</option>';
    $('#lcProduct').innerHTML = '<option value="">— חישוב חדש / לא משויך —</option>' + prodOpts;
    if (state.products.some((p) => p.id === prevMov)) $('#movProduct').value = prevMov;
    if (state.products.some((p) => p.id === prevLc)) $('#lcProduct').value = prevLc;
  }

  // Render All
  function renderAll() {
    $('#sampleBanner').hidden = !state.isSample;
    $('#badgeProducts').textContent = state.products.length;
    refreshDynamicSelects();
    renderOverview();
    renderInventory();
    renderReconciliation();
    renderMovements();
    renderLandedCalc();
    renderPricelist();
  }

  // TAB 1: OVERVIEW
  function renderOverview() {
    let totalCostExcl = 0;
    let totalCartons = 0;
    let totalPallets = 0;
    let lowCount = 0;
    let expiryCount = 0;
    let lowMarginCount = 0;
    let pendingLabels = 0;

    const byWh = {};
    WAREHOUSES.forEach((w) => {
      byWh[w.id] = { ...w, cartons: 0, pallets: 0, value: 0, skus: 0 };
    });

    const byCat = {};
    const alerts = [];

    state.products.forEach((p) => {
      const units = p.qtyCartons * p.unitsPerCarton;
      const val = units * p.costUnit;
      const pallets = p.cartonsPerPallet > 0 ? p.qtyCartons / p.cartonsPerPallet : 0;
      totalCostExcl += val;
      totalCartons += p.qtyCartons;
      totalPallets += pallets;

      if (!byWh[p.warehouse]) {
        byWh[p.warehouse] = { id: p.warehouse, name: whName(p.warehouse), note: '', dailyPalletRate: 0, cartons: 0, pallets: 0, value: 0, skus: 0 };
      }
      byWh[p.warehouse].cartons += p.qtyCartons;
      byWh[p.warehouse].pallets += pallets;
      byWh[p.warehouse].value += val;
      byWh[p.warehouse].skus += 1;

      const cat = p.category || 'ללא קטגוריה';
      byCat[cat] = (byCat[cat] || 0) + val;

      if (p.qtyCartons <= (p.minCartons || 0)) {
        lowCount++;
        alerts.push({
          level: p.qtyCartons <= 0 ? 'crit' : 'warn',
          title: p.name,
          desc: p.qtyCartons <= 0 ? 'אזל מהמלאי (0 קרטונים)' : `מלאי נמוך: ${fmtNum(p.qtyCartons, 1)} קרט' (מינימום ${p.minCartons})`
        });
      }

      const dLeft = daysUntil(p.expiry);
      if (dLeft !== null && dLeft <= 90) {
        expiryCount++;
        alerts.push({
          level: dLeft <= 30 ? 'crit' : 'warn',
          title: p.name,
          desc: dLeft < 0 ? `פג תוקף לפני ${Math.abs(dLeft)} ימים (${p.expiry})` : `תוקף קרוב: בעוד ${dLeft} ימים (${p.expiry})`
        });
      }

      const margin = calcMarginPct(p.costUnit, p.priceStore);
      if (p.priceStore > 0 && margin < 15) {
        lowMarginCount++;
        alerts.push({
          level: 'warn',
          title: p.name,
          desc: `רווח גולמי לחנות נמוך מיעד 15%: ${margin.toFixed(1)}%`
        });
      }

      if (p.hebrewLabel === 'pending') {
        pendingLabels++;
        if (p.warehouse === 'millennium') {
          alerts.push({
            level: 'warn',
            title: p.name,
            desc: 'ממתין לתווית עברית במסוף מילניום (אין אישור הדבקה במילניום — לתאם אתר אחר)'
          });
        }
      }
    });

    const monthlyStorageEst = Object.values(byWh).reduce((sum, w) => {
      return sum + (w.dailyPalletRate > 0 ? Math.ceil(w.pallets) * w.dailyPalletRate * 30 : 0);
    }, 0);

    $('#overviewKpis').innerHTML = `
      <div class="kpi lead">
        <small>שווי מלאי (עלות נחיתה, לפני מע"מ)</small>
        <strong>${fmtMoney(totalCostExcl)}</strong>
        <span class="sub">כולל מע"מ (18%): ${fmtMoney(totalCostExcl * (1 + VAT_RATE))}</span>
      </div>
      <div class="kpi">
        <small>כמות במלאי</small>
        <strong>${fmtNum(totalCartons, 1)} קרט'</strong>
        <span class="sub">כ-${fmtNum(totalPallets, 1)} משטחים &middot; ${state.products.length} פריטים</span>
      </div>
      <div class="kpi ${monthlyStorageEst > 0 ? '' : 'ok'}">
        <small>אומדן אחסנה חודשי (ט.ל טורי)</small>
        <strong>${fmtMoney(monthlyStorageEst)}</strong>
        <span class="sub">לפני מע"מ &middot; 9 ₪ למשטח ליום</span>
      </div>
      <div class="kpi ${lowCount + expiryCount > 0 ? 'warn' : 'ok'}">
        <small>התראות מלאי ותוקף</small>
        <strong>${lowCount + expiryCount}</strong>
        <span class="sub">${lowCount} מלאי נמוך &middot; ${expiryCount} תוקף קרוב</span>
      </div>
      <div class="kpi ${lowMarginCount > 0 ? 'crit' : 'ok'}">
        <small>רווחיות ותוויות</small>
        <strong>${lowMarginCount} מתחת ל-15%</strong>
        <span class="sub">${pendingLabels} פריטים ממתינים לתווית עברית</span>
      </div>
    `;

    // Warehouse Breakdown
    $('#warehouseBreakdown').innerHTML = `<div class="wh-list">${Object.values(byWh).map((w) => {
      const storage = w.dailyPalletRate > 0 ? ` · אחסנה ~${fmtMoney(Math.ceil(w.pallets) * w.dailyPalletRate * 30)}/חודש` : '';
      return `
        <div class="wh-row">
          <div>
            <h3>${escHtml(w.name)}</h3>
            <div class="wh-meta">
              <span>${w.skus} פריטים</span>
              <span>${fmtNum(w.cartons, 1)} קרטונים</span>
              <span>${fmtNum(w.pallets, 1)} משטחים</span>
            </div>
            ${w.note ? `<div class="wh-meta"><span>${escHtml(w.note)}${storage}</span></div>` : ''}
          </div>
          <div>
            <div class="wh-val">${fmtMoney(w.value)}</div>
            <div class="wh-subval">עלות לפני מע"מ</div>
          </div>
        </div>
      `;
    }).join('')}</div>`;

    // Category chart
    const catEntries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const maxCat = catEntries.length ? catEntries[0][1] : 1;
    $('#categoryChart').innerHTML = catEntries.length ? catEntries.map(([cat, val]) => {
      const pct = maxCat > 0 ? Math.max(2, (val / maxCat) * 100) : 0;
      return `
        <div class="hbar-item">
          <span class="hbar-label" title="${escHtml(cat)}">${escHtml(cat)}</span>
          <div class="hbar-track"><i style="width:${pct.toFixed(1)}%"></i></div>
          <span class="hbar-val">${fmtMoney(val)}</span>
        </div>
      `;
    }).join('') : '<div class="empty-state"><strong>אין מוצרים במלאי</strong>הוסף מוצר חדש כדי לראות פילוח קטגוריות.</div>';

    // Alerts
    $('#alertsList').innerHTML = alerts.length
      ? `<div class="alert-list">${alerts.slice(0, 8).map((a) => `
          <div class="alert-row ${a.level}">
            <div>
              <strong>${escHtml(a.title)}</strong>
              <span>${escHtml(a.desc)}</span>
            </div>
            <span class="chip ${a.level}">${a.level === 'crit' ? 'דחוף' : 'לבדיקה'}</span>
          </div>
        `).join('')}</div>`
      : '<div class="empty-state"><strong>הכל תקין</strong>אין התראות מלאי, תוקף או רווחיות פתוחות.</div>';

    // Recent reconciliations
    $('#recentReconciliations').innerHTML = state.reconciliations.length
      ? `<div class="hist-list">${state.reconciliations.slice(0, 4).map((r) => `
          <div class="hist-item">
            <div>
              <strong>${escHtml(r.warehouseName)} &middot; ${escHtml(r.date)}</strong>
              <small>נספר ע"י ${escHtml(r.counter)} &middot; ${r.countedItems} פריטים &middot; ${r.diffItems} פערים</small>
            </div>
            <span class="chip ${r.netDiffValue < 0 ? 'crit' : r.netDiffValue > 0 ? 'ok' : 'info'} num">
              ${r.netDiffValue > 0 ? '+' : ''}${fmtMoney(r.netDiffValue)}
            </span>
          </div>
        `).join('')}</div>`
      : '<div class="empty-state"><strong>טרם בוצעו ספירות</strong>עבור ללשונית "התאמת מלאי" כדי לבצע ספירה ראשונה.</div>';
  }

  // TAB 2: INVENTORY
  function getFilteredProducts() {
    const q = ($('#invSearch').value || '').trim().toLowerCase();
    const wh = $('#invFilterWarehouse').value;
    const cat = $('#invFilterCategory').value;
    const st = $('#invFilterStatus').value;

    let list = state.products.filter((p) => {
      if (wh && p.warehouse !== wh) return false;
      if (cat && p.category !== cat) return false;
      if (q) {
        const hay = `${p.name} ${p.sku} ${p.barcode} ${p.supplier} ${p.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (st === 'low' && p.qtyCartons > (p.minCartons || 0)) return false;
      if (st === 'expiry') {
        const d = daysUntil(p.expiry);
        if (d === null || d > 90) return false;
      }
      if (st === 'margin' && calcMarginPct(p.costUnit, p.priceStore) >= 15) return false;
      if (st === 'label' && p.hebrewLabel !== 'pending') return false;
      return true;
    });

    list.sort((a, b) => {
      const k = sortState.key;
      let va = a[k];
      let vb = b[k];
      if (k === 'marginPct') {
        va = calcMarginPct(a.costUnit, a.priceStore);
        vb = calcMarginPct(b.costUnit, b.priceStore);
      }
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sortState.dir;
      return String(va || '').localeCompare(String(vb || ''), 'he') * sortState.dir;
    });

    return list;
  }

  function renderInventory() {
    const list = getFilteredProducts();
    const tbody = $('#inventoryTbody');
    const tfoot = $('#inventoryTfoot');

    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="11"><div class="empty-state"><strong>לא נמצאו מוצרים תואמים</strong>נסה לשנות את הסינון או להוסיף מוצר חדש.</div></td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    let sumCartons = 0;
    let sumUnits = 0;
    let sumCost = 0;
    let sumStoreVal = 0;

    tbody.innerHTML = list.map((p) => {
      const units = p.qtyCartons * p.unitsPerCarton;
      const pallets = p.cartonsPerPallet > 0 ? p.qtyCartons / p.cartonsPerPallet : 0;
      const margin = calcMarginPct(p.costUnit, p.priceStore);
      const dLeft = daysUntil(p.expiry);
      sumCartons += p.qtyCartons;
      sumUnits += units;
      sumCost += units * p.costUnit;
      sumStoreVal += units * p.priceStore;

      const marginClass = margin >= 18 ? 'ok' : margin >= 15 ? 'warn' : 'crit';
      let expHtml = '<span class="chip muted">ללא</span>';
      if (dLeft !== null) {
        const expClass = dLeft <= 30 ? 'crit' : dLeft <= 90 ? 'warn' : 'ok';
        expHtml = `<span class="chip ${expClass}">${escHtml(p.expiry)}</span>`;
      }

      const badges = [];
      if (p.qtyCartons <= 0) badges.push('<span class="chip crit">אזל</span>');
      else if (p.qtyCartons <= (p.minCartons || 0)) badges.push('<span class="chip warn">נמוך</span>');
      else badges.push('<span class="chip ok">תקין</span>');
      if (p.hebrewLabel === 'pending') badges.push('<span class="chip warn">תווית</span>');

      return `
        <tr>
          <td>
            <span class="prod-title">${escHtml(p.name)}</span>
            <span class="prod-sub">${escHtml(p.sku || '—')} ${p.barcode ? '· ' + escHtml(p.barcode) : ''} · ${escHtml(p.supplier || '')}</span>
          </td>
          <td>${escHtml(whName(p.warehouse))}</td>
          <td class="num-col"><strong>${fmtNum(p.qtyCartons, 1)}</strong></td>
          <td class="num-col">
            <span>${fmtNum(units)} יח'</span>
            <span class="prod-sub">${fmtNum(pallets, 1)} משטחים</span>
          </td>
          <td class="num-col">${fmtMoney(p.costUnit)}</td>
          <td class="num-col">${fmtMoney(p.priceWholesale)}</td>
          <td class="num-col"><strong>${fmtMoney(p.priceStore)}</strong></td>
          <td class="num-col"><span class="chip ${marginClass}">${margin.toFixed(1)}%</span></td>
          <td>${expHtml}</td>
          <td>${badges.join(' ')}</td>
          <td>
            <button class="btn sm" type="button" data-edit="${p.id}">עריכה</button>
          </td>
        </tr>
      `;
    }).join('');

    tfoot.innerHTML = `
      <tr>
        <td colspan="2">סה"כ מוצגים (${list.length} פריטים)</td>
        <td class="num-col">${fmtNum(sumCartons, 1)} קרט'</td>
        <td class="num-col">${fmtNum(sumUnits)} יח'</td>
        <td class="num-col" colspan="2">שווי עלות: ${fmtMoney(sumCost)}</td>
        <td class="num-col" colspan="5">שווי מכירה לחנות: ${fmtMoney(sumStoreVal)}</td>
      </tr>
    `;
  }

  // TAB 3: RECONCILIATION
  function getRecProducts() {
    const wh = $('#recWarehouse').value;
    return state.products.filter((p) => !wh || p.warehouse === wh);
  }

  function calcRowDiff(p, draft) {
    const hasCount = draft && (draft.cartons !== '' || draft.singles !== '');
    if (!hasCount) return { counted: false, actualCartons: p.qtyCartons, diffCartons: 0, diffValue: 0 };
    const c = parseFloat(draft.cartons || '0') || 0;
    const s = parseFloat(draft.singles || '0') || 0;
    const actualCartons = c + (p.unitsPerCarton > 0 ? s / p.unitsPerCarton : 0);
    const diffCartons = Number((actualCartons - p.qtyCartons).toFixed(3));
    const diffValue = diffCartons * p.unitsPerCarton * p.costUnit;
    return { counted: true, actualCartons, diffCartons, diffValue };
  }

  function renderReconciliation() {
    const list = getRecProducts();
    const onlyDiffs = $('#recOnlyDiffs').checked;
    const tbody = $('#recTbody');

    let countedTotal = 0;
    let diffItemsCount = 0;
    let surplusVal = 0;
    let shortageVal = 0;

    const rowsHtml = [];

    list.forEach((p) => {
      const d = recDraft[p.id] || { cartons: '', singles: '', reason: '', note: '' };
      const res = calcRowDiff(p, d);
      if (res.counted) countedTotal++;
      if (res.counted && Math.abs(res.diffCartons) >= 0.001) {
        diffItemsCount++;
        if (res.diffValue > 0) surplusVal += res.diffValue;
        else shortageVal += res.diffValue;
      }

      if (onlyDiffs && (!res.counted || Math.abs(res.diffCartons) < 0.001)) return;

      const rowClass = !res.counted
        ? ''
        : res.diffCartons < -0.001
          ? 'row-diff-neg'
          : res.diffCartons > 0.001
            ? 'row-diff-pos'
            : '';

      const reasonOpts = DIFF_REASONS.map(
        (r) => `<option value="${r.id}" ${d.reason === r.id ? 'selected' : ''}>${escHtml(r.label)}</option>`
      ).join('');

      const diffLabel = !res.counted
        ? '—'
        : Math.abs(res.diffCartons) < 0.001
          ? '<span class="chip ok">תואם</span>'
          : `<strong class="num" style="color:${res.diffCartons < 0 ? 'var(--crit)' : 'var(--ok)'}">${res.diffCartons > 0 ? '+' : ''}${fmtNum(res.diffCartons, 2)}</strong>`;

      const valLabel = !res.counted || Math.abs(res.diffCartons) < 0.001
        ? '—'
        : `<strong class="num" style="color:${res.diffValue < 0 ? 'var(--crit)' : 'var(--ok)'}">${res.diffValue > 0 ? '+' : ''}${fmtMoney(res.diffValue)}</strong>`;

      rowsHtml.push(`
        <tr data-rec-row="${p.id}" class="${rowClass}">
          <td>
            <span class="prod-title">${escHtml(p.name)}</span>
            <span class="prod-sub">${escHtml(p.barcode || p.sku || '—')} · ${p.unitsPerCarton} יח'/קרט' · ${escHtml(whName(p.warehouse))}</span>
          </td>
          <td class="num-col"><strong>${fmtNum(p.qtyCartons, 2)}</strong></td>
          <td class="num-col">
            <input type="number" step="0.01" min="0" class="rec-input" data-rec-field="cartons" data-pid="${p.id}" value="${escHtml(d.cartons)}" placeholder="${fmtNum(p.qtyCartons, 1)}" aria-label="קרטונים שנספרו">
          </td>
          <td class="num-col">
            <input type="number" step="1" min="0" class="rec-input" data-rec-field="singles" data-pid="${p.id}" value="${escHtml(d.singles)}" placeholder="0" aria-label="יחידות בודדות">
          </td>
          <td class="num-col">${diffLabel}</td>
          <td class="num-col">${valLabel}</td>
          <td>
            <select class="rec-select" data-rec-field="reason" data-pid="${p.id}" aria-label="סיבת פער">${reasonOpts}</select>
          </td>
          <td>
            <input type="text" class="rec-note" data-rec-field="note" data-pid="${p.id}" value="${escHtml(d.note)}" placeholder="הערה...">
          </td>
        </tr>
      `);
    });

    tbody.innerHTML = rowsHtml.length
      ? rowsHtml.join('')
      : '<tr><td colspan="8"><div class="empty-state"><strong>אין שורות להצגה</strong>בחר מחסן אחר או בטל את הסינון "רק שורות עם פער".</div></td></tr>';

    const netVal = surplusVal + shortageVal;
    $('#recKpis').innerHTML = `
      <div class="kpi lead">
        <small>התקדמות ספירה</small>
        <strong>${countedTotal} / ${list.length}</strong>
        <span class="sub">פריטים שנספרו בסבב הנוכחי</span>
      </div>
      <div class="kpi ${diffItemsCount > 0 ? 'warn' : 'ok'}">
        <small>פריטים עם פער</small>
        <strong>${diffItemsCount}</strong>
        <span class="sub">עודף או חוסר מול המערכת</span>
      </div>
      <div class="kpi ok">
        <small>סה"כ עודפים (עלות)</small>
        <strong>+${fmtMoney(surplusVal)}</strong>
        <span class="sub">מעל מלאי המערכת</span>
      </div>
      <div class="kpi ${shortageVal < 0 ? 'crit' : ''}">
        <small>סה"כ חוסרים (עלות)</small>
        <strong>${fmtMoney(shortageVal)}</strong>
        <span class="sub">מתחת למלאי המערכת</span>
      </div>
      <div class="kpi ${netVal < 0 ? 'crit' : netVal > 0 ? 'ok' : ''}">
        <small>פער נטו בש"ח</small>
        <strong>${netVal > 0 ? '+' : ''}${fmtMoney(netVal)}</strong>
        <span class="sub">לפני מע"מ</span>
      </div>
    `;

    const badge = $('#badgeDiffs');
    badge.textContent = diffItemsCount;
    badge.hidden = diffItemsCount === 0;

    // History
    $('#recHistoryContainer').innerHTML = state.reconciliations.length
      ? `<div class="hist-list">${state.reconciliations.map((r) => `
          <div class="hist-item">
            <div>
              <strong>${escHtml(r.warehouseName)} &middot; ${escHtml(r.date)}</strong>
              <small>סופר: ${escHtml(r.counter)} &middot; נספרו ${r.countedItems} פריטים &middot; ${r.diffItems} פערים</small>
            </div>
            <div class="inline-controls">
              <span class="chip ${r.netDiffValue < 0 ? 'crit' : r.netDiffValue > 0 ? 'ok' : 'info'} num">
                פער נטו: ${r.netDiffValue > 0 ? '+' : ''}${fmtMoney(r.netDiffValue)}
              </span>
              <button type="button" class="btn sm" data-print-rec="${r.id}">הדפס דוח</button>
            </div>
          </div>
        `).join('')}</div>`
      : '<div class="empty-state"><strong>אין היסטוריית ספירות</strong>לאחר שתאשר ספירה, הדוח המלא יישמר כאן.</div>';
  }

  function commitReconciliation() {
    const list = getRecProducts();
    const countedRows = [];
    let netDiffValue = 0;

    list.forEach((p) => {
      const d = recDraft[p.id];
      const res = calcRowDiff(p, d);
      if (res.counted) {
        countedRows.push({
          productId: p.id,
          name: p.name,
          sku: p.sku,
          warehouse: p.warehouse,
          systemCartons: p.qtyCartons,
          actualCartons: Number(res.actualCartons.toFixed(2)),
          diffCartons: Number(res.diffCartons.toFixed(2)),
          diffValue: Number(res.diffValue.toFixed(2)),
          reason: d.reason || '',
          note: d.note || ''
        });
        netDiffValue += res.diffValue;
      }
    });

    if (!countedRows.length) {
      showToast('לא הוזנה כמות שנספרה באף שורה');
      return;
    }

    const diffRows = countedRows.filter((r) => Math.abs(r.diffCartons) >= 0.001);
    const whId = $('#recWarehouse').value;
    const whLabel = whId ? whName(whId) : 'כל המחסנים';
    const counter = ($('#recCounter').value || 'זוהיר').trim();
    const date = $('#recDate').value || todayStr();

    if (!confirm(`לאשר את הספירה (${countedRows.length} פריטים, ${diffRows.length} פערים, פער נטו ${fmtMoney(netDiffValue)}) ולעדכן את מלאי המערכת?`)) {
      return;
    }

    countedRows.forEach((row) => {
      const prod = state.products.find((p) => p.id === row.productId);
      if (prod) {
        prod.qtyCartons = row.actualCartons;
      }
      if (Math.abs(row.diffCartons) >= 0.001) {
        const reasonObj = DIFF_REASONS.find((r) => r.id === row.reason);
        state.movements.unshift({
          id: uid('mov'),
          date,
          type: 'reconcile',
          productId: row.productId,
          productName: row.name,
          warehouse: row.warehouse,
          deltaCartons: row.diffCartons,
          valueIls: row.diffValue,
          ref: `ספירת מלאי (${counter})${reasonObj && reasonObj.id ? ' · ' + reasonObj.label : ''}${row.note ? ' · ' + row.note : ''}`
        });
      }
    });

    state.reconciliations.unshift({
      id: uid('rec'),
      date,
      counter,
      warehouseId: whId,
      warehouseName: whLabel,
      countedItems: countedRows.length,
      diffItems: diffRows.length,
      netDiffValue: Number(netDiffValue.toFixed(2)),
      rows: countedRows
    });

    state.isSample = false;
    recDraft = {};
    saveState();
    renderAll();
    showToast(`הספירה אושרה! מלאי המערכת עודכן (${diffRows.length} פערים טופלו).`);
  }

  // TAB 4: MOVEMENTS
  function renderMovements() {
    const filter = $('#movFilterType').value;
    const list = state.movements.filter((m) => !filter || m.type === filter);
    const tbody = $('#movementsTbody');

    const typeMap = {
      in: { label: 'כניסה', cls: 'ok' },
      out: { label: 'יציאה / מכירה', cls: 'info' },
      transfer: { label: 'העברה', cls: 'muted' },
      reconcile: { label: 'התאמת ספירה', cls: 'warn' },
      waste: { label: 'פחת / דוגמה', cls: 'crit' }
    };

    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><strong>אין תנועות רשומות</strong>רשום כניסה, יציאה או העברה בטופס למעלה.</div></td></tr>';
      return;
    }

    tbody.innerHTML = list.slice(0, 150).map((m) => {
      const t = typeMap[m.type] || { label: m.type, cls: 'muted' };
      const sign = m.deltaCartons > 0 ? '+' : '';
      return `
        <tr>
          <td class="num">${escHtml(m.date)}</td>
          <td><span class="chip ${t.cls}">${t.label}</span></td>
          <td><strong>${escHtml(m.productName)}</strong></td>
          <td>${escHtml(whName(m.warehouse))}</td>
          <td class="num-col" style="color:${m.deltaCartons < 0 ? 'var(--crit)' : 'var(--ok)'}"><strong>${sign}${fmtNum(m.deltaCartons, 2)}</strong></td>
          <td class="num-col">${fmtMoney(m.valueIls)}</td>
          <td>${escHtml(m.ref || '—')}</td>
        </tr>
      `;
    }).join('');
  }

  // TAB 5: LANDED COST & PRICELIST
  function computeLanded() {
    const currency = $('#lcCurrency').value;
    const spotRate = currency === 'ILS' ? 1 : (parseFloat($('#lcRate').value) || 0);
    const customsRate = currency === 'ILS' ? 1 : spotRate * 1.005; // Bank of Israel + 0.5% customs rate
    const fobUnit = parseFloat($('#lcFobUnit').value) || 0;
    const upc = Math.max(1, parseInt($('#lcUnitsPerCarton').value, 10) || 1);
    const cartons = Math.max(1, parseInt($('#lcCartons').value, 10) || 1);
    const totalUnits = upc * cartons;
    const freightFx = parseFloat($('#lcFreight').value) || 0;
    const eur1 = $('#lcEur1').checked;
    const dutyPct = eur1 ? 0 : (parseFloat($('#lcDutyPct').value) || 0);
    const localCosts = parseFloat($('#lcLocalCosts').value) || 0;
    const labelCosts = parseFloat($('#lcLabelCost').value) || 0;
    const shelfPrice = parseFloat($('#lcShelfPrice').value) || 0;
    const targetMargin = Math.min(80, Math.max(1, parseFloat($('#lcTargetMargin').value) || 22));

    const goodsFx = fobUnit * totalUnits;
    const cifFx = goodsFx + freightFx;
    const goodsIls = goodsFx * spotRate;
    const freightIls = freightFx * spotRate;
    const cifCustomsIls = cifFx * customsRate;
    const dutyIls = cifCustomsIls * (dutyPct / 100);
    const importVatIls = (cifCustomsIls + dutyIls) * VAT_RATE; // Refundable input VAT

    const totalLandedExclVat = goodsIls + freightIls + dutyIls + localCosts + labelCosts;
    const costPerUnit = totalLandedExclVat / totalUnits;
    const costPerCarton = costPerUnit * upc;
    const cashNeededWithVat = totalLandedExclVat + importVatIls;

    // Suggested prices (excl VAT)
    const suggestedWholesale = costPerUnit / (1 - 0.16); // ~16% gross margin
    const suggestedStore = costPerUnit / (1 - targetMargin / 100);
    const storeInclVat = suggestedStore * (1 + VAT_RATE);
    const discountVsShelf = shelfPrice > 0 ? ((shelfPrice - storeInclVat) / shelfPrice) * 100 : null;

    return {
      currency, spotRate, customsRate, totalUnits, cartons, upc,
      cifCustomsIls, dutyIls, importVatIls, totalLandedExclVat,
      costPerUnit, costPerCarton, cashNeededWithVat,
      suggestedWholesale, suggestedStore, storeInclVat, shelfPrice, discountVsShelf, targetMargin
    };
  }

  function renderLandedCalc() {
    const r = computeLanded();
    let verdictCls = 'ok';
    let verdictText = 'עומד ביעד הכדאיות של זוליזאד';

    if (r.discountVsShelf !== null) {
      if (r.discountVsShelf >= 15) {
        verdictCls = 'ok';
        verdictText = `כדאי ליבוא! מחיר לחנות כולל מע"מ (${fmtMoney(r.storeInclVat)}) זול מהמדף ב-${r.discountVsShelf.toFixed(1)}% (יעד 15%+)`;
      } else if (r.discountVsShelf >= 8) {
        verdictCls = 'warn';
        verdictText = `גבולי: זול מהמדף ב-${r.discountVsShelf.toFixed(1)}% בלבד (היעד של זוליזאד הוא 15%+ מתחת למדף)`;
      } else {
        verdictCls = 'crit';
        verdictText = `לא כדאי במחיר הנוכחי: פער מול מדף ${r.discountVsShelf.toFixed(1)}% בלבד — נדרשת הוזלת ספק או הובלה`;
      }
    } else {
      verdictCls = 'warn';
      verdictText = 'הזן מחיר מדף ממוצע בישראל כדי לבדוק כדאיות מול השוק.';
    }

    $('#landedResult').innerHTML = `
      <div class="calc-summary-grid">
        <div class="calc-stat accent">
          <small>עלות נחיתה ליחידה (לפני מע"מ)</small>
          <strong>${fmtMoney(r.costPerUnit)}</strong>
        </div>
        <div class="calc-stat">
          <small>עלות נחיתה לקרטון</small>
          <strong>${fmtMoney(r.costPerCarton)}</strong>
        </div>
        <div class="calc-stat">
          <small>מחיר מומלץ למחסן (16%)</small>
          <strong>${fmtMoney(r.suggestedWholesale)}</strong>
        </div>
        <div class="calc-stat">
          <small>מחיר מומלץ לחנות (${r.targetMargin}%)</small>
          <strong>${fmtMoney(r.suggestedStore)}</strong>
        </div>
      </div>
      <div class="wh-meta">
        <span>שער מכס (+0.5%): <strong class="num">${r.customsRate.toFixed(4)}</strong></span>
        <span>בסיס CIF למכס: <strong class="num">${fmtMoney(r.cifCustomsIls)}</strong></span>
        <span>מכס: <strong class="num">${fmtMoney(r.dutyIls)}</strong></span>
        <span>מע"מ יבוא (מימון זמני, מוחזר): <strong class="num">${fmtMoney(r.importVatIls)}</strong></span>
        <span>סך תזרים נדרש (כולל מע"מ): <strong class="num">${fmtMoney(r.cashNeededWithVat)}</strong></span>
      </div>
      <div class="calc-verdict ${verdictCls}">
        <span>${verdictText}</span>
        <span class="num">סה"כ עלות משלוח: ${fmtMoney(r.totalLandedExclVat)}</span>
      </div>
    `;
  }

  function getPricelistRows() {
    const tier = $('#plTier').value;
    const vatMode = $('#plVat').value;
    const cat = $('#plCategory').value;
    const discount = Math.min(50, Math.max(0, parseFloat($('#plDiscount').value) || 0));
    const vatMult = vatMode === 'incl' ? (1 + VAT_RATE) : 1;
    const discMult = 1 - discount / 100;

    return state.products
      .filter((p) => !cat || p.category === cat)
      .map((p) => {
        const base = tier === 'wholesale' ? p.priceWholesale : p.priceStore;
        const unitPrice = base * discMult * vatMult;
        const cartonPrice = unitPrice * p.unitsPerCarton;
        return { ...p, unitPrice, cartonPrice };
      });
  }

  function renderPricelist() {
    const rows = getPricelistRows();
    const tbody = $('#pricelistTbody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state">אין מוצרים להצגה במחירון.</div></td></tr>';
      return;
    }
    tbody.innerHTML = rows.map((r) => `
      <tr>
        <td>
          <span class="prod-title">${escHtml(r.name)}</span>
          <span class="prod-sub">${escHtml(r.category || '')}${r.barcode ? ' · ' + escHtml(r.barcode) : ''}</span>
        </td>
        <td class="num">${r.unitsPerCarton}</td>
        <td class="num-col"><strong>${fmtMoney(r.unitPrice)}</strong></td>
        <td class="num-col">${fmtMoney(r.cartonPrice)}</td>
        <td class="num-col">
          <span class="chip ${r.qtyCartons > 0 ? 'ok' : 'crit'}">${r.qtyCartons > 0 ? fmtNum(r.qtyCartons, 0) + ' קרט\'' : 'אזל'}</span>
        </td>
      </tr>
    `).join('');
  }

  // Print Sheets (PDF via window.print)
  function printPricelistPdf() {
    const rows = getPricelistRows();
    const tierLabel = $('#plTier').value === 'wholesale' ? 'מחירון מחסנים / סיטונאי' : 'מחירון חנויות ומינימרקטים';
    const vatLabel = $('#plVat').value === 'incl' ? 'המחירים כוללים מע"מ (18%)' : 'המחירים לפני מע"מ';
    const discount = parseFloat($('#plDiscount').value) || 0;

    $('#printSheet').innerHTML = `
      <div class="ps-header">
        <div class="ps-brand">
          <img src="icon.svg" alt="זוליזאד">
          <div>
            <h1>זוליזאד יבוא ושיווק בע"מ — ${tierLabel}</h1>
            <p>${vatLabel}${discount > 0 ? ` · כולל הנחת לקוח ${discount}%` : ''} · תאריך הפקה: ${todayStr()}</p>
          </div>
        </div>
        <div class="ps-meta">
          <strong>Ali Alziadna &amp; Zoher Alziadna</strong><br>
          זוהיר: 055-4600666 | עלי: 055-4423666<br>
          zoher@zuli-zad.com | ח.פ 517416806
        </div>
      </div>
      <table class="ps-table">
        <thead>
          <tr>
            <th>מק"ט</th>
            <th>שם מוצר</th>
            <th>קטגוריה</th>
            <th>יח' בקרטון</th>
            <th>מחיר ליחידה</th>
            <th>מחיר לקרטון</th>
            <th>תוקף</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((r) => `
            <tr>
              <td>${escHtml(r.sku || '—')}</td>
              <td><strong>${escHtml(r.name)}</strong>${r.barcode ? `<br><small>${escHtml(r.barcode)}</small>` : ''}</td>
              <td>${escHtml(r.category || '—')}</td>
              <td class="num">${r.unitsPerCarton}</td>
              <td class="num"><strong>${fmtMoney(r.unitPrice)}</strong></td>
              <td class="num">${fmtMoney(r.cartonPrice)}</td>
              <td class="num">${escHtml(r.expiry || '—')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="ps-footer">
        <span>זוליזאד יבוא ושיווק בע"מ · אלפורקאן 11, רהט 8535700 · תעודת יבואן 19188</span>
        <span>ט.ל.ח · המחירים כפופים לזמינות המלאי</span>
      </div>
    `;
    window.print();
  }

  function printReconciliationPdf(record) {
    let rows, title, meta;
    if (record) {
      rows = record.rows;
      title = `דוח התאמת מלאי — ${record.warehouseName}`;
      meta = `תאריך: ${record.date} · נספר ע"י: ${record.counter} · פער נטו: ${fmtMoney(record.netDiffValue)}`;
    } else {
      const list = getRecProducts();
      rows = list.map((p) => {
        const d = recDraft[p.id] || { cartons: '', singles: '', reason: '', note: '' };
        const res = calcRowDiff(p, d);
        return {
          name: p.name,
          sku: p.sku,
          systemCartons: p.qtyCartons,
          actualCartons: res.counted ? Number(res.actualCartons.toFixed(2)) : null,
          diffCartons: res.counted ? Number(res.diffCartons.toFixed(2)) : null,
          diffValue: res.counted ? Number(res.diffValue.toFixed(2)) : 0,
          reason: d.reason || '',
          note: d.note || ''
        };
      });
      const whId = $('#recWarehouse').value;
      title = `טופס / דוח התאמת מלאי — ${whId ? whName(whId) : 'כל המחסנים'}`;
      meta = `תאריך: ${$('#recDate').value || todayStr()} · סופר: ${$('#recCounter').value || '—'}`;
    }

    $('#printSheet').innerHTML = `
      <div class="ps-header">
        <div class="ps-brand">
          <img src="icon.svg" alt="זוליזאד">
          <div>
            <h1>${escHtml(title)}</h1>
            <p>${escHtml(meta)}</p>
          </div>
        </div>
        <div class="ps-meta">
          <strong>זוליזאד יבוא ושיווק בע"מ</strong><br>
          ח.פ 517416806 | יבואן 19188<br>
          אלפורקאן 11, רהט
        </div>
      </div>
      <table class="ps-table">
        <thead>
          <tr>
            <th>מק"ט</th>
            <th>מוצר</th>
            <th>מלאי מערכת (קרט')</th>
            <th>ספירה בפועל (קרט')</th>
            <th>פער (קרט')</th>
            <th>שווי פער (₪)</th>
            <th>סיבה / הערה</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((r) => {
            const reasonObj = DIFF_REASONS.find((x) => x.id === r.reason);
            const noteStr = [reasonObj && reasonObj.id ? reasonObj.label : '', r.note].filter(Boolean).join(' · ');
            return `
              <tr>
                <td>${escHtml(r.sku || '—')}</td>
                <td><strong>${escHtml(r.name)}</strong></td>
                <td class="num">${fmtNum(r.systemCartons, 2)}</td>
                <td class="num">${r.actualCartons === null ? '______' : fmtNum(r.actualCartons, 2)}</td>
                <td class="num">${r.diffCartons === null ? '—' : (r.diffCartons > 0 ? '+' : '') + fmtNum(r.diffCartons, 2)}</td>
                <td class="num">${r.diffCartons === null ? '—' : fmtMoney(r.diffValue)}</td>
                <td>${escHtml(noteStr || '—')}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
      <div class="ps-footer">
        <span>חתימת סופר המלאי: _______________________</span>
        <span>אישור הנהלה (זוהיר / עלי): _______________________</span>
      </div>
    `;
    window.print();
  }

  // CSV / JSON Export & Import
  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function toCsvCell(v) {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportInventoryCsv() {
    const headers = ['מקט', 'ברקוד', 'שם מוצר', 'קטגוריה', 'ספק', 'מחסן', 'יחידות בקרטון', 'קרטונים במשטח', 'מלאי קרטונים', 'עלות יחידה', 'מחיר מחסן', 'מחיר חנות', 'מחיר מדף', 'תוקף'];
    const lines = [headers.join(',')];
    state.products.forEach((p) => {
      lines.push([
        p.sku, p.barcode, p.name, p.category, p.supplier, whName(p.warehouse),
        p.unitsPerCarton, p.cartonsPerPallet, p.qtyCartons, p.costUnit,
        p.priceWholesale, p.priceStore, p.shelfPrice, p.expiry
      ].map(toCsvCell).join(','));
    });
    downloadFile(`zulizad-inventory-${todayStr()}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    showToast('קובץ המלאי יוצא בהצלחה לאקסל (CSV)');
  }

  function exportPricelistCsv() {
    const rows = getPricelistRows();
    const headers = ['מקט', 'ברקוד', 'שם מוצר', 'קטגוריה', 'יחידות בקרטון', 'מחיר ליחידה', 'מחיר לקרטון', 'זמינות (קרטונים)'];
    const lines = [headers.join(',')];
    rows.forEach((r) => {
      lines.push([r.sku, r.barcode, r.name, r.category, r.unitsPerCarton, r.unitPrice.toFixed(2), r.cartonPrice.toFixed(2), r.qtyCartons].map(toCsvCell).join(','));
    });
    downloadFile(`zulizad-pricelist-${todayStr()}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    showToast('המחירון יוצא ל-CSV');
  }

  function exportMovementsCsv() {
    const headers = ['תאריך', 'סוג', 'מוצר', 'מחסן', 'שינוי קרטונים', 'שווי בשח', 'אסמכתא'];
    const lines = [headers.join(',')];
    state.movements.forEach((m) => {
      lines.push([m.date, m.type, m.productName, whName(m.warehouse), m.deltaCartons, (m.valueIls || 0).toFixed(2), m.ref].map(toCsvCell).join(','));
    });
    downloadFile(`zulizad-movements-${todayStr()}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    showToast('יומן התנועות יוצא ל-CSV');
  }

  function parseCsv(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ',') { row.push(cell); cell = ''; }
        else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (ch !== '\r') cell += ch;
      }
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim() !== ''));
  }

  function importCsvFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const rows = parseCsv(String(reader.result || ''));
      if (rows.length < 2) {
        showToast('קובץ ה-CSV ריק או לא תקין');
        return;
      }
      let added = 0;
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const name = (r[2] || r[0] || '').trim();
        if (!name) continue;
        const whMatch = WAREHOUSES.find((w) => w.name === (r[5] || '').trim() || w.id === (r[5] || '').trim());
        state.products.push({
          id: uid('p'),
          sku: (r[0] || '').trim(),
          barcode: (r[1] || '').trim(),
          name,
          category: (r[3] || 'כללי').trim(),
          supplier: (r[4] || '').trim(),
          warehouse: whMatch ? whMatch.id : 'tori_rahat',
          unitsPerCarton: Math.max(1, parseInt(r[6], 10) || 12),
          cartonsPerPallet: Math.max(1, parseInt(r[7], 10) || 40),
          qtyCartons: Math.max(0, parseFloat(r[8]) || 0),
          minCartons: 10,
          costUnit: Math.max(0, parseFloat(r[9]) || 0),
          priceWholesale: Math.max(0, parseFloat(r[10]) || 0),
          priceStore: Math.max(0, parseFloat(r[11]) || 0),
          shelfPrice: Math.max(0, parseFloat(r[12]) || 0),
          expiry: (r[13] || '').trim(),
          halal: 'certified',
          hebrewLabel: 'ready'
        });
        added++;
      }
      if (added > 0) {
        state.isSample = false;
        saveState();
        renderAll();
        showToast(`יובאו ${added} מוצרים בהצלחה`);
      } else {
        showToast('לא נמצאו שורות תקינות לייבוא');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  // Modal helpers
  function openProductModal(productId) {
    const dlg = $('#productDialog');
    const delBtn = $('#btnDeleteProduct');
    if (productId) {
      const p = state.products.find((x) => x.id === productId);
      if (!p) return;
      $('#productModalTitle').textContent = 'עריכת מוצר';
      $('#pId').value = p.id;
      $('#pName').value = p.name;
      $('#pSku').value = p.sku || '';
      $('#pBarcode').value = p.barcode || '';
      $('#pCategory').value = p.category || '';
      $('#pSupplier').value = p.supplier || '';
      $('#pWarehouse').value = p.warehouse || 'tori_rahat';
      $('#pExpiry').value = p.expiry || '';
      $('#pUnitsPerCarton').value = p.unitsPerCarton || 12;
      $('#pCartonsPerPallet').value = p.cartonsPerPallet || 40;
      $('#pQtyCartons').value = p.qtyCartons;
      $('#pMinCartons').value = p.minCartons ?? 10;
      $('#pCostUnit').value = p.costUnit;
      $('#pPriceWholesale').value = p.priceWholesale;
      $('#pPriceStore').value = p.priceStore;
      $('#pShelfPrice').value = p.shelfPrice || 0;
      $('#pHalal').value = p.halal || 'certified';
      $('#pHebrewLabel').value = p.hebrewLabel || 'ready';
      delBtn.hidden = false;
    } else {
      $('#productModalTitle').textContent = 'מוצר חדש';
      $('#productForm').reset();
      $('#pId').value = '';
      $('#pWarehouse').value = 'tori_rahat';
      $('#pUnitsPerCarton').value = 12;
      $('#pCartonsPerPallet').value = 40;
      $('#pMinCartons').value = 10;
      delBtn.hidden = true;
    }
    dlg.showModal();
  }

  // Tab navigation
  function switchTab(tabName) {
    $$('.tab').forEach((btn) => {
      btn.setAttribute('aria-selected', btn.dataset.tab === tabName ? 'true' : 'false');
    });
    $$('.panel').forEach((sec) => {
      sec.hidden = sec.id !== `panel-${tabName}`;
    });
  }

  // Events
  function bindEvents() {
    $$('.tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.addEventListener('click', (e) => {
      const goBtn = e.target.closest('[data-go]');
      if (goBtn) switchTab(goBtn.dataset.go);

      const editBtn = e.target.closest('[data-edit]');
      if (editBtn) openProductModal(editBtn.dataset.edit);

      const printRecBtn = e.target.closest('[data-print-rec]');
      if (printRecBtn) {
        const rec = state.reconciliations.find((r) => r.id === printRecBtn.dataset.printRec);
        if (rec) printReconciliationPdf(rec);
      }
    });

    // Header actions
    $('#btnAddProduct').addEventListener('click', () => openProductModal(null));
    $('#btnClearSample').addEventListener('click', () => {
      if (!confirm('לנקות את נתוני ההדגמה ולהתחיל עם מלאי ריק?')) return;
      state.isSample = false;
      state.products = [];
      state.movements = [];
      state.reconciliations = [];
      recDraft = {};
      saveState();
      renderAll();
      showToast('נתוני ההדגמה נוקו — אפשר להוסיף מוצרים או לייבא CSV');
    });

    $('#btnExportBackup').addEventListener('click', () => {
      downloadFile(`zulizad-inventory-backup-${todayStr()}.json`, JSON.stringify(state, null, 2), 'application/json');
      showToast('קובץ גיבוי מלא נשמר למחשב');
    });

    $('#btnRestoreBackup').addEventListener('click', () => $('#fileRestore').click());
    $('#fileRestore').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.products)) throw new Error('Invalid');
          state = {
            isSample: Boolean(parsed.isSample),
            products: parsed.products,
            movements: Array.isArray(parsed.movements) ? parsed.movements : [],
            reconciliations: Array.isArray(parsed.reconciliations) ? parsed.reconciliations : [],
            updatedAt: new Date().toISOString()
          };
          recDraft = {};
          saveState();
          renderAll();
          showToast('הגיבוי שוחזר בהצלחה');
        } catch (err) {
          showToast('שגיאה: קובץ הגיבוי אינו תקין');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('#btnImportCsv').addEventListener('click', () => $('#fileImportCsv').click());
    $('#fileImportCsv').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) importCsvFile(file);
      e.target.value = '';
    });

    $('#btnTheme').addEventListener('click', () => {
      const root = document.documentElement;
      const cur = root.getAttribute('data-theme');
      const next = cur === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      localStorage.setItem('zulizad_theme', next);
    });

    // Inventory filters & sort
    ['#invSearch', '#invFilterWarehouse', '#invFilterCategory', '#invFilterStatus'].forEach((sel) => {
      $(sel).addEventListener('input', renderInventory);
      $(sel).addEventListener('change', renderInventory);
    });

    $$('#inventoryTable th.sort').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (sortState.key === key) sortState.dir *= -1;
        else sortState = { key, dir: 1 };
        renderInventory();
      });
    });

    $('#btnExportInvCsv').addEventListener('click', exportInventoryCsv);

    // Product modal form
    $('#btnCloseProductModal').addEventListener('click', () => $('#productDialog').close());
    $('#btnCancelProduct').addEventListener('click', () => $('#productDialog').close());
    $('#btnDeleteProduct').addEventListener('click', () => {
      const id = $('#pId').value;
      if (!id || !confirm('למחוק את המוצר מהקטלוג?')) return;
      state.products = state.products.filter((p) => p.id !== id);
      delete recDraft[id];
      state.isSample = false;
      saveState();
      renderAll();
      $('#productDialog').close();
      showToast('המוצר נמחק');
    });

    $('#productForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('#pId').value;
      const payload = {
        id: id || uid('p'),
        sku: $('#pSku').value.trim(),
        barcode: $('#pBarcode').value.trim(),
        name: $('#pName').value.trim(),
        category: $('#pCategory').value.trim() || 'כללי',
        supplier: $('#pSupplier').value.trim(),
        warehouse: $('#pWarehouse').value,
        expiry: $('#pExpiry').value,
        unitsPerCarton: Math.max(1, parseInt($('#pUnitsPerCarton').value, 10) || 1),
        cartonsPerPallet: Math.max(1, parseInt($('#pCartonsPerPallet').value, 10) || 1),
        qtyCartons: Math.max(0, parseFloat($('#pQtyCartons').value) || 0),
        minCartons: Math.max(0, parseFloat($('#pMinCartons').value) || 0),
        costUnit: Math.max(0, parseFloat($('#pCostUnit').value) || 0),
        priceWholesale: Math.max(0, parseFloat($('#pPriceWholesale').value) || 0),
        priceStore: Math.max(0, parseFloat($('#pPriceStore').value) || 0),
        shelfPrice: Math.max(0, parseFloat($('#pShelfPrice').value) || 0),
        halal: $('#pHalal').value,
        hebrewLabel: $('#pHebrewLabel').value
      };

      if (id) {
        const idx = state.products.findIndex((p) => p.id === id);
        if (idx >= 0) state.products[idx] = payload;
        showToast('פרטי המוצר עודכנו');
      } else {
        state.products.unshift(payload);
        showToast('מוצר חדש נוסף למלאי');
      }
      state.isSample = false;
      saveState();
      renderAll();
      $('#productDialog').close();
    });

    // Reconciliation interactions
    $('#recWarehouse').addEventListener('change', renderReconciliation);
    $('#recOnlyDiffs').addEventListener('change', renderReconciliation);

    $('#recTbody').addEventListener('input', (e) => {
      const pid = e.target.dataset.pid;
      const field = e.target.dataset.recField;
      if (!pid || !field) return;
      if (!recDraft[pid]) recDraft[pid] = { cartons: '', singles: '', reason: '', note: '' };
      recDraft[pid][field] = e.target.value;
      // Update KPIs & row without losing focus on active input
      if (field === 'cartons' || field === 'singles') {
        const row = e.target.closest('tr');
        const p = state.products.find((x) => x.id === pid);
        if (row && p) {
          const res = calcRowDiff(p, recDraft[pid]);
          row.className = !res.counted ? '' : res.diffCartons < -0.001 ? 'row-diff-neg' : res.diffCartons > 0.001 ? 'row-diff-pos' : '';
          row.children[4].innerHTML = !res.counted
            ? '—'
            : Math.abs(res.diffCartons) < 0.001
              ? '<span class="chip ok">תואם</span>'
              : `<strong class="num" style="color:${res.diffCartons < 0 ? 'var(--crit)' : 'var(--ok)'}">${res.diffCartons > 0 ? '+' : ''}${fmtNum(res.diffCartons, 2)}</strong>`;
          row.children[5].innerHTML = !res.counted || Math.abs(res.diffCartons) < 0.001
            ? '—'
            : `<strong class="num" style="color:${res.diffValue < 0 ? 'var(--crit)' : 'var(--ok)'}">${res.diffValue > 0 ? '+' : ''}${fmtMoney(res.diffValue)}</strong>`;
        }
        updateRecKpisOnly();
      }
    });

    $('#recTbody').addEventListener('change', (e) => {
      const pid = e.target.dataset.pid;
      const field = e.target.dataset.recField;
      if (!pid || !field) return;
      if (!recDraft[pid]) recDraft[pid] = { cartons: '', singles: '', reason: '', note: '' };
      recDraft[pid][field] = e.target.value;
    });

    $('#recBarcode').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const q = e.target.value.trim().toLowerCase();
      if (!q) return;
      const list = getRecProducts();
      const found = list.find((p) => (p.barcode && p.barcode.toLowerCase() === q) || (p.sku && p.sku.toLowerCase() === q) || p.name.toLowerCase().includes(q));
      if (!found) {
        showToast(`לא נמצא מוצר תואם ל-"${e.target.value.trim()}"`);
        return;
      }
      const row = document.querySelector(`[data-rec-row="${found.id}"]`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.remove('row-flash');
        void row.offsetWidth;
        row.classList.add('row-flash');
        const inp = row.querySelector('[data-rec-field="cartons"]');
        if (inp) { inp.focus(); inp.select(); }
      }
      e.target.value = '';
    });

    $('#btnRecFillMatch').addEventListener('click', () => {
      getRecProducts().forEach((p) => {
        recDraft[p.id] = {
          cartons: String(p.qtyCartons),
          singles: '0',
          reason: '',
          note: recDraft[p.id]?.note || ''
        };
      });
      renderReconciliation();
      showToast('כל השורות סומנו כתואמות למלאי המערכת');
    });

    $('#btnRecReset').addEventListener('click', () => {
      recDraft = {};
      renderReconciliation();
      showToast('שדות הספירה אופסו');
    });

    $('#btnRecCommit').addEventListener('click', commitReconciliation);
    $('#btnRecPrint').addEventListener('click', () => printReconciliationPdf(null));

    // Movements form
    $('#movType').addEventListener('change', () => {
      const t = $('#movType').value;
      $('#movTargetWarehouseWrap').hidden = t !== 'transfer';
      $('#movPriceWrap').hidden = t === 'transfer' || t === 'waste';
      $('#movPriceLabel').textContent = t === 'out' ? 'מחיר מכירה ליחידה (₪ לפני מע"מ)' : 'עלות ליחידה (₪ לפני מע"מ)';
    });

    $('#movementForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const type = $('#movType').value;
      const pid = $('#movProduct').value;
      const qty = parseFloat($('#movQty').value) || 0;
      const unitPriceInput = parseFloat($('#movUnitPrice').value);
      const ref = $('#movRef').value.trim();
      const date = $('#movDate').value || todayStr();

      const prod = state.products.find((p) => p.id === pid);
      if (!prod || qty <= 0) {
        showToast('נא לבחור מוצר ולהזין כמות תקינה');
        return;
      }

      if (type === 'in') {
        const unitCost = !Number.isNaN(unitPriceInput) && unitPriceInput > 0 ? unitPriceInput : prod.costUnit;
        // Weighted average cost update when new cost provided
        if (!Number.isNaN(unitPriceInput) && unitPriceInput > 0) {
          const oldVal = prod.qtyCartons * prod.unitsPerCarton * prod.costUnit;
          const newVal = qty * prod.unitsPerCarton * unitPriceInput;
          const totalUnits = (prod.qtyCartons + qty) * prod.unitsPerCarton;
          if (totalUnits > 0) prod.costUnit = Number(((oldVal + newVal) / totalUnits).toFixed(2));
        }
        prod.qtyCartons = Number((prod.qtyCartons + qty).toFixed(2));
        state.movements.unshift({
          id: uid('mov'), date, type: 'in', productId: prod.id, productName: prod.name,
          warehouse: prod.warehouse, deltaCartons: qty, valueIls: qty * prod.unitsPerCarton * unitCost, ref: ref || 'כניסת סחורה'
        });
      } else if (type === 'out' || type === 'waste') {
        const salePrice = type === 'out'
          ? (!Number.isNaN(unitPriceInput) && unitPriceInput > 0 ? unitPriceInput : prod.priceStore)
          : prod.costUnit;
        prod.qtyCartons = Math.max(0, Number((prod.qtyCartons - qty).toFixed(2)));
        state.movements.unshift({
          id: uid('mov'), date, type, productId: prod.id, productName: prod.name,
          warehouse: prod.warehouse, deltaCartons: -qty, valueIls: qty * prod.unitsPerCarton * salePrice, ref: ref || (type === 'out' ? 'מכירה' : 'פחת / דוגמאות')
        });
      } else if (type === 'transfer') {
        const targetWh = $('#movTargetWarehouse').value;
        if (targetWh === prod.warehouse) {
          showToast('מחסן היעד זהה למחסן המקור');
          return;
        }
        prod.qtyCartons = Math.max(0, Number((prod.qtyCartons - qty).toFixed(2)));
        let dest = state.products.find((x) => x.warehouse === targetWh && ((prod.barcode && x.barcode === prod.barcode) || x.name === prod.name));
        if (dest) {
          dest.qtyCartons = Number((dest.qtyCartons + qty).toFixed(2));
        } else {
          dest = { ...prod, id: uid('p'), warehouse: targetWh, qtyCartons: qty };
          state.products.unshift(dest);
        }
        state.movements.unshift({
          id: uid('mov'), date, type: 'transfer', productId: prod.id, productName: prod.name,
          warehouse: prod.warehouse, deltaCartons: -qty, valueIls: qty * prod.unitsPerCarton * prod.costUnit,
          ref: `העברה אל ${whName(targetWh)}${ref ? ' · ' + ref : ''}`
        });
      }

      state.isSample = false;
      saveState();
      renderAll();
      $('#movQty').value = '';
      $('#movUnitPrice').value = '';
      $('#movRef').value = '';
      showToast('התנועה נרשמה והמלאי עודכן');
    });

    $('#movFilterType').addEventListener('change', renderMovements);
    $('#btnExportMovCsv').addEventListener('click', exportMovementsCsv);

    // Landed Cost Calculator
    $('#landedForm').addEventListener('input', () => {
      $('#lcDutyPct').disabled = $('#lcEur1').checked;
      $('#lcRate').disabled = $('#lcCurrency').value === 'ILS';
      if ($('#lcCurrency').value === 'ILS') $('#lcRate').value = '1';
      renderLandedCalc();
    });

    $('#lcProduct').addEventListener('change', () => {
      const p = state.products.find((x) => x.id === $('#lcProduct').value);
      if (p) {
        $('#lcUnitsPerCarton').value = p.unitsPerCarton;
        if (p.shelfPrice > 0) $('#lcShelfPrice').value = p.shelfPrice;
        renderLandedCalc();
      }
    });

    $('#btnApplyLanded').addEventListener('click', () => {
      const pid = $('#lcProduct').value;
      if (!pid) {
        showToast('בחר מוצר מהרשימה למעלה כדי לעדכן בו את העלות והמחירים');
        return;
      }
      const p = state.products.find((x) => x.id === pid);
      if (!p) return;
      const r = computeLanded();
      p.costUnit = Number(r.costPerUnit.toFixed(2));
      p.priceWholesale = Number(r.suggestedWholesale.toFixed(2));
      p.priceStore = Number(r.suggestedStore.toFixed(2));
      if (r.shelfPrice > 0) p.shelfPrice = r.shelfPrice;
      state.isSample = false;
      saveState();
      renderAll();
      showToast(`עלות ומחירי "${p.name}" עודכנו בהצלחה`);
    });

    // Pricelist controls
    ['#plTier', '#plVat', '#plCategory', '#plDiscount'].forEach((sel) => {
      $(sel).addEventListener('input', renderPricelist);
      $(sel).addEventListener('change', renderPricelist);
    });

    $('#btnPrintPricelist').addEventListener('click', printPricelistPdf);
    $('#btnExportPricelistCsv').addEventListener('click', exportPricelistCsv);

    $('#btnCopyWhatsapp').addEventListener('click', () => {
      const rows = getPricelistRows();
      const tierLabel = $('#plTier').value === 'wholesale' ? 'מחירון מחסנים' : 'מחירון חנויות';
      const vatLabel = $('#plVat').value === 'incl' ? 'כולל מע"מ' : 'לפני מע"מ';
      const lines = [
        `*זוליזאד יבוא ושיווק בע"מ — ${tierLabel}*`,
        `(${vatLabel} | נכון לתאריך ${todayStr()})`,
        ''
      ];
      rows.forEach((r) => {
        lines.push(`• *${r.name}* — ${r.unitPrice.toFixed(2)} ₪ ליח' (${r.cartonPrice.toFixed(2)} ₪ לקרטון של ${r.unitsPerCarton})`);
      });
      lines.push('', 'להזמנות: זוהיר 0554600666 | עלי 0554423666');
      navigator.clipboard.writeText(lines.join('\n')).then(
        () => showToast('המחירון הועתק — מוכן להדבקה בוואטסאפ!'),
        () => showToast('לא ניתן להעתיק אוטומטית בדפדפן זה')
      );
    });
  }

  function updateRecKpisOnly() {
    const list = getRecProducts();
    let countedTotal = 0, diffItemsCount = 0, surplusVal = 0, shortageVal = 0;
    list.forEach((p) => {
      const res = calcRowDiff(p, recDraft[p.id]);
      if (res.counted) countedTotal++;
      if (res.counted && Math.abs(res.diffCartons) >= 0.001) {
        diffItemsCount++;
        if (res.diffValue > 0) surplusVal += res.diffValue;
        else shortageVal += res.diffValue;
      }
    });
    const netVal = surplusVal + shortageVal;
    $('#recKpis').innerHTML = `
      <div class="kpi lead"><small>התקדמות ספירה</small><strong>${countedTotal} / ${list.length}</strong><span class="sub">פריטים שנספרו בסבב הנוכחי</span></div>
      <div class="kpi ${diffItemsCount > 0 ? 'warn' : 'ok'}"><small>פריטים עם פער</small><strong>${diffItemsCount}</strong><span class="sub">עודף או חוסר מול המערכת</span></div>
      <div class="kpi ok"><small>סה"כ עודפים (עלות)</small><strong>+${fmtMoney(surplusVal)}</strong><span class="sub">מעל מלאי המערכת</span></div>
      <div class="kpi ${shortageVal < 0 ? 'crit' : ''}"><small>סה"כ חוסרים (עלות)</small><strong>${fmtMoney(shortageVal)}</strong><span class="sub">מתחת למלאי המערכת</span></div>
      <div class="kpi ${netVal < 0 ? 'crit' : netVal > 0 ? 'ok' : ''}"><small>פער נטו בש"ח</small><strong>${netVal > 0 ? '+' : ''}${fmtMoney(netVal)}</strong><span class="sub">לפני מע"מ</span></div>
    `;
    const badge = $('#badgeDiffs');
    badge.textContent = diffItemsCount;
    badge.hidden = diffItemsCount === 0;
  }

  // Init
  const savedTheme = localStorage.getItem('zulizad_theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
  initSelects();
  bindEvents();
  $('#lcDutyPct').disabled = $('#lcEur1').checked;
  renderAll();
})();
