/* =========================================================
   家計簿アプリ  (旧: 我慢チェッカー)
   localStorage のみで動作する PWA
   ========================================================= */

document.addEventListener('DOMContentLoaded', () => {

/* ---------------------------------------------------------
   0. 定数・ユーティリティ
--------------------------------------------------------- */
const KEYS = {
  gaman: 'gamanData',
  use: 'useData',
  useLimits: 'useLimits',
  methods: 'paymentMethods',
  income: 'kakeiboIncome',
  expense: 'kakeiboExpense',
  fixed: 'kakeiboFixedCosts',
  invest: 'investData',
  investFixed: 'investFixed',
  metricsConfig: 'metricsConfig',
  creditGroupChecks: 'creditGroupChecks',
  growthStages: 'growthStages',
  stockTrades: 'stockTrades',
  appTitle: 'appTitle',
  fixedLog: 'generatedFixedLog'
};

const CATEGORY_LABEL = { tsumitate: 'NISA（積立）', seicho: 'NISA（成長）', ideco: 'iDeCo' };
const DEFAULT_CREDIT_NAMES = ['PayPay', '楽天', 'UFJ'];
// 引き落とし日（毎月）の初期値。媒体の編集画面から変更できる
const DEFAULT_PAY_DAY = { PayPay: 27, 楽天: 27, UFJ: 10 };

const currencyFormatter = new Intl.NumberFormat('ja-JP');
const fmt = n => currencyFormatter.format(Math.round(n || 0));
const genId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad2 = n => String(n).padStart(2, '0');
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const monthKeyOf = dateStr => dateStr.slice(0, 7);
const currentMonthKey = () => todayStr().slice(0, 7);
const daysInMonth = (year, month1to12) => new Date(year, month1to12, 0).getDate();
const escapeHTML = str => String(str).replace(/[&<>'"]/g, t => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
}[t]));
const formatMonthLabel = ym => {
  const [y, m] = ym.split('-');
  return `${y}年${parseInt(m, 10)}月`;
};
const addMonths = (ym, delta) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
};

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.error('load failed', key, e);
    return fallback;
  }
}
function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

/* ---------------------------------------------------------
   1. 状態の読み込み
--------------------------------------------------------- */
let gamanData = load(KEYS.gaman, []);
let useData = load(KEYS.use, []);
let useLimits = load(KEYS.useLimits, {});

// 決済媒体: 旧形式（文字列配列 / credit フラグのみの旧オブジェクト形式）からの移行に対応
function loadPaymentMethods() {
  const raw = load(KEYS.methods, null);
  const withDefaults = (name, overrides = {}) => Object.assign(
    { name, credit: DEFAULT_CREDIT_NAMES.includes(name), closingMode: 'monthEnd', closingDay: null, payDay: DEFAULT_PAY_DAY[name] || 27 },
    overrides
  );
  if (!raw || raw.length === 0) {
    return [
      withDefaults('現金'),
      withDefaults('PayPay'),
      withDefaults('楽天'),
      withDefaults('UFJ', { closingMode: 'custom', closingDay: 15 })
    ];
  }
  if (typeof raw[0] === 'string') {
    return raw.map(name => withDefaults(name, name === 'UFJ' ? { closingMode: 'custom', closingDay: 15 } : {}));
  }
  // 既存のオブジェクト形式（closingMode/closingDay が無い旧バージョン）を補完
  return raw.map(m => ({
    name: m.name,
    credit: !!m.credit,
    closingMode: m.closingMode || 'monthEnd',
    closingDay: m.closingDay != null ? m.closingDay : null,
    payDay: m.payDay != null ? m.payDay : (DEFAULT_PAY_DAY[m.name] || 27)
  }));
}
let paymentMethods = loadPaymentMethods();

let incomeData = load(KEYS.income, []);
let expenseData = load(KEYS.expense, []);
let fixedCosts = load(KEYS.fixed, []);
let investData = load(KEYS.invest, []);
let investFixed = load(KEYS.investFixed, []);
let stockTrades = load(KEYS.stockTrades, []);
let metricsConfig = load(KEYS.metricsConfig, { custom: [], hiddenBase: [] });
let creditGroupChecks = load(KEYS.creditGroupChecks, {});
let appTitle = load(KEYS.appTitle, '家計簿');

let useViewMonth = currentMonthKey();
let kakeiboViewMonth = currentMonthKey();
let dataViewMonth = currentMonthKey();

function saveAll() {
  save(KEYS.gaman, gamanData);
  save(KEYS.use, useData);
  save(KEYS.useLimits, useLimits);
  save(KEYS.methods, paymentMethods);
  save(KEYS.income, incomeData);
  save(KEYS.expense, expenseData);
  save(KEYS.fixed, fixedCosts);
  save(KEYS.invest, investData);
  save(KEYS.investFixed, investFixed);
  save(KEYS.metricsConfig, metricsConfig);
  save(KEYS.creditGroupChecks, creditGroupChecks);
  save(KEYS.growthStages, growthStages);
  save(KEYS.stockTrades, stockTrades);
  save(KEYS.appTitle, appTitle);
}

function isCreditMethod(methodName) {
  const pm = paymentMethods.find(p => p.name === methodName);
  return pm ? !!pm.credit : false;
}
function methodConfigOf(methodName) {
  return paymentMethods.find(p => p.name === methodName);
}
// 締め日設定に応じた表示ラベル（例: 「月末締め」「15日締め」）
function methodSettlementLabel(pm) {
  if (!pm || !pm.credit) return '';
  if (pm.closingMode === 'custom' && pm.closingDay) return `${pm.closingDay}日締め`;
  return '月末締め';
}
// 使用タブの記録がクレジット決済媒体の場合、締め日設定に応じて「どの月分の利用か（利用計上月）」を決める
// - 月末締め: 利用した月がそのまま計上月（支払いはその翌月）
// - 日付指定（締め日D）: 利用日が D 以前ならその月が計上月、D を過ぎていれば翌月が計上月
//   （例: 締め日15日の場合、8/16〜9/15の利用は「9月分」、9/16の利用は「10月分」）
function usageAttributionMonthOf(item) {
  const pm = methodConfigOf(item.method);
  if (!pm || !pm.credit) return monthKeyOf(item.date);
  if (pm.closingMode === 'custom' && pm.closingDay) {
    const d = parseInt(item.date.split('-')[2], 10);
    const D = parseInt(pm.closingDay, 10);
    return addMonths(monthKeyOf(item.date), d <= D ? 0 : 1);
  }
  return monthKeyOf(item.date);
}
// 家計簿上の支出計上月（実際の引き落とし月）＝利用計上月の翌月
// 現金などクレジット以外は支払った当月・当日。クレジットのみ翌月（引き落とし日）に計上する
function settlementMonthOf(item) {
  const pm = methodConfigOf(item.method);
  if (!pm || !pm.credit) return monthKeyOf(item.date);
  return addMonths(usageAttributionMonthOf(item), 1);
}
function settlementDateOf(item) {
  const pm = methodConfigOf(item.method);
  if (!pm || !pm.credit) return item.date;
  const sm = settlementMonthOf(item);
  const [y, m] = sm.split('-').map(Number);
  const payDay = parseInt(pm.payDay, 10) || parseInt(item.date.split('-')[2], 10);
  return `${sm}-${pad2(Math.min(payDay, daysInMonth(y, m)))}`;
}
function usageAttributionDateOf(item) {
  const am = usageAttributionMonthOf(item);
  if (am === monthKeyOf(item.date)) return item.date;
  const [y, m] = am.split('-').map(Number);
  const day = Math.min(parseInt(item.date.split('-')[2], 10), daysInMonth(y, m));
  return `${am}-${pad2(day)}`;
}

/* ---------------------------------------------------------
   2. タブ / サブタブ ナビゲーション
--------------------------------------------------------- */
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tabTarget));
});
function switchTab(tab) {
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tabTarget === tab));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.dataset.tab === tab));
  if (tab === 'data') renderDataTab();
  if (tab === 'kakeibo') renderBalanceChart();
  fitStatAmounts();
}

document.querySelectorAll('.subtab-switch').forEach(group => {
  const panelsWrap = group.parentElement;
  group.querySelectorAll('.subtab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      group.querySelectorAll('.subtab-btn').forEach(b => b.classList.toggle('active', b === btn));
      panelsWrap.querySelectorAll('.subtab-panel').forEach(p => p.classList.toggle('active', p.dataset.subpanel === btn.dataset.subtab));
    });
  });
});

/* ---------------------------------------------------------
   3. モーダル（編集・削除・各種フォーム）
--------------------------------------------------------- */
const modalOverlay = document.getElementById('modalOverlay');
const modalContent = document.getElementById('modalContent');

function closeModal() {
  modalOverlay.classList.remove('open');
  modalContent.innerHTML = '';
}
modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });

function openModal(html) {
  modalContent.innerHTML = `<div class="modal-close"></div>${html}`;
  modalOverlay.classList.add('open');
}

// 汎用: 項目編集モーダル（項目名・金額・日付・メモ [・決済媒体]）
function openEditItemModal({ title, name, price, date, method, memo, onSave, onDelete }) {
  const methodOptions = method !== undefined
    ? `<div class="form-group"><label>決済媒体</label><select id="mf_method">${paymentMethods.map(m => `<option value="${escapeHTML(m.name)}" ${m.name === method ? 'selected' : ''}>${escapeHTML(m.name)}${m.credit ? `（${methodSettlementLabel(m)}）` : ''}</option>`).join('')}</select></div>`
    : '';
  openModal(`
    <h3>${escapeHTML(title)}</h3>
    <div class="form-group"><label>項目</label><input type="text" id="mf_name" value="${escapeHTML(name)}"></div>
    <div class="form-row">
      <div class="form-group half"><label>金額 (¥)</label><input type="number" id="mf_price" value="${price}" min="1"></div>
      <div class="form-group half"><label>日付</label><input type="date" id="mf_date" value="${date}"></div>
    </div>
    ${methodOptions}
    <div class="form-group"><label>メモ</label><input type="text" id="mf_memo" value="${escapeHTML(memo || '')}" placeholder="任意"></div>
    <div class="modal-actions">
      <button class="btn-danger" id="mf_delete">削除</button>
      <button class="btn-primary accent-gaman-bg" id="mf_save"><span>保存</span></button>
    </div>
  `);
  document.getElementById('mf_save').addEventListener('click', () => {
    const newName = document.getElementById('mf_name').value.trim();
    const newPrice = parseInt(document.getElementById('mf_price').value, 10);
    const newDate = document.getElementById('mf_date').value;
    if (!newName || !newPrice || !newDate) return;
    const newMethod = method !== undefined ? document.getElementById('mf_method').value : undefined;
    const newMemo = document.getElementById('mf_memo').value.trim();
    onSave({ name: newName, price: newPrice, date: newDate, method: newMethod, memo: newMemo });
    closeModal();
  });
  document.getElementById('mf_delete').addEventListener('click', () => {
    if (confirm('この記録を削除しますか？')) {
      onDelete();
      closeModal();
    }
  });
}

/* ---------------------------------------------------------
   4. 固定費の自動反映
   - 家計簿の固定費は「表示中の月」に応じて生成する（支出日を迎えていなくても
     その月の記録として計上されるように、月を移動するたびに生成される）
   - 投資の固定費はこれまで通り実際の当月のみ生成する
--------------------------------------------------------- */
function ensureKakeiboFixedForMonth(ym) {
  const log = load(KEYS.fixedLog, []);
  const [y, m] = ym.split('-').map(Number);
  const lastDay = daysInMonth(y, m);
  let changed = false;

  fixedCosts.forEach(fc => {
    const logKey = `k_${fc.id}_${ym}`;
    if (!log.includes(logKey)) {
      const day = Math.min(parseInt(fc.day, 10), lastDay);
      const dateStr = `${ym}-${pad2(day)}`;
      const amount = fc.type === 'expense' ? (fc.totalPrice != null ? fc.totalPrice : fc.price) : fc.price;
      const entry = {
        id: genId(), name: fc.name, price: amount, date: dateStr, checked: false, fixedId: fc.id,
        memo: fc.memo || '', isSubscription: !!fc.isSubscription, options: fc.options || []
      };
      if (fc.type === 'income') {
        incomeData.push(entry);
      } else {
        entry.method = fc.method || (paymentMethods[0] && paymentMethods[0].name);
        expenseData.push(entry);
      }
      log.push(logKey);
      changed = true;
    }
  });

  if (changed) {
    saveAll();
    save(KEYS.fixedLog, log);
  }
}

function ensureInvestFixedGenerated() {
  const log = load(KEYS.fixedLog, []);
  const ym = currentMonthKey();
  const [y, m] = ym.split('-').map(Number);
  const lastDay = daysInMonth(y, m);
  let changed = false;

  investFixed.forEach(fc => {
    const logKey = `i_${fc.id}_${ym}`;
    if (!log.includes(logKey)) {
      const day = Math.min(parseInt(fc.day, 10), lastDay);
      const dateStr = `${ym}-${pad2(day)}`;
      investData.push({ id: genId(), category: fc.category, name: fc.name, price: fc.price, date: dateStr, fixedId: fc.id, memo: fc.memo || '' });
      log.push(logKey);
      changed = true;
    }
  });

  if (changed) {
    saveAll();
    save(KEYS.fixedLog, log);
  }
}

/* ---------------------------------------------------------
   5. 我慢タブ
--------------------------------------------------------- */
const gamanForm = document.getElementById('gamanForm');
document.getElementById('gamanDate').value = todayStr();

gamanForm.addEventListener('submit', e => {
  e.preventDefault();
  const name = document.getElementById('gamanName').value.trim();
  const price = parseInt(document.getElementById('gamanPrice').value, 10);
  const date = document.getElementById('gamanDate').value;
  const memo = document.getElementById('gamanMemo').value.trim();
  if (!name || !price || !date) return;
  gamanData.push({ id: genId(), name, price, date, memo });
  saveAll();
  document.getElementById('gamanName').value = '';
  document.getElementById('gamanPrice').value = '';
  document.getElementById('gamanMemo').value = '';
  renderGamanTab();
  renderDataTabIfActive();
});

document.querySelector('[data-clear="gaman"]').addEventListener('click', () => {
  if (gamanData.length === 0) return;
  if (confirm('我慢の履歴をすべて削除しますか？この操作は元に戻せません。')) {
    gamanData = [];
    saveAll();
    renderGamanTab();
  }
});

function renderHistoryGrouped(container, items, { onItemClick, priceClass = null, renderMeta = null, groupKeyFn = null } = {}) {
  container.innerHTML = '';
  if (items.length === 0) {
    container.innerHTML = `<div class="empty-state">まだ記録がありません。</div>`;
    return;
  }
  const keyFn = groupKeyFn || (item => monthKeyOf(item.date));
  const groups = {};
  items.forEach(item => {
    const key = keyFn(item);
    if (!groups[key]) groups[key] = { items: [], total: 0 };
    groups[key].items.push(item);
    groups[key].total += item.price;
  });
  const sortedKeys = Object.keys(groups).sort().reverse();
  sortedKeys.forEach(key => {
    const group = groups[key];
    group.items.sort((a, b) => new Date(b.date) - new Date(a.date));
    const wrap = document.createElement('div');
    wrap.className = 'month-group';
    const listHTML = group.items.map(item => {
      const meta = renderMeta ? renderMeta(item) : `<div class="item-meta">${item.date}</div>`;
      const memoHTML = item.memo ? `<div class="item-memo">${escapeHTML(item.memo)}</div>` : '';
      const pc = priceClass ? priceClass(item) : '';
      return `
        <li class="history-item" data-id="${item.id}">
          <div class="item-info">
            <div class="item-name">${escapeHTML(item.name)}</div>
            ${meta}
            ${memoHTML}
          </div>
          <div class="item-price ${pc}">¥${fmt(item.price)}</div>
        </li>`;
    }).join('');
    wrap.innerHTML = `
      <h3 class="month-title"><span>${formatMonthLabel(key)}</span><span class="month-total">¥${fmt(group.total)}</span></h3>
      <ul class="item-list">${listHTML}</ul>`;
    container.appendChild(wrap);
  });
  if (onItemClick) {
    container.querySelectorAll('.history-item').forEach(el => {
      el.addEventListener('click', () => onItemClick(el.dataset.id));
    });
  }
}

// 節約のモチベーション：累計我慢金額に応じて変化する「進化」ビジュアル
// プランクトン→魚→トカゲ→犬→猿→人間→ゴジラ、と具体的な生き物の変化で表現。
// アイコンは SVG のプリセットから選択、金額のしきい値・ラベルは自由に編集可能（growthStages に保存）
const ICON_LIBRARY = {
  plankton: '<svg viewBox="0 0 100 100" fill="currentColor"><ellipse cx="50" cy="55" rx="20" ry="16"/><circle cx="43" cy="50" r="3" fill="#fdf8f0"/><path d="M30 42 Q20 30 14 34" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M68 42 Q78 30 84 34" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M34 68 Q24 80 18 78" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M66 68 Q76 80 82 78" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M50 36 Q46 24 50 16" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/></svg>',
  fish: '<svg viewBox="0 0 100 100" fill="currentColor"><path d="M18 50 Q35 24 66 34 Q82 40 88 50 Q82 60 66 66 Q35 76 18 50 Z"/><path d="M14 50 L0 34 L0 66 Z"/><circle cx="62" cy="43" r="3.5" fill="#fdf8f0"/><path d="M48 34 L54 20 L62 34 Z" opacity="0.9"/></svg>',
  lizard: '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 55 Q35 40 52 48 Q68 55 82 46"/><path d="M82 46 Q94 40 97 28"/><path d="M34 60 L27 78"/><path d="M44 62 L39 80"/><path d="M60 60 L66 78"/><path d="M70 56 L78 74"/><circle cx="16" cy="55" r="1" fill="currentColor"/></svg>',
  dog: '<svg viewBox="0 0 100 100" fill="currentColor"><ellipse cx="46" cy="58" rx="26" ry="15"/><circle cx="74" cy="44" r="13"/><path d="M66 33 L60 20 L71 29 Z"/><path d="M80 32 L88 20 L83 32 Z"/><path d="M20 58 L13 76" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M32 65 L28 82" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M56 66 L54 82" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M66 62 L70 80" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M22 48 Q8 40 12 28" stroke="currentColor" stroke-width="6" fill="none" stroke-linecap="round"/></svg>',
  monkey: '<svg viewBox="0 0 100 100" fill="currentColor"><circle cx="50" cy="32" r="15"/><circle cx="35" cy="26" r="6"/><circle cx="65" cy="26" r="6"/><ellipse cx="50" cy="64" rx="19" ry="21"/><path d="M32 58 Q16 64 16 80" stroke="currentColor" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M68 58 Q84 64 84 80" stroke="currentColor" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M40 83 L37 96" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M60 83 L63 96" stroke="currentColor" stroke-width="7" stroke-linecap="round"/></svg>',
  human: '<svg viewBox="0 0 100 100" fill="currentColor"><circle cx="50" cy="20" r="10.5"/><path d="M38 34 h24 a6 6 0 016 6 v18 a6 6 0 01-6 6 h-24 a6 6 0 01-6-6 v-18 a6 6 0 016-6 z"/><path d="M35 39 L20 58" stroke="currentColor" stroke-width="8" stroke-linecap="round"/><path d="M65 39 L80 58" stroke="currentColor" stroke-width="8" stroke-linecap="round"/><path d="M43 64 L37 94" stroke="currentColor" stroke-width="9" stroke-linecap="round"/><path d="M57 64 L63 94" stroke="currentColor" stroke-width="9" stroke-linecap="round"/></svg>',
  godzilla: '<svg viewBox="0 0 100 100" fill="currentColor"><ellipse cx="48" cy="62" rx="24" ry="26"/><path d="M65 70 Q88 78 92 95" stroke="currentColor" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="42" cy="30" r="14"/><path d="M32 20 L27 8 L38 16 Z"/><path d="M43 15 L43 3 L52 12 Z"/><path d="M53 18 L58 6 L64 17 Z"/><path d="M28 34 L20 42" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M56 34 L64 42" stroke="currentColor" stroke-width="7" stroke-linecap="round"/><path d="M35 84 L28 98" stroke="currentColor" stroke-width="10" stroke-linecap="round"/><path d="M58 86 L66 99" stroke="currentColor" stroke-width="10" stroke-linecap="round"/></svg>'
};
const ICON_ORDER = ['plankton', 'fish', 'lizard', 'dog', 'monkey', 'human', 'godzilla'];

function defaultGrowthStages() {
  return [
    { id: genId(), min: 0, iconId: 'plankton', label: 'プランクトン' },
    { id: genId(), min: 1000, iconId: 'fish', label: '魚' },
    { id: genId(), min: 10000, iconId: 'lizard', label: 'トカゲ' },
    { id: genId(), min: 50000, iconId: 'dog', label: '犬' },
    { id: genId(), min: 200000, iconId: 'monkey', label: '猿' },
    { id: genId(), min: 500000, iconId: 'human', label: '人間' },
    { id: genId(), min: 1000000, iconId: 'godzilla', label: 'ゴジラ' }
  ];
}

// 旧デザイン（人型のみ）からの移行: アイコンIDを新セットへ置き換え、
// ラベルが旧デフォルトのまま（未編集）であれば新しいラベルに更新する。ユーザーが編集済みのラベルはそのまま残す。
const OLD_TO_NEW_ICON = { crouch: 'plankton', hunch: 'fish', semi: 'lizard', upright: 'dog', stand: 'monkey', triumph: 'human', victory: 'godzilla' };
const OLD_DEFAULT_LABEL_BY_ICON = { crouch: 'スタート', hunch: '一歩ずつ', semi: '前進中', upright: '自立', stand: '堂々', triumph: '達成', victory: '頂点' };
function migrateGrowthStages(stages) {
  return stages.map(s => {
    const newIcon = OLD_TO_NEW_ICON[s.iconId];
    if (!newIcon) return s;
    const wasDefaultLabel = OLD_DEFAULT_LABEL_BY_ICON[s.iconId] === s.label;
    const defaults = defaultGrowthStages().find(d => d.iconId === newIcon);
    return { ...s, iconId: newIcon, label: wasDefaultLabel && defaults ? defaults.label : s.label };
  });
}
const loadedGrowthStages = load(KEYS.growthStages, null);
let growthStages = loadedGrowthStages ? migrateGrowthStages(loadedGrowthStages) : defaultGrowthStages();

function sortedGrowthStages() {
  return [...growthStages].sort((a, b) => a.min - b.min);
}
function getGrowthInfo(total) {
  const stages = sortedGrowthStages();
  let idx = 0;
  for (let i = 0; i < stages.length; i++) {
    if (total >= stages[i].min) idx = i;
  }
  const stage = stages[idx];
  const next = stages[idx + 1];
  const pct = next ? Math.min(100, ((total - stage.min) / (next.min - stage.min)) * 100) : 100;
  return { stage, next, pct };
}
function iconSvg(iconId) {
  return ICON_LIBRARY[iconId] || ICON_LIBRARY.plankton;
}

document.getElementById('editGrowthBtn').addEventListener('click', () => openGrowthSettingsModal());

function openGrowthSettingsModal() {
  let editingId = null;
  let selectedIcon = 'plankton';

  const renderList = () => sortedGrowthStages().map(s => `
    <div class="metric-manage-item">
      <div class="growth-stage-row">
        <div class="stage-icon-preview">${iconSvg(s.iconId)}</div>
        <div class="stage-info">
          <span class="stage-name">${escapeHTML(s.label)}</span>
          <span class="stage-amount">¥${fmt(s.min)}以上</span>
        </div>
      </div>
      <span class="method-row-actions">
        <button class="btn-text edit-stage" data-id="${s.id}">編集</button>
        <button class="del-metric del-stage" data-id="${s.id}" ${growthStages.length <= 1 ? 'disabled' : ''}>削除</button>
      </span>
    </div>`).join('');

  const iconPickerHTML = () => ICON_ORDER.map(id => `
    <div class="icon-grid-option ${id === selectedIcon ? 'selected' : ''}" data-icon="${id}">${ICON_LIBRARY[id]}</div>
  `).join('');

  const formTitle = () => editingId === null ? '新しい段階を追加' : '段階を編集';
  const formHTML = () => {
    const s = editingId === null ? { label: '', min: '' } : growthStages.find(g => g.id === editingId);
    return `
    <div class="form-group"><label>${formTitle()}</label></div>
    <div class="form-group">
      <label for="stageLabelInput">名前</label>
      <input type="text" id="stageLabelInput" placeholder="例: がんばり中" value="${escapeHTML(s.label)}">
    </div>
    <div class="form-group">
      <label for="stageMinInput">しきい値（この金額以上で到達）</label>
      <input type="number" id="stageMinInput" min="0" placeholder="10000" value="${s.min}">
    </div>
    <div class="form-group">
      <label>アイコン</label>
      <div class="icon-grid-picker" id="iconGridPicker">${iconPickerHTML()}</div>
    </div>
    <div class="modal-actions">
      ${editingId !== null ? '<button type="button" class="btn-danger" id="cancelEditStageBtn">キャンセル</button>' : ''}
      <button class="btn-primary accent-gaman-bg" id="saveStageBtn"><span>${editingId === null ? '追加' : '更新'}</span></button>
    </div>
  `;
  };

  openModal(`
    <h3>育成の設定</h3>
    <p class="hint-text">今月の我慢金額に応じて表示が変化します（毎月リセットされます）。段階・金額・アイコンは自由に編集できます。</p>
    <div id="stagesListWrap" class="metric-manage-list">${renderList()}</div>
    <div id="stageFormWrap">${formHTML()}</div>
    <div class="modal-actions"><button class="btn-text" id="growthCloseBtn">閉じる</button></div>
  `);

  function wireForm() {
    document.getElementById('iconGridPicker').querySelectorAll('.icon-grid-option').forEach(opt => {
      opt.addEventListener('click', () => {
        selectedIcon = opt.dataset.icon;
        document.getElementById('iconGridPicker').querySelectorAll('.icon-grid-option').forEach(o => o.classList.toggle('selected', o.dataset.icon === selectedIcon));
      });
    });
    document.getElementById('saveStageBtn').addEventListener('click', () => {
      const label = document.getElementById('stageLabelInput').value.trim();
      const min = parseInt(document.getElementById('stageMinInput').value, 10);
      if (!label || isNaN(min) || min < 0) return;
      if (editingId === null) {
        growthStages.push({ id: genId(), min, iconId: selectedIcon, label });
      } else {
        const s = growthStages.find(g => g.id === editingId);
        s.label = label; s.min = min; s.iconId = selectedIcon;
        editingId = null;
      }
      saveAll();
      renderGamanTab();
      rerender();
    });
    const cancelBtn = document.getElementById('cancelEditStageBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', () => { editingId = null; selectedIcon = 'plankton'; rerender(); });
  }

  function rerender() {
    document.getElementById('stagesListWrap').innerHTML = renderList();
    document.getElementById('stageFormWrap').innerHTML = formHTML();
    document.getElementById('stagesListWrap').querySelectorAll('.del-stage').forEach(btn => {
      btn.addEventListener('click', () => {
        growthStages = growthStages.filter(g => g.id !== btn.dataset.id);
        if (editingId === btn.dataset.id) editingId = null;
        saveAll();
        renderGamanTab();
        rerender();
      });
    });
    document.getElementById('stagesListWrap').querySelectorAll('.edit-stage').forEach(btn => {
      btn.addEventListener('click', () => {
        editingId = btn.dataset.id;
        const s = growthStages.find(g => g.id === editingId);
        selectedIcon = s ? s.iconId : 'plankton';
        rerender();
      });
    });
    wireForm();
  }
  rerender();
  document.getElementById('growthCloseBtn').addEventListener('click', closeModal);
}

let gamanMonthlyChart = null;

function renderGamanTab() {
  const total = gamanData.reduce((s, i) => s + i.price, 0);
  document.getElementById('gamanTotal').textContent = fmt(total);

  // 今月の我慢額（育成ビジュアルは毎月リセットされ、今月分の金額のみで判定する）
  const thisMonth = currentMonthKey();
  const lastMonth = addMonths(thisMonth, -1);
  const thisMonthTotal = gamanData.filter(i => monthKeyOf(i.date) === thisMonth).reduce((s, i) => s + i.price, 0);
  const lastMonthTotal = gamanData.filter(i => monthKeyOf(i.date) === lastMonth).reduce((s, i) => s + i.price, 0);

  // 育成ビジュアル（今月の我慢額ベース）
  const { stage, next, pct } = getGrowthInfo(thisMonthTotal);
  document.getElementById('growthEmoji').innerHTML = iconSvg(stage.iconId);
  document.getElementById('growthLabel').textContent = stage.label;
  document.getElementById('growthSub').textContent = next
    ? `次の「${next.label}」まであと¥${fmt(next.min - thisMonthTotal)}（今月分）`
    : '今月、最高段階に到達しました！';
  document.getElementById('growthProgressBar').style.width = pct + '%';

  // 先月との比較
  const diff = thisMonthTotal - lastMonthTotal;
  const compareEl = document.getElementById('gamanMonthCompare');
  if (lastMonthTotal === 0 && thisMonthTotal === 0) {
    compareEl.textContent = '今月も我慢を記録してみましょう';
  } else if (diff > 0) {
    compareEl.textContent = `先月より¥${fmt(diff)}多く我慢できています！このペースを続けましょう 👏`;
  } else if (diff < 0) {
    compareEl.textContent = `先月より¥${fmt(Math.abs(diff))}少なめです。今月も一つずつ記録していきましょう`;
  } else {
    compareEl.textContent = '先月と同じペースです';
  }

  renderGamanMonthlyChart();

  renderHistoryGrouped(document.getElementById('gamanHistory'), gamanData, {
    onItemClick: id => {
      const item = gamanData.find(i => i.id === id);
      if (!item) return;
      openEditItemModal({
        title: '我慢の記録を編集',
        name: item.name, price: item.price, date: item.date, memo: item.memo,
        onSave: v => {
          Object.assign(item, v);
          delete item.method;
          saveAll();
          renderGamanTab();
          renderDataTabIfActive();
        },
        onDelete: () => {
          gamanData = gamanData.filter(i => i.id !== id);
          saveAll();
          renderGamanTab();
          renderDataTabIfActive();
        }
      });
    }
  });
}

function renderGamanMonthlyChart() {
  if (typeof Chart === 'undefined') return;
  const months = lastNMonthKeysEndingAt(currentMonthKey(), 6);
  const labels = months.map(m => m.slice(5) + '月');
  const values = months.map(m => gamanData.filter(i => monthKeyOf(i.date) === m).reduce((s, i) => s + i.price, 0));

  const ctx = document.getElementById('gamanMonthlyChart').getContext('2d');
  if (gamanMonthlyChart) gamanMonthlyChart.destroy();
  gamanMonthlyChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: 'rgba(79, 127, 181, 0.75)',
        borderRadius: 6,
        maxBarThickness: 34
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => '¥' + fmt(c.raw) } } },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#8a7c6c', font: { family: 'Noto Sans JP' } } },
        y: { grid: { color: 'rgba(90,70,45,0.08)' }, ticks: { color: '#8a7c6c', callback: v => '¥' + currencyFormatter.format(v) } }
      }
    }
  });
}

/* ---------------------------------------------------------
   6. 使用タブ
--------------------------------------------------------- */
const useForm = document.getElementById('useForm');
document.getElementById('useDate').value = todayStr();

function refreshMethodSelects() {
  const selects = ['useMethod', 'expenseMethod', 'fixedMethod'];
  selects.forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = paymentMethods.map(m => `<option value="${escapeHTML(m.name)}">${escapeHTML(m.name)}${m.credit ? `（${methodSettlementLabel(m)}）` : ''}</option>`).join('');
    if (paymentMethods.some(m => m.name === prev)) sel.value = prev;
  });
}
refreshMethodSelects();

document.getElementById('editMethodsBtn').addEventListener('click', () => {
  openMethodsModal();
});

function openMethodsModal() {
  let editingIdx = null;

  const renderList = () => paymentMethods.map((m, idx) => `
    <div class="metric-manage-item">
      <span>${escapeHTML(m.name)} ${m.credit ? `<span class="credit-tag">${methodSettlementLabel(m)}</span><span class="credit-tag">翌${m.payDay || 27}日払い</span>` : ''}</span>
      <span class="method-row-actions">
        <button class="btn-text edit-metric" data-idx="${idx}">編集</button>
        <button class="del-metric" data-idx="${idx}" ${paymentMethods.length <= 1 ? 'disabled' : ''}>削除</button>
      </span>
    </div>`).join('');

  const formTitle = () => editingIdx === null ? '新しい決済媒体を追加' : `「${escapeHTML(paymentMethods[editingIdx].name)}」を編集`;
  const formHTML = () => {
    const m = editingIdx === null ? { name: '', credit: false, closingMode: 'monthEnd', closingDay: 15 } : paymentMethods[editingIdx];
    return `
    <div class="form-group">
      <label id="methodFormTitle">${formTitle()}</label>
      <div class="limit-editor-row">
        <input type="text" id="newMethodInput" placeholder="例: 交通系IC" value="${escapeHTML(m.name)}" ${editingIdx !== null ? 'disabled' : ''}>
        <button class="btn-small" id="addMethodBtn">${editingIdx === null ? '追加' : '更新'}</button>
      </div>
    </div>
    <div class="form-group checkbox-group">
      <label class="checkbox-label"><input type="checkbox" id="newMethodCredit" ${m.credit ? 'checked' : ''}><span>クレジットカード（利用月より後の月に支出として計上）</span></label>
    </div>
    <div id="closingConfigWrap" class="options-wrap ${m.credit ? '' : 'hidden'}">
      <label>締め日の設定</label>
      <select id="closingModeSelect">
        <option value="monthEnd" ${m.closingMode !== 'custom' ? 'selected' : ''}>月末締め（利用月の翌月に計上）</option>
        <option value="custom" ${m.closingMode === 'custom' ? 'selected' : ''}>日付を指定する</option>
      </select>
      <div id="closingDayWrap" class="form-group ${m.closingMode === 'custom' ? '' : 'hidden'}" style="margin-top:8px;">
        <label for="closingDayInput">毎月の締め日（例: 15日締めなら「15」）</label>
        <input type="number" id="closingDayInput" min="1" max="31" value="${m.closingDay || 15}">
        <p class="hint-text">締め日以前の利用は翌月払い、締め日を過ぎた利用は翌々月払いになります。</p>
      </div>
      <div class="form-group" style="margin-top:8px;">
        <label for="payDayInput">引き落とし日（毎月・グラフの変動日に使います）</label>
        <input type="number" id="payDayInput" min="1" max="31" value="${m.payDay || 27}">
      </div>
    </div>
    ${editingIdx !== null ? '<button type="button" class="btn-text" id="cancelEditMethodBtn">編集をキャンセル</button>' : ''}
  `;
  };

  openModal(`
    <h3>決済媒体を編集</h3>
    <div id="methodsListWrap" class="metric-manage-list">${renderList()}</div>
    <div id="methodFormWrap">${formHTML()}</div>
    <div class="modal-actions"><button class="btn-primary accent-use-bg" id="methodsCloseBtn"><span>閉じる</span></button></div>
  `);

  function wireForm() {
    const creditCheckbox = document.getElementById('newMethodCredit');
    creditCheckbox.addEventListener('change', () => {
      document.getElementById('closingConfigWrap').classList.toggle('hidden', !creditCheckbox.checked);
    });
    const closingModeSelect = document.getElementById('closingModeSelect');
    closingModeSelect.addEventListener('change', () => {
      document.getElementById('closingDayWrap').classList.toggle('hidden', closingModeSelect.value !== 'custom');
    });
    document.getElementById('addMethodBtn').addEventListener('click', () => {
      const input = document.getElementById('newMethodInput');
      const val = input.value.trim();
      const credit = document.getElementById('newMethodCredit').checked;
      const closingMode = document.getElementById('closingModeSelect').value;
      const closingDay = closingMode === 'custom' ? (parseInt(document.getElementById('closingDayInput').value, 10) || 15) : null;
      const payDay = Math.min(31, Math.max(1, parseInt(document.getElementById('payDayInput').value, 10) || 27));
      if (editingIdx === null) {
        if (!val || paymentMethods.some(m => m.name === val)) return;
        paymentMethods.push({ name: val, credit, closingMode, closingDay, payDay });
      } else {
        const m = paymentMethods[editingIdx];
        m.credit = credit;
        m.closingMode = closingMode;
        m.closingDay = closingDay;
        m.payDay = payDay;
        editingIdx = null;
      }
      saveAll();
      refreshMethodSelects();
      rerender();
    });
    const cancelBtn = document.getElementById('cancelEditMethodBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', () => { editingIdx = null; rerender(); });
  }

  function rerender() {
    document.getElementById('methodsListWrap').innerHTML = renderList();
    document.getElementById('methodFormWrap').innerHTML = formHTML();
    document.getElementById('methodsListWrap').querySelectorAll('.del-metric').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx, 10);
        paymentMethods.splice(idx, 1);
        if (editingIdx === idx) editingIdx = null;
        saveAll();
        refreshMethodSelects();
        rerender();
      });
    });
    document.getElementById('methodsListWrap').querySelectorAll('.edit-metric').forEach(btn => {
      btn.addEventListener('click', () => {
        editingIdx = parseInt(btn.dataset.idx, 10);
        rerender();
      });
    });
    wireForm();
  }
  rerender();
  document.getElementById('methodsCloseBtn').addEventListener('click', closeModal);
}

useForm.addEventListener('submit', e => {
  e.preventDefault();
  const name = document.getElementById('useName').value.trim();
  const price = parseInt(document.getElementById('usePrice').value, 10);
  const date = document.getElementById('useDate').value;
  const method = document.getElementById('useMethod').value;
  const memo = document.getElementById('useMemo').value.trim();
  if (!name || !price || !date) return;
  useData.push({ id: genId(), name, price, date, method, memo, checked: false });
  saveAll();
  document.getElementById('useName').value = '';
  document.getElementById('usePrice').value = '';
  document.getElementById('useMemo').value = '';
  renderUseTab();
  renderKakeiboTab();
  renderDataTabIfActive();
});

document.querySelector('[data-clear="use"]').addEventListener('click', () => {
  if (useData.length === 0) return;
  if (confirm('使用の履歴をすべて削除しますか？この操作は元に戻せません。')) {
    useData = [];
    saveAll();
    renderUseTab();
    renderKakeiboTab();
  }
});

document.getElementById('saveLimitBtn').addEventListener('click', () => {
  const val = parseInt(document.getElementById('useLimitInput').value, 10);
  if (!val || val < 0) return;
  useLimits[useViewMonth] = val;
  saveAll();
  renderUseTab();
});

document.getElementById('usePrevMonth').addEventListener('click', () => { useViewMonth = addMonths(useViewMonth, -1); renderUseTab(); });
document.getElementById('useNextMonth').addEventListener('click', () => { useViewMonth = addMonths(useViewMonth, 1); renderUseTab(); });

function openUseEditModal(id) {
  const item = useData.find(i => i.id === id);
  if (!item) return;
  openEditItemModal({
    title: '使用の記録を編集',
    name: item.name, price: item.price, date: item.date, method: item.method, memo: item.memo,
    onSave: v => {
      Object.assign(item, v);
      saveAll();
      renderUseTab();
      renderKakeiboTab();
      renderDataTabIfActive();
    },
    onDelete: () => {
      useData = useData.filter(i => i.id !== id);
      saveAll();
      renderUseTab();
      renderKakeiboTab();
      renderDataTabIfActive();
    }
  });
}

function renderUseTab() {
  document.getElementById('useMonthLabel').textContent = formatMonthLabel(useViewMonth);
  const ym = useViewMonth;
  // クレジット決済は締め日設定に応じた「利用計上月」でその月の使用として扱う（現金は利用日そのまま）
  const monthItems = useData.filter(i => usageAttributionMonthOf(i) === ym);
  const monthTotal = monthItems.reduce((s, i) => s + i.price, 0);
  const limit = useLimits[ym] || 0;
  const remaining = limit - monthTotal;

  document.getElementById('useMonthTotal').textContent = fmt(monthTotal);
  const remEl = document.getElementById('useRemaining');
  remEl.textContent = (remaining < 0 ? '-' : '') + fmt(Math.abs(remaining));
  remEl.style.color = remaining < 0 ? 'var(--danger)' : 'var(--success)';

  const pct = limit > 0 ? Math.min(100, (monthTotal / limit) * 100) : 0;
  const bar = document.getElementById('useProgressBar');
  bar.style.width = pct + '%';
  bar.classList.toggle('over', limit > 0 && monthTotal > limit);

  document.getElementById('useLimitInput').value = limit || '';
  fitStatAmounts();

  renderHistoryGrouped(document.getElementById('useHistory'), monthItems, {
    onItemClick: openUseEditModal,
    groupKeyFn: item => usageAttributionMonthOf(item),
    renderMeta: item => `<div class="item-meta">${item.date}<span class="method-tag">${escapeHTML(item.method || '')}</span>${isCreditMethod(item.method) ? `<span class="credit-tag">${methodSettlementLabel(methodConfigOf(item.method))}</span>` : ''}</div>`
  });
}

/* ---------------------------------------------------------
   7. 家計簿タブ
--------------------------------------------------------- */
document.getElementById('incomeDate').value = todayStr();
document.getElementById('expenseDate').value = todayStr();

document.getElementById('incomeForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = document.getElementById('incomeName').value.trim();
  const price = parseInt(document.getElementById('incomePrice').value, 10);
  const date = document.getElementById('incomeDate').value;
  const memo = document.getElementById('incomeMemo').value.trim();
  if (!name || !price || !date) return;
  incomeData.push({ id: genId(), name, price, date, checked: false, memo });
  saveAll();
  document.getElementById('incomeName').value = '';
  document.getElementById('incomePrice').value = '';
  document.getElementById('incomeMemo').value = '';
  renderKakeiboTab();
  renderDataTabIfActive();
});

document.getElementById('expenseForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = document.getElementById('expenseName').value.trim();
  const price = parseInt(document.getElementById('expensePrice').value, 10);
  const date = document.getElementById('expenseDate').value;
  const method = document.getElementById('expenseMethod').value;
  const memo = document.getElementById('expenseMemo').value.trim();
  if (!name || !price || !date) return;
  expenseData.push({ id: genId(), name, price, date, method, checked: false, memo });
  saveAll();
  document.getElementById('expenseName').value = '';
  document.getElementById('expensePrice').value = '';
  document.getElementById('expenseMemo').value = '';
  renderKakeiboTab();
  renderDataTabIfActive();
});

document.getElementById('kakeiboPrevMonth').addEventListener('click', () => { kakeiboViewMonth = addMonths(kakeiboViewMonth, -1); renderKakeiboTab(); });
document.getElementById('kakeiboNextMonth').addEventListener('click', () => { kakeiboViewMonth = addMonths(kakeiboViewMonth, 1); renderKakeiboTab(); });

/* ---- 固定費フォーム（メモ・サブスク・オプション） ---- */
let fixedOptionsState = [];

function updateFixedOptionsTotal() {
  const base = parseInt(document.getElementById('fixedPrice').value, 10) || 0;
  const optSum = fixedOptionsState.reduce((s, o) => s + (o.price || 0), 0);
  document.getElementById('fixedOptionsTotalDisplay').textContent = '¥' + fmt(base + optSum);
}
function renderFixedOptionsList() {
  const wrap = document.getElementById('fixedOptionsList');
  wrap.innerHTML = fixedOptionsState.map(opt => `
    <div class="option-row" data-id="${opt.id}">
      <input type="text" class="opt-name" placeholder="例: 4Kオプション" value="${escapeHTML(opt.name)}">
      <input type="number" class="opt-price" placeholder="500" min="0" value="${opt.price || ''}">
      <button type="button" class="remove-option" data-id="${opt.id}">×</button>
    </div>`).join('');
  wrap.querySelectorAll('.opt-name').forEach(inp => inp.addEventListener('input', e => {
    const id = e.target.closest('.option-row').dataset.id;
    const opt = fixedOptionsState.find(o => o.id === id);
    if (opt) opt.name = e.target.value;
  }));
  wrap.querySelectorAll('.opt-price').forEach(inp => inp.addEventListener('input', e => {
    const id = e.target.closest('.option-row').dataset.id;
    const opt = fixedOptionsState.find(o => o.id === id);
    if (opt) opt.price = parseInt(e.target.value, 10) || 0;
    updateFixedOptionsTotal();
  }));
  wrap.querySelectorAll('.remove-option').forEach(btn => btn.addEventListener('click', () => {
    fixedOptionsState = fixedOptionsState.filter(o => o.id !== btn.dataset.id);
    renderFixedOptionsList();
    updateFixedOptionsTotal();
  }));
}
document.getElementById('fixedAddOptionBtn').addEventListener('click', () => {
  fixedOptionsState.push({ id: genId(), name: '', price: 0 });
  renderFixedOptionsList();
});
document.getElementById('fixedPrice').addEventListener('input', updateFixedOptionsTotal);
document.getElementById('fixedIsSub').addEventListener('change', e => {
  document.getElementById('fixedOptionsWrap').classList.toggle('hidden', !e.target.checked);
  updateFixedOptionsTotal();
});
document.getElementById('fixedType').addEventListener('change', e => {
  const isExpense = e.target.value === 'expense';
  document.getElementById('fixedMethodWrap').style.display = isExpense ? 'flex' : 'none';
  document.getElementById('fixedSubWrap').style.display = isExpense ? 'flex' : 'none';
  if (!isExpense) {
    document.getElementById('fixedIsSub').checked = false;
    document.getElementById('fixedOptionsWrap').classList.add('hidden');
    fixedOptionsState = [];
    renderFixedOptionsList();
  }
});

document.getElementById('fixedForm').addEventListener('submit', e => {
  e.preventDefault();
  const type = document.getElementById('fixedType').value;
  const name = document.getElementById('fixedName').value.trim();
  const day = parseInt(document.getElementById('fixedDay').value, 10);
  const basePrice = parseInt(document.getElementById('fixedPrice').value, 10);
  const method = document.getElementById('fixedMethod').value;
  const memo = document.getElementById('fixedMemo').value.trim();
  const isSub = type === 'expense' && document.getElementById('fixedIsSub').checked;
  const options = isSub ? fixedOptionsState.filter(o => o.name.trim()).map(o => ({ id: o.id, name: o.name.trim(), price: o.price || 0 })) : [];
  if (!name || !day || !basePrice) return;
  const totalPrice = basePrice + options.reduce((s, o) => s + o.price, 0);
  fixedCosts.push({
    id: genId(), type, name, day, price: basePrice, totalPrice, memo,
    isSubscription: isSub, options, method: type === 'expense' ? method : undefined
  });
  saveAll();
  ensureKakeiboFixedForMonth(kakeiboViewMonth);
  document.getElementById('fixedDay').value = '';
  document.getElementById('fixedPrice').value = '';
  document.getElementById('fixedMemo').value = '';
  document.getElementById('fixedIsSub').checked = false;
  document.getElementById('fixedOptionsWrap').classList.add('hidden');
  fixedOptionsState = [];
  renderFixedOptionsList();
  updateFixedOptionsTotal();
  renderKakeiboTab();
  renderDataTabIfActive();
});

function openIncomeEditModal(id) {
  const item = incomeData.find(i => i.id === id);
  if (!item) return;
  openEditItemModal({
    title: '収入を編集', name: item.name, price: item.price, date: item.date, memo: item.memo,
    onSave: v => { Object.assign(item, v); saveAll(); renderKakeiboTab(); renderDataTabIfActive(); },
    onDelete: () => { incomeData = incomeData.filter(i => i.id !== id); saveAll(); renderKakeiboTab(); renderDataTabIfActive(); }
  });
}
function openExpenseEditModal(id) {
  const item = expenseData.find(i => i.id === id);
  if (!item) return;
  openEditItemModal({
    title: '支出を編集', name: item.name, price: item.price, date: item.date, method: item.method, memo: item.memo,
    onSave: v => { Object.assign(item, v); saveAll(); renderKakeiboTab(); renderDataTabIfActive(); },
    onDelete: () => { expenseData = expenseData.filter(i => i.id !== id); saveAll(); renderKakeiboTab(); renderDataTabIfActive(); }
  });
}

/* ---- 固定費 編集モーダル（メモ・サブスク・オプション対応） ---- */
function openFixedCostEditModal(fc) {
  const isExpense = fc.type === 'expense';
  let optionsState = (fc.options || []).map(o => ({ ...o }));

  const methodOptions = isExpense
    ? `<div class="form-group"><label>決済媒体</label><select id="fmf_method">${paymentMethods.map(m => `<option value="${escapeHTML(m.name)}" ${m.name === fc.method ? 'selected' : ''}>${escapeHTML(m.name)}${m.credit ? `（${methodSettlementLabel(m)}）` : ''}</option>`).join('')}</select></div>`
    : '';
  const subToggle = isExpense ? `
    <div class="form-group checkbox-group">
      <label class="checkbox-label"><input type="checkbox" id="fmf_isSub" ${fc.isSubscription ? 'checked' : ''}><span>サブスクとして管理する</span></label>
    </div>
    <div id="fmf_optionsWrap" class="options-wrap ${fc.isSubscription ? '' : 'hidden'}">
      <label>オプション</label>
      <div id="fmf_optionsList" class="options-list"></div>
      <button type="button" id="fmf_addOptionBtn" class="btn-text">＋ オプションを追加</button>
      <div class="options-total">基本料金＋オプション合計：<span id="fmf_optionsTotalDisplay">¥0</span></div>
    </div>` : '';

  openModal(`
    <h3>固定費を編集</h3>
    <div class="form-group"><label>項目</label><input type="text" id="fmf_name" value="${escapeHTML(fc.name)}"></div>
    <div class="form-row">
      <div class="form-group half"><label>毎月の日にち</label><input type="number" id="fmf_day" min="1" max="31" value="${fc.day}"></div>
      <div class="form-group half"><label>基本料金 (¥)</label><input type="number" id="fmf_price" min="1" value="${fc.price}"></div>
    </div>
    ${methodOptions}
    <div class="form-group"><label>メモ</label><input type="text" id="fmf_memo" value="${escapeHTML(fc.memo || '')}"></div>
    ${subToggle}
    <div class="modal-actions">
      <button class="btn-danger" id="fmf_delete">削除</button>
      <button class="btn-primary accent-kakeibo-bg" id="fmf_save"><span>保存</span></button>
    </div>
  `);

  function renderOptRows() {
    const wrap = document.getElementById('fmf_optionsList');
    if (!wrap) return;
    wrap.innerHTML = optionsState.map(opt => `
      <div class="option-row" data-id="${opt.id}">
        <input type="text" class="fmf-opt-name" value="${escapeHTML(opt.name)}" placeholder="オプション名">
        <input type="number" class="fmf-opt-price" value="${opt.price || ''}" placeholder="金額" min="0">
        <button type="button" class="remove-option" data-id="${opt.id}">×</button>
      </div>`).join('');
    wrap.querySelectorAll('.fmf-opt-name').forEach(inp => inp.addEventListener('input', e => {
      const id = e.target.closest('.option-row').dataset.id;
      const opt = optionsState.find(o => o.id === id);
      if (opt) opt.name = e.target.value;
    }));
    wrap.querySelectorAll('.fmf-opt-price').forEach(inp => inp.addEventListener('input', e => {
      const id = e.target.closest('.option-row').dataset.id;
      const opt = optionsState.find(o => o.id === id);
      if (opt) opt.price = parseInt(e.target.value, 10) || 0;
      updateTotal();
    }));
    wrap.querySelectorAll('.remove-option').forEach(btn => btn.addEventListener('click', () => {
      optionsState = optionsState.filter(o => o.id !== btn.dataset.id);
      renderOptRows();
      updateTotal();
    }));
  }
  function updateTotal() {
    const disp = document.getElementById('fmf_optionsTotalDisplay');
    if (!disp) return;
    const base = parseInt(document.getElementById('fmf_price').value, 10) || 0;
    const sum = optionsState.reduce((s, o) => s + (o.price || 0), 0);
    disp.textContent = '¥' + fmt(base + sum);
  }
  if (isExpense) {
    renderOptRows();
    updateTotal();
    document.getElementById('fmf_isSub').addEventListener('change', e => {
      document.getElementById('fmf_optionsWrap').classList.toggle('hidden', !e.target.checked);
    });
    document.getElementById('fmf_addOptionBtn').addEventListener('click', () => {
      optionsState.push({ id: genId(), name: '', price: 0 });
      renderOptRows();
    });
    document.getElementById('fmf_price').addEventListener('input', updateTotal);
  }

  document.getElementById('fmf_save').addEventListener('click', () => {
    const name = document.getElementById('fmf_name').value.trim();
    const day = parseInt(document.getElementById('fmf_day').value, 10);
    const price = parseInt(document.getElementById('fmf_price').value, 10);
    if (!name || !day || !price) return;
    fc.name = name;
    fc.day = day;
    fc.price = price;
    fc.memo = document.getElementById('fmf_memo').value.trim();
    if (isExpense) {
      fc.method = document.getElementById('fmf_method').value;
      fc.isSubscription = document.getElementById('fmf_isSub').checked;
      fc.options = fc.isSubscription ? optionsState.filter(o => o.name.trim()) : [];
      fc.totalPrice = price + fc.options.reduce((s, o) => s + (o.price || 0), 0);
    } else {
      fc.totalPrice = price;
    }
    saveAll();
    renderKakeiboTab();
    renderDataTabIfActive();
    closeModal();
  });
  document.getElementById('fmf_delete').addEventListener('click', () => {
    if (confirm('この固定費を削除しますか？（今月以降、自動追加されなくなります）')) {
      fixedCosts = fixedCosts.filter(f => f.id !== fc.id);
      saveAll();
      renderKakeiboTab();
      closeModal();
    }
  });
}

function renderCheckableList(container, items, onToggle, onClick) {
  container.innerHTML = '';
  if (items.length === 0) {
    container.innerHTML = `<div class="empty-state">この月の記録はまだありません。</div>`;
    return;
  }
  items.sort((a, b) => new Date(a.date) - new Date(b.date));
  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'checklist-row';
    const linked = item.linked ? `<span class="linked-tag">使用</span>` : '';
    const credit = item.linked && isCreditMethod(item.method) ? `<span class="credit-tag">${methodSettlementLabel(methodConfigOf(item.method))}</span>` : '';
    const sub = item.isSubscription ? `<span class="sub-tag">サブスク</span>` : '';
    const memoHTML = item.memo ? `<div class="item-memo">${escapeHTML(item.memo)}</div>` : '';
    const optionsHTML = item.isSubscription && item.options && item.options.length
      ? `<div class="fixed-options-breakdown">${item.options.map(o => `+ ${escapeHTML(o.name)} ¥${fmt(o.price)}`).join('<br>')}</div>` : '';
    row.innerHTML = `
      <div class="check-toggle ${item.checked ? 'checked' : ''}" data-id="${item.id}" data-linked="${!!item.linked}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
      </div>
      <div class="history-item" data-id="${item.id}" data-linked="${!!item.linked}">
        <div class="item-info">
          <div class="item-name">${escapeHTML(item.name)} ${linked}${credit}${sub}</div>
          <div class="item-meta">${item.date}</div>
          ${memoHTML}
          ${optionsHTML}
        </div>
        <div class="item-price">¥${fmt(item.price)}</div>
      </div>`;
    container.appendChild(row);
  });
  container.querySelectorAll('.check-toggle').forEach(el => {
    el.addEventListener('click', () => onToggle(el.dataset.id));
  });
  container.querySelectorAll('.history-item').forEach(el => {
    el.addEventListener('click', () => onClick(el.dataset.id, el.dataset.linked === 'true'));
  });
}

// クレジット系（決済媒体の credit フラグが true）のグループは、項目ごとではなく
// 媒体ごとに1つのチェックボックスを表示する（明細行はチェックなしの単純な行として表示）
function renderPlainList(container, items, onClick) {
  container.innerHTML = '';
  if (items.length === 0) return;
  items.sort((a, b) => new Date(a.date) - new Date(b.date));
  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'history-item plain-row';
    const linked = item.linked ? `<span class="linked-tag">使用</span>` : '';
    const sub = item.isSubscription ? `<span class="sub-tag">サブスク</span>` : '';
    const memoHTML = item.memo ? `<div class="item-memo">${escapeHTML(item.memo)}</div>` : '';
    const optionsHTML = item.isSubscription && item.options && item.options.length
      ? `<div class="fixed-options-breakdown">${item.options.map(o => `+ ${escapeHTML(o.name)} ¥${fmt(o.price)}`).join('<br>')}</div>` : '';
    row.dataset.id = item.id;
    row.dataset.linked = !!item.linked;
    row.innerHTML = `
      <div class="item-info">
        <div class="item-name">${escapeHTML(item.name)} ${linked}${sub}</div>
        <div class="item-meta">${item.date}</div>
        ${memoHTML}
        ${optionsHTML}
      </div>
      <div class="item-price">¥${fmt(item.price)}</div>`;
    container.appendChild(row);
  });
  container.querySelectorAll('.plain-row').forEach(el => {
    el.addEventListener('click', () => onClick(el.dataset.id, el.dataset.linked === 'true'));
  });
}

// 支払い方法ごとの明細の開閉（状態は端末に保存）
let expenseCollapsed = load('expenseGroupCollapsed', {});
function makeGroupCollapsible(groupWrap, key, count) {
  const title = groupWrap.querySelector('.method-group-title');
  const list = groupWrap.querySelector('.history-list');
  if (!title || !list) return;
  title.classList.add('collapsible');
  const amountEl = title.lastElementChild;
  const right = document.createElement('span');
  right.className = 'group-right';
  title.insertBefore(right, amountEl);
  const cnt = document.createElement('span');
  cnt.className = 'group-count';
  cnt.textContent = `${count}件`;
  const chevron = document.createElement('span');
  chevron.className = 'group-chevron';
  chevron.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  right.append(cnt, amountEl, chevron);
  const apply = collapsed => {
    list.classList.toggle('hidden', collapsed);
    groupWrap.classList.toggle('collapsed', collapsed);
  };
  apply(!!expenseCollapsed[key]);
  title.addEventListener('click', e => {
    if (e.target.closest('.group-check')) return;
    const collapsed = !list.classList.contains('hidden');
    apply(collapsed);
    expenseCollapsed[key] = collapsed;
    save('expenseGroupCollapsed', expenseCollapsed);
  });
}

// 金額の桁数が多くても見切れないよう、はみ出す場合は文字サイズを自動で縮める（同じ行の項目は同じサイズに揃える）
function fitAmountGroup(els) {
  const visible = els.filter(el => el && el.offsetParent !== null);
  if (!visible.length) return;
  visible.forEach(el => { el.style.fontSize = ''; });
  let size = Infinity;
  visible.forEach(el => {
    const parent = el.parentElement;
    const cs = getComputedStyle(parent);
    const avail = parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    let fs = parseFloat(getComputedStyle(el).fontSize);
    el.style.fontSize = fs + 'px';
    while (el.scrollWidth > avail + 0.5 && fs > 9) { fs -= 0.5; el.style.fontSize = fs + 'px'; }
    size = Math.min(size, fs);
  });
  visible.forEach(el => { el.style.fontSize = size + 'px'; });
}
function fitStatAmounts() {
  ['#tab-kakeibo .stat-grid', '#tab-use .stat-grid'].forEach(sel => {
    const grid = document.querySelector(sel);
    if (grid) fitAmountGroup(Array.from(grid.querySelectorAll('.stat-amount')));
  });
  const total = document.getElementById('assetsTotal');
  if (total) fitAmountGroup([total]);
  fitAmountGroup(Array.from(document.querySelectorAll('#assetsLegend .legend-amt, #assetsCustom .legend-amt')));
  const gamanAmt = document.getElementById('gamanTotalAmt');
  if (gamanAmt) fitAmountGroup([gamanAmt]);
}
window.addEventListener('resize', fitStatAmounts);

// 支出一覧のチェック対象は expenseData（手入力・固定費）と useData（使用タブ連携分）の両方にまたがるため、
// どちらにあるかを探して切り替える
function toggleExpenseOrUseChecked(id) {
  let it = expenseData.find(i => i.id === id);
  if (!it) it = useData.find(i => i.id === id);
  if (it) { it.checked = !it.checked; saveAll(); renderKakeiboTab(); }
}


/* ---------------------------------------------------------
   家計簿：収支の見通し（残高の折れ線グラフ）
   - 現金などは支出した当日、クレジットは引き落とし日に残高が変動する
   - 今日を基準に「前2ヶ月〜先3ヶ月」の6ヶ月を表示（点線＝今日以降の見込み）
--------------------------------------------------------- */
let balanceChart = null;
let balanceRange = 6;     // 表示する月数（1 / 3 / 6 / 12）
let balanceOffset = 0;    // 初期位置から何ヶ月ずらしているか
// 範囲ごとの「今月より何ヶ月前から表示するか」（過去と将来の両方が見えるようにする）
const BALANCE_PAST_MONTHS = { 1: 0, 3: 1, 6: 2, 12: 4 };

function isKakeiboTabActive() {
  return document.querySelector('.tab-panel[data-tab="kakeibo"]').classList.contains('active');
}

function balanceWindow() {
  const startYm = addMonths(currentMonthKey(), -BALANCE_PAST_MONTHS[balanceRange] + balanceOffset);
  const endYm = addMonths(startYm, balanceRange - 1);
  return { startYm, endYm };
}

function buildBalanceSeries() {
  const { startYm, endYm } = balanceWindow();
  const start = `${startYm}-01`;
  const end = monthEndCutoff(endYm);
  const events = buildCashEvents(end);

  let balance = 0;
  const byDate = {};
  const namesByDate = {};
  events.forEach(e => {
    if (e.date < start) { balance += e.delta; return; }
    if (e.date > end) return;
    byDate[e.date] = (byDate[e.date] || 0) + e.delta;
    (namesByDate[e.date] = namesByDate[e.date] || []).push({ name: e.name, delta: e.delta });
  });

  const [sy, sm] = startYm.split('-').map(Number);
  const labels = [];
  const values = [];
  const cursor = new Date(sy, sm - 1, 1);
  for (;;) {
    const ds = `${cursor.getFullYear()}-${pad2(cursor.getMonth() + 1)}-${pad2(cursor.getDate())}`;
    if (ds > end) break;
    balance += byDate[ds] || 0;
    labels.push(ds);
    values.push(balance);
    cursor.setDate(cursor.getDate() + 1);
  }
  return { labels, values, namesByDate, todayIdx: labels.indexOf(todayStr()), startYm, endYm };
}

function renderBalanceChart() {
  if (typeof Chart === 'undefined') return;
  const canvas = document.getElementById('balanceChart');
  if (!canvas) return;
  const { labels, values, namesByDate, todayIdx, startYm, endYm } = buildBalanceSeries();
  const yenShort = v => (Math.abs(v) >= 1e8 ? +(v / 1e8).toFixed(1) + '億' : Math.abs(v) >= 10000 ? +(v / 10000).toFixed(1) + '万' : v);
  const md = d => `${parseInt(d.slice(5, 7), 10)}/${parseInt(d.slice(8), 10)}`;

  // 期間ラベルと範囲ボタンの状態
  document.getElementById('balanceRangeLabel').textContent = balanceRange === 1
    ? formatMonthLabel(startYm)
    : `${formatMonthLabel(startYm)}〜${formatMonthLabel(endYm)}`;
  document.querySelectorAll('#balanceRangeSwitch button').forEach(btn => {
    btn.classList.toggle('active', parseInt(btn.dataset.range, 10) === balanceRange);
  });

  // サマリー（今日の残高・最低残高・期末の残高）
  const from = todayIdx >= 0 ? todayIdx : 0;
  let minV = Infinity, minI = from;
  for (let i = from; i < values.length; i++) if (values[i] < minV) { minV = values[i]; minI = i; }
  const head = todayIdx >= 0 ? `今日 ¥${fmt(values[todayIdx])}` : `期間初 ¥${fmt(values[0])}`;
  const lastLabel = formatMonthLabel(labels[labels.length - 1].slice(0, 7));
  document.getElementById('balanceChartSummary').textContent =
    `${head} → ${lastLabel}末 ¥${fmt(values[values.length - 1])}　最低 ¥${fmt(minV)}（${md(labels[minI])}）`;

  // 今日以降（または期間全体が未来）は点線にする
  let dashFrom = labels.findIndex(l => l >= todayStr());
  if (dashFrom === -1) dashFrom = Infinity;

  const showTick = i => {
    const l = labels[i];
    if (!l) return false;
    const d = parseInt(l.slice(8), 10);
    return balanceRange === 1 ? [1, 5, 10, 15, 20, 25].includes(d) : d === 1;
  };
  const tickText = i => {
    const l = labels[i];
    return balanceRange === 1 ? parseInt(l.slice(8), 10) + '日' : parseInt(l.slice(5, 7), 10) + '月';
  };

  const todayLine = {
    id: 'todayLine',
    afterDatasetsDraw(chart) {
      const pt = chart.getDatasetMeta(0).data[todayIdx];
      if (!pt) return;
      const { ctx, chartArea } = chart;
      ctx.save();
      ctx.strokeStyle = 'rgba(226,121,75,0.85)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(pt.x, chartArea.top); ctx.lineTo(pt.x, chartArea.bottom); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#e2794b'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('今日', pt.x, chartArea.top + 10);
      ctx.restore();
    }
  };

  if (balanceChart) balanceChart.destroy();
  balanceChart = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data: values,
        borderColor: '#8a6cc0',
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0,
        fill: { target: { value: 0 }, above: 'rgba(138,108,192,0.14)', below: 'rgba(209,89,74,0.16)' },
        segment: { borderDash: c => (c.p0DataIndex >= dashFrom ? [5, 4] : undefined) }
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: items => { const l = labels[items[0].dataIndex]; return `${parseInt(l.slice(5, 7), 10)}月${parseInt(l.slice(8), 10)}日`; },
            label: c => '残高 ¥' + fmt(c.raw),
            afterBody: items => {
              const ev = namesByDate[labels[items[0].dataIndex]] || [];
              return ev.slice(0, 5).map(e => `${e.delta >= 0 ? '+' : '-'}¥${fmt(Math.abs(e.delta))} ${e.name}`);
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: c => (showTick(c.index) ? 'rgba(90,70,45,0.12)' : 'transparent') },
          ticks: {
            autoSkip: false, maxRotation: 0, color: '#8a7c6c', font: { size: 10 },
            callback: (v, i) => (showTick(i) ? tickText(i) : '')
          }
        },
        y: {
          grid: { color: c => (c.tick.value === 0 ? 'rgba(90,70,45,0.45)' : 'rgba(90,70,45,0.08)') },
          ticks: { color: '#8a7c6c', font: { size: 10 }, callback: v => '¥' + yenShort(v) }
        }
      }
    },
    plugins: [todayLine]
  });
}

// 期間・位置の切り替え
document.querySelectorAll('#balanceRangeSwitch button').forEach(btn => {
  btn.addEventListener('click', () => {
    balanceRange = parseInt(btn.dataset.range, 10);
    balanceOffset = 0;
    renderBalanceChart();
  });
});
document.getElementById('balancePrev').addEventListener('click', () => { balanceOffset -= 1; renderBalanceChart(); });
document.getElementById('balanceNext').addEventListener('click', () => { balanceOffset += 1; renderBalanceChart(); });
document.getElementById('balanceToday').addEventListener('click', () => { balanceOffset = 0; renderBalanceChart(); });

function renderKakeiboTab() {
  document.getElementById('kakeiboMonthLabel').textContent = formatMonthLabel(kakeiboViewMonth);
  const ym = kakeiboViewMonth;
  // 固定費は支出日（設定した「毎月の日にち」）を迎えていなくても、表示中の月の記録として計上する
  ensureKakeiboFixedForMonth(ym);
  if (isKakeiboTabActive()) renderBalanceChart();

  const monthIncome = incomeData.filter(i => monthKeyOf(i.date) === ym);
  const monthExpenseManual = expenseData.filter(i => monthKeyOf(i.date) === ym);
  // クレジット決済の使用記録は「使用月の翌月」を家計簿上の支出月として扱う
  const monthUse = useData.filter(i => settlementMonthOf(i) === ym);

  const incomeTotal = monthIncome.reduce((s, i) => s + i.price, 0);
  const expenseTotal = monthExpenseManual.reduce((s, i) => s + i.price, 0) + monthUse.reduce((s, i) => s + i.price, 0);
  const balance = incomeTotal - expenseTotal;

  document.getElementById('kakeiboIncomeTotal').textContent = fmt(incomeTotal);
  document.getElementById('kakeiboExpenseTotal').textContent = fmt(expenseTotal);
  const balEl = document.getElementById('kakeiboBalance');
  balEl.textContent = (balance < 0 ? '-' : '') + fmt(Math.abs(balance));
  balEl.style.color = balance < 0 ? 'var(--danger)' : 'var(--success)';

  // 収入一覧（チェックボックスは「自分で金額を反映したか」を確認するための個別チェック）
  renderCheckableList(
    document.getElementById('incomeList'),
    monthIncome.map(i => ({ ...i })),
    id => { const it = incomeData.find(i => i.id === id); it.checked = !it.checked; saveAll(); renderKakeiboTab(); },
    id => openIncomeEditModal(id)
  );

  // 支出一覧（決済媒体ごとにグループ化: 手入力 + 使用タブ連携分）
  const combined = [
    ...monthExpenseManual.map(i => ({ ...i, linked: false })),
    ...monthUse.map(i => ({ ...i, linked: true }))
  ];
  const expenseWrap = document.getElementById('expenseList');
  expenseWrap.innerHTML = '';
  if (combined.length === 0) {
    expenseWrap.innerHTML = `<div class="empty-state">この月の支出はまだありません。</div>`;
  } else {
    paymentMethods.forEach(m => {
      const items = combined.filter(i => (i.method || '') === m.name).sort((a, b) => new Date(a.date) - new Date(b.date));
      if (items.length === 0) return;
      const subtotal = items.reduce((s, i) => s + i.price, 0);
      const groupWrap = document.createElement('div');
      groupWrap.className = 'month-group';
      const list = document.createElement('div');
      list.className = 'history-list';

      if (m.credit) {
        // 媒体ごとに1つのチェックボックス（引き落とし額を確認したかどうか）
        const groupKey = `${m.name}_${ym}`;
        const groupChecked = !!creditGroupChecks[groupKey];
        groupWrap.innerHTML = `
          <div class="method-group-title credit-group">
            <div class="method-group-left">
              <div class="check-toggle group-check ${groupChecked ? 'checked' : ''}" data-groupkey="${groupKey}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
              </div>
              <span>${escapeHTML(m.name)} <span class="credit-tag">${methodSettlementLabel(m)}</span></span>
            </div>
            <span>¥${fmt(subtotal)}</span>
          </div>`;
        groupWrap.appendChild(list);
        renderPlainList(list, items, (id, isLinked) => { if (isLinked) openUseEditModal(id); else openExpenseEditModal(id); });
        expenseWrap.appendChild(groupWrap);
        makeGroupCollapsible(groupWrap, m.name, items.length);
        groupWrap.querySelector('.group-check').addEventListener('click', () => {
          creditGroupChecks[groupKey] = !creditGroupChecks[groupKey];
          saveAll();
          renderKakeiboTab();
        });
      } else {
        groupWrap.innerHTML = `<div class="method-group-title"><span>${escapeHTML(m.name)}</span><span>¥${fmt(subtotal)}</span></div>`;
        groupWrap.appendChild(list);
        renderCheckableList(
          list, items,
          toggleExpenseOrUseChecked,
          (id, isLinked) => { if (isLinked) openUseEditModal(id); else openExpenseEditModal(id); }
        );
        expenseWrap.appendChild(groupWrap);
        makeGroupCollapsible(groupWrap, m.name, items.length);
      }
    });
    const knownNames = paymentMethods.map(m => m.name);
    const noMethod = combined.filter(i => !i.method || !knownNames.includes(i.method));
    if (noMethod.length) {
      const groupWrap = document.createElement('div');
      groupWrap.className = 'month-group';
      groupWrap.innerHTML = `<div class="method-group-title"><span>その他</span><span>¥${fmt(noMethod.reduce((s, i) => s + i.price, 0))}</span></div>`;
      const list = document.createElement('div');
      list.className = 'history-list';
      groupWrap.appendChild(list);
      renderCheckableList(list, noMethod,
        toggleExpenseOrUseChecked,
        (id, isLinked) => { if (isLinked) openUseEditModal(id); else openExpenseEditModal(id); });
      expenseWrap.appendChild(groupWrap);
      makeGroupCollapsible(groupWrap, 'その他', noMethod.length);
    }
  }
  fitStatAmounts();


  // 固定費一覧（月に依存せず全件表示）
  const fixedWrap = document.getElementById('fixedList');
  fixedWrap.innerHTML = '';
  if (fixedCosts.length === 0) {
    fixedWrap.innerHTML = `<div class="empty-state">固定費はまだ設定されていません。</div>`;
  } else {
    fixedCosts.forEach(fc => {
      const displayPrice = fc.type === 'expense' ? (fc.totalPrice != null ? fc.totalPrice : fc.price) : fc.price;
      const subInfo = fc.isSubscription && fc.options && fc.options.length
        ? `<div class="fixed-options-breakdown">${fc.options.map(o => `+ ${escapeHTML(o.name)} ¥${fmt(o.price)}`).join('<br>')}</div>` : '';
      const row = document.createElement('div');
      row.className = 'history-item';
      row.innerHTML = `
        <div class="item-info">
          <div class="item-name">${escapeHTML(fc.name)} <span class="method-tag">${fc.type === 'income' ? '収入' : '支出'}</span>${fc.isSubscription ? '<span class="sub-tag">サブスク</span>' : ''}</div>
          <div class="item-meta">毎月${fc.day}日${fc.method ? ' ・ ' + escapeHTML(fc.method) : ''}</div>
          ${fc.memo ? `<div class="item-memo">${escapeHTML(fc.memo)}</div>` : ''}
          ${subInfo}
        </div>
        <div class="item-price ${fc.type === 'income' ? 'plus' : 'minus'}">¥${fmt(displayPrice)}</div>`;
      row.style.cursor = 'pointer';
      row.addEventListener('click', () => openFixedCostEditModal(fc));
      fixedWrap.appendChild(row);
    });
  }
}

/* ---------------------------------------------------------
   8. 投資タブ
--------------------------------------------------------- */
document.getElementById('investDate').value = todayStr();

document.getElementById('investForm').addEventListener('submit', e => {
  e.preventDefault();
  const category = document.getElementById('investCategory').value;
  const name = document.getElementById('investName').value.trim();
  const price = parseInt(document.getElementById('investPrice').value, 10);
  const date = document.getElementById('investDate').value;
  const memo = document.getElementById('investMemo').value.trim();
  if (!name || !price || !date) return;
  investData.push({ id: genId(), category, name, price, date, memo });
  saveAll();
  document.getElementById('investName').value = '';
  document.getElementById('investPrice').value = '';
  document.getElementById('investMemo').value = '';
  renderInvestTab();
  renderDataTabIfActive();
});

document.getElementById('investFixedForm').addEventListener('submit', e => {
  e.preventDefault();
  const category = document.getElementById('investFixedCategory').value;
  const name = document.getElementById('investFixedName').value.trim();
  const day = parseInt(document.getElementById('investFixedDay').value, 10);
  const price = parseInt(document.getElementById('investFixedPrice').value, 10);
  const memo = document.getElementById('investFixedMemo').value.trim();
  if (!name || !day || !price) return;
  investFixed.push({ id: genId(), category, name, day, price, memo });
  saveAll();
  ensureInvestFixedGenerated();
  document.getElementById('investFixedName').value = '';
  document.getElementById('investFixedDay').value = '';
  document.getElementById('investFixedPrice').value = '';
  document.getElementById('investFixedMemo').value = '';
  renderInvestTab();
  renderDataTabIfActive();
});

function openInvestEditModal(id) {
  const item = investData.find(i => i.id === id);
  if (!item) return;
  openEditItemModal({
    title: `投資記録を編集（${CATEGORY_LABEL[item.category]}）`,
    name: item.name, price: item.price, date: item.date, memo: item.memo,
    onSave: v => { Object.assign(item, v); delete item.method; saveAll(); renderInvestTab(); renderDataTabIfActive(); },
    onDelete: () => { investData = investData.filter(i => i.id !== id); saveAll(); renderInvestTab(); renderDataTabIfActive(); }
  });
}

/* ---------------------------------------------------------
   投資：個別株（保有株・売却損益）
   - 購入時に株価と株数を入力すると、同じ銘柄は自動で合算して平均取得単価を計算する（移動平均法）
   - 保有株をタップして売却株数と売却時の株価を入力すると、損益（売却株価 − 平均取得単価）× 売却株数 を記録する
--------------------------------------------------------- */
const fmtPrice = n => new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 }).format(n || 0);
const fmtShares = n => new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 4 }).format(n || 0);
const signedYen = n => `${n >= 0 ? '+' : '-'}¥${fmt(Math.abs(n))}`;
const pnlClass = n => (n >= 0 ? 'amt-plus' : 'amt-minus');

function computeHoldings(trades = stockTrades) {
  const sorted = trades.map((t, i) => ({ ...t, _i: i })).sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.type !== b.type) return a.type === 'buy' ? -1 : 1;
    return a._i - b._i;
  });
  const map = {};
  const sales = [];
  sorted.forEach(t => {
    const h = map[t.name] || (map[t.name] = { name: t.name, shares: 0, cost: 0 });
    if (t.type === 'buy') {
      h.shares += t.shares;
      h.cost += t.price * t.shares;
    } else {
      const sold = Math.min(t.shares, h.shares);
      const avg = h.shares > 0 ? h.cost / h.shares : 0;
      sales.push({ ...t, soldShares: sold, avgCost: avg, pnl: (t.price - avg) * sold });
      h.shares -= sold;
      h.cost -= avg * sold;
      if (h.shares < 1e-9) { h.shares = 0; h.cost = 0; }
    }
  });
  const holdings = Object.values(map).filter(h => h.shares > 0).map(h => ({ ...h, avg: h.cost / h.shares }));
  sales.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { holdings, sales };
}

function renderHoldings() {
  const el = document.getElementById('holdingsCard');
  if (!el) return;
  const { holdings, sales } = computeHoldings();
  const totalCost = holdings.reduce((s, h) => s + h.cost, 0);
  const realized = sales.reduce((s, x) => s + x.pnl, 0);
  const rows = holdings.length === 0
    ? '<div class="empty-state">保有株はまだありません。「＋購入」から記録できます。</div>'
    : holdings.map(h => `
      <div class="holding-row" data-name="${escapeHTML(h.name)}">
        <div class="item-info">
          <div class="holding-name">${escapeHTML(h.name)}</div>
          <div class="holding-sub">${fmtShares(h.shares)}株 ・ 平均取得 ¥${fmtPrice(h.avg)}</div>
        </div>
        <div class="holding-cost">¥${fmt(h.cost)}</div>
      </div>`).join('');
  el.innerHTML = `
    <div class="holdings-head">
      <h2>保有株</h2>
      <button class="btn-small invest" id="addStockBtn">＋ 購入</button>
    </div>
    <div class="holdings-summary">
      <span>取得額合計 <b>¥${fmt(totalCost)}</b></span>
      <span>売却損益（累計） <b class="${pnlClass(realized)}">${signedYen(realized)}</b></span>
    </div>
    <div class="history-list" style="gap:8px;">${rows}</div>
    <button class="btn-text" id="stockHistoryBtn">取引履歴・売却損益を見る</button>`;
  document.getElementById('addStockBtn').addEventListener('click', () => openStockBuyModal(''));
  document.getElementById('stockHistoryBtn').addEventListener('click', openStockHistoryModal);
  el.querySelectorAll('.holding-row').forEach(r => r.addEventListener('click', () => openHoldingModal(r.dataset.name)));
}

function openStockBuyModal(prefillName) {
  const names = [...new Set(stockTrades.map(t => t.name))];
  openModal(`
    <h3>株を購入（記録）</h3>
    <div class="form-group"><label for="sbName">銘柄名（コードでも可）</label>
      <input type="text" id="sbName" list="sbNameList" placeholder="例: トヨタ 7203" value="${escapeHTML(prefillName)}">
      <datalist id="sbNameList">${names.map(n => `<option value="${escapeHTML(n)}">`).join('')}</datalist></div>
    <div class="form-row">
      <div class="form-group half"><label for="sbPrice">購入時の株価 (¥)</label><input type="number" id="sbPrice" min="0" step="any" inputmode="decimal" placeholder="2500"></div>
      <div class="form-group half"><label for="sbShares">株数</label><input type="number" id="sbShares" min="0" step="any" inputmode="decimal" placeholder="100"></div>
    </div>
    <div class="form-group"><label for="sbDate">購入日</label><input type="date" id="sbDate" value="${todayStr()}"></div>
    <div class="form-group"><label for="sbMemo">メモ</label><input type="text" id="sbMemo" placeholder="任意"></div>
    <div class="preview-box" id="sbPreview">取得額：¥0</div>
    <div class="modal-actions">
      <button class="btn-danger" id="sbCancel">キャンセル</button>
      <button class="btn-primary accent-invest-bg" id="sbSave"><span>購入を記録</span></button>
    </div>`);
  const upd = () => {
    const p = parseFloat(document.getElementById('sbPrice').value) || 0;
    const q = parseFloat(document.getElementById('sbShares').value) || 0;
    document.getElementById('sbPreview').innerHTML = `取得額：<b>¥${fmt(p * q)}</b>`;
  };
  document.getElementById('sbPrice').addEventListener('input', upd);
  document.getElementById('sbShares').addEventListener('input', upd);
  document.getElementById('sbCancel').addEventListener('click', closeModal);
  document.getElementById('sbSave').addEventListener('click', () => {
    const name = document.getElementById('sbName').value.trim();
    const price = parseFloat(document.getElementById('sbPrice').value);
    const shares = parseFloat(document.getElementById('sbShares').value);
    const date = document.getElementById('sbDate').value;
    const memo = document.getElementById('sbMemo').value.trim();
    if (!name || !(price > 0) || !(shares > 0) || !date) return;
    stockTrades.push({ id: genId(), type: 'buy', name, price, shares, date, memo });
    saveAll();
    renderInvestTab();
    closeModal();
  });
}

function openHoldingModal(name) {
  const h = computeHoldings().holdings.find(x => x.name === name);
  if (!h) return;
  openModal(`
    <h3>${escapeHTML(h.name)}</h3>
    <div class="metric-manage-list">
      <div class="metric-manage-item"><span>保有株数</span><span>${fmtShares(h.shares)}株</span></div>
      <div class="metric-manage-item"><span>平均取得単価</span><span>¥${fmtPrice(h.avg)}</span></div>
      <div class="metric-manage-item"><span>取得額</span><span>¥${fmt(h.cost)}</span></div>
    </div>
    <div class="form-group"><label>売却する場合</label></div>
    <div class="form-row">
      <div class="form-group half"><label for="shShares">売却株数</label><input type="number" id="shShares" min="0" step="any" inputmode="decimal" max="${h.shares}" placeholder="最大 ${fmtShares(h.shares)}"></div>
      <div class="form-group half"><label for="shPrice">売却時の株価 (¥)</label><input type="number" id="shPrice" min="0" step="any" inputmode="decimal" placeholder="2800"></div>
    </div>
    <div class="form-group"><label for="shDate">売却日</label><input type="date" id="shDate" value="${todayStr()}"></div>
    <div class="form-group"><label for="shMemo">メモ</label><input type="text" id="shMemo" placeholder="任意"></div>
    <div class="preview-box" id="shPreview">損益：入力すると表示されます</div>
    <div class="modal-actions">
      <button class="btn-danger" id="shBuyMore">買い増し</button>
      <button class="btn-primary accent-invest-bg" id="shSave"><span>売却を記録</span></button>
    </div>
    <button class="btn-text" id="shClose">閉じる</button>`);
  const upd = () => {
    const q = parseFloat(document.getElementById('shShares').value) || 0;
    const p = parseFloat(document.getElementById('shPrice').value);
    if (!q || isNaN(p)) { document.getElementById('shPreview').textContent = '損益：入力すると表示されます'; return; }
    const pnl = (p - h.avg) * Math.min(q, h.shares);
    document.getElementById('shPreview').innerHTML = `損益：<b class="${pnlClass(pnl)}">${signedYen(pnl)}</b>（売却額 ¥${fmt(p * Math.min(q, h.shares))}）`;
  };
  document.getElementById('shShares').addEventListener('input', upd);
  document.getElementById('shPrice').addEventListener('input', upd);
  document.getElementById('shClose').addEventListener('click', closeModal);
  document.getElementById('shBuyMore').addEventListener('click', () => openStockBuyModal(h.name));
  document.getElementById('shSave').addEventListener('click', () => {
    const shares = parseFloat(document.getElementById('shShares').value);
    const price = parseFloat(document.getElementById('shPrice').value);
    const date = document.getElementById('shDate').value;
    const memo = document.getElementById('shMemo').value.trim();
    if (!(shares > 0) || isNaN(price) || price < 0 || !date) return;
    if (shares > h.shares + 1e-9) { alert(`保有株数（${fmtShares(h.shares)}株）を超えています。`); return; }
    stockTrades.push({ id: genId(), type: 'sell', name: h.name, price, shares, date, memo });
    saveAll();
    const pnl = (price - h.avg) * shares;
    renderInvestTab();
    document.getElementById('modalContent').innerHTML = `
      <div class="modal-close"></div>
      <h3>売却を記録しました</h3>
      <div class="metric-manage-list">
        <div class="metric-manage-item"><span>${escapeHTML(h.name)}</span><span>${fmtShares(shares)}株 × ¥${fmtPrice(price)}</span></div>
        <div class="metric-manage-item"><span>平均取得単価</span><span>¥${fmtPrice(h.avg)}</span></div>
        <div class="metric-manage-item"><span>売却損益</span><span class="${pnlClass(pnl)}"><b>${signedYen(pnl)}</b></span></div>
      </div>
      <div class="modal-actions"><button class="btn-primary accent-invest-bg" id="shDone"><span>閉じる</span></button></div>`;
    document.getElementById('shDone').addEventListener('click', closeModal);
  });
}

function openStockHistoryModal() {
  const { sales } = computeHoldings();
  const realized = sales.reduce((s, x) => s + x.pnl, 0);
  const salesById = Object.fromEntries(sales.map(x => [x.id, x]));
  const trades = stockTrades.map((t, i) => ({ ...t, _i: i })).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b._i - a._i));
  const rows = trades.length === 0 ? '<div class="empty-state">取引はまだありません。</div>' : trades.map(t => {
    const sale = salesById[t.id];
    const right = t.type === 'sell' && sale
      ? `<span class="${pnlClass(sale.pnl)}"><b>${signedYen(sale.pnl)}</b></span>`
      : `<span>¥${fmt(t.price * t.shares)}</span>`;
    return `<div class="metric-manage-item trade-row" data-id="${t.id}" style="cursor:pointer;">
      <div class="item-info">
        <div class="item-name"><span class="trade-tag ${t.type}">${t.type === 'buy' ? '購入' : '売却'}</span> ${escapeHTML(t.name)}</div>
        <div class="item-meta">${t.date} ・ ${fmtShares(t.shares)}株 × ¥${fmtPrice(t.price)}${t.memo ? ' ・ ' + escapeHTML(t.memo) : ''}</div>
      </div>${right}</div>`;
  }).join('');
  openModal(`
    <h3>取引履歴・売却損益</h3>
    <div class="preview-box">売却損益（累計）：<b class="${pnlClass(realized)}">${signedYen(realized)}</b>
      <div class="hint-text">損益＝（売却株価 − 売却時点の平均取得単価）× 売却株数。行をタップすると削除できます。</div></div>
    <div class="metric-manage-list breakdown-monthly-list">${rows}</div>
    <div class="modal-actions"><button class="btn-primary accent-invest-bg" id="shHistClose"><span>閉じる</span></button></div>`);
  document.getElementById('shHistClose').addEventListener('click', closeModal);
  document.querySelectorAll('.trade-row').forEach(r => r.addEventListener('click', () => {
    if (!confirm('この取引を削除しますか？（平均取得単価や損益は自動で再計算されます）')) return;
    const remaining = stockTrades.filter(t => t.id !== r.dataset.id);
    if (computeHoldings(remaining).sales.some(x => x.soldShares < x.shares - 1e-9)) {
      alert('この取引を削除すると、保有株数を超える売却が残ってしまうため削除できません。先に該当する売却の記録を削除してください。');
      return;
    }
    stockTrades = remaining;
    saveAll();
    renderInvestTab();
    openStockHistoryModal();
  }));
}

function renderInvestTab() {
  renderHoldings();
  const byCategory = { tsumitate: 0, seicho: 0, ideco: 0 };
  investData.forEach(i => { byCategory[i.category] = (byCategory[i.category] || 0) + i.price; });
  // 個別株は NISA（成長）で購入する扱い。保有中の株の取得額を成長枠に含める
  const stockCost = computeHoldings().holdings.reduce((sum, h) => sum + h.cost, 0);
  byCategory.seicho += stockCost;
  const total = byCategory.tsumitate + byCategory.seicho + byCategory.ideco;
  const noteEl = document.getElementById('investStockNote');
  if (noteEl) noteEl.textContent = stockCost > 0 ? `NISA(成長)には個別株の取得額（保有分）¥${fmt(stockCost)}を含みます` : '';
  document.getElementById('investTotal').textContent = fmt(total);
  document.getElementById('investTsumitate').textContent = '¥' + fmt(byCategory.tsumitate);
  document.getElementById('investSeicho').textContent = '¥' + fmt(byCategory.seicho);
  document.getElementById('investIdeco').textContent = '¥' + fmt(byCategory.ideco);

  renderHistoryGrouped(document.getElementById('investHistory'), investData, {
    onItemClick: openInvestEditModal,
    renderMeta: item => `<div class="item-meta">${item.date}<span class="method-tag">${CATEGORY_LABEL[item.category]}</span></div>`
  });

  const fixedWrap = document.getElementById('investFixedList');
  fixedWrap.innerHTML = '';
  if (investFixed.length === 0) {
    fixedWrap.innerHTML = `<div class="empty-state">積立の固定費はまだ設定されていません。</div>`;
  } else {
    investFixed.forEach(fc => {
      const row = document.createElement('div');
      row.className = 'history-item';
      row.innerHTML = `
        <div class="item-info">
          <div class="item-name">${escapeHTML(fc.name)} <span class="method-tag">${CATEGORY_LABEL[fc.category]}</span></div>
          <div class="item-meta">毎月${fc.day}日</div>
          ${fc.memo ? `<div class="item-memo">${escapeHTML(fc.memo)}</div>` : ''}
        </div>
        <div class="item-price">¥${fmt(fc.price)}</div>`;
      row.style.cursor = 'pointer';
      row.addEventListener('click', () => {
        if (confirm('この固定費を削除しますか？')) {
          investFixed = investFixed.filter(f => f.id !== fc.id);
          saveAll();
          renderInvestTab();
        }
      });
      fixedWrap.appendChild(row);
    });
  }
}

/* ---------------------------------------------------------
   9. データタブ（指標・グラフ）
--------------------------------------------------------- */
const BASE_METRICS = {
  total_assets: { label: '総資産（貯金＋投資）', calc: cutoff => savingsAsOf(cutoff) + investAsOf(cutoff, ['tsumitate', 'seicho', 'ideco']) },
  savings: { label: '貯金額', calc: cutoff => savingsAsOf(cutoff) },
  nisa: { label: 'NISA投資（積立＋成長）', calc: cutoff => investAsOf(cutoff, ['tsumitate', 'seicho']) },
  ideco: { label: 'iDeCo投資', calc: cutoff => investAsOf(cutoff, ['ideco']) },
  gaman: { label: '我慢金額（累計）', calc: cutoff => gamanAsOf(cutoff) }
};

// ---- 見通し対応の集計（実績＋今後の予定を、グラフと同じ元データから計算する）----
// 今月より先の月は、まだ生成されていない固定費を「予定」として仮に含める（データは保存しない）
function futureFixedKakeiboEvents(endYm) {
  const out = [];
  const log = load(KEYS.fixedLog, []);
  let m = addMonths(currentMonthKey(), 1);
  let guard = 0;
  while (m <= endYm && guard++ < 600) {
    const [y, mo] = m.split('-').map(Number);
    const last = daysInMonth(y, mo);
    fixedCosts.forEach(fc => {
      if (log.includes(`k_${fc.id}_${m}`)) return;
      const date = `${m}-${pad2(Math.min(parseInt(fc.day, 10), last))}`;
      const amount = fc.type === 'expense' ? (fc.totalPrice != null ? fc.totalPrice : fc.price) : fc.price;
      out.push({ date, delta: fc.type === 'income' ? amount : -amount, name: fc.name + '（固定費）', projected: true });
    });
    m = addMonths(m, 1);
  }
  return out;
}
// 現金の動き（残高が変わるもの）の一覧。現金支出は当日、クレジットは引き落とし日、株の売却代金は売却日
function buildCashEvents(endDate) {
  ensureKakeiboFixedForMonth(currentMonthKey());
  const events = [];
  incomeData.forEach(i => events.push({ date: i.date, delta: i.price, name: i.name }));
  expenseData.forEach(i => events.push({ date: i.date, delta: -i.price, name: i.name }));
  useData.forEach(i => events.push({
    date: settlementDateOf(i), delta: -i.price,
    name: i.name + (isCreditMethod(i.method) ? '（' + i.method + '引き落とし）' : '')
  }));
  computeHoldings().sales.forEach(x => events.push({
    date: x.date, delta: x.price * x.soldShares, name: x.name + '（株売却）'
  }));
  const endYm = monthKeyOf(endDate);
  futureFixedKakeiboEvents(endYm).forEach(e => events.push(e));
  return events;
}
function incomeAsOf(cutoff) {
  return buildCashEvents(cutoff).filter(e => e.date <= cutoff && e.delta > 0).reduce((s, e) => s + e.delta, 0);
}
function expenseAsOf(cutoff) {
  return buildCashEvents(cutoff).filter(e => e.date <= cutoff && e.delta < 0).reduce((s, e) => s - e.delta, 0);
}
function savingsAsOf(cutoff) {
  return buildCashEvents(cutoff).filter(e => e.date <= cutoff).reduce((s, e) => s + e.delta, 0);
}
// 積立の固定費（今月より先の月は予定として仮に含める）
function futureInvestFixedAsOf(cutoff, categories) {
  const log = load(KEYS.fixedLog, []);
  const endYm = monthKeyOf(cutoff);
  let sum = 0;
  let m = addMonths(currentMonthKey(), 1);
  let guard = 0;
  while (m <= endYm && guard++ < 600) {
    const [y, mo] = m.split('-').map(Number);
    const last = daysInMonth(y, mo);
    investFixed.forEach(fc => {
      if (!categories.includes(fc.category) || log.includes(`i_${fc.id}_${m}`)) return;
      const date = `${m}-${pad2(Math.min(parseInt(fc.day, 10), last))}`;
      if (date <= cutoff) sum += fc.price;
    });
    m = addMonths(m, 1);
  }
  return sum;
}
// 個別株は「NISA（成長）」で購入する扱い。保有中の株の取得額を成長枠の資産として計上する
function stockCostAsOf(cutoff) {
  return computeHoldings(stockTrades.filter(t => t.date <= cutoff)).holdings.reduce((s, h) => s + h.cost, 0);
}
function investBaseAsOf(cutoff, categories) {
  const recorded = investData.filter(i => i.date <= cutoff && categories.includes(i.category)).reduce((s, i) => s + i.price, 0);
  return recorded + futureInvestFixedAsOf(cutoff, categories);
}
function investAsOf(cutoff, categories) {
  return investBaseAsOf(cutoff, categories) + (categories.includes('seicho') ? stockCostAsOf(cutoff) : 0);
}
function gamanAsOf(cutoff) {
  return gamanData.filter(i => i.date <= cutoff).reduce((s, i) => s + i.price, 0);
}

function getAllMetrics() {
  const list = Object.keys(BASE_METRICS)
    .filter(k => !metricsConfig.hiddenBase.includes(k))
    .map(k => ({ key: k, label: BASE_METRICS[k].label, custom: false }));
  metricsConfig.custom.forEach(c => list.push({ key: c.id, label: c.name, custom: true, components: c.components }));
  return list;
}

function getMetricValueAsOf(key, cutoff, depth = 0) {
  if (depth > 5) return 0;
  if (BASE_METRICS[key]) return BASE_METRICS[key].calc(cutoff);
  const custom = metricsConfig.custom.find(c => c.id === key);
  if (custom) return custom.components.reduce((s, compKey) => s + getMetricValueAsOf(compKey, cutoff, depth + 1), 0);
  return 0;
}

function lastNMonthKeysEndingAt(endYm, n) {
  const [y, m] = endYm.split('-').map(Number);
  const keys = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    keys.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
  }
  return keys;
}
function monthEndCutoff(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad2(daysInMonth(y, m))}`;
}

// 指標の内訳（タップした際に表示する内容）
function getMetricBreakdownRows(metric, cutoff) {
  if (metric.custom) {
    return metric.components.map(k => {
      const m = getAllMetrics().find(mm => mm.key === k);
      return { label: m ? m.label : k, value: getMetricValueAsOf(k, cutoff) };
    });
  }
  switch (metric.key) {
    case 'total_assets':
      return [
        { label: '貯金額', value: savingsAsOf(cutoff) },
        { label: 'NISA投資（積立＋成長）', value: investAsOf(cutoff, ['tsumitate', 'seicho']) },
        { label: 'iDeCo投資', value: investAsOf(cutoff, ['ideco']) }
      ];
    case 'savings':
      return [
        { label: '収入合計', value: incomeAsOf(cutoff) },
        { label: '支出合計', value: expenseAsOf(cutoff), negative: true }
      ];
    case 'nisa':
      return [
        { label: 'NISA（積立）', value: investBaseAsOf(cutoff, ['tsumitate']) },
        { label: 'NISA（成長）積立枠の記録', value: investBaseAsOf(cutoff, ['seicho']) },
        { label: 'NISA（成長）個別株の取得額（保有分）', value: stockCostAsOf(cutoff) }
      ];
    case 'ideco':
      return [
        { label: '記録件数', value: investData.filter(i => i.date <= cutoff && i.category === 'ideco').length, isCount: true },
        { label: '合計金額', value: investAsOf(cutoff, ['ideco']) }
      ];
    case 'gaman':
      return [
        { label: '記録件数', value: gamanData.filter(i => i.date <= cutoff).length, isCount: true },
        { label: '合計金額', value: gamanAsOf(cutoff) }
      ];
    default:
      return [];
  }
}
// 収入合計・支出合計が「どの月の、何の数字の合計なのか」を月ごとに遡って確認できるようにする
// （貯金額・収支の見通しグラフと同じ元データ。今月より先は固定費などの予定を含む）
function getMonthlyIncomeExpenseBreakdown(uptoMonth) {
  const endDate = monthEndCutoff(uptoMonth);
  const events = buildCashEvents(endDate).filter(e => e.date <= endDate);
  if (events.length === 0) return [];
  let minMonth = monthKeyOf(events[0].date);
  events.forEach(e => { const m = monthKeyOf(e.date); if (m < minMonth) minMonth = m; });
  const byMonth = {};
  events.forEach(e => {
    const m = monthKeyOf(e.date);
    const r = byMonth[m] || (byMonth[m] = { income: 0, expense: 0 });
    if (e.delta > 0) r.income += e.delta; else r.expense -= e.delta;
  });
  const months = [];
  let cursor = minMonth;
  let guard = 0;
  while (cursor <= uptoMonth && guard++ < 600) { months.push(cursor); cursor = addMonths(cursor, 1); }
  return months.map(m => ({ month: m, income: (byMonth[m] || {}).income || 0, expense: (byMonth[m] || {}).expense || 0 }));
}

// データタブの表示時点の文言（月末日基準。今日より先なら見込みを含む旨を併記）
function dataAsOfLabel() {
  const projected = monthEndCutoff(dataViewMonth) > todayStr();
  return `${formatMonthLabel(dataViewMonth)}末時点${projected ? '（見込み含む）' : ''}`;
}

function openSavingsBreakdownModal(cutoff) {
  const monthly = getMonthlyIncomeExpenseBreakdown(dataViewMonth);
  const totalIncome = monthly.reduce((s, m) => s + m.income, 0);
  const totalExpense = monthly.reduce((s, m) => s + m.expense, 0);
  const totalSavings = totalIncome - totalExpense;
  const rowsHTML = monthly.length === 0
    ? `<div class="empty-state">記録がありません。</div>`
    : monthly.map(m => `
      <div class="metric-manage-item breakdown-month-row">
        <span class="breakdown-month-label">${formatMonthLabel(m.month)}</span>
        <span class="breakdown-month-values">
          <span class="amt-plus">収入 ¥${fmt(m.income)}</span>
          <span class="amt-minus">支出 ¥${fmt(m.expense)}</span>
        </span>
      </div>`).join('');
  openModal(`
    <h3>貯金額の内訳</h3>
    <p class="hint-text">${dataAsOfLabel()}・月ごとの収入と支出（クレジット利用は引き落とし月、株の売却代金は収入に含めています。今月より先は固定費などの予定を含みます）</p>
    <div class="metric-manage-list breakdown-monthly-list">${rowsHTML}</div>
    <div class="breakdown-total">収入合計：¥${fmt(totalIncome)}</div>
    <div class="breakdown-total">支出合計：¥${fmt(totalExpense)}</div>
    <div class="breakdown-total">貯金額：<span>¥${fmt(totalSavings)}</span></div>
    <div class="modal-actions"><button class="btn-primary accent-data-bg" id="breakdownCloseBtn"><span>閉じる</span></button></div>
  `);
  document.getElementById('breakdownCloseBtn').addEventListener('click', closeModal);
}

function openMetricBreakdownModal(metric, cutoff) {
  if (!metric.custom && metric.key === 'savings') {
    openSavingsBreakdownModal(cutoff);
    return;
  }
  const rows = getMetricBreakdownRows(metric, cutoff);
  const total = getMetricValueAsOf(metric.key, cutoff);
  openModal(`
    <h3>${escapeHTML(metric.label)}の内訳</h3>
    <p class="hint-text">${dataAsOfLabel()}</p>
    <div class="metric-manage-list">
      ${rows.map(r => `<div class="metric-manage-item"><span>${escapeHTML(r.label)}</span><span>${r.isCount ? r.value + '件' : (r.negative ? '-' : '') + '¥' + fmt(r.value)}</span></div>`).join('')}
    </div>
    <div class="options-total breakdown-total">合計：<span>¥${fmt(total)}</span></div>
    <div class="modal-actions"><button class="btn-primary accent-data-bg" id="breakdownCloseBtn"><span>閉じる</span></button></div>
  `);
  document.getElementById('breakdownCloseBtn').addEventListener('click', closeModal);
}

let trendChart = null;
let strengthChart = null;

function renderDataTabIfActive() {
  if (document.querySelector('.tab-panel[data-tab="data"]').classList.contains('active')) {
    renderDataTab();
  }
}

document.getElementById('dataPrevMonth').addEventListener('click', () => { dataViewMonth = addMonths(dataViewMonth, -1); renderDataTab(); });
document.getElementById('dataNextMonth').addEventListener('click', () => { dataViewMonth = addMonths(dataViewMonth, 1); renderDataTab(); });

function renderDataTab() {
  const cutoff = monthEndCutoff(dataViewMonth);
  {
    const projected = monthEndCutoff(dataViewMonth) > todayStr();
    document.getElementById('dataMonthLabel').innerHTML = `${formatMonthLabel(dataViewMonth)}末時点${projected ? '<small class="projected-note">見込みを含む</small>' : ''}`;
  }
  const metrics = getAllMetrics();

  renderAssetsCard(metrics, cutoff);

  const select = document.getElementById('chartMetricSelect');
  const prevVal = select.value;
  select.innerHTML = metrics.map(m => `<option value="${m.key}">${escapeHTML(m.label)}</option>`).join('');
  if (metrics.some(m => m.key === prevVal)) select.value = prevVal;

  renderTrendChart(select.value || (metrics[0] && metrics[0].key));
  select.onchange = () => renderTrendChart(select.value);

  renderStrengthChart();

  // 我慢金額（累計）は我慢強さのグラフと同じカードに表示する
  const gamanMetric = metrics.find(m => m.key === 'gaman');
  const gamanRow = document.getElementById('gamanTotalRow');
  gamanRow.classList.toggle('hidden', !gamanMetric);
  if (gamanMetric) {
    document.getElementById('gamanTotalAmt').textContent = '¥' + fmt(getMetricValueAsOf('gaman', cutoff));
    gamanRow.onclick = () => openMetricBreakdownModal(gamanMetric, cutoff);
  }
  fitStatAmounts();
  renderMetricManageUI(metrics);
}

// 貯金・NISA・iDeCo を円グラフにし、各金額（総資産を含む）をグラフの横に並べて表示する
let assetsDonut = null;
const ASSET_SLICES = [
  { key: 'savings', short: '貯金', color: '#8a6cc0' },
  { key: 'nisa', short: 'NISA', color: '#5e9657' },
  { key: 'ideco', short: 'iDeCo', color: '#d98bc0' }
];
function renderAssetsCard(metrics, cutoff) {
  const find = k => metrics.find(m => m.key === k);
  const val = k => getMetricValueAsOf(k, cutoff);
  const amtHTML = v => `${v < 0 ? '-' : ''}¥${fmt(Math.abs(v))}`;

  const totalMetric = find('total_assets');
  const totalRow = document.getElementById('assetsTotalRow');
  totalRow.classList.toggle('hidden', !totalMetric);
  if (totalMetric) {
    const t = val('total_assets');
    const el = document.getElementById('assetsTotal');
    el.textContent = amtHTML(t);
    el.classList.toggle('neg', t < 0);
  }

  const slices = ASSET_SLICES.filter(sl => find(sl.key)).map(sl => ({ ...sl, value: val(sl.key) }));
  const pieSum = slices.reduce((sum, sl) => sum + Math.max(0, sl.value), 0);
  const pct = sl => (pieSum > 0 && sl.value > 0 ? Math.round((sl.value / pieSum) * 1000) / 10 : 0);

  document.getElementById('assetsLegend').innerHTML = slices.map(sl => `
    <div class="legend-row metric-row" data-key="${sl.key}">
      <div class="legend-name">
        <span class="legend-label"><span class="dot" style="background:${sl.color}"></span>${sl.short}</span>
        <small class="legend-pct">${sl.value > 0 ? pct(sl) + '%' : '—'}</small>
      </div>
      <div class="legend-amt-cell"><span class="legend-amt ${sl.value < 0 ? 'neg' : ''}">${amtHTML(sl.value)}</span></div>
    </div>`).join('');

  // 合成指標（ユーザーが追加したもの）は円グラフに含めず、金額だけコンパクトに表示
  const customs = metrics.filter(m => m.custom);
  const customWrap = document.getElementById('assetsCustom');
  customWrap.classList.toggle('hidden', customs.length === 0);
  customWrap.innerHTML = customs.map(m => `
    <div class="legend-row metric-row" data-key="${m.key}">
      <div class="legend-name"><span class="legend-label">${escapeHTML(m.label)}</span></div>
      <div class="legend-amt-cell"><span class="legend-amt">${amtHTML(val(m.key))}</span></div>
    </div>`).join('');

  document.querySelectorAll('#assetsCard .metric-row').forEach(row => {
    row.addEventListener('click', () => {
      const metric = metrics.find(m => m.key === row.dataset.key);
      if (metric) openMetricBreakdownModal(metric, cutoff);
    });
  });

  // 円グラフ（マイナスの項目は 0 として扱う。全て 0 のときはグレーのリングを表示）
  const canvas = document.getElementById('assetsDonut');
  if (assetsDonut) assetsDonut.destroy();
  if (typeof Chart === 'undefined') return;
  const empty = pieSum <= 0;
  assetsDonut = new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: empty ? ['データなし'] : slices.map(sl => sl.short),
      datasets: [{
        data: empty ? [1] : slices.map(sl => Math.max(0, sl.value)),
        backgroundColor: empty ? ['#e8dfd2'] : slices.map(sl => sl.color),
        borderColor: '#fff', borderWidth: 2, hoverOffset: 3
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%', animation: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: !empty,
          callbacks: {
            label: c => { const sl = slices[c.dataIndex]; return `${sl.short} ¥${fmt(sl.value)}（${pct(sl)}%）`; }
          }
        }
      }
    }
  });
}

function renderTrendChart(metricKey) {
  if (!metricKey || typeof Chart === 'undefined') return;
  const months = lastNMonthKeysEndingAt(dataViewMonth, 6);
  const labels = months.map(m => m.slice(5) + '月');
  const values = months.map(m => getMetricValueAsOf(metricKey, monthEndCutoff(m)));

  const ctx = document.getElementById('trendChart').getContext('2d');
  if (trendChart) trendChart.destroy();
  trendChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: 'rgba(250, 204, 21, 0.75)',
        borderRadius: 6,
        maxBarThickness: 34
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => '¥' + fmt(c.raw) } } },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#8a7c6c', font: { family: 'Noto Sans JP' } } },
        y: { grid: { color: 'rgba(90,70,45,0.08)' }, ticks: { color: '#8a7c6c', callback: v => '¥' + currencyFormatter.format(v) } }
      }
    }
  });
}

// 我慢強さ＝その月の我慢額 ÷（その月の支出額＋我慢額）。支出額は使用日・記録日ベース（決済のタイミングはずらさない）
// 棒グラフ＝その月に我慢した金額、折れ線＝我慢強さ（%）
function renderStrengthChart() {
  if (typeof Chart === 'undefined') return;
  const months = lastNMonthKeysEndingAt(dataViewMonth, 6);
  const labels = months.map(m => m.slice(5) + '月');
  const gamanAmounts = [];
  const ratios = [];
  months.forEach(m => {
    const start = `${m}-01`;
    const [y, mo] = m.split('-').map(Number);
    const end = `${m}-${pad2(daysInMonth(y, mo))}`;
    const monthGaman = gamanData.filter(i => i.date >= start && i.date <= end).reduce((s, i) => s + i.price, 0);
    const monthExpense = expenseData.filter(i => i.date >= start && i.date <= end).reduce((s, i) => s + i.price, 0)
      + useData.filter(i => i.date >= start && i.date <= end).reduce((s, i) => s + i.price, 0);
    const denom = monthExpense + monthGaman;
    gamanAmounts.push(monthGaman);
    ratios.push(denom > 0 ? Math.round((monthGaman / denom) * 1000) / 10 : 0);
  });

  const tick = '#8a7c6c';
  const yenShort = v => (Math.abs(v) >= 10000 ? (v / 10000) + '万' : v);
  const ctx = document.getElementById('ganmanStrengthChart').getContext('2d');
  if (strengthChart) strengthChart.destroy();
  strengthChart = new Chart(ctx, {
    data: {
      labels,
      datasets: [
        {
          type: 'line', label: '我慢強さ（%）', data: ratios, yAxisID: 'y1', order: 0,
          borderColor: '#4f7fb5', backgroundColor: 'rgba(79,127,181,0.15)',
          tension: 0.3, pointRadius: 4, pointBackgroundColor: '#4f7fb5'
        },
        {
          type: 'bar', label: '我慢した金額', data: gamanAmounts, yAxisID: 'y', order: 1,
          backgroundColor: 'rgba(226,121,75,0.45)', borderRadius: 6, maxBarThickness: 30
        }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: true, position: 'bottom', labels: { boxWidth: 12, font: { size: 11 }, color: tick } },
        tooltip: { callbacks: { label: c => c.dataset.yAxisID === 'y1' ? `我慢強さ ${c.raw}%` : `我慢した金額 ¥${fmt(c.raw)}` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: tick, font: { family: 'Noto Sans JP' } } },
        y: { position: 'left', beginAtZero: true, grid: { color: 'rgba(90,70,45,0.08)' }, ticks: { color: tick, callback: v => '¥' + yenShort(v) } },
        y1: { position: 'right', min: 0, max: 100, grid: { drawOnChartArea: false }, ticks: { color: '#4f7fb5', callback: v => v + '%' } }
      }
    }
  });
}

function renderMetricManageUI(metrics) {
  const list = document.getElementById('metricManageList');
  list.innerHTML = metrics.map(m => `
    <div class="metric-manage-item">
      <span>${escapeHTML(m.label)}${m.custom ? '<span class="tag-custom">合成</span>' : ''}</span>
      <button class="del-metric" data-key="${m.key}" data-custom="${m.custom}">削除</button>
    </div>`).join('');
  list.querySelectorAll('.del-metric').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      const isCustom = btn.dataset.custom === 'true';
      if (isCustom) {
        metricsConfig.custom = metricsConfig.custom.filter(c => c.id !== key);
      } else {
        if (!metricsConfig.hiddenBase.includes(key)) metricsConfig.hiddenBase.push(key);
      }
      saveAll();
      renderDataTab();
    });
  });

  const picker = document.getElementById('comboComponentPicker');
  picker.innerHTML = metrics.map(m => `<div class="chip-option" data-key="${m.key}">${escapeHTML(m.label)}</div>`).join('');
  const selected = new Set();
  picker.querySelectorAll('.chip-option').forEach(chip => {
    chip.addEventListener('click', () => {
      const key = chip.dataset.key;
      if (selected.has(key)) { selected.delete(key); chip.classList.remove('selected'); }
      else { selected.add(key); chip.classList.add('selected'); }
    });
  });

  const comboForm = document.getElementById('comboMetricForm');
  comboForm.onsubmit = e => {
    e.preventDefault();
    const name = document.getElementById('comboName').value.trim();
    if (!name || selected.size < 2) {
      alert('指標名を入力し、合計する指標を2つ以上選択してください。');
      return;
    }
    metricsConfig.custom.push({ id: 'combo_' + genId(), name, components: Array.from(selected) });
    saveAll();
    document.getElementById('comboName').value = '';
    renderDataTab();
  };
}

/* ---------------------------------------------------------
   10. タイトル編集
--------------------------------------------------------- */
document.getElementById('appTitle').textContent = appTitle;
document.title = appTitle;
document.getElementById('editTitleBtn').addEventListener('click', () => {
  openModal(`
    <h3>タイトルを編集</h3>
    <div class="form-group"><input type="text" id="titleInput" value="${escapeHTML(appTitle)}"></div>
    <div class="modal-actions"><button class="btn-primary accent-gaman-bg" id="titleSaveBtn"><span>保存</span></button></div>
  `);
  document.getElementById('titleSaveBtn').addEventListener('click', () => {
    const val = document.getElementById('titleInput').value.trim();
    if (val) {
      appTitle = val;
      saveAll();
      document.getElementById('appTitle').textContent = appTitle;
      document.title = appTitle;
    }
    closeModal();
  });
});

/* ---------------------------------------------------------
   11. 初期化
--------------------------------------------------------- */
function init() {
  ensureInvestFixedGenerated();
  refreshMethodSelects();
  renderGamanTab();
  renderUseTab();
  renderKakeiboTab();
  renderInvestTab();
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

init();

});
