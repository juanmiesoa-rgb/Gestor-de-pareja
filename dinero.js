/* =============================================================================
   DINERO.JS · v5.4 — Módulo de gestión de dinero personal
   - Historial completo: todos los movimientos (wallets, subwallets, loans, etc.)
   - Nóminas y Extras: ingreso individual por cuenta y reparto completo del
     presupuesto (100% sin porcentajes) con sincronización por mes presupuestario
   - Resumen del dinero: 4 KPIs alineados por filas de cuenta y modal de cuenta
   ============================================================================= */
const DineroApp = (function () {
    'use strict';

    /* =========================================================
       FORMATEADORES CACHEADOS (Rendimiento)
       ========================================================= */
    const FMT_EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
    const FMT_USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
    const FMT_DATE = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
    const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    /* =========================================================
       UTILIDADES DE FECHA, FORMATO Y HELPERS
       ========================================================= */
    function toISO(d) {
        const p = x => String(x).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }
    /* Usa hora local para evitar desfases entre 00:00 y 02:00 UTC */
    function todayISO() {
        return toISO(new Date());
    }
    function currentMonthKey() {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    }
    function addDays(iso, n) {
        const d = new Date((iso || todayISO()) + 'T00:00:00');
        d.setDate(d.getDate() + n);
        return toISO(d);
    }
    function addMonths(iso, n) {
        const d = new Date((iso || todayISO()) + 'T00:00:00');
        d.setMonth(d.getMonth() + n);
        return toISO(d);
    }
    /* Último domingo de un mes dado (year, monthIndex 0-11) */
    function getLastSundayOfMonth(year, monthIndex) {
        const lastDay = new Date(year, monthIndex + 1, 0);
        const dow = lastDay.getDay(); // 0 = Domingo
        lastDay.setDate(lastDay.getDate() - dow);
        return toISO(lastDay);
    }
    /* Fecha por defecto del horizonte de Disponible Global:
       último domingo del mes elegido en presupuesto (o mes actual; si ya pasó, último domingo del siguiente mes) */
    function getDefaultGlobalHorizonISO() {
        const activeMk = (window.App && App.data && (App.data.activeBudgetMonth || App.data.selectedMonth || App.data.budgetMonth)) || currentMonthKey();
        const parts = String(activeMk).split('-').map(Number);
        const now = new Date();
        const year = parts[0] || now.getFullYear();
        const monthIdx = parts[1] ? parts[1] - 1 : now.getMonth();
        let lastSun = getLastSundayOfMonth(year, monthIdx);
        const today = todayISO();
        if (lastSun < today) {
            const nextM = new Date(year, monthIdx + 1, 1);
            lastSun = getLastSundayOfMonth(nextM.getFullYear(), nextM.getMonth());
        }
        return lastSun;
    }
    function getEffectiveGlobalHorizonISO() {
        const saved = typeof data !== 'undefined' && data && data.settings && data.settings.globalHorizonDate;
        if (saved && /^\d{4}-\d{2}-\d{2}$/.test(saved) && saved >= todayISO()) {
            return saved;
        }
        return getDefaultGlobalHorizonISO();
    }
    /* Si la fecha cae en sábado o domingo, la desplaza al siguiente lunes hábil */
    function nextBusinessDay(iso) {
        if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
        const d = new Date(iso + 'T00:00:00');
        if (isNaN(d.getTime())) return iso;
        const dow = d.getDay();
        if (dow === 6) d.setDate(d.getDate() + 2);
        else if (dow === 0) d.setDate(d.getDate() + 1);
        return toISO(d);
    }
    function daysFromToday(iso) {
        if (!iso) return Infinity;
        const a = new Date(todayISO() + 'T00:00:00');
        const b = new Date(iso + 'T00:00:00');
        return Math.round((b - a) / 86400000);
    }
    function parseDateTs(val) {
        if (!val) return 0;
        const s = String(val).trim();
        const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (isoMatch) {
            return Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
        }
        const esMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
        if (esMatch) {
            return Date.UTC(Number(esMatch[3]), Number(esMatch[2]) - 1, Number(esMatch[1]));
        }
        const parsed = Date.parse(s);
        return isNaN(parsed) ? 0 : parsed;
    }
    function fmtDate(iso) {
        if (!iso) return '—';
        const d = new Date(iso + 'T00:00:00');
        if (isNaN(d.getTime())) return iso;
        return FMT_DATE.format(d);
    }
    function fmtMoney(n) {
        return FMT_EUR.format(n == null ? 0 : n);
    }
    function fmtAmount(n, currency) {
        const val = n == null ? 0 : n;
        return currency === 'USD' ? FMT_USD.format(val) : FMT_EUR.format(val);
    }
    function fmtMonth(mk) {
        if (!mk) return '';
        const [y, m] = String(mk).split('-').map(Number);
        if (!y || !m) return mk;
        return (MONTH_NAMES[m - 1] || m) + ' ' + y;
    }
    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }
    function uid(prefix) {
        return prefix + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36);
    }
    function round2(n) {
        return Math.round((Number(n) || 0) * 100) / 100;
    }
    function toast(msg, type) {
        if (window.App && typeof App.showToast === 'function') {
            App.showToast(msg, type || 'info');
        }
    }

    const SUB_FREQ_DIVISORS = {
        monthly: 1,
        bimonthly: 2,
        quarterly: 3,
        semiannual: 6,
        annual: 12
    };

    function getSubFreqDivisor(freq) {
        return SUB_FREQ_DIVISORS[freq] || 1;
    }

    function calcSubRecurringMonthlyBudget(rp) {
        if (!rp || !(Number(rp.amount) > 0)) return 0;
        return round2(Number(rp.amount) / getSubFreqDivisor(rp.frequency || 'monthly'));
    }

    function calcSubRecurringTotalBudget(rp) {
        if (!rp || !(Number(rp.amount) > 0)) return 0;
        return round2(Number(rp.amount));
    }

    /* Renderizado seguro de icono: emoji o URL de imagen */
    function renderIcon(value, size) {
        if (value == null || value === '') return '';
        const s = String(value).trim();
        const sz = size || 16;
        if (/^(https?:|data:|\/)/.test(s)) {
            return `<img src="${escapeHtml(s)}" alt="" style="width:${sz}px;height:${sz}px;object-fit:contain;vertical-align:middle;border-radius:4px;display:inline-block">`;
        }
        return escapeHtml(s);
    }

    function isGroceriesAndLeisureAccount(acc) {
        if (!acc) return false;
        const name = String(acc.name || '').trim().toLowerCase();
        const id = String(acc.id || '').trim().toLowerCase();
        return /groceries.*leisure|leisure.*groceries|groceries/.test(name) || id.includes('groceries');
    }

    function isCommonAccount(acc) {
        if (!acc) return false;
        if (isGroceriesAndLeisureAccount(acc)) return true;
        if (acc.holder === 'common' || acc.isCommon) return true;
        const name = String(acc.name || '').trim().toLowerCase();
        const id = String(acc.id || '').trim().toLowerCase();
        return /com[uú]n|compartid|hogar|common|shared/.test(name) || /common|shared|comun/.test(id);
    }

    function accountTypeLabel(type) {
        return {
            corriente: 'Corriente',
            ahorro: 'Ahorro',
            inversion: 'Inversión',
            efectivo: 'Efectivo'
        }[type] || 'Cuenta';
    }

    /* =========================================================
       DATOS POR DEFECTO
       ========================================================= */
    const FALLBACK_EUR_USD = 1.16;
    const DEFAULT_MOCK = {
        version: 2,
        settings: { horizonDays: 7, globalHorizonDate: '' },
        lastWalletResetMonth: '',
        incomeCheckins: {},
        commitments: [],
        wallets: [],
        debts: [],
        loans: [],
        goals: [
            {
                id: 'g-trip-fund', emoji: '✈️', name: 'Fondo Viajes',
                target: null, saved: 0, frequency: 'none', contribution: 0, nextDate: '',
                contributions: [],
                includeInBudget: false, budgetAmount: 0, versions: {}, subcategories: [], plannedSplits: []
            }
        ],
        recurring: [],
        movements: []
    };

    const clone = o => JSON.parse(JSON.stringify(o));

    function getDefaultDineroData() {
        return clone(DEFAULT_MOCK);
    }

    /* =========================================================
       ESTADO Y PERSISTENCIA
       ========================================================= */
    function loadStoredRaw() {
        if (window.App && typeof App.loadStored === 'function') {
            return App.loadStored('finanzas_dinero_v2', getDefaultDineroData()) || {};
        }
        try {
            const raw = localStorage.getItem('finanzas_dinero_v2');
            return raw ? JSON.parse(raw) : getDefaultDineroData();
        } catch (e) {
            return getDefaultDineroData();
        }
    }

    function persistStoredRaw(payload) {
        try {
            localStorage.setItem('finanzas_dinero_v2', JSON.stringify(payload));
        } catch (e) {}
        if (window.App && typeof App.saveStored === 'function') {
            try { App.saveStored('finanzas_dinero_v2', payload); } catch (e) {}
        }
    }

    function loadData() {
        let storageNeedsSync = false;
        const parsed = loadStoredRaw();
        if (!parsed.version) parsed.version = 2;
        if (!parsed.settings) parsed.settings = { horizonDays: 7, globalHorizonDate: '' };
        if (typeof parsed.settings.globalHorizonDate !== 'string') parsed.settings.globalHorizonDate = '';
        if (typeof parsed.settings.nenaAccountId !== 'string') parsed.settings.nenaAccountId = '';
        if (typeof parsed.settings.bombonAccountId !== 'string') parsed.settings.bombonAccountId = '';
        if (!parsed.lastWalletResetMonth) parsed.lastWalletResetMonth = '';
        if (!parsed.incomeCheckins || typeof parsed.incomeCheckins !== 'object') parsed.incomeCheckins = {};

        ['commitments', 'wallets', 'debts', 'loans', 'goals', 'recurring', 'movements'].forEach(k => {
            if (!Array.isArray(parsed[k])) parsed[k] = [];
        });

        /* Normalizar versiones, subcategorías (Mini-Wallets) y troceos en todos los items */
        ['wallets', 'debts', 'loans', 'goals', 'recurring'].forEach(k => {
            (parsed[k] || []).forEach(item => {
                if (!item.versions || typeof item.versions !== 'object') item.versions = {};
                if (!Array.isArray(item.subcategories)) item.subcategories = [];
                if (!Array.isArray(item.plannedSplits)) item.plannedSplits = [];
                if (typeof item.includeInBudget !== 'boolean') item.includeInBudget = false;
                if (typeof item.budgetAmount !== 'number') item.budgetAmount = 0;
                item.subcategories.forEach(sub => {
                    if (!sub.id) sub.id = uid('sub');
                    if (!sub.versions || typeof sub.versions !== 'object') sub.versions = {};
                    if (typeof sub.budgetAmount !== 'number') sub.budgetAmount = 0;
                    if (typeof sub.includeInBudget !== 'boolean') sub.includeInBudget = true;
                    if (typeof sub.accountId !== 'string') sub.accountId = sub.accountId || '';
                    if (typeof sub.accountName !== 'string') sub.accountName = sub.accountName || '';
                    if (typeof sub.baseDate !== 'string') sub.baseDate = sub.baseDate || '';
                    if (!['none', 'monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual'].includes(sub.frequency)) {
                        sub.frequency = 'none';
                    }
                    sub.isEstimated = !!sub.isEstimated;
                    if (sub.recurringPayment && typeof sub.recurringPayment === 'object' && Number(sub.recurringPayment.amount) > 0) {
                        const rpFreq = ['monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual'].includes(sub.recurringPayment.frequency)
                            ? sub.recurringPayment.frequency
                            : 'monthly';
                        sub.recurringPayment = {
                            amount: round2(Number(sub.recurringPayment.amount) || 0),
                            date: String(sub.recurringPayment.date || ''),
                            frequency: rpFreq
                        };
                        sub.budgetAmount = calcSubRecurringMonthlyBudget(sub.recurringPayment);
                    } else {
                        sub.recurringPayment = null;
                        if (sub.frequency === 'none' && sub.baseDate) {
                            sub.baseDate = '';
                            storageNeedsSync = true;
                        }
                    }
                });
            });
        });

        /* Migrar saldo inicial heredado en Wallets sin movimientos */
        (parsed.wallets || []).forEach(w => {
            if (!Array.isArray(w.movements)) w.movements = [];
            const legacyBal = typeof w.balance === 'number' ? w.balance : (typeof w.initialBalance === 'number' ? w.initialBalance : 0);
            if (w.movements.length === 0 && Math.abs(legacyBal) >= 0.005) {
                w.movements.push({
                    id: uid('wm'),
                    date: todayISO(),
                    concept: 'Saldo inicial',
                    amount: round2(Math.abs(legacyBal)),
                    type: legacyBal >= 0 ? 'in' : 'out',
                    subcategory: ''
                });
                delete w.balance;
                delete w.initialBalance;
                storageNeedsSync = true;
            }
        });

        /* Normalizar y migrar apuntes con signo (entries) en Debts */
        (parsed.debts || []).forEach(d => {
            ensureDebtEntries(d);
        });

        /* Purgar ítem semilla legado 'g-savings' / 'Savings' */
        parsed.goals = parsed.goals.filter(g => {
            const isLegacySeedSavings = g.id === 'g-savings'
                || (/^savings$/i.test(String(g.name || '').trim())
                    && (g.target == null || Number(g.target) === 0)
                    && !g.nextDate
                    && (!g.frequency || g.frequency === 'none'));
            if (isLegacySeedSavings) storageNeedsSync = true;
            return !isLegacySeedSavings;
        });

        let tripGoal = parsed.goals.find(g => g.id === 'g-trip-fund');
        if (!tripGoal) {
            const src = DEFAULT_MOCK.goals.find(g => g.id === 'g-trip-fund');
            if (src) parsed.goals.unshift(clone(src));
        } else if (
            Number(tripGoal.target || 0) === 0 &&
            Number(tripGoal.saved || 0) === 0 &&
            !tripGoal.nextDate &&
            (!tripGoal.contributions || tripGoal.contributions.length === 0)
        ) {
            if (tripGoal.includeInBudget) storageNeedsSync = true;
            tripGoal.includeInBudget = false;
        }

        if ('accounts' in parsed) {
            delete parsed.accounts;
            storageNeedsSync = true;
        }

        if (storageNeedsSync) {
            persistStoredRaw(parsed);
        }
        return parsed;
    }

    let _notifyingExternal = false;
    function notifyExternalChange(reason) {
        if (_notifyingExternal) return;
        if (window.App && typeof App.notifyModuleChange === 'function') {
            _notifyingExternal = true;
            try {
                App.notifyModuleChange('mi-dinero', { reason: reason || 'updated' });
            } finally {
                _notifyingExternal = false;
            }
        }
    }

    function saveData(reason) {
        persistStoredRaw(data);
        if (window.App && typeof App.saveData === 'function') {
            try { App.saveData(); } catch (e) {}
        }
        notifyExternalChange(reason);
    }

    let data = loadData();
    let containerEl = null;

    function getAccounts() {
        if (!window.App) return [];
        if (!App.data) App.data = {};
        if (!App.data.accounts) App.data.accounts = [];
        return App.data.accounts;
    }

    /* Índice rápido de cuentas para búsquedas O(1) */
    function buildAccountIndex() {
        const byId = new Map();
        const byName = new Map();
        const list = getAccounts();
        list.forEach(a => {
            if (a.id) byId.set(a.id, a);
            if (a.name) byName.set(String(a.name).trim().toLowerCase(), a);
        });
        return { list, byId, byName };
    }

    /* Resuelve la cuenta asociada a cualquier entidad (por accountId o accountName) */
    function resolveAccount(item, accIndex) {
        if (!item) return null;
        const idx = accIndex || buildAccountIndex();
        const byIdAcc = (item.accountId && idx.byId.has(item.accountId))
            ? idx.byId.get(item.accountId)
            : null;
        let byNameAcc = null;
        if (item.accountName) {
            const needle = String(item.accountName).trim().toLowerCase();
            if (idx.byName.has(needle)) {
                byNameAcc = idx.byName.get(needle);
            } else {
                const firstWord = needle.split(' ')[0];
                if (firstWord) {
                    byNameAcc = idx.list.find(a => String(a.name || '').toLowerCase().includes(firstWord)) || null;
                }
            }
        }
        if (byIdAcc && byNameAcc && byIdAcc.id !== byNameAcc.id) {
            return byNameAcc;
        }
        return byIdAcc || byNameAcc || null;
    }

    /* Resuelve la cuenta de una Mini-Wallet (hereda la del Wallet padre si no tiene propia) */
    function resolveSubAccount(parentWallet, sub, accIndex) {
        const idx = accIndex || buildAccountIndex();
        if (sub && (sub.accountId || sub.accountName)) {
            const own = resolveAccount(sub, idx);
            if (own) return own;
        }
        return resolveAccount(parentWallet, idx);
    }

    function getAccountName(item, accIndex) {
        const acc = resolveAccount(item, accIndex);
        if (acc) return acc.name;
        if (item && item.accountName) return item.accountName;
        return 'Sin cuenta';
    }

    /* =========================================================
       FILTROS DE VISTA
       ========================================================= */
    const viewFilters = {
        loanStatus: 'active',
        debtStatus: 'pending',
        recurringStatus: 'active',
        goalStatus: 'dateActive',
        accountId: 'all',
        budgetStatus: 'all',
        expandedSubcats: new Set()
    };

    function passesBudgetFilter(item) {
        if (viewFilters.budgetStatus === 'all') return true;
        if (viewFilters.budgetStatus === 'included') return item.includeInBudget === true;
        if (viewFilters.budgetStatus === 'excluded') return item.includeInBudget !== true;
        return true;
    }

    function passesAllFilters(item) {
        return passesBudgetFilter(item);
    }

    function recurringMatchesFilter(r) {
        if (!passesAllFilters(r)) return false;
        if (viewFilters.recurringStatus === 'active') return !!r.active;
        if (viewFilters.recurringStatus === 'paused') return !r.active;
        return true;
    }

    /* =========================================================
       TIPO DE CAMBIO
       ========================================================= */
    let eurUsdRate = FALLBACK_EUR_USD;
    function loadFxRate() {
        try {
            fetch('https://open.er-api.com/v6/latest/EUR')
                .then(r => r.ok ? r.json() : Promise.reject(new Error('http')))
                .then(j => {
                    if (j && j.rates && typeof j.rates.USD === 'number') {
                        eurUsdRate = j.rates.USD;
                        if (containerEl) renderAll();
                    }
                })
                .catch(() => {});
        } catch (e) {}
    }

    /* =========================================================
       VERSIONES MENSUALES
       ========================================================= */
    function getEffectiveVersion(item, mk) {
        mk = mk || currentMonthKey();
        if (!item.versions) item.versions = {};
        if (item.versions[mk]) return item.versions[mk];
        const past = Object.keys(item.versions).filter(m => m < mk).sort().reverse();
        if (past.length) return item.versions[past[0]];
        return {
            budgetAmount: Number(item.budgetAmount || 0),
            subcategories: (item.subcategories || []).map(sub => ({
                id: sub.id, name: sub.name, icon: sub.icon, budgetAmount: Number(sub.budgetAmount || 0)
            }))
        };
    }

    function getEffectiveAmount(item, mk) {
        mk = mk || currentMonthKey();
        if (Array.isArray(item.plannedSplits) && item.plannedSplits.length > 0) {
            const split = item.plannedSplits.find(s => s.month === mk);
            if (split) return Number(split.amount || 0);
            if (item.versions && item.versions[mk] && item.versions[mk]._manualOverride) {
                return Number(item.versions[mk].budgetAmount || 0);
            }
            return 0;
        }
        if (Array.isArray(item.subcategories) && item.subcategories.length > 0) {
            const includedSubs = item.subcategories.filter(s => s.includeInBudget !== false);
            return round2(includedSubs.reduce((s, sub) => s + subWalletBudget(sub, mk), 0));
        }
        const v = getEffectiveVersion(item, mk);
        return Number(v.budgetAmount || 0);
    }

    function setVersionBudget(target, mk, amt, isManualOverride) {
        mk = mk || currentMonthKey();
        if (!target) return;
        if (!target.versions || typeof target.versions !== 'object') target.versions = {};
        const val = round2(Number(amt) || 0);
        target.versions[mk] = {
            ...(target.versions[mk] || {}),
            budgetAmount: val
        };
        if (isManualOverride) {
            target.versions[mk]._manualOverride = true;
        }
        if (mk === currentMonthKey()) {
            target.budgetAmount = val;
        }
        if (Array.isArray(target.plannedSplits) && target.plannedSplits.length > 0) {
            const existingSplit = target.plannedSplits.find(s => s.month === mk);
            if (existingSplit) {
                existingSplit.amount = val;
            } else {
                target.plannedSplits.push({ month: mk, amount: val });
                target.plannedSplits.sort((a, b) => String(a.month || '').localeCompare(String(b.month || '')));
            }
        }
    }

    function recalcParentBudget(parent, mk) {
        mk = mk || currentMonthKey();
        if (!parent || !Array.isArray(parent.subcategories) || parent.subcategories.length === 0) return;
        const includedSubs = parent.subcategories.filter(s => s.includeInBudget !== false);
        const total = round2(includedSubs.reduce((s, sub) => s + subWalletBudget(sub, mk), 0));
        if (!parent.versions || typeof parent.versions !== 'object') parent.versions = {};
        parent.versions[mk] = {
            ...(parent.versions[mk] || {}),
            budgetAmount: total,
            subcategories: parent.subcategories.map(s => ({
                id: s.id,
                name: s.name,
                icon: s.icon,
                budgetAmount: subWalletBudget(s, mk)
            }))
        };
        if (mk === currentMonthKey()) {
            parent.budgetAmount = total;
        }
    }

    function openVersionsModal(itemId, subcatId) {
        const collections = ['wallets', 'debts', 'loans', 'goals', 'recurring'];
        let parentItem = null;
        for (const key of collections) {
            const found = (data[key] || []).find(x => x.id === itemId);
            if (found) {
                parentItem = found;
                break;
            }
        }
        if (!parentItem) return;

        const subItem = subcatId
            ? (parentItem.subcategories || []).find(s => s.id === subcatId)
            : null;
        const target = subItem || parentItem;
        if (!target.versions || typeof target.versions !== 'object') target.versions = {};

        const titleName = subItem
            ? `${parentItem.name} · ${subItem.name}`
            : parentItem.name;

        function buildVersionsHTML() {
            const keys = new Set([currentMonthKey(), ...Object.keys(target.versions || {})]);
            const sortedMonths = Array.from(keys).filter(Boolean).sort().reverse();
            const rowsHtml = sortedMonths.map(mk => {
                const eff = getEffectiveVersion(target, mk);
                const isExplicit = !!(target.versions && target.versions[mk]);
                const subsSummary = !subItem && Array.isArray(eff.subcategories) && eff.subcategories.length > 0
                    ? eff.subcategories.map(s => `${escapeHtml(s.name)}: ${fmtMoney(s.budgetAmount)}`).join(' · ')
                    : (isExplicit ? 'Versión guardada' : 'Heredado');
                return `
                <tr>
                    <td class="col-month">${escapeHtml(fmtMonth(mk))}</td>
                    <td class="col-budget">${fmtMoney(eff.budgetAmount || 0)}</td>
                    <td class="col-subs">${subsSummary}</td>
                    <td class="col-actions">
                        ${isExplicit ? `<button type="button" class="dv2-acc-quick-btn" data-ver-del="${escapeHtml(mk)}" title="Eliminar versión de ${escapeHtml(fmtMonth(mk))}"><i class="fas fa-trash"></i></button>` : ''}
                    </td>
                </tr>`;
            }).join('');

            return `
            <div class="dv2-debt-entry-bar">
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);">Definir presupuesto por mes</div>
                <div class="dv2-row3">
                    <input type="month" class="dv2-input" id="dv2VerMonth" value="${currentMonthKey()}">
                    <input type="number" step="0.01" min="0" class="dv2-input" id="dv2VerAmt" placeholder="Importe (€)" value="${Number(getEffectiveVersion(target, currentMonthKey()).budgetAmount || 0)}">
                    <button type="button" class="btn btn-primary" id="dv2VerSave" style="padding:7px 12px;font-size:12px;"><i class="fas fa-check"></i> Aplicar</button>
                </div>
            </div>
            <div style="max-height:260px;overflow-y:auto;">
                <table class="dv2-vers-table">
                    <thead>
                        <tr>
                            <th>Mes</th>
                            <th>Importe</th>
                            <th>Detalle</th>
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>`;
        }

        const body = openSubModal(
            `<span class="dv2-badge" style="background:var(--primary)"><i class="fas fa-clock-rotate-left"></i></span> Versiones · ${escapeHtml(titleName)}`,
            buildVersionsHTML(),
            `<button type="button" class="btn btn-secondary" id="dv2VerClose">Cerrar</button>`
        );

        function refreshVersions() {
            body.innerHTML = buildVersionsHTML();
            bindVersionEvents();
        }

        function bindVersionEvents() {
            body.querySelector('#dv2VerSave')?.addEventListener('click', () => {
                const mk = body.querySelector('#dv2VerMonth').value || currentMonthKey();
                const amt = round2(parseFloat(body.querySelector('#dv2VerAmt').value) || 0);
                setVersionBudget(target, mk, amt, true);
                if (subItem) {
                    recalcParentBudget(parentItem, mk);
                }
                saveData('version-updated');
                renderAll();
                refreshVersions();
                toast(`Presupuesto de ${fmtMonth(mk)} actualizado`);
            });

            body.querySelectorAll('[data-ver-del]').forEach(btn => {
                btn.onclick = () => {
                    const mk = btn.dataset.verDel;
                    if (target.versions) delete target.versions[mk];
                    if (subItem) recalcParentBudget(parentItem, mk);
                    saveData('version-deleted');
                    renderAll();
                    refreshVersions();
                    toast(`Versión de ${fmtMonth(mk)} eliminada`);
                };
            });
        }

        bindVersionEvents();
        body.parentElement.querySelector('#dv2VerClose').onclick = closeSubModal;
    }

    function movementMatchesSubcat(m, sub) {
        if (!m || !sub) return false;
        const mSub = String(m.subcategory || '').trim().toLowerCase();
        if (!mSub) return false;
        const subId = String(sub.id || '').trim().toLowerCase();
        const subName = String(sub.name || '').trim().toLowerCase();
        return mSub === subId || mSub === subName;
    }

    function subWalletBalance(w, sub) {
        return round2((w.movements || [])
            .filter(m => movementMatchesSubcat(m, sub))
            .reduce((s, m) => s + (m.type === 'out' ? -Number(m.amount || 0) : Number(m.amount || 0)), 0));
    }

    function subWalletBudget(sub, mk) {
        mk = mk || currentMonthKey();
        if (!sub || sub.includeInBudget === false) return 0;
        if (sub.versions && sub.versions[mk] && sub.versions[mk]._manualOverride) {
            return round2(Number(sub.versions[mk].budgetAmount || 0));
        }
        if (sub.recurringPayment && Number(sub.recurringPayment.amount) > 0) {
            return calcSubRecurringMonthlyBudget(sub.recurringPayment);
        }
        return round2(Number(getEffectiveVersion(sub, mk).budgetAmount || 0));
    }

    function subWalletTotalBudget(sub, mk) {
        mk = mk || currentMonthKey();
        if (!sub || sub.includeInBudget === false) return 0;
        if (sub.versions && sub.versions[mk] && sub.versions[mk]._manualOverride) {
            return round2(Number(sub.versions[mk].budgetAmount || 0));
        }
        if (sub.recurringPayment && Number(sub.recurringPayment.amount) > 0) {
            return calcSubRecurringTotalBudget(sub.recurringPayment);
        }
        return round2(Number(getEffectiveVersion(sub, mk).budgetAmount || 0));
    }

    function subWalletSpent(w, sub, mk) {
        mk = mk || currentMonthKey();
        return round2((w.movements || [])
            .filter(m => m.type === 'out' && (m.budgetMonth ? m.budgetMonth === mk : String(m.date || '').startsWith(mk)) && movementMatchesSubcat(m, sub))
            .reduce((s, m) => s + Number(m.amount || 0), 0));
    }

    function walletBudgetAmount(w, mk) {
        mk = mk || currentMonthKey();
        if (!w) return 0;
        const subs = w.subcategories || [];
        if (subs.length > 0) {
            return round2(subs.reduce((s, sub) => s + subWalletBudget(sub, mk), 0));
        }
        return round2(getEffectiveAmount(w, mk));
    }

    function walletTotalBudgetAmount(w, mk) {
        mk = mk || currentMonthKey();
        if (!w) return 0;
        const subs = w.subcategories || [];
        if (subs.length > 0) {
            return round2(subs.reduce((s, sub) => s + subWalletTotalBudget(sub, mk), 0));
        }
        return round2(getEffectiveAmount(w, mk));
    }

    /* =========================================================
       CÁLCULO DE SALDO REAL, DISPONIBLE AHORA Y DISPONIBLE GLOBAL
       ========================================================= */
    function realBalance(accountId) {
        const accounts = getAccounts();
        if (accountId && accountId !== 'all') {
            const acc = accounts.find(a => a.id === accountId);
            return round2(acc ? Number(acc.balance || 0) : 0);
        }
        return round2(accounts.reduce((s, a) => s + Number(a.balance || 0), 0));
    }

    /* Devuelve todos los compromisos, deudas, préstamos, recurrentes, fondos y gastos programados pendientes */
    function pendingCommitments(maxHorizonIso) {
        const list = [];
        const mk = currentMonthKey();
        const accIndex = buildAccountIndex();
        const horizonIso = maxHorizonIso || getEffectiveGlobalHorizonISO();

        /* 1. Compromisos puntuales */
        data.commitments.filter(c => !c.executed).forEach(c => {
            const acc = resolveAccount(c, accIndex);
            list.push({
                id: c.id,
                name: c.name,
                amount: round2(Number(c.amount) || 0),
                dueDate: c.dueDate || '',
                accountId: acc ? acc.id : (c.accountId || null),
                source: 'commitment'
            });
        });

        /* 2. Debts: saldo neto en contra (< 0 € salida a pagar) */
        data.debts.forEach(d => {
            ensureDebtEntries(d);
            if (d.netBalance >= -0.005) return;
            const acc = resolveAccount(d, accIndex);
            const accId = acc ? acc.id : (d.accountId || null);
            const absAmt = Math.abs(d.netBalance);
            const hasSplits = Array.isArray(d.plannedSplits) && d.plannedSplits.length > 0;
            const effectiveAmt = hasSplits
                ? Math.min(absAmt, Math.max(0, round2(getEffectiveAmount(d, mk))))
                : absAmt;
            if (effectiveAmt <= 0) return;
            list.push({
                id: d.id,
                name: d.name,
                amount: effectiveAmt,
                dueDate: d.dueDate || '',
                accountId: accId,
                source: 'debt'
            });
        });

        /* 3. Loans activos: cuotas pendientes sin fecha o hasta horizonIso */
        data.loans.filter(l => l.paidCount < l.installments).forEach(l => {
            const acc = resolveAccount(l, accIndex);
            const accId = acc ? acc.id : (l.accountId || null);
            const remainingInst = Math.max(0, (Number(l.installments) || 0) - (Number(l.paidCount) || 0));
            const instAmt = round2(Number(l.installmentAmount) || 0);
            if (remainingInst <= 0 || instAmt <= 0) return;

            if (!l.nextDate) {
                list.push({
                    id: l.id,
                    name: 'Cuota ' + l.name,
                    amount: instAmt,
                    dueDate: '',
                    accountId: accId,
                    source: 'loan'
                });
                return;
            }

            let dt = l.nextDate;
            for (let k = 0; k < remainingInst; k++) {
                if (k > 0 && dt > horizonIso) break;
                list.push({
                    id: `${l.id}-inst-${k}`,
                    name: 'Cuota ' + l.name,
                    amount: instAmt,
                    dueDate: dt,
                    accountId: accId,
                    source: 'loan'
                });
                dt = addMonths(dt, 1);
            }
        });

        /* 4. Recurring activos: cargos periódicos sin fecha o hasta horizonIso */
        data.recurring.filter(r => r.active).forEach(r => {
            const acc = resolveAccount(r, accIndex);
            const accId = acc ? acc.id : (r.accountId || null);
            const amt = round2(Number(r.amount) || 0);
            if (amt <= 0) return;

            if (!r.nextDate) {
                list.push({
                    id: r.id,
                    name: r.name,
                    amount: amt,
                    dueDate: '',
                    accountId: accId,
                    source: 'recurring'
                });
                return;
            }

            let dt = r.nextDate;
            let guard = 0;
            while (guard < 24) {
                if (guard > 0 && dt > horizonIso) break;
                list.push({
                    id: `${r.id}-occ-${guard}`,
                    name: r.name,
                    amount: amt,
                    dueDate: dt,
                    accountId: accId,
                    source: 'recurring'
                });
                const nextDt = advanceRecurringDate(dt, r.period || 'monthly');
                if (!nextDt || nextDt <= dt) break;
                dt = nextDt;
                guard++;
            }
        });

        /* 5. Saving Goals / Fondos con aportación programada */
        data.goals.filter(g => g.nextDate && g.frequency && g.frequency !== 'none').forEach(g => {
            const acc = resolveAccount(g, accIndex);
            const accId = acc ? acc.id : (g.accountId || null);
            const amt = round2(Number(g.contribution) || 0);
            if (amt <= 0) return;

            let dt = g.nextDate;
            let guard = 0;
            while (guard < 24) {
                if (guard > 0 && dt > horizonIso) break;
                list.push({
                    id: `${g.id}-occ-${guard}`,
                    name: 'Fondo ' + g.name,
                    amount: amt,
                    dueDate: dt,
                    accountId: accId,
                    source: 'goal'
                });
                const nextDt = advanceRecurringDate(dt, g.frequency);
                if (!nextDt || nextDt <= dt) break;
                dt = nextDt;
                guard++;
            }
        });

        /* 6. Recibos/pagos programados en subcategorías de Wallets aún no cubiertos */
        (data.wallets || []).forEach(w => {
            (w.subcategories || []).forEach(sub => {
                const due = resolveSubcatDueDate(sub);
                if (!due) return;
                const dueMk = due.slice(0, 7);
                const subBill = subWalletTotalBudget(sub, dueMk);
                const subSpent = subWalletSpent(w, sub, dueMk);
                const subBal = Math.max(0, subWalletBalance(w, sub));
                const pendingSub = Math.max(0, round2(subBill - subSpent - subBal));
                if (pendingSub <= 0) return;
                const subAcc = resolveSubAccount(w, sub, accIndex);
                list.push({
                    id: `sub-${w.id}-${sub.id}`,
                    name: `${w.name} · ${sub.name}`,
                    amount: pendingSub,
                    dueDate: due,
                    accountId: subAcc ? subAcc.id : null,
                    source: 'wallet-sub'
                });
            });
        });

        /* 7. Gastos previstos/pendientes de Presupuesto Común (sin duplicar ítems enlazados a Dinero) */
        ((window.App && App.data && App.data.expenses) || [])
            .filter(e => e.status === 'previsto' || e.status === 'pendiente')
            .filter(e => !e.dineroId && !e.fromDinero && !e.linkedDineroId)
            .forEach(e => {
                const acc = resolveAccount(e, accIndex);
                list.push({
                    id: e.id,
                    name: e.concept,
                    amount: round2(Number(e.amount) || 0),
                    dueDate: e.date || '',
                    accountId: acc ? acc.id : (e.accountId || null),
                    source: 'budget'
                });
            });

        return list;
    }

    /* Saldo total apartado/reservado en Wallets y Subwallets por cuenta */
    function walletReservedBalance(accountId, accIndex) {
        const idx = accIndex || buildAccountIndex();
        let total = 0;
        (data.wallets || []).forEach(w => {
            const subs = w.subcategories || [];
            if (subs.length > 0) {
                subs.forEach(sub => {
                    const subBal = subWalletBalance(w, sub);
                    if (subBal > 0) {
                        const subAcc = resolveSubAccount(w, sub, idx);
                        if (!accountId || accountId === 'all' || (subAcc && subAcc.id === accountId)) {
                            total = round2(total + subBal);
                        }
                    }
                });
                const uncat = round2((w.movements || [])
                    .filter(m => !subs.some(sub => movementMatchesSubcat(m, sub)))
                    .reduce((s, m) => s + (m.type === 'out' ? -Number(m.amount || 0) : Number(m.amount || 0)), 0));
                if (uncat > 0) {
                    const wAcc = resolveAccount(w, idx);
                    if (!accountId || accountId === 'all' || (wAcc && wAcc.id === accountId)) {
                        total = round2(total + uncat);
                    }
                }
            } else {
                const bal = walletBalance(w);
                if (bal > 0) {
                    const wAcc = resolveAccount(w, idx);
                    if (!accountId || accountId === 'all' || (wAcc && wAcc.id === accountId)) {
                        total = round2(total + bal);
                    }
                }
            }
        });
        return round2(total);
    }

    /* Disponible Ahora:
       Saldo Real menos lo apartado en Wallets y todo lo que NO tenga fecha o tenga fecha <= hoy */
    function getNowDeductedItems() {
        const today = todayISO();
        return pendingCommitments(today).filter(c => {
            if (!c.dueDate || c.dueDate === '2099-12-31') return true;
            return c.dueDate <= today;
        });
    }

    function availableNow(accountId) {
        const accIndex = buildAccountIndex();
        let items = getNowDeductedItems();
        if (accountId && accountId !== 'all') {
            items = items.filter(c => c.accountId === accountId);
        }
        const sum = items.reduce((s, c) => s + (Number(c.amount) || 0), 0);
        const reservedInWallets = walletReservedBalance(accountId, accIndex);
        return round2(realBalance(accountId) - sum - reservedInWallets);
    }

    /* Disponible Global:
       Saldo Real menos lo apartado en Wallets y los fondos/gastos programados hasta la fecha horizonte */
    function getGlobalDeductedItems(horizonIso) {
        const targetIso = horizonIso || getEffectiveGlobalHorizonISO();
        return pendingCommitments(targetIso).filter(c => {
            if (!c.dueDate || c.dueDate === '2099-12-31') return true;
            return c.dueDate <= targetIso;
        });
    }

    function availableGlobal(accountId, horizonIso) {
        const accIndex = buildAccountIndex();
        let items = getGlobalDeductedItems(horizonIso);
        if (accountId && accountId !== 'all') {
            items = items.filter(c => c.accountId === accountId);
        }
        const sum = items.reduce((s, c) => s + (Number(c.amount) || 0), 0);
        const reservedInWallets = walletReservedBalance(accountId, accIndex);
        return round2(realBalance(accountId) - sum - reservedInWallets);
    }

    function walletBalance(w) {
        const subs = w.subcategories || [];
        if (subs.length > 0) {
            const subSum = round2(subs.reduce((s, sub) => s + subWalletBalance(w, sub), 0));
            const uncategorized = round2((w.movements || [])
                .filter(m => !subs.some(sub => movementMatchesSubcat(m, sub)))
                .reduce((s, m) => s + (m.type === 'out' ? -Number(m.amount || 0) : Number(m.amount || 0)), 0));
            return round2(subSum + uncategorized);
        }
        return round2((w.movements || []).reduce((s, m) => s + (m.type === 'out' ? -m.amount : m.amount), 0));
    }

    function fmtSignedMoney(n) {
        const val = round2(Number(n) || 0);
        if (Math.abs(val) < 0.005) return fmtMoney(0);
        return (val < 0 ? '−' : '+') + fmtMoney(Math.abs(val));
    }

    function ensureDebtEntries(d) {
        if (!d) return;
        if (!Array.isArray(d.entries)) {
            const migrated = [];
            const isReceive = d.kind === 'receive';
            const initTotal = round2(Number(d.total || 0));
            if (initTotal > 0) {
                migrated.push({
                    id: uid('de'),
                    entryType: isReceive ? 'favor' : 'against',
                    date: d.dueDate || todayISO(),
                    concept: d.note || d.name || 'Concepto inicial',
                    amount: initTotal,
                    accountId: '',
                    affectsAccount: false,
                    movementId: null
                });
            }
            if (Array.isArray(d.history) && d.history.length > 0) {
                d.history.forEach(h => {
                    const hAmt = round2(Number(h.amount || 0));
                    if (hAmt > 0) {
                        migrated.push({
                            id: h.id || uid('de'),
                            entryType: isReceive ? 'against' : 'favor',
                            date: h.date || todayISO(),
                            concept: h.note || 'Abono registrado',
                            amount: hAmt,
                            accountId: d.accountId || '',
                            affectsAccount: false,
                            movementId: null
                        });
                    }
                });
            } else {
                const initRet = round2(Number(d.returned || 0));
                if (initRet > 0) {
                    migrated.push({
                        id: uid('de'),
                        entryType: isReceive ? 'against' : 'favor',
                        date: todayISO(),
                        concept: 'Abono previo',
                        amount: initRet,
                        accountId: d.accountId || '',
                        affectsAccount: false,
                        movementId: null
                    });
                }
            }
            d.entries = migrated;
        } else {
            const isReceive = d.kind === 'receive';
            d.entries.forEach(e => {
                if (e.entryType === 'charge') e.entryType = isReceive ? 'favor' : 'against';
                else if (e.entryType === 'payment') e.entryType = isReceive ? 'against' : 'favor';
            });
        }
        recalcDebtTotals(d);
    }

    function recalcDebtTotals(d) {
        if (!d) return;
        const entries = Array.isArray(d.entries) ? d.entries : [];
        const totalAgainst = round2(entries
            .filter(e => e.entryType === 'against')
            .reduce((s, e) => s + (Number(e.amount) || 0), 0));
        const totalFavor = round2(entries
            .filter(e => e.entryType === 'favor')
            .reduce((s, e) => s + (Number(e.amount) || 0), 0));
        const netBalance = round2(totalFavor - totalAgainst);

        d.totalAgainst = totalAgainst;
        d.totalFavor = totalFavor;
        d.netBalance = netBalance;
        d.kind = netBalance > 0.005 ? 'receive' : 'pay';
        d.total = netBalance > 0.005 ? totalFavor : totalAgainst;
        d.returned = netBalance > 0.005 ? totalAgainst : totalFavor;
        d.history = entries
            .filter(e => e.entryType === 'favor')
            .map(e => ({
                id: e.id,
                date: e.date,
                amount: round2(Number(e.amount) || 0),
                note: e.concept || 'Abono'
            }));
    }

    function getDebtActiveCycle(d) {
        ensureDebtEntries(d);
        const chrono = (d.entries || [])
            .map((e, idx) => ({ e, idx, ts: parseDateTs(e.date) }))
            .sort((a, b) => (a.ts - b.ts) || (a.idx - b.idx))
            .map(x => x.e);

        let running = 0;
        let cycleStart = 0;
        chrono.forEach((e, i) => {
            const amt = round2(Number(e.amount) || 0);
            running = round2(running + (e.entryType === 'favor' ? amt : -amt));
            if (Math.abs(running) < 0.005) {
                cycleStart = i + 1;
            }
        });

        const cycleEntries = chrono.slice(cycleStart);
        const cycleAgainst = round2(cycleEntries
            .filter(e => e.entryType === 'against')
            .reduce((s, e) => s + (Number(e.amount) || 0), 0));
        const cycleFavor = round2(cycleEntries
            .filter(e => e.entryType === 'favor')
            .reduce((s, e) => s + (Number(e.amount) || 0), 0));
        const net = d.netBalance;

        if (Math.abs(net) < 0.005) {
            const base = Math.max(d.totalAgainst, d.totalFavor);
            return { covered: base, principal: base, pct: 100 };
        }
        if (net < 0) {
            const principal = cycleAgainst > 0 ? cycleAgainst : Math.abs(net);
            const covered = Math.min(principal, cycleFavor);
            const pct = principal > 0 ? Math.min(100, Math.round((covered / principal) * 100)) : 0;
            return { covered, principal, pct };
        }
        const principal = cycleFavor > 0 ? cycleFavor : net;
        const covered = Math.min(principal, cycleAgainst);
        const pct = principal > 0 ? Math.min(100, Math.round((covered / principal) * 100)) : 0;
        return { covered, principal, pct };
    }

    function getDebtMonthBudget(d, mk) {
        const targetMk = mk || currentMonthKey();
        ensureDebtEntries(d);
        if (!d || !d.includeInBudget || d.netBalance >= -0.005) return 0;
        const absOwed = Math.abs(d.netBalance);
        const hasSplits = Array.isArray(d.plannedSplits) && d.plannedSplits.length > 0;
        if (hasSplits) {
            return Math.min(absOwed, Math.max(0, round2(getEffectiveAmount(d, targetMk))));
        }
        const customAmt = round2(getEffectiveAmount(d, targetMk));
        if (customAmt > 0) return Math.min(absOwed, customAmt);
        return absOwed;
    }

    function loanPending(l) {
        return round2(Math.max(0, (Number(l.installments || 0) - Number(l.paidCount || 0))) * Number(l.installmentAmount || 0));
    }

    function goalRemaining(g) {
        return (g.target == null || Number(g.target) <= 0) ? null : Math.max(0, round2(Number(g.target) - Number(g.saved || 0)));
    }

    function goalFinishDate(g) {
        if (g.target == null || Number(g.target) <= 0 || !g.contribution || g.frequency === 'none') return null;
        const remaining = goalRemaining(g);
        if (remaining <= 0) return '¡Objetivo alcanzado! 🎉';
        const stepsPerMonth = g.frequency === 'weekly' ? 4.33 : g.frequency === 'biweekly' ? 2 : 1;
        const months = Math.ceil(remaining / (g.contribution * stepsPerMonth));
        return fmtDate(addMonths(g.nextDate || todayISO(), months - 1));
    }

    function periodLabel(p) {
        return {
            none: 'Sin programación',
            weekly: 'Semanal', biweekly: 'Quincenal', monthly: 'Mensual',
            bimonthly: 'Bimestral', quarterly: 'Trimestral', semiannual: 'Semestral', annual: 'Anual'
        }[p] || p;
    }

    function advanceRecurringDate(iso, period) {
        const base = iso || todayISO();
        if (period === 'weekly') return addDays(base, 7);
        if (period === 'biweekly') return addDays(base, 14);
        if (period === 'bimonthly') return addMonths(base, 2);
        if (period === 'quarterly') return addMonths(base, 3);
        if (period === 'semiannual') return addMonths(base, 6);
        if (period === 'annual') return addMonths(base, 12);
        return addMonths(base, 1);
    }

    function resolveSubcatDueDate(sub) {
        if (!sub) return null;
        if (sub.recurringPayment && sub.recurringPayment.date && /^\d{4}-\d{2}-\d{2}$/.test(sub.recurringPayment.date)) {
            const today = todayISO();
            const freq = sub.recurringPayment.frequency || 'monthly';
            let dt = sub.recurringPayment.date;
            let guard = 0;
            while (nextBusinessDay(dt) < today && guard < 120) {
                const nextDt = advanceRecurringDate(dt, freq);
                if (!nextDt || nextDt <= dt) break;
                dt = nextDt;
                guard++;
            }
            return nextBusinessDay(dt);
        }
        if (!sub.baseDate || !/^\d{4}-\d{2}-\d{2}$/.test(sub.baseDate)) return null;
        const mk = currentMonthKey();
        const subMk = sub.baseDate.slice(0, 7);
        if (subMk >= mk) return nextBusinessDay(sub.baseDate);
        const dayNum = Number(sub.baseDate.split('-')[2]) || 1;
        const [cy, cm] = mk.split('-').map(Number);
        const maxDay = new Date(cy, cm, 0).getDate();
        const clampedDay = Math.min(dayNum, maxDay);
        return nextBusinessDay(`${mk}-${String(clampedDay).padStart(2, '0')}`);
    }

    function walletSpentThisMonth(w, mk) {
        const targetMk = mk || currentMonthKey();
        const subs = w.subcategories || [];
        if (subs.length > 0) {
            const subSum = round2(subs.reduce((s, sub) => s + subWalletSpent(w, sub, targetMk), 0));
            const uncategorized = round2((w.movements || [])
                .filter(m => m.type === 'out' && (m.budgetMonth ? m.budgetMonth === targetMk : String(m.date || '').startsWith(targetMk)) && !subs.some(sub => movementMatchesSubcat(m, sub)))
                .reduce((s, m) => s + Number(m.amount || 0), 0));
            return round2(subSum + uncategorized);
        }
        return round2((w.movements || [])
            .filter(m => m.type === 'out' && (m.budgetMonth ? m.budgetMonth === targetMk : String(m.date || '').startsWith(targetMk)))
            .reduce((s, m) => s + Number(m.amount || 0), 0));
    }

    const SECTION_COLORS = {
        summary: '#2563eb', wallets: '#f59e0b', debts: '#ef4444',
        loans: '#8b5cf6', goals: '#10b981', recurring: '#0ea5e9', history: '#64748b'
    };

    /* =========================================================
       CSS DEL MÓDULO
       ========================================================= */
    function moduleCSS() { return `
        .dv2-wrap { display: grid; grid-template-columns: minmax(0, 68fr) minmax(0, 32fr); gap: 22px; align-items: start; }
        @media (max-width: 1100px) { .dv2-wrap { grid-template-columns: 1fr; } }
        .dv2-col-left { display: flex; flex-direction: column; gap: 26px; min-width: 0; }
        .dv2-col-right { position: sticky; top: 14px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
        @media (max-width: 1100px) { .dv2-col-right { position: static; } }
        .dv2-section { min-width: 0; }
        .dv2-section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; padding: 10px 14px; border-radius: 12px; background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 16%, var(--bg-card)); border: 1px solid color-mix(in srgb, var(--dv2-accent, var(--primary)) 35%, transparent); box-shadow: inset 4px 0 0 var(--dv2-accent, var(--primary)); }
        .dv2-section-title { display: inline-flex; align-items: center; gap: 10px; font-size: 15px; font-weight: 800; letter-spacing: .2px; color: var(--dv2-accent, var(--text)); }
        .dv2-badge { width: 30px; height: 30px; border-radius: 9px; display: inline-flex; align-items: center; justify-content: center; font-size: 14px; color: #fff; background: var(--dv2-accent, var(--primary)); box-shadow: 0 2px 6px color-mix(in srgb, var(--dv2-accent, var(--primary)) 40%, transparent); }
        .dv2-section-sub { font-size: 11.5px; color: var(--text-muted); font-weight: 500; }
        .dv2-add-btn { border: 1.5px dashed var(--dv2-accent, var(--primary)); color: var(--dv2-accent, var(--primary)); background: var(--bg-card); border-radius: 9px; padding: 7px 12px; font-size: 12.5px; font-weight: 700; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 6px; transition: all .15s; white-space: nowrap; }
        .dv2-add-btn:hover { background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 12%, transparent); }
        .dv2-filter-chips { display: inline-flex; gap: 6px; align-items: center; }
        .dv2-fchip { border: 1px solid color-mix(in srgb, var(--dv2-accent, var(--primary)) 40%, transparent); background: var(--bg-card); color: var(--text-secondary); border-radius: 999px; padding: 5px 12px; font-size: 11.5px; font-weight: 700; cursor: pointer; font-family: inherit; transition: all .15s; }
        .dv2-fchip.sel { background: var(--dv2-accent, var(--primary)); color: #fff; border-color: var(--dv2-accent, var(--primary)); }

        /* Barra compacta de filtro de presupuesto (cabecera superior o respaldo compacto) */
        .dv2-top-budget-bar { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
        .dv2-top-budget-fallback { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
        .dv2-filter-pill { border: 1px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 999px; padding: 5px 11px; font-size: 11.5px; font-weight: 700; cursor: pointer; font-family: inherit; transition: all .15s; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
        .dv2-filter-pill.sel { background: var(--primary); color: #fff; border-color: var(--primary); }
        .dv2-filter-pill:hover:not(.sel) { border-color: var(--primary); color: var(--primary); }

        .dv2-kpi-accounts { display: flex; flex-direction: column; gap: 5px; margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--border); }
        .dv2-kpi-acc { display: flex; justify-content: space-between; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px; font-size: 12px; }
        .dv2-kpi-acc-name { display: flex; align-items: center; gap: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-secondary); font-weight: 600; }
        .dv2-kpi-acc-amt { font-variant-numeric: tabular-nums; font-weight: 800; color: var(--text); flex-shrink: 0; }
        .dv2-acc-quick-btn { background: none; border: 1px solid transparent; color: var(--text-muted); border-radius: 5px; padding: 2px 5px; font-size: 10px; cursor: pointer; transition: all .15s; flex-shrink: 0; }
        .dv2-acc-quick-btn:hover { border-color: var(--primary); color: var(--primary); background: var(--bg-card); }
        .dv2-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; padding: 16px; box-shadow: var(--shadow-sm); position: relative; overflow: hidden; transition: box-shadow .2s, transform .2s; }
        .dv2-card::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--dv2-accent, var(--primary)); border-radius: 4px 0 0 4px; }
        .dv2-card:hover { box-shadow: var(--shadow-md); }
        .dv2-kpi-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--dv2-accent, var(--primary)); flex-shrink: 0; }
        .dv2-kpi-meta { font-size: 11.5px; color: var(--text-secondary); line-height: 1.35; }
        .dv2-kpi-control { margin-top: 10px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .dv2-select, .dv2-input, .dv2-textarea { background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: 8px; padding: 7px 9px; font-size: 12.5px; font-family: inherit; outline: none; transition: border-color .15s; min-width: 0; }
        .dv2-select:focus, .dv2-input:focus, .dv2-textarea:focus { border-color: var(--primary); }
        .dv2-textarea { width: 100%; resize: vertical; min-height: 54px; }
        .dv2-mini-btn { border: 1px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 8px; padding: 7px 10px; font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 6px; transition: all .15s; }
        .dv2-mini-btn:hover { border-color: var(--primary); color: var(--primary); }

        /* Banner Resumen del dinero: Cuentas a la izquierda + 3 KPIs a la derecha */
        .dv2-summary-banner { position: relative; overflow: hidden; border-radius: 18px; padding: 18px 18px 20px; background: linear-gradient(135deg, color-mix(in srgb, #2563eb 15%, var(--bg-card)) 0%, color-mix(in srgb, #8b5cf6 13%, var(--bg-card)) 55%, color-mix(in srgb, #0ea5e9 11%, var(--bg-card)) 100%); border: 1px solid color-mix(in srgb, #2563eb 30%, var(--border)); box-shadow: var(--shadow-md); }
        .dv2-summary-banner::before { content: ''; position: absolute; inset: 0; pointer-events: none; background: radial-gradient(520px 130px at 8% -20%, color-mix(in srgb, #2563eb 22%, transparent), transparent 70%), radial-gradient(420px 120px at 95% 130%, color-mix(in srgb, #8b5cf6 18%, transparent), transparent 70%); }
        .dv2-summary-head { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
        .dv2-summary-title { display: inline-flex; align-items: center; gap: 10px; font-size: 15.5px; font-weight: 800; letter-spacing: .2px; color: var(--text); }
        .dv2-summary-grid-v5 { display: grid; grid-template-columns: 1.25fr 1fr 1fr 1fr; gap: 14px; position: relative; align-items: stretch; }
        @media (max-width: 1320px) { .dv2-summary-grid-v5 { grid-template-columns: 1fr 1fr; } }
        @media (max-width: 720px) { .dv2-summary-grid-v5 { grid-template-columns: 1fr; } }

        /* Tarjetas de Resumen alineadas fila a fila */
        .dv2-accounts-panel, .dv2-kpi3 { background: color-mix(in srgb, var(--bg-card) 92%, transparent); backdrop-filter: blur(4px); border: 1px solid color-mix(in srgb, var(--dv2-accent, #2563eb) 32%, var(--border)); border-radius: 14px; padding: 14px 16px; box-shadow: var(--shadow-sm); display: flex; flex-direction: column; justify-content: space-between; }
        .dv2-kpi3.clickable { cursor: pointer; transition: all .16s; }
        .dv2-kpi3.clickable:hover { border-color: var(--dv2-accent, var(--primary)); transform: translateY(-1px); box-shadow: var(--shadow-md); }
        .dv2-kpi3-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 26px; margin-bottom: 10px; }
        .dv2-kpi3-label { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .6px; color: var(--dv2-accent, var(--text-muted)); display: inline-flex; align-items: center; gap: 7px; padding: 4px 10px; border-radius: 999px; background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 12%, transparent); }
        .dv2-kpi3-rows { display: flex; flex-direction: column; gap: 7px; flex: 1; justify-content: center; }

        /* Fila de cuenta en Mis Cuentas (solo icono + nombre, sin saldo) */
        .dv2-acc-row-btn { display: flex; align-items: center; gap: 9px; height: 36px; padding: 0 10px; border-radius: 10px; background: var(--bg); border: 1px solid var(--border); cursor: pointer; transition: all .15s; text-align: left; width: 100%; font-family: inherit; }
        .dv2-acc-row-btn:hover { border-color: #2563eb; background: color-mix(in srgb, #2563eb 7%, var(--bg-card)); transform: translateY(-1px); }
        .dv2-acc-row-btn.groceries { border-color: color-mix(in srgb, #10b981 40%, var(--border)); background: color-mix(in srgb, #10b981 5%, var(--bg)); }
        .dv2-acc-row-btn.groceries:hover { border-color: #10b981; background: color-mix(in srgb, #10b981 11%, var(--bg-card)); }
        .dv2-acc-row-icon { width: 24px; height: 24px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; font-size: 14px; background: var(--bg-card); border: 1px solid var(--border); flex-shrink: 0; }
        .dv2-acc-row-name { flex: 1; min-width: 0; font-size: 13px; font-weight: 800; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        /* Fila numérica alineada en Saldo Real y Disponible Ahora (solo números) */
        .dv2-kpi-num-row { display: flex; align-items: center; justify-content: flex-end; height: 36px; padding: 0 10px; border-radius: 10px; background: color-mix(in srgb, var(--bg) 65%, transparent); border: 1px solid var(--border-light); font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--text); }
        .dv2-kpi-num-row.negative { color: var(--danger); }

        /* Fila inferior de Total alineada en las 4 tarjetas */
        .dv2-kpi3-total-row { margin-top: 10px; padding-top: 9px; border-top: 1px dashed var(--border); display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-height: 34px; }
        .dv2-kpi3-total-lbl { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .6px; color: var(--text-muted); }
        .dv2-kpi3-total-val { font-size: 22px; font-weight: 800; line-height: 1.1; color: var(--text); font-variant-numeric: tabular-nums; margin-left: auto; }
        .dv2-kpi3-total-val.negative { color: var(--danger); }
        .dv2-horizon-badge { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; background: color-mix(in srgb, #8b5cf6 10%, var(--bg)); border: 1px solid color-mix(in srgb, #8b5cf6 28%, var(--border)); color: #8b5cf6; font-size: 11px; font-weight: 700; align-self: flex-end; }
        .dv2-pill-select { appearance: none; -webkit-appearance: none; border: 1px solid color-mix(in srgb, var(--dv2-accent, var(--primary)) 45%, var(--border)); background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 10%, var(--bg)); color: var(--dv2-accent, var(--primary)); border-radius: 999px; padding: 6px 12px; font-size: 11.5px; font-weight: 800; font-family: inherit; cursor: pointer; outline: none; transition: all .15s; }
        .dv2-pill-select:hover { background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 18%, var(--bg)); }

        .dv2-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(245px, 1fr)); gap: 12px; }
        .dv2-grid-wide { grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
        .dv2-wallet { cursor: pointer; text-align: left; }
        .dv2-wallet-top { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
        .dv2-emoji { width: 38px; height: 38px; border-radius: 11px; display: inline-flex; align-items: center; justify-content: center; font-size: 19px; background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 14%, var(--bg)); flex-shrink: 0; }
        .dv2-wallet-name { font-weight: 700; font-size: 13.5px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .dv2-wallet-amt { font-size: 21px; font-weight: 800; }
        .dv2-wallet-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; font-size: 11px; color: var(--text-muted); }
        .dv2-subwallet-card { display: flex; flex-direction: column; gap: 5px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--border-light); background: var(--bg); margin-bottom: 6px; cursor: pointer; transition: border-color .15s, background .15s; }
        .dv2-subwallet-card:last-child { margin-bottom: 0; }
        .dv2-subwallet-card:hover { border-color: #f59e0b; background: color-mix(in srgb, #f59e0b 5%, var(--bg)); }
        .dv2-subwallet-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; }
        .dv2-subwallet-title-wrap { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 1; }
        .dv2-subwallet-name { font-weight: 800; font-size: 12.5px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .dv2-subwallet-date { font-size: 10px; font-weight: 700; color: var(--text-muted); background: var(--bg-card); border: 1px solid var(--border); border-radius: 6px; padding: 1px 6px; white-space: nowrap; flex-shrink: 0; }
        .dv2-subwallet-mid { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; flex-wrap: wrap; font-size: 11px; color: var(--text-secondary); }
        .dv2-subwallet-disp strong { font-weight: 800; font-size: 13px; font-variant-numeric: tabular-nums; }
        .dv2-subwallet-spent { font-size: 10.5px; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
        .dv2-subwallet-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 10px; color: var(--text-muted); min-width: 0; }
        .dv2-subwallet-acc { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dv2-subwallet-rp { color: #d97706; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex-shrink: 0; }
        .dv2-mov-line { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 5px 0; border-bottom: 1px solid var(--border-light); }
        .dv2-mov-line:last-child { border-bottom: none; }
        .dv2-mov-date { color: var(--text-muted); font-size: 11px; min-width: 74px; }
        .dv2-pos { color: var(--success); font-weight: 700; }
        .dv2-neg { color: var(--danger); font-weight: 700; }
        .dv2-debt-status { font-size: 10.5px; font-weight: 800; padding: 3px 9px; border-radius: 999px; text-transform: uppercase; letter-spacing: .4px; }
        .dv2-st-pending { background: color-mix(in srgb, var(--warning) 16%, transparent); color: var(--warning); }
        .dv2-st-partial  { background: color-mix(in srgb, var(--info) 16%, transparent); color: var(--info); }
        .dv2-st-done     { background: color-mix(in srgb, var(--success) 16%, transparent); color: var(--success); }
        .dv2-progress { height: 9px; border-radius: 999px; background: var(--border-light); overflow: hidden; margin: 10px 0 6px; }
        .dv2-progress-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--dv2-accent, var(--primary)), color-mix(in srgb, var(--dv2-accent, var(--primary)) 55%, #ffffff)); transition: width .4s ease; }
        .dv2-progress-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
        .dv2-expand-arrow { background: none; border: 1px solid var(--border); color: var(--text-secondary); width: 24px; height: 24px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all .2s; flex-shrink: 0; font-size: 10px; }
        .dv2-expand-arrow:hover { border-color: var(--dv2-accent, var(--primary)); color: var(--dv2-accent, var(--primary)); }
        .dv2-expand-arrow.open i { transform: rotate(90deg); }
        .dv2-expand-arrow i { transition: transform .2s; }
        .dv2-subcats { display: none; margin-top: 10px; border-top: 1px dashed var(--border); padding-top: 10px; }
        .dv2-subcats.open { display: block; animation: dv2Fade .22s ease; }
        .dv2-subcat-row { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 8px; font-size: 12.5px; }
        .dv2-subcat-row:hover { background: var(--bg); }
        .dv2-subcat-name { flex: 1; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
        .dv2-subcat-amt { font-variant-numeric: tabular-nums; font-weight: 700; color: var(--text-muted); font-size: 11.5px; }
        .dv2-subcat-actions { display: inline-flex; gap: 3px; }
        .dv2-miniwallet-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 9px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); font-size: 11.5px; font-weight: 700; cursor: pointer; transition: all .15s; }
        .dv2-miniwallet-pill:hover, .dv2-miniwallet-pill.sel { border-color: var(--dv2-accent, var(--primary)); background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 12%, var(--bg)); color: var(--dv2-accent, var(--primary)); }
        .dv2-loan-meta-strip { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: 8px 0 4px; padding: 6px 9px; border-radius: 8px; background: color-mix(in srgb, #8b5cf6 9%, var(--bg)); border: 1px solid color-mix(in srgb, #8b5cf6 22%, transparent); font-size: 11.5px; }
        .dv2-loan-meta-strip strong { color: #8b5cf6; font-weight: 800; }
        .dv2-history-btn { background: none; border: 1px solid var(--border); color: var(--text-muted); width: 26px; height: 26px; border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; transition: all .15s; flex-shrink: 0; }
        .dv2-history-btn:hover { border-color: var(--dv2-accent, var(--primary)); color: var(--dv2-accent, var(--primary)); background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 10%, transparent); }
        .dv2-budget-badge { display: inline-flex; align-items: center; gap: 4px; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, var(--success) 14%, transparent); color: var(--success); text-transform: uppercase; letter-spacing: .4px; }
        .dv2-vers-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
        .dv2-vers-table th { text-align: left; padding: 8px 6px; font-size: 10.5px; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); border-bottom: 1px solid var(--border); }
        .dv2-vers-table td { padding: 10px 6px; border-bottom: 1px solid var(--border-light); vertical-align: top; }
        .dv2-vers-table tr:hover td { background: var(--bg); }
        .dv2-vers-table .col-month { font-weight: 800; width: 90px; }
        .dv2-vers-table .col-budget { width: 100px; font-weight: 700; font-variant-numeric: tabular-nums; }
        .dv2-vers-table .col-subs { font-size: 11px; color: var(--text-secondary); }
        .dv2-vers-table .col-actions { width: 70px; text-align: right; }
        .dv2-switch { position: relative; width: 40px; height: 22px; flex: none; display: inline-block; }
        .dv2-switch input { opacity: 0; width: 0; height: 0; position: absolute; }
        .dv2-switch-slider { position: absolute; inset: 0; border-radius: 999px; background: rgba(148,163,184,.45); transition: background .15s ease; }
        .dv2-switch-slider::before { content: ""; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .15s ease; }
        .dv2-switch input:checked + .dv2-switch-slider { background: var(--success); }
        .dv2-switch input:checked + .dv2-switch-slider::before { transform: translateX(18px); }
        .dv2-budget-block { background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin-top: 10px; }
        .dv2-budget-switch-row { display: flex; align-items: center; gap: 10px; cursor: pointer; margin: 0; }
        .dv2-budget-switch-label { font-size: 13px; font-weight: 700; color: var(--text); user-select: none; }
        .dv2-budget-amount-wrap { margin-top: 10px; }
        .dv2-budget-amount-label { display: block; font-size: 10.5px; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); margin-bottom: 4px; }
        .dv2-subcat-editor { margin-top: 12px; border-top: 1px dashed var(--border); padding-top: 10px; }
        .dv2-subcat-editor-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
        .dv2-subcat-editor-head strong { font-size: 12px; text-transform: uppercase; letter-spacing: .4px; color: var(--text-muted); }
        .dv2-subcat-editor-card { display: flex; flex-direction: column; gap: 7px; padding: 9px; border: 1px solid var(--border); border-radius: 10px; background: color-mix(in srgb, var(--bg) 55%, var(--bg-card)); margin-bottom: 8px; }
        .dv2-subcat-editor-top { display: grid; grid-template-columns: 32px minmax(0, 1fr) 106px 30px; gap: 6px; align-items: center; }
        .dv2-subcat-editor-sub { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding-left: 38px; }
        .dv2-subcat-editor-sub select { flex: 1; min-width: 150px; }
        @media (max-width: 520px) { .dv2-subcat-editor-sub { padding-left: 0; } }
        .dv2-subcat-rp-toggle { border: 1px dashed var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 7px; padding: 5px 9px; font-size: 11px; font-weight: 700; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 5px; transition: all .15s; white-space: nowrap; }
        .dv2-subcat-rp-toggle:hover { border-color: var(--primary); color: var(--primary); }
        .dv2-subcat-rp-toggle.active { border-style: solid; border-color: color-mix(in srgb, #f59e0b 55%, var(--border)); background: color-mix(in srgb, #f59e0b 12%, var(--bg-card)); color: #d97706; }
        .dv2-subcat-rp-clear { border: 1px solid color-mix(in srgb, #f59e0b 40%, var(--border)); background: var(--bg-card); color: var(--text-muted); border-radius: 7px; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; cursor: pointer; transition: all .15s; }
        .dv2-subcat-rp-clear:hover { color: var(--danger); border-color: var(--danger); background: var(--danger-light); }
        .dv2-minical-presets { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
        .dv2-minical-months { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
        .dv2-minical-month { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 10px; }
        .dv2-minical-month-title { font-size: 12px; font-weight: 800; text-transform: capitalize; color: var(--text); text-align: center; margin-bottom: 8px; }
        .dv2-minical-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; text-align: center; }
        .dv2-minical-dow { font-size: 10px; font-weight: 800; color: var(--text-muted); padding-bottom: 4px; }
        .dv2-minical-day { position: relative; border: 1px solid transparent; background: var(--bg-card); color: var(--text); border-radius: 7px; padding: 6px 0; font-size: 11.5px; font-weight: 700; cursor: pointer; font-family: inherit; transition: all .12s; }
        .dv2-minical-day:hover:not(:disabled) { border-color: #8b5cf6; color: #8b5cf6; }
        .dv2-minical-day:disabled { opacity: .32; cursor: not-allowed; background: transparent; }
        .dv2-minical-day.in-range { background: color-mix(in srgb, #8b5cf6 14%, var(--bg-card)); color: var(--text); }
        .dv2-minical-day.today { border-color: color-mix(in srgb, #8b5cf6 65%, var(--border)); }
        .dv2-minical-day.selected { background: #8b5cf6; color: #fff; border-color: #8b5cf6; font-weight: 800; box-shadow: 0 2px 6px rgba(139,92,246,.35); }
        .dv2-minical-dot { position: absolute; bottom: 2px; left: 50%; transform: translateX(-50%); width: 4px; height: 4px; border-radius: 50%; background: #ef4444; }
        .dv2-minical-day.selected .dv2-minical-dot { background: #fff; }
        .dv2-subcat-editor-card input, .dv2-subcat-editor-card select { width: 100%; padding: 6px 8px; font-size: 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--text); min-width: 0; }
        .dv2-subcat-editor-card input[data-sub-budget]:disabled { background: color-mix(in srgb, var(--border-light) 70%, var(--bg)); color: var(--text-secondary); font-weight: 800; cursor: not-allowed; opacity: .9; }
        .dv2-subcat-editor-card .icon-prev { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; font-size: 16px; background: var(--bg); border: 1px solid var(--border); border-radius: 6px; cursor: pointer; overflow: hidden; }
        .dv2-subcat-editor-card .del { background: none; border: none; color: var(--text-muted); cursor: pointer; width: 30px; height: 30px; border-radius: 6px; }
        .dv2-subcat-editor-card .del:hover { color: var(--danger); background: var(--danger-light); }
        .dv2-debt-settle-btn { border: 1px solid color-mix(in srgb, var(--success) 45%, var(--border)); background: color-mix(in srgb, var(--success) 10%, var(--bg-card)); color: var(--success); border-radius: 8px; padding: 4px 9px; font-size: 11px; font-weight: 800; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 4px; transition: all .15s; white-space: nowrap; }
        .dv2-debt-settle-btn:hover { background: var(--success); color: #fff; border-color: var(--success); }
        .dv2-hist-filters { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
        .dv2-hist-list { max-height: 460px; overflow-y: auto; display: flex; flex-direction: column; }
        .dv2-hist-row { display: flex; align-items: center; gap: 10px; padding: 9px 2px; border-bottom: 1px solid var(--border-light); }
        .dv2-hist-row:last-child { border-bottom: none; }
        .dv2-hist-icon { width: 30px; height: 30px; border-radius: 9px; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; flex-shrink: 0; }
        .dv2-hist-main { flex: 1; min-width: 0; }
        .dv2-hist-concept { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dv2-hist-sub { font-size: 10.5px; color: var(--text-muted); }
        .dv2-hist-amt { font-size: 13px; font-weight: 800; white-space: nowrap; }
        .dv2-modal-backdrop { position: fixed; inset: 0; background: rgba(2,6,23,.55); backdrop-filter: blur(3px); display: flex; align-items: center; justify-content: center; z-index: 1200; opacity: 0; pointer-events: none; transition: opacity .2s; padding: 18px; }
        .dv2-modal-backdrop.sub { z-index: 1300; background: rgba(2,6,23,.65); }
        .dv2-modal-backdrop.show { opacity: 1; pointer-events: auto; }
        .dv2-modal { background: var(--bg-card); border: 1px solid var(--border); border-radius: 16px; width: min(480px, 94vw); max-height: 88vh; overflow-y: auto; box-shadow: 0 18px 50px rgba(0,0,0,.25); transform: translateY(10px) scale(.98); transition: transform .2s; }
        .dv2-modal-backdrop.show .dv2-modal { transform: none; }
        .dv2-modal.wide { width: min(660px, 96vw); }
        .dv2-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 16px 18px; border-bottom: 1px solid var(--border); position: sticky; top: 0; background: var(--bg-card); z-index: 1; }
        .dv2-modal-title { font-size: 15px; font-weight: 800; display: flex; align-items: center; gap: 9px; }
        .dv2-modal-close { background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 16px; padding: 4px 6px; border-radius: 8px; }
        .dv2-modal-close:hover { background: var(--border-light); color: var(--text); }
        .dv2-modal-body { padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
        .dv2-modal-foot { padding: 14px 18px; border-top: 1px solid var(--border); display: flex; justify-content: flex-end; gap: 8px; position: sticky; bottom: 0; background: var(--bg-card); }
        .dv2-field label { display: block; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); margin-bottom: 5px; }
        .dv2-field .dv2-input, .dv2-field .dv2-select { width: 100%; }
        .dv2-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .dv2-row3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
        @media (max-width: 520px) { .dv2-row3 { grid-template-columns: 1fr; } }
        .dv2-emoji-picker { display: flex; gap: 6px; flex-wrap: wrap; }
        .dv2-emoji-opt { width: 34px; height: 34px; border-radius: 9px; border: 1.5px solid var(--border); background: var(--bg); cursor: pointer; font-size: 16px; display: inline-flex; align-items: center; justify-content: center; transition: all .12s; overflow: hidden; }
        .dv2-emoji-opt.sel { border-color: var(--primary); background: var(--primary-light); transform: scale(1.06); }
        .dv2-emoji-opt img { width: 22px; height: 22px; object-fit: contain; }
        .dv2-seg { display: inline-flex; background: var(--bg); border: 1px solid var(--border); border-radius: 9px; padding: 3px; gap: 3px; flex-wrap: wrap; }
        .dv2-seg button { border: none; background: transparent; color: var(--text-secondary); font-size: 12px; font-weight: 700; padding: 6px 12px; border-radius: 7px; cursor: pointer; font-family: inherit; }
        .dv2-seg button.sel { background: var(--dv2-accent, var(--primary)); color: #fff; }
        .dv2-mode-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
        .dv2-mode-btn { border: 1.5px solid var(--border); background: var(--bg); color: var(--text-secondary); border-radius: 10px; padding: 9px 10px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; text-align: left; display: flex; align-items: center; gap: 7px; transition: all .15s; }
        .dv2-mode-btn:hover { border-color: var(--primary); color: var(--primary); }
        .dv2-mode-btn.sel { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 13%, var(--bg)); color: var(--primary); }
        .dv2-info-box { padding: 10px 12px; border-radius: 10px; background: var(--bg); border: 1px solid var(--border); font-size: 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
        .dv2-danger-link { color: var(--danger); background: none; border: none; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; margin-right: auto; padding: 8px 4px; }
        .dv2-danger-link:hover { text-decoration: underline; }
        .dv2-empty { text-align: center; color: var(--text-muted); font-size: 12.5px; padding: 18px 8px; border: 1.5px dashed var(--border); border-radius: 12px; }
        .dv2-chip { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; color: var(--text-secondary); background: var(--bg); border: 1px solid var(--border); border-radius: 999px; padding: 3px 10px; }
        .dv2-note-flag { font-size: 10px; color: var(--warning); font-style: italic; }

        /* Tabla compacta de Debts y Modal de Desglose */
        .dv2-debts-filter-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: -6px 0 12px; }
        .dv2-debts-summary-pills { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
        .dv2-debt-sum-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 999px; font-size: 11.5px; font-weight: 700; border: 1px solid var(--border); background: var(--bg-card); font-variant-numeric: tabular-nums; }
        .dv2-debt-sum-pill.pay { border-color: color-mix(in srgb, #ef4444 35%, var(--border)); background: color-mix(in srgb, #ef4444 8%, var(--bg-card)); color: #ef4444; }
        .dv2-debt-sum-pill.receive { border-color: color-mix(in srgb, #0ea5e9 35%, var(--border)); background: color-mix(in srgb, #0ea5e9 8%, var(--bg-card)); color: #0ea5e9; }
        .dv2-debt-table-wrap { background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; overflow-x: auto; box-shadow: var(--shadow-sm); }
        .dv2-debt-table { width: 100%; border-collapse: collapse; font-size: 12.5px; min-width: 650px; }
        .dv2-debt-table th { text-align: left; padding: 10px 12px; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); border-bottom: 1px solid var(--border); background: color-mix(in srgb, var(--bg) 65%, var(--bg-card)); white-space: nowrap; }
        .dv2-debt-table td { padding: 11px 12px; border-bottom: 1px solid var(--border-light); vertical-align: middle; }
        .dv2-debt-table tbody tr { cursor: pointer; transition: background .14s; }
        .dv2-debt-table tbody tr:hover { background: color-mix(in srgb, #ef4444 5%, var(--bg)); }
        .dv2-debt-table tbody tr:last-child td { border-bottom: none; }
        .dv2-debt-concept-cell { display: flex; align-items: center; gap: 10px; min-width: 170px; }
        .dv2-debt-row-icon { width: 34px; height: 34px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; font-size: 17px; background: var(--bg); border: 1px solid var(--border); flex-shrink: 0; }
        .dv2-debt-row-title { font-weight: 800; font-size: 13px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dv2-debt-row-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11px; color: var(--text-muted); margin-top: 2px; }
        .dv2-debt-budget-pill { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; background: color-mix(in srgb, var(--success) 14%, transparent); color: var(--success); }
        .dv2-debt-acc-date { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; }
        .dv2-debt-date-overdue { color: var(--danger); font-weight: 700; }
        .dv2-debt-prog-cell { min-width: 155px; }
        .dv2-debt-prog-bar { height: 8px; border-radius: 999px; background: var(--border-light); overflow: hidden; margin-bottom: 4px; }
        .dv2-debt-prog-fill { height: 100%; border-radius: 999px; transition: width .35s ease; }
        .dv2-debt-prog-txt { font-size: 10.5px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
        .dv2-debt-pending-cell { text-align: right; font-weight: 800; font-size: 13.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .dv2-debt-scoreboard { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        @media (max-width: 560px) { .dv2-debt-scoreboard { grid-template-columns: 1fr; } }
        .dv2-debt-kpi-box { background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
        .dv2-debt-kpi-lbl { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .4px; color: var(--text-muted); margin-bottom: 3px; }
        .dv2-debt-kpi-num { font-size: 16px; font-weight: 800; font-variant-numeric: tabular-nums; }
        .dv2-debt-entry-bar { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 11px 12px; display: flex; flex-direction: column; gap: 8px; }
        .dv2-debt-entry-modes { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
        .dv2-debt-emode-btn { border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 8px; padding: 7px 10px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; transition: all .15s; text-align: center; }
        .dv2-debt-emode-btn.against.sel { border-color: #ef4444; background: color-mix(in srgb, #ef4444 12%, var(--bg-card)); color: #ef4444; }
        .dv2-debt-emode-btn.favor.sel { border-color: #0ea5e9; background: color-mix(in srgb, #0ea5e9 12%, var(--bg-card)); color: #0ea5e9; }
        .dv2-debt-timeline-row { display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--border-light); background: var(--bg); margin-bottom: 6px; cursor: pointer; transition: border-color .15s; }
        .dv2-debt-timeline-row:hover { border-color: var(--primary); background: var(--bg-card); }
        .dv2-debt-tbadge { font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 6px; white-space: nowrap; flex-shrink: 0; }
        .dv2-debt-tbadge.against { background: color-mix(in srgb, #ef4444 14%, transparent); color: #ef4444; }
        .dv2-debt-tbadge.favor { background: color-mix(in srgb, #0ea5e9 14%, transparent); color: #0ea5e9; }

        /* Modal de Cuenta simplificado */
        .dv2-acc-header-card { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 13px 16px; }
        .dv2-acc-top-lbl { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .55px; color: var(--text-muted); margin-bottom: 2px; }
        .dv2-acc-top-bal { font-size: 26px; font-weight: 800; line-height: 1.1; font-variant-numeric: tabular-nums; color: var(--text); }
        .dv2-acc-adj-inline { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
        .dv2-acc-adj-inline input { width: 125px; height: 34px; font-size: 14px; font-weight: 700; text-align: right; font-variant-numeric: tabular-nums; }
        .dv2-acc-simple-form { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
        .dv2-acc-mode-pills { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
        .dv2-acc-mode-pill { border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 9px; padding: 7px 10px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; transition: all .15s; text-align: center; }
        .dv2-acc-mode-pill.out.sel { border-color: #ef4444; background: color-mix(in srgb, #ef4444 12%, var(--bg-card)); color: #ef4444; }
        .dv2-acc-mode-pill.in.sel { border-color: #10b981; background: color-mix(in srgb, #10b981 12%, var(--bg-card)); color: #10b981; }
        .dv2-acc-mode-pill.transfer.sel { border-color: #2563eb; background: color-mix(in srgb, #2563eb 12%, var(--bg-card)); color: #2563eb; }
        .dv2-acc-big-num-row { display: grid; grid-template-columns: 1.25fr 1fr; gap: 8px; align-items: center; }
        .dv2-acc-num-box { position: relative; display: flex; align-items: center; background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 10px; height: 42px; padding: 0 12px; transition: border-color .15s; }
        .dv2-acc-num-box:focus-within { border-color: var(--primary); }
        .dv2-acc-num-box input { border: none; background: transparent; color: var(--text); font-size: 18px; font-weight: 800; width: 100%; outline: none; font-family: inherit; font-variant-numeric: tabular-nums; }
        .dv2-acc-num-box span { font-size: 15px; font-weight: 800; color: var(--text-muted); margin-left: 6px; }
        .dv2-acc-concept-row { display: flex; gap: 8px; align-items: center; }
        .dv2-acc-concept-row .dv2-input, .dv2-acc-concept-row .dv2-select { height: 38px; font-size: 13px; }
        .dv2-acc-mv-head { display: flex; align-items: center; justify-content: space-between; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); margin-bottom: 6px; }
        .dv2-acc-mv-list { max-height: 270px; overflow-y: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
        .dv2-acc-mv-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-bottom: 1px solid var(--border-light); font-size: 12.5px; }
        .dv2-acc-mv-row:last-child { border-bottom: none; }
        .dv2-acc-mv-row:hover { background: var(--bg-card); }
        .dv2-acc-mv-date { font-size: 11px; color: var(--text-muted); min-width: 50px; flex-shrink: 0; }
        .dv2-acc-mv-concept { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; }
        .dv2-acc-mv-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
        .dv2-acc-mv-tag { font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 5px; background: var(--bg-card); border: 1px solid var(--border); color: var(--text-muted); flex-shrink: 0; }
        .dv2-acc-mv-amt { font-size: 13.5px; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; flex-shrink: 0; }
        .dv2-acc-mv-del { background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px 6px; border-radius: 6px; font-size: 11.5px; transition: all .15s; flex-shrink: 0; }
        .dv2-acc-mv-del:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 12%, transparent); }
        .dv2-gl-banner { background: linear-gradient(135deg, color-mix(in srgb, #10b981 14%, var(--bg)), color-mix(in srgb, #0ea5e9 10%, var(--bg))); border: 1px solid color-mix(in srgb, #10b981 35%, var(--border)); border-radius: 12px; padding: 12px; }
        .dv2-gl-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 8px; }
        .dv2-gl-kpi { background: var(--bg-card); border: 1px solid var(--border); border-radius: 9px; padding: 8px 10px; }
        .dv2-gl-kpi span { display: block; font-size: 10px; font-weight: 800; text-transform: uppercase; color: var(--text-muted); }
        .dv2-gl-kpi strong { font-size: 14.5px; font-weight: 800; font-variant-numeric: tabular-nums; }
        .dv2-gl-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 9px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-light); margin-bottom: 5px; font-size: 12px; }
        .dv2-gl-item:last-child { margin-bottom: 0; }
        .dv2-hist-del-x { width: 22px; height: 22px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--text-muted); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; cursor: pointer; flex-shrink: 0; transition: all .15s; padding: 0; }
        .dv2-hist-del-x:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 12%, transparent); border-color: color-mix(in srgb, var(--danger) 30%, transparent); }
        @keyframes dv2Fade { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
    `; }

    /* =========================================================
       HELPERS DE MODALES Y FORMULARIOS
       ========================================================= */
    function f(id, label, controlHtml) {
        return `<div class="dv2-field"><label for="${escapeHtml(id)}">${escapeHtml(label)}</label>${controlHtml}</div>`;
    }

    function inp(id, attrs) {
        const a = attrs || {};
        const attrStr = Object.entries(a)
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => `${k}="${escapeHtml(String(v))}"`)
            .join(' ');
        return `<input class="dv2-input" id="${escapeHtml(id)}" ${attrStr}>`;
    }

    function sel(id, opts, selectedVal) {
        const optionsHtml = (opts || []).map(o =>
            `<option value="${escapeHtml(o.v)}" ${String(o.v) === String(selectedVal) ? 'selected' : ''}>${escapeHtml(o.l)}</option>`
        ).join('');
        return `<select class="dv2-select" id="${escapeHtml(id)}">${optionsHtml}</select>`;
    }

    const EMOJI_PRESETS = [
        '👛', '🏦', '💳', '💰', '🎯', '✈️', '🏠', '💡', '🛒', '🚗',
        '🏥', '🎓', '🎁', '🍽️', '💪', '📱', '🔄', '🛋️', '🐾', '🎉'
    ];

    function emojiPicker(id, currentVal) {
        const cur = String(currentVal || '👛').trim();
        const isUrl = /^(https?:|data:|\/)/.test(cur);
        return `
        <div id="${escapeHtml(id)}" data-selected="${escapeHtml(cur)}">
            <div class="dv2-emoji-picker" style="margin-bottom:6px;">
                ${EMOJI_PRESETS.map(em => `
                    <button type="button" class="dv2-emoji-opt ${!isUrl && cur === em ? 'sel' : ''}" data-ep-val="${escapeHtml(em)}">${em}</button>
                `).join('')}
            </div>
            <input type="text" class="dv2-input" data-ep-custom value="${escapeHtml(cur)}" placeholder="O pega un emoji / URL de icono...">
        </div>`;
    }

    function bindEmojiPicker(root, id) {
        const box = root ? root.querySelector(`#${id}`) : null;
        if (!box) return;
        const customInp = box.querySelector('[data-ep-custom]');
        box.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-ep-val]');
            if (!btn) return;
            const val = btn.dataset.epVal;
            box.dataset.selected = val;
            if (customInp) customInp.value = val;
            box.querySelectorAll('.dv2-emoji-opt').forEach(b => b.classList.toggle('sel', b === btn));
        });
        if (customInp) {
            customInp.addEventListener('input', () => {
                const v = customInp.value.trim();
                box.dataset.selected = v;
                box.querySelectorAll('.dv2-emoji-opt').forEach(b => b.classList.toggle('sel', b.dataset.epVal === v));
            });
        }
    }

    function pickedEmoji(root, id) {
        const box = root ? root.querySelector(`#${id}`) : null;
        if (!box) return '👛';
        const customInp = box.querySelector('[data-ep-custom]');
        return (customInp && customInp.value.trim()) || box.dataset.selected || '👛';
    }

    function openModal(titleHtml, accentColor, bodyHtml, footHtml) {
        let root = containerEl ? containerEl.querySelector('#dv2ModalRoot') : document.getElementById('dv2ModalRoot');
        if (!root) {
            root = document.createElement('div');
            root.className = 'dv2-modal-backdrop';
            root.id = 'dv2ModalRoot';
            document.body.appendChild(root);
        }
        root.innerHTML = `
            <div class="dv2-modal" style="--dv2-accent:${accentColor || 'var(--primary)'}">
                <div class="dv2-modal-head">
                    <div class="dv2-modal-title">${titleHtml}</div>
                    <button type="button" class="dv2-modal-close" data-close-modal><i class="fas fa-times"></i></button>
                </div>
                <div class="dv2-modal-body">${bodyHtml}</div>
                ${footHtml ? `<div class="dv2-modal-foot">${footHtml}</div>` : ''}
            </div>`;
        requestAnimationFrame(() => root.classList.add('show'));
        root.onclick = (e) => {
            if (e.target === root || e.target.closest('[data-close-modal]')) closeModal();
        };
        return root.querySelector('.dv2-modal-body');
    }

    function closeModal() {
        closeSubModal();
        const root = containerEl ? containerEl.querySelector('#dv2ModalRoot') : document.getElementById('dv2ModalRoot');
        if (root) {
            root.classList.remove('show');
            setTimeout(() => { if (!root.classList.contains('show')) root.innerHTML = ''; }, 180);
        }
    }

    function openSubModal(titleHtml, bodyHtml, footHtml) {
        let root = containerEl ? containerEl.querySelector('#dv2SubModalRoot') : document.getElementById('dv2SubModalRoot');
        if (!root) {
            root = document.createElement('div');
            root.className = 'dv2-modal-backdrop sub';
            root.id = 'dv2SubModalRoot';
            document.body.appendChild(root);
        }
        root.innerHTML = `
            <div class="dv2-modal">
                <div class="dv2-modal-head">
                    <div class="dv2-modal-title">${titleHtml}</div>
                    <button type="button" class="dv2-modal-close" data-close-submodal><i class="fas fa-times"></i></button>
                </div>
                <div class="dv2-modal-body">${bodyHtml}</div>
                ${footHtml ? `<div class="dv2-modal-foot">${footHtml}</div>` : ''}
            </div>`;
        requestAnimationFrame(() => root.classList.add('show'));
        root.onclick = (e) => {
            if (e.target === root || e.target.closest('[data-close-submodal]')) closeSubModal();
        };
        return root.querySelector('.dv2-modal-body');
    }

    function closeSubModal() {
        const root = containerEl ? containerEl.querySelector('#dv2SubModalRoot') : document.getElementById('dv2SubModalRoot');
        if (root) {
            root.classList.remove('show');
            setTimeout(() => { if (!root.classList.contains('show')) root.innerHTML = ''; }, 180);
        }
    }

    function confirmDelete(message, onConfirm) {
        const body = openSubModal(
            `<span class="dv2-badge" style="background:var(--danger)"><i class="fas fa-triangle-exclamation"></i></span> Confirmar eliminación`,
            `<div style="font-size:13.5px;line-height:1.5;color:var(--text);">${escapeHtml(message)}</div>`,
            `<button type="button" class="btn btn-secondary" id="dv2ConfirmNo">Cancelar</button>
             <button type="button" class="btn" id="dv2ConfirmYes" style="background:var(--danger);color:#fff;border-color:var(--danger);"><i class="fas fa-trash-can"></i> Eliminar</button>`
        );
        body.parentElement.querySelector('#dv2ConfirmNo').onclick = closeSubModal;
        body.parentElement.querySelector('#dv2ConfirmYes').onclick = () => {
            closeSubModal();
            if (typeof onConfirm === 'function') onConfirm();
        };
    }

    /* =========================================================
       MOTOR DE MOVIMIENTOS, NÓMINAS Y REPARTO DE PRESUPUESTO
       ========================================================= */
    function registerMovement(opts) {
        if (!opts) return null;
        const rawAmt = round2(Number(opts.amount) || 0);
        if (Math.abs(rawAmt) < 0.005) return null;

        const mvType = opts.type || (rawAmt >= 0 ? 'in' : 'out');
        const date = String(opts.date || todayISO()).slice(0, 10);
        const accounts = getAccounts();
        const acc = opts.accountId ? accounts.find(a => a.id === opts.accountId) : null;
        const noBankImpact = !!(opts.link && opts.link.noBankImpact);

        if (acc && !noBankImpact && mvType !== 'allocation') {
            acc.balance = round2(Number(acc.balance || 0) + rawAmt);
        }

        const mv = {
            id: uid('mv'),
            date,
            ...(opts.budgetMonth ? { budgetMonth: String(opts.budgetMonth) } : {}),
            concept: String(opts.concept || (rawAmt >= 0 ? 'Ingreso' : 'Gasto')).trim(),
            amount: rawAmt,
            type: mvType,
            accountId: acc ? acc.id : (opts.accountId || null),
            module: opts.module || 'Cuentas',
            category: opts.category || '',
            subcategory: opts.subcategory || '',
            link: opts.link || null
        };

        data.movements.unshift(mv);
        saveData(opts.reason || 'movement-registered');
        if (containerEl && containerEl.isConnected) renderAll();
        return mv;
    }

    function deleteMovementById(mvId) {
        const idx = data.movements.findIndex(m => m.id === mvId);
        if (idx < 0) return false;
        const mv = data.movements[idx];
        const accounts = getAccounts();
        const link = mv.link || {};
        const noBankImpact = !!link.noBankImpact;

        if (String(mv.type || '').startsWith('transfer') && link.id) {
            const pairId = link.id;
            const related = data.movements.filter(m => m.link && m.link.kind === 'transfer' && m.link.id === pairId);
            related.forEach(rm => {
                if (rm.accountId) {
                    const acc = accounts.find(a => a.id === rm.accountId);
                    if (acc) acc.balance = round2(Number(acc.balance || 0) - Number(rm.amount || 0));
                }
            });
            data.movements = data.movements.filter(m => !(m.link && m.link.kind === 'transfer' && m.link.id === pairId));
            saveData('transfer-deleted');
            if (containerEl && containerEl.isConnected) renderAll();
            return true;
        }

        if (mv.accountId && !noBankImpact && mv.type !== 'allocation') {
            const acc = accounts.find(a => a.id === mv.accountId);
            if (acc) acc.balance = round2(Number(acc.balance || 0) - Number(mv.amount || 0));
        }

        /* Sincronizar eliminación con Wallets */
        if ((link.kind === 'wallet' || (link.kind === 'allocation' && link.targetKind === 'wallet')) && link.id) {
            const w = data.wallets.find(x => x.id === link.id);
            if (w && Array.isArray(w.movements)) {
                if (link.wmId) {
                    w.movements = w.movements.filter(wm => wm.id !== link.wmId);
                } else {
                    const targetAmt = round2(Math.abs(Number(mv.amount) || 0));
                    const matchIdx = w.movements.findIndex(wm =>
                        wm.date === mv.date && round2(Number(wm.amount) || 0) === targetAmt &&
                        (!mv.subcategory || wm.subcategory === mv.subcategory)
                    );
                    if (matchIdx >= 0) w.movements.splice(matchIdx, 1);
                }
            }
        }

        /* Sincronizar eliminación con Saving Goals / Fondos */
        if ((link.kind === 'goal' || link.kind === 'trip-savings' || (link.kind === 'allocation' && link.targetKind === 'goal')) && link.id) {
            const g = data.goals.find(x => x.id === link.id);
            if (g && Array.isArray(g.contributions)) {
                const cIdx = g.contributions.findIndex(c => (link.gcId && c.id === link.gcId) || c.movementId === mv.id);
                if (cIdx >= 0) {
                    const removed = g.contributions.splice(cIdx, 1)[0];
                    g.saved = round2(Math.max(0, Number(g.saved || 0) - Number(removed.amount || 0)));
                } else {
                    const absAmt = round2(Math.abs(Number(mv.amount) || 0));
                    g.saved = round2(Math.max(0, Number(g.saved || 0) - absAmt));
                }
            }
        }

        /* Sincronizar eliminación con Préstamos (Loans) */
        if (link.kind === 'loan' && link.id) {
            const l = data.loans.find(x => x.id === link.id);
            if (l) {
                if (Array.isArray(l.payments)) {
                    const pIdx = l.payments.findIndex(p => (link.lpId && p.id === link.lpId) || p.movementId === mv.id);
                    if (pIdx >= 0) l.payments.splice(pIdx, 1);
                }
                if (Number(l.paidCount || 0) > 0) {
                    l.paidCount = Math.max(0, Number(l.paidCount || 0) - 1);
                    if (l.nextDate) l.nextDate = addMonths(l.nextDate, -1);
                }
            }
        }

        /* Sincronizar eliminación con Deudas (Debts) */
        if (link.kind === 'debt' && link.id) {
            const d = data.debts.find(x => x.id === link.id);
            if (d) {
                ensureDebtEntries(d);
                const eIdx = (d.entries || []).findIndex(e => (link.entryId && e.id === link.entryId) || e.movementId === mv.id);
                if (eIdx >= 0) {
                    d.entries.splice(eIdx, 1);
                    recalcDebtTotals(d);
                }
            }
        }

        /* Sincronizar eliminación con Pagos Recurrentes (Recurring) */
        if (link.kind === 'recurring' && link.id) {
            const r = data.recurring.find(x => x.id === link.id);
            if (r && Array.isArray(r.history)) {
                const hIdx = r.history.findIndex(h => (link.rhId && h.id === link.rhId) || h.movementId === mv.id);
                if (hIdx >= 0) r.history.splice(hIdx, 1);
            }
        }

        /* Sincronizar eliminación con Check-in de Nómina (Nena / Bombón) */
        if (link.kind === 'salary-checkin' && link.month && link.holder) {
            const mkData = data.incomeCheckins && data.incomeCheckins[link.month];
            if (mkData && mkData[link.holder]) {
                mkData[link.holder] = null;
                if (!mkData.nena || !mkData.bombon) {
                    mkData.distributed = false;
                }
            }
        }

        data.movements.splice(idx, 1);
        saveData('movement-deleted');
        if (containerEl && containerEl.isConnected) renderAll();
        return true;
    }

    function addWalletMovement(walletId, amount, type, concept, date, subcategory, opts) {
        const w = data.wallets.find(x => x.id === walletId);
        const amt = round2(Math.abs(Number(amount) || 0));
        if (!w || amt <= 0) return false;

        opts = opts || {};
        const movDate = String(date || todayISO()).slice(0, 10);
        const mk = movDate.slice(0, 7);
        const movType = type === 'in' ? 'in' : 'out';
        const subName = String(subcategory || '').trim();
        const subs = Array.isArray(w.subcategories) ? w.subcategories : [];
        const activeSubs = subs.filter(sc => sc.includeInBudget !== false && subWalletBudget(sc, mk) > 0);
        const acc = resolveAccount(w);
        const sourceAccId = opts.sourceAccountId || (acc ? acc.id : null);
        const affectBank = !!opts.affectBank;
        const accounts = getAccounts();

        w.movements = w.movements || [];

        /* Si es entrada sin subcategoría y no se pide explícitamente general, reparte entre subcategorías presupuestadas */
        if (movType === 'in' && !subName && !opts.allowGeneral && activeSubs.length > 0) {
            const totalSubBud = round2(activeSubs.reduce((s, sc) => s + subWalletBudget(sc, mk), 0));
            if (totalSubBud > 0) {
                let assigned = 0;
                activeSubs.forEach((sc, idx) => {
                    const isLast = idx === activeSubs.length - 1;
                    const share = isLast
                        ? round2(amt - assigned)
                        : round2(amt * (subWalletBudget(sc, mk) / totalSubBud));
                    assigned = round2(assigned + share);
                    if (share > 0) {
                        const wmId = uid('wm');
                        const subConcept = concept || `Asignación · ${sc.name}`;
                        const subAcc = resolveSubAccount(w, sc);
                        const effAccId = opts.sourceAccountId || (subAcc ? subAcc.id : sourceAccId);
                        if (affectBank && effAccId) {
                            const targetAcc = accounts.find(a => a.id === effAccId);
                            if (targetAcc) targetAcc.balance = round2(Number(targetAcc.balance || 0) + share);
                        }
                        w.movements.push({
                            id: wmId,
                            date: movDate,
                            concept: subConcept,
                            amount: share,
                            type: 'in',
                            subcategory: sc.name
                        });
                        data.movements.unshift({
                            id: uid('mv'),
                            date: movDate,
                            concept: `${w.name} · ${sc.name}: ${subConcept}`,
                            amount: share,
                            type: affectBank ? 'in' : 'allocation',
                            accountId: effAccId,
                            module: 'Wallets',
                            category: w.name,
                            subcategory: sc.name,
                            link: {
                                kind: 'wallet',
                                id: w.id,
                                wmId,
                                noBankImpact: !affectBank,
                                note: affectBank ? 'Recarga monedero' : 'Asignación presupuesto'
                            }
                        });
                    }
                });
                saveData('wallet-subcats-allocated');
                if (containerEl && containerEl.isConnected) renderAll();
                return true;
            }
        }

        const wmId = uid('wm');
        const subObj = subName ? subs.find(s => s.name === subName) : null;
        const subAcc = subObj ? resolveSubAccount(w, subObj) : null;
        const effAccId = opts.sourceAccountId || (subAcc ? subAcc.id : sourceAccId);
        const signed = movType === 'out' ? -amt : amt;

        if (affectBank && effAccId) {
            const targetAcc = accounts.find(a => a.id === effAccId);
            if (targetAcc) targetAcc.balance = round2(Number(targetAcc.balance || 0) + signed);
        }

        const finalConcept = concept || (movType === 'in' ? `Recarga ${w.name}` : `Gasto ${w.name}`);
        w.movements.push({
            id: wmId,
            date: movDate,
            concept: finalConcept,
            amount: amt,
            type: movType,
            subcategory: subName
        });

        data.movements.unshift({
            id: uid('mv'),
            date: movDate,
            concept: `${w.name}${subName ? ' · ' + subName : ''}: ${finalConcept}`,
            amount: signed,
            type: movType === 'out' ? 'out' : (affectBank ? 'in' : 'allocation'),
            accountId: effAccId,
            module: 'Wallets',
            category: w.name,
            subcategory: subName,
            link: {
                kind: 'wallet',
                id: w.id,
                wmId,
                noBankImpact: !affectBank,
                note: movType === 'in' ? (affectBank ? 'Recarga monedero' : 'Asignación monedero') : 'Gasto monedero'
            }
        });

        saveData('wallet-movement-added');
        if (containerEl && containerEl.isConnected) renderAll();
        return true;
    }

    /* =========================================================
       CONTROL DE NÓMINAS (NENA Y BOMBÓN) Y REPARTO COMPLETO (100 %)
       ========================================================= */
    function resolveSalaryHolders(accIndex) {
        const idx = accIndex || buildAccountIndex();
        const accounts = idx.list;
        const personalAccounts = accounts.filter(a => !isCommonAccount(a));

        let nenaAcc = (data.settings.nenaAccountId && idx.byId.get(data.settings.nenaAccountId))
            || accounts.find(a => a.holder === 'nena' || /nena/i.test(String(a.name || '')))
            || personalAccounts[0]
            || null;

        let bombonAcc = (data.settings.bombonAccountId && idx.byId.get(data.settings.bombonAccountId))
            || accounts.find(a => a.holder === 'bombon' || /bomb[oó]n/i.test(String(a.name || '')))
            || personalAccounts.find(a => !nenaAcc || a.id !== nenaAcc.id)
            || null;

        return { nena: nenaAcc, bombon: bombonAcc };
    }

    function detectSalaryHolder(opts, targetAcc) {
        if (opts && (opts.skipSalaryCheckin || opts.holder === 'common' || (opts.link && opts.link.kind === 'shared-budget-account'))) {
            return null;
        }
        if (targetAcc && isCommonAccount(targetAcc)) {
            return null;
        }

        const rawHint = [
            opts && opts.holder,
            opts && opts.person,
            opts && opts.owner,
            opts && opts.concept,
            targetAcc && targetAcc.holder,
            targetAcc && targetAcc.name
        ].filter(Boolean).join(' ').toLowerCase();

        if (/nena/.test(rawHint)) return 'nena';
        if (/bomb[oó]n/.test(rawHint)) return 'bombon';

        const holders = resolveSalaryHolders();
        if (targetAcc && holders.nena && targetAcc.id === holders.nena.id) return 'nena';
        if (targetAcc && holders.bombon && targetAcc.id === holders.bombon.id) return 'bombon';
        return null;
    }

    function getMonthSalaryCheckin(mk) {
        const targetMk = mk || currentMonthKey();
        if (!data.incomeCheckins || typeof data.incomeCheckins !== 'object') data.incomeCheckins = {};
        if (!data.incomeCheckins[targetMk] || typeof data.incomeCheckins[targetMk] !== 'object') {
            data.incomeCheckins[targetMk] = { nena: null, bombon: null, distributed: false, distributedAt: '', distributedTotal: 0 };
        }
        const entry = data.incomeCheckins[targetMk];
        if (!('nena' in entry)) entry.nena = null;
        if (!('bombon' in entry)) entry.bombon = null;
        if (typeof entry.distributed !== 'boolean') entry.distributed = false;
        if (typeof entry.distributedTotal !== 'number') entry.distributedTotal = 0;

        /* Compatibilidad con posibles entradas heredadas indexadas por accountId */
        const holders = resolveSalaryHolders();
        if (!entry.nena && holders.nena && entry[holders.nena.id] && typeof entry[holders.nena.id] === 'object') {
            entry.nena = { ...entry[holders.nena.id], accountId: holders.nena.id };
        }
        if (!entry.bombon && holders.bombon && entry[holders.bombon.id] && typeof entry[holders.bombon.id] === 'object') {
            entry.bombon = { ...entry[holders.bombon.id], accountId: holders.bombon.id };
        }
        return entry;
    }

    function getGoalMonthBudget(g, mk) {
        const targetMk = mk || currentMonthKey();
        if (!g || !g.includeInBudget) return 0;
        if (g.target != null && Number(g.target) > 0 && Number(g.saved || 0) >= Number(g.target)) return 0;
        if (Array.isArray(g.plannedSplits) && g.plannedSplits.length > 0) {
            return round2(getEffectiveAmount(g, targetMk));
        }
        return round2(getEffectiveAmount(g, targetMk) || Number(g.budgetAmount || g.contribution || 0));
    }

    function getFullMonthlyBudgetTotal(mk) {
        const targetMk = mk || currentMonthKey();
        let total = 0;
        (data.wallets || []).filter(w => w.includeInBudget).forEach(w => {
            total = round2(total + walletBudgetAmount(w, targetMk));
        });
        (data.goals || []).filter(g => g.includeInBudget).forEach(g => {
            total = round2(total + getGoalMonthBudget(g, targetMk));
        });
        return total;
    }

    /* Reparto completo del presupuesto mensual (100 % sin porcentajes) a cada Wallet y Saving presupuestado */
    function distributeBudgetFullMonth(opts) {
        opts = opts || {};
        const date = String(opts.date || todayISO()).slice(0, 10);
        const mk = opts.month || opts.budgetMonth || date.slice(0, 7);
        const note = opts.note || `Reparto presupuesto común ${fmtMonth(mk)}`;
        const accIndex = buildAccountIndex();

        const targets = [];

        /* 1. Todos los Wallets (y sus Subwallets) incluidos en presupuesto -> 100 % de su presupuesto mensual */
        (data.wallets || []).filter(w => w.includeInBudget).forEach(w => {
            const subs = w.subcategories || [];
            if (subs.length > 0) {
                subs.filter(sc => sc.includeInBudget !== false).forEach(sc => {
                    const bud = subWalletBudget(sc, mk);
                    const already = round2((w.movements || [])
                        .filter(m => m.type === 'in' && (m.budgetMonth ? m.budgetMonth === mk : String(m.date || '').startsWith(mk)) && movementMatchesSubcat(m, sc))
                        .reduce((s, m) => s + Number(m.amount || 0), 0));
                    const pending = round2(Math.max(0, bud - already));
                    if (pending > 0.005) {
                        const subAcc = resolveSubAccount(w, sc, accIndex);
                        targets.push({
                            kind: 'wallet-sub',
                            wallet: w,
                            sub: sc,
                            name: `${w.name} · ${sc.name}`,
                            pending,
                            accountId: subAcc ? subAcc.id : null
                        });
                    }
                });
            } else {
                const bud = walletBudgetAmount(w, mk);
                const already = round2((w.movements || [])
                    .filter(m => m.type === 'in' && (m.budgetMonth ? m.budgetMonth === mk : String(m.date || '').startsWith(mk)))
                    .reduce((s, m) => s + Number(m.amount || 0), 0));
                const pending = round2(Math.max(0, bud - already));
                if (pending > 0.005) {
                    const wAcc = resolveAccount(w, accIndex);
                    targets.push({
                        kind: 'wallet',
                        wallet: w,
                        name: w.name,
                        pending,
                        accountId: wAcc ? wAcc.id : null
                    });
                }
            }
        });

        /* 2. Todos los Savings / Objetivos incluidos en presupuesto -> 100 % de su presupuesto mensual */
        (data.goals || []).filter(g => g.includeInBudget).forEach(g => {
            const bud = getGoalMonthBudget(g, mk);
            if (bud <= 0.005) return;
            const already = round2((g.contributions || [])
                .filter(c => c.budgetMonth ? c.budgetMonth === mk : String(c.date || '').startsWith(mk))
                .reduce((s, c) => s + Number(c.amount || 0), 0));
            const pending = round2(Math.max(0, bud - already));
            if (pending > 0.005) {
                const gAcc = resolveAccount(g, accIndex);
                targets.push({
                    kind: 'goal',
                    goal: g,
                    name: g.name,
                    pending,
                    accountId: gAcc ? gAcc.id : null
                });
            }
        });

        const totalPending = round2(targets.reduce((s, t) => s + t.pending, 0));
        if (totalPending <= 0.005) {
            return { distributedTotal: 0, allocations: [] };
        }

        let allocatedSum = 0;
        const allocations = [];

        targets.forEach(t => {
            const share = t.pending;
            allocatedSum = round2(allocatedSum + share);

            if (t.kind === 'wallet-sub') {
                const wmId = uid('wm');
                t.wallet.movements = t.wallet.movements || [];
                t.wallet.movements.push({
                    id: wmId,
                    date,
                    budgetMonth: mk,
                    concept: `${note} (${fmtMonth(mk)})`,
                    amount: share,
                    type: 'in',
                    subcategory: t.sub.name
                });
                data.movements.unshift({
                    id: uid('mv'),
                    date,
                    budgetMonth: mk,
                    concept: `${t.name}: ${note}`,
                    amount: share,
                    type: 'allocation',
                    accountId: t.accountId,
                    module: 'Wallets',
                    category: t.wallet.name,
                    subcategory: t.sub.name,
                    link: { kind: 'allocation', targetKind: 'wallet', id: t.wallet.id, wmId, budgetMonth: mk, noBankImpact: true, note }
                });
            } else if (t.kind === 'wallet') {
                const wmId = uid('wm');
                t.wallet.movements = t.wallet.movements || [];
                t.wallet.movements.push({
                    id: wmId,
                    date,
                    budgetMonth: mk,
                    concept: `${note} (${fmtMonth(mk)})`,
                    amount: share,
                    type: 'in',
                    subcategory: ''
                });
                data.movements.unshift({
                    id: uid('mv'),
                    date,
                    budgetMonth: mk,
                    concept: `${t.name}: ${note}`,
                    amount: share,
                    type: 'allocation',
                    accountId: t.accountId,
                    module: 'Wallets',
                    category: t.wallet.name,
                    subcategory: '',
                    link: { kind: 'allocation', targetKind: 'wallet', id: t.wallet.id, wmId, budgetMonth: mk, noBankImpact: true, note }
                });
            } else if (t.kind === 'goal') {
                const gcId = uid('gc');
                const mvId = uid('mv');
                t.goal.contributions = t.goal.contributions || [];
                t.goal.contributions.push({
                    id: gcId,
                    date,
                    budgetMonth: mk,
                    amount: share,
                    note: `${note} (${fmtMonth(mk)})`,
                    movementId: mvId
                });
                t.goal.saved = round2(Number(t.goal.saved || 0) + share);
                data.movements.unshift({
                    id: mvId,
                    date,
                    budgetMonth: mk,
                    concept: `${t.name}: ${note}`,
                    amount: share,
                    type: 'allocation',
                    accountId: t.accountId,
                    module: 'Objetivos',
                    category: t.goal.name,
                    subcategory: '',
                    link: { kind: 'allocation', targetKind: 'goal', id: t.goal.id, gcId, budgetMonth: mk, noBankImpact: true, note }
                });
            }

            allocations.push({ name: t.name, amount: share, accountId: t.accountId });
        });

        const checkin = getMonthSalaryCheckin(mk);
        checkin.distributed = true;
        checkin.distributedAt = date;
        checkin.distributedTotal = round2((checkin.distributedTotal || 0) + allocatedSum);

        saveData('budget-distributed');
        if (containerEl && containerEl.isConnected) renderAll();
        return { distributedTotal: round2(allocatedSum), allocations };
    }

    function revertBudgetMonthDistribution(mk) {
        const targetMk = mk || currentMonthKey();
        const accounts = getAccounts();
        const budgetAccLinkPrefix = `budget-acc-${targetMk}-`;
        const budgetConceptPrefix = `Presupuesto común ${fmtMonth(targetMk)} · `;
        const distNoteLabel = `Reparto presupuesto común ${fmtMonth(targetMk)}`;
        const legacyDistNoteLabel = `Presupuesto completo · Nena y Bombón`;

        let revertedCount = 0;

        data.movements = (data.movements || []).filter(m => {
            if (!m) return false;
            const link = m.link || {};
            const concept = String(m.concept || '');

            const isSharedBudgetAcc =
                (link.kind === 'shared-budget-account' && (link.budgetMonth === targetMk || String(link.id || '').startsWith(budgetAccLinkPrefix)))
                || concept.startsWith(budgetConceptPrefix);

            if (isSharedBudgetAcc) {
                if (m.accountId && !link.noBankImpact) {
                    const acc = accounts.find(a => a.id === m.accountId);
                    if (acc) acc.balance = round2(Number(acc.balance || 0) - Number(m.amount || 0));
                }
                revertedCount++;
                return false;
            }

            const isMonthAllocation = link.kind === 'allocation' && (
                link.budgetMonth === targetMk
                || m.budgetMonth === targetMk
                || ((link.note === distNoteLabel || link.note === legacyDistNoteLabel) && String(m.date || '').startsWith(targetMk))
            );

            if (isMonthAllocation) {
                if (link.targetKind === 'wallet' && link.id) {
                    const w = data.wallets.find(x => x.id === link.id);
                    if (w && Array.isArray(w.movements)) {
                        w.movements = w.movements.filter(wm => wm.id !== link.wmId);
                    }
                } else if (link.targetKind === 'goal' && link.id) {
                    const g = data.goals.find(x => x.id === link.id);
                    if (g && Array.isArray(g.contributions)) {
                        const cIdx = g.contributions.findIndex(c => (link.gcId && c.id === link.gcId) || c.movementId === m.id);
                        if (cIdx >= 0) {
                            const removed = g.contributions.splice(cIdx, 1)[0];
                            g.saved = round2(Math.max(0, Number(g.saved || 0) - Number(removed.amount || 0)));
                        }
                    }
                }
                revertedCount++;
                return false;
            }

            return true;
        });

        /* Limpieza residual en Wallets y Goals por si quedara algún movimiento del reparto sin enlace */
        (data.wallets || []).forEach(w => {
            if (!Array.isArray(w.movements)) return;
            w.movements = w.movements.filter(wm => !(
                wm.type === 'in'
                && (wm.budgetMonth === targetMk || String(wm.date || '').startsWith(targetMk))
                && (String(wm.concept || '').startsWith(distNoteLabel) || String(wm.concept || '').startsWith(legacyDistNoteLabel))
            ));
        });

        (data.goals || []).forEach(g => {
            if (!Array.isArray(g.contributions)) return;
            let removedAmt = 0;
            g.contributions = g.contributions.filter(c => {
                const match = (c.budgetMonth === targetMk || String(c.date || '').startsWith(targetMk))
                    && (String(c.note || '').startsWith(distNoteLabel) || String(c.note || '').startsWith(legacyDistNoteLabel));
                if (match) removedAmt = round2(removedAmt + Number(c.amount || 0));
                return !match;
            });
            if (removedAmt > 0) {
                g.saved = round2(Math.max(0, Number(g.saved || 0) - removedAmt));
            }
        });

        if (data.incomeCheckins && data.incomeCheckins[targetMk]) {
            data.incomeCheckins[targetMk].distributed = false;
            data.incomeCheckins[targetMk].distributedAt = '';
            data.incomeCheckins[targetMk].distributedTotal = 0;
        }

        saveData('budget-reverted');
        if (containerEl && containerEl.isConnected) renderAll();
        return { revertedCount };
    }

    /** Punto de entrada único para cuando Ingresos Personales termina de registrar
     *  los ingresos en las cuentas comunes del mes y avisa para repartir el 100 %
     *  del presupuesto en Wallets, Subwallets y Saving Goals (idempotente). */
    function notifyBudgetTransfer(payload) {
        const opts = (payload && typeof payload === 'object') ? payload : {};
        const date = String(opts.date || todayISO()).slice(0, 10);
        const mk = opts.budgetMonth || opts.month || date.slice(0, 7);
        const note = opts.note || `Reparto presupuesto común ${fmtMonth(mk)}`;

        /* Recarga por si hubo cambios recientes desde otro módulo */
        data = loadData();

        const res = distributeBudgetFullMonth({
            date,
            month: mk,
            budgetMonth: mk,
            note
        });

        if (res && res.distributedTotal > 0 && !opts.silent) {
            toast(`Presupuesto ${fmtMonth(mk)} repartido: ${fmtMoney(res.distributedTotal)} en Wallets y Objetivos`, 'success');
        }

        if (containerEl && containerEl.isConnected) {
            renderAll();
        }
        return res;
    }

    function registerIncomeMovement(opts) {
        if (!opts) return null;
        const amt = round2(Math.abs(Number(opts.amount) || 0));
        if (amt <= 0) return null;

        const date = String(opts.date || todayISO()).slice(0, 10);
        const mk = opts.budgetMonth || opts.month || date.slice(0, 7);
        const accounts = getAccounts();
        const explicitAcc = opts.accountId ? accounts.find(a => a.id === opts.accountId) : null;
        const skipCheckin = Boolean(
            opts.skipSalaryCheckin
            || opts.holder === 'common'
            || (opts.link && opts.link.kind === 'shared-budget-account')
        );
        const holder = skipCheckin ? null : detectSalaryHolder(opts, explicitAcc);
        const holders = resolveSalaryHolders();

        let targetAcc = explicitAcc;
        if (!targetAcc && holder && holders[holder]) {
            targetAcc = holders[holder];
        }
        if (!targetAcc) {
            targetAcc = accounts[0] || null;
        }

        const concept = String(opts.concept || (holder === 'nena' ? 'Nómina Nena' : holder === 'bombon' ? 'Nómina Bombón' : 'Ingreso')).trim();

        const mv = registerMovement({
            date,
            budgetMonth: mk,
            concept,
            amount: amt,
            type: 'in',
            accountId: targetAcc ? targetAcc.id : null,
            module: opts.module || 'Ingresos',
            category: opts.category || 'Ingreso',
            subcategory: opts.subcategory || '',
            link: opts.link || (holder
                ? { kind: 'salary-checkin', holder, month: mk }
                : { kind: 'income', id: uid('inc') }),
            reason: 'income-registered'
        });

        let plan = null;
        const checkin = getMonthSalaryCheckin(mk);

        if (!skipCheckin && (holder === 'nena' || holder === 'bombon')) {
            if (targetAcc) {
                if (holder === 'nena') data.settings.nenaAccountId = targetAcc.id;
                if (holder === 'bombon') data.settings.bombonAccountId = targetAcc.id;
            }
            checkin[holder] = {
                date,
                amount: amt,
                accountId: targetAcc ? targetAcc.id : null,
                concept,
                movementId: mv ? mv.id : null
            };
            if (targetAcc) {
                checkin[targetAcc.id] = { date, amount: amt, concept };
            }

            /* SOLO cuando ambos (Nena Y Bombón) hayan cobrado y confirmado, pasa el presupuesto completo */
            if (checkin.nena && checkin.bombon && !checkin.distributed && !opts.noAutoDistribute) {
                plan = distributeBudgetFullMonth({
                    date,
                    month: mk,
                    note: `Reparto presupuesto común ${fmtMonth(mk)}`
                });
            }
        } else if (opts.forceDistribute || (opts.distributeBudget && !opts.deferDistribution)) {
            plan = distributeBudgetFullMonth({
                date,
                month: mk,
                budgetMonth: mk,
                note: opts.distributeNote || `Reparto presupuesto común ${fmtMonth(mk)}`
            });
        }

        saveData('income-processed');
        if (containerEl && containerEl.isConnected) renderAll();
        return { movement: mv, plan, checkin };
    }

    function distributeExtraIncome(payload) {
        const opts = (payload && typeof payload === 'object') ? payload : {};
        const mk = opts.month || String(opts.date || todayISO()).slice(0, 7);
        const checkin = getMonthSalaryCheckin(mk);
        if (!opts.force && (!checkin.nena || !checkin.bombon)) {
            toast('Aún falta que cobren tanto Nena como Bombón para pasar el presupuesto completo', 'warning');
            return { distributedTotal: 0, allocations: [] };
        }
        const res = distributeBudgetFullMonth(opts);
        if (containerEl && containerEl.isConnected) renderAll();
        return res;
    }

    function payLoanInstallment(loanId) {
        const l = data.loans.find(x => x.id === loanId);
        if (!l) return false;
        const totalInst = Math.max(1, Number(l.installments || 1));
        const curPaid = Number(l.paidCount || 0);
        if (curPaid >= totalInst) return false;

        const nextN = curPaid + 1;
        const amt = round2(Number(l.installmentAmount) || 0);
        const date = todayISO();
        const acc = resolveAccount(l);
        const lpId = uid('lp');

        const mv = registerMovement({
            date,
            concept: `Cuota #${nextN} · ${l.name}`,
            amount: -amt,
            type: 'out',
            accountId: acc ? acc.id : null,
            module: 'Préstamos',
            category: l.name,
            link: { kind: 'loan', id: l.id, lpId },
            reason: 'loan-paid'
        });

        l.payments = l.payments || [];
        l.payments.push({
            id: lpId,
            date,
            amount: amt,
            n: nextN,
            note: `Cuota #${nextN}`,
            movementId: mv ? mv.id : null
        });
        l.paidCount = nextN;
        if (nextN >= totalInst) {
            l.nextDate = null;
        } else if (l.nextDate) {
            l.nextDate = addMonths(l.nextDate, 1);
        }

        saveData('loan-paid');
        if (containerEl && containerEl.isConnected) renderAll();
        toast(`Cuota #${nextN} de ${l.name} registrada (${fmtMoney(amt)})`, 'success');
        return true;
    }

    /* =========================================================
       REINICIO MENSUAL DE WALLETS
       ========================================================= */
    function checkAndResetWalletsForNewMonth() {
        const mk = currentMonthKey();
        if (!data.lastWalletResetMonth) { data.lastWalletResetMonth = mk; saveData(); return; }
        if (data.lastWalletResetMonth === mk) return;
        if (data.lastWalletResetMonth > mk) return;

        const results = [];
        const accIndex = buildAccountIndex();

        data.wallets
            .filter(w => w.includeInBudget && w.accountId)
            .forEach(w => {
                const balance = walletBalance(w);
                if (Math.abs(balance) < 0.005) return;

                if (balance > 0) {
                    w.movements.push({
                        id: uid('wm'), date: todayISO(),
                        concept: `Cierre de mes ${data.lastWalletResetMonth}: devolución a cuenta`,
                        amount: balance, type: 'out', subcategory: ''
                    });
                    const acc = resolveAccount(w, accIndex);
                    if (acc) {
                        acc.balance = round2(Number(acc.balance || 0) + balance);
                        data.movements.unshift({
                            id: uid('mv'), date: todayISO(),
                            concept: `Cierre de mes: Devolución de sobrante de ${w.name || 'monedero'}`,
                            amount: balance, type: 'in', accountId: acc.id,
                            module: 'Wallets', category: w.name, subcategory: '',
                            link: {
                                kind: 'wallet-month-close',
                                id: w.id,
                                dedupeKey: `wallet-close:${w.id}:${data.lastWalletResetMonth}`
                            }
                        });
                    }
                    results.push({ name: w.name, amount: balance, action: 'devuelto' });
                } else {
                    results.push({ name: w.name, amount: balance, action: 'negativo' });
                }
            });

        data.lastWalletResetMonth = mk;
        saveData('wallet-month-reset');

        if (results.length) {
            results.forEach(r => {
                if (r.action === 'devuelto') {
                    toast(`${r.name}: devueltos ${fmtMoney(r.amount)} a la cuenta`, 'success');
                    if (window.App && typeof App.addHistory === 'function') {
                        App.addHistory('mi-dinero', `Cierre mes: ${r.name} → ${r.amount.toFixed(2)} € devueltos`);
                    }
                } else {
                    toast(`${r.name}: saldo negativo (${fmtMoney(r.amount)}), revísalo`, 'warning');
                }
            });
        }
    }

    /* =========================================================
       FILTRO DE PRESUPUESTO EN CABECERA SUPERIOR (ENTRE TÍTULO Y CONTROLES DERECHOS)
       ========================================================= */
    function buildBudgetPillsHTML() {
        const budgetOptions = [
            { v: 'all', l: 'Todos' },
            { v: 'included', l: '✓ Incluido en presupuesto' },
            { v: 'excluded', l: '✗ No incluido' }
        ];
        return budgetOptions.map(o =>
            `<button type="button" class="dv2-filter-pill ${viewFilters.budgetStatus === o.v ? 'sel' : ''}" data-budget-filter="${o.v}">${o.l}</button>`
        ).join('');
    }

    let _headerObserver = null;
    function mountTopHeaderBudgetFilter() {
        const headerCandidates = [
            document.querySelector('.top-bar'),
            document.querySelector('.topbar'),
            document.querySelector('.main-header'),
            document.querySelector('.app-header'),
            document.querySelector('header')
        ].filter(Boolean);

        let targetHeader = null;
        for (const h of headerCandidates) {
            if (h.children && h.children.length >= 2) {
                targetHeader = h;
                break;
            }
        }

        const fallbackSlot = containerEl ? containerEl.querySelector('#dv2BudgetFilterFallback') : null;

        if (targetHeader) {
            let slot = document.getElementById('dv2TopHeaderBudgetSlot');
            if (!slot) {
                slot = document.createElement('div');
                slot.id = 'dv2TopHeaderBudgetSlot';
                slot.className = 'dv2-top-budget-bar';
                slot.style.marginLeft = 'auto';
                slot.style.marginRight = '12px';
                const rightControls = targetHeader.lastElementChild;
                if (rightControls) {
                    targetHeader.insertBefore(slot, rightControls);
                } else {
                    targetHeader.appendChild(slot);
                }
            }
            slot.innerHTML = buildBudgetPillsHTML();
            slot.style.display = 'inline-flex';
            if (!slot.dataset.bound) {
                slot.dataset.bound = '1';
                slot.addEventListener('click', (e) => {
                    const btn = e.target.closest('[data-budget-filter]');
                    if (!btn) return;
                    viewFilters.budgetStatus = btn.dataset.budgetFilter;
                    renderAll();
                });
            }
            if (fallbackSlot) fallbackSlot.style.display = 'none';

            if (!_headerObserver && containerEl) {
                _headerObserver = new MutationObserver(() => {
                    const s = document.getElementById('dv2TopHeaderBudgetSlot');
                    if (!s) return;
                    const stillVisible = document.body.contains(containerEl) && containerEl.offsetParent !== null;
                    s.style.display = stillVisible ? 'inline-flex' : 'none';
                });
                _headerObserver.observe(document.body, { childList: true, subtree: true, attributes: true });
            }
        } else if (fallbackSlot) {
            fallbackSlot.style.display = 'flex';
            fallbackSlot.innerHTML = buildBudgetPillsHTML();
        }
    }

    function syncBudgetFilterPills() {
        document.querySelectorAll('[data-budget-filter]').forEach(btn => {
            btn.classList.toggle('sel', btn.dataset.budgetFilter === viewFilters.budgetStatus);
        });
    }

    /* =========================================================
       RENDER PRINCIPAL
       ========================================================= */
    function render(container) {
        if (window.App && typeof App.injectStylesheet === 'function') {
            App.injectStylesheet('dinero-v2-styles', moduleCSS());
        } else if (!document.getElementById('dinero-v2-styles')) {
            const styleEl = document.createElement('style');
            styleEl.id = 'dinero-v2-styles';
            styleEl.textContent = moduleCSS();
            document.head.appendChild(styleEl);
        }
        bindModuleChange();
        if (container) containerEl = container;
        const target = container || containerEl;
        if (!target) return;

        target.innerHTML = `
            <div class="dv2-top-budget-fallback" id="dv2BudgetFilterFallback" style="display:none;"></div>
            <div class="dv2-wrap">
                <div class="dv2-col-left" id="dv2Left"></div>
                <aside class="dv2-col-right" id="dv2Right"></aside>
            </div>
            <div class="dv2-modal-backdrop" id="dv2ModalRoot"></div>
            <div class="dv2-modal-backdrop sub" id="dv2SubModalRoot"></div>
        `;
        mountTopHeaderBudgetFilter();
        bindGlobal();
        renderAll();
    }

    function renderAll() {
        if (!containerEl) return;
        const accIndex = buildAccountIndex();
        renderLeft(accIndex);
        renderRight(accIndex);
        syncBudgetFilterPills();
    }

    function sectionIcon(key) {
        return {
            summary: '💶',
            wallets: '👛',
            debts: '🔄',
            loans: '🏦',
            goals: '🎯',
            recurring: '🔁',
            history: '<i class="fas fa-list-ul"></i>'
        }[key] || '📌';
    }

    function sectionHead(key, title, subtitle, btnLabel, btnId) {
        const c = SECTION_COLORS[key] || 'var(--primary)';
        return `
        <div class="dv2-section-head" style="--dv2-accent:${c}">
            <div class="dv2-section-title">
                <span class="dv2-badge">${sectionIcon(key)}</span>
                <span>${escapeHtml(title)}</span>
                ${subtitle ? `<span class="dv2-section-sub">· ${escapeHtml(subtitle)}</span>` : ''}
            </div>
            ${btnLabel && btnId ? `<button type="button" class="dv2-add-btn" id="${escapeHtml(btnId)}" style="--dv2-accent:${c}"><i class="fas fa-plus"></i> ${escapeHtml(btnLabel)}</button>` : ''}
        </div>`;
    }

    function renderLeft(accIndex) {
        if (!containerEl) return;
        const left = containerEl.querySelector('#dv2Left');
        if (!left) return;
        const idx = accIndex || buildAccountIndex();
        left.innerHTML = [
            renderSummary(idx),
            renderWallets(idx),
            renderDebts(idx),
            renderLoans(idx),
            renderGoals(idx),
            renderRecurring(idx)
        ].join('');
    }

    /* --------------------- RESUMEN / KPIs (4 columnas alineadas por cuenta) --------------------- */
    function renderSummary(accIndex) {
        const real = realBalance('all');
        const now = availableNow('all');
        const horizonIso = getEffectiveGlobalHorizonISO();
        const glob = availableGlobal('all', horizonIso);
        const accounts = accIndex.list;

        /* Columna 1: Mis Cuentas (solo icono + nombre, sin saldo) */
        const accountNameRowsHtml = accounts.length
            ? accounts.map(a => {
                const isGL = isGroceriesAndLeisureAccount(a);
                return `
                <button type="button" class="dv2-acc-row-btn ${isGL ? 'groceries' : ''}" data-open-account="${escapeHtml(a.id)}">
                    <span class="dv2-acc-row-icon">${renderIcon(a.icon || '🏦', 15)}</span>
                    <span class="dv2-acc-row-name">${escapeHtml(a.name)}</span>
                </button>`;
            }).join('')
            : `<div class="dv2-empty" style="padding:10px;">Sin cuentas</div>`;

        /* Columna 2: Saldo Real en Cuentas (solo números por cada fila de cuenta) */
        const realRowsHtml = accounts.length
            ? accounts.map(a => {
                const bal = realBalance(a.id);
                return `<div class="dv2-kpi-num-row ${bal < 0 ? 'negative' : ''}">${fmtMoney(bal)}</div>`;
            }).join('')
            : `<div class="dv2-kpi-num-row">${fmtMoney(0)}</div>`;

        /* Columna 3: Disponible Ahora (solo números por cada fila de cuenta, restando wallets) */
        const nowRowsHtml = accounts.length
            ? accounts.map(a => {
                const accNow = availableNow(a.id);
                return `<div class="dv2-kpi-num-row ${accNow < 0 ? 'negative' : ''}">${fmtMoney(accNow)}</div>`;
            }).join('')
            : `<div class="dv2-kpi-num-row">${fmtMoney(0)}</div>`;

        /* Columna 4: Disponible Global (filas por cuenta alineadas + clic en toda la tarjeta para calendario) */
        const globRowsHtml = accounts.length
            ? accounts.map(a => {
                const accGlob = availableGlobal(a.id, horizonIso);
                return `<div class="dv2-kpi-num-row ${accGlob < 0 ? 'negative' : ''}">${fmtMoney(accGlob)}</div>`;
            }).join('')
            : `<div class="dv2-kpi-num-row">${fmtMoney(0)}</div>`;

        return `
        <section class="dv2-section dv2-summary-section" style="--dv2-accent:${SECTION_COLORS.summary}">
            <div class="dv2-summary-banner">
                <div class="dv2-summary-head">
                    <div class="dv2-summary-title"><span class="dv2-badge" style="background:linear-gradient(135deg,#2563eb,#8b5cf6)">💶</span> Resumen del dinero</div>
                    <button type="button" class="dv2-mini-btn" id="dv2AddAccountBtn" style="font-size:11.5px;"><i class="fas fa-plus"></i> Nueva cuenta</button>
                </div>
                <div class="dv2-summary-grid-v5">
                    <!-- 1. Mis Cuentas (solo nombres e iconos) -->
                    <div class="dv2-accounts-panel" style="--dv2-accent:#2563eb">
                        <div class="dv2-kpi3-head">
                            <span class="dv2-kpi3-label"><i class="fas fa-building-columns"></i> Mis Cuentas</span>
                        </div>
                        <div class="dv2-kpi3-rows">
                            ${accountNameRowsHtml}
                        </div>
                        <div class="dv2-kpi3-total-row">
                            <span class="dv2-kpi3-total-lbl">Total</span>
                        </div>
                    </div>

                    <!-- 2. Saldo Real en Cuentas (desglose por fila + total) -->
                    <div class="dv2-kpi3" style="--dv2-accent:#2563eb">
                        <div class="dv2-kpi3-head">
                            <span class="dv2-kpi3-label"><span class="dv2-kpi-dot" style="background:#2563eb"></span> Saldo Real en Cuentas</span>
                        </div>
                        <div class="dv2-kpi3-rows">
                            ${realRowsHtml}
                        </div>
                        <div class="dv2-kpi3-total-row">
                            <span class="dv2-kpi3-total-val ${real < 0 ? 'negative' : ''}">${fmtMoney(real)}</span>
                        </div>
                    </div>

                    <!-- 3. Disponible Ahora (desglose por fila + total) -->
                    <div class="dv2-kpi3" style="--dv2-accent:#f59e0b">
                        <div class="dv2-kpi3-head">
                            <span class="dv2-kpi3-label"><span class="dv2-kpi-dot" style="background:#f59e0b"></span> Disponible Ahora</span>
                        </div>
                        <div class="dv2-kpi3-rows">
                            ${nowRowsHtml}
                        </div>
                        <div class="dv2-kpi3-total-row">
                            <span class="dv2-kpi3-total-val ${now < 0 ? 'negative' : ''}">${fmtMoney(now)}</span>
                        </div>
                    </div>

                    <!-- 4. Disponible Global (filas por cuenta + clic en todo el KPI para calendario) -->
                    <div class="dv2-kpi3 clickable" id="dv2HorizonBtn" style="--dv2-accent:#8b5cf6" title="Pulsa para elegir fecha horizonte en el calendario">
                        <div class="dv2-kpi3-head">
                            <span class="dv2-kpi3-label"><span class="dv2-kpi-dot" style="background:#8b5cf6"></span> Disponible Global</span>
                            <span style="font-size:10.5px;font-weight:700;color:#8b5cf6;white-space:nowrap;"><i class="fas fa-calendar-days"></i> ${fmtDate(horizonIso)}</span>
                        </div>
                        <div class="dv2-kpi3-rows">
                            ${globRowsHtml}
                        </div>
                        <div class="dv2-kpi3-total-row">
                            <span class="dv2-kpi3-total-val ${glob < 0 ? 'negative' : ''}">${fmtMoney(glob)}</span>
                        </div>
                    </div>
                </div>
            </div>
        </section>`;
    }

    /* --------------------- SUBCATEGORÍAS / MINI-WALLETS --------------------- */
    function renderSubcatsHTML(item, isWallet) {
        if (!item.subcategories || !item.subcategories.length) return '';
        const isOpen = viewFilters.expandedSubcats.has(item.id);
        const mk = currentMonthKey();

        const rows = item.subcategories.map(sub => {
            const dueIso = resolveSubcatDueDate(sub);
            const refDateLabel = (dueIso && /^\d{4}-\d{2}-\d{2}$/.test(dueIso))
                ? (() => {
                    const [, m, d] = dueIso.split('-').map(Number);
                    return `📅 ${d} ${(MONTH_NAMES[m - 1] || '').toLowerCase()}`;
                })()
                : '';

            const hasRp = !!(sub.recurringPayment && Number(sub.recurringPayment.amount) > 0);
            const rpInfoLabel = hasRp
                ? `🔁 ${fmtMoney(sub.recurringPayment.amount)} · ${periodLabel(sub.recurringPayment.frequency).toLowerCase()}`
                : '';

            if (isWallet) {
                const subBal = subWalletBalance(item, sub);
                const subMonthlyBud = subWalletBudget(sub, mk);
                const subTotalBud = subWalletTotalBudget(sub, mk);
                const subSpent = subWalletSpent(item, sub, mk);
                const subAcc = resolveSubAccount(item, sub);
                const encodedSub = encodeURIComponent(sub.name || '');
                return `
                <div class="dv2-subwallet-card" data-miniwallet-open="${item.id}::${encodedSub}" title="Abrir detalle de ${escapeHtml(sub.name)}">
                    <div class="dv2-subwallet-top">
                        <div class="dv2-subwallet-title-wrap">
                            <span style="flex-shrink:0;">${renderIcon(sub.icon || '·', 15)}</span>
                            <span class="dv2-subwallet-name">${escapeHtml(sub.name)}</span>
                        </div>
                        ${refDateLabel ? `<span class="dv2-subwallet-date">${refDateLabel}</span>` : ''}
                    </div>
                    <div class="dv2-subwallet-mid">
                        <span class="dv2-subwallet-disp">Disp.: <strong style="color:${subBal < 0 ? 'var(--danger)' : 'var(--text)'};">${fmtMoney(subBal)}</strong></span>
                        <span class="dv2-subwallet-spent">Gastado: <strong>${fmtMoney(subSpent)}</strong>${subMonthlyBud > 0 ? ` / ${fmtMoney(subMonthlyBud)}` : ''}</span>
                    </div>
                    <div class="dv2-subwallet-foot">
                        <span class="dv2-subwallet-acc">${subAcc ? `<i class="fas fa-link"></i> ${escapeHtml(subAcc.name)}` : ''}</span>
                        ${rpInfoLabel ? `<span class="dv2-subwallet-rp">${rpInfoLabel}</span>` : (subTotalBud > 0 ? `<span>Presupuesto: ${fmtMoney(subTotalBud)}</span>` : '')}
                    </div>
                </div>`;
            }

            const amt = subWalletTotalBudget(sub, mk);
            return `
            <div class="dv2-subcat-row">
                <span>${renderIcon(sub.icon || '·', 14)}</span>
                <span class="dv2-subcat-name">${escapeHtml(sub.name)}${rpInfoLabel ? `<span style="font-size:10px;color:var(--text-muted);"> · ${rpInfoLabel}</span>` : ''}</span>
                ${refDateLabel ? `<span style="font-size:10px;color:var(--text-muted);">${refDateLabel}</span>` : ''}
                <span class="dv2-subcat-amt">${fmtMoney(amt)}</span>
                <div class="dv2-subcat-actions">
                    <button type="button" class="dv2-history-btn" data-subcat-versions="${item.id}::${sub.id}" title="Versiones mensuales" style="width:22px;height:22px;font-size:10px;">
                        <i class="fas fa-clock-rotate-left"></i>
                    </button>
                </div>
            </div>`;
        }).join('');

        return `<div class="dv2-subcats ${isOpen ? 'open' : ''}" data-subcats="${item.id}">${rows}</div>`;
    }

    /* --------------------- WALLETS & POCKETS --------------------- */
    function renderWallets(accIndex) {
        const mk = currentMonthKey();
        const c = SECTION_COLORS.wallets;
        const cards = data.wallets.filter(w => passesAllFilters(w)).map(w => {
            const bal = walletBalance(w);
            const monthlyBud = walletBudgetAmount(w, mk);
            const totalBillBud = walletTotalBudgetAmount(w, mk);
            const spent = walletSpentThisMonth(w, mk);
            const pct = monthlyBud > 0 ? Math.min(100, Math.round((spent / monthlyBud) * 100)) : 0;

            const accName = escapeHtml(getAccountName(w, accIndex));
            const isOpen = viewFilters.expandedSubcats.has(w.id);
            const hasSubcats = (w.subcategories || []).length > 0;
            const movCount = (w.movements || []).length;

            return `
            <div class="dv2-card dv2-wallet" style="--dv2-accent:#f59e0b" data-wallet="${w.id}" title="Clic para gestionar movimientos y editar">
                <div class="dv2-wallet-top">
                    ${hasSubcats ? `<button type="button" class="dv2-expand-arrow ${isOpen ? 'open' : ''}" data-expand-subcats="${w.id}" title="Mostrar u ocultar subwallets"><i class="fas fa-caret-right"></i></button>` : ''}
                    <span class="dv2-emoji">${renderIcon(w.emoji || '👛', 19)}</span>
                    <div style="flex:1;min-width:0;">
                        <div class="dv2-wallet-name">${escapeHtml(w.name)}</div>
                        <div style="font-size:10px;color:var(--text-muted);"><i class="fas fa-link"></i> ${accName}</div>
                    </div>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:6px;">
                    <div>
                        <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.45px;color:var(--text-muted);margin-bottom:1px;">Disponible</div>
                        <div class="dv2-wallet-amt" style="font-weight:800;color:${bal < 0 ? 'var(--danger)' : 'var(--text)'}">${fmtMoney(bal)}</div>
                    </div>
                    ${w.includeInBudget ? `<span class="dv2-budget-badge">Presupuesto</span>` : ''}
                </div>
                ${monthlyBud > 0 ? `
                <div class="dv2-progress" style="--dv2-accent:${spent > monthlyBud ? 'var(--danger)' : '#f59e0b'}">
                    <div class="dv2-progress-fill" style="width:${pct}%"></div>
                </div>
                <div class="dv2-progress-meta">
                    <span>Gastado: <strong>${fmtMoney(spent)}</strong> / ${fmtMoney(monthlyBud)}</span>
                    <span>${totalBillBud > monthlyBud ? `Recibos: <strong>${fmtMoney(totalBillBud)}</strong>` : `Presup.: <strong>${fmtMoney(monthlyBud)}/mes</strong>`}</span>
                </div>` : `
                <div class="dv2-progress-meta" style="margin-top:8px;">
                    <span>Gastado: <strong>${fmtMoney(spent)}</strong></span>
                    <span>Sin presupuesto</span>
                </div>`}
                <div class="dv2-wallet-foot">
                    <span>${hasSubcats ? `${w.subcategories.length} subcategorías` : `${movCount} mov.`}</span>
                    ${bal > 0 ? `<button type="button" class="dv2-acc-quick-btn" data-release-wallet="${w.id}" title="Liberar saldo de este monedero a una cuenta"><i class="fas fa-arrow-up-from-bracket"></i> Liberar</button>` : ''}
                </div>
                ${renderSubcatsHTML(w, true)}
            </div>`;
        }).join('');

        return `
        <section class="dv2-section" style="--dv2-accent:${c}">
            <div class="dv2-section-head" style="--dv2-accent:${c}">
                <div class="dv2-section-title">
                    <span class="dv2-badge">${sectionIcon('wallets')}</span>
                    <span>WALLETS & POCKETS</span>
                    <span class="dv2-section-sub">· Monederos y sobres de gasto</span>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="dv2-mini-btn" id="dv2ReleaseWallet" title="Liberar saldo apartado en un monedero hacia una cuenta"><i class="fas fa-arrow-up-from-bracket"></i> Liberar</button>
                    <button type="button" class="dv2-add-btn" id="dv2AddWallet" style="--dv2-accent:${c}"><i class="fas fa-plus"></i> + Nuevo monedero</button>
                </div>
            </div>
            <div class="dv2-grid">${cards || '<div class="dv2-empty">No hay monederos con este filtro</div>'}</div>
        </section>`;
    }

    /* --------------------- DEBTS --------------------- */
    function renderDebts(accIndex) {
        const mk = currentMonthKey();
        const baseFiltered = data.debts.filter(d => {
            ensureDebtEntries(d);
            return passesAllFilters(d);
        });

        const totalToPay = round2(baseFiltered
            .filter(d => d.netBalance < -0.005)
            .reduce((s, d) => s + Math.abs(d.netBalance), 0));
        const totalToReceive = round2(baseFiltered
            .filter(d => d.netBalance > 0.005)
            .reduce((s, d) => s + d.netBalance, 0));

        const visibleDebts = baseFiltered
            .filter(d => {
                const isSettled = Math.abs(d.netBalance) < 0.005;
                if (viewFilters.debtStatus === 'pending') return !isSettled;
                if (viewFilters.debtStatus === 'done') return isSettled;
                return true;
            })
            .sort((a, b) => {
                const absA = Math.abs(a.netBalance);
                const absB = Math.abs(b.netBalance);
                const settledA = absA < 0.005 ? 1 : 0;
                const settledB = absB < 0.005 ? 1 : 0;
                if (settledA !== settledB) return settledA - settledB;
                if (Math.abs(absB - absA) >= 0.005) return absB - absA;
                const dateA = a.dueDate ? parseDateTs(a.dueDate) : Number.MAX_SAFE_INTEGER;
                const dateB = b.dueDate ? parseDateTs(b.dueDate) : Number.MAX_SAFE_INTEGER;
                return dateA - dateB;
            });

        const filterOpts = [
            { v: 'pending', l: 'Pendientes' },
            { v: 'done', l: 'Completadas' },
            { v: 'all', l: 'Todas' }
        ];

        const rowsHtml = visibleDebts.map(d => {
            ensureDebtEntries(d);
            const net = d.netBalance;
            const isOwed = net < -0.005;
            const isReceivable = net > 0.005;
            const isDone = !isOwed && !isReceivable;
            const netColor = isOwed ? '#ef4444' : isReceivable ? '#0ea5e9' : 'var(--success)';
            const cycle = getDebtActiveCycle(d);
            const entryCount = (d.entries || []).length;
            const accName = escapeHtml(getAccountName(d, accIndex));
            const monthBudget = getDebtMonthBudget(d, mk);
            const isOverdue = !isDone && d.dueDate && daysFromToday(d.dueDate) < 0;

            return `
            <tr data-debt="${d.id}" title="Clic para abrir el extracto y desglose">
                <td>
                    <div class="dv2-debt-concept-cell">
                        <span class="dv2-debt-row-icon">${renderIcon(d.emoji || '🔄', 18)}</span>
                        <div style="min-width:0;">
                            <div class="dv2-debt-row-title">${escapeHtml(d.name)}</div>
                            <div class="dv2-debt-row-meta">
                                <span>${entryCount} ${entryCount === 1 ? 'apunte' : 'apuntes'}</span>
                                ${d.includeInBudget && isOwed && monthBudget > 0 ? `<span class="dv2-debt-budget-pill"><i class="fas fa-check-circle"></i> Presupuesto · ${fmtMoney(monthBudget)}</span>` : ''}
                            </div>
                        </div>
                    </div>
                </td>
                <td>
                    <div class="dv2-debt-acc-date">
                        <div style="color:var(--text-secondary);font-weight:600;"><i class="fas fa-link" style="font-size:10px;opacity:.75;"></i> ${accName}</div>
                        <div class="${isOverdue ? 'dv2-debt-date-overdue' : ''}" style="${isOverdue ? '' : 'color:var(--text-muted);'}">
                            ${d.dueDate ? `${isOverdue ? '<i class="fas fa-exclamation-circle"></i> ' : ''}${fmtDate(d.dueDate)}` : 'Sin fecha'}
                        </div>
                    </div>
                </td>
                <td class="dv2-debt-prog-cell">
                    <div class="dv2-debt-prog-bar">
                        <div class="dv2-debt-prog-fill" style="width:${cycle.pct}%;background:${netColor};"></div>
                    </div>
                    <div class="dv2-debt-prog-txt">${fmtMoney(cycle.covered)} / ${fmtMoney(cycle.principal)} (${cycle.pct}%)</div>
                </td>
                <td class="dv2-debt-pending-cell" style="color:${netColor};">
                    <div style="display:inline-flex;align-items:center;justify-content:flex-end;gap:8px;">
                        <span>${fmtSignedMoney(net)}</span>
                        ${!isDone
                            ? `<button type="button" class="dv2-debt-settle-btn" data-settle-debt="${d.id}" title="Saldar deuda (${fmtMoney(Math.abs(net))})"><i class="fas fa-check"></i> Saldar</button>`
                            : `<span style="font-size:11px;color:var(--success);font-weight:800;"><i class="fas fa-check-circle"></i></span>`}
                    </div>
                </td>
            </tr>`;
        }).join('');

        return `
        <section class="dv2-section" style="--dv2-accent:${SECTION_COLORS.debts}">
            ${sectionHead('debts', 'DEBTS', 'Cuentas abiertas con saldo con signo', '+ Nueva deuda', 'dv2AddDebt')}
            <div class="dv2-debts-filter-bar">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text-muted)">Mostrar:</span>
                    <span class="dv2-filter-chips">${filterOpts.map(o =>
                        `<button class="dv2-fchip ${viewFilters.debtStatus === o.v ? 'sel' : ''}" data-debtstatus="${o.v}">${o.l}</button>`).join('')}</span>
                </div>
                <div class="dv2-debts-summary-pills">
                    <span class="dv2-debt-sum-pill pay"><i class="fas fa-arrow-up"></i> Por devolver: <strong>${fmtMoney(totalToPay)}</strong></span>
                    <span class="dv2-debt-sum-pill receive"><i class="fas fa-arrow-down"></i> Por cobrar: <strong>${fmtMoney(totalToReceive)}</strong></span>
                </div>
            </div>
            ${visibleDebts.length ? `
            <div class="dv2-debt-table-wrap">
                <table class="dv2-debt-table">
                    <thead>
                        <tr>
                            <th>Concepto</th>
                            <th>Cuenta y Fecha</th>
                            <th>Progreso</th>
                            <th style="text-align:right;">Saldo Neto</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>` : '<div class="dv2-empty">Nada registrado con este filtro</div>'}
        </section>`;
    }

    /* --------------------- LOANS --------------------- */
    function loanMatchesFilter(l) {
        if (!passesAllFilters(l)) return false;
        const done = l.paidCount >= l.installments;
        if (viewFilters.loanStatus === 'active') return !done;
        if (viewFilters.loanStatus === 'completed') return done;
        return true;
    }

    function renderLoans(accIndex) {
        const cards = data.loans.filter(l => loanMatchesFilter(l)).map(l => {
            const pending = loanPending(l);
            const pct = l.installments ? Math.round(l.paidCount / l.installments * 100) : 0;
            const done = l.paidCount >= l.installments;
            const accName = escapeHtml(getAccountName(l, accIndex));
            const isOpen = viewFilters.expandedSubcats.has(l.id);
            const hasSubcats = (l.subcategories || []).length > 0;
            const financedVal = Number(l.financed || round2(Number(l.installments || 0) * Number(l.installmentAmount || 0)));

            return `
            <div class="dv2-card" style="--dv2-accent:#8b5cf6;cursor:pointer" data-loan="${l.id}" title="Clic para ver cuotas y editar">
                <div class="dv2-wallet-top">
                    ${hasSubcats ? `<button class="dv2-expand-arrow ${isOpen ? 'open' : ''}" data-expand-subcats="${l.id}"><i class="fas fa-caret-right"></i></button>` : `<span style="width:24px"></span>`}
                    <span class="dv2-emoji">${renderIcon(l.emoji || '🏦', 19)}</span>
                    <div style="flex:1;min-width:0">
                        <div class="dv2-wallet-name">${escapeHtml(l.name)}</div>
                        <div style="font-size:10px;color:var(--text-muted)"><i class="fas fa-link"></i> ${accName}</div>
                    </div>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:2px">
                    <div class="dv2-wallet-amt" style="color:${done ? 'var(--success)' : 'var(--danger)'}">${done ? '✅ Completado' : fmtMoney(pending)}</div>
                    <span class="dv2-chip">${pct}%</span>
                </div>
                <div style="font-size:11px;color:var(--text-muted)">${done ? `${l.paidCount}/${l.installments} cuotas pagadas` : 'capital pendiente'}</div>
                <div class="dv2-loan-meta-strip">
                    <span>Cuota: <strong>${fmtMoney(l.installmentAmount)}</strong>/mes</span>
                    <span>${done ? 'Finalizado' : `<i class="fas fa-calendar-day"></i> ${l.nextDate ? fmtDate(l.nextDate) : 'Sin fecha'}`}</span>
                </div>
                <div class="dv2-progress" style="--dv2-accent:#8b5cf6"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>
                <div class="dv2-progress-meta"><span>Pagado: ${fmtMoney(round2(Math.max(0, financedVal - pending)))}</span><span>Cuotas: ${l.paidCount}/${l.installments}</span></div>
                ${renderSubcatsHTML(l, false)}
            </div>`;
        }).join('');

        return `
        <section class="dv2-section" style="--dv2-accent:${SECTION_COLORS.loans}">
            ${sectionHead('loans', 'LOANS', viewFilters.loanStatus === 'completed' ? 'Historial cerrado' : 'Cuotas activas', '+ Nuevo préstamo', 'dv2AddLoan')}
            ${filterRowHtml('loanStatus', [{ v: 'active', l: 'Pendientes' }, { v: 'completed', l: 'Completados' }, { v: 'all', l: 'Todos' }])}
            <div class="dv2-grid dv2-grid-wide">${cards || '<div class="dv2-empty">' + (viewFilters.loanStatus === 'active' ? 'Sin préstamos activos 🎉' : 'Nada con este filtro') + '</div>'}</div>
        </section>`;
    }

    function filterRowHtml(key, opts) {
        return `<div style="margin:-6px 0 12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text-muted)">Mostrar:</span>
            <span class="dv2-filter-chips">${opts.map(o =>
                `<button class="dv2-fchip ${viewFilters[key] === o.v ? 'sel' : ''}" data-${key}="${o.v}">${o.l}</button>`).join('')}</span>
        </div>`;
    }

    /* --------------------- GOALS --------------------- */
    function renderGoals(accIndex) {
        const cards = data.goals.filter(g => passesAllFilters(g)).map(g => {
            const hasTarget = g.target != null && Number(g.target) > 0;
            const pct = hasTarget ? Math.min(100, Math.round(Number(g.saved || 0) / Number(g.target) * 100)) : null;
            const rem = goalRemaining(g);
            const accName = escapeHtml(getAccountName(g, accIndex));
            const isOpen = viewFilters.expandedSubcats.has(g.id);
            const hasSubcats = (g.subcategories || []).length > 0;

            return `
            <div class="dv2-card" style="--dv2-accent:#10b981;cursor:pointer" data-goal="${g.id}" title="Clic para ver aportaciones y editar">
                <div class="dv2-wallet-top">
                    ${hasSubcats ? `<button class="dv2-expand-arrow ${isOpen ? 'open' : ''}" data-expand-subcats="${g.id}"><i class="fas fa-caret-right"></i></button>` : `<span style="width:24px"></span>`}
                    <span class="dv2-emoji">${renderIcon(g.emoji || '🎯', 19)}</span>
                    <div style="flex:1;min-width:0">
                        <div class="dv2-wallet-name">${escapeHtml(g.name)}</div>
                        <div style="font-size:10px;color:var(--text-muted)"><i class="fas fa-link"></i> ${accName}</div>
                    </div>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:baseline">
                    <div class="dv2-wallet-amt" style="color:#10b981">${fmtMoney(g.saved)}</div>
                    ${pct != null ? `<span class="dv2-chip">${pct}%</span>` : ''}
                </div>
                ${hasTarget ? `
                <div class="dv2-progress" style="--dv2-accent:#10b981"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>
                <div class="dv2-progress-meta"><span>Faltan: ${fmtMoney(rem)}</span><span>Fin est.: ${goalFinishDate(g) || '—'}</span></div>` : ''}
                <div class="dv2-wallet-foot" style="margin-top:10px">
                    <span>${g.frequency !== 'none' && g.nextDate ? `<i class="fas fa-clock" style="font-size:10px"></i> Próxima: ${fmtDate(g.nextDate)} · ${fmtMoney(g.contribution)}` : '<span class="dv2-note-flag">Sin aportación programada</span>'}</span>
                    <button type="button" class="dv2-mini-btn" data-goalcontrib="${g.id}"><i class="fas fa-plus"></i> Aportar</button>
                </div>
                ${renderSubcatsHTML(g, false)}
            </div>`;
        }).join('');

        return `
        <section class="dv2-section" style="--dv2-accent:${SECTION_COLORS.goals}">
            ${sectionHead('goals', 'SAVING GOALS', 'Metas y fondos con seguimiento', '+ Nuevo objetivo', 'dv2AddGoal')}
            <div class="dv2-grid dv2-grid-wide">${cards || '<div class="dv2-empty">Sin objetivos registrados</div>'}</div>
        </section>`;
    }

    /* --------------------- RECURRING --------------------- */
    function renderRecurring(accIndex) {
        const cards = data.recurring.filter(r => recurringMatchesFilter(r)).map(r => {
            const accName = escapeHtml(getAccountName(r, accIndex));
            const isOpen = viewFilters.expandedSubcats.has(r.id);
            const hasSubcats = (r.subcategories || []).length > 0;

            return `
            <div class="dv2-card" style="--dv2-accent:#0ea5e9;cursor:pointer" data-recurring="${r.id}" title="Clic para ver historial y editar">
                <div class="dv2-wallet-top">
                    ${hasSubcats ? `<button class="dv2-expand-arrow ${isOpen ? 'open' : ''}" data-expand-subcats="${r.id}"><i class="fas fa-caret-right"></i></button>` : `<span style="width:24px"></span>`}
                    <span class="dv2-emoji">${renderIcon(r.emoji || '🔁', 19)}</span>
                    <div style="flex:1;min-width:0">
                        <div class="dv2-wallet-name">${escapeHtml(r.name)}</div>
                        <div style="font-size:10px;color:var(--text-muted)"><i class="fas fa-link"></i> ${accName} · ${periodLabel(r.period)}</div>
                    </div>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center">
                    <div class="dv2-wallet-amt">${fmtMoney(r.amount)}</div>
                    <span class="dv2-debt-status ${r.active ? 'dv2-st-done' : 'dv2-st-pending'}" style="${r.active ? '' : 'background:var(--border-light);color:var(--text-muted)'}">${r.active ? 'Activo' : 'Pausado'}</span>
                </div>
                <div class="dv2-wallet-foot" style="margin-top:8px">
                    <span>${r.active && r.nextDate ? `<i class="fas fa-calendar-check" style="font-size:10px"></i> Próximo: ${fmtDate(r.nextDate)}` : r.active ? 'Sin fecha próxima' : '⏸ En pausa'}</span>
                </div>
                ${renderSubcatsHTML(r, false)}
            </div>`;
        }).join('');

        return `
        <section class="dv2-section" style="--dv2-accent:${SECTION_COLORS.recurring}">
            ${sectionHead('recurring', 'RECURRING & SUBSCRIPTIONS', 'Compromisos periódicos y suscripciones', '+ Nuevo pago', 'dv2AddRecurring')}
            ${filterRowHtml('recurringStatus', [{ v: 'active', l: '🟢 Activo' }, { v: 'paused', l: '⏸ Pausados' }, { v: 'all', l: 'Todos' }])}
            <div class="dv2-grid">${cards || '<div class="dv2-empty">' + (viewFilters.recurringStatus === 'active' ? 'Sin pagos activos con este filtro' : 'Nada con este filtro') + '</div>'}</div>
        </section>`;
    }

    /* --------------------- HISTORIAL UNIFICADO (TODO VISIBLE) --------------------- */
    const histFilter = {
        month: 'all',
        type: 'all',
        account: 'all'
    };

    function inferMovementModule(m) {
        if (m.module) return m.module;
        const kind = m.link && m.link.kind;
        if (kind === 'wallet' || kind === 'wallet-month-close') return 'Wallets';
        if (kind === 'loan') return 'Préstamos';
        if (kind === 'debt') return 'Deudas';
        if (kind === 'goal' || kind === 'trip-savings') return 'Objetivos';
        if (kind === 'recurring') return 'Recurrentes';
        if (kind === 'income') return 'Ingresos';
        if (kind === 'expense' || kind === 'trip-payment') return 'Presupuesto';
        return 'Cuentas';
    }

    function renderRight(accIndex) {
        const idx = accIndex || buildAccountIndex();
        const right = containerEl.querySelector('#dv2Right');
        if (!right) return;

        const accOpts = ['<option value="all">Todas las cuentas</option>'].concat(
            idx.list.map(a => `<option value="${a.id}" ${histFilter.account === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`)
        ).join('');

        const typeOpts = [
            ['all', 'Todos los tipos'],
            ['out', '💸 Gastos / Salidas'],
            ['in', '💰 Ingresos / Entradas'],
            ['allocation', '👛 Wallets / Objetivos'],
            ['transfer', '🔁 Traspasos'],
            ['adjustment', '⚖️ Ajustes de saldo']
        ].map(([v, l]) => `<option value="${v}" ${histFilter.type === v ? 'selected' : ''}>${l}</option>`).join('');

        const monthSet = new Set([currentMonthKey()]);
        data.movements.forEach(m => {
            if (m.date && m.date.length >= 7) monthSet.add(m.date.slice(0, 7));
        });
        const sortedMonths = Array.from(monthSet).sort().reverse();
        const monthOpts = ['<option value="all">Todos los meses</option>']
            .concat(sortedMonths.map(mk => `<option value="${mk}" ${histFilter.month === mk ? 'selected' : ''}>${fmtMonth(mk)}</option>`))
            .join('');

        const rows = filteredMovements();

        right.innerHTML = `
        <section class="dv2-section" style="--dv2-accent:${SECTION_COLORS.history}">
            ${sectionHead('history', 'Historial de movimientos', `${rows.length}`, '+ Movimiento', 'dv2AddMovement')}
            <div class="dv2-card" style="--dv2-accent:${SECTION_COLORS.history};padding:14px">
                <div class="dv2-hist-filters">
                    <div class="dv2-row3">
                        <select class="dv2-select" id="dv2HFMonth" title="Filtrar por mes">${monthOpts}</select>
                        <select class="dv2-select" id="dv2HFType" title="Filtrar por tipo de operación">${typeOpts}</select>
                        <select class="dv2-select" id="dv2HFAccount" title="Filtrar por cuenta">${accOpts}</select>
                    </div>
                </div>
                <div class="dv2-hist-list">
                    ${rows.length ? rows.map(m => {
                        const acc = m.accountId ? idx.byId.get(m.accountId) : null;
                        const isIn = m.amount >= 0;
                        const isAllocation = m.type === 'allocation' || (m.link && m.link.kind === 'allocation');
                        const isInternalWallet = !!(m.link && m.link.kind === 'wallet' && m.link.noBankImpact);
                        const isTransfer = String(m.type || '').startsWith('transfer');
                        const isAdj = m.type === 'adjustment';
                        const isGoalAlloc = isAllocation && m.link && m.link.targetKind === 'goal';
                        const iconBg = (isAllocation || isInternalWallet)
                            ? (isGoalAlloc ? 'color-mix(in srgb, #10b981 15%, transparent)' : 'color-mix(in srgb, #f59e0b 16%, transparent)')
                            : isAdj
                                ? 'color-mix(in srgb, #8b5cf6 15%, transparent)'
                                : isTransfer
                                    ? 'var(--border-light)'
                                    : isIn
                                        ? 'color-mix(in srgb, var(--success) 15%, transparent)'
                                        : 'color-mix(in srgb, var(--danger) 12%, transparent)';
                        const iconColor = (isAllocation || isInternalWallet)
                            ? (isGoalAlloc ? '#10b981' : '#d97706')
                            : isAdj
                                ? '#8b5cf6'
                                : isTransfer
                                    ? 'var(--text-muted)'
                                    : isIn
                                        ? 'var(--success)'
                                        : 'var(--danger)';
                        const icon = (isAllocation || isInternalWallet)
                            ? (isGoalAlloc ? 'fa-bullseye' : 'fa-wallet')
                            : isAdj
                                ? 'fa-scale-balanced'
                                : isTransfer
                                    ? 'fa-right-left'
                                    : isIn
                                        ? 'fa-arrow-down'
                                        : 'fa-arrow-up';
                        const linkTxt = linkLabel(m.link);
                        const subTag = m.subcategory ? ` (${m.subcategory})` : '';
                        const modTag = inferMovementModule(m);
                        const metaParts = isAllocation
                            ? [
                                fmtDate(m.date),
                                (m.link && m.link.note) || 'Presupuesto completo',
                                modTag
                            ].filter(Boolean)
                            : [
                                fmtDate(m.date),
                                isInternalWallet ? 'Interno monedero' : (acc ? acc.name : 'Sin cuenta'),
                                linkTxt ? (linkTxt + subTag) : (m.category ? m.category + subTag : modTag)
                            ].filter(Boolean);
                        const amtColor = isAllocation
                            ? (isGoalAlloc ? '#10b981' : '#d97706')
                            : isAdj
                                ? '#8b5cf6'
                                : isTransfer
                                    ? 'var(--text-muted)'
                                    : isIn
                                        ? 'var(--success)'
                                        : 'var(--danger)';
                        const formattedAmt = isAllocation
                            ? fmtMoney(Math.abs(m.amount))
                            : `${isIn ? '+' : '−'}${fmtMoney(Math.abs(m.amount))}`;
                        return `
                        <div class="dv2-hist-row" data-action="edit-movement" data-id="${m.id}" style="cursor:pointer;">
                            <button type="button" class="dv2-hist-del-x" data-action="quick-delete-movement" data-id="${m.id}" title="Eliminar movimiento"><i class="fas fa-times"></i></button>
                            <span class="dv2-hist-icon" style="background:${iconBg};color:${iconColor}"><i class="fas ${icon}"></i></span>
                            <div class="dv2-hist-main">
                                <div class="dv2-hist-concept">${escapeHtml(m.concept)}</div>
                                <div class="dv2-hist-sub">${escapeHtml(metaParts.join(' · '))}</div>
                            </div>
                            <span class="dv2-hist-amt" style="color:${amtColor}">${formattedAmt}</span>
                        </div>`;
                    }).join('') : '<div class="dv2-empty">No hay movimientos con estos filtros</div>'}
                </div>
            </div>
        </section>`;
    }

    function linkLabel(link) {
        if (!link) return '';
        if (link.kind === 'allocation') {
            if (link.targetKind === 'goal') { const g = data.goals.find(x => x.id === link.id); return g ? '🎯 ' + g.name : '🎯 Objetivo'; }
            if (link.targetKind === 'loan') { const l = data.loans.find(x => x.id === link.id); return l ? '🏦 ' + l.name : '🏦 Préstamo'; }
            if (link.targetKind === 'debt') { const d = data.debts.find(x => x.id === link.id); return d ? '🔄 ' + d.name : '🔄 Deuda'; }
            if (link.targetKind === 'recurring') { const r = data.recurring.find(x => x.id === link.id); return r ? '🔁 ' + r.name : '🔁 Recurrente'; }
            const w = data.wallets.find(x => x.id === link.id);
            return w ? '👛 ' + w.name : '👛 Wallet';
        }
        if (link.kind === 'wallet') { const w = data.wallets.find(x => x.id === link.id); return w ? '👛 ' + w.name : '👛 Wallet'; }
        if (link.kind === 'goal') { const g = data.goals.find(x => x.id === link.id); return g ? '🎯 ' + g.name : '🎯 Objetivo'; }
        if (link.kind === 'loan') { const l = data.loans.find(x => x.id === link.id); return l ? '🏦 ' + l.name : '🏦 Préstamo'; }
        if (link.kind === 'debt') { const d = data.debts.find(x => x.id === link.id); return d ? '🔄 ' + d.name : '🔄 Deuda'; }
        if (link.kind === 'recurring') { const r = data.recurring.find(x => x.id === link.id); return r ? '🔁 ' + r.name : '🔁 Recurrente'; }
        if (link.kind === 'transfer') return '🔁 Traspaso';
        if (link.kind === 'adjustment') return '⚖️ Ajuste';
        if (link.kind === 'expense') return '🧾 Gasto';
        if (link.kind === 'income') return '💰 Ingreso';
        if (link.kind === 'trip-payment') return '✈️ Viaje';
        if (link.kind === 'trip-savings') return '✈️ Fondo Viajes';
        if (link.kind === 'wallet-month-close') return '🔄 Cierre mes';
        return '';
    }

    function filteredMovements() {
        return data.movements
            .filter(Boolean)
            .map((m, idx) => ({ m, idx, ts: parseDateTs(m.date) }))
            .filter(({ m }) => histFilter.month === 'all' || String(m.date || '').startsWith(histFilter.month))
            .filter(({ m }) => {
                if (histFilter.type === 'all') return true;
                if (histFilter.type === 'allocation') {
                    return m.type === 'allocation'
                        || (m.link && (m.link.kind === 'allocation' || m.link.kind === 'wallet' || m.link.kind === 'goal'));
                }
                if (histFilter.type === 'adjustment') return m.type === 'adjustment';
                return String(m.type || '').startsWith(histFilter.type);
            })
            .filter(({ m }) => {
                if (histFilter.account === 'all') return true;
                if (m.accountId === histFilter.account) return true;
                if (m.link && Array.isArray(m.link.sourceAccountIds) && m.link.sourceAccountIds.includes(histFilter.account)) return true;
                return false;
            })
            .sort((a, b) => (b.ts - a.ts) || (a.idx - b.idx))
            .map(({ m }) => m);
    }

    /* =========================================================
       MODAL DE CUENTA SIMPLIFICADO (AÑADIR MOVIMIENTO FÁCIL + HISTORIAL)
       ========================================================= */
    function openAccountDetailModal(accountId) {
        const accounts = getAccounts();
        const acc = accounts.find(a => a.id === accountId);
        if (!acc) return;

        const isGL = isGroceriesAndLeisureAccount(acc);
        let opMode = 'out';
        let showAdjust = false;

        function getGroceriesCommonBudgetSummary() {
            const mk = currentMonthKey();
            const accIndex = buildAccountIndex();
            const items = [];

            (data.wallets || []).filter(w => w.includeInBudget).forEach(w => {
                const subs = w.subcategories || [];
                if (subs.length > 0) {
                    subs.forEach(sub => {
                        const subAcc = resolveSubAccount(w, sub, accIndex);
                        if (subAcc && subAcc.id === acc.id) {
                            const bud = subWalletBudget(sub, mk);
                            const spent = subWalletSpent(w, sub, mk);
                            if (bud > 0 || spent > 0) {
                                items.push({
                                    id: sub.id,
                                    parentId: w.id,
                                    type: 'wallet-sub',
                                    icon: sub.icon || w.emoji || '👛',
                                    name: `${w.name} · ${sub.name}`,
                                    budget: bud,
                                    spent
                                });
                            }
                        }
                    });
                } else {
                    const wAcc = resolveAccount(w, accIndex);
                    if (wAcc && wAcc.id === acc.id) {
                        const bud = walletBudgetAmount(w, mk);
                        const spent = walletSpentThisMonth(w, mk);
                        if (bud > 0 || spent > 0) {
                            items.push({
                                id: w.id,
                                type: 'wallet',
                                icon: w.emoji || '👛',
                                name: w.name,
                                budget: bud,
                                spent
                            });
                        }
                    }
                }
            });

            (data.recurring || []).filter(r => r.active && r.includeInBudget).forEach(r => {
                const rAcc = resolveAccount(r, accIndex);
                if (rAcc && rAcc.id === acc.id) {
                    const bud = getEffectiveAmount(r, mk) || Number(r.amount || 0);
                    const spent = round2((r.history || []).filter(h => String(h.date || '').startsWith(mk)).reduce((s, h) => s + Number(h.amount || 0), 0));
                    items.push({ id: r.id, type: 'recurring', icon: r.emoji || '🔁', name: r.name, budget: bud, spent });
                }
            });

            (data.debts || []).forEach(d => {
                ensureDebtEntries(d);
                if (!d.includeInBudget || d.netBalance >= -0.005) return;
                const dAcc = resolveAccount(d, accIndex);
                if (dAcc && dAcc.id === acc.id) {
                    const bud = getDebtMonthBudget(d, mk);
                    const spent = round2((d.entries || []).filter(e => e.entryType === 'favor' && String(e.date || '').startsWith(mk)).reduce((s, e) => s + Number(e.amount || 0), 0));
                    items.push({ id: d.id, type: 'debt', icon: d.emoji || '🔄', name: d.name, budget: bud, spent });
                }
            });

            (data.loans || []).filter(l => l.includeInBudget && l.paidCount < l.installments).forEach(l => {
                const lAcc = resolveAccount(l, accIndex);
                if (lAcc && lAcc.id === acc.id) {
                    const bud = getEffectiveAmount(l, mk) || Number(l.installmentAmount || 0);
                    const spent = round2((l.payments || []).filter(p => String(p.date || '').startsWith(mk)).reduce((s, p) => s + Number(p.amount || 0), 0));
                    items.push({ id: l.id, type: 'loan', icon: l.emoji || '🏦', name: l.name, budget: bud, spent });
                }
            });

            (data.goals || []).filter(g => g.includeInBudget).forEach(g => {
                const gAcc = resolveAccount(g, accIndex);
                if (gAcc && gAcc.id === acc.id) {
                    const bud = getEffectiveAmount(g, mk) || Number(g.contribution || 0);
                    const spent = round2((g.contributions || []).filter(c => String(c.date || '').startsWith(mk)).reduce((s, c) => s + Number(c.amount || 0), 0));
                    items.push({ id: g.id, type: 'goal', icon: g.emoji || '🎯', name: g.name, budget: bud, spent });
                }
            });

            const commonExpenses = ((window.App && App.data && App.data.expenses) || []).filter(e => {
                const eAcc = resolveAccount(e, accIndex);
                return eAcc && eAcc.id === acc.id && String(e.date || '').startsWith(mk);
            });

            const totalBudget = round2(items.reduce((s, x) => s + x.budget, 0));
            const totalSpent = round2(items.reduce((s, x) => s + x.spent, 0) + commonExpenses.filter(e => e.status === 'pagado').reduce((s, e) => s + Number(e.amount || 0), 0));
            const remaining = round2(totalBudget - totalSpent);

            return { mk, items, totalBudget, totalSpent, remaining };
        }

        function movementTagLabel(m) {
            if (m.type === 'adjustment') return 'Ajuste';
            if (String(m.type || '').startsWith('transfer')) return 'Traspaso';
            if (m.category) return m.category;
            return m.amount >= 0 ? 'Ingreso' : 'Gasto';
        }

        function buildAccountModalHTML() {
            const curBal = round2(Number(acc.balance || 0));
            const otherAccounts = accounts.filter(a => a.id !== acc.id);
            const glSummary = isGL ? getGroceriesCommonBudgetSummary() : null;
            const glPct = glSummary && glSummary.totalBudget > 0
                ? Math.min(100, Math.round((glSummary.totalSpent / glSummary.totalBudget) * 100))
                : 0;

            const allAccMovs = data.movements
                .map((m, idx) => ({ m, idx, ts: parseDateTs(m.date) }))
                .filter(({ m }) => m.accountId === acc.id)
                .sort((a, b) => (b.ts - a.ts) || (a.idx - b.idx))
                .map(({ m }) => m);

            return `
            <div class="dv2-acc-header-card">
                <div>
                    <div class="dv2-acc-top-lbl">Saldo actual en cuenta</div>
                    <div class="dv2-acc-top-bal" style="color:${curBal < 0 ? 'var(--danger)' : 'var(--text)'}">${fmtMoney(curBal)}</div>
                    ${showAdjust ? `
                    <div class="dv2-acc-adj-inline">
                        <input type="number" step="0.01" class="dv2-input" id="dv2AccDirectBal" value="${curBal.toFixed(2)}" placeholder="Saldo real €">
                        <button type="button" class="btn btn-primary" id="dv2AccApplyBalBtn" style="height:34px;padding:0 12px;font-size:12px;">Guardar</button>
                    </div>` : ''}
                </div>
                <button type="button" class="dv2-mini-btn" id="dv2AccToggleAdjBtn" style="font-size:11.5px;">
                    <i class="fas fa-scale-balanced"></i> ${showAdjust ? 'Ocultar ajuste' : 'Cuadrar saldo'}
                </button>
            </div>

            ${isGL && glSummary ? `
            <div class="dv2-gl-banner">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                    <strong style="font-size:11.5px;text-transform:uppercase;letter-spacing:.4px;color:#059669;"><i class="fas fa-basket-shopping"></i> Presupuesto Común · ${fmtMonth(glSummary.mk)}</strong>
                    <span style="font-size:11px;font-weight:800;color:#059669;">${glPct}% usado</span>
                </div>
                <div class="dv2-gl-kpis">
                    <div class="dv2-gl-kpi">
                        <span>Presupuestado</span>
                        <strong>${fmtMoney(glSummary.totalBudget)}</strong>
                    </div>
                    <div class="dv2-gl-kpi">
                        <span>Gastado mes</span>
                        <strong style="color:${glSummary.totalSpent > glSummary.totalBudget ? 'var(--danger)' : 'var(--text)'}">${fmtMoney(glSummary.totalSpent)}</strong>
                    </div>
                    <div class="dv2-gl-kpi">
                        <span>Disponible</span>
                        <strong style="color:${glSummary.remaining < 0 ? 'var(--danger)' : '#10b981'}">${fmtMoney(glSummary.remaining)}</strong>
                    </div>
                </div>
                <div class="dv2-progress" style="margin:6px 0 8px;--dv2-accent:${glSummary.totalSpent > glSummary.totalBudget ? 'var(--danger)' : '#10b981'}">
                    <div class="dv2-progress-fill" style="width:${glPct}%"></div>
                </div>
                <div style="max-height:130px;overflow-y:auto;">
                    ${glSummary.items.length ? glSummary.items.map(it => `
                        <div class="dv2-gl-item">
                            <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;flex:1;">
                                <span>${renderIcon(it.icon, 14)}</span>
                                <span style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(it.name)}</span>
                            </span>
                            <span style="font-variant-numeric:tabular-nums;font-size:11.5px;color:var(--text-secondary);">
                                <strong>${fmtMoney(it.spent)}</strong> / ${fmtMoney(it.budget)}
                            </span>
                        </div>`).join('') : '<div style="font-size:11.5px;color:var(--text-muted);">No hay partidas de presupuesto vinculadas aún a esta cuenta.</div>'}
                </div>
            </div>` : ''}

            <div class="dv2-acc-simple-form">
                <div class="dv2-acc-mode-pills" id="dv2AccModePills">
                    <button type="button" class="dv2-acc-mode-pill out ${opMode === 'out' ? 'sel' : ''}" data-accmode="out">💸 Gasto</button>
                    <button type="button" class="dv2-acc-mode-pill in ${opMode === 'in' ? 'sel' : ''}" data-accmode="in">💰 Ingreso</button>
                    <button type="button" class="dv2-acc-mode-pill transfer ${opMode === 'transfer' ? 'sel' : ''}" data-accmode="transfer">🔁 Traspaso</button>
                </div>

                <div class="dv2-acc-big-num-row">
                    <div class="dv2-acc-num-box">
                        <input id="dv2AccOpAmt" type="number" step="0.01" min="0.01" placeholder="0,00">
                        <span>€</span>
                    </div>
                    <input class="dv2-input" id="dv2AccOpDate" type="date" value="${todayISO()}" style="height:42px;font-size:13px;">
                </div>

                ${opMode === 'transfer' ? `
                <div class="dv2-acc-concept-row">
                    <select class="dv2-select" id="dv2AccOpPeer" style="flex:1;">
                        ${otherAccounts.map(o => `<option value="${escapeHtml(o.id)}">Destino: ${escapeHtml(o.name)}</option>`).join('') || '<option value="">Sin otra cuenta</option>'}
                    </select>
                    <input class="dv2-input" id="dv2AccOpConcept" placeholder="Concepto (opcional)" style="flex:1.2;">
                    <button type="button" class="btn btn-primary" id="dv2AccOpSubmit" style="height:38px;padding:0 14px;white-space:nowrap;">
                        <i class="fas fa-right-left"></i> Transferir
                    </button>
                </div>` : `
                <div class="dv2-acc-concept-row">
                    <input class="dv2-input" id="dv2AccOpConcept" placeholder="Concepto (ej. Compra, Nómina, Bizum...)" style="flex:1;">
                    <button type="button" class="btn btn-primary" id="dv2AccOpSubmit" style="height:38px;padding:0 16px;white-space:nowrap;">
                        <i class="fas fa-plus"></i> Añadir
                    </button>
                </div>`}
            </div>

            <div>
                <div class="dv2-acc-mv-head">
                    <span>Movimientos en ${escapeHtml(acc.name)}</span>
                    <span>${allAccMovs.length} ${allAccMovs.length === 1 ? 'movimiento' : 'movimientos'}</span>
                </div>
                <div class="dv2-acc-mv-list">
                    ${allAccMovs.length ? allAccMovs.map(m => {
                        const isPos = m.amount >= 0;
                        const tag = movementTagLabel(m);
                        return `
                        <div class="dv2-acc-mv-row">
                            <span class="dv2-acc-mv-date">${fmtDate(m.date).replace(/\s+\d{4}$/, '')}</span>
                            <div class="dv2-acc-mv-concept">
                                <span class="dv2-acc-mv-title" title="${escapeHtml(m.concept)}">${escapeHtml(m.concept)}</span>
                                <span class="dv2-acc-mv-tag">${escapeHtml(tag)}</span>
                            </div>
                            <span class="dv2-acc-mv-amt" style="color:${isPos ? 'var(--success)' : 'var(--danger)'}">
                                ${isPos ? '+' : '−'}${fmtMoney(Math.abs(m.amount))}
                            </span>
                            <button type="button" class="dv2-acc-mv-del" data-acc-del-mv="${m.id}" title="Eliminar movimiento">
                                <i class="fas fa-trash-can"></i>
                            </button>
                        </div>`;
                    }).join('') : '<div class="dv2-empty" style="border:none;padding:18px;">Aún no hay movimientos registrados en esta cuenta</div>'}
                </div>
            </div>`;
        }

        const body = openModal(
            `<span style="display:inline-flex;align-items:center;gap:8px;">
                ${renderIcon(acc.icon || '🏦', 22)}
                <span>${escapeHtml(acc.name)}</span>
                <button type="button" class="dv2-acc-quick-btn" id="dv2AccFullEditBtn" title="Editar nombre o icono de la cuenta"><i class="fas fa-pen"></i></button>
             </span>`,
            '#2563eb',
            buildAccountModalHTML(),
            `<button type="button" class="btn" id="dv2AccDeleteBtn" style="background:color-mix(in srgb, var(--danger) 12%, var(--bg-card));color:var(--danger);border:1px solid color-mix(in srgb, var(--danger) 35%, transparent);margin-right:auto;">
                <i class="fas fa-trash-can"></i> Eliminar cuenta
             </button>
             <button type="button" class="btn btn-secondary" id="dv2AccModalClose">Cerrar</button>`
        );

        function refreshAccountModal(focusAmount) {
            body.innerHTML = buildAccountModalHTML();
            bindAccountModalEvents(focusAmount);
        }

        function bindAccountModalEvents(focusAmount) {
            body.querySelector('#dv2AccToggleAdjBtn')?.addEventListener('click', () => {
                showAdjust = !showAdjust;
                refreshAccountModal(false);
            });

            const balInp = body.querySelector('#dv2AccDirectBal');
            const applyBalBtn = body.querySelector('#dv2AccApplyBalBtn');

            const applyDirectBalance = () => {
                const newVal = round2(parseFloat(balInp.value));
                if (isNaN(newVal)) {
                    toast('Introduce un saldo válido', 'error');
                    return;
                }
                const oldVal = round2(Number(acc.balance || 0));
                const diff = round2(newVal - oldVal);
                if (Math.abs(diff) < 0.005) {
                    showAdjust = false;
                    refreshAccountModal(false);
                    return;
                }
                acc.balance = newVal;
                const mvId = uid('mv');
                data.movements.unshift({
                    id: mvId,
                    date: todayISO(),
                    concept: `Ajuste de saldo (${acc.name})`,
                    amount: diff,
                    type: 'adjustment',
                    accountId: acc.id,
                    module: 'Cuentas',
                    category: 'Ajuste',
                    link: { kind: 'adjustment', id: mvId }
                });
                saveData('account-balance-adjusted');
                showAdjust = false;
                renderAll();
                refreshAccountModal(false);
                toast(`Saldo ajustado (${diff > 0 ? '+' : '−'}${fmtMoney(Math.abs(diff))})`);
            };

            applyBalBtn?.addEventListener('click', applyDirectBalance);
            balInp?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    applyDirectBalance();
                }
            });

            body.querySelector('#dv2AccModePills')?.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-accmode]');
                if (!btn) return;
                opMode = btn.dataset.accmode;
                refreshAccountModal(true);
            });

            const submitAccOp = () => {
                const amt = round2(parseFloat(body.querySelector('#dv2AccOpAmt').value));
                const date = body.querySelector('#dv2AccOpDate').value || todayISO();
                const rawConcept = body.querySelector('#dv2AccOpConcept').value.trim();

                if (isNaN(amt) || amt <= 0) {
                    toast('Introduce un importe mayor que 0', 'error');
                    body.querySelector('#dv2AccOpAmt')?.focus();
                    return;
                }

                if (opMode === 'transfer') {
                    const peerId = body.querySelector('#dv2AccOpPeer')?.value || '';
                    const peerAcc = accounts.find(a => a.id === peerId);
                    if (!peerAcc) {
                        toast('Selecciona una cuenta destino válida', 'error');
                        return;
                    }
                    const concept = rawConcept || `Traspaso: ${acc.name} → ${peerAcc.name}`;
                    const transferId = uid('tr');

                    acc.balance = round2(Number(acc.balance || 0) - amt);
                    peerAcc.balance = round2(Number(peerAcc.balance || 0) + amt);

                    data.movements.unshift({
                        id: uid('mv'),
                        concept,
                        amount: amt,
                        type: 'transfer-in',
                        date,
                        accountId: peerAcc.id,
                        module: 'Cuentas',
                        category: 'Traspaso',
                        link: { kind: 'transfer', id: transferId, peerAccountId: acc.id }
                    });
                    data.movements.unshift({
                        id: uid('mv'),
                        concept,
                        amount: -amt,
                        type: 'transfer-out',
                        date,
                        accountId: acc.id,
                        module: 'Cuentas',
                        category: 'Traspaso',
                        link: { kind: 'transfer', id: transferId, peerAccountId: peerAcc.id }
                    });
                    saveData('transfer-registered');
                    renderAll();
                    refreshAccountModal(true);
                    toast(`Traspaso de ${fmtMoney(amt)} registrado`);
                    return;
                }

                const signedAmt = opMode === 'in' ? amt : -amt;
                const concept = rawConcept || (opMode === 'in' ? 'Ingreso' : 'Gasto');
                if (opMode === 'in') {
                    registerIncomeMovement({
                        date,
                        concept,
                        amount: amt,
                        accountId: acc.id,
                        module: 'Cuentas',
                        category: 'Ingreso'
                    });
                } else {
                    registerMovement({
                        date,
                        concept,
                        amount: signedAmt,
                        type: 'out',
                        accountId: acc.id,
                        module: 'Cuentas',
                        category: 'Gasto'
                    });
                }
                refreshAccountModal(true);
                toast(opMode === 'in' ? 'Ingreso añadido' : 'Gasto añadido');
            };

            body.querySelector('#dv2AccOpSubmit')?.addEventListener('click', submitAccOp);
            body.querySelectorAll('#dv2AccOpConcept, #dv2AccOpAmt').forEach(inpEl => {
                inpEl.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        submitAccOp();
                    }
                });
            });

            body.querySelectorAll('[data-acc-del-mv]').forEach(delBtn => {
                delBtn.addEventListener('click', () => {
                    const mvId = delBtn.dataset.accDelMv;
                    confirmDelete('¿Eliminar este movimiento y revertir su importe en el saldo de la cuenta?', () => {
                        deleteMovementById(mvId);
                        refreshAccountModal(false);
                        toast('Movimiento eliminado');
                    });
                });
            });

            if (focusAmount) {
                setTimeout(() => body.querySelector('#dv2AccOpAmt')?.focus(), 20);
            }
        }

        bindAccountModalEvents(true);
        body.parentElement.querySelector('#dv2AccFullEditBtn')?.addEventListener('click', () => {
            closeModal();
            openAccountEditor(acc.id);
        });
        body.parentElement.querySelector('#dv2AccDeleteBtn')?.addEventListener('click', () => {
            confirmDelete(`¿Eliminar la cuenta «${acc.name}»?`, () => {
                const idx = accounts.findIndex(x => x.id === acc.id);
                if (idx >= 0) accounts.splice(idx, 1);
                saveData('account-deleted');
                closeModal();
                renderAll();
                toast('Cuenta eliminada');
            });
        });
        body.parentElement.querySelector('#dv2AccModalClose').onclick = closeModal;
    }

    /* =========================================================
       EDITOR DE SUBCATEGORÍAS
       ========================================================= */
    const SUB_RP_FREQS = [
        { v: 'monthly', l: 'Mensual (÷ 1)' },
        { v: 'bimonthly', l: 'Bimestral (÷ 2)' },
        { v: 'quarterly', l: 'Trimestral (÷ 3)' },
        { v: 'semiannual', l: 'Semestral (÷ 6)' },
        { v: 'annual', l: 'Anual (÷ 12)' }
    ];

    function formatBusinessDayHint(iso) {
        if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'Día hábil automático si cae en finde';
        const adj = nextBusinessDay(iso);
        if (adj !== iso) {
            return `Cae en finde → cobro el ${fmtDate(adj)} (sig. día hábil)`;
        }
        return `Cobro el ${fmtDate(iso)} (día hábil)`;
    }

    function subcatEditorCardHTML(sub, withAccount) {
        const subId = (sub && sub.id) || uid('sub');
        const iconVal = (sub && sub.icon) || '🛒';
        const nameVal = (sub && sub.name) || '';
        const rp = sub && sub.recurringPayment && Number(sub.recurringPayment.amount) > 0
            ? sub.recurringPayment
            : null;
        const hasRp = !!rp;
        const rpDate = (rp && rp.date) || (sub && sub.baseDate) || todayISO();
        const rpAmt = rp ? Number(rp.amount) : '';
        const rpFreq = (rp && rp.frequency) || 'monthly';
        const effectiveBudget = hasRp
            ? calcSubRecurringMonthlyBudget({ amount: rpAmt, frequency: rpFreq })
            : (sub && sub.budgetAmount ? Number(sub.budgetAmount) : '');

        const accCell = withAccount
            ? `<select data-sub-acc title="Cuenta asociada">
                    <option value="">Heredar cuenta padre</option>
                    ${getAccounts().map(a => `<option value="${escapeHtml(a.id)}" ${a.id === ((sub && sub.accountId) || '') ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
               </select>`
            : '';

        const rpSummaryLabel = hasRp
            ? `${fmtMoney(rpAmt)} · ${periodLabel(rpFreq).toLowerCase()} · ${fmtDate(nextBusinessDay(rpDate))}`
            : '+ Pago recurrente';

        return `
        <div class="dv2-subcat-editor-card"
             data-sub-id="${escapeHtml(subId)}"
             data-has-rp="${hasRp ? '1' : '0'}"
             data-rp-date="${escapeHtml(rpDate)}"
             data-rp-amount="${rpAmt !== '' ? rpAmt : ''}"
             data-rp-freq="${escapeHtml(rpFreq)}">
            <div class="dv2-subcat-editor-top">
                <button type="button" class="icon-prev" data-sub-icon-btn title="Elegir símbolo o URL de imagen">${renderIcon(iconVal, 16)}</button>
                <input type="hidden" data-sub-icon value="${escapeHtml(iconVal)}">
                <input type="text" data-sub-name placeholder="Concepto (ej. Luz, Agua...)" value="${escapeHtml(nameVal)}">
                <input type="number" step="0.01" min="0" data-sub-budget placeholder="Presup. €/mes" value="${effectiveBudget !== '' ? effectiveBudget : ''}" ${hasRp ? 'disabled title="Bloqueado: calculado desde el pago recurrente"' : ''}>
                <button type="button" class="del" data-sub-del title="Eliminar"><i class="fas fa-times"></i></button>
            </div>
            <div class="dv2-subcat-editor-sub">
                ${accCell}
                <div style="display:inline-flex;align-items:center;gap:4px;margin-left:auto;">
                    <button type="button" class="dv2-subcat-rp-toggle ${hasRp ? 'active' : ''}" data-sub-rp-open title="Configurar pago recurrente (prorratea el presupuesto automáticamente)">
                        <i class="fas fa-rotate"></i>
                        <span data-sub-rp-label>${escapeHtml(rpSummaryLabel)}</span>
                    </button>
                    <button type="button" class="dv2-subcat-rp-clear" data-sub-rp-clear title="Quitar pago recurrente y desbloquear presupuesto" style="${hasRp ? '' : 'display:none;'}">
                        <i class="fas fa-xmark"></i>
                    </button>
                </div>
            </div>
        </div>`;
    }

    function openSubcatRecurringModal(row, onChanged) {
        const subName = (row.querySelector('[data-sub-name]')?.value || '').trim() || 'Subcategoría';
        const curDate = row.dataset.rpDate || todayISO();
        const curAmt = row.dataset.rpAmount || '';
        const curFreq = row.dataset.rpFreq || 'monthly';
        const hadRp = row.dataset.hasRp === '1';

        const subBody = openSubModal(
            `<span class="dv2-badge" style="background:#f59e0b"><i class="fas fa-rotate"></i></span> Pago recurrente · ${escapeHtml(subName)}`,
            `
            <div style="font-size:12px;color:var(--text-secondary);line-height:1.45;">
                Al activar un pago recurrente, el presupuesto mensual de esta subcategoría se calculará automáticamente dividiendo el importe del recibo entre su periodicidad.
            </div>
            <div class="dv2-row2">
                ${f('dv2SubRpDate', 'Fecha del pago', inp('dv2SubRpDate', { type: 'date', value: curDate }))}
                ${f('dv2SubRpAmt', 'Importe del recibo (€)', inp('dv2SubRpAmt', { type: 'number', step: '0.01', min: '0.01', placeholder: '0,00', value: curAmt }))}
            </div>
            ${f('dv2SubRpFreq', 'Periodicidad', sel('dv2SubRpFreq', SUB_RP_FREQS, curFreq))}
            <div class="dv2-info-box" style="flex-direction:column;align-items:stretch;gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="color:var(--text-muted);font-size:11.5px;">Presupuesto mensual prorrateado</span>
                    <strong id="dv2SubRpMonthlyPrev" style="font-size:15px;color:#d97706;">${fmtMoney(calcSubRecurringMonthlyBudget({ amount: curAmt, frequency: curFreq }))}/mes</strong>
                </div>
                <div id="dv2SubRpBdayHint" style="font-size:11px;color:var(--text-secondary);">${escapeHtml(formatBusinessDayHint(curDate))}</div>
            </div>`,
            `${hadRp ? `<button type="button" class="dv2-danger-link" id="dv2SubRpRemove"><i class="fas fa-trash-can"></i> Quitar pago recurrente</button>` : ''}
             <button type="button" class="btn btn-secondary" id="dv2SubRpCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2SubRpSave"><i class="fas fa-check"></i> Aplicar</button>`
        );

        const dateEl = subBody.querySelector('#dv2SubRpDate');
        const amtEl = subBody.querySelector('#dv2SubRpAmt');
        const freqEl = subBody.querySelector('#dv2SubRpFreq');
        const monthlyPrev = subBody.querySelector('#dv2SubRpMonthlyPrev');
        const bdayHint = subBody.querySelector('#dv2SubRpBdayHint');

        function refreshPreview() {
            const a = parseFloat(amtEl.value) || 0;
            const fr = freqEl.value || 'monthly';
            monthlyPrev.textContent = `${fmtMoney(calcSubRecurringMonthlyBudget({ amount: a, frequency: fr }))}/mes`;
            bdayHint.textContent = formatBusinessDayHint(dateEl.value);
        }

        dateEl.addEventListener('input', refreshPreview);
        amtEl.addEventListener('input', refreshPreview);
        freqEl.addEventListener('change', refreshPreview);

        function applyRecurringState(enabled, newDate, newAmt, newFreq) {
            const budgetInp = row.querySelector('[data-sub-budget]');
            const toggleBtn = row.querySelector('[data-sub-rp-open]');
            const labelSpan = row.querySelector('[data-sub-rp-label]');
            const clearBtn = row.querySelector('[data-sub-rp-clear]');

            if (enabled) {
                const monthly = calcSubRecurringMonthlyBudget({ amount: newAmt, frequency: newFreq });
                row.dataset.hasRp = '1';
                row.dataset.rpDate = newDate;
                row.dataset.rpAmount = String(newAmt);
                row.dataset.rpFreq = newFreq;
                if (budgetInp) {
                    budgetInp.value = monthly;
                    budgetInp.disabled = true;
                    budgetInp.title = 'Bloqueado: calculado desde el pago recurrente';
                }
                if (toggleBtn) toggleBtn.classList.add('active');
                if (labelSpan) labelSpan.textContent = `${fmtMoney(newAmt)} · ${periodLabel(newFreq).toLowerCase()} · ${fmtDate(nextBusinessDay(newDate))}`;
                if (clearBtn) clearBtn.style.display = 'inline-flex';
            } else {
                row.dataset.hasRp = '0';
                if (budgetInp) {
                    budgetInp.disabled = false;
                    budgetInp.removeAttribute('title');
                }
                if (toggleBtn) toggleBtn.classList.remove('active');
                if (labelSpan) labelSpan.textContent = '+ Pago recurrente';
                if (clearBtn) clearBtn.style.display = 'none';
            }
            if (typeof onChanged === 'function') onChanged();
        }

        subBody.parentElement.querySelector('#dv2SubRpCancel').onclick = closeSubModal;
        subBody.parentElement.querySelector('#dv2SubRpRemove')?.addEventListener('click', () => {
            applyRecurringState(false);
            closeSubModal();
        });
        subBody.parentElement.querySelector('#dv2SubRpSave').onclick = () => {
            const dt = dateEl.value || todayISO();
            const amt = round2(parseFloat(amtEl.value) || 0);
            const fr = freqEl.value || 'monthly';
            if (amt <= 0) {
                toast('Introduce un importe mayor que 0', 'error');
                return;
            }
            applyRecurringState(true, dt, amt, fr);
            closeSubModal();
        };
    }

    function subcatEditorHTML(item, withAccount) {
        const subcats = (item && item.subcategories) || [];
        return `
        <div class="dv2-subcat-editor" data-with-account="${withAccount ? '1' : '0'}">
            <div class="dv2-subcat-editor-head">
                <strong>Subcategorías (${subcats.length})</strong>
                <button type="button" class="dv2-mini-btn" data-add-subcat style="padding:4px 9px;font-size:11px"><i class="fas fa-plus"></i> Añadir</button>
            </div>
            <div data-subcat-list>
                ${subcats.map(sub => subcatEditorCardHTML(sub, withAccount)).join('')}
            </div>
        </div>`;
    }

    function bindSubcatEditor(container, onBudgetChange) {
        const editor = container.querySelector('.dv2-subcat-editor');
        if (!editor) return;
        const list = editor.querySelector('[data-subcat-list]');
        const withAccount = editor.dataset.withAccount === '1';

        const updateCount = () => {
            const h = editor.querySelector('.dv2-subcat-editor-head strong');
            if (h) h.textContent = `Subcategorías (${list.children.length})`;
            if (onBudgetChange) onBudgetChange();
        };

        editor.querySelector('[data-add-subcat]').onclick = () => {
            const tmp = document.createElement('div');
            tmp.innerHTML = subcatEditorCardHTML(null, withAccount);
            const row = tmp.firstElementChild;
            list.appendChild(row);
            updateCount();
        };

        list.addEventListener('click', (e) => {
            const row = e.target.closest('.dv2-subcat-editor-card');
            if (!row) return;
            if (e.target.closest('[data-sub-del]')) {
                row.remove();
                updateCount();
                return;
            }
            if (e.target.closest('[data-sub-rp-open]')) {
                openSubcatRecurringModal(row, onBudgetChange);
                return;
            }
            if (e.target.closest('[data-sub-rp-clear]')) {
                const budgetInp = row.querySelector('[data-sub-budget]');
                const toggleBtn = row.querySelector('[data-sub-rp-open]');
                const labelSpan = row.querySelector('[data-sub-rp-label]');
                const clearBtn = row.querySelector('[data-sub-rp-clear]');
                row.dataset.hasRp = '0';
                if (budgetInp) {
                    budgetInp.disabled = false;
                    budgetInp.removeAttribute('title');
                }
                if (toggleBtn) toggleBtn.classList.remove('active');
                if (labelSpan) labelSpan.textContent = '+ Pago recurrente';
                if (clearBtn) clearBtn.style.display = 'none';
                if (onBudgetChange) onBudgetChange();
                return;
            }
            if (e.target.closest('[data-sub-icon-btn]')) {
                const cur = row.querySelector('[data-sub-icon]').value;
                const subBody = openSubModal(
                    'Icono de subcategoría',
                    `<div class="dv2-field"><label>Elige un emoji o pega una URL de imagen</label>${emojiPicker('dv2SubEp', cur)}</div>`,
                    `<button type="button" class="btn btn-primary" id="dv2SubEpOk">Aceptar</button>`
                );
                bindEmojiPicker(subBody, 'dv2SubEp');
                subBody.parentElement.querySelector('#dv2SubEpOk').onclick = () => {
                    const picked = pickedEmoji(subBody, 'dv2SubEp');
                    row.querySelector('[data-sub-icon]').value = picked;
                    row.querySelector('[data-sub-icon-btn]').innerHTML = renderIcon(picked, 16);
                    closeSubModal();
                };
            }
        });

        list.addEventListener('input', (e) => {
            if (e.target.matches('[data-sub-budget]') && onBudgetChange) onBudgetChange();
        });
    }

    function collectSubcatsFromEditor(container, existingItem) {
        const list = container.querySelector('[data-subcat-list]');
        if (!list) return [];
        const mk = currentMonthKey();
        const prevSubs = (existingItem && existingItem.subcategories) || [];
        const accounts = getAccounts();
        return Array.from(list.children).map(row => {
            const id = row.dataset.subId || uid('sub');
            const name = row.querySelector('[data-sub-name]').value.trim();
            if (!name) return null;
            const icon = row.querySelector('[data-sub-icon]').value.trim() || '·';
            const hasRp = row.dataset.hasRp === '1' && Number(row.dataset.rpAmount) > 0;
            const recurringPayment = hasRp ? {
                amount: round2(Number(row.dataset.rpAmount) || 0),
                date: String(row.dataset.rpDate || todayISO()),
                frequency: String(row.dataset.rpFreq || 'monthly')
            } : null;
            const budgetAmount = hasRp
                ? calcSubRecurringMonthlyBudget(recurringPayment)
                : round2(parseFloat(row.querySelector('[data-sub-budget]').value) || 0);
            const accSel = row.querySelector('[data-sub-acc]');
            const accountId = accSel ? (accSel.value || '') : '';
            const accObj = accountId ? accounts.find(a => a.id === accountId) : null;
            const accountName = accObj ? accObj.name : '';
            const prev = prevSubs.find(s => s.id === id);
            const versions = prev && prev.versions ? { ...prev.versions } : {};
            versions[mk] = { ...(versions[mk] || {}), budgetAmount };
            if (hasRp && versions[mk]._manualOverride) delete versions[mk]._manualOverride;
            return {
                id,
                name,
                icon,
                budgetAmount,
                includeInBudget: prev ? (prev.includeInBudget !== false) : true,
                accountId,
                accountName,
                baseDate: recurringPayment ? recurringPayment.date : '',
                frequency: 'none',
                isEstimated: false,
                recurringPayment,
                versions
            };
        }).filter(Boolean);
    }

    /* =========================================================
       MODAL EDITOR DE CUENTA BANCARIA (CREAR / EDITAR NOMBRE E ICONO)
       ========================================================= */
    function openAccountEditor(editId) {
        const accounts = getAccounts();
        const a = editId ? accounts.find(x => x.id === editId) : null;

        const body = openModal(
            `<span class="dv2-badge" style="background:#2563eb"><i class="fas fa-building-columns"></i></span> ${a ? 'Editar cuenta' : 'Nueva cuenta bancaria'}`,
            '#2563eb',
            `
            ${f('dv2AccEp', 'Icono de la cuenta', emojiPicker('dv2AccEp', a ? (a.icon || '🏦') : '🏦'))}
            <div class="dv2-row2">
                ${f('dv2AccName', 'Nombre de la cuenta', inp('dv2AccName', { placeholder: 'Ej. BBVA, Revolut, Trade Republic...', value: a ? a.name : '' }))}
                ${f('dv2AccType', 'Tipo de cuenta', sel('dv2AccType', [
                    { v: 'corriente', l: 'Cuenta Corriente' },
                    { v: 'ahorro', l: 'Cuenta Ahorro' },
                    { v: 'inversion', l: 'Inversión / Broker' },
                    { v: 'efectivo', l: 'Efectivo' }
                ], a ? (a.type || 'corriente') : 'corriente'))}
            </div>
            ${!a ? f('dv2AccInitBal', 'Saldo inicial (€)', inp('dv2AccInitBal', { type: 'number', step: '0.01', value: '0.00' })) : ''}`,
            `<button type="button" class="btn btn-secondary" id="dv2AccEdCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2AccEdSave"><i class="fas fa-check"></i> ${a ? 'Guardar cambios' : 'Crear cuenta'}</button>`
        );

        bindEmojiPicker(body, 'dv2AccEp');
        body.parentElement.querySelector('#dv2AccEdCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2AccEdSave').onclick = () => {
            const name = body.querySelector('#dv2AccName').value.trim();
            if (!name) {
                toast('Escribe el nombre de la cuenta', 'error');
                return;
            }
            const icon = pickedEmoji(body, 'dv2AccEp') || '🏦';
            const type = body.querySelector('#dv2AccType').value || 'corriente';

            if (a) {
                a.name = name;
                a.icon = icon;
                a.type = type;
                saveData('account-updated');
                closeModal();
                renderAll();
                toast('Cuenta actualizada');
            } else {
                const initBal = round2(parseFloat(body.querySelector('#dv2AccInitBal').value) || 0);
                const newAcc = {
                    id: uid('acc'),
                    name,
                    icon,
                    type,
                    balance: initBal
                };
                accounts.push(newAcc);
                saveData('account-created');
                closeModal();
                renderAll();
                toast(`Cuenta «${name}» creada`, 'success');
            }
        };
    }

    /* =========================================================
       MODAL CALENDARIO HORIZONTE DE DISPONIBLE GLOBAL
       ========================================================= */
    function openHorizonCalendarModal() {
        const today = todayISO();
        const defaultSunday = getDefaultGlobalHorizonISO();
        const oneMonthIso = addMonths(today, 1);
        const maxIso = defaultSunday > oneMonthIso ? defaultSunday : oneMonthIso;
        let selectedIso = getEffectiveGlobalHorizonISO();
        if (selectedIso < today) selectedIso = today;
        if (selectedIso > maxIso) selectedIso = maxIso;

        const allUpcoming = pendingCommitments(maxIso).filter(c => {
            if (!c.dueDate || c.dueDate === '2099-12-31') return true;
            return c.dueDate <= maxIso;
        });

        const datesWithCharges = new Set(
            allUpcoming.map(c => (!c.dueDate || c.dueDate < today) ? today : c.dueDate)
        );

        const DOW_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
        const FULL_MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

        function getMonthsToRender() {
            const [y1, m1] = today.split('-').map(Number);
            const [y2, m2] = maxIso.split('-').map(Number);
            const list = [];
            let cy = y1;
            let cm = m1;
            while (cy < y2 || (cy === y2 && cm <= m2)) {
                list.push({ year: cy, month: cm });
                cm++;
                if (cm > 12) { cm = 1; cy++; }
            }
            return list;
        }

        function buildCalendarMonthsHTML() {
            return getMonthsToRender().map(({ year, month }) => {
                const firstDay = new Date(year, month - 1, 1);
                const startOffset = (firstDay.getDay() + 6) % 7;
                const daysInMonth = new Date(year, month, 0).getDate();
                const cells = [];

                for (let i = 0; i < startOffset; i++) {
                    cells.push('<div></div>');
                }
                for (let d = 1; d <= daysInMonth; d++) {
                    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                    const disabled = iso < today || iso > maxIso;
                    const isSelected = iso === selectedIso;
                    const isToday = iso === today;
                    const inRange = !disabled && iso >= today && iso <= selectedIso;
                    const hasDot = !disabled && datesWithCharges.has(iso);
                    const cls = [
                        'dv2-minical-day',
                        inRange ? 'in-range' : '',
                        isToday ? 'today' : '',
                        isSelected ? 'selected' : ''
                    ].filter(Boolean).join(' ');
                    cells.push(`
                        <button type="button" class="${cls}" data-cal-iso="${iso}" ${disabled ? 'disabled' : ''}>
                            ${d}
                            ${hasDot ? '<span class="dv2-minical-dot"></span>' : ''}
                        </button>`);
                }

                return `
                <div class="dv2-minical-month">
                    <div class="dv2-minical-month-title">${FULL_MONTHS[month - 1]} ${year}</div>
                    <div class="dv2-minical-grid">
                        ${DOW_LABELS.map(l => `<div class="dv2-minical-dow">${l}</div>`).join('')}
                        ${cells.join('')}
                    </div>
                </div>`;
            }).join('');
        }

        function buildHorizonBodyHTML() {
            const accIndex = buildAccountIndex();
            const globVal = availableGlobal('all', selectedIso);
            const deducted = getGlobalDeductedItems(selectedIso);
            const totalDeducted = round2(deducted.reduce((s, c) => s + Number(c.amount || 0), 0));
            const reserved = walletReservedBalance('all', accIndex);
            const daysDiff = Math.max(0, daysFromToday(selectedIso));

            const accBreakdown = accIndex.list.map(a => {
                const v = availableGlobal(a.id, selectedIso);
                return `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;border-radius:7px;background:var(--bg);font-size:12px;">
                    <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--text-secondary);">
                        ${renderIcon(a.icon || '🏦', 14)} ${escapeHtml(a.name)}
                    </span>
                    <strong style="font-variant-numeric:tabular-nums;color:${v < 0 ? 'var(--danger)' : 'var(--text)'}">${fmtMoney(v)}</strong>
                </div>`;
            }).join('');

            return `
            <div class="dv2-minical-presets">
                <button type="button" class="dv2-mini-btn" data-cal-preset="${today}"><i class="fas fa-bolt"></i> Hoy</button>
                <button type="button" class="dv2-mini-btn" data-cal-preset="${addDays(today, 7)}">+7 días</button>
                <button type="button" class="dv2-mini-btn" data-cal-preset="${defaultSunday}"><i class="fas fa-flag-checkered"></i> Últ. domingo mes (${fmtDate(defaultSunday)})</button>
                <button type="button" class="dv2-mini-btn" data-cal-preset="${maxIso}">Máximo (+1 mes)</button>
            </div>
            <div class="dv2-minical-months">${buildCalendarMonthsHTML()}</div>
            <div class="dv2-info-box" style="flex-direction:column;align-items:stretch;gap:8px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <div>
                        <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">Disponible Global al ${fmtDate(selectedIso)} (${daysDiff} ${daysDiff === 1 ? 'día' : 'días'})</div>
                        <div style="font-size:11px;color:var(--text-muted);">Descuenta ${fmtMoney(reserved)} en wallets + ${fmtMoney(totalDeducted)} en ${deducted.length} compromisos hasta esa fecha</div>
                    </div>
                    <strong style="font-size:20px;color:${globVal < 0 ? 'var(--danger)' : '#8b5cf6'}">${fmtMoney(globVal)}</strong>
                </div>
                ${accBreakdown ? `<div style="display:flex;flex-direction:column;gap:4px;border-top:1px dashed var(--border);padding-top:6px;">${accBreakdown}</div>` : ''}
            </div>
            ${deducted.length ? `
            <div style="max-height:140px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:6px 10px;background:var(--bg);">
                <div style="font-size:10px;font-weight:800;text-transform:uppercase;color:var(--text-muted);margin-bottom:4px;">Compromisos descontados hasta ${fmtDate(selectedIso)}</div>
                ${deducted.map(c => `
                    <div class="dv2-mov-line">
                        <span class="dv2-mov-date">${c.dueDate ? fmtDate(c.dueDate) : 'Sin fecha'}</span>
                        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(c.name)}</span>
                        <span class="dv2-neg">−${fmtMoney(c.amount)}</span>
                    </div>`).join('')}
            </div>` : ''}`;
        }

        const body = openModal(
            `<span class="dv2-badge" style="background:#8b5cf6"><i class="fas fa-calendar-days"></i></span> Horizonte de Disponible Global`,
            '#8b5cf6',
            buildHorizonBodyHTML(),
            `<button type="button" class="btn btn-secondary" id="dv2CalCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2CalApply"><i class="fas fa-check"></i> Aplicar fecha</button>`
        );

        function refreshCalBody() {
            body.innerHTML = buildHorizonBodyHTML();
            bindCalEvents();
        }

        function bindCalEvents() {
            body.querySelectorAll('[data-cal-iso]').forEach(btn => {
                btn.onclick = () => {
                    selectedIso = btn.dataset.calIso;
                    refreshCalBody();
                };
            });
            body.querySelectorAll('[data-cal-preset]').forEach(btn => {
                btn.onclick = () => {
                    let target = btn.dataset.calPreset;
                    if (target < today) target = today;
                    if (target > maxIso) target = maxIso;
                    selectedIso = target;
                    refreshCalBody();
                };
            });
        }

        bindCalEvents();
        body.parentElement.querySelector('#dv2CalCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2CalApply').onclick = () => {
            data.settings.globalHorizonDate = selectedIso;
            saveData('global-horizon-updated');
            closeModal();
            renderAll();
            toast(`Horizonte actualizado al ${fmtDate(selectedIso)}`);
        };
    }

    /* =========================================================
       MODALES DE WALLETS & LIBERAR SALDO
       ========================================================= */
    function openWalletModal(editId) {
        const w = editId ? data.wallets.find(x => x.id === editId) : null;
        const accounts = getAccounts();
        const mk = currentMonthKey();
        const hasSubcats = w && Array.isArray(w.subcategories) && w.subcategories.length > 0;
        const curBudget = w ? (hasSubcats ? walletBudgetAmount(w, mk) : Number(getEffectiveAmount(w, mk) || 0)) : 0;

        const body = openModal(
            `<span class="dv2-badge" style="background:#f59e0b"><i class="fas fa-wallet"></i></span> ${w ? 'Editar monedero' : 'Nuevo monedero'}`,
            '#f59e0b',
            `
            ${f('dv2WEp', 'Icono', emojiPicker('dv2WEp', w ? (w.emoji || '👛') : '👛'))}
            <div class="dv2-row2">
                ${f('dv2WName', 'Nombre del monedero', inp('dv2WName', { placeholder: 'Ej. Utilities, Groceries...', value: w ? w.name : '' }))}
                ${f('dv2WAcc', 'Cuenta asociada', sel('dv2WAcc', [{ v: '', l: 'Sin cuenta' }].concat(accounts.map(a => ({ v: a.id, l: a.name }))), w ? (w.accountId || '') : ''))}
            </div>
            <div class="dv2-budget-block">
                <label class="dv2-budget-switch-row">
                    <span class="dv2-switch">
                        <input type="checkbox" id="dv2WInclBudget" ${!w || w.includeInBudget ? 'checked' : ''}>
                        <span class="dv2-switch-slider"></span>
                    </span>
                    <span class="dv2-budget-switch-label">Incluir en Presupuesto mensual</span>
                    ${w ? `<button type="button" class="dv2-history-btn" id="dv2WVersionsBtn" title="Versiones mensuales" style="margin-left:auto;"><i class="fas fa-clock-rotate-left"></i></button>` : ''}
                </label>
                <div class="dv2-budget-amount-wrap" id="dv2WBudgetWrap" style="display:${!w || w.includeInBudget ? 'block' : 'none'};">
                    <span class="dv2-budget-amount-label" id="dv2WBudgetLabel">${hasSubcats ? 'Presupuesto total (suma automática de subcategorías)' : 'Presupuesto mensual (€)'}</span>
                    ${inp('dv2WBudgetAmt', { type: 'number', step: '0.01', min: '0', value: curBudget, disabled: hasSubcats ? 'disabled' : null })}
                </div>
            </div>
            ${subcatEditorHTML(w, true)}`,
            `${w ? `<button type="button" class="dv2-danger-link" id="dv2WDel"><i class="fas fa-trash-can"></i> Eliminar</button>` : ''}
             <button type="button" class="btn btn-secondary" id="dv2WCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2WSave"><i class="fas fa-check"></i> ${w ? 'Guardar' : 'Crear'}</button>`
        );

        bindEmojiPicker(body, 'dv2WEp');
        const wTgl = body.querySelector('#dv2WInclBudget');
        const wWrap = body.querySelector('#dv2WBudgetWrap');
        const wAmtInput = body.querySelector('#dv2WBudgetAmt');
        const wBudLabel = body.querySelector('#dv2WBudgetLabel');

        wTgl.onchange = () => {
            wWrap.style.display = wTgl.checked ? 'block' : 'none';
        };

        function syncWalletBudgetFromSubs() {
            const subRows = body.querySelectorAll('[data-subcat-list] .dv2-subcat-editor-card');
            if (subRows.length > 0) {
                let sum = 0;
                subRows.forEach(r => {
                    sum += round2(parseFloat(r.querySelector('[data-sub-budget]')?.value) || 0);
                });
                wAmtInput.value = round2(sum);
                wAmtInput.disabled = true;
                wBudLabel.textContent = 'Presupuesto total (suma automática de subcategorías)';
                if (sum > 0 && !w) {
                    wTgl.checked = true;
                    wWrap.style.display = 'block';
                }
            } else {
                wAmtInput.disabled = false;
                wBudLabel.textContent = 'Presupuesto mensual (€)';
            }
        }

        bindSubcatEditor(body, syncWalletBudgetFromSubs);

        if (w) {
            body.querySelector('#dv2WVersionsBtn')?.addEventListener('click', () => openVersionsModal(w.id));
            body.parentElement.querySelector('#dv2WDel').onclick = () => {
                confirmDelete(`¿Eliminar el monedero «${w.name}»?`, () => {
                    data.wallets = data.wallets.filter(x => x.id !== w.id);
                    saveData('wallet-deleted');
                    closeModal();
                    renderAll();
                    toast('Monedero eliminado');
                });
            };
        }

        body.parentElement.querySelector('#dv2WCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2WSave').onclick = () => {
            const name = body.querySelector('#dv2WName').value.trim();
            if (!name) {
                toast('Escribe el nombre del monedero', 'error');
                return;
            }
            const emoji = pickedEmoji(body, 'dv2WEp') || '👛';
            const accId = body.querySelector('#dv2WAcc').value || '';
            const accObj = accId ? accounts.find(a => a.id === accId) : null;
            const includeInBudget = wTgl.checked;
            const subcats = collectSubcatsFromEditor(body, w);
            const budgetAmount = subcats.length > 0
                ? round2(subcats.reduce((s, sc) => s + sc.budgetAmount, 0))
                : round2(parseFloat(wAmtInput.value) || 0);

            if (w) {
                w.name = name;
                w.emoji = emoji;
                w.accountId = accId || null;
                w.accountName = accObj ? accObj.name : '';
                w.includeInBudget = includeInBudget;
                w.budgetAmount = budgetAmount;
                w.subcategories = subcats;
                setVersionBudget(w, mk, budgetAmount, false);
                if (subcats.length > 0) recalcParentBudget(w, mk);
                saveData('wallet-updated');
                closeModal();
                renderAll();
                toast('Monedero actualizado');
            } else {
                const newW = {
                    id: uid('w'),
                    name,
                    emoji,
                    accountId: accId || null,
                    accountName: accObj ? accObj.name : '',
                    includeInBudget,
                    budgetAmount,
                    versions: { [mk]: { budgetAmount } },
                    subcategories: subcats,
                    plannedSplits: [],
                    movements: []
                };
                if (subcats.length > 0) recalcParentBudget(newW, mk);
                data.wallets.push(newW);
                saveData('wallet-created');
                closeModal();
                renderAll();
                toast(`Monedero «${name}» creado`, 'success');
            }
        };
    }

    function openWalletDetailModal(walletId, preselectedSubName) {
        const w = data.wallets.find(x => x.id === walletId);
        if (!w) return;
        const subs = w.subcategories || [];
        let activeSub = preselectedSubName || '';

        function buildWalletDetailHTML() {
            const mk = currentMonthKey();
            const curSubObj = activeSub ? subs.find(s => s.name === activeSub) : null;
            const bal = curSubObj ? subWalletBalance(w, curSubObj) : walletBalance(w);
            const spent = curSubObj ? subWalletSpent(w, curSubObj, mk) : walletSpentThisMonth(w, mk);
            const bud = curSubObj ? subWalletBudget(curSubObj, mk) : walletBudgetAmount(w, mk);

            const filteredMovs = (w.movements || [])
                .filter(m => !curSubObj || movementMatchesSubcat(m, curSubObj))
                .slice()
                .reverse();

            return `
            <div class="dv2-info-box">
                <div>
                    <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">
                        ${curSubObj ? `${escapeHtml(w.name)} · ${escapeHtml(curSubObj.name)}` : 'Saldo disponible en monedero'}
                    </div>
                    <div style="font-size:11.5px;color:var(--text-secondary);">Gastado este mes: <strong>${fmtMoney(spent)}</strong>${bud > 0 ? ` / ${fmtMoney(bud)}` : ''}</div>
                </div>
                <strong style="font-size:21px;color:${bal < 0 ? 'var(--danger)' : '#f59e0b'}">${fmtMoney(bal)}</strong>
            </div>

            ${subs.length ? `
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="dv2-miniwallet-pill ${!activeSub ? 'sel' : ''}" data-wd-sub="">Todo (${fmtMoney(walletBalance(w))})</button>
                ${subs.map(sc => `
                    <button type="button" class="dv2-miniwallet-pill ${activeSub === sc.name ? 'sel' : ''}" data-wd-sub="${escapeHtml(sc.name)}">
                        ${renderIcon(sc.icon || '·', 13)} ${escapeHtml(sc.name)} (${fmtMoney(subWalletBalance(w, sc))})
                    </button>
                `).join('')}
            </div>` : ''}

            <div class="dv2-debt-entry-bar">
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">Registrar movimiento</div>
                <div class="dv2-row3">
                    ${sel('dv2WdType', [
                        { v: 'out', l: '💸 Gasto (−)' },
                        { v: 'in', l: '💰 Recarga (+)' }
                    ], 'out')}
                    ${inp('dv2WdAmt', { type: 'number', step: '0.01', min: '0.01', placeholder: 'Importe (€)' })}
                    ${inp('dv2WdDate', { type: 'date', value: todayISO() })}
                </div>
                <div class="dv2-row2">
                    ${inp('dv2WdConcept', { placeholder: 'Concepto (ej. Compra, Recibo luz...)' })}
                    ${subs.length ? sel('dv2WdSubcat', [{ v: '', l: 'Subcategoría (opcional / reparto)' }].concat(subs.map(s => ({ v: s.name, l: s.name }))), activeSub) : '<div></div>'}
                </div>
                <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text-secondary);cursor:pointer;">
                    <input type="checkbox" id="dv2WdAffectBank" checked>
                    <span>Descontar/abonar también en la cuenta bancaria asociada</span>
                </label>
                <button type="button" class="btn btn-primary" id="dv2WdAddBtn" style="padding:8px 14px;font-size:12.5px;">
                    <i class="fas fa-plus"></i> Registrar en monedero
                </button>
            </div>

            <div>
                <div class="dv2-acc-mv-head">
                    <span>Movimientos (${filteredMovs.length})</span>
                </div>
                <div class="dv2-acc-mv-list" style="max-height:220px;">
                    ${filteredMovs.length ? filteredMovs.map(m => {
                        const isIn = m.type === 'in';
                        return `
                        <div class="dv2-acc-mv-row">
                            <span class="dv2-acc-mv-date">${fmtDate(m.date).replace(/\s+\d{4}$/, '')}</span>
                            <div class="dv2-acc-mv-concept">
                                <span class="dv2-acc-mv-title">${escapeHtml(m.concept)}</span>
                                ${m.subcategory ? `<span class="dv2-acc-mv-tag">${escapeHtml(m.subcategory)}</span>` : ''}
                            </div>
                            <span class="dv2-acc-mv-amt" style="color:${isIn ? 'var(--success)' : 'var(--danger)'}">
                                ${isIn ? '+' : '−'}${fmtMoney(Math.abs(m.amount))}
                            </span>
                            <button type="button" class="dv2-acc-mv-del" data-wd-del="${m.id}" title="Eliminar movimiento"><i class="fas fa-trash-can"></i></button>
                        </div>`;
                    }).join('') : '<div class="dv2-empty" style="border:none;padding:14px;">Sin movimientos registrados</div>'}
                </div>
            </div>`;
        }

        const body = openModal(
            `<span class="dv2-badge" style="background:#f59e0b">${renderIcon(w.emoji || '👛', 16)}</span> ${escapeHtml(w.name)}`,
            '#f59e0b',
            buildWalletDetailHTML(),
            `<button type="button" class="btn btn-secondary" id="dv2WdEditBtn"><i class="fas fa-pen"></i> Editar monedero</button>
             <button type="button" class="btn btn-primary" id="dv2WdClose">Cerrar</button>`
        );

        function refreshWalletDetail() {
            body.innerHTML = buildWalletDetailHTML();
            bindWalletDetailEvents();
        }

        function bindWalletDetailEvents() {
            body.querySelectorAll('[data-wd-sub]').forEach(btn => {
                btn.onclick = () => {
                    activeSub = btn.dataset.wdSub;
                    refreshWalletDetail();
                };
            });

            body.querySelector('#dv2WdAddBtn')?.addEventListener('click', () => {
                const type = body.querySelector('#dv2WdType').value;
                const amt = round2(parseFloat(body.querySelector('#dv2WdAmt').value));
                const date = body.querySelector('#dv2WdDate').value || todayISO();
                const concept = body.querySelector('#dv2WdConcept').value.trim();
                const subVal = body.querySelector('#dv2WdSubcat') ? body.querySelector('#dv2WdSubcat').value : activeSub;
                const affectBank = !!body.querySelector('#dv2WdAffectBank')?.checked;

                if (isNaN(amt) || amt <= 0) {
                    toast('Introduce un importe válido', 'error');
                    return;
                }

                addWalletMovement(w.id, amt, type, concept, date, subVal, { affectBank });

                renderAll();
                refreshWalletDetail();
                toast('Movimiento registrado');
            });

            body.querySelectorAll('[data-wd-del]').forEach(btn => {
                btn.onclick = () => {
                    const wmId = btn.dataset.wdDel;
                    const linkedMv = data.movements.find(m => m.link && m.link.wmId === wmId);
                    if (linkedMv) {
                        deleteMovementById(linkedMv.id);
                    } else {
                        w.movements = (w.movements || []).filter(m => m.id !== wmId);
                        saveData('wallet-mov-deleted');
                        renderAll();
                    }
                    refreshWalletDetail();
                    toast('Movimiento eliminado');
                };
            });
        }

        bindWalletDetailEvents();
        body.parentElement.querySelector('#dv2WdEditBtn').onclick = () => {
            closeModal();
            openWalletModal(w.id);
        };
        body.parentElement.querySelector('#dv2WdClose').onclick = closeModal;
    }

    function openReleaseWalletModal(preselectedWalletId) {
        const walletsWithBalance = data.wallets.filter(w => walletBalance(w) > 0.005);
        if (!walletsWithBalance.length) {
            toast('No hay monederos con saldo disponible para liberar', 'info');
            return;
        }
        const accounts = getAccounts();
        const initialW = preselectedWalletId
            ? (walletsWithBalance.find(w => w.id === preselectedWalletId) || walletsWithBalance[0])
            : walletsWithBalance[0];
        const initialAcc = resolveAccount(initialW) || accounts[0];

        const body = openModal(
            `<span class="dv2-badge" style="background:#f59e0b"><i class="fas fa-arrow-up-from-bracket"></i></span> Liberar saldo de monedero`,
            '#f59e0b',
            `
            <div style="font-size:12px;color:var(--text-secondary);line-height:1.45;">
                Libera dinero apartado en un monedero para que vuelva a estar disponible en tu cuenta bancaria.
            </div>
            ${f('dv2RelWallet', 'Monedero origen', sel('dv2RelWallet', walletsWithBalance.map(w => ({ v: w.id, l: `${w.name} (${fmtMoney(walletBalance(w))})` })), initialW.id))}
            <div class="dv2-row2">
                ${f('dv2RelAmt', 'Importe a liberar (€)', inp('dv2RelAmt', { type: 'number', step: '0.01', min: '0.01', value: walletBalance(initialW).toFixed(2) }))}
                ${f('dv2RelDate', 'Fecha', inp('dv2RelDate', { type: 'date', value: todayISO() }))}
            </div>
            ${f('dv2RelAcc', 'Cuenta donde queda disponible', sel('dv2RelAcc', [{ v: '', l: 'Sin abonar en cuenta (solo liberar reserva)' }].concat(accounts.map(a => ({ v: a.id, l: a.name }))), initialAcc ? initialAcc.id : ''))}
            ${f('dv2RelConcept', 'Concepto', inp('dv2RelConcept', { placeholder: 'Ej. Sobrante mensual, traspaso a liquidez...' }))}`,
            `<button type="button" class="btn btn-secondary" id="dv2RelCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2RelSave"><i class="fas fa-check"></i> Liberar saldo</button>`
        );

        const selW = body.querySelector('#dv2RelWallet');
        const inpAmt = body.querySelector('#dv2RelAmt');
        const selAcc = body.querySelector('#dv2RelAcc');

        selW.onchange = () => {
            const chosen = walletsWithBalance.find(w => w.id === selW.value);
            if (chosen) {
                inpAmt.value = walletBalance(chosen).toFixed(2);
                const linked = resolveAccount(chosen);
                if (linked) selAcc.value = linked.id;
            }
        };

        body.parentElement.querySelector('#dv2RelCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2RelSave').onclick = () => {
            const w = walletsWithBalance.find(x => x.id === selW.value);
            if (!w) return;
            const maxBal = walletBalance(w);
            const amt = round2(parseFloat(inpAmt.value));
            const date = body.querySelector('#dv2RelDate').value || todayISO();
            const accId = selAcc.value || '';
            const concept = body.querySelector('#dv2RelConcept').value.trim() || `Liberación de saldo · ${w.name}`;

            if (isNaN(amt) || amt <= 0 || amt > maxBal + 0.005) {
                toast(`Introduce un importe entre 0,01 € y ${fmtMoney(maxBal)}`, 'error');
                return;
            }

            w.movements = w.movements || [];
            const wmId = uid('wm');
            w.movements.push({
                id: wmId,
                date,
                concept,
                amount: amt,
                type: 'out',
                subcategory: ''
            });

            if (accId) {
                registerMovement({
                    date,
                    concept,
                    amount: amt,
                    type: 'in',
                    accountId: accId,
                    module: 'Wallets',
                    category: w.name,
                    link: { kind: 'wallet', id: w.id, wmId }
                });
            } else {
                data.movements.unshift({
                    id: uid('mv'),
                    date,
                    concept,
                    amount: amt,
                    type: 'allocation',
                    accountId: null,
                    module: 'Wallets',
                    category: w.name,
                    link: { kind: 'wallet', id: w.id, wmId, noBankImpact: true, note: 'Saldo liberado' }
                });
                saveData('wallet-released');
                renderAll();
            }

            closeModal();
            toast(`Liberados ${fmtMoney(amt)} de ${w.name}`, 'success');
        };
    }

    /* =========================================================
       MODALES DE DEBTS (NUEVA DEUDA, DETALLE CON APUNTES, SALDAR)
       ========================================================= */
    function openDebtModal(editId) {
        const d = editId ? data.debts.find(x => x.id === editId) : null;
        if (d) ensureDebtEntries(d);
        const accounts = getAccounts();
        const mk = currentMonthKey();
        const curBudget = d ? getDebtMonthBudget(d, mk) : 0;

        const body = openModal(
            `<span class="dv2-badge" style="background:#ef4444"><i class="fas fa-handshake"></i></span> ${d ? 'Editar deuda' : 'Nueva deuda'}`,
            '#ef4444',
            `
            ${f('dv2DEp', 'Icono', emojiPicker('dv2DEp', d ? (d.emoji || '🔄') : '🔄'))}
            <div class="dv2-row2">
                ${f('dv2DName', 'Persona o concepto', inp('dv2DName', { placeholder: 'Ej. Cena amigos, Familiar...', value: d ? d.name : '' }))}
                ${f('dv2DAcc', 'Cuenta asociada', sel('dv2DAcc', [{ v: '', l: 'Sin cuenta' }].concat(accounts.map(a => ({ v: a.id, l: a.name }))), d ? (d.accountId || '') : ''))}
            </div>
            ${!d ? `
            <div class="dv2-row2">
                ${f('dv2DKind', 'Tipo inicial', sel('dv2DKind', [
                    { v: 'against', l: 'Yo debo (en contra)' },
                    { v: 'favor', l: 'Me deben (a favor)' }
                ], 'against'))}
                ${f('dv2DInitAmt', 'Importe inicial (€)', inp('dv2DInitAmt', { type: 'number', step: '0.01', min: '0', value: '0.00' }))}
            </div>` : ''}
            ${f('dv2DDue', 'Fecha límite (opcional)', inp('dv2DDue', { type: 'date', value: d ? (d.dueDate || '') : '' }))}
            <div class="dv2-budget-block">
                <label class="dv2-budget-switch-row">
                    <span class="dv2-switch">
                        <input type="checkbox" id="dv2DInclBudget" ${!d || d.includeInBudget ? 'checked' : ''}>
                        <span class="dv2-switch-slider"></span>
                    </span>
                    <span class="dv2-budget-switch-label">Incluir en Presupuesto mensual</span>
                    ${d ? `<button type="button" class="dv2-history-btn" id="dv2DVersionsBtn" title="Versiones mensuales" style="margin-left:auto;"><i class="fas fa-clock-rotate-left"></i></button>` : ''}
                </label>
                <div class="dv2-budget-amount-wrap" id="dv2DBudgetWrap" style="display:${!d || d.includeInBudget ? 'block' : 'none'};">
                    <span class="dv2-budget-amount-label">Cuota mensual en presupuesto (€, 0 = total adeudado)</span>
                    ${inp('dv2DBudgetAmt', { type: 'number', step: '0.01', min: '0', value: curBudget })}
                </div>
            </div>`,
            `${d ? `<button type="button" class="dv2-danger-link" id="dv2DDel"><i class="fas fa-trash-can"></i> Eliminar</button>` : ''}
             <button type="button" class="btn btn-secondary" id="dv2DCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2DSave"><i class="fas fa-check"></i> ${d ? 'Guardar' : 'Crear'}</button>`
        );

        bindEmojiPicker(body, 'dv2DEp');
        const dTgl = body.querySelector('#dv2DInclBudget');
        const dWrap = body.querySelector('#dv2DBudgetWrap');
        dTgl.onchange = () => { dWrap.style.display = dTgl.checked ? 'block' : 'none'; };

        if (d) {
            body.querySelector('#dv2DVersionsBtn')?.addEventListener('click', () => openVersionsModal(d.id));
            body.parentElement.querySelector('#dv2DDel').onclick = () => {
                confirmDelete(`¿Eliminar la deuda «${d.name}»?`, () => {
                    data.debts = data.debts.filter(x => x.id !== d.id);
                    saveData('debt-deleted');
                    closeModal();
                    renderAll();
                    toast('Deuda eliminada');
                });
            };
        }

        body.parentElement.querySelector('#dv2DCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2DSave').onclick = () => {
            const name = body.querySelector('#dv2DName').value.trim();
            if (!name) {
                toast('Escribe el nombre de la deuda', 'error');
                return;
            }
            const emoji = pickedEmoji(body, 'dv2DEp') || '🔄';
            const accId = body.querySelector('#dv2DAcc').value || '';
            const accObj = accId ? accounts.find(a => a.id === accId) : null;
            const dueDate = body.querySelector('#dv2DDue').value || '';
            const includeInBudget = dTgl.checked;
            const budgetAmount = round2(parseFloat(body.querySelector('#dv2DBudgetAmt').value) || 0);

            if (d) {
                d.name = name;
                d.emoji = emoji;
                d.accountId = accId || null;
                d.accountName = accObj ? accObj.name : '';
                d.dueDate = dueDate;
                d.includeInBudget = includeInBudget;
                d.budgetAmount = budgetAmount;
                setVersionBudget(d, mk, budgetAmount, false);
                recalcDebtTotals(d);
                saveData('debt-updated');
                closeModal();
                renderAll();
                toast('Deuda actualizada');
            } else {
                const kind = body.querySelector('#dv2DKind').value;
                const initAmt = round2(parseFloat(body.querySelector('#dv2DInitAmt').value) || 0);
                const newDebt = {
                    id: uid('debt'),
                    name,
                    emoji,
                    accountId: accId || null,
                    accountName: accObj ? accObj.name : '',
                    dueDate,
                    includeInBudget,
                    budgetAmount: budgetAmount || (kind === 'against' ? initAmt : 0),
                    versions: { [mk]: { budgetAmount: budgetAmount || (kind === 'against' ? initAmt : 0) } },
                    subcategories: [],
                    plannedSplits: [],
                    entries: initAmt > 0 ? [{
                        id: uid('de'),
                        entryType: kind,
                        date: todayISO(),
                        concept: name,
                        amount: initAmt,
                        accountId: accId,
                        affectsAccount: false,
                        movementId: null
                    }] : []
                };
                recalcDebtTotals(newDebt);
                data.debts.push(newDebt);
                saveData('debt-created');
                closeModal();
                renderAll();
                toast(`Deuda «${name}» creada`, 'success');
            }
        };
    }

    function openDebtDetailModal(debtId) {
        const d = data.debts.find(x => x.id === debtId);
        if (!d) return;
        ensureDebtEntries(d);
        const accounts = getAccounts();
        let entryMode = 'favor';

        function buildDebtDetailHTML() {
            ensureDebtEntries(d);
            const net = d.netBalance;
            const netColor = net < -0.005 ? '#ef4444' : net > 0.005 ? '#0ea5e9' : 'var(--success)';
            const entries = (d.entries || []).slice().reverse();

            return `
            <div class="dv2-debt-scoreboard">
                <div class="dv2-debt-kpi-box">
                    <div class="dv2-debt-kpi-lbl">En contra (−)</div>
                    <div class="dv2-debt-kpi-num" style="color:#ef4444;">${fmtMoney(d.totalAgainst)}</div>
                </div>
                <div class="dv2-debt-kpi-box">
                    <div class="dv2-debt-kpi-lbl">A favor (+)</div>
                    <div class="dv2-debt-kpi-num" style="color:#0ea5e9;">${fmtMoney(d.totalFavor)}</div>
                </div>
                <div class="dv2-debt-kpi-box">
                    <div class="dv2-debt-kpi-lbl">Saldo neto</div>
                    <div class="dv2-debt-kpi-num" style="color:${netColor};">${fmtSignedMoney(net)}</div>
                </div>
            </div>

            <div class="dv2-debt-entry-bar">
                <div class="dv2-debt-entry-modes">
                    <button type="button" class="dv2-debt-emode-btn favor ${entryMode === 'favor' ? 'sel' : ''}" data-de-mode="favor">✅ Pago / A favor (+)</button>
                    <button type="button" class="dv2-debt-emode-btn against ${entryMode === 'against' ? 'sel' : ''}" data-de-mode="against">📌 Cargo / En contra (−)</button>
                </div>
                <div class="dv2-row3">
                    ${inp('dv2DeAmt', { type: 'number', step: '0.01', min: '0.01', placeholder: 'Importe (€)' })}
                    ${inp('dv2DeDate', { type: 'date', value: todayISO() })}
                    ${sel('dv2DeAcc', [{ v: '', l: 'Sin afectar banco' }].concat(accounts.map(a => ({ v: a.id, l: a.name }))), d.accountId || '')}
                </div>
                <div class="dv2-acc-concept-row">
                    ${inp('dv2DeConcept', { placeholder: 'Concepto (ej. Bizum devolución, parte cena...)', style: 'flex:1;' })}
                    <button type="button" class="btn btn-primary" id="dv2DeAddBtn" style="height:38px;padding:0 14px;white-space:nowrap;">
                        <i class="fas fa-plus"></i> Añadir
                    </button>
                </div>
            </div>

            <div>
                <div class="dv2-acc-mv-head">
                    <span>Extracto de apuntes (${entries.length})</span>
                </div>
                <div style="max-height:220px;overflow-y:auto;">
                    ${entries.length ? entries.map(e => {
                        const isFav = e.entryType === 'favor';
                        return `
                        <div class="dv2-debt-timeline-row">
                            <span class="dv2-debt-tbadge ${isFav ? 'favor' : 'against'}">${isFav ? '+ A favor' : '− En contra'}</span>
                            <div style="flex:1;min-width:0;">
                                <div style="font-weight:700;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(e.concept || 'Apunte')}</div>
                                <div style="font-size:10.5px;color:var(--text-muted);">${fmtDate(e.date)}</div>
                            </div>
                            <strong style="color:${isFav ? '#0ea5e9' : '#ef4444'};font-variant-numeric:tabular-nums;">${isFav ? '+' : '−'}${fmtMoney(e.amount)}</strong>
                            <button type="button" class="dv2-acc-mv-del" data-de-del="${e.id}" title="Eliminar apunte"><i class="fas fa-trash-can"></i></button>
                        </div>`;
                    }).join('') : '<div class="dv2-empty">Sin apuntes registrados</div>'}
                </div>
            </div>`;
        }

        const body = openModal(
            `<span class="dv2-badge" style="background:#ef4444">${renderIcon(d.emoji || '🔄', 16)}</span> ${escapeHtml(d.name)}`,
            '#ef4444',
            buildDebtDetailHTML(),
            `<button type="button" class="btn btn-secondary" id="dv2DdEditBtn"><i class="fas fa-pen"></i> Editar</button>
             <button type="button" class="btn btn-primary" id="dv2DdClose">Cerrar</button>`
        );

        function refreshDebtDetail() {
            body.innerHTML = buildDebtDetailHTML();
            bindDebtDetailEvents();
        }

        function bindDebtDetailEvents() {
            body.querySelectorAll('[data-de-mode]').forEach(btn => {
                btn.onclick = () => {
                    entryMode = btn.dataset.deMode;
                    refreshDebtDetail();
                };
            });

            body.querySelector('#dv2DeAddBtn')?.addEventListener('click', () => {
                const amt = round2(parseFloat(body.querySelector('#dv2DeAmt').value));
                const date = body.querySelector('#dv2DeDate').value || todayISO();
                const accId = body.querySelector('#dv2DeAcc').value || '';
                const concept = body.querySelector('#dv2DeConcept').value.trim() || (entryMode === 'favor' ? `Abono · ${d.name}` : `Cargo · ${d.name}`);

                if (isNaN(amt) || amt <= 0) {
                    toast('Introduce un importe válido', 'error');
                    return;
                }

                const deId = uid('de');
                const signed = entryMode === 'favor' ? amt : -amt;
                const mv = registerMovement({
                    date,
                    concept,
                    amount: signed,
                    type: entryMode === 'favor' ? 'in' : 'out',
                    accountId: accId || null,
                    module: 'Deudas',
                    category: d.name,
                    link: { kind: 'debt', id: d.id, entryId: deId, noBankImpact: !accId }
                });

                d.entries = d.entries || [];
                d.entries.push({
                    id: deId,
                    entryType: entryMode,
                    date,
                    concept,
                    amount: amt,
                    accountId: accId,
                    affectsAccount: !!accId,
                    movementId: mv ? mv.id : null
                });
                recalcDebtTotals(d);
                saveData('debt-entry-added');
                renderAll();
                refreshDebtDetail();
                toast('Apunte registrado');
            });

            body.querySelectorAll('[data-de-del]').forEach(btn => {
                btn.onclick = () => {
                    const entryId = btn.dataset.deDel;
                    const entry = (d.entries || []).find(x => x.id === entryId);
                    if (!entry) return;
                    const linkedMv = (entry.movementId && data.movements.find(m => m.id === entry.movementId))
                        || data.movements.find(m => m.link && m.link.kind === 'debt' && m.link.entryId === entryId);
                    if (linkedMv) {
                        deleteMovementById(linkedMv.id);
                    } else {
                        d.entries = (d.entries || []).filter(x => x.id !== entryId);
                        recalcDebtTotals(d);
                        saveData('debt-entry-deleted');
                        renderAll();
                    }
                    refreshDebtDetail();
                    toast('Apunte eliminado');
                };
            });
        }

        bindDebtDetailEvents();
        body.parentElement.querySelector('#dv2DdEditBtn').onclick = () => {
            closeModal();
            openDebtModal(d.id);
        };
        body.parentElement.querySelector('#dv2DdClose').onclick = closeModal;
    }

    function openSettleDebtModal(debtId) {
        const d = data.debts.find(x => x.id === debtId);
        if (!d) return;
        ensureDebtEntries(d);
        if (Math.abs(d.netBalance) < 0.005) return;

        const isOwed = d.netBalance < 0;
        const absAmt = round2(Math.abs(d.netBalance));
        const accounts = getAccounts();
        const linkedAcc = resolveAccount(d);

        const body = openModal(
            `<span class="dv2-badge" style="background:var(--success)"><i class="fas fa-check"></i></span> Saldar deuda · ${escapeHtml(d.name)}`,
            'var(--success)',
            `
            <div class="dv2-info-box">
                <span>${isOwed ? 'Importe que devuelves' : 'Importe que recibes'}</span>
                <strong style="font-size:18px;color:${isOwed ? '#ef4444' : '#0ea5e9'}">${fmtMoney(absAmt)}</strong>
            </div>
            <div class="dv2-row2">
                ${f('dv2SettleDate', 'Fecha', inp('dv2SettleDate', { type: 'date', value: todayISO() }))}
                ${f('dv2SettleAcc', 'Cuenta bancaria', sel('dv2SettleAcc', [{ v: '', l: 'Sin afectar banco' }].concat(accounts.map(a => ({ v: a.id, l: a.name }))), linkedAcc ? linkedAcc.id : ''))}
            </div>`,
            `<button type="button" class="btn btn-secondary" id="dv2SettleCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2SettleSave"><i class="fas fa-check"></i> Confirmar liquidación</button>`
        );

        body.parentElement.querySelector('#dv2SettleCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2SettleSave').onclick = () => {
            const date = body.querySelector('#dv2SettleDate').value || todayISO();
            const accId = body.querySelector('#dv2SettleAcc').value || '';
            const entryType = isOwed ? 'favor' : 'against';
            const concept = `Liquidación · ${d.name}`;
            const deId = uid('de');

            const signed = isOwed ? -absAmt : absAmt;
            const mv = registerMovement({
                date,
                concept,
                amount: signed,
                type: isOwed ? 'out' : 'in',
                accountId: accId || null,
                module: 'Deudas',
                category: d.name,
                link: { kind: 'debt', id: d.id, entryId: deId, noBankImpact: !accId }
            });

            d.entries.push({
                id: deId,
                entryType,
                date,
                concept,
                amount: absAmt,
                accountId: accId,
                affectsAccount: !!accId,
                movementId: mv ? mv.id : null
            });
            recalcDebtTotals(d);
            saveData('debt-settled');
            closeModal();
            renderAll();
            toast(`Deuda «${d.name}» saldada`, 'success');
        };
    }

    /* =========================================================
       MODALES DE LOANS (PRÉSTAMOS CON CÁLCULO BIDIRECCIONAL)
       ========================================================= */
    function openLoanModal(editId) {
        const l = editId ? data.loans.find(x => x.id === editId) : null;
        const accounts = getAccounts();
        const mk = currentMonthKey();
        const initInst = l ? Number(l.installments || 12) : 12;
        const initPaid = l ? Number(l.paidCount || 0) : 0;
        const initCuota = l ? Number(l.installmentAmount || 0) : 0;
        const initFinanced = l ? Number(l.financed || round2(initInst * initCuota)) : 0;
        const curBudget = l ? Number(getEffectiveAmount(l, mk) || initCuota) : 0;

        const body = openModal(
            `<span class="dv2-badge" style="background:#8b5cf6"><i class="fas fa-landmark"></i></span> ${l ? 'Editar préstamo' : 'Nuevo préstamo'}`,
            '#8b5cf6',
            `
            ${f('dv2LEp', 'Icono', emojiPicker('dv2LEp', l ? (l.emoji || '🏦') : '🏦'))}
            <div class="dv2-row2">
                ${f('dv2LName', 'Nombre del préstamo', inp('dv2LName', { placeholder: 'Ej. Coche, Reforma...', value: l ? l.name : '' }))}
                ${f('dv2LAcc', 'Cuenta asociada', sel('dv2LAcc', [{ v: '', l: 'Sin cuenta' }].concat(accounts.map(a => ({ v: a.id, l: a.name }))), l ? (l.accountId || '') : ''))}
            </div>
            <div class="dv2-row2">
                ${f('dv2LCuota', 'Cuota mensual (€)', inp('dv2LCuota', { type: 'number', step: '0.01', min: '0', value: initCuota }))}
                ${f('dv2LInst', 'Nº total de cuotas', inp('dv2LInst', { type: 'number', step: '1', min: '1', value: initInst }))}
            </div>
            <div class="dv2-row2">
                ${f('dv2LFinanced', 'Importe financiado (€)', inp('dv2LFinanced', { type: 'number', step: '0.01', min: '0', value: initFinanced }))}
                ${f('dv2LPaid', 'Cuotas pagadas', inp('dv2LPaid', { type: 'number', step: '1', min: '0', value: initPaid }))}
            </div>
            <div class="dv2-info-box">
                <span style="color:var(--text-muted);font-size:11.5px;">Capital pendiente estimado</span>
                <strong id="dv2LPendingPrev" style="color:#8b5cf6;font-size:15px;">${fmtMoney(round2((initInst - initPaid) * initCuota))}</strong>
            </div>
            ${f('dv2LNext', 'Fecha próximo recibo', inp('dv2LNext', { type: 'date', value: l ? (l.nextDate || '') : todayISO() }))}
            <div class="dv2-budget-block">
                <label class="dv2-budget-switch-row">
                    <span class="dv2-switch">
                        <input type="checkbox" id="dv2LInclBudget" ${!l || l.includeInBudget ? 'checked' : ''}>
                        <span class="dv2-switch-slider"></span>
                    </span>
                    <span class="dv2-budget-switch-label">Incluir en Presupuesto mensual</span>
                    ${l ? `<button type="button" class="dv2-history-btn" id="dv2LVersionsBtn" title="Versiones mensuales" style="margin-left:auto;"><i class="fas fa-clock-rotate-left"></i></button>` : ''}
                </label>
                <div class="dv2-budget-amount-wrap" id="dv2LBudgetWrap" style="display:${!l || l.includeInBudget ? 'block' : 'none'};">
                    <span class="dv2-budget-amount-label">Importe en presupuesto (€/mes)</span>
                    ${inp('dv2LBudgetAmt', { type: 'number', step: '0.01', min: '0', value: curBudget })}
                </div>
            </div>
            ${subcatEditorHTML(l, false)}`,
            `${l ? `<button type="button" class="dv2-danger-link" id="dv2LDel"><i class="fas fa-trash-can"></i> Eliminar</button>` : ''}
             <button type="button" class="btn btn-secondary" id="dv2LCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2LSave"><i class="fas fa-check"></i> ${l ? 'Guardar' : 'Crear'}</button>`
        );

        bindEmojiPicker(body, 'dv2LEp');
        const inpCuota = body.querySelector('#dv2LCuota');
        const inpInst = body.querySelector('#dv2LInst');
        const inpFin = body.querySelector('#dv2LFinanced');
        const inpPaid = body.querySelector('#dv2LPaid');
        const pendPrev = body.querySelector('#dv2LPendingPrev');
        const lTgl = body.querySelector('#dv2LInclBudget');
        const lWrap = body.querySelector('#dv2LBudgetWrap');
        const lBudAmt = body.querySelector('#dv2LBudgetAmt');

        lTgl.onchange = () => { lWrap.style.display = lTgl.checked ? 'block' : 'none'; };

        function updateLoanPendingPreview() {
            const c = round2(parseFloat(inpCuota.value) || 0);
            const n = Math.max(1, parseInt(inpInst.value, 10) || 1);
            const p = Math.min(n, Math.max(0, parseInt(inpPaid.value, 10) || 0));
            pendPrev.textContent = fmtMoney(round2((n - p) * c));
        }

        inpCuota.oninput = () => {
            const c = parseFloat(inpCuota.value) || 0;
            const n = Math.max(1, parseInt(inpInst.value, 10) || 1);
            inpFin.value = round2(c * n);
            if (!l) lBudAmt.value = round2(c);
            updateLoanPendingPreview();
        };
        inpInst.oninput = () => {
            const c = parseFloat(inpCuota.value) || 0;
            const n = Math.max(1, parseInt(inpInst.value, 10) || 1);
            inpFin.value = round2(c * n);
            updateLoanPendingPreview();
        };
        inpFin.oninput = () => {
            const fin = parseFloat(inpFin.value) || 0;
            const n = Math.max(1, parseInt(inpInst.value, 10) || 1);
            const c = round2(fin / n);
            inpCuota.value = c;
            if (!l) lBudAmt.value = c;
            updateLoanPendingPreview();
        };
        inpPaid.oninput = updateLoanPendingPreview;

        bindSubcatEditor(body);

        if (l) {
            body.querySelector('#dv2LVersionsBtn')?.addEventListener('click', () => openVersionsModal(l.id));
            body.parentElement.querySelector('#dv2LDel').onclick = () => {
                confirmDelete(`¿Eliminar el préstamo «${l.name}»?`, () => {
                    data.loans = data.loans.filter(x => x.id !== l.id);
                    saveData('loan-deleted');
                    closeModal();
                    renderAll();
                    toast('Préstamo eliminado');
                });
            };
        }

        body.parentElement.querySelector('#dv2LCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2LSave').onclick = () => {
            const name = body.querySelector('#dv2LName').value.trim();
            if (!name) {
                toast('Escribe el nombre del préstamo', 'error');
                return;
            }
            const emoji = pickedEmoji(body, 'dv2LEp') || '🏦';
            const accId = body.querySelector('#dv2LAcc').value || '';
            const accObj = accId ? accounts.find(a => a.id === accId) : null;
            const qi = round2(parseFloat(inpCuota.value) || 0);
            const installments = Math.max(1, parseInt(inpInst.value, 10) || 1);
            const paidCount = Math.min(installments, Math.max(0, parseInt(inpPaid.value, 10) || 0));
            const financed = round2(parseFloat(inpFin.value) || round2(qi * installments));
            const nextDate = body.querySelector('#dv2LNext').value || '';
            const isIncl = lTgl.checked;
            const amtRaw = lBudAmt.value;
            const subcats = collectSubcatsFromEditor(body, l || { subcategories: [] });
            const budgetAmount = subcats.length > 0
                ? round2(subcats.reduce((s, sc) => s + sc.budgetAmount, 0))
                : (isIncl ? (round2(parseFloat(amtRaw)) || qi) : 0);

            if (l) {
                l.name = name;
                l.emoji = emoji;
                l.accountId = accId || null;
                l.accountName = accObj ? accObj.name : '';
                l.installmentAmount = qi;
                l.installments = installments;
                l.paidCount = paidCount;
                l.financed = financed;
                l.nextDate = nextDate;
                l.includeInBudget = isIncl;
                l.budgetAmount = budgetAmount;
                l.subcategories = subcats;
                setVersionBudget(l, mk, budgetAmount, false);
                saveData('loan-updated');
                closeModal();
                renderAll();
                toast('Préstamo actualizado');
            } else {
                const newL = {
                    id: uid('loan'),
                    name,
                    emoji,
                    accountId: accId || null,
                    accountName: accObj ? accObj.name : '',
                    financed,
                    installments,
                    paidCount,
                    installmentAmount: qi,
                    nextDate,
                    includeInBudget: isIncl,
                    budgetAmount,
                    versions: { [mk]: { budgetAmount } },
                    subcategories: subcats,
                    plannedSplits: [],
                    payments: []
                };
                data.loans.push(newL);
                saveData('loan-created');
                closeModal();
                renderAll();
                toast(`Préstamo «${name}» creado`, 'success');
            }
        };
    }

    function openLoanDetailModal(loanId) {
        const l = data.loans.find(x => x.id === loanId);
        if (!l) return;

        function buildLoanDetailHTML() {
            const pending = loanPending(l);
            const done = l.paidCount >= l.installments;
            const pct = l.installments ? Math.round((l.paidCount / l.installments) * 100) : 0;
            const payments = (l.payments || []).slice().reverse();

            return `
            <div class="dv2-info-box">
                <div>
                    <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">Capital pendiente</div>
                    <div style="font-size:12px;color:var(--text-secondary);">${l.paidCount} de ${l.installments} cuotas · Cuota: <strong>${fmtMoney(l.installmentAmount)}</strong></div>
                </div>
                <strong style="font-size:21px;color:${done ? 'var(--success)' : '#8b5cf6'}">${done ? 'Liquidado' : fmtMoney(pending)}</strong>
            </div>
            <div class="dv2-progress" style="--dv2-accent:#8b5cf6"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>
            ${!done ? `
            <button type="button" class="btn btn-primary" id="dv2LdPayBtn" style="width:100%;">
                <i class="fas fa-check"></i> Pagar cuota #${l.paidCount + 1} (${fmtMoney(l.installmentAmount)})
            </button>` : ''}
            <div>
                <div class="dv2-acc-mv-head"><span>Cuotas registradas (${payments.length})</span></div>
                <div class="dv2-acc-mv-list" style="max-height:200px;">
                    ${payments.length ? payments.map(p => `
                        <div class="dv2-acc-mv-row">
                            <span class="dv2-acc-mv-date">${fmtDate(p.date)}</span>
                            <div class="dv2-acc-mv-concept"><span class="dv2-acc-mv-title">${escapeHtml(p.note || `Cuota #${p.n || ''}`)}</span></div>
                            <span class="dv2-acc-mv-amt" style="color:var(--danger)">−${fmtMoney(p.amount)}</span>
                            <button type="button" class="dv2-acc-mv-del" data-ld-del="${p.id}" title="Anular cuota"><i class="fas fa-trash-can"></i></button>
                        </div>`).join('') : '<div class="dv2-empty" style="border:none;padding:14px;">Sin pagos de cuotas registrados</div>'}
                </div>
            </div>`;
        }

        const body = openModal(
            `<span class="dv2-badge" style="background:#8b5cf6">${renderIcon(l.emoji || '🏦', 16)}</span> ${escapeHtml(l.name)}`,
            '#8b5cf6',
            buildLoanDetailHTML(),
            `<button type="button" class="btn btn-secondary" id="dv2LdEditBtn"><i class="fas fa-pen"></i> Editar</button>
             <button type="button" class="btn btn-primary" id="dv2LdClose">Cerrar</button>`
        );

        function bindLoanDetailEvents() {
            body.querySelector('#dv2LdPayBtn')?.addEventListener('click', () => {
                payLoanInstallment(l.id);
                body.innerHTML = buildLoanDetailHTML();
                bindLoanDetailEvents();
            });
            body.querySelectorAll('[data-ld-del]').forEach(btn => {
                btn.onclick = () => {
                    const lpId = btn.dataset.ldDel;
                    const payItem = (l.payments || []).find(p => p.id === lpId);
                    const linkedMv = (payItem && payItem.movementId && data.movements.find(m => m.id === payItem.movementId))
                        || data.movements.find(m => m.link && m.link.kind === 'loan' && m.link.lpId === lpId);
                    if (linkedMv) {
                        deleteMovementById(linkedMv.id);
                    } else {
                        l.payments = (l.payments || []).filter(p => p.id !== lpId);
                        l.paidCount = Math.max(0, Number(l.paidCount || 0) - 1);
                        if (l.nextDate) l.nextDate = addMonths(l.nextDate, -1);
                        saveData('loan-payment-deleted');
                        renderAll();
                    }
                    body.innerHTML = buildLoanDetailHTML();
                    bindLoanDetailEvents();
                    toast('Cuota anulada');
                };
            });
        }

        bindLoanDetailEvents();
        body.parentElement.querySelector('#dv2LdEditBtn').onclick = () => {
            closeModal();
            openLoanModal(l.id);
        };
        body.parentElement.querySelector('#dv2LdClose').onclick = closeModal;
    }

    /* =========================================================
       MODALES DE SAVING GOALS / FONDOS
       ========================================================= */
    function openGoalModal(editId) {
        const g = editId ? data.goals.find(x => x.id === editId) : null;
        const accounts = getAccounts();
        const mk = currentMonthKey();
        const hasSubcats = g && Array.isArray(g.subcategories) && g.subcategories.length > 0;
        const curBudget = g ? Number(getEffectiveAmount(g, mk) || g.budgetAmount || g.contribution || 0) : 0;
        let splits = g && Array.isArray(g.plannedSplits)
            ? g.plannedSplits.map(s => ({ month: String(s.month || ''), amount: round2(Number(s.amount) || 0) }))
            : [];

        const body = openModal(
            `<span class="dv2-badge" style="background:#10b981"><i class="fas fa-bullseye"></i></span> ${g ? 'Editar objetivo' : 'Nuevo objetivo de ahorro'}`,
            '#10b981',
            `
            ${f('dv2GEp', 'Icono', emojiPicker('dv2GEp', g ? (g.emoji || '🎯') : '🎯'))}
            <div class="dv2-row2">
                ${f('dv2GName', 'Nombre del objetivo', inp('dv2GName', { placeholder: 'Ej. Fondo Viajes, Colchón, Coche...', value: g ? g.name : '' }))}
                ${f('dv2GAcc', 'Cuenta asociada', sel('dv2GAcc', [{ v: '', l: 'Sin cuenta' }].concat(accounts.map(a => ({ v: a.id, l: a.name }))), g ? (g.accountId || '') : ''))}
            </div>
            <div class="dv2-row2">
                ${f('dv2GTarget', 'Meta total (€, opcional)', inp('dv2GTarget', { type: 'number', step: '0.01', min: '0', placeholder: '0 = sin meta fija', value: g && g.target != null ? g.target : '' }))}
                ${f('dv2GSaved', 'Ahorrado actual (€)', inp('dv2GSaved', { type: 'number', step: '0.01', min: '0', value: g ? Number(g.saved || 0) : 0 }))}
            </div>
            <div class="dv2-row3">
                ${f('dv2GFreq', 'Frecuencia aportación', sel('dv2GFreq', [
                    { v: 'none', l: 'Sin programación' },
                    { v: 'weekly', l: 'Semanal' },
                    { v: 'biweekly', l: 'Quincenal' },
                    { v: 'monthly', l: 'Mensual' },
                    { v: 'bimonthly', l: 'Bimestral' },
                    { v: 'quarterly', l: 'Trimestral' },
                    { v: 'semiannual', l: 'Semestral' },
                    { v: 'annual', l: 'Anual' }
                ], g ? (g.frequency || 'none') : 'none'))}
                ${f('dv2GContrib', 'Aportación periódica (€)', inp('dv2GContrib', { type: 'number', step: '0.01', min: '0', value: g ? Number(g.contribution || 0) : 0 }))}
                ${f('dv2GNext', 'Próxima fecha', inp('dv2GNext', { type: 'date', value: g ? (g.nextDate || '') : '' }))}
            </div>
            <div class="dv2-budget-block">
                <label class="dv2-budget-switch-row">
                    <span class="dv2-switch">
                        <input type="checkbox" id="dv2GInclBudget" ${g && g.includeInBudget ? 'checked' : ''}>
                        <span class="dv2-switch-slider"></span>
                    </span>
                    <span class="dv2-budget-switch-label">Incluir en Presupuesto mensual</span>
                    ${g ? `<button type="button" class="dv2-history-btn" id="dv2GVersionsBtn" title="Versiones mensuales" style="margin-left:auto;"><i class="fas fa-clock-rotate-left"></i></button>` : ''}
                </label>
                <div class="dv2-budget-amount-wrap" id="dv2GBudgetWrap" style="display:${g && g.includeInBudget ? 'block' : 'none'};">
                    <span class="dv2-budget-amount-label">Aportación mensual en presupuesto (€/mes)</span>
                    ${inp('dv2GBudgetAmt', { type: 'number', step: '0.01', min: '0', value: curBudget, disabled: hasSubcats ? 'disabled' : null })}
                    <div style="margin-top:10px;border-top:1px dashed var(--border);padding-top:8px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap;">
                            <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);">Planificación por meses (opcional)</span>
                            <div style="display:inline-flex;gap:5px;">
                                <button type="button" class="dv2-mini-btn" id="dv2GSplitEven" style="padding:3px 8px;font-size:11px;">Repartir resto</button>
                                <button type="button" class="dv2-mini-btn" id="dv2GAddSplit" style="padding:3px 8px;font-size:11px;"><i class="fas fa-plus"></i> Mes</button>
                            </div>
                        </div>
                        <div id="dv2GSplitsList" style="display:flex;flex-direction:column;gap:5px;"></div>
                    </div>
                </div>
            </div>
            ${subcatEditorHTML(g, false)}`,
            `${g ? `<button type="button" class="dv2-danger-link" id="dv2GDel"><i class="fas fa-trash-can"></i> Eliminar</button>` : ''}
             <button type="button" class="btn btn-secondary" id="dv2GCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2GSave"><i class="fas fa-check"></i> ${g ? 'Guardar' : 'Crear'}</button>`
        );

        bindEmojiPicker(body, 'dv2GEp');
        const gTgl = body.querySelector('#dv2GInclBudget');
        const gWrap = body.querySelector('#dv2GBudgetWrap');
        const gContrib = body.querySelector('#dv2GContrib');
        const gBudAmt = body.querySelector('#dv2GBudgetAmt');
        const gFreq = body.querySelector('#dv2GFreq');
        const gNext = body.querySelector('#dv2GNext');
        const splitsList = body.querySelector('#dv2GSplitsList');

        gTgl.onchange = () => { gWrap.style.display = gTgl.checked ? 'block' : 'none'; };
        gFreq.onchange = () => {
            const isNone = gFreq.value === 'none';
            gNext.disabled = isNone;
            if (isNone) gNext.value = '';
        };
        gFreq.onchange();

        gContrib.oninput = () => {
            if (!g && splits.length === 0) {
                gBudAmt.value = round2(parseFloat(gContrib.value) || 0);
            }
        };

        function renderSplits() {
            if (!splitsList) return;
            if (!splits.length) {
                splitsList.innerHTML = `<div style="font-size:11px;color:var(--text-muted);">Sin tramos mensuales definidos (se usará el importe fijo mensual).</div>`;
                return;
            }
            splitsList.innerHTML = splits.map((sp, idx) => `
                <div style="display:grid;grid-template-columns:1fr 110px 28px;gap:6px;align-items:center;">
                    <input type="month" class="dv2-input" data-sp-month="${idx}" value="${escapeHtml(sp.month)}" style="padding:5px 8px;font-size:12px;">
                    <input type="number" step="0.01" min="0" class="dv2-input" data-sp-amt="${idx}" value="${sp.amount}" style="padding:5px 8px;font-size:12px;">
                    <button type="button" class="dv2-acc-quick-btn" data-sp-del="${idx}" title="Quitar mes"><i class="fas fa-times"></i></button>
                </div>
            `).join('');

            const curMonthSplit = splits.find(s => s.month === mk);
            if (curMonthSplit) {
                gBudAmt.value = curMonthSplit.amount;
            }
        }

        splitsList?.addEventListener('input', (e) => {
            const mIdx = e.target.dataset.spMonth;
            if (mIdx !== undefined && splits[Number(mIdx)]) {
                splits[Number(mIdx)].month = e.target.value;
            }
            const aIdx = e.target.dataset.spAmt;
            if (aIdx !== undefined && splits[Number(aIdx)]) {
                splits[Number(aIdx)].amount = round2(parseFloat(e.target.value) || 0);
                if (splits[Number(aIdx)].month === mk) {
                    gBudAmt.value = splits[Number(aIdx)].amount;
                }
            }
        });

        splitsList?.addEventListener('click', (e) => {
            const delBtn = e.target.closest('[data-sp-del]');
            if (!delBtn) return;
            splits.splice(Number(delBtn.dataset.spDel), 1);
            renderSplits();
        });

        renderSplits();

        body.querySelector('#dv2GAddSplit')?.addEventListener('click', () => {
            const lastMk = splits.length ? splits[splits.length - 1].month : currentMonthKey();
            const nextMk = splits.length ? addMonths(lastMk + '-01', 1).slice(0, 7) : currentMonthKey();
            splits.push({ month: nextMk, amount: round2(parseFloat(gBudAmt.value) || 0) });
            renderSplits();
        });

        body.querySelector('#dv2GSplitEven')?.addEventListener('click', () => {
            if (!splits.length) {
                toast('Añade primero los meses que quieres planificar', 'info');
                return;
            }
            const target = parseFloat(body.querySelector('#dv2GTarget').value) || 0;
            const saved = parseFloat(body.querySelector('#dv2GSaved').value) || 0;
            const rem = Math.max(0, round2(target - saved));
            const each = round2(rem / splits.length);
            let accSum = 0;
            splits.forEach((sp, i) => {
                if (i === splits.length - 1) {
                    sp.amount = round2(rem - accSum);
                } else {
                    sp.amount = each;
                    accSum = round2(accSum + each);
                }
            });
            renderSplits();
        });

        bindSubcatEditor(body);

        if (g) {
            body.querySelector('#dv2GVersionsBtn')?.addEventListener('click', () => openVersionsModal(g.id));
            body.parentElement.querySelector('#dv2GDel')?.addEventListener('click', () => {
                confirmDelete(`¿Eliminar el objetivo «${g.name}»?`, () => {
                    data.goals = data.goals.filter(x => x.id !== g.id);
                    saveData('goal-deleted');
                    closeModal();
                    renderAll();
                    toast('Objetivo eliminado');
                });
            });
        }

        body.parentElement.querySelector('#dv2GCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2GSave').onclick = () => {
            const name = body.querySelector('#dv2GName').value.trim();
            if (!name) {
                toast('Escribe un nombre para el objetivo', 'error');
                return;
            }
            const emoji = pickedEmoji(body, 'dv2GEp') || '🎯';
            const accId = body.querySelector('#dv2GAcc').value || '';
            const accObj = accId ? accounts.find(a => a.id === accId) : null;
            const rawTarget = round2(parseFloat(body.querySelector('#dv2GTarget').value) || 0);
            const target = rawTarget > 0 ? rawTarget : null;
            const saved = round2(parseFloat(body.querySelector('#dv2GSaved').value) || 0);
            const frequency = body.querySelector('#dv2GFreq').value || 'none';
            const contribution = round2(parseFloat(gContrib.value) || 0);
            const nextDate = frequency === 'none' ? '' : (body.querySelector('#dv2GNext').value || '');
            const includeInBudget = gTgl.checked;
            const subcats = collectSubcatsFromEditor(body, g || { subcategories: [] });
            const cleanSplits = splits
                .filter(s => s.month)
                .map(s => ({ month: s.month, amount: round2(Number(s.amount) || 0) }))
                .sort((a, b) => a.month.localeCompare(b.month));
            const budgetAmount = subcats.length > 0
                ? round2(subcats.reduce((s, sc) => s + sc.budgetAmount, 0))
                : round2(parseFloat(gBudAmt.value) || 0);

            if (g) {
                g.name = name;
                g.emoji = emoji;
                g.accountId = accId || null;
                g.accountName = accObj ? accObj.name : '';
                g.target = target;
                g.saved = saved;
                g.frequency = frequency;
                g.contribution = contribution;
                g.nextDate = nextDate;
                g.includeInBudget = includeInBudget;
                g.budgetAmount = budgetAmount;
                g.subcategories = subcats;
                g.plannedSplits = cleanSplits;
                setVersionBudget(g, mk, budgetAmount, false);
                saveData('goal-updated');
                closeModal();
                renderAll();
                toast('Objetivo actualizado');
            } else {
                const newG = {
                    id: uid('goal'),
                    name,
                    emoji,
                    accountId: accId || null,
                    accountName: accObj ? accObj.name : '',
                    target,
                    saved,
                    frequency,
                    contribution,
                    nextDate,
                    contributions: [],
                    includeInBudget,
                    budgetAmount,
                    versions: { [mk]: { budgetAmount } },
                    subcategories: subcats,
                    plannedSplits: cleanSplits
                };
                data.goals.push(newG);
                saveData('goal-created');
                closeModal();
                renderAll();
                toast(`Objetivo «${name}» creado`, 'success');
            }
        };
    }

    function openGoalDetailModal(goalId, focusInput) {
        const g = data.goals.find(x => x.id === goalId);
        if (!g) return;
        const accounts = getAccounts();
        const linkedAcc = resolveAccount(g);

        function buildGoalDetailHTML() {
            const hasTarget = g.target != null && Number(g.target) > 0;
            const pct = hasTarget ? Math.min(100, Math.round((Number(g.saved || 0) / Number(g.target)) * 100)) : null;
            const rem = goalRemaining(g);
            const contribs = (g.contributions || []).slice().reverse();
            const defaultAmt = round2(Number(g.contribution) || getEffectiveAmount(g, currentMonthKey()) || 0);

            return `
            <div class="dv2-info-box">
                <div>
                    <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">Ahorrado acumulado</div>
                    <div style="font-size:11.5px;color:var(--text-secondary);">
                        ${hasTarget ? `Meta: <strong>${fmtMoney(g.target)}</strong> · Faltan: <strong>${fmtMoney(rem)}</strong>` : 'Objetivo sin límite fijo'}
                    </div>
                </div>
                <strong style="font-size:21px;color:#10b981;">${fmtMoney(g.saved)}</strong>
            </div>
            ${hasTarget ? `<div class="dv2-progress" style="--dv2-accent:#10b981"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>` : ''}

            <div class="dv2-debt-entry-bar">
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">Registrar aportación</div>
                <div class="dv2-row2">
                    ${inp('dv2GcAmt', { type: 'number', step: '0.01', min: '0.01', placeholder: 'Importe (€)', value: defaultAmt > 0 ? defaultAmt : '' })}
                    ${inp('dv2GcDate', { type: 'date', value: todayISO() })}
                </div>
                ${inp('dv2GcNote', { placeholder: 'Nota o concepto (ej. Ahorro mensual, Extra...)' })}
                ${linkedAcc || accounts.length ? `
                <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text-secondary);cursor:pointer;">
                    <input type="checkbox" id="dv2GcAffectBank">
                    <span>Descontar del saldo disponible de <strong>${escapeHtml((linkedAcc || accounts[0]).name)}</strong></span>
                </label>` : ''}
                <button type="button" class="btn btn-primary" id="dv2GcAddBtn" style="padding:8px 14px;font-size:12.5px;">
                    <i class="fas fa-plus"></i> Añadir aportación
                </button>
            </div>

            <div>
                <div class="dv2-acc-mv-head"><span>Historial de aportaciones (${contribs.length})</span></div>
                <div class="dv2-acc-mv-list" style="max-height:200px;">
                    ${contribs.length ? contribs.map(c => `
                        <div class="dv2-acc-mv-row">
                            <span class="dv2-acc-mv-date">${fmtDate(c.date)}</span>
                            <div class="dv2-acc-mv-concept"><span class="dv2-acc-mv-title">${escapeHtml(c.note || 'Aportación')}</span></div>
                            <span class="dv2-acc-mv-amt" style="color:var(--success)">+${fmtMoney(c.amount)}</span>
                            <button type="button" class="dv2-acc-mv-del" data-gc-del="${c.id}" title="Eliminar aportación"><i class="fas fa-trash-can"></i></button>
                        </div>`).join('') : '<div class="dv2-empty" style="border:none;padding:14px;">Aún no hay aportaciones registradas</div>'}
                </div>
            </div>`;
        }

        const body = openModal(
            `<span class="dv2-badge" style="background:#10b981">${renderIcon(g.emoji || '🎯', 16)}</span> ${escapeHtml(g.name)}`,
            '#10b981',
            buildGoalDetailHTML(),
            `<button type="button" class="btn btn-secondary" id="dv2GdEditBtn"><i class="fas fa-pen"></i> Editar</button>
             <button type="button" class="btn btn-primary" id="dv2GdClose">Cerrar</button>`
        );

        function refreshGoalDetail() {
            body.innerHTML = buildGoalDetailHTML();
            bindGoalDetailEvents();
        }

        function bindGoalDetailEvents() {
            body.querySelector('#dv2GcAddBtn')?.addEventListener('click', () => {
                const amt = round2(parseFloat(body.querySelector('#dv2GcAmt').value));
                const date = body.querySelector('#dv2GcDate').value || todayISO();
                const note = body.querySelector('#dv2GcNote').value.trim() || `Aportación · ${g.name}`;
                const affectBank = body.querySelector('#dv2GcAffectBank')?.checked;

                if (isNaN(amt) || amt <= 0) {
                    toast('Introduce un importe válido', 'error');
                    return;
                }

                const targetAcc = linkedAcc || accounts[0] || null;
                const gcId = uid('gc');
                let mvId = null;

                if (affectBank && targetAcc) {
                    const mv = registerMovement({
                        date,
                        concept: note,
                        amount: -amt,
                        type: 'out',
                        accountId: targetAcc.id,
                        module: 'Objetivos',
                        category: g.name,
                        link: { kind: 'goal', id: g.id, gcId }
                    });
                    mvId = mv ? mv.id : null;
                } else {
                    const mv = {
                        id: uid('mv'),
                        date,
                        concept: note,
                        amount: amt,
                        type: 'allocation',
                        accountId: targetAcc ? targetAcc.id : null,
                        module: 'Objetivos',
                        category: g.name,
                        link: { kind: 'allocation', targetKind: 'goal', id: g.id, gcId, noBankImpact: true, note: 'Aportación objetivo' }
                    };
                    data.movements.unshift(mv);
                    mvId = mv.id;
                }

                g.contributions = g.contributions || [];
                g.contributions.push({
                    id: gcId,
                    date,
                    amount: amt,
                    note,
                    movementId: mvId
                });
                g.saved = round2(Number(g.saved || 0) + amt);
                if (g.nextDate && g.frequency && g.frequency !== 'none') {
                    g.nextDate = advanceRecurringDate(g.nextDate, g.frequency);
                }

                saveData('goal-contribution-added');
                renderAll();
                refreshGoalDetail();
                toast(`Aportados ${fmtMoney(amt)} a ${g.name}`, 'success');
            });

            body.querySelectorAll('[data-gc-del]').forEach(btn => {
                btn.onclick = () => {
                    const gcId = btn.dataset.gcDel;
                    const item = (g.contributions || []).find(c => c.id === gcId);
                    if (!item) return;
                    const linkedMv = (item.movementId && data.movements.find(m => m.id === item.movementId))
                        || data.movements.find(m => m.link && m.link.gcId === gcId);
                    if (linkedMv) {
                        deleteMovementById(linkedMv.id);
                    } else {
                        g.contributions = (g.contributions || []).filter(c => c.id !== gcId);
                        g.saved = round2(Math.max(0, Number(g.saved || 0) - Number(item.amount || 0)));
                        saveData('goal-contribution-deleted');
                        renderAll();
                    }
                    refreshGoalDetail();
                    toast('Aportación eliminada');
                };
            });

            if (focusInput) {
                setTimeout(() => body.querySelector('#dv2GcAmt')?.focus(), 25);
            }
        }

        bindGoalDetailEvents();
        body.parentElement.querySelector('#dv2GdEditBtn').onclick = () => {
            closeModal();
            openGoalModal(g.id);
        };
        body.parentElement.querySelector('#dv2GdClose').onclick = closeModal;
    }

    /* =========================================================
       MODALES DE RECURRING & SUBSCRIPTIONS
       ========================================================= */
    function openRecurringModal(editId) {
        const r = editId ? data.recurring.find(x => x.id === editId) : null;
        const accounts = getAccounts();
        const mk = currentMonthKey();
        const curBudget = r ? Number(getEffectiveAmount(r, mk) || r.amount || 0) : 0;

        const body = openModal(
            `<span class="dv2-badge" style="background:#0ea5e9"><i class="fas fa-rotate"></i></span> ${r ? 'Editar pago recurrente' : 'Nuevo pago recurrente'}`,
            '#0ea5e9',
            `
            ${f('dv2REp', 'Icono', emojiPicker('dv2REp', r ? (r.emoji || '🔁') : '🔁'))}
            <div class="dv2-row2">
                ${f('dv2RName', 'Nombre', inp('dv2RName', { placeholder: 'Ej. Alquiler, Gimnasio, Netflix...', value: r ? r.name : '' }))}
                ${f('dv2RAcc', 'Cuenta asociada', sel('dv2RAcc', [{ v: '', l: 'Sin cuenta' }].concat(accounts.map(a => ({ v: a.id, l: a.name }))), r ? (r.accountId || '') : ''))}
            </div>
            <div class="dv2-row3">
                ${f('dv2RAmt', 'Importe (€)', inp('dv2RAmt', { type: 'number', step: '0.01', min: '0', value: r ? (r.amount || 0) : 0 }))}
                ${f('dv2RPeriod', 'Periodicidad', sel('dv2RPeriod', [
                    { v: 'weekly', l: 'Semanal' },
                    { v: 'biweekly', l: 'Quincenal' },
                    { v: 'monthly', l: 'Mensual' },
                    { v: 'bimonthly', l: 'Bimestral' },
                    { v: 'quarterly', l: 'Trimestral' },
                    { v: 'semiannual', l: 'Semestral' },
                    { v: 'annual', l: 'Anual' }
                ], r ? (r.period || 'monthly') : 'monthly'))}
                ${f('dv2RNext', 'Próxima fecha', inp('dv2RNext', { type: 'date', value: r ? (r.nextDate || '') : todayISO() }))}
            </div>
            <div class="dv2-budget-block">
                <label class="dv2-budget-switch-row" style="margin-bottom:10px;">
                    <span class="dv2-switch">
                        <input type="checkbox" id="dv2RActive" ${!r || r.active !== false ? 'checked' : ''}>
                        <span class="dv2-switch-slider"></span>
                    </span>
                    <span class="dv2-budget-switch-label">Pago activo</span>
                </label>
                <label class="dv2-budget-switch-row">
                    <span class="dv2-switch">
                        <input type="checkbox" id="dv2RInclBudget" ${!r || r.includeInBudget ? 'checked' : ''}>
                        <span class="dv2-switch-slider"></span>
                    </span>
                    <span class="dv2-budget-switch-label">Incluir en Presupuesto mensual</span>
                    ${r ? `<button type="button" class="dv2-history-btn" id="dv2RVersionsBtn" title="Versiones mensuales" style="margin-left:auto;"><i class="fas fa-clock-rotate-left"></i></button>` : ''}
                </label>
                <div class="dv2-budget-amount-wrap" id="dv2RBudgetWrap" style="display:${!r || r.includeInBudget ? 'block' : 'none'};">
                    <span class="dv2-budget-amount-label">Importe en presupuesto (€/mes)</span>
                    ${inp('dv2RBudgetAmt', { type: 'number', step: '0.01', min: '0', value: curBudget })}
                </div>
            </div>
            ${subcatEditorHTML(r, false)}`,
            `${r ? `<button type="button" class="dv2-danger-link" id="dv2RDel"><i class="fas fa-trash-can"></i> Eliminar</button>` : ''}
             <button type="button" class="btn btn-secondary" id="dv2RCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2RSave"><i class="fas fa-check"></i> ${r ? 'Guardar' : 'Crear'}</button>`
        );

        bindEmojiPicker(body, 'dv2REp');
        const rTgl = body.querySelector('#dv2RInclBudget');
        const rWrap = body.querySelector('#dv2RBudgetWrap');
        const rAmt = body.querySelector('#dv2RAmt');
        const rBudAmt = body.querySelector('#dv2RBudgetAmt');

        rTgl.onchange = () => { rWrap.style.display = rTgl.checked ? 'block' : 'none'; };
        rAmt.oninput = () => {
            if (!r) rBudAmt.value = round2(parseFloat(rAmt.value) || 0);
        };

        bindSubcatEditor(body);

        if (r) {
            body.querySelector('#dv2RVersionsBtn')?.addEventListener('click', () => openVersionsModal(r.id));
            body.parentElement.querySelector('#dv2RDel').onclick = () => {
                confirmDelete(`¿Eliminar el pago recurrente «${r.name}»?`, () => {
                    data.recurring = data.recurring.filter(x => x.id !== r.id);
                    saveData('recurring-deleted');
                    closeModal();
                    renderAll();
                    toast('Pago recurrente eliminado');
                });
            };
        }

        body.parentElement.querySelector('#dv2RCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2RSave').onclick = () => {
            const name = body.querySelector('#dv2RName').value.trim();
            if (!name) {
                toast('Escribe un nombre para el pago', 'error');
                return;
            }
            const emoji = pickedEmoji(body, 'dv2REp') || '🔁';
            const accId = body.querySelector('#dv2RAcc').value || '';
            const accObj = accId ? accounts.find(a => a.id === accId) : null;
            const amount = round2(parseFloat(rAmt.value) || 0);
            const period = body.querySelector('#dv2RPeriod').value || 'monthly';
            const nextDate = body.querySelector('#dv2RNext').value || '';
            const active = body.querySelector('#dv2RActive').checked;
            const includeInBudget = rTgl.checked;
            const subcats = collectSubcatsFromEditor(body, r || { subcategories: [] });
            const budgetAmount = subcats.length > 0
                ? round2(subcats.reduce((s, sc) => s + sc.budgetAmount, 0))
                : round2(parseFloat(rBudAmt.value) || 0);

            if (r) {
                r.name = name;
                r.emoji = emoji;
                r.accountId = accId || null;
                r.accountName = accObj ? accObj.name : '';
                r.amount = amount;
                r.period = period;
                r.nextDate = nextDate;
                r.active = active;
                r.includeInBudget = includeInBudget;
                r.budgetAmount = budgetAmount;
                r.subcategories = subcats;
                setVersionBudget(r, mk, budgetAmount, false);
                saveData('recurring-updated');
                closeModal();
                renderAll();
                toast('Pago recurrente actualizado');
            } else {
                const newR = {
                    id: uid('rec'),
                    name,
                    emoji,
                    accountId: accId || null,
                    accountName: accObj ? accObj.name : '',
                    amount,
                    period,
                    nextDate,
                    active,
                    includeInBudget,
                    budgetAmount,
                    versions: { [mk]: { budgetAmount } },
                    subcategories: subcats,
                    plannedSplits: [],
                    history: []
                };
                data.recurring.push(newR);
                saveData('recurring-created');
                closeModal();
                renderAll();
                toast(`Pago «${name}» creado`, 'success');
            }
        };
    }

    function openRecurringDetailModal(recId) {
        const r = data.recurring.find(x => x.id === recId);
        if (!r) return;

        function buildRecDetailHTML() {
            const hist = (r.history || []).slice().reverse();
            return `
            <div class="dv2-info-box">
                <div>
                    <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">${periodLabel(r.period)} · ${r.active ? 'Activo' : 'Pausado'}</div>
                    <div style="font-size:12px;color:var(--text-secondary);">Próximo cargo: <strong>${r.nextDate ? fmtDate(r.nextDate) : 'Sin fecha'}</strong></div>
                </div>
                <strong style="font-size:21px;color:#0ea5e9;">${fmtMoney(r.amount)}</strong>
            </div>
            <button type="button" class="btn btn-primary" id="dv2RdPayBtn" style="width:100%;">
                <i class="fas fa-check"></i> Registrar pago ahora (${fmtMoney(r.amount)})
            </button>
            <div>
                <div class="dv2-acc-mv-head"><span>Pagos realizados (${hist.length})</span></div>
                <div class="dv2-acc-mv-list" style="max-height:200px;">
                    ${hist.length ? hist.map(h => `
                        <div class="dv2-acc-mv-row">
                            <span class="dv2-acc-mv-date">${fmtDate(h.date)}</span>
                            <div class="dv2-acc-mv-concept"><span class="dv2-acc-mv-title">${escapeHtml(h.note || r.name)}</span></div>
                            <span class="dv2-acc-mv-amt" style="color:var(--danger)">−${fmtMoney(h.amount)}</span>
                            <button type="button" class="dv2-acc-mv-del" data-rd-del="${h.id}" title="Eliminar pago"><i class="fas fa-trash-can"></i></button>
                        </div>`).join('') : '<div class="dv2-empty" style="border:none;padding:14px;">Sin pagos registrados todavía</div>'}
                </div>
            </div>`;
        }

        const body = openModal(
            `<span class="dv2-badge" style="background:#0ea5e9">${renderIcon(r.emoji || '🔁', 16)}</span> ${escapeHtml(r.name)}`,
            '#0ea5e9',
            buildRecDetailHTML(),
            `<button type="button" class="btn btn-secondary" id="dv2RdEditBtn"><i class="fas fa-pen"></i> Editar</button>
             <button type="button" class="btn btn-primary" id="dv2RdClose">Cerrar</button>`
        );

        function bindRecDetailEvents() {
            body.querySelector('#dv2RdPayBtn')?.addEventListener('click', () => {
                const amt = round2(Number(r.amount) || 0);
                if (amt <= 0) return;
                const date = todayISO();
                const acc = resolveAccount(r);
                const rhId = uid('rh');
                const mv = registerMovement({
                    date,
                    concept: r.name,
                    amount: -amt,
                    type: 'out',
                    accountId: acc ? acc.id : null,
                    module: 'Recurrentes',
                    category: r.name,
                    link: { kind: 'recurring', id: r.id, rhId }
                });
                r.history = r.history || [];
                r.history.push({ id: rhId, date, amount: amt, note: r.name, movementId: mv ? mv.id : null });
                if (r.nextDate) {
                    r.nextDate = advanceRecurringDate(r.nextDate, r.period || 'monthly');
                }
                saveData('recurring-paid');
                renderAll();
                body.innerHTML = buildRecDetailHTML();
                bindRecDetailEvents();
                toast(`Pago de ${r.name} registrado`, 'success');
            });

            body.querySelectorAll('[data-rd-del]').forEach(btn => {
                btn.onclick = () => {
                    const rhId = btn.dataset.rdDel;
                    const item = (r.history || []).find(h => h.id === rhId);
                    const linkedMv = (item && item.movementId && data.movements.find(m => m.id === item.movementId))
                        || data.movements.find(m => m.link && m.link.kind === 'recurring' && m.link.rhId === rhId);
                    if (linkedMv) {
                        deleteMovementById(linkedMv.id);
                    } else {
                        r.history = (r.history || []).filter(h => h.id !== rhId);
                        saveData('recurring-history-deleted');
                        renderAll();
                    }
                    body.innerHTML = buildRecDetailHTML();
                    bindRecDetailEvents();
                    toast('Pago eliminado');
                };
            });
        }

        bindRecDetailEvents();
        body.parentElement.querySelector('#dv2RdEditBtn').onclick = () => {
            closeModal();
            openRecurringModal(r.id);
        };
        body.parentElement.querySelector('#dv2RdClose').onclick = closeModal;
    }

    /* =========================================================
       MODAL GLOBAL DE MOVIMIENTOS (4 MODOS) Y EDICIÓN DE HISTORIAL
       ========================================================= */
    function openMovementModal(initialMode) {
        const accounts = getAccounts();
        if (!accounts.length) {
            toast('Crea primero una cuenta bancaria en «Resumen del dinero»', 'warning');
            return;
        }
        let mode = initialMode || 'out';

        function buildMvFormHTML() {
            const accOpts = accounts.map(a => ({ v: a.id, l: `${a.name} (${fmtMoney(a.balance)})` }));

            if (mode === 'adjustment') {
                const firstAcc = accounts[0];
                return `
                ${f('dv2MvAcc', 'Cuenta a ajustar', sel('dv2MvAcc', accOpts, firstAcc.id))}
                <div class="dv2-row2">
                    ${f('dv2MvRealBal', 'Saldo real en banco (€)', inp('dv2MvRealBal', { type: 'number', step: '0.01', value: Number(firstAcc.balance || 0).toFixed(2) }))}
                    ${f('dv2MvDate', 'Fecha', inp('dv2MvDate', { type: 'date', value: todayISO() }))}
                </div>
                <div class="dv2-info-box">
                    <span style="color:var(--text-muted);font-size:11.5px;">Diferencia a registrar</span>
                    <strong id="dv2MvAdjDiff" style="font-size:15px;">${fmtMoney(0)}</strong>
                </div>`;
            }

            if (mode === 'transfer') {
                const secondId = accounts[1] ? accounts[1].id : accounts[0].id;
                return `
                <div class="dv2-row2">
                    ${f('dv2MvFrom', 'Cuenta origen', sel('dv2MvFrom', accOpts, accounts[0].id))}
                    ${f('dv2MvTo', 'Cuenta destino', sel('dv2MvTo', accOpts, secondId))}
                </div>
                <div class="dv2-row2">
                    ${f('dv2MvAmt', 'Importe (€)', inp('dv2MvAmt', { type: 'number', step: '0.01', min: '0.01', placeholder: '0,00' }))}
                    ${f('dv2MvDate', 'Fecha', inp('dv2MvDate', { type: 'date', value: todayISO() }))}
                </div>
                ${f('dv2MvConcept', 'Concepto', inp('dv2MvConcept', { placeholder: 'Traspaso entre cuentas...' }))}`;
            }

            return `
            <div class="dv2-row2">
                ${f('dv2MvAcc', 'Cuenta', sel('dv2MvAcc', accOpts, accounts[0].id))}
                ${f('dv2MvAmt', 'Importe (€)', inp('dv2MvAmt', { type: 'number', step: '0.01', min: '0.01', placeholder: '0,00' }))}
            </div>
            <div class="dv2-row2">
                ${f('dv2MvDate', 'Fecha', inp('dv2MvDate', { type: 'date', value: todayISO() }))}
                ${mode === 'out' && data.wallets.length
                    ? f('dv2MvWallet', 'Descontar de monedero (opcional)', sel('dv2MvWallet', [{ v: '', l: '(Ninguno)' }].concat(data.wallets.map(w => ({ v: w.id, l: w.name }))), ''))
                    : '<div></div>'}
            </div>
            <div id="dv2MvSubcatWrap" style="display:none;"></div>
            ${f('dv2MvConcept', 'Concepto', inp('dv2MvConcept', { placeholder: mode === 'in' ? 'Nómina, paga extra, ingreso...' : 'Compra, recibo, restaurante...' }))}
            ${mode === 'in' ? `
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:var(--text);cursor:pointer;">
                <input type="checkbox" id="dv2MvDistribute">
                <span>Repartir presupuesto mensual automáticamente en Wallets y Objetivos</span>
            </label>` : ''}`;
        }

        const body = openModal(
            `<span class="dv2-badge" style="background:var(--primary)"><i class="fas fa-plus"></i></span> Registrar movimiento`,
            'var(--primary)',
            `
            <div class="dv2-mode-grid" id="dv2MvModes">
                <button type="button" class="dv2-mode-btn ${mode === 'out' ? 'sel' : ''}" data-mv-mode="out">💸 Gasto</button>
                <button type="button" class="dv2-mode-btn ${mode === 'in' ? 'sel' : ''}" data-mv-mode="in">💰 Ingreso / Nómina</button>
                <button type="button" class="dv2-mode-btn ${mode === 'transfer' ? 'sel' : ''}" data-mv-mode="transfer">🔁 Traspaso</button>
                <button type="button" class="dv2-mode-btn ${mode === 'adjustment' ? 'sel' : ''}" data-mv-mode="adjustment">⚖️ Ajuste de saldo</button>
            </div>
            <div id="dv2MvFields">${buildMvFormHTML()}</div>`,
            `<button type="button" class="btn btn-secondary" id="dv2MvCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2MvSave"><i class="fas fa-check"></i> Guardar</button>`
        );

        const fieldsBox = body.querySelector('#dv2MvFields');

        function bindDynamicFields() {
            if (mode === 'adjustment') {
                const selAcc = fieldsBox.querySelector('#dv2MvAcc');
                const inpReal = fieldsBox.querySelector('#dv2MvRealBal');
                const diffEl = fieldsBox.querySelector('#dv2MvAdjDiff');
                const updateDiff = () => {
                    const a = accounts.find(x => x.id === selAcc.value) || accounts[0];
                    const diff = round2((parseFloat(inpReal.value) || 0) - Number(a.balance || 0));
                    diffEl.textContent = `${diff >= 0 ? '+' : '−'}${fmtMoney(Math.abs(diff))}`;
                    diffEl.style.color = diff >= 0 ? 'var(--success)' : 'var(--danger)';
                };
                selAcc.onchange = () => {
                    const a = accounts.find(x => x.id === selAcc.value);
                    if (a) inpReal.value = Number(a.balance || 0).toFixed(2);
                    updateDiff();
                };
                inpReal.oninput = updateDiff;
                updateDiff();
            }

            if (mode === 'out') {
                const wSel = fieldsBox.querySelector('#dv2MvWallet');
                const subWrap = fieldsBox.querySelector('#dv2MvSubcatWrap');
                if (wSel && subWrap) {
                    wSel.onchange = () => {
                        const w = data.wallets.find(x => x.id === wSel.value);
                        const subs = (w && w.subcategories) || [];
                        if (subs.length > 0) {
                            subWrap.style.display = 'block';
                            subWrap.innerHTML = f('dv2MvWalletSub', 'Subcategoría del monedero', sel('dv2MvWalletSub', [{ v: '', l: '(General)' }].concat(subs.map(s => ({ v: s.name, l: s.name }))), ''));
                        } else {
                            subWrap.style.display = 'none';
                            subWrap.innerHTML = '';
                        }
                    };
                }
            }
        }

        bindDynamicFields();

        body.querySelector('#dv2MvModes').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-mv-mode]');
            if (!btn) return;
            mode = btn.dataset.mvMode;
            body.querySelectorAll('[data-mv-mode]').forEach(b => b.classList.toggle('sel', b === btn));
            fieldsBox.innerHTML = buildMvFormHTML();
            bindDynamicFields();
        });

        body.parentElement.querySelector('#dv2MvCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2MvSave').onclick = () => {
            if (mode === 'adjustment') {
                const accId = fieldsBox.querySelector('#dv2MvAcc').value;
                const realBal = round2(parseFloat(fieldsBox.querySelector('#dv2MvRealBal').value));
                const date = fieldsBox.querySelector('#dv2MvDate').value || todayISO();
                const acc = accounts.find(a => a.id === accId);
                if (!acc || isNaN(realBal)) return;
                const diff = round2(realBal - Number(acc.balance || 0));
                if (Math.abs(diff) < 0.005) {
                    closeModal();
                    return;
                }
                acc.balance = realBal;
                const mvId = uid('mv');
                data.movements.unshift({
                    id: mvId,
                    date,
                    concept: `Ajuste de saldo (${acc.name})`,
                    amount: diff,
                    type: 'adjustment',
                    accountId: acc.id,
                    module: 'Cuentas',
                    category: 'Ajuste',
                    link: { kind: 'adjustment', id: mvId }
                });
                saveData('balance-adjusted');
                closeModal();
                renderAll();
                toast(`Saldo de ${acc.name} ajustado`, 'success');
                return;
            }

            if (mode === 'transfer') {
                const fromId = fieldsBox.querySelector('#dv2MvFrom').value;
                const toId = fieldsBox.querySelector('#dv2MvTo').value;
                const amt = round2(parseFloat(fieldsBox.querySelector('#dv2MvAmt').value));
                const date = fieldsBox.querySelector('#dv2MvDate').value || todayISO();
                const rawConcept = fieldsBox.querySelector('#dv2MvConcept').value.trim();

                if (!fromId || !toId || fromId === toId || isNaN(amt) || amt <= 0) {
                    toast('Selecciona dos cuentas distintas y un importe mayor que 0', 'error');
                    return;
                }
                const fromAcc = accounts.find(a => a.id === fromId);
                const toAcc = accounts.find(a => a.id === toId);
                if (!fromAcc || !toAcc) return;

                const concept = rawConcept || `Traspaso: ${fromAcc.name} → ${toAcc.name}`;
                const trId = uid('tr');
                fromAcc.balance = round2(Number(fromAcc.balance || 0) - amt);
                toAcc.balance = round2(Number(toAcc.balance || 0) + amt);

                data.movements.unshift({
                    id: uid('mv'),
                    concept,
                    amount: amt,
                    type: 'transfer-in',
                    date,
                    accountId: toAcc.id,
                    module: 'Cuentas',
                    category: 'Traspaso',
                    link: { kind: 'transfer', id: trId, peerAccountId: fromAcc.id }
                });
                data.movements.unshift({
                    id: uid('mv'),
                    concept,
                    amount: -amt,
                    type: 'transfer-out',
                    date,
                    accountId: fromAcc.id,
                    module: 'Cuentas',
                    category: 'Traspaso',
                    link: { kind: 'transfer', id: trId, peerAccountId: toAcc.id }
                });
                saveData('transfer-registered');
                closeModal();
                renderAll();
                toast('Traspaso registrado', 'success');
                return;
            }

            const accId = fieldsBox.querySelector('#dv2MvAcc').value;
            const amt = round2(parseFloat(fieldsBox.querySelector('#dv2MvAmt').value));
            const date = fieldsBox.querySelector('#dv2MvDate').value || todayISO();
            const concept = fieldsBox.querySelector('#dv2MvConcept').value.trim();

            if (isNaN(amt) || amt <= 0) {
                toast('Introduce un importe válido mayor que 0', 'error');
                return;
            }

            if (mode === 'in') {
                const distribute = !!fieldsBox.querySelector('#dv2MvDistribute')?.checked;
                const res = registerIncomeMovement({
                    date,
                    concept: concept || 'Ingreso',
                    amount: amt,
                    accountId: accId,
                    module: 'Ingresos',
                    category: 'Ingreso',
                    forceDistribute: distribute
                });
                closeModal();
                const extraMsg = res && res.plan && res.plan.distributedTotal > 0
                    ? ` · Presupuesto completo (${fmtMoney(res.plan.distributedTotal)}) repartido`
                    : '';
                toast(`Ingreso registrado${extraMsg}`, 'success');
                return;
            }

            const walletId = fieldsBox.querySelector('#dv2MvWallet')?.value || '';
            const subName = fieldsBox.querySelector('#dv2MvWalletSub')?.value || '';
            const wObj = walletId ? data.wallets.find(w => w.id === walletId) : null;
            const wmId = wObj ? uid('wm') : null;

            registerMovement({
                date,
                concept: concept || (wObj ? `Gasto ${wObj.name}` : 'Gasto'),
                amount: -amt,
                type: 'out',
                accountId: accId,
                module: wObj ? 'Wallets' : 'Cuentas',
                category: wObj ? wObj.name : 'Gasto',
                subcategory: subName,
                link: wObj ? { kind: 'wallet', id: wObj.id, wmId } : null
            });

            if (wObj) {
                wObj.movements = wObj.movements || [];
                wObj.movements.push({
                    id: wmId,
                    date,
                    concept: concept || `Gasto ${wObj.name}`,
                    amount: amt,
                    type: 'out',
                    subcategory: subName
                });
                saveData('wallet-expense-synced');
                renderAll();
            }

            closeModal();
            toast('Gasto registrado', 'success');
        };
    }

    function openEditMovementModal(mvId) {
        const mv = data.movements.find(m => m.id === mvId);
        if (!mv) return;
        const accounts = getAccounts();
        const acc = mv.accountId ? accounts.find(a => a.id === mv.accountId) : null;
        const isPos = mv.amount >= 0;

        const body = openModal(
            `<span class="dv2-badge" style="background:#64748b"><i class="fas fa-pen"></i></span> Detalle de movimiento`,
            '#64748b',
            `
            <div class="dv2-info-box">
                <div>
                    <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">${escapeHtml(inferMovementModule(mv))}</div>
                    <div style="font-size:12px;color:var(--text-secondary);">${acc ? escapeHtml(acc.name) : 'Sin cuenta bancaria asociada'}</div>
                </div>
                <strong style="font-size:18px;color:${isPos ? 'var(--success)' : 'var(--danger)'}">${isPos ? '+' : '−'}${fmtMoney(Math.abs(mv.amount))}</strong>
            </div>
            ${f('dv2EmConcept', 'Concepto', inp('dv2EmConcept', { value: mv.concept || '' }))}
            ${f('dv2EmDate', 'Fecha', inp('dv2EmDate', { type: 'date', value: String(mv.date || todayISO()).slice(0, 10) }))}`,
            `<button type="button" class="dv2-danger-link" id="dv2EmDel"><i class="fas fa-trash-can"></i> Eliminar movimiento</button>
             <button type="button" class="btn btn-secondary" id="dv2EmCancel">Cancelar</button>
             <button type="button" class="btn btn-primary" id="dv2EmSave"><i class="fas fa-check"></i> Guardar</button>`
        );

        body.parentElement.querySelector('#dv2EmDel').onclick = () => {
            confirmDelete('¿Eliminar este movimiento y revertir su efecto en el saldo?', () => {
                deleteMovementById(mv.id);
                closeModal();
                toast('Movimiento eliminado');
            });
        };
        body.parentElement.querySelector('#dv2EmCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2EmSave').onclick = () => {
            const newConcept = body.querySelector('#dv2EmConcept').value.trim();
            const newDate = body.querySelector('#dv2EmDate').value || mv.date;
            if (newConcept) mv.concept = newConcept;
            mv.date = newDate;

            const link = mv.link || {};
            if ((link.kind === 'wallet' || (link.kind === 'allocation' && link.targetKind === 'wallet')) && link.id && link.wmId) {
                const w = data.wallets.find(x => x.id === link.id);
                const wm = w && (w.movements || []).find(x => x.id === link.wmId);
                if (wm) {
                    if (newConcept) wm.concept = newConcept;
                    wm.date = newDate;
                }
            }
            if (link.kind === 'debt' && link.id && link.entryId) {
                const d = data.debts.find(x => x.id === link.id);
                const de = d && (d.entries || []).find(x => x.id === link.entryId);
                if (de) {
                    if (newConcept) de.concept = newConcept;
                    de.date = newDate;
                }
            }
            if ((link.kind === 'goal' || (link.kind === 'allocation' && link.targetKind === 'goal')) && link.id) {
                const g = data.goals.find(x => x.id === link.id);
                const gc = g && (g.contributions || []).find(x => (link.gcId && x.id === link.gcId) || x.movementId === mv.id);
                if (gc) {
                    if (newConcept) gc.note = newConcept;
                    gc.date = newDate;
                }
            }

            saveData('movement-updated');
            closeModal();
            renderAll();
            toast('Movimiento actualizado');
        };
    }

    /* =========================================================
       VINCULACIÓN GLOBAL DE EVENTOS Y SINCRONIZACIÓN ENTRE MÓDULOS
       ========================================================= */
    function bindGlobal() {
        if (!containerEl || containerEl.dataset.dv2Bound === '1') return;
        containerEl.dataset.dv2Bound = '1';

        containerEl.addEventListener('click', (e) => {
            const target = e.target;

            /* Filtro de presupuesto en barra de respaldo */
            const budgetBtn = target.closest('[data-budget-filter]');
            if (budgetBtn) {
                viewFilters.budgetStatus = budgetBtn.dataset.budgetFilter;
                renderAll();
                return;
            }

            /* Resumen del dinero: nueva cuenta, abrir cuenta, horizonte global */
            if (target.closest('#dv2AddAccountBtn')) {
                openAccountEditor(null);
                return;
            }
            const accBtn = target.closest('[data-open-account]');
            if (accBtn) {
                openAccountDetailModal(accBtn.dataset.openAccount);
                return;
            }
            if (target.closest('#dv2HorizonBtn')) {
                openHorizonCalendarModal();
                return;
            }

            /* Wallets & Mini-Wallets */
            if (target.closest('#dv2AddWallet')) {
                openWalletModal(null);
                return;
            }
            if (target.closest('#dv2ReleaseWallet')) {
                openReleaseWalletModal(null);
                return;
            }
            const relBtn = target.closest('[data-release-wallet]');
            if (relBtn) {
                e.stopPropagation();
                openReleaseWalletModal(relBtn.dataset.releaseWallet);
                return;
            }
            const expBtn = target.closest('[data-expand-subcats]');
            if (expBtn) {
                e.stopPropagation();
                const id = expBtn.dataset.expandSubcats;
                if (viewFilters.expandedSubcats.has(id)) viewFilters.expandedSubcats.delete(id);
                else viewFilters.expandedSubcats.add(id);
                renderAll();
                return;
            }
            const subVerBtn = target.closest('[data-subcat-versions]');
            if (subVerBtn) {
                e.stopPropagation();
                const [itemId, subId] = subVerBtn.dataset.subcatVersions.split('::');
                openVersionsModal(itemId, subId);
                return;
            }
            const miniBtn = target.closest('[data-miniwallet-open]');
            if (miniBtn) {
                e.stopPropagation();
                const [wId, encSub] = miniBtn.dataset.miniwalletOpen.split('::');
                openWalletDetailModal(wId, decodeURIComponent(encSub || ''));
                return;
            }
            const walletCard = target.closest('[data-wallet]');
            if (walletCard) {
                openWalletDetailModal(walletCard.dataset.wallet, '');
                return;
            }

            /* Debts */
            if (target.closest('#dv2AddDebt')) {
                openDebtModal(null);
                return;
            }
            const debtFilterBtn = target.closest('[data-debtstatus]');
            if (debtFilterBtn) {
                viewFilters.debtStatus = debtFilterBtn.dataset.debtstatus;
                renderAll();
                return;
            }
            const settleBtn = target.closest('[data-settle-debt]');
            if (settleBtn) {
                e.stopPropagation();
                openSettleDebtModal(settleBtn.dataset.settleDebt);
                return;
            }
            const debtRow = target.closest('[data-debt]');
            if (debtRow) {
                openDebtDetailModal(debtRow.dataset.debt);
                return;
            }

            /* Loans */
            if (target.closest('#dv2AddLoan')) {
                openLoanModal(null);
                return;
            }
            const loanFilterBtn = target.closest('[data-loanstatus]');
            if (loanFilterBtn) {
                viewFilters.loanStatus = loanFilterBtn.dataset.loanstatus;
                renderAll();
                return;
            }
            const loanCard = target.closest('[data-loan]');
            if (loanCard) {
                openLoanDetailModal(loanCard.dataset.loan);
                return;
            }

            /* Saving Goals */
            if (target.closest('#dv2AddGoal')) {
                openGoalModal(null);
                return;
            }
            const goalContribBtn = target.closest('[data-goalcontrib]');
            if (goalContribBtn) {
                e.stopPropagation();
                openGoalDetailModal(goalContribBtn.dataset.goalcontrib, true);
                return;
            }
            const goalCard = target.closest('[data-goal]');
            if (goalCard) {
                openGoalDetailModal(goalCard.dataset.goal, false);
                return;
            }

            /* Recurring */
            if (target.closest('#dv2AddRecurring')) {
                openRecurringModal(null);
                return;
            }
            const recFilterBtn = target.closest('[data-recurringstatus]');
            if (recFilterBtn) {
                viewFilters.recurringStatus = recFilterBtn.dataset.recurringstatus;
                renderAll();
                return;
            }
            const recCard = target.closest('[data-recurring]');
            if (recCard) {
                openRecurringDetailModal(recCard.dataset.recurring);
                return;
            }

            /* Historial derecho */
            if (target.closest('#dv2AddMovement')) {
                openMovementModal('out');
                return;
            }
            const quickDelBtn = target.closest('[data-action="quick-delete-movement"]');
            if (quickDelBtn) {
                e.stopPropagation();
                if (deleteMovementById(quickDelBtn.dataset.id)) {
                    toast('Movimiento eliminado');
                }
                return;
            }
            const editMvRow = target.closest('[data-action="edit-movement"]');
            if (editMvRow) {
                openEditMovementModal(editMvRow.dataset.id);
            }
        });

        containerEl.addEventListener('change', (e) => {
            const target = e.target;
            if (target.id === 'dv2HFMonth') {
                histFilter.month = target.value;
                renderRight();
            } else if (target.id === 'dv2HFType') {
                histFilter.type = target.value;
                renderRight();
            } else if (target.id === 'dv2HFAccount') {
                histFilter.account = target.value;
                renderRight();
            }
        });
    }

    let _moduleChangeBound = false;
    function bindModuleChange() {
        if (_moduleChangeBound) return;
        document.addEventListener('app:module-changed', (e) => {
            const src = e.detail && e.detail.source;
            if (!src || src === 'mi-dinero' || src === 'dinero') return;
            data = loadData();
            if (containerEl && containerEl.isConnected) {
                renderAll();
            }
        });
        const onBudgetTransferCompleted = (e) => {
            const detail = (e && e.detail) || {};
            /* Idempotente: si ya se ejecutó por llamada directa, pending será 0 y no duplicará */
            notifyBudgetTransfer({ ...detail, silent: true });
        };

        const onBudgetTransferReverted = (e) => {
            const detail = (e && e.detail) || {};
            const mk = detail.budgetMonth || detail.month || currentMonthKey();
            data = loadData();
            revertBudgetMonthDistribution(mk);
        };

        window.addEventListener('dinero:budget-transfer-completed', onBudgetTransferCompleted);
        document.addEventListener('dinero:budget-transfer-completed', onBudgetTransferCompleted);
        window.addEventListener('dinero:budget-transfer-reverted', onBudgetTransferReverted);
        document.addEventListener('dinero:budget-transfer-reverted', onBudgetTransferReverted);

        _moduleChangeBound = true;
    }

    /* =========================================================
       BRIDGE API CON APP.JS, PRESUPUESTO Y VIAJES
       ========================================================= */
    function getBudgetItems(monthKey) {
        const mk = monthKey || currentMonthKey();
        const items = [];

        (data.recurring || [])
            .filter(r => r.active !== false && r.includeInBudget)
            .forEach(r => {
                items.push({
                    id: r.id,
                    type: 'recurring',
                    name: r.name,
                    emoji: r.emoji,
                    budget: round2(getEffectiveAmount(r, mk) || Number(r.amount || 0)),
                    accountId: r.accountId || null
                });
            });

        (data.wallets || [])
            .filter(w => w.includeInBudget)
            .forEach(w => {
                items.push({
                    id: w.id,
                    type: 'wallet',
                    name: w.name,
                    emoji: w.emoji,
                    budget: walletBudgetAmount(w, mk),
                    accountId: w.accountId || null
                });
            });

        (data.loans || [])
            .filter(l => l.includeInBudget && Number(l.paidCount || 0) < Number(l.installments || 0))
            .forEach(l => {
                items.push({
                    id: l.id,
                    type: 'loan',
                    name: l.name,
                    emoji: l.emoji,
                    budget: round2(getEffectiveAmount(l, mk) || Number(l.installmentAmount || 0)),
                    accountId: l.accountId || null
                });
            });

        (data.goals || [])
            .filter(g => g.includeInBudget)
            .forEach(g => {
                const bud = getGoalMonthBudget(g, mk);
                if (bud > 0) {
                    items.push({
                        id: g.id,
                        type: 'goal',
                        name: g.name,
                        emoji: g.emoji,
                        budget: bud,
                        accountId: g.accountId || null
                    });
                }
            });

        (data.debts || [])
            .filter(d => d.includeInBudget)
            .forEach(d => {
                ensureDebtEntries(d);
                if (d.netBalance < -0.005) {
                    items.push({
                        id: d.id,
                        type: 'debt',
                        name: d.name,
                        emoji: d.emoji,
                        budget: getDebtMonthBudget(d, mk),
                        accountId: d.accountId || null
                    });
                }
            });

        return items;
    }

    function updateBudgetItemAmount(id, type, newAmount, monthKey) {
        const mk = monthKey || currentMonthKey();
        const amt = round2(Math.max(0, Number(newAmount) || 0));
        const map = {
            wallet: 'wallets',
            recurring: 'recurring',
            loan: 'loans',
            goal: 'goals',
            debt: 'debts'
        };
        const col = map[type];
        if (!col || !Array.isArray(data[col])) return false;

        const item = data[col].find(x => x.id === id);
        if (!item) return false;

        setVersionBudget(item, mk, amt, true);
        if (type === 'recurring') item.amount = amt;
        if (type === 'loan') item.installmentAmount = amt;
        if (type === 'goal') item.contribution = amt;

        saveData('budget-item-updated');
        if (containerEl && containerEl.isConnected) renderAll();
        return true;
    }

    function getTripSavings() {
        const g = data.goals.find(x => x.id === 'g-trip-fund' || x.isTripGoal || /viaje/i.test(String(x.name || '')));
        if (!g) return { goalTotal: 0, saved: 0, contributions: [] };
        return {
            goalTotal: round2(Number(g.target || 0)),
            saved: round2(Number(g.saved || 0)),
            contributions: Array.isArray(g.contributions) ? g.contributions : []
        };
    }

    function addTripSavingsContribution(payload) {
        if (!payload) return null;
        const amt = round2(Number(payload.amount) || 0);
        if (amt <= 0) return null;
        let g = data.goals.find(x => x.id === 'g-trip-fund' || x.isTripGoal || /viaje/i.test(String(x.name || '')));
        if (!g) {
            g = {
                id: 'g-trip-fund',
                emoji: '✈️',
                name: 'Fondo Viajes',
                target: round2(Number(payload.goalTotal) || 0) || null,
                saved: 0,
                frequency: 'none',
                contribution: 0,
                nextDate: '',
                contributions: [],
                includeInBudget: false,
                budgetAmount: 0,
                versions: {},
                subcategories: [],
                plannedSplits: []
            };
            data.goals.unshift(g);
        }
        const date = String(payload.date || todayISO()).slice(0, 10);
        const note = payload.note || payload.concept || 'Aportación Fondo Viajes';
        const gcId = uid('gc');
        const mvId = uid('mv');
        g.contributions = g.contributions || [];
        g.contributions.push({ id: gcId, date, amount: amt, note, movementId: mvId });
        g.saved = round2(Number(g.saved || 0) + amt);
        data.movements.unshift({
            id: mvId,
            date,
            concept: note,
            amount: amt,
            type: 'allocation',
            accountId: g.accountId || null,
            module: 'Objetivos',
            category: g.name,
            link: { kind: 'trip-savings', id: g.id, gcId, noBankImpact: true }
        });
        saveData('trip-savings-added');
        if (containerEl && containerEl.isConnected) renderAll();
        return g;
    }

    function syncTripGoal(payload) {
        if (!payload || !payload.tripId) return null;
        let g = data.goals.find(x => x.tripId === payload.tripId);
        if (!g) {
            g = {
                id: uid('goal'),
                tripId: payload.tripId,
                isTripGoal: true,
                emoji: '✈️',
                name: payload.name || 'Viaje',
                target: round2(Number(payload.target) || 0) || null,
                saved: round2(Number(payload.saved) || 0),
                frequency: 'none',
                contribution: 0,
                nextDate: '',
                contributions: [],
                includeInBudget: false,
                budgetAmount: 0,
                versions: {},
                subcategories: [],
                plannedSplits: []
            };
            data.goals.push(g);
        } else {
            if (payload.name) g.name = payload.name;
            if (payload.target !== undefined) g.target = round2(Number(payload.target) || 0) || null;
            if (payload.saved !== undefined) g.saved = round2(Number(payload.saved) || 0);
        }
        saveData('trip-goal-synced');
        return g;
    }

    function syncTripCommitments(tripId, pendings) {
        if (!tripId) return;
        data.recurring = data.recurring.filter(r => r.tripId !== tripId);
        (Array.isArray(pendings) ? pendings : []).forEach(p => {
            const amt = round2(Number(p.amount) || 0);
            if (amt <= 0) return;
            data.recurring.push({
                id: uid('rec'),
                tripId,
                isTripCommitment: true,
                emoji: '✈️',
                name: p.concept || p.name || 'Pago viaje',
                amount: amt,
                budgetAmount: amt,
                period: 'none',
                nextDate: p.date || todayISO(),
                accountId: p.accountId || null,
                active: true,
                includeInBudget: false,
                versions: {},
                subcategories: [],
                plannedSplits: [],
                history: []
            });
        });
        saveData('trip-commitments-synced');
    }

    function registerExternalIncome(payload) {
        const res = registerIncomeMovement(payload);
        return res ? res.movement : null;
    }

    function registerExternalExpense(payload) {
        if (!payload) return null;
        const amt = round2(Math.abs(Number(payload.amount) || 0));
        if (amt <= 0) return null;
        const accounts = getAccounts();
        const acc = payload.accountId ? accounts.find(a => a.id === payload.accountId) : accounts[0];
        const mv = registerMovement({
            date: payload.date || todayISO(),
            concept: payload.concept || 'Gasto',
            amount: -amt,
            type: 'out',
            accountId: acc ? acc.id : null,
            module: payload.module || 'Presupuesto',
            category: payload.category || 'Gasto',
            subcategory: payload.subcategory || '',
            link: payload.link || { kind: 'expense' }
        });
        if (payload.walletId) {
            const w = data.wallets.find(x => x.id === payload.walletId);
            if (w) {
                w.movements = w.movements || [];
                w.movements.push({
                    id: uid('wm'),
                    date: String(payload.date || todayISO()).slice(0, 10),
                    concept: payload.concept || 'Gasto',
                    amount: amt,
                    type: 'out',
                    subcategory: payload.subcategory || ''
                });
                saveData('external-wallet-expense');
                if (containerEl && containerEl.isConnected) renderAll();
            }
        }
        return mv;
    }

    function isValidContainer(el) {
        if (!el || el.nodeType !== 1) return false;
        if (['BUTTON', 'A', 'LI', 'SPAN', 'INPUT', 'SELECT', 'LABEL'].includes(el.tagName)) return false;
        if (el.closest('nav, aside, header, .sidebar, .sidenav, [role="navigation"], [role="tablist"]')) return false;
        return true;
    }

    function resolveContainer(container) {
        if (isValidContainer(container)) return container;
        if (typeof container === 'string') {
            const el = document.querySelector(container);
            if (isValidContainer(el)) return el;
        }
        if (isValidContainer(containerEl) && containerEl.isConnected) return containerEl;
        const selectors = [
            '#sec-mi-dinero', '#section-mi-dinero', '#view-mi-dinero', '#mi-dinero',
            '#sec-dinero', '#section-dinero', '#view-dinero', '#dinero',
            '[data-section="mi-dinero"]', '[data-section="dinero"]'
        ];
        for (const s of selectors) {
            const el = document.querySelector(s);
            if (isValidContainer(el)) return el;
        }
        return null;
    }

    const api = {
        init(container) {
            const target = resolveContainer(container);
            if (target) containerEl = target;
            data = loadData();
            checkAndResetWalletsForNewMonth();
            loadFxRate();
            if (containerEl) render(containerEl);
        },
        mount(c) { api.init(c); },
        onShow(c) { api.init(c); },
        render(c) {
            const target = resolveContainer(c);
            if (target) render(target);
        },
        refresh() { renderAll(); },
        reloadFromStorage() {
            data = loadData();
            if (containerEl && containerEl.isConnected) renderAll();
        },
        getData: () => data,
        getState: () => data,
        getLoans: () => data.loans,
        payLoanInstallment,
        getSavings: () => ({
            totalSaved: round2(data.goals.reduce((s, g) => s + Number(g.saved || 0), 0)),
            goals: data.goals
        }),
        getTripSavings,
        addTripSavingsContribution,
        getTripCommitments: () => data.recurring.filter(r => r.tripId || r.isTripCommitment),
        syncTripGoal,
        syncTripCommitments,
        registerExternalIncome,
        registerExternalExpense,
        getBudgetItems,
        updateBudgetItemAmount,
        addWalletMovement,
        registerIncomeMovement,
        notifyBudgetTransfer,
        distributeExtraIncome,
        distributeBudgetFullMonth,
        revertBudgetMonthDistribution,
        distributeExtraIncome,
        distributeBudgetFullMonth,
        revertBudgetMonthDistribution,
        openMovementModal,
        openAccountEditor,
        openWalletModal,
        openGoalModal,
        openLoanModal,
        openRecurringModal,
        openDebtModal,
        closeModal
    };

    function bindToApp() {
        if (!window.App) return false;
        App.getDineroData = () => data;
        App.updateBudgetItemAmount = updateBudgetItemAmount;
        App.addWalletMovement = addWalletMovement;
        App.registerIncomeMovement = registerIncomeMovement;
        App.notifyDineroBudgetTransfer = notifyBudgetTransfer;
        App.revertDineroBudgetMonth = revertBudgetMonthDistribution;
        if (typeof App.registerSection === 'function') {
            App.registerSection('mi-dinero', api);
            App.registerSection('dinero', api);
        }
        const target = resolveContainer();
        if (target && !target.querySelector('.dv2-wrap')) {
            api.init(target);
        }
        return true;
    }

    if (!bindToApp()) {
        document.addEventListener('DOMContentLoaded', bindToApp);
        window.addEventListener('load', bindToApp);
    }

    return api;
})();

window.DineroApp = DineroApp;