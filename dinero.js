/* =============================================================================
   DINERO.JS · v4.3.1 — Módulo de gestión de dinero personal
   - Sincronización reactiva entre módulos y limpieza de datos semilla
   - Wallets con subcategorías como Mini-Wallets autónomas y agregación auto
   - Historial unificado 100 % trazable con filtros avanzados
   - Préstamos con cuota, próximo pago y cálculo bidireccional
   - Modal enriquecido de movimientos bancarios (ajuste, ingreso, gasto, traspaso)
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

    /* =========================================================
       DATOS POR DEFECTO (Fase 1: sin ítems semilla fantasma)
       ========================================================= */
    const FALLBACK_EUR_USD = 1.16;
    const DEFAULT_MOCK = {
        version: 2,
        settings: { horizonDays: 7 },
        lastWalletResetMonth: '',
        commitments: [],
        wallets: [],
        debts: [],
        loans: [],
        goals: [
            {
                id: 'g-trip-fund', emoji: '✈️', name: 'Fondo Viajes',
                target: 0, saved: 0, frequency: 'none', contribution: 0, nextDate: '',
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
    function loadData() {
        const parsed = App.loadStored('finanzas_dinero_v2', getDefaultDineroData()) || {};
        if (!parsed.version) parsed.version = 2;
        if (!parsed.settings) parsed.settings = { horizonDays: 7 };
        if (!parsed.lastWalletResetMonth) parsed.lastWalletResetMonth = '';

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
                });
            });
        });

        /* Normalizar y migrar apuntes consolidados (entries) en Debts */
        (parsed.debts || []).forEach(d => {
            ensureDebtEntries(d);
        });

        /* Fase 1: Purgar ítem semilla legado 'g-savings' / 'Savings' aunque tenga saldo o presupuesto previo */
        let storageNeedsSync = false;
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
            try { App.saveStored('finanzas_dinero_v2', parsed); } catch (e) {}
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
        App.saveStored('finanzas_dinero_v2', data);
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
        if (item.accountId && idx.byId.has(item.accountId)) {
            return idx.byId.get(item.accountId);
        }
        if (item.accountName) {
            const needle = String(item.accountName).trim().toLowerCase();
            if (idx.byName.has(needle)) return idx.byName.get(needle);
            const firstWord = needle.split(' ')[0];
            if (firstWord) {
                return idx.list.find(a => String(a.name || '').toLowerCase().includes(firstWord)) || null;
            }
        }
        return null;
    }

    /* Fase 2: Resuelve la cuenta de una Mini-Wallet (hereda la del Wallet padre si no tiene propia) */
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

    function passesAccountFilter(item, accIndex) {
        if (viewFilters.accountId === 'all') return true;
        const acc = resolveAccount(item, accIndex);
        if (acc && acc.id === viewFilters.accountId) return true;
        /* Si es un Wallet con Mini-Wallets vinculadas a esa cuenta, también pasa el filtro */
        if (Array.isArray(item.subcategories) && item.subcategories.length > 0) {
            return item.subcategories.some(sub => {
                const subAcc = resolveSubAccount(item, sub, accIndex);
                return !!(subAcc && subAcc.id === viewFilters.accountId);
            });
        }
        return false;
    }

    function passesAllFilters(item, accIndex) {
        return passesBudgetFilter(item) && passesAccountFilter(item, accIndex);
    }

    function goalIsDateActive(g) {
        if (g.target != null && g.target > 0 && g.saved >= g.target) return false;
        return !!(g.nextDate && g.frequency !== 'none');
    }

    function goalMatchesFilter(g, accIndex) {
        if (!passesAllFilters(g, accIndex)) return false;
        const done = g.target != null && g.target > 0 && g.saved >= g.target;
        if (viewFilters.goalStatus === 'dateActive') return goalIsDateActive(g);
        if (viewFilters.goalStatus === 'done') return done;
        return true;
    }

    function recurringMatchesFilter(r, accIndex) {
        if (!passesAllFilters(r, accIndex)) return false;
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
            if (includedSubs.length > 0) {
                return round2(includedSubs.reduce((s, sub) => s + Number(getEffectiveVersion(sub, mk).budgetAmount || 0), 0));
            }
        }
        const v = getEffectiveVersion(item, mk);
        return Number(v.budgetAmount || 0);
    }

    function setVersionBudget(item, mk, amount) {
        if (!item.versions) item.versions = {};
        if (!item.versions[mk]) item.versions[mk] = {};
        item.versions[mk].budgetAmount = round2(Number(amount) || 0);
        item.versions[mk]._manualOverride = true;
        if (mk === currentMonthKey()) item.budgetAmount = item.versions[mk].budgetAmount;
    }

    function recalcParentBudget(item, mk) {
        const targetMk = mk || currentMonthKey();
        const includedSubs = (item.subcategories || []).filter(s => s.includeInBudget !== false);
        if (includedSubs.length === 0) return;
        let sum = 0;
        includedSubs.forEach(sub => {
            const v = getEffectiveVersion(sub, targetMk);
            sum += Number(v.budgetAmount || 0);
        });
        setVersionBudget(item, targetMk, sum);
        if (!item.versions[targetMk]) item.versions[targetMk] = {};
        item.versions[targetMk].subcategories = item.subcategories.map(s => ({
            id: s.id,
            name: s.name,
            icon: s.icon,
            budgetAmount: Number(getEffectiveVersion(s, targetMk).budgetAmount || 0)
        }));
    }

    /* =========================================================
       MINI-WALLETS: CÁLCULOS Y TRAZABILIDAD POR SUBCATEGORÍA (Fase 2)
       ========================================================= */
    function movementMatchesSubcat(m, sub) {
        if (!m || !sub) return false;
        const subName = String(sub.name || '').trim().toLowerCase();
        const subId = String(sub.id || '').trim();
        if (m.subcategory) {
            const mSub = String(m.subcategory).trim();
            if (subId && mSub === subId) return true;
            if (subName && mSub.toLowerCase() === subName) return true;
            return false;
        }
        /* Compatibilidad con formato histórico 'Concepto (Subcategoría)' */
        if (subName && m.concept) {
            const c = String(m.concept).trim().toLowerCase();
            if (c.endsWith(`(${subName})`)) return true;
        }
        return false;
    }

    function subWalletBudget(sub, mk) {
        const v = getEffectiveVersion(sub, mk || currentMonthKey());
        return round2(Number(v.budgetAmount || 0));
    }

    function subWalletSpent(w, sub, mk) {
        const targetMk = mk || currentMonthKey();
        return round2((w.movements || [])
            .filter(m => m.type === 'out' && String(m.date || '').startsWith(targetMk) && movementMatchesSubcat(m, sub))
            .reduce((s, m) => s + Number(m.amount || 0), 0));
    }

    function subWalletBalance(w, sub) {
        return round2((w.movements || [])
            .filter(m => movementMatchesSubcat(m, sub))
            .reduce((s, m) => s + (m.type === 'out' ? -Number(m.amount || 0) : Number(m.amount || 0)), 0));
    }

    function walletBudgetAmount(w, mk) {
        const targetMk = mk || currentMonthKey();
        const subs = w.subcategories || [];
        if (subs.length > 0) {
            return round2(subs.reduce((s, sub) => s + subWalletBudget(sub, targetMk), 0));
        }
        return round2(Number(getEffectiveVersion(w, targetMk).budgetAmount || 0));
    }

    /* =========================================================
       CÁLCULOS FINANCIEROS
       ========================================================= */
    function realBalance(accountId) {
        if (accountId && accountId !== 'all') {
            const acc = getAccounts().find(a => a.id === accountId);
            return Number(acc ? acc.balance : 0) || 0;
        }
        return getAccounts().reduce((s, a) => s + (Number(a.balance) || 0), 0);
    }

    function pendingCommitments() {
        const list = [];
        const today = todayISO();
        const accIndex = buildAccountIndex();

        data.commitments.filter(c => !c.executed).forEach(c => {
            list.push({ ...c, accountId: c.accountId || null, source: 'commitment' });
        });

        data.debts.filter(d => d.kind === 'pay' && d.returned < d.total && d.includeInBudget !== false).forEach(d => {
            const acc = resolveAccount(d, accIndex);
            list.push({
                id: d.id, name: d.name, amount: round2(d.total - d.returned),
                dueDate: d.dueDate || '2099-12-31',
                accountId: acc ? acc.id : (d.accountId || null),
                source: 'debt'
            });
        });

        data.loans.filter(l => l.paidCount < l.installments).forEach(l => {
            const acc = resolveAccount(l, accIndex);
            list.push({
                id: l.id, name: 'Cuota ' + l.name, amount: l.installmentAmount,
                dueDate: l.nextDate || '2099-12-31',
                accountId: acc ? acc.id : (l.accountId || null),
                source: 'loan'
            });
        });

        data.recurring.filter(r => r.active).forEach(r => {
            const acc = resolveAccount(r, accIndex);
            list.push({
                id: r.id, name: r.name, amount: r.amount,
                dueDate: r.nextDate || '2099-12-31',
                accountId: acc ? acc.id : (r.accountId || null),
                source: 'recurring'
            });
        });

        data.goals.filter(g => g.nextDate && g.frequency !== 'none').forEach(g => {
            const acc = resolveAccount(g, accIndex);
            list.push({
                id: g.id, name: 'Ahorro ' + g.name, amount: g.contribution,
                dueDate: g.nextDate,
                accountId: acc ? acc.id : (g.accountId || null),
                source: 'goal'
            });
        });

        ((window.App && App.data && App.data.expenses) || []).filter(e => (e.status === 'previsto' || e.status === 'pendiente') && e.date >= today).forEach(e => {
            list.push({
                id: e.id, name: e.concept, amount: e.amount,
                dueDate: e.date,
                accountId: e.accountId || null,
                source: 'budget'
            });
        });

        return list;
    }

    function commitmentsWithin(days) {
        return pendingCommitments().filter(c => {
            const d = daysFromToday(c.dueDate);
            return d >= 0 && d <= days;
        });
    }

    function availableNow(accountId) {
        let commitments = commitmentsWithin(data.settings.horizonDays);
        if (accountId && accountId !== 'all') {
            commitments = commitments.filter(c => c.accountId === accountId);
        }
        return round2(realBalance(accountId) - commitments.reduce((s, c) => s + (Number(c.amount) || 0), 0));
    }

    function availableGlobal(accountId) {
        let commitments = pendingCommitments();
        if (accountId && accountId !== 'all') {
            commitments = commitments.filter(c => c.accountId === accountId);
        }
        return round2(realBalance(accountId) - commitments.reduce((s, c) => s + (Number(c.amount) || 0), 0));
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

    function debtStatus(d) {
        if (d.total > 0 && d.returned >= d.total) return 'done';
        if (d.returned > 0) return 'partial';
        return 'pending';
    }

    function ensureDebtEntries(d) {
        if (!d) return;
        if (!Array.isArray(d.entries)) {
            const migrated = [];
            const initTotal = round2(Number(d.total || 0));
            if (initTotal > 0) {
                migrated.push({
                    id: uid('de'),
                    entryType: 'charge',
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
                            entryType: 'payment',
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
                        entryType: 'payment',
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
        }
        recalcDebtTotals(d);
    }

    function recalcDebtTotals(d) {
        if (!d) return;
        const entries = Array.isArray(d.entries) ? d.entries : [];
        d.total = round2(entries
            .filter(e => e.entryType === 'charge')
            .reduce((s, e) => s + (Number(e.amount) || 0), 0));
        d.returned = round2(entries
            .filter(e => e.entryType === 'payment')
            .reduce((s, e) => s + (Number(e.amount) || 0), 0));
        d.history = entries
            .filter(e => e.entryType === 'payment')
            .map(e => ({
                id: e.id,
                date: e.date,
                amount: round2(Number(e.amount) || 0),
                note: e.concept || 'Abono'
            }));
    }

    function getDebtMonthBudget(d, mk) {
        const targetMk = mk || currentMonthKey();
        if (!d || !d.includeInBudget) return 0;
        const hasSplits = Array.isArray(d.plannedSplits) && d.plannedSplits.length > 0;
        if (hasSplits) {
            return round2(getEffectiveAmount(d, targetMk));
        }
        const customAmt = round2(getEffectiveAmount(d, targetMk));
        if (customAmt > 0) return customAmt;
        return Math.max(0, round2(Number(d.total || 0) - Number(d.returned || 0)));
    }

    function loanPending(l) {
        return round2((l.installments - l.paidCount) * l.installmentAmount);
    }

    function goalRemaining(g) {
        return g.target == null ? null : Math.max(0, round2(g.target - g.saved));
    }

    function goalFinishDate(g) {
        if (g.target == null || !g.contribution || g.frequency === 'none') return null;
        const remaining = goalRemaining(g);
        if (remaining <= 0) return '¡Objetivo alcanzado! 🎉';
        const stepsPerMonth = g.frequency === 'weekly' ? 4.33 : g.frequency === 'biweekly' ? 2 : 1;
        const months = Math.ceil(remaining / (g.contribution * stepsPerMonth));
        return fmtDate(addMonths(g.nextDate || todayISO(), months - 1));
    }

    function periodLabel(p) {
        return {
            weekly: 'Semanal', biweekly: 'Quincenal', monthly: 'Mensual',
            quarterly: 'Trimestral', semiannual: 'Semestral', annual: 'Anual'
        }[p] || p;
    }

    function walletSpentThisMonth(w, mk) {
        const targetMk = mk || currentMonthKey();
        const subs = w.subcategories || [];
        if (subs.length > 0) {
            const subSum = round2(subs.reduce((s, sub) => s + subWalletSpent(w, sub, targetMk), 0));
            const uncategorized = round2((w.movements || [])
                .filter(m => m.type === 'out' && String(m.date || '').startsWith(targetMk) && !subs.some(sub => movementMatchesSubcat(m, sub)))
                .reduce((s, m) => s + Number(m.amount || 0), 0));
            return round2(subSum + uncategorized);
        }
        return round2((w.movements || [])
            .filter(m => m.type === 'out' && String(m.date || '').startsWith(targetMk))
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
        .dv2-global-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 12px 16px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; margin-bottom: 16px; }
        .dv2-global-filters-label { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); }
        .dv2-filter-pill { border: 1px solid var(--border); background: var(--bg); color: var(--text-secondary); border-radius: 999px; padding: 7px 14px; font-size: 12.5px; font-weight: 700; cursor: pointer; font-family: inherit; transition: all .15s; display: inline-flex; align-items: center; gap: 6px; }
        .dv2-filter-pill.sel { background: var(--primary); color: #fff; border-color: var(--primary); }
        .dv2-filter-pill:hover:not(.sel) { border-color: var(--primary); color: var(--primary); }
        .dv2-active-account-banner { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: color-mix(in srgb, var(--primary) 10%, var(--bg-card)); border: 1px solid color-mix(in srgb, var(--primary) 35%, transparent); border-radius: 12px; font-size: 13px; margin-bottom: 16px; }
        .dv2-active-account-banner strong { color: var(--primary); }
        .dv2-active-account-banner button { margin-left: auto; background: var(--primary); color: #fff; border: none; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; }
        .dv2-kpi-accounts { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--border); }
        .dv2-kpi-acc { display: flex; justify-content: space-between; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px; font-size: 11.5px; cursor: pointer; transition: background .12s; }
        .dv2-kpi-acc:hover { background: var(--bg); }
        .dv2-kpi-acc.sel { background: color-mix(in srgb, var(--primary) 14%, transparent); font-weight: 800; color: var(--primary); }
        .dv2-kpi-acc-name { display: flex; align-items: center; gap: 5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .dv2-kpi-acc-amt { font-variant-numeric: tabular-nums; flex-shrink: 0; }
        .dv2-acc-quick-btn { background: none; border: 1px solid transparent; color: var(--text-muted); border-radius: 5px; padding: 2px 5px; font-size: 10px; cursor: pointer; transition: all .15s; flex-shrink: 0; }
        .dv2-acc-quick-btn:hover { border-color: var(--primary); color: var(--primary); background: var(--bg-card); }
        .dv2-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; padding: 16px; box-shadow: var(--shadow-sm); position: relative; overflow: hidden; transition: box-shadow .2s, transform .2s; }
        .dv2-card::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--dv2-accent, var(--primary)); border-radius: 4px 0 0 4px; }
        .dv2-card:hover { box-shadow: var(--shadow-md); }
        .dv2-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
        @media (max-width: 900px) { .dv2-kpis { grid-template-columns: 1fr; } }
        .dv2-kpi { padding: 18px 18px 16px 20px; }
        .dv2-kpi-label { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .6px; color: var(--text-muted); display: flex; align-items: center; gap: 7px; margin-bottom: 8px; }
        .dv2-kpi-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--dv2-accent, var(--primary)); }
        .dv2-kpi-value { font-size: 26px; font-weight: 800; line-height: 1.1; margin-bottom: 4px; color: var(--text); }
        .dv2-kpi-value.negative { color: var(--danger); }
        .dv2-kpi-meta { font-size: 11.5px; color: var(--text-secondary); }
        .dv2-kpi-control { margin-top: 12px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .dv2-select, .dv2-input, .dv2-textarea { background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: 8px; padding: 7px 9px; font-size: 12.5px; font-family: inherit; outline: none; transition: border-color .15s; min-width: 0; }
        .dv2-select:focus, .dv2-input:focus, .dv2-textarea:focus { border-color: var(--primary); }
        .dv2-textarea { width: 100%; resize: vertical; min-height: 54px; }
        .dv2-mini-btn { border: 1px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 8px; padding: 7px 10px; font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 6px; transition: all .15s; }
        .dv2-mini-btn:hover { border-color: var(--primary); color: var(--primary); }
        .dv2-horizon { display: inline-flex; align-items: center; gap: 6px; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 4px 8px; }
        .dv2-horizon input { width: 46px; border: none; background: transparent; color: var(--text); font-weight: 800; font-size: 13px; text-align: center; outline: none; font-family: inherit; }
        .dv2-horizon span { font-size: 11.5px; color: var(--text-muted); font-weight: 600; }
        .dv2-summary-banner { position: relative; overflow: hidden; border-radius: 18px; padding: 18px 18px 20px; margin-bottom: 16px; background: linear-gradient(135deg, color-mix(in srgb, #2563eb 15%, var(--bg-card)) 0%, color-mix(in srgb, #8b5cf6 13%, var(--bg-card)) 55%, color-mix(in srgb, #0ea5e9 11%, var(--bg-card)) 100%); border: 1px solid color-mix(in srgb, #2563eb 30%, var(--border)); box-shadow: var(--shadow-md); }
        .dv2-summary-banner::before { content: ''; position: absolute; inset: 0; pointer-events: none; background: radial-gradient(520px 130px at 8% -20%, color-mix(in srgb, #2563eb 22%, transparent), transparent 70%), radial-gradient(420px 120px at 95% 130%, color-mix(in srgb, #8b5cf6 18%, transparent), transparent 70%); }
        .dv2-summary-head { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
        .dv2-summary-title { display: inline-flex; align-items: center; gap: 10px; font-size: 15.5px; font-weight: 800; letter-spacing: .2px; color: var(--text); }
        .dv2-summary-chip { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .6px; color: #fff; background: linear-gradient(135deg, #2563eb, #8b5cf6); border-radius: 999px; padding: 4px 11px; box-shadow: 0 2px 8px rgba(37,99,235,.35); }
        .dv2-kpis-v3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; position: relative; }
        @media (max-width: 900px) { .dv2-kpis-v3 { grid-template-columns: 1fr; } }
        .dv2-kpi3 { background: color-mix(in srgb, var(--bg-card) 88%, transparent); backdrop-filter: blur(4px); border: 1px solid color-mix(in srgb, var(--dv2-accent, var(--primary)) 28%, var(--border)); border-radius: 14px; padding: 16px 16px 14px; box-shadow: var(--shadow-sm); }
        .dv2-kpi3-label { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .6px; color: var(--dv2-accent, var(--text-muted)); display: flex; align-items: center; gap: 7px; margin-bottom: 8px; }
        .dv2-kpi3-value { font-size: 26px; font-weight: 800; line-height: 1.1; margin-bottom: 4px; color: var(--text); font-variant-numeric: tabular-nums; }
        .dv2-kpi3-value.negative { color: var(--danger); }
        .dv2-pill-select { appearance: none; -webkit-appearance: none; border: 1px solid color-mix(in srgb, var(--dv2-accent, var(--primary)) 45%, var(--border)); background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 10%, var(--bg)); color: var(--dv2-accent, var(--primary)); border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 800; font-family: inherit; cursor: pointer; outline: none; transition: all .15s; }
        .dv2-pill-select:hover { background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 18%, var(--bg)); }
        .dv2-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }
        .dv2-grid-wide { grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
        .dv2-wallet { cursor: pointer; text-align: left; }
        .dv2-wallet-top { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
        .dv2-emoji { width: 38px; height: 38px; border-radius: 11px; display: inline-flex; align-items: center; justify-content: center; font-size: 19px; background: color-mix(in srgb, var(--dv2-accent, var(--primary)) 14%, var(--bg)); flex-shrink: 0; }
        .dv2-wallet-name { font-weight: 700; font-size: 13.5px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .dv2-wallet-amt { font-size: 21px; font-weight: 800; }
        .dv2-wallet-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; font-size: 11px; color: var(--text-muted); }
        .dv2-wallet-detail { margin-top: 12px; border-top: 1px dashed var(--border); padding-top: 10px; display: none; }
        .dv2-wallet.open .dv2-wallet-detail { display: block; }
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
        .dv2-progress-meta { display: flex; justify-content: space-between; font-size: 11px; color: var(--text-muted); }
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
        .dv2-budget-badge.off { background: var(--border-light); color: var(--text-muted); }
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
        .dv2-subcat-editor-row { display: grid; grid-template-columns: 30px 1fr 90px 30px; gap: 6px; align-items: center; margin-bottom: 6px; }
        .dv2-subcat-editor-row.with-acc { grid-template-columns: 30px 1fr 84px 110px 30px; }
        @media (max-width: 520px) { .dv2-subcat-editor-row.with-acc { grid-template-columns: 30px 1fr 80px 30px; } .dv2-subcat-editor-row.with-acc select { grid-column: 2 / 4; } }
        .dv2-subcat-editor-row input, .dv2-subcat-editor-row select { width: 100%; padding: 6px 8px; font-size: 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--text); }
        .dv2-subcat-editor-row .icon-prev { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; font-size: 16px; background: var(--bg); border: 1px solid var(--border); border-radius: 6px; cursor: pointer; }
        .dv2-subcat-editor-row .del { background: none; border: none; color: var(--text-muted); cursor: pointer; width: 30px; height: 30px; border-radius: 6px; }
        .dv2-subcat-editor-row .del:hover { color: var(--danger); background: var(--danger-light); }
        .dv2-expand-btn { background: none; border: 1px solid var(--border); color: var(--text-secondary); width: 30px; height: 30px; border-radius: 9px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all .2s; flex-shrink: 0; font-size: 12px; }
        .dv2-expand-btn:hover { border-color: var(--dv2-accent, var(--primary)); color: var(--dv2-accent, var(--primary)); }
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
        .dv2-modal.wide { width: min(640px, 96vw); }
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
        .dv2-debt-row-title { font-weight: 700; font-size: 13px; color: var(--text); line-height: 1.25; }
        .dv2-debt-row-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 3px; font-size: 11px; color: var(--text-muted); }
        .dv2-debt-budget-pill { display: inline-flex; align-items: center; gap: 4px; font-size: 10px; font-weight: 800; padding: 1px 7px; border-radius: 999px; background: color-mix(in srgb, var(--success) 15%, transparent); color: var(--success); }
        .dv2-debt-type-pill { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 800; padding: 3px 9px; border-radius: 999px; white-space: nowrap; }
        .dv2-debt-type-pill.pay { background: color-mix(in srgb, #ef4444 14%, transparent); color: #ef4444; }
        .dv2-debt-type-pill.receive { background: color-mix(in srgb, #0ea5e9 14%, transparent); color: #0ea5e9; }
        .dv2-debt-acc-date { font-size: 11.5px; line-height: 1.35; white-space: nowrap; }
        .dv2-debt-date-overdue { color: var(--danger); font-weight: 800; }
        .dv2-debt-prog-cell { min-width: 130px; }
        .dv2-debt-prog-bar { height: 7px; border-radius: 999px; background: var(--border-light); overflow: hidden; margin-bottom: 4px; }
        .dv2-debt-prog-fill { height: 100%; border-radius: 999px; transition: width .3s ease; }
        .dv2-debt-prog-txt { font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
        .dv2-debt-pending-cell { text-align: right; font-weight: 800; font-size: 13.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .dv2-debt-quick-btn { border: 1px solid color-mix(in srgb, #ef4444 45%, var(--border)); background: color-mix(in srgb, #ef4444 8%, var(--bg-card)); color: #ef4444; border-radius: 8px; padding: 5px 10px; font-size: 11.5px; font-weight: 700; cursor: pointer; font-family: inherit; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; transition: all .15s; }
        .dv2-debt-quick-btn:hover { background: #ef4444; color: #fff; border-color: #ef4444; }
        .dv2-debt-scoreboard { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
        @media (max-width: 560px) { .dv2-debt-scoreboard { grid-template-columns: 1fr; } }
        .dv2-debt-kpi-box { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 11px 12px; }
        .dv2-debt-kpi-lbl { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); margin-bottom: 4px; }
        .dv2-debt-kpi-num { font-size: 19px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.15; }
        .dv2-debt-tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--border); padding-bottom: 8px; }
        .dv2-debt-tab { border: 1px solid var(--border); background: var(--bg); color: var(--text-secondary); border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 6px; transition: all .15s; }
        .dv2-debt-tab.sel { background: var(--primary); color: #fff; border-color: var(--primary); }
        .dv2-debt-entry-bar { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
        .dv2-debt-entry-modes { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
        .dv2-debt-emode-btn { border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 9px; padding: 8px 10px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; display: flex; align-items: center; justify-content: center; gap: 6px; transition: all .15s; }
        .dv2-debt-emode-btn.sel.charge { border-color: #f59e0b; background: color-mix(in srgb, #f59e0b 14%, var(--bg-card)); color: #d97706; }
        .dv2-debt-emode-btn.sel.payment { border-color: var(--success); background: color-mix(in srgb, var(--success) 14%, var(--bg-card)); color: var(--success); }
        .dv2-debt-timeline-row { display: flex; align-items: center; gap: 10px; padding: 9px 11px; border-radius: 9px; border: 1px solid var(--border-light); margin-bottom: 6px; cursor: pointer; transition: transform .12s, box-shadow .12s; }
        .dv2-debt-timeline-row:hover { transform: translateY(-1px); box-shadow: var(--shadow-sm); }
        .dv2-debt-timeline-row.charge { background: color-mix(in srgb, #f59e0b 6%, var(--bg-card)); border-color: color-mix(in srgb, #f59e0b 26%, var(--border-light)); }
        .dv2-debt-timeline-row.payment { background: color-mix(in srgb, var(--success) 6%, var(--bg-card)); border-color: color-mix(in srgb, var(--success) 26%, var(--border-light)); }
        .dv2-debt-tbadge { font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 6px; text-transform: uppercase; letter-spacing: .3px; flex-shrink: 0; }
        .dv2-debt-tbadge.charge { background: color-mix(in srgb, #f59e0b 18%, transparent); color: #d97706; }
        .dv2-debt-tbadge.payment { background: color-mix(in srgb, var(--success) 18%, transparent); color: var(--success); }
        @keyframes dv2Fade { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
    `; }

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
        try { saveData(); App.saveData(); } catch (e) {}

        if (results.length) {
            try {
                results.forEach(r => {
                    if (r.action === 'devuelto') {
                        toast(`${r.name}: devueltos ${fmtMoney(r.amount)} a la cuenta`, 'success');
                        if (typeof App.addHistory === 'function') {
                            App.addHistory('mi-dinero', `Cierre mes: ${r.name} → ${r.amount.toFixed(2)} € devueltos`);
                        }
                    } else {
                        toast(`${r.name}: saldo negativo (${fmtMoney(r.amount)}), revísalo`, 'warning');
                    }
                });
            } catch (e) {}
        }
    }

    /* =========================================================
       RENDER PRINCIPAL
       ========================================================= */
    function render(container) {
        App.injectStylesheet('dinero-v2-styles', moduleCSS());
        bindModuleChange();
        if (container) containerEl = container;
        const target = container || containerEl;
        if (!target) return;

        const accountOptions = getAccounts().map(a => {
            const active = viewFilters.accountId === a.id;
            return `<button class="dv2-filter-pill ${active ? 'sel' : ''}" data-account-filter="${a.id}">
                ${renderIcon(a.icon || '🏦', 14)} ${escapeHtml(a.name)}
            </button>`;
        }).join('');

        const budgetOptions = [
            { v: 'all', l: 'Todos' },
            { v: 'included', l: '✓ Incluido en presupuesto' },
            { v: 'excluded', l: '✗ No incluido' }
        ].map(o =>
            `<button class="dv2-filter-pill ${viewFilters.budgetStatus === o.v ? 'sel' : ''}" data-budget-filter="${o.v}">${o.l}</button>`
        ).join('');

        target.innerHTML = `
            <div class="dv2-global-filters" id="dv2GlobalFilters">
                <span class="dv2-global-filters-label">Cuenta:</span>
                <button class="dv2-filter-pill ${viewFilters.accountId === 'all' ? 'sel' : ''}" data-account-filter="all">Todas</button>
                ${accountOptions}
                <span class="dv2-global-filters-label" style="margin-left:12px;">Presupuesto:</span>
                ${budgetOptions}
            </div>
            <div class="dv2-wrap">
                <div class="dv2-col-left" id="dv2Left"></div>
                <aside class="dv2-col-right" id="dv2Right"></aside>
            </div>
            <div class="dv2-modal-backdrop" id="dv2ModalRoot"></div>
            <div class="dv2-modal-backdrop sub" id="dv2SubModalRoot"></div>
        `;
        bindGlobal();
        renderAll();
    }

    function syncGlobalFilterPills() {
        if (!containerEl) return;
        containerEl.querySelectorAll('#dv2GlobalFilters [data-account-filter]').forEach(btn => {
            btn.classList.toggle('sel', btn.dataset.accountFilter === viewFilters.accountId);
        });
        containerEl.querySelectorAll('#dv2GlobalFilters [data-budget-filter]').forEach(btn => {
            btn.classList.toggle('sel', btn.dataset.budgetFilter === viewFilters.budgetStatus);
        });
    }

    function renderAll() {
        if (!containerEl) return;
        const accIndex = buildAccountIndex();
        syncGlobalFilterPills();
        renderLeft(accIndex);
        renderRight(accIndex);
    }

    function sectionHead(key, title, sub, actionLabel, actionId) {
        const c = SECTION_COLORS[key];
        return `
            <div class="dv2-section-head" style="--dv2-accent:${c}">
                <div class="dv2-section-title">
                    <span class="dv2-badge">${sectionIcon(key)}</span>
                    <span>${title}</span>
                    ${sub ? `<span class="dv2-section-sub">· ${sub}</span>` : ''}
                </div>
                ${actionLabel ? `<button class="dv2-add-btn" id="${actionId}" style="--dv2-accent:${c}"><i class="fas fa-plus"></i> ${actionLabel}</button>` : ''}
            </div>`;
    }

    function sectionIcon(key) {
        return {
            summary: '💶', wallets: '👛', debts: '🔄', loans: '🏦',
            goals: '🎯', recurring: '🔁', history: '🕘'
        }[key] || '💠';
    }

    function renderLeft(accIndex) {
        const idx = accIndex || buildAccountIndex();
        const left = containerEl.querySelector('#dv2Left');
        if (!left) return;
        left.innerHTML = `
            ${renderSummary(idx)}
            ${renderWallets(idx)}
            ${renderRecurring(idx)}
            ${renderLoans(idx)}
            ${renderDebts(idx)}
            ${renderGoals(idx)}
        `;
    }

    const HORIZON_OPTIONS = [
        { v: 1, l: '1 día' }, { v: 3, l: '3 días' }, { v: 7, l: '1 semana' },
        { v: 14, l: '2 semanas' }, { v: 30, l: '1 mes' }
    ];

    /* --------------------- RESUMEN / KPIs --------------------- */
    function renderKpiAccounts(kpiType, accIndex) {
        return accIndex.list.map(a => {
            let val = 0;
            if (kpiType === 'real') val = Number(a.balance || 0);
            else if (kpiType === 'now') val = availableNow(a.id);
            else if (kpiType === 'global') val = availableGlobal(a.id);
            const active = viewFilters.accountId === a.id;
            const quickMovBtn = kpiType === 'real'
                ? `<button type="button" class="dv2-acc-quick-btn" data-acc-mov="${a.id}" title="Registrar movimiento o ajuste en ${escapeHtml(a.name)}"><i class="fas fa-sliders"></i></button>`
                : '';
            return `<div class="dv2-kpi-acc ${active ? 'sel' : ''}" data-account-filter="${a.id}">
                <span class="dv2-kpi-acc-name">${renderIcon(a.icon || '🏦', 12)} ${escapeHtml(a.name)}</span>
                <span style="display:inline-flex;align-items:center;gap:5px;">
                    <span class="dv2-kpi-acc-amt">${fmtMoney(val)}</span>
                    ${quickMovBtn}
                </span>
            </div>`;
        }).join('');
    }

    function renderSummary(accIndex) {
        const real = realBalance(viewFilters.accountId);
        const now = availableNow(viewFilters.accountId);
        const glob = availableGlobal(viewFilters.accountId);
        const h = data.settings.horizonDays;
        const horizonOptions = HORIZON_OPTIONS.map(o =>
            `<option value="${o.v}" ${Number(o.v) === Number(h) ? 'selected' : ''}>${o.l}</option>`
        ).join('');

        return `
        <section class="dv2-section dv2-summary-section" style="--dv2-accent:${SECTION_COLORS.summary}">
            <div class="dv2-summary-banner">
                <div class="dv2-summary-head">
                    <div class="dv2-summary-title"><span class="dv2-badge" style="background:linear-gradient(135deg,#2563eb,#8b5cf6)">💶</span> Resumen del dinero</div>
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                        <span class="dv2-summary-chip">Indicadores clave</span>
                    </div>
                </div>
                <div class="dv2-kpis-v3">
                    <div class="dv2-kpi3" style="--dv2-accent:#2563eb">
                        <div class="dv2-kpi3-label"><span class="dv2-kpi-dot" style="background:#2563eb"></span> Saldo Real en Cuentas</div>
                        <div class="dv2-kpi3-value">${fmtMoney(real)}</div>
                        <div class="dv2-kpi-accounts" data-kpi="real">${renderKpiAccounts('real', accIndex)}</div>
                    </div>
                    <div class="dv2-kpi3" style="--dv2-accent:#f59e0b">
                        <div class="dv2-kpi3-label"><span class="dv2-kpi-dot" style="background:#f59e0b"></span> Disponible Ahora</div>
                        <div class="dv2-kpi3-value ${now < 0 ? 'negative' : ''}">${fmtMoney(now)}</div>
                        <div class="dv2-kpi-accounts" data-kpi="now">${renderKpiAccounts('now', accIndex)}</div>
                        <div class="dv2-kpi-control">
                            <span style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text-muted)">Horizonte:</span>
                            <select class="dv2-pill-select" id="dv2Horizon" style="--dv2-accent:#f59e0b">${horizonOptions}</select>
                        </div>
                    </div>
                    <div class="dv2-kpi3" style="--dv2-accent:#8b5cf6">
                        <div class="dv2-kpi3-label"><span class="dv2-kpi-dot" style="background:#8b5cf6"></span> Disponible Global</div>
                        <div class="dv2-kpi3-value ${glob < 0 ? 'negative' : ''}">${fmtMoney(glob)}</div>
                        <div class="dv2-kpi-accounts" data-kpi="global">${renderKpiAccounts('global', accIndex)}</div>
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
            if (isWallet) {
                const subBal = subWalletBalance(item, sub);
                const subBud = subWalletBudget(sub, mk);
                const subSpent = subWalletSpent(item, sub, mk);
                const subAcc = resolveSubAccount(item, sub);
                const encodedSub = encodeURIComponent(sub.name || '');
                return `
                <div class="dv2-subcat-row" data-miniwallet-open="${item.id}::${encodedSub}" style="cursor:pointer;" title="Abrir detalle de ${escapeHtml(sub.name)}">
                    <span>${renderIcon(sub.icon || '·', 14)}</span>
                    <div style="flex:1;min-width:0;">
                        <div class="dv2-subcat-name">${escapeHtml(sub.name)}</div>
                        ${subAcc ? `<div style="font-size:10px;color:var(--text-muted);"><i class="fas fa-link"></i> ${escapeHtml(subAcc.name)}</div>` : ''}
                    </div>
                    <div style="text-align:right;">
                        <div class="dv2-subcat-amt" style="color:${subBal < 0 ? 'var(--danger)' : 'var(--text)'};">${fmtMoney(subBal)}</div>
                        ${subBud > 0 ? `<div style="font-size:10px;color:var(--text-muted);">${fmtMoney(subSpent)} / ${fmtMoney(subBud)}</div>` : ''}
                    </div>
                    <div class="dv2-subcat-actions">
                        <button type="button" class="dv2-history-btn" data-subcat-versions="${item.id}::${sub.id}" title="Versiones mensuales" style="width:22px;height:22px;font-size:10px;">
                            <i class="fas fa-clock-rotate-left"></i>
                        </button>
                    </div>
                </div>`;
            }

            const v = getEffectiveVersion(sub, mk);
            const amt = Number(v.budgetAmount || 0);
            return `
            <div class="dv2-subcat-row">
                <span>${renderIcon(sub.icon || '·', 14)}</span>
                <span class="dv2-subcat-name">${escapeHtml(sub.name)}</span>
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
        const cards = data.wallets.filter(w => passesAllFilters(w, accIndex)).map(w => {
            const bal = walletBalance(w);
            const bud = walletBudgetAmount(w, mk);
            const spent = walletSpentThisMonth(w, mk);
            const pct = bud > 0 ? Math.min(100, Math.round((spent / bud) * 100)) : 0;
            const accName = escapeHtml(getAccountName(w, accIndex));
            const isOpen = viewFilters.expandedSubcats.has(w.id);
            const hasSubcats = (w.subcategories || []).length > 0;
            const movCount = (w.movements || []).length;

            return `
            <div class="dv2-card dv2-wallet" style="--dv2-accent:#f59e0b" data-wallet="${w.id}" title="Clic para gestionar movimientos y editar">
                <div class="dv2-wallet-top">
                    ${hasSubcats ? `<button type="button" class="dv2-expand-arrow ${isOpen ? 'open' : ''}" data-expand-subcats="${w.id}" title="Ver Mini-Wallets"><i class="fas fa-caret-right"></i></button>` : ''}
                    <span class="dv2-emoji">${renderIcon(w.emoji || '👛', 19)}</span>
                    <div style="flex:1;min-width:0;">
                        <div class="dv2-wallet-name">${escapeHtml(w.name)}</div>
                        <div style="font-size:10px;color:var(--text-muted);"><i class="fas fa-link"></i> ${accName}</div>
                    </div>
                    <button type="button" class="dv2-history-btn" data-versions="${w.id}" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i></button>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:baseline;gap:6px;">
                    <div class="dv2-wallet-amt" style="color:${bal < 0 ? 'var(--danger)' : 'var(--text)'}">${fmtMoney(bal)}</div>
                    ${w.includeInBudget ? `<span class="dv2-budget-badge">Presupuesto</span>` : ''}
                </div>
                ${bud > 0 ? `
                <div class="dv2-progress" style="--dv2-accent:#f59e0b"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>
                <div class="dv2-progress-meta"><span>Gastado mes: ${fmtMoney(spent)}</span><span>Límite: ${fmtMoney(bud)}</span></div>` : ''}
                <div class="dv2-wallet-foot">
                    <span>${hasSubcats ? `${w.subcategories.length} Mini-Wallets` : `${movCount} ${movCount === 1 ? 'movimiento' : 'movimientos'}`}</span>
                    <span>${bud > 0 ? `${pct}% usado` : 'Sin límite mensual'}</span>
                </div>
                ${renderSubcatsHTML(w, true)}
            </div>`;
        }).join('');

        return `
        <section class="dv2-section" style="--dv2-accent:${SECTION_COLORS.wallets}">
            ${sectionHead('wallets', 'WALLETS & POCKETS', 'Monederos y sobres de gasto', '+ Nuevo monedero', 'dv2AddWallet')}
            <div class="dv2-grid">${cards || '<div class="dv2-empty">No hay monederos con este filtro</div>'}</div>
        </section>`;
    }

    /* --------------------- DEBTS (Tabla compacta consolidada) --------------------- */
    function debtMatchesFilter(d, accIndex) {
        if (!passesAllFilters(d, accIndex)) return false;
        const st = debtStatus(d);
        if (viewFilters.debtStatus === 'pending') return st !== 'done';
        if (viewFilters.debtStatus === 'done') return st === 'done';
        return true;
    }

    function renderDebts(accIndex) {
        const mk = currentMonthKey();
        const baseFiltered = data.debts.filter(d => passesAllFilters(d, accIndex));

        const totalToPay = round2(baseFiltered
            .filter(d => d.kind === 'pay' && d.returned < d.total)
            .reduce((s, d) => s + Math.max(0, round2(d.total - d.returned)), 0));
        const totalToReceive = round2(baseFiltered
            .filter(d => d.kind === 'receive' && d.returned < d.total)
            .reduce((s, d) => s + Math.max(0, round2(d.total - d.returned)), 0));

        const visibleDebts = baseFiltered.filter(d => {
            const st = debtStatus(d);
            if (viewFilters.debtStatus === 'pending') return st !== 'done';
            if (viewFilters.debtStatus === 'done') return st === 'done';
            return true;
        });

        const filterOpts = [
            { v: 'pending', l: 'Pendientes' },
            { v: 'done', l: 'Completadas' },
            { v: 'all', l: 'Todas' }
        ];

        const rowsHtml = visibleDebts.map(d => {
            ensureDebtEntries(d);
            const isPay = d.kind === 'pay';
            const col = isPay ? '#ef4444' : '#0ea5e9';
            const remaining = Math.max(0, round2(d.total - d.returned));
            const pct = d.total > 0 ? Math.min(100, Math.round((d.returned / d.total) * 100)) : 0;
            const isDone = d.total > 0 && d.returned >= d.total;
            const chargeCount = (d.entries || []).filter(e => e.entryType === 'charge').length;
            const accName = escapeHtml(getAccountName(d, accIndex));
            const monthBudget = getDebtMonthBudget(d, mk);
            const isOverdue = !isDone && d.dueDate && daysFromToday(d.dueDate) < 0;

            return `
            <tr data-debt="${d.id}" title="Clic para abrir el desglose completo">
                <td>
                    <div class="dv2-debt-concept-cell">
                        <span class="dv2-debt-row-icon">${renderIcon(d.emoji || '🔄', 18)}</span>
                        <div style="min-width:0;">
                            <div class="dv2-debt-row-title">${escapeHtml(d.name)}</div>
                            <div class="dv2-debt-row-meta">
                                <span>${chargeCount} ${chargeCount === 1 ? 'concepto' : 'conceptos'}</span>
                                ${d.includeInBudget && !isDone ? `<span class="dv2-debt-budget-pill"><i class="fas fa-check-circle"></i> Presupuesto · ${fmtMoney(monthBudget)}</span>` : ''}
                            </div>
                        </div>
                    </div>
                </td>
                <td>
                    <span class="dv2-debt-type-pill ${isPay ? 'pay' : 'receive'}">
                        ${isPay ? '↑ Devolver' : '↓ Cobrar'}
                    </span>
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
                        <div class="dv2-debt-prog-fill" style="width:${pct}%;background:${isDone ? 'var(--success)' : col};"></div>
                    </div>
                    <div class="dv2-debt-prog-txt">${fmtMoney(d.returned)} / ${fmtMoney(d.total)}</div>
                </td>
                <td class="dv2-debt-pending-cell" style="color:${isDone ? 'var(--success)' : col};">
                    ${isDone ? '✅ 0,00 €' : fmtMoney(remaining)}
                </td>
                <td style="text-align:right;">
                    <button type="button" class="dv2-debt-quick-btn" data-debt-quickadd="${d.id}" title="Añadir concepto o pago rápido">
                        <i class="fas fa-plus"></i> Apunte
                    </button>
                </td>
            </tr>`;
        }).join('');

        return `
        <section class="dv2-section" style="--dv2-accent:${SECTION_COLORS.debts}">
            ${sectionHead('debts', 'DEBTS', 'Dinero temporalmente fuera de su sitio', '+ Nueva deuda', 'dv2AddDebt')}
            <div class="dv2-debts-filter-bar">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text-muted)">Mostrar:</span>
                    <span class="dv2-filter-chips">${filterOpts.map(o =>
                        `<button class="dv2-fchip ${viewFilters.debtStatus === o.v ? 'sel' : ''}" data-debtstatus="${o.v}">${o.l}</button>`).join('')}</span>
                </div>
                <div class="dv2-debts-summary-pills">
                    <span class="dv2-debt-sum-pill pay"><i class="fas fa-arrow-up"></i> Total por pagar: <strong>${fmtMoney(totalToPay)}</strong></span>
                    <span class="dv2-debt-sum-pill receive"><i class="fas fa-arrow-down"></i> Total por cobrar: <strong>${fmtMoney(totalToReceive)}</strong></span>
                </div>
            </div>
            ${visibleDebts.length ? `
            <div class="dv2-debt-table-wrap">
                <table class="dv2-debt-table">
                    <thead>
                        <tr>
                            <th>Concepto</th>
                            <th>Tipo</th>
                            <th>Cuenta y Fecha</th>
                            <th>Progreso</th>
                            <th style="text-align:right;">Pendiente</th>
                            <th style="text-align:right;">Acción</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>` : '<div class="dv2-empty">Nada registrado con este filtro</div>'}
        </section>`;
    }

    /* --------------------- LOANS (Fase 4: cuota + próximo pago visibles) --------------------- */
    function loanMatchesFilter(l, accIndex) {
        if (!passesAllFilters(l, accIndex)) return false;
        const done = l.paidCount >= l.installments;
        if (viewFilters.loanStatus === 'active') return !done;
        if (viewFilters.loanStatus === 'completed') return done;
        return true;
    }

    function renderLoans(accIndex) {
        const cards = data.loans.filter(l => loanMatchesFilter(l, accIndex)).map(l => {
            const pending = loanPending(l);
            const pct = l.installments ? Math.round(l.paidCount / l.installments * 100) : 0;
            const done = l.paidCount >= l.installments;
            const accName = escapeHtml(getAccountName(l, accIndex));
            const isOpen = viewFilters.expandedSubcats.has(l.id);
            const hasSubcats = (l.subcategories || []).length > 0;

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
                <div class="dv2-progress-meta"><span>Pagado: ${fmtMoney(round2(l.financed - pending))}</span><span>Cuotas: ${l.paidCount}/${l.installments}</span></div>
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
        const cards = data.goals.filter(g => goalMatchesFilter(g, accIndex)).map(g => {
            const pct = g.target ? Math.min(100, Math.round(g.saved / g.target * 100)) : null;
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
                ${g.target != null ? `
                <div class="dv2-progress" style="--dv2-accent:#10b981"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>
                <div class="dv2-progress-meta"><span>Faltan: ${fmtMoney(rem)}</span><span>Fin est.: ${goalFinishDate(g) || '—'}</span></div>` : ''}
                <div class="dv2-wallet-foot" style="margin-top:10px">
                    <span>${g.frequency !== 'none' && g.nextDate ? `<i class="fas fa-clock" style="font-size:10px"></i> Próxima: ${fmtDate(g.nextDate)} · ${fmtMoney(g.contribution)}` : '<span class="dv2-note-flag">Sin aportación programada</span>'}</span>
                    <button class="dv2-mini-btn" data-goalcontrib="${g.id}"><i class="fas fa-plus"></i> Aportar</button>
                </div>
                ${renderSubcatsHTML(g, false)}
            </div>`;
        }).join('');

        return `
        <section class="dv2-section" style="--dv2-accent:${SECTION_COLORS.goals}">
            ${sectionHead('goals', 'SAVING GOALS', 'Metas con seguimiento', '+ Nuevo objetivo', 'dv2AddGoal')}
            ${filterRowHtml('goalStatus', [{ v: 'dateActive', l: '📅 Fecha activa' }, { v: 'done', l: 'Completados' }, { v: 'all', l: 'Todos' }])}
            <div class="dv2-grid dv2-grid-wide">${cards || '<div class="dv2-empty">' + (viewFilters.goalStatus === 'dateActive' ? 'Ningún objetivo con aportación programada' : 'Sin objetivos con este filtro') + '</div>'}</div>
        </section>`;
    }

    /* --------------------- RECURRING --------------------- */
    function renderRecurring(accIndex) {
        const cards = data.recurring.filter(r => recurringMatchesFilter(r, accIndex)).map(r => {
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
                        <div style="font-size:10px;color:var(--text-muted)"><i class="fas fa-link"></i> ${accName}</div>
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
            ${sectionHead('recurring', 'RECURRING & SUBSCRIPTIONS', 'Compromisos periódicos', '+ Nuevo pago', 'dv2AddRecurring')}
            ${filterRowHtml('recurringStatus', [{ v: 'active', l: '🟢 Activo' }, { v: 'paused', l: '⏸ Pausados' }, { v: 'all', l: 'Todos' }])}
            <div class="dv2-grid">${cards || '<div class="dv2-empty">' + (viewFilters.recurringStatus === 'active' ? 'Sin pagos activos con este filtro' : 'Nada con este filtro') + '</div>'}</div>
        </section>`;
    }

    /* --------------------- HISTORIAL UNIFICADO (Fase 3) --------------------- */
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
            ['out', '💸 Gastos (Salidas)'],
            ['in', '💰 Ingresos (Entradas)'],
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
                        const isTransfer = String(m.type || '').startsWith('transfer');
                        const isAdj = m.type === 'adjustment';
                        const iconBg = isAdj
                            ? 'color-mix(in srgb, #8b5cf6 15%, transparent)'
                            : isTransfer
                                ? 'var(--border-light)'
                                : isIn
                                    ? 'color-mix(in srgb, var(--success) 15%, transparent)'
                                    : 'color-mix(in srgb, var(--danger) 12%, transparent)';
                        const iconColor = isAdj
                            ? '#8b5cf6'
                            : isTransfer
                                ? 'var(--text-muted)'
                                : isIn
                                    ? 'var(--success)'
                                    : 'var(--danger)';
                        const icon = isAdj
                            ? 'fa-scale-balanced'
                            : isTransfer
                                ? 'fa-right-left'
                                : isIn
                                    ? 'fa-arrow-down'
                                    : 'fa-arrow-up';
                        const linkTxt = linkLabel(m.link);
                        const subTag = m.subcategory ? ` (${m.subcategory})` : '';
                        const modTag = inferMovementModule(m);
                        const metaParts = [
                            fmtDate(m.date),
                            acc ? acc.name : 'Sin cuenta',
                            linkTxt ? (linkTxt + subTag) : (m.category ? m.category + subTag : modTag)
                        ].filter(Boolean);
                        const amtColor = isAdj
                            ? '#8b5cf6'
                            : isTransfer
                                ? 'var(--text-muted)'
                                : isIn
                                    ? 'var(--success)'
                                    : 'var(--danger)';
                        return `
                        <div class="dv2-hist-row" data-action="edit-movement" data-id="${m.id}" style="cursor:pointer;">
                            <span class="dv2-hist-icon" style="background:${iconBg};color:${iconColor}"><i class="fas ${icon}"></i></span>
                            <div class="dv2-hist-main">
                                <div class="dv2-hist-concept">${escapeHtml(m.concept)}</div>
                                <div class="dv2-hist-sub">${escapeHtml(metaParts.join(' · '))}</div>
                            </div>
                            <span class="dv2-hist-amt" style="color:${amtColor}">${isIn ? '+' : '−'}${fmtMoney(Math.abs(m.amount))}</span>
                        </div>`;
                    }).join('') : '<div class="dv2-empty">No hay movimientos con estos filtros</div>'}
                </div>
            </div>
        </section>`;
    }

    function linkLabel(link) {
        if (!link) return '';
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
        let list = data.movements;
        if (viewFilters.accountId !== 'all') {
            list = list.filter(m => m.accountId === viewFilters.accountId);
        }
        return list
            .map((m, idx) => ({ m, idx, ts: parseDateTs(m.date) }))
            .filter(({ m }) => histFilter.month === 'all' || String(m.date || '').startsWith(histFilter.month))
            .filter(({ m }) => {
                if (histFilter.type === 'all') return true;
                if (histFilter.type === 'adjustment') return m.type === 'adjustment';
                return String(m.type || '').startsWith(histFilter.type);
            })
            .filter(({ m }) => histFilter.account === 'all' || m.accountId === histFilter.account)
            .sort((a, b) => (b.ts - a.ts) || (a.idx - b.idx))
            .map(({ m }) => m);
    }

    /* =========================================================
       DELEGACIÓN DE EVENTOS (Global, Izquierda y Derecha)
       ========================================================= */
    let _keyboardBound = false;
    function bindGlobal() {
        const root = containerEl.querySelector('#dv2ModalRoot');
        const subRoot = containerEl.querySelector('#dv2SubModalRoot');

        if (root) root.addEventListener('click', (e) => { if (e.target === root) closeModal(); });
        if (subRoot) subRoot.addEventListener('click', (e) => { if (e.target === subRoot) closeSubModal(); });

        if (!_keyboardBound) {
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    const sub = document.getElementById('dv2SubModalRoot');
                    if (sub && sub.classList.contains('show')) closeSubModal();
                    else closeModal();
                }
            });
            _keyboardBound = true;
        }

        /* Delegación en todo el contenedor: cubre barra superior + tarjetas KPI dinámicas */
        if (containerEl && !containerEl.dataset.dv2Bound) {
            containerEl.dataset.dv2Bound = '1';
            containerEl.addEventListener('click', (e) => {
                const quickMovBtn = e.target.closest('[data-acc-mov]');
                if (quickMovBtn) {
                    e.stopPropagation();
                    openMovementModal(null, { accountId: quickMovBtn.dataset.accMov });
                    return;
                }
                const accBtn = e.target.closest('[data-account-filter]');
                if (accBtn) {
                    e.stopPropagation();
                    viewFilters.accountId = accBtn.dataset.accountFilter;
                    renderAll();
                    return;
                }
                const budBtn = e.target.closest('[data-budget-filter]');
                if (budBtn) {
                    e.stopPropagation();
                    viewFilters.budgetStatus = budBtn.dataset.budgetFilter;
                    renderAll();
                }
            });
        }

        const left = containerEl.querySelector('#dv2Left');
        const right = containerEl.querySelector('#dv2Right');
        if (left) bindLeftDelegated(left);
        if (right) bindRightDelegated(right);
    }

    function bindLeftDelegated(left) {
        left.addEventListener('change', (e) => {
            if (e.target && e.target.id === 'dv2Horizon') {
                const v = Math.max(0, Math.min(365, parseInt(e.target.value || '7', 10)));
                data.settings.horizonDays = v;
                saveData();
                renderAll();
            }
        });

        left.addEventListener('click', (e) => {
            /* Botones de cabecera de sección */
            if (e.target.closest('#dv2AddCommitment')) { openCommitmentModal(); return; }
            if (e.target.closest('#dv2AddWallet')) { openWalletModal(); return; }
            if (e.target.closest('#dv2AddDebt')) { openDebtModal(); return; }
            if (e.target.closest('#dv2AddLoan')) { openLoanModal(); return; }
            if (e.target.closest('#dv2AddGoal')) { openGoalModal(); return; }
            if (e.target.closest('#dv2AddRecurring')) { openRecurringModal(); return; }

            /* Chips de filtro por sección */
            const debtSt = e.target.closest('[data-debtstatus]');
            if (debtSt) { viewFilters.debtStatus = debtSt.dataset.debtstatus; renderLeft(); return; }

            const loanSt = e.target.closest('[data-loanstatus]');
            if (loanSt) { viewFilters.loanStatus = loanSt.dataset.loanstatus; renderLeft(); return; }

            const goalSt = e.target.closest('[data-goalstatus]');
            if (goalSt) { viewFilters.goalStatus = goalSt.dataset.goalstatus; renderLeft(); return; }

            const recSt = e.target.closest('[data-recurringstatus]');
            if (recSt) { viewFilters.recurringStatus = recSt.dataset.recurringstatus; renderLeft(); return; }

            /* Botón desplegable de subcategorías */
            const expBtn = e.target.closest('[data-expand-subcats]');
            if (expBtn) {
                e.stopPropagation();
                const id = expBtn.dataset.expandSubcats;
                const subEl = expBtn.closest('.dv2-card')?.querySelector('[data-subcats="' + id + '"]');
                if (subEl) subEl.classList.toggle('open');
                expBtn.classList.toggle('open');
                if (viewFilters.expandedSubcats.has(id)) viewFilters.expandedSubcats.delete(id);
                else viewFilters.expandedSubcats.add(id);
                return;
            }

            /* Botones de versiones */
            const verBtn = e.target.closest('[data-versions]');
            if (verBtn) {
                e.stopPropagation();
                openVersionsModal(verBtn.dataset.versions);
                return;
            }
            const subVerBtn = e.target.closest('[data-subcat-versions]');
            if (subVerBtn) {
                e.stopPropagation();
                const [pid, sid] = subVerBtn.dataset.subcatVersions.split('::');
                openVersionsModal(pid, sid);
                return;
            }

            /* Clic directo en una Mini-Wallet dentro de la tarjeta de Wallet */
            const miniWalletRow = e.target.closest('[data-miniwallet-open]');
            if (miniWalletRow) {
                e.stopPropagation();
                const [wId, encodedSub] = miniWalletRow.dataset.miniwalletOpen.split('::');
                openWalletDetailModal(wId, decodeURIComponent(encodedSub || ''));
                return;
            }

            /* Botón aportar rápido a objetivo */
            const contribBtn = e.target.closest('[data-goalcontrib]');
            if (contribBtn) {
                e.stopPropagation();
                openContributionModal(contribBtn.dataset.goalcontrib);
                return;
            }

            /* Botón rápido + Apunte en fila de Debts */
            const debtQuickAdd = e.target.closest('[data-debt-quickadd]');
            if (debtQuickAdd) {
                e.stopPropagation();
                openDebtDetailModal(debtQuickAdd.dataset.debtQuickadd, { focusQuickAdd: true });
                return;
            }

            /* Clic en tarjetas / filas */
            const walletCard = e.target.closest('[data-wallet]');
            if (walletCard) { openWalletDetailModal(walletCard.dataset.wallet); return; }

            const debtCard = e.target.closest('[data-debt]');
            if (debtCard) { openDebtDetailModal(debtCard.dataset.debt); return; }

            const loanCard = e.target.closest('[data-loan]');
            if (loanCard) { openLoanDetailModal(loanCard.dataset.loan); return; }

            const goalCard = e.target.closest('[data-goal]');
            if (goalCard) { openGoalDetailModal(goalCard.dataset.goal); return; }

            const recCard = e.target.closest('[data-recurring]');
            if (recCard) { openRecurringDetailModal(recCard.dataset.recurring); return; }
        });
    }

    function bindRightDelegated(right) {
        right.addEventListener('click', (e) => {
            if (e.target.closest('#dv2AddMovement')) { openMovementModal(); return; }
            const editRow = e.target.closest('[data-action="edit-movement"]');
            if (editRow) { openMovementModal(editRow.dataset.id); }
        });

        right.addEventListener('change', (e) => {
            const id = e.target && e.target.id;
            if (id === 'dv2HFAccount') { histFilter.account = e.target.value; renderRight(); }
            else if (id === 'dv2HFType') { histFilter.type = e.target.value; renderRight(); }
            else if (id === 'dv2HFMonth') { histFilter.month = e.target.value; renderRight(); }
        });
    }

    /* =========================================================
       NÚCLEO FINANCIERO
       ========================================================= */
    const SINGLE_LINK_KINDS = new Set(['expense', 'income', 'trip-payment']);

    function registerMovement(m) {
        if (m.link && m.link.kind) {
            /* Evitar duplicados exactos por clave única explícita */
            if (m.link.dedupeKey) {
                const exists = data.movements.find(x => x.link && x.link.dedupeKey === m.link.dedupeKey);
                if (exists) return exists;
            }
            /* Para enlaces 1-a-1 externos (gasto/ingreso de presupuesto o pago de viaje) */
            if (SINGLE_LINK_KINDS.has(m.link.kind) && m.link.id) {
                const exists = data.movements.find(x =>
                    x.link && x.link.kind === m.link.kind && x.link.id === m.link.id
                );
                if (exists) return exists;
            }
        }

        const mv = {
            id: uid('mv'),
            date: m.date || todayISO(),
            concept: m.concept,
            amount: round2(m.amount),
            type: m.type,
            accountId: m.accountId || null,
            module: m.module || inferMovementModule(m),
            category: m.category || '',
            subcategory: m.subcategory || '',
            link: m.link || null
        };
        if (m.currency === 'USD') {
            mv.currency = 'USD';
            mv.eurEquivalent = round2(m.amount / eurUsdRate);
        }

        data.movements.unshift(mv);
        const acc = getAccounts().find(a => a.id === mv.accountId);
        if (acc && ['in', 'out', 'transfer-in', 'transfer-out', 'adjustment'].includes(mv.type)) {
            acc.balance = round2(Number(acc.balance || 0) + mv.amount);
            App.saveData();
        }
        saveData();
        renderAll();
        return mv;
    }

    /* Fase 4: Automatización completa al pagar cuota de préstamo */
    function payLoanInstallment(loanId) {
        const l = data.loans.find(x => x.id === loanId);
        if (!l || l.paidCount >= l.installments) return;

        const n = l.paidCount + 1;
        const dedupeKey = `${l.id}:inst:${n}`;
        const already = data.movements.find(m => m.link && m.link.dedupeKey === dedupeKey);
        if (already) return;

        l.payments = l.payments || [];
        l.payments.push({ id: uid('lp'), date: todayISO(), amount: l.installmentAmount, n });
        l.paidCount = n;
        const baseDate = l.nextDate || todayISO();
        l.nextDate = l.paidCount < l.installments ? addMonths(baseDate, 1) : null;

        const acc = resolveAccount(l);
        registerMovement({
            date: todayISO(),
            concept: `Cuota #${n} · ${l.name}`,
            amount: -l.installmentAmount,
            type: 'out',
            accountId: acc ? acc.id : null,
            module: 'Préstamos',
            category: l.name,
            link: { kind: 'loan', id: l.id, dedupeKey }
        });
        App.saveData();
        notifyExternalChange('loan-paid');
        toast(`Cuota #${n} de ${l.name} pagada`, 'success');
    }

    /* =========================================================
       SISTEMA DE MODALES (Principal + Submodal no destructivo)
       ========================================================= */
    let modalPrevFocus = null;

    function ensureModalRoot(rootId, isSub) {
        App.injectStylesheet('dinero-v2-styles', moduleCSS());
        let root = document.getElementById(rootId);
        if (!root) {
            root = document.createElement('div');
            root.className = 'dv2-modal-backdrop' + (isSub ? ' sub' : '');
            root.id = rootId;
            document.body.appendChild(root);
            root.addEventListener('click', (e) => {
                if (e.target === root) {
                    if (isSub) closeSubModal();
                    else closeModal();
                }
            });
        }
        return root;
    }

    function openModal(title, iconColor, bodyHtml, footHtml) {
        const root = ensureModalRoot('dv2ModalRoot', false);
        modalPrevFocus = document.activeElement;
        root.innerHTML = `
            <div class="dv2-modal" role="dialog" aria-modal="true">
                <div class="dv2-modal-head">
                    <div class="dv2-modal-title">${title}</div>
                    <button class="dv2-modal-close" id="dv2ModalX"><i class="fas fa-times"></i></button>
                </div>
                <div class="dv2-modal-body">${bodyHtml}</div>
                <div class="dv2-modal-foot">${footHtml}</div>
            </div>`;
        (window.requestAnimationFrame || (cb => setTimeout(cb, 16)))(() => root.classList.add('show'));
        root.querySelector('#dv2ModalX').onclick = closeModal;
        return root.querySelector('.dv2-modal-body');
    }

    function closeModal() {
        closeSubModal();
        const root = document.getElementById('dv2ModalRoot');
        if (!root) return;
        root.classList.remove('show');
        setTimeout(() => {
            if (!root.classList.contains('show')) root.innerHTML = '';
        }, 220);
        if (modalPrevFocus && modalPrevFocus.focus) {
            try { modalPrevFocus.focus(); } catch (e) {}
        }
    }

    /* Submodal superpuesto para elegir iconos o confirmar acciones sin destruir el modal padre */
    function openSubModal(title, bodyHtml, footHtml) {
        const root = ensureModalRoot('dv2SubModalRoot', true);
        root.innerHTML = `
            <div class="dv2-modal" role="dialog" aria-modal="true">
                <div class="dv2-modal-head">
                    <div class="dv2-modal-title">${title}</div>
                    <button class="dv2-modal-close" id="dv2SubModalX"><i class="fas fa-times"></i></button>
                </div>
                <div class="dv2-modal-body">${bodyHtml}</div>
                <div class="dv2-modal-foot">${footHtml}</div>
            </div>`;
        (window.requestAnimationFrame || (cb => setTimeout(cb, 16)))(() => root.classList.add('show'));
        root.querySelector('#dv2SubModalX').onclick = closeSubModal;
        return root.querySelector('.dv2-modal-body');
    }

    function closeSubModal() {
        const root = document.getElementById('dv2SubModalRoot');
        if (!root) return;
        root.classList.remove('show');
        setTimeout(() => {
            if (!root.classList.contains('show')) root.innerHTML = '';
        }, 220);
    }

    const f = (id, label, inner) => `<div class="dv2-field"><label>${label}</label>${inner}</div>`;
    const inp = (id, opts = {}) => `<input class="dv2-input" id="${id}" ${Object.entries(opts).map(([k, v]) => `${k}="${escapeHtml(v)}"`).join(' ')}>`;
    const sel = (id, options, value) => `<select class="dv2-select" id="${id}">${options.map(o => `<option value="${escapeHtml(o.v)}" ${String(o.v) === String(value) ? 'selected' : ''}>${escapeHtml(o.l)}</option>`).join('')}</select>`;

    const EMOJIS = ['👛', '🛒', '🎮', '🚗', '🎁', '🐱', '✈️', '🏠', '💍', '🎓', '🚨', '💡', '📱', '🎸', '⚽', '💄', '🏦', '🎯', '🔄', '🔁', '📦', '💰'];

    function emojiPicker(name, current) {
        const cur = current || '👛';
        const isUrl = /^(https?:|data:|\/)/.test(String(cur));
        return `
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
                <input class="dv2-input" id="${name}_url" placeholder="URL de imagen (opcional)" value="${isUrl ? escapeHtml(cur) : ''}" style="flex:1;">
                <button class="dv2-mini-btn" id="${name}_clear" type="button">Limpiar</button>
            </div>
            <div class="dv2-emoji-picker" id="${name}">
                ${EMOJIS.map(e => `<button type="button" class="dv2-emoji-opt ${e === cur ? 'sel' : ''}" data-emoji="${e}">${e}</button>`).join('')}
            </div>`;
    }

    function bindEmojiPicker(root, name) {
        const picker = root.querySelector('#' + name);
        if (!picker) return;
        const urlInput = root.querySelector('#' + name + '_url');
        const clearBtn = root.querySelector('#' + name + '_clear');

        picker.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-emoji]');
            if (!btn) return;
            picker.querySelectorAll('.dv2-emoji-opt').forEach(b => b.classList.toggle('sel', b === btn));
            if (urlInput) urlInput.value = '';
        });
        urlInput?.addEventListener('input', () => {
            if (urlInput.value.trim()) {
                picker.querySelectorAll('.dv2-emoji-opt').forEach(b => b.classList.remove('sel'));
            }
        });
        clearBtn?.addEventListener('click', () => {
            if (urlInput) urlInput.value = '';
            picker.querySelectorAll('.dv2-emoji-opt').forEach(b => b.classList.remove('sel'));
            const first = picker.querySelector('.dv2-emoji-opt');
            if (first) first.classList.add('sel');
        });
    }

    function pickedEmoji(root, name) {
        const urlInput = root.querySelector('#' + name + '_url');
        if (urlInput && urlInput.value.trim()) return urlInput.value.trim();
        const selBtn = root.querySelector('#' + name + ' .dv2-emoji-opt.sel');
        return selBtn ? selBtn.dataset.emoji : '👛';
    }

    /* =========================================================
       MODAL HISTORIAL DE VERSIONES
       ========================================================= */
    function findItemById(id) {
        return data.wallets.find(x => x.id === id)
            || data.debts.find(x => x.id === id)
            || data.loans.find(x => x.id === id)
            || data.goals.find(x => x.id === id)
            || data.recurring.find(x => x.id === id)
            || null;
    }

    function openVersionsModal(parentId, subId) {
        const parent = findItemById(parentId);
        if (!parent) { toast('Item no encontrado', 'error'); return; }

        let target = parent;
        let title = parent.name || 'Versiones';
        if (subId) {
            target = (parent.subcategories || []).find(s => s.id === subId);
            if (!target) { toast('Subcategoría no encontrada', 'error'); return; }
            title = `${parent.name} · ${target.name}`;
        }

        const versions = target.versions || {};
        const keys = Object.keys(versions).sort().reverse();

        const rows = keys.length ? keys.map(mk => {
            const v = versions[mk];
            const subs = v.subcategories || [];
            const subList = subs.length
                ? subs.map(s => `${renderIcon(s.icon || '·', 12)} ${escapeHtml(s.name)}: ${fmtMoney(s.budgetAmount || 0)}`).join(' · ')
                : '—';
            return `<tr>
                <td class="col-month">${fmtMonth(mk)}</td>
                <td class="col-budget">${fmtMoney(v.budgetAmount || 0)}</td>
                <td class="col-subs">${subList}</td>
                <td class="col-actions">
                    <button class="dv2-mini-btn" data-restore-version="${mk}" title="Restaurar esta versión al mes actual"><i class="fas fa-rotate-left"></i></button>
                    <button class="dv2-mini-btn" data-delete-version="${mk}" style="color:var(--danger)" title="Eliminar versión"><i class="fas fa-trash"></i></button>
                </td>
            </tr>`;
        }).join('') : '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:20px">Sin versiones guardadas</td></tr>';

        const body = openModal(
            `<span class="dv2-badge" style="background:#8b5cf6"><i class="fas fa-clock-rotate-left"></i></span> Historial de versiones · ${escapeHtml(title)}`,
            '#8b5cf6',
            `<div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">
                Cada mes que edites este item se guarda como versión independiente. Los meses sin versión propia heredan la última anterior.
            </div>
            <div style="overflow-x:auto;">
                <table class="dv2-vers-table">
                    <thead><tr><th>Mes</th><th>Presupuesto</th><th>Subcategorías</th><th></th></tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>`,
            `<button class="btn btn-secondary" id="dv2VersClose">Cerrar</button>`
        );

        body.parentElement.querySelector('#dv2VersClose').onclick = closeModal;

        body.querySelectorAll('[data-restore-version]').forEach(btn => {
            btn.onclick = () => {
                const mk = btn.dataset.restoreVersion;
                const v = versions[mk];
                if (!v) return;

                confirmSubAction(
                    `¿Restaurar la versión de ${fmtMonth(mk)} al mes actual? Se sobrescribirán los valores actuales.`,
                    'Restaurar',
                    'var(--primary)',
                    () => {
                        const currentMk = currentMonthKey();
                        if (!target.versions) target.versions = {};
                        const backup = clone(v);

                        if (backup.subcategories && backup.subcategories.length) {
                            const currentSubs = target.subcategories || [];
                            const nextSubs = backup.subcategories.map(s => {
                                const existing = currentSubs.find(x => x.id === s.id);
                                const restoredAmt = Number(s.budgetAmount || 0);
                                const subVersions = existing ? { ...(existing.versions || {}) } : {};
                                subVersions[currentMk] = { budgetAmount: restoredAmt };

                                return existing ? {
                                    ...existing,
                                    name: s.name || existing.name,
                                    icon: s.icon || existing.icon,
                                    budgetAmount: restoredAmt,
                                    versions: subVersions
                                } : {
                                    id: s.id || uid('sub'),
                                    name: s.name || 'Sub',
                                    icon: s.icon || '·',
                                    accountId: '',
                                    accountName: '',
                                    includeInBudget: true,
                                    budgetAmount: restoredAmt,
                                    versions: subVersions
                                };
                            });
                            target.subcategories = nextSubs;
                        }

                        target.budgetAmount = Number(backup.budgetAmount || 0);
                        target.versions[currentMk] = backup;

                        if (subId) {
                            recalcParentBudget(parent, currentMk);
                        }

                        saveData('version-restored');
                        renderAll();
                        openVersionsModal(parentId, subId);
                        toast(`Versión de ${fmtMonth(mk)} restaurada`);
                    }
                );
            };
        });

        body.querySelectorAll('[data-delete-version]').forEach(btn => {
            btn.onclick = () => {
                const mk = btn.dataset.deleteVersion;
                confirmSubAction(
                    `¿Eliminar la versión guardada de ${fmtMonth(mk)}?`,
                    'Eliminar',
                    'var(--danger)',
                    () => {
                        delete target.versions[mk];
                        saveData('version-deleted');
                        renderAll();
                        openVersionsModal(parentId, subId);
                        toast('Versión eliminada');
                    }
                );
            };
        });
    }

    /* =========================================================
       EDITOR DE SUBCATEGORÍAS / MINI-WALLETS
       ========================================================= */
    function subcatEditorHTML(item, withAccount) {
        const subs = Array.isArray(item && item.subcategories) ? item.subcategories : [];
        const accOpts = getAccounts().map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join('');

        const rowsHtml = subs.map(sub => {
            const iconVal = sub.icon || '🛒';
            const accCell = withAccount
                ? `<select data-sub-acc title="Cuenta asociada">
                        <option value="">Heredar cuenta padre</option>
                        ${getAccounts().map(a => `<option value="${escapeHtml(a.id)}" ${a.id === (sub.accountId || '') ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
                   </select>`
                : '';
            return `
            <div class="dv2-subcat-editor-row ${withAccount ? 'with-acc' : ''}" data-sub-id="${escapeHtml(sub.id || '')}">
                <button type="button" class="icon-prev" data-sub-icon-btn title="Cambiar icono">${renderIcon(iconVal, 16)}</button>
                <input type="hidden" data-sub-icon value="${escapeHtml(iconVal)}">
                <input type="text" data-sub-name placeholder="Nombre" value="${escapeHtml(sub.name || '')}">
                <input type="number" step="0.01" min="0" data-sub-budget placeholder="0.00 €" value="${sub.budgetAmount ? Number(sub.budgetAmount) : ''}">
                ${accCell}
                <button type="button" class="del" data-sub-del title="Eliminar"><i class="fas fa-times"></i></button>
            </div>`;
        }).join('');

        return `
        <div class="dv2-subcat-editor">
            <div class="dv2-subcat-editor-head">
                <strong>${withAccount ? 'Mini-Wallets / Subcategorías' : 'Subcategorías'}</strong>
                <button type="button" class="dv2-mini-btn" data-add-subcat><i class="fas fa-plus"></i> Añadir</button>
            </div>
            <div data-subcat-list data-acc-options="${escapeHtml(accOpts)}">${rowsHtml}</div>
        </div>`;
    }

    function bindSubcatEditor(root, withAccount, onChange) {
        const listEl = root.querySelector('[data-subcat-list]');
        const addBtn = root.querySelector('[data-add-subcat]');
        if (!listEl || !addBtn) return;

        const notify = () => { if (typeof onChange === 'function') onChange(); };

        addBtn.addEventListener('click', () => {
            const row = document.createElement('div');
            row.className = 'dv2-subcat-editor-row' + (withAccount ? ' with-acc' : '');
            row.dataset.subId = uid('sub');
            const accSelectHtml = withAccount
                ? `<select data-sub-acc title="Cuenta asociada">
                        <option value="">Heredar cuenta padre</option>
                        ${getAccounts().map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join('')}
                   </select>`
                : '';
            row.innerHTML = `
                <button type="button" class="icon-prev" data-sub-icon-btn title="Cambiar icono">🛒</button>
                <input type="hidden" data-sub-icon value="🛒">
                <input type="text" data-sub-name placeholder="Nombre">
                <input type="number" step="0.01" min="0" data-sub-budget placeholder="0.00 €">
                ${accSelectHtml}
                <button type="button" class="del" data-sub-del title="Eliminar"><i class="fas fa-times"></i></button>
            `;
            listEl.appendChild(row);
            row.querySelector('[data-sub-name]')?.focus();
            notify();
        });

        listEl.addEventListener('input', (e) => {
            if (e.target.matches('[data-sub-budget], [data-sub-name]')) notify();
        });

        listEl.addEventListener('click', (e) => {
            const delBtn = e.target.closest('[data-sub-del]');
            if (delBtn) {
                delBtn.closest('.dv2-subcat-editor-row')?.remove();
                notify();
                return;
            }
            const iconBtn = e.target.closest('[data-sub-icon-btn]');
            if (iconBtn) {
                const row = iconBtn.closest('.dv2-subcat-editor-row');
                const hiddenInput = row.querySelector('[data-sub-icon]');
                const curIcon = hiddenInput ? hiddenInput.value : '🛒';
                const subBody = openSubModal(
                    `<span class="dv2-badge" style="background:var(--primary)">🎨</span> Elegir icono`,
                    emojiPicker('dv2SubIconPicker', curIcon),
                    `<button type="button" class="btn btn-secondary" id="dv2SubIconCancel">Cancelar</button>
                     <button type="button" class="btn btn-primary" id="dv2SubIconOk">Aplicar</button>`
                );
                bindEmojiPicker(subBody, 'dv2SubIconPicker');
                subBody.parentElement.querySelector('#dv2SubIconCancel').onclick = closeSubModal;
                subBody.parentElement.querySelector('#dv2SubIconOk').onclick = () => {
                    const chosen = pickedEmoji(subBody, 'dv2SubIconPicker');
                    if (hiddenInput) hiddenInput.value = chosen;
                    iconBtn.innerHTML = renderIcon(chosen, 16);
                    closeSubModal();
                };
            }
        });
    }

    function collectSubcatsFromEditor(root, existingItem) {
        const listEl = root.querySelector('[data-subcat-list]');
        if (!listEl) return [];
        const existingSubs = Array.isArray(existingItem && existingItem.subcategories) ? existingItem.subcategories : [];
        const mk = currentMonthKey();
        const accounts = getAccounts();
        const result = [];

        listEl.querySelectorAll('.dv2-subcat-editor-row').forEach(row => {
            const name = (row.querySelector('[data-sub-name]')?.value || '').trim();
            if (!name) return;
            const id = row.dataset.subId || uid('sub');
            const prev = existingSubs.find(s => s.id === id);
            const icon = (row.querySelector('[data-sub-icon]')?.value || '🛒').trim() || '🛒';
            const budgetAmount = round2(parseFloat(row.querySelector('[data-sub-budget]')?.value) || 0);
            const accSelect = row.querySelector('[data-sub-acc]');
            const accountId = accSelect ? (accSelect.value || '') : (prev ? prev.accountId || '' : '');
            const accObj = accountId ? accounts.find(a => a.id === accountId) : null;
            const versions = prev ? { ...(prev.versions || {}) } : {};
            versions[mk] = { budgetAmount };

            result.push({
                id,
                name,
                icon,
                accountId,
                accountName: accObj ? accObj.name : '',
                includeInBudget: prev ? prev.includeInBudget !== false : true,
                budgetAmount,
                versions
            });
        });

        return result;
    }

    /* =========================================================
       EDITOR DE CUENTAS BANCARIAS (API pública)
       ========================================================= */
    function openAccountEditor(accountId) {
        const accounts = getAccounts();
        const acc = accountId ? accounts.find(a => a.id === accountId) : null;
        const types = [
            { v: 'corriente', l: 'Cuenta corriente' },
            { v: 'ahorro', l: 'Cuenta de ahorro' },
            { v: 'inversion', l: 'Inversión / Broker' },
            { v: 'efectivo', l: 'Efectivo' }
        ];

        const body = openModal(
            `<span class="dv2-badge" style="background:#2563eb">${acc ? renderIcon(acc.icon || '🏦', 16) : '🏦'}</span> ${acc ? 'Editar cuenta' : 'Nueva cuenta bancaria'}`,
            '#2563eb',
            `
            ${f('fa0', 'Icono', emojiPicker('dv2AccEmoji', acc ? acc.icon || '🏦' : '🏦'))}
            ${f('fa1', 'Nombre de la cuenta', inp('dv2AccName', { value: acc ? acc.name : '', placeholder: 'Ej. BBVA Nómina, Revolut...' }))}
            <div class="dv2-row2">
                ${f('fa2', 'Saldo actual (€)', inp('dv2AccBal', { type: 'number', step: '0.01', value: acc ? Number(acc.balance || 0) : 0 }))}
                ${f('fa3', 'Tipo de cuenta', sel('dv2AccType', types, acc ? acc.type || 'corriente' : 'corriente'))}
            </div>`,
            `${acc ? '<button class="dv2-danger-link" id="dv2AccDel">Eliminar</button>' : ''}
             <button class="btn btn-secondary" id="dv2AccCancel">Cancelar</button>
             <button class="btn btn-primary" id="dv2AccSave"><i class="fas fa-save"></i> Guardar</button>`
        );
        bindEmojiPicker(body, 'dv2AccEmoji');

        body.parentElement.querySelector('#dv2AccCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2AccSave').onclick = () => {
            const name = body.querySelector('#dv2AccName').value.trim();
            if (!name) { toast('Escribe un nombre para la cuenta', 'error'); return; }
            const balance = round2(parseFloat(body.querySelector('#dv2AccBal').value) || 0);
            const icon = pickedEmoji(body, 'dv2AccEmoji');
            const type = body.querySelector('#dv2AccType').value;

            if (acc) {
                Object.assign(acc, { name, balance, icon, type });
            } else {
                accounts.push({ id: uid('acc'), name, balance, icon, type });
            }
            App.saveData();
            notifyExternalChange('account-saved');
            closeModal();
            renderAll();
            toast(acc ? 'Cuenta actualizada' : 'Cuenta creada');
        };

        if (acc) {
            body.parentElement.querySelector('#dv2AccDel').onclick = () => confirmDelete(`¿Eliminar la cuenta «${acc.name}»?`, () => {
                const idx = accounts.findIndex(x => x.id === acc.id);
                if (idx >= 0) accounts.splice(idx, 1);
                if (viewFilters.accountId === acc.id) viewFilters.accountId = 'all';
                App.saveData();
                notifyExternalChange('account-deleted');
                closeModal();
                renderAll();
                toast('Cuenta eliminada');
            });
        }
    }

    /* =========================================================
       WALLET MODALS (Crear/Editar y Detalle con Mini-Wallets)
       ========================================================= */
    function openWalletModal(editId) {
        const w = editId ? data.wallets.find(x => x.id === editId) : null;
        const accOpts = [{ v: '', l: '— Sin cuenta —' }].concat(getAccounts().map(a => ({ v: a.id, l: a.name })));
        const matchedAcc = w ? resolveAccount(w) : null;
        const currentAccId = matchedAcc ? matchedAcc.id : (w ? w.accountId || '' : '');
        const hasInitialSubs = !!(w && Array.isArray(w.subcategories) && w.subcategories.length > 0);
        const mk = currentMonthKey();
        const initialBudget = w ? walletBudgetAmount(w, mk) : 0;

        const body = openModal(
            `<span class="dv2-badge" style="background:#f59e0b">${w ? renderIcon(w.emoji, 16) : '👛'}</span> ${w ? 'Editar monedero' : 'Nuevo monedero'}`,
            '#f59e0b',
            `
            ${f('fw0', 'Icono', emojiPicker('dv2WEmoji', w ? w.emoji : '👛'))}
            <div class="dv2-row2">
                ${f('fw1', 'Nombre del monedero', inp('dv2WName', { value: w ? w.name : '', placeholder: 'Ej. Comida, Ocio, Caprichos...' }))}
                ${f('fw2', 'Cuenta vinculada', sel('dv2WAcc', accOpts, currentAccId))}
            </div>
            ${!w ? f('fwInit', 'Saldo inicial en el monedero (€)', inp('dv2WInitBal', { type: 'number', step: '0.01', min: '0', placeholder: '0.00' })) : ''}

            <div class="dv2-budget-block">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <label class="dv2-budget-switch-row">
                        <span class="dv2-switch">
                            <input type="checkbox" id="dv2WInclBudget" ${w && w.includeInBudget ? 'checked' : ''}>
                            <span class="dv2-switch-slider"></span>
                        </span>
                        <span class="dv2-budget-switch-label">Incluir en Presupuesto mensual</span>
                    </label>
                    ${w ? `<button type="button" class="dv2-mini-btn" id="dv2WVersionsBtn" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i> Versiones</button>` : ''}
                </div>
                <div class="dv2-budget-amount-wrap" id="dv2WBudgetAmtWrap" style="display:${(w && w.includeInBudget) || hasInitialSubs ? 'block' : 'none'};">
                    <label class="dv2-budget-amount-label" id="dv2WBudgetLabel">${hasInitialSubs ? 'Presupuesto total (suma automática de Mini-Wallets)' : 'Presupuesto mensual (€)'}</label>
                    <input class="dv2-input" type="number" step="0.01" min="0" id="dv2WBudgetAmt" value="${initialBudget > 0 ? initialBudget : ''}" ${hasInitialSubs ? 'disabled' : ''} placeholder="0.00" style="width:100%">
                </div>
            </div>

            ${subcatEditorHTML(w || { subcategories: [] }, true)}`,
            `${w ? '<button class="dv2-danger-link" id="dv2WDel">Eliminar</button>' : ''}
             <button class="btn btn-secondary" id="dv2WCancel">Cancelar</button>
             <button class="btn btn-primary" id="dv2WSave"><i class="fas fa-save"></i> Guardar</button>`
        );

        bindEmojiPicker(body, 'dv2WEmoji');

        const wTgl = body.querySelector('#dv2WInclBudget');
        const wWrap = body.querySelector('#dv2WBudgetAmtWrap');
        const wAmtInput = body.querySelector('#dv2WBudgetAmt');
        const wBudLabel = body.querySelector('#dv2WBudgetLabel');

        function syncWalletBudgetFromSubs() {
            const subRows = body.querySelectorAll('[data-subcat-list] .dv2-subcat-editor-row');
            if (subRows.length > 0) {
                let sum = 0;
                subRows.forEach(r => {
                    sum += round2(parseFloat(r.querySelector('[data-sub-budget]')?.value) || 0);
                });
                wAmtInput.value = round2(sum);
                wAmtInput.disabled = true;
                wBudLabel.textContent = 'Presupuesto total (suma automática de Mini-Wallets)';
                wWrap.style.display = 'block';
            } else {
                wAmtInput.disabled = false;
                wBudLabel.textContent = 'Presupuesto mensual (€)';
                wWrap.style.display = wTgl.checked ? 'block' : 'none';
            }
        }

        bindSubcatEditor(body, true, syncWalletBudgetFromSubs);
        wTgl.addEventListener('change', syncWalletBudgetFromSubs);

        const wVersBtn = body.querySelector('#dv2WVersionsBtn');
        if (wVersBtn && w) wVersBtn.onclick = () => openVersionsModal(w.id);

        body.parentElement.querySelector('#dv2WCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2WSave').onclick = () => {
            const name = body.querySelector('#dv2WName').value.trim();
            if (!name) { toast('El monedero necesita un nombre', 'error'); return; }

            const selectedAccId = body.querySelector('#dv2WAcc').value || null;
            const selectedAcc = selectedAccId ? getAccounts().find(a => a.id === selectedAccId) : null;
            const subcats = collectSubcatsFromEditor(body, w || { subcategories: [] });
            const incl = wTgl.checked;
            const budgetAmount = subcats.length > 0
                ? round2(subcats.reduce((s, sc) => s + Number(sc.budgetAmount || 0), 0))
                : round2(parseFloat(wAmtInput.value) || 0);

            const versions = w ? { ...(w.versions || {}) } : {};
            if (!versions[mk]) versions[mk] = {};
            versions[mk].budgetAmount = budgetAmount;
            versions[mk].subcategories = subcats.map(s => ({ id: s.id, name: s.name, icon: s.icon, budgetAmount: s.budgetAmount }));

            const initMovs = w ? (w.movements || []) : [];
            if (!w) {
                const initBal = round2(parseFloat(body.querySelector('#dv2WInitBal')?.value) || 0);
                if (initBal > 0) {
                    initMovs.push({
                        id: uid('wm'),
                        date: todayISO(),
                        concept: 'Saldo inicial',
                        amount: initBal,
                        type: 'in',
                        subcategory: ''
                    });
                }
            }

            const obj = {
                id: w ? w.id : uid('w'),
                emoji: pickedEmoji(body, 'dv2WEmoji'),
                name,
                accountId: selectedAccId,
                accountName: selectedAcc ? selectedAcc.name : '',
                includeInBudget: incl,
                budgetAmount,
                versions,
                subcategories: subcats,
                plannedSplits: w ? (w.plannedSplits || []) : [],
                movements: initMovs
            };

            if (w) Object.assign(w, obj);
            else data.wallets.push(obj);

            saveData('wallet-saved');
            closeModal();
            renderAll();
            toast(w ? 'Monedero actualizado' : 'Monedero creado');
        };

        if (w) {
            body.parentElement.querySelector('#dv2WDel').onclick = () => confirmDelete(`¿Eliminar el monedero «${w.name}»?`, () => {
                data.wallets = data.wallets.filter(x => x.id !== w.id);
                saveData('wallet-deleted');
                closeModal();
                renderAll();
                toast('Monedero eliminado');
            });
        }
    }

    function openWalletDetailModal(id, initialSubcat) {
        const w = data.wallets.find(x => x.id === id);
        if (!w) return;

        let selectedSubcat = initialSubcat || '';
        const subs = w.subcategories || [];

        function buildWalletDetailHTML() {
            const mk = currentMonthKey();
            const activeSubObj = selectedSubcat
                ? subs.find(s => String(s.name || '').toLowerCase() === selectedSubcat.toLowerCase())
                : null;

            const curBal = activeSubObj ? subWalletBalance(w, activeSubObj) : walletBalance(w);
            const curBud = activeSubObj ? subWalletBudget(activeSubObj, mk) : walletBudgetAmount(w, mk);
            const curSpent = activeSubObj ? subWalletSpent(w, activeSubObj, mk) : walletSpentThisMonth(w, mk);
            const pct = curBud > 0 ? Math.min(100, Math.round((curSpent / curBud) * 100)) : 0;

            const subPillsHtml = subs.length > 0 ? `
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                    <button type="button" class="dv2-miniwallet-pill ${selectedSubcat === '' ? 'sel' : ''}" data-wsub-filter="">
                        Todas (${fmtMoney(walletBalance(w))})
                    </button>
                    ${subs.map(s => `
                        <button type="button" class="dv2-miniwallet-pill ${selectedSubcat.toLowerCase() === String(s.name || '').toLowerCase() ? 'sel' : ''}" data-wsub-filter="${escapeHtml(s.name)}">
                            ${renderIcon(s.icon || '·', 13)} ${escapeHtml(s.name)} (${fmtMoney(subWalletBalance(w, s))})
                        </button>`).join('')}
                </div>` : '';

            const subSelectHtml = subs.length > 0
                ? `<select class="dv2-select" id="dv2WMSubcat">
                        <option value="">— General (${escapeHtml(w.name)}) —</option>
                        ${subs.map(s => `<option value="${escapeHtml(s.name)}" ${selectedSubcat.toLowerCase() === String(s.name || '').toLowerCase() ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                   </select>`
                : '';

            const filteredMovs = [...(w.movements || [])]
                .filter(m => !activeSubObj || movementMatchesSubcat(m, activeSubObj))
                .sort((a, b) => (parseDateTs(b.date) - parseDateTs(a.date)) || String(b.id).localeCompare(String(a.id)));

            return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <div>
                    <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--text-muted);">${activeSubObj ? `Mini-Wallet · ${escapeHtml(activeSubObj.name)}` : 'Saldo disponible en monedero'}</div>
                    <div class="dv2-wallet-amt" style="color:${curBal < 0 ? 'var(--danger)' : '#f59e0b'}">${fmtMoney(curBal)}</div>
                </div>
                <button type="button" class="dv2-history-btn" id="dv2WDVersionsBtn" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i></button>
            </div>

            ${curBud > 0 ? `
            <div>
                <div class="dv2-progress" style="margin:4px 0;--dv2-accent:#f59e0b"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>
                <div class="dv2-progress-meta"><span>Gastado este mes: ${fmtMoney(curSpent)}</span><span>Presupuesto: ${fmtMoney(curBud)} (${pct}%)</span></div>
            </div>` : ''}

            ${subPillsHtml}

            <div class="dv2-debt-entry-bar">
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);">Registrar movimiento en monedero</div>
                <div class="${subs.length > 0 ? 'dv2-row3' : 'dv2-row2'}">
                    <select class="dv2-select" id="dv2WMType">
                        <option value="out">💸 Gasto (Salida)</option>
                        <option value="in">💰 Recarga (Entrada)</option>
                    </select>
                    ${subSelectHtml}
                    <input class="dv2-input" id="dv2WMDate" type="date" value="${todayISO()}">
                </div>
                <div class="dv2-row2">
                    <input class="dv2-input" id="dv2WMConcept" placeholder="Concepto (ej. Mercadona, Cena...)">
                    <input class="dv2-input" id="dv2WMAmt" type="number" step="0.01" min="0.01" placeholder="Importe (€)">
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--text-secondary);cursor:pointer;">
                        <input type="checkbox" id="dv2WMAffectBank"> Reflejar también en saldo de cuenta bancaria
                    </label>
                    <button type="button" class="btn btn-primary" id="dv2WMAddBtn" style="margin-left:auto;padding:7px 14px;font-size:12.5px;">
                        <i class="fas fa-plus"></i> Añadir
                    </button>
                </div>
            </div>

            <div>
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);margin-bottom:6px;">
                    Movimientos (${filteredMovs.length})
                </div>
                <div style="max-height:240px;overflow-y:auto;">
                    ${filteredMovs.slice(0, 30).map(m => `
                        <div class="dv2-mov-line" style="align-items:center;">
                            <span class="dv2-mov-date">${fmtDate(m.date)}</span>
                            <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                                ${escapeHtml(m.concept)}${m.subcategory ? ` <span style="font-size:10.5px;color:var(--text-muted);">(${escapeHtml(m.subcategory)})</span>` : ''}
                            </span>
                            <span class="${m.type === 'out' ? 'dv2-neg' : 'dv2-pos'}">${m.type === 'out' ? '−' : '+'}${fmtMoney(Math.abs(m.amount))}</span>
                            <button type="button" class="dv2-acc-quick-btn" data-wm-del="${m.id}" title="Eliminar movimiento"><i class="fas fa-times"></i></button>
                        </div>`).join('') || '<div class="dv2-empty">Sin movimientos registrados</div>'}
                </div>
            </div>`;
        }

        const body = openModal(
            `<span class="dv2-badge" style="background:#f59e0b">${renderIcon(w.emoji, 16)}</span> ${escapeHtml(w.name)}`,
            '#f59e0b',
            buildWalletDetailHTML(),
            `<button class="btn btn-secondary" id="dv2WDClose">Cerrar</button>
             <button class="btn btn-secondary" id="dv2WDEdit"><i class="fas fa-pen"></i> Editar</button>`
        );

        function refreshWalletDetail() {
            body.innerHTML = buildWalletDetailHTML();
            bindWalletDetailEvents();
        }

        function bindWalletDetailEvents() {
            body.querySelector('#dv2WDVersionsBtn')?.addEventListener('click', () => openVersionsModal(w.id));

            body.querySelectorAll('[data-wsub-filter]').forEach(btn => {
                btn.onclick = () => {
                    selectedSubcat = btn.dataset.wsubFilter || '';
                    refreshWalletDetail();
                };
            });

            body.querySelector('#dv2WMAddBtn')?.addEventListener('click', () => {
                const type = body.querySelector('#dv2WMType').value;
                const subcatEl = body.querySelector('#dv2WMSubcat');
                const subcat = subcatEl ? subcatEl.value : selectedSubcat;
                const date = body.querySelector('#dv2WMDate').value || todayISO();
                const concept = body.querySelector('#dv2WMConcept').value.trim() || (type === 'in' ? 'Recarga monedero' : 'Gasto monedero');
                const amount = round2(parseFloat(body.querySelector('#dv2WMAmt').value));
                const affectBank = body.querySelector('#dv2WMAffectBank')?.checked;

                if (isNaN(amount) || amount <= 0) {
                    toast('Introduce un importe válido', 'error');
                    return;
                }

                if (affectBank) {
                    const subObj = subcat ? subs.find(s => String(s.name || '').toLowerCase() === subcat.toLowerCase()) : null;
                    const targetAcc = subObj ? resolveSubAccount(w, subObj) : resolveAccount(w);
                    if (targetAcc) {
                        const wmId = uid('wm');
                        w.movements.push({
                            id: wmId,
                            date,
                            concept,
                            amount,
                            type,
                            subcategory: subObj ? subObj.name : subcat
                        });
                        registerMovement({
                            date,
                            concept: `${w.name}${subcat ? ' · ' + subcat : ''}: ${concept}`,
                            amount: type === 'in' ? -amount : amount,
                            type: type === 'in' ? 'out' : 'in',
                            accountId: targetAcc.id,
                            module: 'Wallets',
                            category: w.name,
                            subcategory: subObj ? subObj.name : subcat,
                            link: { kind: 'wallet', id: w.id, wmId }
                        });
                    } else {
                        DineroApp.addWalletMovement(w.id, amount, type, concept, date, subcat);
                    }
                } else {
                    DineroApp.addWalletMovement(w.id, amount, type, concept, date, subcat);
                }

                refreshWalletDetail();
                toast('Movimiento registrado en monedero');
            });

            body.querySelectorAll('[data-wm-del]').forEach(btn => {
                btn.onclick = () => {
                    const wmId = btn.dataset.wmDel;
                    w.movements = (w.movements || []).filter(m => m.id !== wmId);
                    const linkedIdx = data.movements.findIndex(m => m.link && m.link.kind === 'wallet' && m.link.wmId === wmId);
                    if (linkedIdx >= 0) {
                        data.movements.splice(linkedIdx, 1);
                    }
                    saveData('wallet-movement-deleted');
                    renderAll();
                    refreshWalletDetail();
                    toast('Movimiento eliminado');
                };
            });
        }

        bindWalletDetailEvents();
        body.parentElement.querySelector('#dv2WDClose').onclick = closeModal;
        body.parentElement.querySelector('#dv2WDEdit').onclick = () => { closeModal(); openWalletModal(w.id); };
    }

    /* --- DEBT MODAL (Creación rápida de ficha consolidada + Presupuesto/Troceo) --- */
    function openDebtModal(editId) {
        if (editId) {
            openDebtDetailModal(editId, { initialTab: 'settings' });
            return;
        }
        let kind = 'pay';
        const accOpts = getAccounts().map(a => ({ v: a.id, l: a.name }));
        const plannedSplits = [];

        const body = openModal(
            `<span class="dv2-badge" style="background:#ef4444">🔄</span> Nueva ficha de deuda`,
            '#ef4444',
            `
            <div class="dv2-field"><label>Tipo de operación</label>
                <div class="dv2-seg" id="dv2DKind" style="--dv2-accent:#ef4444">
                    <button type="button" data-kind="pay" class="sel">↑ Devolver (por pagar)</button>
                    <button type="button" data-kind="receive">↓ Cobrar (por recuperar)</button>
                </div>
            </div>
            ${f('fd1', 'Icono', emojiPicker('dv2DEmoji', '🔄'))}
            <div class="dv2-row2">
                ${f('fd2', 'Nombre / Persona / Bloque', inp('dv2DName', { placeholder: 'Ej. Suegra, Cena grupo...' }))}
                ${f('fdAcc', 'Cuenta vinculada', sel('dv2DAcc', [{ v: '', l: '— Sin cuenta —' }].concat(accOpts), ''))}
            </div>
            <div class="dv2-row2">
                ${f('fd3', 'Importe inicial (€) (opcional)', inp('dv2DAmt', { type: 'number', step: '0.01', min: '0', placeholder: '0.00 (puedes añadir dentro)' }))}
                ${f('fd4', 'Fecha límite / prevista', inp('dv2DDue', { type: 'date', value: '' }))}
            </div>
            ${f('fd7', 'Concepto inicial / Nota (opcional)', inp('dv2DNote', { placeholder: 'Ej. Compra supermercado' }))}

            <div class="dv2-budget-block">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <label class="dv2-budget-switch-row">
                        <span class="dv2-switch">
                            <input type="checkbox" id="dv2DInclBudget">
                            <span class="dv2-switch-slider"></span>
                        </span>
                        <span class="dv2-budget-switch-label">Añadir al Presupuesto</span>
                    </label>
                </div>
                <div class="dv2-budget-amount-wrap" id="dv2DBudgetAmtWrap" style="display:none;">
                    <label class="dv2-budget-amount-label">Cantidad mensual personalizada (vacío = total pendiente)</label>
                    <input class="dv2-input" type="number" step="0.01" min="0" id="dv2DBudgetAmt" placeholder="Vacío = importe pendiente" style="width:100%">
                    
                    <div style="margin-top:12px; border-top:1px dashed var(--border); padding-top:12px;">
                        <div style="font-size:11.5px; font-weight:700; color:var(--text-muted); margin-bottom:6px;">TROCEO DEL PAGO (Opcional)</div>
                        <div id="dv2DSplitsList" style="display:flex; flex-direction:column; gap:6px; margin-bottom:8px;"></div>
                        <div style="display:flex; gap:8px;">
                            <button type="button" class="dv2-mini-btn" id="dv2DAddSplit"><i class="fas fa-plus"></i> Añadir Mes</button>
                            <button type="button" class="dv2-mini-btn" id="dv2DSplitEven" style="color:var(--primary)">Equidistar</button>
                        </div>
                    </div>
                </div>
            </div>
            `,
            `<button class="btn btn-secondary" id="dv2DCancel">Cancelar</button><button class="btn btn-primary" id="dv2DSave"><i class="fas fa-save"></i> Crear ficha</button>`
        );
        bindEmojiPicker(body, 'dv2DEmoji');

        const seg = body.querySelector('#dv2DKind');
        seg.addEventListener('click', (e) => {
            const b = e.target.closest('[data-kind]');
            if (!b) return;
            kind = b.dataset.kind;
            seg.querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
        });

        const dTgl = body.querySelector('#dv2DInclBudget');
        const dWrap = body.querySelector('#dv2DBudgetAmtWrap');
        dTgl.addEventListener('change', () => { dWrap.style.display = dTgl.checked ? 'block' : 'none'; });

        const splitsListEl = body.querySelector('#dv2DSplitsList');
        function renderSplits() {
            splitsListEl.innerHTML = plannedSplits.map((s, i) => `
                <div style="display:flex; gap:6px; align-items:center;" data-split-idx="${i}">
                    <input type="month" class="dv2-input" style="flex:1;" data-split-field="month" value="${escapeHtml(s.month)}">
                    <input type="number" step="0.01" class="dv2-input" style="width:100px;" data-split-field="amount" value="${Number(s.amount || 0)}">
                    <button type="button" class="dv2-mini-btn" style="color:var(--danger)" data-split-del="${i}"><i class="fas fa-times"></i></button>
                </div>
            `).join('');
        }
        splitsListEl.addEventListener('input', (e) => {
            const row = e.target.closest('[data-split-idx]');
            if (!row) return;
            const i = Number(row.dataset.splitIdx);
            const field = e.target.dataset.splitField;
            if (plannedSplits[i] && field) {
                plannedSplits[i][field] = field === 'amount' ? round2(parseFloat(e.target.value) || 0) : e.target.value;
            }
        });
        splitsListEl.addEventListener('click', (e) => {
            const delBtn = e.target.closest('[data-split-del]');
            if (delBtn) {
                plannedSplits.splice(Number(delBtn.dataset.splitDel), 1);
                renderSplits();
            }
        });

        body.querySelector('#dv2DAddSplit').onclick = () => {
            plannedSplits.push({ month: currentMonthKey(), amount: 0 });
            renderSplits();
        };
        body.querySelector('#dv2DSplitEven').onclick = () => {
            const total = parseFloat(body.querySelector('#dv2DAmt').value) || 0;
            if (plannedSplits.length === 0) {
                plannedSplits.push({ month: currentMonthKey(), amount: 0 }, { month: addMonths(todayISO(), 1).slice(0, 7), amount: 0 });
            }
            const per = round2(total / plannedSplits.length);
            plannedSplits.forEach(s => { s.amount = per; });
            renderSplits();
        };
        renderSplits();

        body.parentElement.querySelector('#dv2DCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2DSave').onclick = () => {
            const name = body.querySelector('#dv2DName').value.trim();
            if (!name) { toast('Escribe un nombre para la ficha', 'error'); return; }
            const initAmt = round2(parseFloat(body.querySelector('#dv2DAmt').value) || 0);
            const note = body.querySelector('#dv2DNote').value.trim();
            const incl = dTgl.checked;
            const amtRaw = body.querySelector('#dv2DBudgetAmt').value;
            const mk = currentMonthKey();

            const customBudget = incl && amtRaw && parseFloat(amtRaw) > 0 ? round2(parseFloat(amtRaw)) : 0;
            const validSplits = plannedSplits.filter(s => s.month && Number(s.amount) > 0);
            const versions = {};

            if (validSplits.length > 0) {
                validSplits.forEach(s => {
                    versions[s.month] = { budgetAmount: round2(Number(s.amount)) };
                });
                const currentSplit = validSplits.find(s => s.month === mk);
                versions[mk] = { budgetAmount: currentSplit ? round2(Number(currentSplit.amount)) : 0 };
            } else {
                versions[mk] = { budgetAmount: customBudget };
            }

            const entries = [];
            if (initAmt > 0) {
                entries.push({
                    id: uid('de'),
                    entryType: 'charge',
                    date: todayISO(),
                    concept: note || name,
                    amount: initAmt,
                    accountId: '',
                    affectsAccount: false,
                    movementId: null
                });
            }

            const obj = {
                id: uid('d'),
                kind,
                emoji: pickedEmoji(body, 'dv2DEmoji'),
                name,
                total: initAmt,
                returned: 0,
                dueDate: body.querySelector('#dv2DDue').value || '',
                accountId: body.querySelector('#dv2DAcc').value || null,
                includeInBudget: incl,
                budgetAmount: validSplits.length > 0 ? Number((versions[mk] && versions[mk].budgetAmount) || 0) : customBudget,
                versions,
                subcategories: [],
                plannedSplits: validSplits,
                counterparty: '',
                note,
                entries,
                history: []
            };
            data.debts.push(obj);
            saveData('debt-created');
            closeModal();
            renderAll();
            toast('Ficha de deuda creada');
            if (initAmt <= 0) {
                openDebtDetailModal(obj.id, { focusQuickAdd: true });
            }
        };
    }

    /* --- MODAL DE DESGLOSE DE DEUDA (Marcador + Registro rápido + Cronología + Ajustes/Presupuesto) --- */
    function openDebtDetailModal(id, opts) {
        const d = data.debts.find(x => x.id === id);
        if (!d) return;
        ensureDebtEntries(d);

        let activeTab = (opts && opts.initialTab) || 'ledger';
        let quickEntryType = 'charge'; // 'charge' (+ Cargo) | 'payment' (✓ Abono)
        const accounts = getAccounts();
        const accOpts = accounts.map(a => ({ v: a.id, l: a.name }));
        const plannedSplits = Array.isArray(d.plannedSplits) ? clone(d.plannedSplits) : [];
        let editKind = d.kind || 'pay';

        function applyAccountMovementForDebtEntry(debtObj, entry, accId) {
            if (!accId) return null;
            const acc = getAccounts().find(a => a.id === accId);
            if (!acc) return null;
            const amt = round2(Math.abs(Number(entry.amount) || 0));
            if (!amt) return null;

            let signedAmt = 0;
            let mvType = 'out';
            let prefix = '';

            if (entry.entryType === 'payment') {
                if (debtObj.kind === 'pay') {
                    signedAmt = -amt;
                    mvType = 'out';
                    prefix = 'Pago deuda';
                } else {
                    signedAmt = amt;
                    mvType = 'in';
                    prefix = 'Cobro deuda';
                }
            } else {
                // Cargo con afectación bancaria explícita
                if (debtObj.kind === 'pay') {
                    signedAmt = amt;
                    mvType = 'in';
                    prefix = 'Cargo deuda';
                } else {
                    signedAmt = -amt;
                    mvType = 'out';
                    prefix = 'Préstamo / Cargo';
                }
            }

            const mv = registerMovement({
                date: entry.date || todayISO(),
                concept: `${prefix}: ${debtObj.name}${entry.concept ? ' · ' + entry.concept : ''}`,
                amount: signedAmt,
                type: mvType,
                accountId: acc.id,
                module: 'Deudas',
                category: debtObj.name,
                link: { kind: 'debt', id: debtObj.id, entryId: entry.id }
            });
            return mv ? mv.id : null;
        }

        function revertAccountMovementForDebtEntry(entry) {
            if (!entry || !entry.movementId) return;
            const mv = data.movements.find(m => m.id === entry.movementId);
            if (mv) {
                const acc = getAccounts().find(a => a.id === mv.accountId);
                if (acc) acc.balance = round2(Number(acc.balance || 0) - mv.amount);
                data.movements = data.movements.filter(m => m.id !== mv.id);
                App.saveData();
            }
            entry.movementId = null;
        }

        function openEntryEditSubmodal(entryId) {
            const entry = (d.entries || []).find(e => e.id === entryId);
            if (!entry) return;
            const isCharge = entry.entryType === 'charge';
            const badgeText = isCharge ? '+ Cargo (Concepto)' : '✓ Abono (Pago / Cobro)';
            const accent = isCharge ? '#f59e0b' : '#10b981';

            const subBody = openSubModal(
                `<span class="dv2-badge" style="background:${accent}">${isCharge ? '+' : '✓'}</span> Editar apunte`,
                `
                <div style="font-size:11.5px;font-weight:800;color:${accent};text-transform:uppercase;letter-spacing:.4px;">${badgeText}</div>
                ${f('desConcept', 'Concepto', inp('dv2DEConcept', { value: entry.concept || '' }))}
                <div class="dv2-row2">
                    ${f('desAmt', 'Importe (€)', inp('dv2DEAmt', { type: 'number', step: '0.01', min: '0.01', value: entry.amount }))}
                    ${f('desDate', 'Fecha', inp('dv2DEDate', { type: 'date', value: entry.date || todayISO() }))}
                </div>
                ${f('desAcc', isCharge ? 'Cuenta afectada (opcional)' : 'Cuenta bancaria', sel('dv2DEAcc', [{ v: '', l: '— Sin movimiento bancario —' }].concat(accOpts), entry.accountId || ''))}
                `,
                `<button class="dv2-danger-link" id="dv2DEDel">Eliminar apunte</button>
                 <button class="btn btn-secondary" id="dv2DECancel">Cancelar</button>
                 <button class="btn btn-primary" id="dv2DESave"><i class="fas fa-save"></i> Guardar</button>`
            );

            subBody.parentElement.querySelector('#dv2DECancel').onclick = closeSubModal;
            subBody.parentElement.querySelector('#dv2DEDel').onclick = () => {
                revertAccountMovementForDebtEntry(entry);
                d.entries = d.entries.filter(e => e.id !== entry.id);
                recalcDebtTotals(d);
                saveData('debt-entry-deleted');
                closeSubModal();
                renderAll();
                refreshModalUI();
                toast('Apunte eliminado');
            };

            subBody.parentElement.querySelector('#dv2DESave').onclick = () => {
                const newConcept = subBody.querySelector('#dv2DEConcept').value.trim() || (isCharge ? 'Concepto' : 'Abono');
                const newAmt = round2(parseFloat(subBody.querySelector('#dv2DEAmt').value));
                const newDate = subBody.querySelector('#dv2DEDate').value || todayISO();
                const newAccId = subBody.querySelector('#dv2DEAcc').value || '';
                if (isNaN(newAmt) || newAmt <= 0) {
                    toast('Introduce un importe válido', 'error');
                    return;
                }
                revertAccountMovementForDebtEntry(entry);
                entry.concept = newConcept;
                entry.amount = newAmt;
                entry.date = newDate;
                entry.accountId = newAccId;
                entry.affectsAccount = !!newAccId;
                if (newAccId) {
                    entry.movementId = applyAccountMovementForDebtEntry(d, entry, newAccId);
                }
                recalcDebtTotals(d);
                saveData('debt-entry-updated');
                closeSubModal();
                renderAll();
                refreshModalUI();
                toast('Apunte actualizado');
            };
        }

        function buildModalHTML() {
            recalcDebtTotals(d);
            const isPay = d.kind === 'pay';
            const col = isPay ? '#ef4444' : '#0ea5e9';
            const remaining = Math.max(0, round2(d.total - d.returned));
            const pct = d.total > 0 ? Math.min(100, Math.round((d.returned / d.total) * 100)) : 0;
            const isDone = d.total > 0 && d.returned >= d.total;

            const sortedEntries = [...(d.entries || [])].sort((a, b) =>
                (parseDateTs(b.date) - parseDateTs(a.date)) || String(b.id).localeCompare(String(a.id))
            );

            const timelineHtml = sortedEntries.length ? sortedEntries.map(e => {
                const isCharge = e.entryType === 'charge';
                const eAcc = e.accountId ? getAccounts().find(a => a.id === e.accountId) : null;
                return `
                <div class="dv2-debt-timeline-row ${isCharge ? 'charge' : 'payment'}" data-debt-entry="${e.id}" title="Clic para editar o borrar este apunte">
                    <span class="dv2-debt-tbadge ${isCharge ? 'charge' : 'payment'}">${isCharge ? '+ Cargo' : '✓ Abono'}</span>
                    <div style="flex:1;min-width:0;">
                        <div style="font-weight:700;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(e.concept || '—')}</div>
                        <div style="font-size:10.5px;color:var(--text-muted);">
                            ${fmtDate(e.date)}${eAcc ? ` · 🏦 ${escapeHtml(eAcc.name)}` : ' · Solo anotación'}
                        </div>
                    </div>
                    <span style="font-weight:800;font-size:13px;font-variant-numeric:tabular-nums;color:${isCharge ? '#d97706' : 'var(--success)'};">
                        ${isCharge ? '+' : '−'}${fmtMoney(e.amount)}
                    </span>
                </div>`;
            }).join('') : '<div class="dv2-empty">Aún no hay conceptos ni abonos en esta ficha</div>';

            const ledgerTabHtml = `
                <!-- B. Barra de nuevo registro -->
                <div class="dv2-debt-entry-bar">
                    <div class="dv2-debt-entry-modes" id="dv2DEModes">
                        <button type="button" class="dv2-debt-emode-btn charge ${quickEntryType === 'charge' ? 'sel' : ''}" data-detype="charge">
                            <i class="fas fa-plus-circle"></i> Añadir concepto (+ Cargo)
                        </button>
                        <button type="button" class="dv2-debt-emode-btn payment ${quickEntryType === 'payment' ? 'sel' : ''}" data-detype="payment">
                            <i class="fas fa-check-circle"></i> ${isPay ? 'Registrar pago (✓ Abono)' : 'Registrar cobro (✓ Abono)'}
                        </button>
                    </div>
                    <div class="dv2-row3">
                        <input class="dv2-input" id="dv2QConcept" placeholder="${quickEntryType === 'charge' ? 'Ej. Compra supermercado' : 'Ej. Bizum parcial'}">
                        <input class="dv2-input" id="dv2QAmt" type="number" step="0.01" min="0.01" placeholder="Importe (€)">
                        <input class="dv2-input" id="dv2QDate" type="date" value="${todayISO()}">
                    </div>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                        <div id="dv2QChargeAccWrap" style="display:${quickEntryType === 'charge' ? 'flex' : 'none'};align-items:center;gap:8px;flex-wrap:wrap;">
                            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--text-secondary);cursor:pointer;">
                                <input type="checkbox" id="dv2QChargeAffectsAcc"> ¿Ya afectó a una cuenta?
                            </label>
                            <select class="dv2-select" id="dv2QChargeAcc" style="display:none;padding:5px 8px;font-size:12px;">
                                ${accOpts.map(o => `<option value="${escapeHtml(o.v)}" ${o.v === (d.accountId || '') ? 'selected' : ''}>${escapeHtml(o.l)}</option>`).join('')}
                            </select>
                        </div>
                        <div id="dv2QPayAccWrap" style="display:${quickEntryType === 'payment' ? 'flex' : 'none'};align-items:center;gap:8px;flex-wrap:wrap;">
                            <span style="font-size:11.5px;font-weight:700;color:var(--text-muted);">Cuenta:</span>
                            <select class="dv2-select" id="dv2QPayAcc" style="padding:5px 8px;font-size:12px;">
                                <option value="">— Solo anotar (sin cuenta) —</option>
                                ${accOpts.map(o => `<option value="${escapeHtml(o.v)}" ${o.v === (d.accountId || '') ? 'selected' : ''}>${escapeHtml(o.l)}</option>`).join('')}
                            </select>
                        </div>
                        <button type="button" class="btn btn-primary" id="dv2QSubmit" style="margin-left:auto;padding:7px 14px;font-size:12.5px;">
                            <i class="fas fa-plus"></i> ${quickEntryType === 'charge' ? 'Sumar concepto' : (isPay ? 'Registrar pago' : 'Registrar cobro')}
                        </button>
                    </div>
                </div>

                <!-- C1. Cronología unificada -->
                <div>
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                        <span style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);">Cronología unificada (${sortedEntries.length})</span>
                        <span style="font-size:11px;color:var(--text-muted);">Pulsa cualquier línea para editar o borrar</span>
                    </div>
                    <div style="max-height:270px;overflow-y:auto;padding-right:2px;">
                        ${timelineHtml}
                    </div>
                </div>`;

            const customBudgetVal = (() => {
                const v = getEffectiveVersion(d, currentMonthKey());
                return v && Number(v.budgetAmount) > 0 ? Number(v.budgetAmount) : '';
            })();

            const settingsTabHtml = `
                <div class="dv2-field"><label>Tipo de ficha</label>
                    <div class="dv2-seg" id="dv2DEditKind" style="--dv2-accent:${col}">
                        <button type="button" data-kind="pay" class="${editKind === 'pay' ? 'sel' : ''}">↑ Devolver</button>
                        <button type="button" data-kind="receive" class="${editKind === 'receive' ? 'sel' : ''}">↓ Cobrar</button>
                    </div>
                </div>
                ${f('fde1', 'Icono', emojiPicker('dv2DEditEmoji', d.emoji || '🔄'))}
                <div class="dv2-row2">
                    ${f('fde2', 'Nombre', inp('dv2DEditName', { value: d.name || '' }))}
                    ${f('fdeAcc', 'Cuenta por defecto', sel('dv2DEditAcc', [{ v: '', l: '— Sin cuenta —' }].concat(accOpts), d.accountId || ''))}
                </div>
                <div class="dv2-row2">
                    ${f('fdeDue', 'Fecha prevista / límite', inp('dv2DEditDue', { type: 'date', value: d.dueDate || '' }))}
                    ${f('fdeNote', 'Nota general', inp('dv2DEditNote', { value: d.note || '' }))}
                </div>

                <div class="dv2-budget-block">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                        <label class="dv2-budget-switch-row">
                            <span class="dv2-switch">
                                <input type="checkbox" id="dv2DEditInclBudget" ${d.includeInBudget ? 'checked' : ''}>
                                <span class="dv2-switch-slider"></span>
                            </span>
                            <span class="dv2-budget-switch-label">Añadir al Presupuesto</span>
                        </label>
                        <button type="button" class="dv2-mini-btn" id="dv2DEditVersionsBtn"><i class="fas fa-clock-rotate-left"></i> Versiones</button>
                    </div>
                    <div class="dv2-budget-amount-wrap" id="dv2DEditBudgetWrap" style="display:${d.includeInBudget ? 'block' : 'none'};">
                        <label class="dv2-budget-amount-label">Cantidad mensual personalizada (vacío = total pendiente)</label>
                        <input class="dv2-input" type="number" step="0.01" min="0" id="dv2DEditBudgetAmt" value="${customBudgetVal}" placeholder="Vacío = pendiente neto (${fmtMoney(remaining)})" style="width:100%">

                        <div style="margin-top:12px; border-top:1px dashed var(--border); padding-top:12px;">
                            <div style="font-size:11.5px; font-weight:700; color:var(--text-muted); margin-bottom:6px;">TROCEO DEL PAGO (Repartir en varios meses)</div>
                            <div id="dv2DEditSplitsList" style="display:flex; flex-direction:column; gap:6px; margin-bottom:8px;"></div>
                            <div style="display:flex; gap:8px;">
                                <button type="button" class="dv2-mini-btn" id="dv2DEditAddSplit"><i class="fas fa-plus"></i> Añadir Mes</button>
                                <button type="button" class="dv2-mini-btn" id="dv2DEditSplitEven" style="color:var(--primary)">Equidistar pendiente</button>
                            </div>
                        </div>
                    </div>
                </div>
                <div style="display:flex;justify-content:flex-end;margin-top:4px;">
                    <button type="button" class="btn btn-primary" id="dv2DEditSaveBtn"><i class="fas fa-save"></i> Guardar ajustes</button>
                </div>`;

            return `
            <!-- A. Marcador superior (Resumen automático) -->
            <div class="dv2-debt-scoreboard">
                <div class="dv2-debt-kpi-box">
                    <div class="dv2-debt-kpi-lbl">Total acumulado</div>
                    <div class="dv2-debt-kpi-num" style="color:var(--text);">${fmtMoney(d.total)}</div>
                </div>
                <div class="dv2-debt-kpi-box">
                    <div class="dv2-debt-kpi-lbl">${isPay ? 'Ya pagado' : 'Ya cobrado'}</div>
                    <div class="dv2-debt-kpi-num" style="color:var(--success);">${fmtMoney(d.returned)}</div>
                </div>
                <div class="dv2-debt-kpi-box" style="border-color:color-mix(in srgb, ${isDone ? 'var(--success)' : col} 40%, var(--border));">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                        <div class="dv2-debt-kpi-lbl">Pendiente neto</div>
                        <button type="button" class="dv2-history-btn" id="dv2DDVersionsBtn" title="Historial de versiones mensuales" style="width:22px;height:22px;font-size:10px;"><i class="fas fa-clock-rotate-left"></i></button>
                    </div>
                    <div class="dv2-debt-kpi-num" style="color:${isDone ? 'var(--success)' : col};">${isDone ? '✅ Saldado' : fmtMoney(remaining)}</div>
                </div>
            </div>

            <div>
                <div class="dv2-progress" style="margin:0 0 4px;--dv2-accent:${isDone ? 'var(--success)' : col};">
                    <div class="dv2-progress-fill" style="width:${pct}%;"></div>
                </div>
                <div class="dv2-progress-meta">
                    <span>Progreso: ${pct}% (${fmtMoney(d.returned)} de ${fmtMoney(d.total)})</span>
                    <span>${d.dueDate ? 'Fecha: ' + fmtDate(d.dueDate) : ''}</span>
                </div>
            </div>

            <!-- Pestañas del Modal -->
            <div class="dv2-debt-tabs" id="dv2DebtTabs">
                <button type="button" class="dv2-debt-tab ${activeTab === 'ledger' ? 'sel' : ''}" data-dtab="ledger">
                    <i class="fas fa-list-ul"></i> Desglose y Movimientos
                </button>
                <button type="button" class="dv2-debt-tab ${activeTab === 'settings' ? 'sel' : ''}" data-dtab="settings">
                    <i class="fas fa-sliders"></i> Ajustes y Presupuesto
                </button>
            </div>

            <div id="dv2DebtTabContent">
                ${activeTab === 'ledger' ? ledgerTabHtml : settingsTabHtml}
            </div>`;
        }

        const isPayInit = d.kind === 'pay';
        const colInit = isPayInit ? '#ef4444' : '#0ea5e9';
        const body = openModal(
            `<span class="dv2-badge" style="background:${colInit}">${renderIcon(d.emoji || '🔄', 16)}</span> ${escapeHtml(d.name)} · <span style="font-size:12px;color:${colInit};font-weight:700;">${isPayInit ? '↑ Devolver' : '↓ Cobrar'}</span>`,
            colInit,
            buildModalHTML(),
            `<button class="dv2-danger-link" id="dv2DDDel">Eliminar ficha</button>
             <button class="btn btn-secondary" id="dv2DDClose">Cerrar</button>`
        );
        const modalCard = body.closest('.dv2-modal');
        if (modalCard) modalCard.classList.add('wide');

        function refreshModalUI(focusInput) {
            body.innerHTML = buildModalHTML();
            bindModalEvents(focusInput);
        }

        function bindModalEvents(focusInput) {
            const verTopBtn = body.querySelector('#dv2DDVersionsBtn');
            if (verTopBtn) verTopBtn.onclick = () => openVersionsModal(d.id);

            body.querySelectorAll('[data-dtab]').forEach(btn => {
                btn.onclick = () => {
                    activeTab = btn.dataset.dtab;
                    refreshModalUI(false);
                };
            });

            if (activeTab === 'ledger') {
                const qConcept = body.querySelector('#dv2QConcept');
                const qAmt = body.querySelector('#dv2QAmt');
                const qDate = body.querySelector('#dv2QDate');
                const qChargeAffects = body.querySelector('#dv2QChargeAffectsAcc');
                const qChargeAcc = body.querySelector('#dv2QChargeAcc');
                const qPayAcc = body.querySelector('#dv2QPayAcc');
                const qSubmit = body.querySelector('#dv2QSubmit');

                body.querySelectorAll('[data-detype]').forEach(btn => {
                    btn.onclick = () => {
                        quickEntryType = btn.dataset.detype;
                        refreshModalUI(true);
                    };
                });

                if (qChargeAffects && qChargeAcc) {
                    qChargeAffects.onchange = () => {
                        qChargeAcc.style.display = qChargeAffects.checked ? 'inline-block' : 'none';
                    };
                }

                if (qSubmit) {
                    qSubmit.onclick = () => {
                        const concept = (qConcept.value || '').trim() || (quickEntryType === 'charge' ? 'Concepto' : 'Abono');
                        const amount = round2(parseFloat(qAmt.value));
                        const date = qDate.value || todayISO();
                        if (isNaN(amount) || amount <= 0) {
                            toast('Introduce un importe mayor que 0', 'error');
                            qAmt.focus();
                            return;
                        }

                        let chosenAccId = '';
                        if (quickEntryType === 'charge') {
                            chosenAccId = (qChargeAffects && qChargeAffects.checked && qChargeAcc) ? qChargeAcc.value : '';
                        } else {
                            chosenAccId = qPayAcc ? qPayAcc.value : '';
                        }

                        const newEntry = {
                            id: uid('de'),
                            entryType: quickEntryType,
                            date,
                            concept,
                            amount,
                            accountId: chosenAccId,
                            affectsAccount: !!chosenAccId,
                            movementId: null
                        };

                        if (chosenAccId) {
                            newEntry.movementId = applyAccountMovementForDebtEntry(d, newEntry, chosenAccId);
                        }

                        d.entries = d.entries || [];
                        d.entries.push(newEntry);
                        recalcDebtTotals(d);
                        saveData('debt-entry-added');
                        renderAll();
                        refreshModalUI(true);
                        toast(quickEntryType === 'charge' ? 'Concepto añadido' : (d.kind === 'pay' ? 'Pago registrado' : 'Cobro registrado'));
                    };
                }

                body.querySelectorAll('[data-debt-entry]').forEach(row => {
                    row.onclick = () => openEntryEditSubmodal(row.dataset.debtEntry);
                });

                if (focusInput && qConcept) {
                    setTimeout(() => qConcept.focus(), 30);
                }
            } else {
                // Tab Ajustes y Presupuesto
                bindEmojiPicker(body, 'dv2DEditEmoji');

                const kindSeg = body.querySelector('#dv2DEditKind');
                if (kindSeg) {
                    kindSeg.addEventListener('click', (e) => {
                        const b = e.target.closest('[data-kind]');
                        if (!b) return;
                        editKind = b.dataset.kind;
                        kindSeg.querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
                    });
                }

                const inclTgl = body.querySelector('#dv2DEditInclBudget');
                const budWrap = body.querySelector('#dv2DEditBudgetWrap');
                if (inclTgl && budWrap) {
                    inclTgl.onchange = () => { budWrap.style.display = inclTgl.checked ? 'block' : 'none'; };
                }

                const versSettingsBtn = body.querySelector('#dv2DEditVersionsBtn');
                if (versSettingsBtn) versSettingsBtn.onclick = () => openVersionsModal(d.id);

                const splitsListEl = body.querySelector('#dv2DEditSplitsList');
                function renderEditSplits() {
                    if (!splitsListEl) return;
                    splitsListEl.innerHTML = plannedSplits.map((s, i) => `
                        <div style="display:flex; gap:6px; align-items:center;" data-split-idx="${i}">
                            <input type="month" class="dv2-input" style="flex:1;" data-split-field="month" value="${escapeHtml(s.month)}">
                            <input type="number" step="0.01" class="dv2-input" style="width:100px;" data-split-field="amount" value="${Number(s.amount || 0)}">
                            <button type="button" class="dv2-mini-btn" style="color:var(--danger)" data-split-del="${i}"><i class="fas fa-times"></i></button>
                        </div>
                    `).join('');
                }
                if (splitsListEl) {
                    splitsListEl.addEventListener('input', (e) => {
                        const row = e.target.closest('[data-split-idx]');
                        if (!row) return;
                        const i = Number(row.dataset.splitIdx);
                        const field = e.target.dataset.splitField;
                        if (plannedSplits[i] && field) {
                            plannedSplits[i][field] = field === 'amount' ? round2(parseFloat(e.target.value) || 0) : e.target.value;
                        }
                    });
                    splitsListEl.addEventListener('click', (e) => {
                        const delBtn = e.target.closest('[data-split-del]');
                        if (delBtn) {
                            plannedSplits.splice(Number(delBtn.dataset.splitDel), 1);
                            renderEditSplits();
                        }
                    });
                    renderEditSplits();
                }

                const addSplitBtn = body.querySelector('#dv2DEditAddSplit');
                if (addSplitBtn) {
                    addSplitBtn.onclick = () => {
                        plannedSplits.push({ month: currentMonthKey(), amount: 0 });
                        renderEditSplits();
                    };
                }
                const splitEvenBtn = body.querySelector('#dv2DEditSplitEven');
                if (splitEvenBtn) {
                    splitEvenBtn.onclick = () => {
                        const rem = Math.max(0, round2(d.total - d.returned));
                        if (plannedSplits.length === 0) {
                            plannedSplits.push({ month: currentMonthKey(), amount: 0 }, { month: addMonths(todayISO(), 1).slice(0, 7), amount: 0 });
                        }
                        const per = round2(rem / plannedSplits.length);
                        plannedSplits.forEach(s => { s.amount = per; });
                        renderEditSplits();
                    };
                }

                const saveSettingsBtn = body.querySelector('#dv2DEditSaveBtn');
                if (saveSettingsBtn) {
                    saveSettingsBtn.onclick = () => {
                        const newName = body.querySelector('#dv2DEditName').value.trim();
                        if (!newName) { toast('El nombre es obligatorio', 'error'); return; }
                        const incl = inclTgl.checked;
                        const amtRaw = body.querySelector('#dv2DEditBudgetAmt').value;
                        const mk = currentMonthKey();
                        const customBudget = incl && amtRaw && parseFloat(amtRaw) > 0 ? round2(parseFloat(amtRaw)) : 0;
                        const validSplits = plannedSplits.filter(s => s.month && Number(s.amount) > 0);
                        const versions = { ...(d.versions || {}) };

                        if (validSplits.length > 0) {
                            validSplits.forEach(s => {
                                versions[s.month] = { ...(versions[s.month] || {}), budgetAmount: round2(Number(s.amount)) };
                            });
                            const currentSplit = validSplits.find(s => s.month === mk);
                            if (!versions[mk]) versions[mk] = {};
                            versions[mk].budgetAmount = currentSplit ? round2(Number(currentSplit.amount)) : 0;
                        } else {
                            if (!versions[mk]) versions[mk] = {};
                            versions[mk].budgetAmount = customBudget;
                        }

                        d.kind = editKind;
                        d.emoji = pickedEmoji(body, 'dv2DEditEmoji');
                        d.name = newName;
                        d.accountId = body.querySelector('#dv2DEditAcc').value || null;
                        d.dueDate = body.querySelector('#dv2DEditDue').value || '';
                        d.note = body.querySelector('#dv2DEditNote').value.trim();
                        d.includeInBudget = incl;
                        d.plannedSplits = validSplits;
                        d.versions = versions;
                        d.budgetAmount = validSplits.length > 0
                            ? Number((versions[mk] && versions[mk].budgetAmount) || 0)
                            : customBudget;

                        saveData('debt-settings-updated');
                        renderAll();
                        activeTab = 'ledger';
                        refreshModalUI(false);
                        toast('Ajustes de deuda guardados');
                    };
                }
            }
        }

        bindModalEvents(!!(opts && opts.focusQuickAdd));

        body.parentElement.querySelector('#dv2DDClose').onclick = closeModal;
        body.parentElement.querySelector('#dv2DDDel').onclick = () => confirmDelete(`¿Eliminar toda la ficha «${d.name}»?`, () => {
            (d.entries || []).forEach(e => revertAccountMovementForDebtEntry(e));
            data.debts = data.debts.filter(x => x.id !== d.id);
            saveData('debt-deleted');
            closeModal();
            renderAll();
            toast('Ficha eliminada');
        });
    }

    /* --- LOAN MODAL (Fase 4: cálculo bidireccional + capital pendiente en vivo) --- */
    function openLoanModal(editId) {
        const l = editId ? data.loans.find(x => x.id === editId) : null;
        const accNames = [{ v: '', l: '— Sin cuenta —' }].concat(getAccounts().map(a => ({ v: a.name, l: a.name })));
        const matchedLoanAcc = l ? resolveAccount(l) : null;
        const currentAccName = matchedLoanAcc ? matchedLoanAcc.name : (l && l.accountName ? l.accountName : '');
        const initialPending = l ? loanPending(l) : 0;

        const body = openModal(
            `<span class="dv2-badge" style="background:#8b5cf6">${l ? renderIcon(l.emoji, 16) : '🏦'}</span> ${l ? 'Editar préstamo' : 'Nuevo préstamo'}`,
            '#8b5cf6',
            `
            ${f('fl0', 'Icono', `<input class="dv2-input" id="dv2LEmoji" value="${escapeHtml(l ? l.emoji : '🛋️')}">`)}
            ${f('fl1', 'Nombre', inp('dv2LName', { value: l ? l.name : '' }))}
            <div class="dv2-row2">
                ${f('fl2', 'Importe financiado (€)', inp('dv2LAmt', { type: 'number', step: '0.01', min: '0', value: l ? l.financed : '' }))}
                ${f('fl3', 'Nº total de cuotas', inp('dv2LInst', { type: 'number', min: '1', value: l ? l.installments : '' }))}
            </div>
            <div class="dv2-row2">
                ${f('fl4', 'Cuota mensual (€)', inp('dv2LQi', { type: 'number', step: '0.01', min: '0', value: l ? l.installmentAmount : '' }))}
                ${f('fl5', 'Cuotas pagadas', inp('dv2LPaid', { type: 'number', min: '0', value: l ? l.paidCount : 0 }))}
            </div>
            <div class="dv2-info-box" id="dv2LPendingPreview">
                <span style="color:var(--text-muted);font-weight:700;">Capital pendiente estimado:</span>
                <strong style="color:#8b5cf6;font-size:14px;" id="dv2LPendingVal">${fmtMoney(initialPending)}</strong>
            </div>
            ${f('fl6', 'Próximo recibo', inp('dv2LNext', { type: 'date', value: l ? l.nextDate || '' : todayISO() }))}
            ${f('fl7', 'Cuenta', sel('dv2LAcc', accNames, currentAccName))}
            <div class="dv2-budget-block">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <label class="dv2-budget-switch-row">
                        <span class="dv2-switch"><input type="checkbox" id="dv2LInclBudget" ${l && l.includeInBudget ? 'checked' : ''}><span class="dv2-switch-slider"></span></span>
                        <span class="dv2-budget-switch-label">Añadir al Presupuesto</span>
                    </label>
                    ${l ? `<button type="button" class="dv2-mini-btn" id="dv2LVersionsBtn" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i> Versiones</button>` : ''}
                </div>
                <div class="dv2-budget-amount-wrap" id="dv2LBudgetAmtWrap" style="display:${l && l.includeInBudget ? 'block' : 'none'};">
                    <label class="dv2-budget-amount-label">Cantidad (vacío = cuota)</label>
                    <input class="dv2-input" type="number" step="0.01" min="0" id="dv2LBudgetAmt" value="${l && l.budgetAmount > 0 ? l.budgetAmount : ''}" style="width:100%">
                </div>
            </div>
            ${subcatEditorHTML(l || { subcategories: [] }, false)}`,
            `${l ? '<button class="dv2-danger-link" id="dv2LDel">Eliminar</button>' : ''}<button class="btn btn-secondary" id="dv2LCancel">Cancelar</button><button class="btn btn-primary" id="dv2LSave">Guardar</button>`
        );
        bindSubcatEditor(body, false);

        const amtInput = body.querySelector('#dv2LAmt');
        const instInput = body.querySelector('#dv2LInst');
        const qiInput = body.querySelector('#dv2LQi');
        const paidInput = body.querySelector('#dv2LPaid');
        const pendingValEl = body.querySelector('#dv2LPendingVal');
        let lastEdited = l ? 'installment' : 'financed';

        const updatePendingPreview = () => {
            const qi = parseFloat(qiInput.value) || 0;
            const n = Math.max(0, parseInt(instInput.value, 10) || 0);
            const paid = Math.max(0, Math.min(n, parseInt(paidInput.value, 10) || 0));
            const pending = round2(qi * (n - paid));
            if (pendingValEl) pendingValEl.textContent = fmtMoney(pending);
        };

        /* De Cuota a Importe Financiado: C_total = Cuota * N */
        const calcFinFromQi = () => {
            lastEdited = 'installment';
            const qi = parseFloat(qiInput.value);
            const n = parseInt(instInput.value, 10);
            if (qi > 0 && n > 0) amtInput.value = round2(qi * n);
            updatePendingPreview();
        };

        /* De Importe Financiado a Cuota: Cuota = C_total / N */
        const calcQiFromFin = () => {
            lastEdited = 'financed';
            const tot = parseFloat(amtInput.value);
            const n = parseInt(instInput.value, 10);
            if (tot > 0 && n > 0) qiInput.value = round2(tot / n);
            updatePendingPreview();
        };

        /* Al cambiar N (Nº total de cuotas), recalcula según el último campo editado */
        const onInstallmentsChange = () => {
            const n = parseInt(instInput.value, 10);
            if (n > 0) {
                if (lastEdited === 'installment' && parseFloat(qiInput.value) > 0) {
                    amtInput.value = round2(parseFloat(qiInput.value) * n);
                } else if (parseFloat(amtInput.value) > 0) {
                    qiInput.value = round2(parseFloat(amtInput.value) / n);
                }
            }
            updatePendingPreview();
        };

        qiInput.addEventListener('input', calcFinFromQi);
        amtInput.addEventListener('input', calcQiFromFin);
        instInput.addEventListener('input', onInstallmentsChange);
        paidInput.addEventListener('input', updatePendingPreview);

        const lTgl = body.querySelector('#dv2LInclBudget');
        const lWrap = body.querySelector('#dv2LBudgetAmtWrap');
        lTgl.addEventListener('change', () => { lWrap.style.display = lTgl.checked ? 'block' : 'none'; });
        const lVersBtn = body.querySelector('#dv2LVersionsBtn');
        if (lVersBtn && l) lVersBtn.onclick = () => openVersionsModal(l.id);

        body.parentElement.querySelector('#dv2LCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2LSave').onclick = () => {
            const name = body.querySelector('#dv2LName').value.trim();
            const installments = parseInt(instInput.value, 10);
            let qi = round2(parseFloat(qiInput.value));
            let financed = round2(parseFloat(amtInput.value));
            if ((!financed || isNaN(financed)) && qi > 0 && installments > 0) {
                financed = round2(qi * installments);
            }
            if ((!qi || isNaN(qi)) && financed > 0 && installments > 0) {
                qi = round2(financed / installments);
            }
            const paid = Math.max(0, parseInt(paidInput.value, 10) || 0);
            if (!name || isNaN(financed) || isNaN(installments) || isNaN(qi)) { toast('Revisa los datos', 'error'); return; }

            const isIncl = lTgl.checked;
            const amtRaw = body.querySelector('#dv2LBudgetAmt').value;
            const subcats = collectSubcatsFromEditor(body, l || { subcategories: [] });
            const budgetAmount = subcats.length > 0
                ? round2(subcats.reduce((s, sc) => s + sc.budgetAmount, 0))
                : (isIncl ? (parseFloat(amtRaw) || qi) : 0);

            const selectedAccName = body.querySelector('#dv2LAcc').value;
            const matchedAcc = getAccounts().find(a => a.name === selectedAccName);

            const obj = {
                id: l ? l.id : uid('loan'),
                emoji: body.querySelector('#dv2LEmoji').value.trim() || '🏦',
                name,
                financed,
                installments,
                installmentAmount: qi,
                paidCount: Math.min(paid, installments),
                nextDate: body.querySelector('#dv2LNext').value || null,
                accountId: matchedAcc ? matchedAcc.id : null,
                accountName: selectedAccName,
                includeInBudget: isIncl,
                budgetAmount,
                versions: { ...(l ? l.versions : {}), [currentMonthKey()]: { budgetAmount } },
                subcategories: subcats,
                payments: l ? l.payments : []
            };
            if (l) Object.assign(l, obj);
            else data.loans.push(obj);
            saveData();
            closeModal();
            renderAll();
        };

        if (l) {
            body.parentElement.querySelector('#dv2LDel').onclick = () => confirmDelete(`¿Eliminar el préstamo «${l.name}»?`, () => {
                data.loans = data.loans.filter(x => x.id !== l.id);
                saveData();
                closeModal();
                renderAll();
            });
        }
    }

    function openLoanDetailModal(id) {
        const l = data.loans.find(x => x.id === id);
        if (!l) return;
        const pending = loanPending(l);
        const done = l.paidCount >= l.installments;
        const pct = l.installments ? Math.round(l.paidCount / l.installments * 100) : 0;
        const movs = [...(l.payments || [])].sort((a, b) => b.date.localeCompare(a.date));
        const body = openModal(
            `<span class="dv2-badge" style="background:#8b5cf6">${renderIcon(l.emoji, 16)}</span> ${escapeHtml(l.name)} · préstamo`,
            '#8b5cf6',
            `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <div class="dv2-wallet-amt" style="color:${done ? 'var(--success)' : 'var(--danger)'}">${done ? '✅ Completado' : fmtMoney(pending) + ' pendientes'}</div>
                <button type="button" class="dv2-history-btn" id="dv2LDVersionsBtn" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i></button>
            </div>
            <div class="dv2-loan-meta-strip">
                <span>Cuota mensual: <strong>${fmtMoney(l.installmentAmount)}</strong></span>
                <span>${done ? 'Finalizado' : `Próximo pago: <strong>${l.nextDate ? fmtDate(l.nextDate) : 'Sin fecha'}</strong>`}</span>
            </div>
            <div class="dv2-progress" style="--dv2-accent:#8b5cf6"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>
            <div class="dv2-progress-meta"><span>Pagado: ${fmtMoney(round2(l.financed - pending))}</span><span>${l.paidCount}/${l.installments} cuotas (${pct}%)</span></div>
            <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);margin:12px 0 6px">Cuotas (${movs.length})</div>
            ${movs.slice(0, 20).map(p => `
                <div class="dv2-mov-line">
                    <span class="dv2-mov-date">${fmtDate(p.date)}</span>
                    <span style="flex:1">Cuota #${p.n}</span>
                    <span class="dv2-neg">−${fmtMoney(p.amount)}</span>
                </div>`).join('') || '<div class="dv2-empty">Sin cuotas registradas</div>'}`,
            `${!done ? '<button class="btn btn-primary" id="dv2LPay"><i class="fas fa-check"></i> Pagar cuota</button>' : ''}
             <button class="btn btn-secondary" id="dv2LClose">Cerrar</button>
             <button class="btn btn-secondary" id="dv2LEdit"><i class="fas fa-pen"></i> Editar</button>`
        );
        body.querySelector('#dv2LDVersionsBtn').onclick = () => openVersionsModal(l.id);
        body.parentElement.querySelector('#dv2LClose').onclick = closeModal;
        body.parentElement.querySelector('#dv2LEdit').onclick = () => { closeModal(); openLoanModal(l.id); };
        const payBtn = body.parentElement.querySelector('#dv2LPay');
        if (payBtn) {
            payBtn.onclick = () => {
                payLoanInstallment(l.id);
                closeModal();
            };
        }
    }

    /* --- GOAL MODAL (Con troceo) --- */
    function openGoalModal(editId) {
        const g = editId ? data.goals.find(x => x.id === editId) : null;
        const freqs = [
            { v: 'none', l: 'Sin aportación' }, { v: 'weekly', l: 'Semanal' },
            { v: 'biweekly', l: 'Quincenal' }, { v: 'monthly', l: 'Mensual' }
        ];
        const accOpts = getAccounts().map(a => ({ v: a.id, l: a.name }));
        const isTripFund = g && g.id === 'g-trip-fund';
        const plannedSplits = g && g.plannedSplits ? clone(g.plannedSplits) : [];

        const body = openModal(
            `<span class="dv2-badge" style="background:#10b981">${g ? renderIcon(g.emoji, 16) : '🎯'}</span> ${g ? 'Editar objetivo' : 'Nuevo objetivo'}`,
            '#10b981',
            `
            ${f('fg0', 'Icono', emojiPicker('dv2GEmoji', g ? g.emoji : '🎯'))}
            ${f('fg1', 'Nombre', inp('dv2GName', { value: g ? g.name : '' }))}
            <div class="dv2-row2">
                ${f('fg2', 'Meta (€)', inp('dv2GTarget', { type: 'number', step: '0.01', min: '0', value: g && g.target != null ? g.target : '' }))}
                ${f('fg3', 'Ahorrado (€)', inp('dv2GSaved', { type: 'number', step: '0.01', min: '0', value: g ? g.saved : 0 }))}
            </div>
            <div class="dv2-row2">
                ${f('fg4', 'Frecuencia', sel('dv2GFreq', freqs, g ? g.frequency : 'monthly'))}
                ${f('fg5', 'Por aportación (€)', inp('dv2GContrib', { type: 'number', step: '0.01', min: '0', value: g ? g.contribution : '' }))}
            </div>
            <div class="dv2-row2">
                ${f('fg6', 'Próxima aportación', inp('dv2GNext', { type: 'date', value: g ? g.nextDate || '' : todayISO() }))}
                ${f('fgAcc', 'Cuenta asociada', sel('dv2GAcc', [{ v: '', l: '— Sin cuenta —' }].concat(accOpts), g ? (g.accountId || '') : ''))}
            </div>

            <div class="dv2-budget-block">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <label class="dv2-budget-switch-row">
                        <span class="dv2-switch">
                            <input type="checkbox" id="dv2GInclBudget" ${g && g.includeInBudget ? 'checked' : ''}>
                            <span class="dv2-switch-slider"></span>
                        </span>
                        <span class="dv2-budget-switch-label">Añadir al Presupuesto</span>
                    </label>
                    ${g ? `<button type="button" class="dv2-mini-btn" id="dv2GVersionsBtn" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i> Versiones</button>` : ''}
                </div>
                <div class="dv2-budget-amount-wrap" id="dv2GBudgetAmtWrap" style="display:${g && g.includeInBudget ? 'block' : 'none'};">
                    <label class="dv2-budget-amount-label">Cantidad (vacío = aportación)</label>
                    <input class="dv2-input" type="number" step="0.01" min="0" id="dv2GBudgetAmt" value="${g && g.budgetAmount > 0 ? g.budgetAmount : ''}" style="width:100%">
                    
                    <div style="margin-top:12px; border-top:1px dashed var(--border); padding-top:12px;">
                        <div style="font-size:11.5px; font-weight:700; color:var(--text-muted); margin-bottom:6px;">TROCEO DE APORTACIONES (Opcional)</div>
                        <div id="dv2GSplitsList" style="display:flex; flex-direction:column; gap:6px; margin-bottom:8px;"></div>
                        <div style="display:flex; gap:8px;">
                            <button type="button" class="dv2-mini-btn" id="dv2GAddSplit"><i class="fas fa-plus"></i> Añadir Mes</button>
                            <button type="button" class="dv2-mini-btn" id="dv2GSplitEven" style="color:var(--primary)">Equidistar</button>
                        </div>
                    </div>
                </div>
            </div>

            ${subcatEditorHTML(g || { subcategories: [] }, false)}
            `,
            `${g && !isTripFund ? '<button class="dv2-danger-link" id="dv2GDel">Eliminar</button>' : ''}<button class="btn btn-secondary" id="dv2GCancel">Cancelar</button><button class="btn btn-primary" id="dv2GSave"><i class="fas fa-save"></i> Guardar</button>`
        );
        bindEmojiPicker(body, 'dv2GEmoji');
        bindSubcatEditor(body, false);

        const gTgl = body.querySelector('#dv2GInclBudget');
        const gWrap = body.querySelector('#dv2GBudgetAmtWrap');
        gTgl.addEventListener('change', () => { gWrap.style.display = gTgl.checked ? 'block' : 'none'; });
        const gVersBtn = body.querySelector('#dv2GVersionsBtn');
        if (gVersBtn && g) gVersBtn.onclick = () => openVersionsModal(g.id);

        const splitsListEl = body.querySelector('#dv2GSplitsList');
        function renderSplits() {
            splitsListEl.innerHTML = plannedSplits.map((s, i) => `
                <div style="display:flex; gap:6px; align-items:center;" data-split-idx="${i}">
                    <input type="month" class="dv2-input" style="flex:1;" data-split-field="month" value="${escapeHtml(s.month)}">
                    <input type="number" step="0.01" class="dv2-input" style="width:100px;" data-split-field="amount" value="${Number(s.amount || 0)}">
                    <button type="button" class="dv2-mini-btn" style="color:var(--danger)" data-split-del="${i}"><i class="fas fa-times"></i></button>
                </div>
            `).join('');
        }
        splitsListEl.addEventListener('input', (e) => {
            const row = e.target.closest('[data-split-idx]');
            if (!row) return;
            const i = Number(row.dataset.splitIdx);
            const field = e.target.dataset.splitField;
            if (plannedSplits[i] && field) {
                plannedSplits[i][field] = field === 'amount' ? round2(parseFloat(e.target.value) || 0) : e.target.value;
            }
        });
        splitsListEl.addEventListener('click', (e) => {
            const delBtn = e.target.closest('[data-split-del]');
            if (delBtn) {
                plannedSplits.splice(Number(delBtn.dataset.splitDel), 1);
                renderSplits();
            }
        });

        body.querySelector('#dv2GAddSplit').onclick = () => {
            plannedSplits.push({ month: currentMonthKey(), amount: 0 });
            renderSplits();
        };
        body.querySelector('#dv2GSplitEven').onclick = () => {
            const total = parseFloat(body.querySelector('#dv2GTarget').value) || 0;
            if (plannedSplits.length === 0) {
                plannedSplits.push({ month: currentMonthKey(), amount: 0 }, { month: addMonths(todayISO(), 1).slice(0, 7), amount: 0 });
            }
            const per = round2(total / plannedSplits.length);
            plannedSplits.forEach(s => { s.amount = per; });
            renderSplits();
        };
        renderSplits();

        body.parentElement.querySelector('#dv2GCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2GSave').onclick = () => {
            const name = body.querySelector('#dv2GName').value.trim();
            if (!name) { toast('El objetivo necesita un nombre', 'error'); return; }
            const targetRaw = body.querySelector('#dv2GTarget').value;
            const incl = gTgl.checked;
            const amtRaw = body.querySelector('#dv2GBudgetAmt').value;
            const mk = currentMonthKey();
            const subcats = collectSubcatsFromEditor(body, g || { subcategories: [] });
            const contrib = round2(parseFloat(body.querySelector('#dv2GContrib').value) || 0);

            const budgetAmount = subcats.length > 0
                ? round2(subcats.reduce((s, sc) => s + Number(sc.budgetAmount || 0), 0))
                : (incl && amtRaw && parseFloat(amtRaw) > 0 ? round2(parseFloat(amtRaw)) : (incl ? contrib : 0));

            const validSplits = plannedSplits.filter(s => s.month && Number(s.amount) > 0);
            const versions = g ? { ...(g.versions || {}) } : {};

            if (validSplits.length > 0) {
                validSplits.forEach(s => {
                    versions[s.month] = {
                        ...(versions[s.month] || {}),
                        budgetAmount: round2(Number(s.amount))
                    };
                });
                const currentSplit = validSplits.find(s => s.month === mk);
                if (!versions[mk]) versions[mk] = {};
                versions[mk].budgetAmount = currentSplit ? round2(Number(currentSplit.amount)) : 0;
                versions[mk].subcategories = subcats.map(s => ({ id: s.id, name: s.name, icon: s.icon, budgetAmount: s.budgetAmount }));
            } else {
                if (!versions[mk]) versions[mk] = {};
                versions[mk].budgetAmount = budgetAmount;
                versions[mk].subcategories = subcats.map(s => ({ id: s.id, name: s.name, icon: s.icon, budgetAmount: s.budgetAmount }));
            }

            const effectiveCurrentBudget = validSplits.length > 0
                ? Number((versions[mk] && versions[mk].budgetAmount) || 0)
                : budgetAmount;

            const obj = {
                id: g ? g.id : uid('g'),
                emoji: pickedEmoji(body, 'dv2GEmoji'),
                name,
                target: targetRaw === '' ? null : round2(parseFloat(targetRaw)),
                saved: round2(parseFloat(body.querySelector('#dv2GSaved').value) || 0),
                frequency: body.querySelector('#dv2GFreq').value,
                contribution: contrib,
                nextDate: body.querySelector('#dv2GNext').value || '',
                accountId: body.querySelector('#dv2GAcc').value || null,
                includeInBudget: incl,
                budgetAmount: effectiveCurrentBudget,
                versions,
                subcategories: subcats,
                plannedSplits: validSplits,
                contributions: g ? g.contributions : []
            };
            if (g) Object.assign(g, obj);
            else data.goals.push(obj);
            saveData();
            closeModal();
            renderAll();
            toast(g ? 'Objetivo actualizado' : 'Objetivo creado');
        };

        const delBtn = body.parentElement.querySelector('#dv2GDel');
        if (g && delBtn) {
            delBtn.onclick = () => confirmDelete(`¿Eliminar el objetivo «${g.name}»?`, () => {
                data.goals = data.goals.filter(x => x.id !== g.id);
                saveData();
                closeModal();
                renderAll();
            });
        }
    }

    function openGoalDetailModal(id) {
        const g = data.goals.find(x => x.id === id);
        if (!g) return;
        const pct = g.target ? Math.min(100, Math.round(g.saved / g.target * 100)) : null;
        const movs = [...(g.contributions || [])].sort((a, b) => b.date.localeCompare(a.date));
        const body = openModal(
            `<span class="dv2-badge" style="background:#10b981">${renderIcon(g.emoji, 16)}</span> ${escapeHtml(g.name)} · objetivo`,
            '#10b981',
            `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <div class="dv2-wallet-amt" style="color:#10b981">${fmtMoney(g.saved)}</div>
                <button type="button" class="dv2-history-btn" id="dv2GDVersionsBtn" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i></button>
            </div>
            ${g.target != null ? `
                <div class="dv2-progress" style="--dv2-accent:#10b981"><div class="dv2-progress-fill" style="width:${pct}%"></div></div>
                <div class="dv2-progress-meta"><span>Faltan: ${fmtMoney(goalRemaining(g))}</span><span>${pct}%</span></div>` : ''}
            <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);margin:12px 0 6px">Aportaciones (${movs.length})</div>
            ${movs.slice(0, 20).map(c => `
                <div class="dv2-mov-line">
                    <span class="dv2-mov-date">${fmtDate(c.date)}</span>
                    <span style="flex:1">Aportación</span>
                    <span class="dv2-pos">+${fmtMoney(c.amount)}</span>
                </div>`).join('') || '<div class="dv2-empty">Sin aportaciones</div>'}`,
            `<button class="btn btn-secondary" id="dv2GClose">Cerrar</button>
             <button class="btn btn-primary" id="dv2GContribAdd"><i class="fas fa-plus"></i> Aportar</button>
             <button class="btn btn-secondary" id="dv2GEdit"><i class="fas fa-pen"></i> Editar</button>`
        );
        body.querySelector('#dv2GDVersionsBtn').onclick = () => openVersionsModal(g.id);
        body.parentElement.querySelector('#dv2GClose').onclick = closeModal;
        body.parentElement.querySelector('#dv2GEdit').onclick = () => { closeModal(); openGoalModal(g.id); };
        body.parentElement.querySelector('#dv2GContribAdd').onclick = () => { closeModal(); openContributionModal(g.id); };
    }

    function openContributionModal(goalId) {
        const gn = data.goals.find(x => x.id === goalId);
        if (!gn) return;
        const body = openModal(
            `<span class="dv2-badge" style="background:#10b981">${renderIcon(gn.emoji, 16)}</span> Aportar a «${escapeHtml(gn.name)}»`,
            '#10b981',
            `
            <div style="font-size:12.5px;color:var(--text-secondary)">${gn.target != null ? `Ahorrado: <strong>${fmtMoney(gn.saved)}</strong> de ${fmtMoney(gn.target)}` : `Ahorro libre: <strong>${fmtMoney(gn.saved)}</strong>`}</div>
            <div class="dv2-row2">
                ${f('fc1', 'Importe (€)', inp('dv2GAmt', { type: 'number', step: '0.01', min: '0', value: gn.contribution || '' }))}
                ${f('fc2', 'Fecha', inp('dv2GDate', { type: 'date', value: todayISO() }))}
            </div>
            ${f('fcAcc', 'Vincular a cuenta (descuenta el saldo real)', sel('dv2GAcc', [{ v: '', l: '— Sin efecto en saldo —' }].concat(getAccounts().map(a => ({ v: a.id, l: `${a.icon || '🏦'} ${a.name}` }))), gn.accountId || ''))}`,
            `<button class="btn btn-secondary" id="dv2GACancel">Cancelar</button><button class="btn btn-primary" id="dv2GASave"><i class="fas fa-plus"></i> Registrar</button>`
        );
        body.parentElement.querySelector('#dv2GACancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2GASave').onclick = () => {
            const amt = round2(parseFloat(body.querySelector('#dv2GAmt').value));
            if (isNaN(amt) || amt <= 0) { toast('Importe no válido', 'error'); return; }
            const date = body.querySelector('#dv2GDate').value || todayISO();
            gn.saved = round2(gn.saved + amt);
            gn.contributions = gn.contributions || [];
            gn.contributions.push({ id: uid('gc'), date, amount: amt });
            if (gn.nextDate && date >= gn.nextDate) {
                const step = gn.frequency === 'weekly' ? 7 : gn.frequency === 'biweekly' ? 14 : 30;
                let nd = gn.nextDate;
                while (nd <= date) nd = addDays(nd, step);
                gn.nextDate = nd;
            }
            const accId = body.querySelector('#dv2GAcc').value;
            if (accId) {
                registerMovement({
                    date, concept: `Aportación · ${gn.name}`, amount: -amt, type: 'out',
                    accountId: accId, module: 'Objetivos', category: gn.name,
                    link: { kind: 'goal', id: gn.id }
                });
            } else {
                saveData();
                renderAll();
            }
            closeModal();
            toast('Aportación registrada');
        };
    }

    /* --- RECURRING MODAL --- */
    function openRecurringModal(editId) {
        const r = editId ? data.recurring.find(x => x.id === editId) : null;
        const periods = [
            ['weekly', 'Semanal'], ['monthly', 'Mensual'], ['quarterly', 'Trimestral'],
            ['semiannual', 'Semestral'], ['annual', 'Anual']
        ].map(([v, l]) => ({ v, l }));
        const accNames = [{ v: '', l: '— Sin cuenta —' }].concat(getAccounts().map(a => ({ v: a.name, l: `${a.icon || '🏦'} ${a.name}` })));
        const matchedRecAcc = r ? resolveAccount(r) : null;
        const currentAccName = matchedRecAcc ? matchedRecAcc.name : (r && r.accountName ? r.accountName : '');

        const body = openModal(
            `<span class="dv2-badge" style="background:#0ea5e9">${r ? renderIcon(r.emoji, 16) : '🔁'}</span> ${r ? 'Editar pago recurrente' : 'Nuevo pago recurrente'}`,
            '#0ea5e9',
            `
            ${f('fr0', 'Icono', emojiPicker('dv2REmoji', r ? r.emoji : '📄'))}
            ${f('fr1', 'Nombre', inp('dv2RName', { value: r ? r.name : '' }))}
            <div class="dv2-row2">
                ${f('fr2', 'Importe (€)', inp('dv2RAmt', { type: 'number', step: '0.01', min: '0', value: r ? r.amount : '' }))}
                ${f('fr3', 'Periodicidad', sel('dv2RPeriod', periods, r ? r.period : 'monthly'))}
            </div>
            <div class="dv2-row2">
                ${f('fr4', 'Próximo cobro', inp('dv2RNext', { type: 'date', value: r ? r.nextDate || '' : todayISO() }))}
                ${f('fr5', 'Cuenta', sel('dv2RAcc', accNames, currentAccName))}
            </div>
            <div class="dv2-field"><label>Estado</label>
                <div class="dv2-seg" id="dv2RActive" style="--dv2-accent:#0ea5e9">
                    <button type="button" data-active="1" class="${!r || r.active ? 'sel' : ''}">Activo</button>
                    <button type="button" data-active="0" class="${r && !r.active ? 'sel' : ''}">Pausado</button>
                </div>
            </div>

            <div class="dv2-budget-block">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <label class="dv2-budget-switch-row">
                        <span class="dv2-switch">
                            <input type="checkbox" id="dv2RInclBudget" ${r && r.includeInBudget ? 'checked' : ''}>
                            <span class="dv2-switch-slider"></span>
                        </span>
                        <span class="dv2-budget-switch-label">Añadir al Presupuesto</span>
                    </label>
                    ${r ? `<button type="button" class="dv2-mini-btn" id="dv2RVersionsBtn" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i> Versiones</button>` : ''}
                </div>
                <div class="dv2-budget-amount-wrap" id="dv2RBudgetAmtWrap" style="display:${r && r.includeInBudget ? 'block' : 'none'};">
                    <label class="dv2-budget-amount-label">Cantidad (vacío = importe del pago)</label>
                    <input class="dv2-input" type="number" step="0.01" min="0" id="dv2RBudgetAmt" value="${r && r.budgetAmount > 0 ? r.budgetAmount : ''}" style="width:100%">
                </div>
            </div>

            ${subcatEditorHTML(r || { subcategories: [] }, false)}
            `,
            `${r ? '<button class="dv2-danger-link" id="dv2RDel">Eliminar</button>' : ''}<button class="btn btn-secondary" id="dv2RCancel">Cancelar</button><button class="btn btn-primary" id="dv2RSave"><i class="fas fa-save"></i> Guardar</button>`
        );
        bindEmojiPicker(body, 'dv2REmoji');
        bindSubcatEditor(body, false);

        let active = r ? r.active : true;
        body.querySelector('#dv2RActive').addEventListener('click', (e) => {
            const b = e.target.closest('[data-active]');
            if (!b) return;
            active = b.dataset.active === '1';
            body.querySelectorAll('#dv2RActive button').forEach(x => x.classList.toggle('sel', x === b));
        });

        const rTgl = body.querySelector('#dv2RInclBudget');
        const rWrap = body.querySelector('#dv2RBudgetAmtWrap');
        rTgl.addEventListener('change', () => { rWrap.style.display = rTgl.checked ? 'block' : 'none'; });
        const rVersBtn = body.querySelector('#dv2RVersionsBtn');
        if (rVersBtn && r) rVersBtn.onclick = () => openVersionsModal(r.id);

        body.parentElement.querySelector('#dv2RCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2RSave').onclick = () => {
            const name = body.querySelector('#dv2RName').value.trim();
            const amount = round2(parseFloat(body.querySelector('#dv2RAmt').value));
            if (!name || isNaN(amount) || amount <= 0) { toast('Nombre e importe válidos', 'error'); return; }
            const incl = rTgl.checked;
            const amtRaw = body.querySelector('#dv2RBudgetAmt').value;
            const mk = currentMonthKey();
            const subcats = collectSubcatsFromEditor(body, r || { subcategories: [] });

            const budgetAmount = subcats.length > 0
                ? round2(subcats.reduce((s, sc) => s + Number(sc.budgetAmount || 0), 0))
                : (incl && amtRaw && parseFloat(amtRaw) > 0 ? round2(parseFloat(amtRaw)) : (incl ? amount : 0));

            const versions = r ? { ...(r.versions || {}) } : {};
            if (!versions[mk]) versions[mk] = {};
            versions[mk].budgetAmount = budgetAmount;
            versions[mk].subcategories = subcats.map(s => ({ id: s.id, name: s.name, icon: s.icon, budgetAmount: s.budgetAmount }));

            const selectedAccName = body.querySelector('#dv2RAcc').value;
            const matchedAcc = getAccounts().find(a => a.name === selectedAccName);

            const obj = {
                id: r ? r.id : uid('r'),
                emoji: pickedEmoji(body, 'dv2REmoji'),
                name,
                amount,
                period: body.querySelector('#dv2RPeriod').value,
                nextDate: body.querySelector('#dv2RNext').value || null,
                accountId: matchedAcc ? matchedAcc.id : null,
                accountName: selectedAccName,
                active,
                includeInBudget: incl,
                budgetAmount,
                versions,
                subcategories: subcats,
                history: r ? r.history : []
            };
            if (r) Object.assign(r, obj);
            else data.recurring.push(obj);
            saveData();
            closeModal();
            renderAll();
            toast(r ? 'Pago actualizado' : 'Pago creado');
        };

        if (r) {
            body.parentElement.querySelector('#dv2RDel').onclick = () => confirmDelete(`¿Eliminar «${r.name}»?`, () => {
                data.recurring = data.recurring.filter(x => x.id !== r.id);
                saveData();
                closeModal();
                renderAll();
            });
        }
    }

    function openRecurringDetailModal(id) {
        const r = data.recurring.find(x => x.id === id);
        if (!r) return;
        const movs = [...(r.history || [])].sort((a, b) => b.date.localeCompare(a.date));
        const body = openModal(
            `<span class="dv2-badge" style="background:#0ea5e9">${renderIcon(r.emoji, 16)}</span> ${escapeHtml(r.name)}`,
            '#0ea5e9',
            `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <div class="dv2-wallet-amt" style="color:#0ea5e9">${fmtMoney(r.amount)} <span style="font-size:13px;color:var(--text-muted)">/ ${String(periodLabel(r.period)).toLowerCase()}</span></div>
                <button type="button" class="dv2-history-btn" id="dv2RDVersionsBtn" title="Historial de versiones"><i class="fas fa-clock-rotate-left"></i></button>
             </div>
             <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);margin:12px 0 6px">Historial (${movs.length})</div>
             ${movs.slice(0, 20).map(h => `<div class="dv2-mov-line"><span class="dv2-mov-date">${fmtDate(h.date)}</span><span style="flex:1">${escapeHtml(h.note || 'Cobro')}</span><span class="dv2-neg">−${fmtMoney(Math.abs(h.amount))}</span></div>`).join('') || '<div class="dv2-empty">Sin historial</div>'}`,
            `<button class="btn btn-secondary" id="dv2RClose">Cerrar</button>
             <button class="btn btn-primary" id="dv2REdit"><i class="fas fa-pen"></i> Editar</button>`
        );
        body.querySelector('#dv2RDVersionsBtn').onclick = () => openVersionsModal(r.id);
        body.parentElement.querySelector('#dv2RClose').onclick = closeModal;
        body.parentElement.querySelector('#dv2REdit').onclick = () => { closeModal(); openRecurringModal(r.id); };
    }

    /* --- COMMITMENT MODAL --- */
    function openCommitmentModal(editId) {
        const c = editId ? data.commitments.find(x => x.id === editId) : null;
        const accOpts = getAccounts().map(a => ({ v: a.id, l: a.name }));
        const body = openModal(
            `<span class="dv2-badge" style="background:#2563eb">📅</span> ${c ? 'Editar compromiso' : 'Nuevo compromiso'}`,
            '#2563eb',
            `
            ${f('f1', 'Nombre', inp('dv2CName', { value: c ? c.name : '' }))}
            <div class="dv2-row2">
                ${f('f2', 'Importe (€)', inp('dv2CAmt', { type: 'number', step: '0.01', min: '0', value: c ? c.amount : '' }))}
                ${f('f3', 'Fecha', inp('dv2CDate', { type: 'date', value: c ? c.dueDate : todayISO() }))}
            </div>
            ${f('f4', 'Cuenta', sel('dv2CAcc', accOpts, c ? c.accountId : (accOpts[0] || {}).v))}
            ${f('f5', 'Nota', inp('dv2CNote', { value: c ? c.note || '' : '' }))}`,
            `${c ? '<button class="dv2-danger-link" id="dv2CDel">Eliminar</button>' : ''}<button class="btn btn-secondary" id="dv2CCancel">Cancelar</button><button class="btn btn-primary" id="dv2CSave"><i class="fas fa-save"></i> Guardar</button>`
        );
        body.parentElement.querySelector('#dv2CCancel').onclick = closeModal;
        body.parentElement.querySelector('#dv2CSave').onclick = () => {
            const name = body.querySelector('#dv2CName').value.trim();
            const amount = round2(parseFloat(body.querySelector('#dv2CAmt').value));
            const dueDate = body.querySelector('#dv2CDate').value;
            if (!name || isNaN(amount) || amount <= 0 || !dueDate) { toast('Completa los campos', 'error'); return; }
            const obj = {
                id: c ? c.id : uid('cm'), name, amount, dueDate,
                accountId: body.querySelector('#dv2CAcc').value,
                executed: c ? c.executed : false,
                note: body.querySelector('#dv2CNote').value.trim()
            };
            if (c) {
                const idx = data.commitments.findIndex(x => x.id === c.id);
                data.commitments[idx] = obj;
            } else {
                data.commitments.push(obj);
            }
            saveData();
            closeModal();
            renderAll();
            toast(c ? 'Compromiso actualizado' : 'Compromiso añadido');
        };
        if (c) {
            body.parentElement.querySelector('#dv2CDel').onclick = () => confirmDelete(`¿Eliminar «${c.name}»?`, () => {
                data.commitments = data.commitments.filter(x => x.id !== c.id);
                saveData();
                renderAll();
            });
        }
    }

    /* --- MOVEMENT MODAL ENRIQUECIDO (Fase 5: Ajuste, Ingreso, Gasto, Traspaso) --- */
    function openMovementModal(editId, preset) {
        const mv = editId ? data.movements.find(x => x.id === editId) : null;
        const accounts = getAccounts();
        const accOpts = accounts.map(a => ({ v: a.id, l: a.name }));

        const initialMode = (() => {
            if (!mv) return (preset && preset.mode) || 'out';
            if (mv.type === 'adjustment') return 'adjustment';
            if (mv.type === 'in') return 'in';
            if (String(mv.type || '').startsWith('transfer')) return 'transfer';
            return 'out';
        })();

        const defaultAccId = mv
            ? (mv.accountId || (accOpts[0] || {}).v || '')
            : ((preset && preset.accountId) || (viewFilters.accountId !== 'all' ? viewFilters.accountId : (accOpts[0] || {}).v || ''));

        const peerAccIdFromMv = mv && mv.link && mv.link.peerAccountId ? mv.link.peerAccountId : '';
        const defaultToAccId = peerAccIdFromMv
            || (accounts.find(a => a.id !== defaultAccId) || accounts[0] || {}).id
            || '';

        const modes = [
            { v: 'adjustment', label: '⚖️ Ajuste de saldo' },
            { v: 'in', label: '💰 Ingreso' },
            { v: 'out', label: '💸 Gasto' },
            { v: 'transfer', label: '🔁 Traspaso entre cuentas' }
        ];

        const body = openModal(
            `<span class="dv2-badge" style="background:#64748b">${mv ? '✏️' : '🏦'}</span> ${mv ? 'Editar movimiento bancario' : 'Nuevo movimiento bancario'}`,
            '#64748b',
            `
            <div class="dv2-field">
                <label>Tipo de movimiento</label>
                <div class="dv2-mode-grid" id="dv2MModes">
                    ${modes.map(m => `<button type="button" class="dv2-mode-btn ${m.v === initialMode ? 'sel' : ''}" data-mmode="${m.v}">${m.label}</button>`).join('')}
                </div>
            </div>

            <!-- Bloques dinámicos según modo -->
            <div id="dv2MSingleAccWrap">
                ${f('fm5', 'Cuenta bancaria', sel('dv2MAcc', accOpts, defaultAccId))}
            </div>

            <div id="dv2MTransferWrap" style="display:none;">
                <div class="dv2-row2">
                    ${f('fmFrom', 'Cuenta origen', sel('dv2MFromAcc', accOpts, defaultAccId))}
                    ${f('fmTo', 'Cuenta destino', sel('dv2MToAcc', accOpts, defaultToAccId))}
                </div>
            </div>

            <div id="dv2MAdjWrap" style="display:none;">
                <div class="dv2-info-box">
                    <span style="color:var(--text-muted);font-weight:700;">Saldo registrado actual:</span>
                    <strong id="dv2MCurrentBal">0,00 €</strong>
                </div>
                ${f('fmRealBal', 'Saldo real actual en el banco (€)', inp('dv2MRealBal', { type: 'number', step: '0.01', placeholder: 'Ej. 1420.50' }))}
                <div class="dv2-info-box">
                    <span style="color:var(--text-muted);font-weight:700;">Diferencia (asiento de ajuste):</span>
                    <strong id="dv2MAdjDiff">0,00 €</strong>
                </div>
            </div>

            <div id="dv2MAmountWrap">
                <div class="dv2-row2">
                    ${f('fm2', 'Importe', inp('dv2MAmt', { type: 'number', step: '0.01', min: '0', value: mv ? Math.abs(mv.amount) : '' }))}
                    ${f('fm2b', 'Divisa', sel('dv2MCur', [{ v: 'EUR', l: '€ Euro' }, { v: 'USD', l: '$ Dólar' }], mv && mv.currency ? mv.currency : 'EUR'))}
                </div>
            </div>

            <div class="dv2-row2">
                ${f('fm1', 'Concepto', inp('dv2MConcept', { value: mv ? mv.concept : '', placeholder: 'Opcional en ajuste/traspaso' }))}
                ${f('fm3', 'Fecha', inp('dv2MDate', { type: 'date', value: mv ? mv.date : todayISO() }))}
            </div>`,
            `${mv ? '<button class="dv2-danger-link" id="dv2MDelete">Eliminar</button>' : ''}
             <button class="btn btn-secondary" id="dv2MCancel">Cancelar</button>
             <button class="btn btn-primary" id="dv2MSave"><i class="fas fa-save"></i> Guardar</button>`
        );

        let currentMode = initialMode;
        const singleAccWrap = body.querySelector('#dv2MSingleAccWrap');
        const transferWrap = body.querySelector('#dv2MTransferWrap');
        const adjWrap = body.querySelector('#dv2MAdjWrap');
        const amountWrap = body.querySelector('#dv2MAmountWrap');
        const accSelect = body.querySelector('#dv2MAcc');
        const realBalInput = body.querySelector('#dv2MRealBal');
        const curBalEl = body.querySelector('#dv2MCurrentBal');
        const adjDiffEl = body.querySelector('#dv2MAdjDiff');

        function updateAdjPreview() {
            const acc = accounts.find(a => a.id === accSelect.value);
            const currentBal = round2(Number(acc ? acc.balance : 0));
            curBalEl.textContent = fmtMoney(currentBal);
            const rawReal = parseFloat(realBalInput.value);
            if (isNaN(rawReal)) {
                adjDiffEl.textContent = '0,00 €';
                adjDiffEl.style.color = 'var(--text-muted)';
                return;
            }
            const diff = round2(rawReal - currentBal);
            adjDiffEl.textContent = (diff >= 0 ? '+' : '−') + fmtMoney(Math.abs(diff));
            adjDiffEl.style.color = diff > 0 ? 'var(--success)' : diff < 0 ? 'var(--danger)' : 'var(--text-muted)';
        }

        function applyModeUI() {
            body.querySelectorAll('[data-mmode]').forEach(btn => {
                btn.classList.toggle('sel', btn.dataset.mmode === currentMode);
            });
            singleAccWrap.style.display = (currentMode === 'transfer') ? 'none' : 'block';
            transferWrap.style.display = (currentMode === 'transfer') ? 'block' : 'none';
            adjWrap.style.display = (currentMode === 'adjustment') ? 'block' : 'none';
            amountWrap.style.display = (currentMode === 'adjustment') ? 'none' : 'block';
            if (currentMode === 'adjustment') {
                const acc = accounts.find(a => a.id === accSelect.value);
                if (acc && realBalInput.value === '') {
                    realBalInput.value = mv && mv.type === 'adjustment'
                        ? round2(Number(acc.balance || 0))
                        : round2(Number(acc.balance || 0));
                }
                updateAdjPreview();
            }
        }

        body.querySelector('#dv2MModes').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-mmode]');
            if (!btn) return;
            currentMode = btn.dataset.mmode;
            applyModeUI();
        });
        accSelect.addEventListener('change', () => {
            const acc = accounts.find(a => a.id === accSelect.value);
            if (acc && currentMode === 'adjustment') {
                realBalInput.value = round2(Number(acc.balance || 0));
            }
            updateAdjPreview();
        });
        realBalInput.addEventListener('input', updateAdjPreview);
        applyModeUI();

        body.parentElement.querySelector('#dv2MCancel').onclick = closeModal;

        if (mv) {
            body.parentElement.querySelector('#dv2MDelete').onclick = () => {
                confirmDelete('¿Eliminar este movimiento?', () => {
                    const acc = getAccounts().find(a => a.id === mv.accountId);
                    if (acc) acc.balance = round2(Number(acc.balance || 0) - mv.amount);
                    /* Si es un traspaso vinculado entre dos cuentas, revertir también el asiento gemelo */
                    if (mv.link && mv.link.kind === 'transfer' && mv.link.id) {
                        const peerMv = data.movements.find(x => x.id !== mv.id && x.link && x.link.kind === 'transfer' && x.link.id === mv.link.id);
                        if (peerMv) {
                            const peerAcc = getAccounts().find(a => a.id === peerMv.accountId);
                            if (peerAcc) peerAcc.balance = round2(Number(peerAcc.balance || 0) - peerMv.amount);
                            data.movements = data.movements.filter(x => x.id !== peerMv.id);
                        }
                    }
                    /* Si estaba vinculado a un apunte de deuda, sincronizar la ficha */
                    if (mv.link && mv.link.kind === 'debt' && mv.link.id && mv.link.entryId) {
                        const linkedDebt = data.debts.find(d => d.id === mv.link.id);
                        if (linkedDebt && Array.isArray(linkedDebt.entries)) {
                            linkedDebt.entries = linkedDebt.entries.filter(e => e.id !== mv.link.entryId);
                            recalcDebtTotals(linkedDebt);
                        }
                    }
                    data.movements = data.movements.filter(x => x.id !== mv.id);
                    App.saveData();
                    saveData();
                    closeModal();
                    renderAll();
                });
            };
        }

        body.parentElement.querySelector('#dv2MSave').onclick = () => {
            const date = body.querySelector('#dv2MDate').value || todayISO();
            const rawConcept = body.querySelector('#dv2MConcept').value.trim();

            /* MODO 1: Ajuste de saldo */
            if (currentMode === 'adjustment') {
                const accountId = accSelect.value;
                const acc = accounts.find(a => a.id === accountId);
                if (!acc) { toast('Selecciona una cuenta', 'error'); return; }
                const realBal = round2(parseFloat(realBalInput.value));
                if (isNaN(realBal)) { toast('Introduce el saldo real actual del banco', 'error'); return; }

                if (mv) {
                    const oldAcc = accounts.find(a => a.id === mv.accountId);
                    if (oldAcc) oldAcc.balance = round2(Number(oldAcc.balance || 0) - mv.amount);
                }

                const baseBalance = round2(Number(acc.balance || 0));
                const diff = round2(realBal - baseBalance);
                if (Math.abs(diff) < 0.005 && !mv) {
                    toast('El saldo real coincide con el registrado (sin diferencia)', 'info');
                    closeModal();
                    return;
                }

                const concept = rawConcept || `Ajuste de saldo (${acc.name})`;
                acc.balance = realBal;

                if (mv) {
                    Object.assign(mv, {
                        concept,
                        amount: diff,
                        date,
                        type: 'adjustment',
                        accountId: acc.id,
                        module: 'Cuentas',
                        category: 'Ajuste de saldo',
                        link: { kind: 'adjustment', id: mv.id }
                    });
                } else {
                    const mvId = uid('mv');
                    data.movements.unshift({
                        id: mvId,
                        concept,
                        amount: diff,
                        date,
                        type: 'adjustment',
                        accountId: acc.id,
                        module: 'Cuentas',
                        category: 'Ajuste de saldo',
                        link: { kind: 'adjustment', id: mvId }
                    });
                }
                App.saveData();
                saveData('account-adjusted');
                closeModal();
                renderAll();
                toast(`Saldo de ${acc.name} ajustado (${diff >= 0 ? '+' : '−'}${fmtMoney(Math.abs(diff))})`);
                return;
            }

            /* MODO 4: Traspaso entre cuentas */
            if (currentMode === 'transfer') {
                const fromAccId = body.querySelector('#dv2MFromAcc').value;
                const toAccId = body.querySelector('#dv2MToAcc').value;
                const rawAmount = round2(parseFloat(body.querySelector('#dv2MAmt').value));
                if (!fromAccId || !toAccId || fromAccId === toAccId) {
                    toast('Selecciona cuentas origen y destino distintas', 'error');
                    return;
                }
                if (isNaN(rawAmount) || rawAmount <= 0) {
                    toast('Introduce un importe válido', 'error');
                    return;
                }
                const fromAcc = accounts.find(a => a.id === fromAccId);
                const toAcc = accounts.find(a => a.id === toAccId);
                if (!fromAcc || !toAcc) { toast('Cuentas no válidas', 'error'); return; }

                if (mv) {
                    const oldAcc = accounts.find(a => a.id === mv.accountId);
                    if (oldAcc) oldAcc.balance = round2(Number(oldAcc.balance || 0) - mv.amount);
                    if (mv.link && mv.link.kind === 'transfer' && mv.link.id) {
                        const peerMv = data.movements.find(x => x.id !== mv.id && x.link && x.link.kind === 'transfer' && x.link.id === mv.link.id);
                        if (peerMv) {
                            const peerAcc = accounts.find(a => a.id === peerMv.accountId);
                            if (peerAcc) peerAcc.balance = round2(Number(peerAcc.balance || 0) - peerMv.amount);
                            data.movements = data.movements.filter(x => x.id !== peerMv.id);
                        }
                    }
                    data.movements = data.movements.filter(x => x.id !== mv.id);
                }

                const concept = rawConcept || `Traspaso: ${fromAcc.name} → ${toAcc.name}`;
                const transferId = uid('tr');

                fromAcc.balance = round2(Number(fromAcc.balance || 0) - rawAmount);
                toAcc.balance = round2(Number(toAcc.balance || 0) + rawAmount);

                data.movements.unshift({
                    id: uid('mv'),
                    concept,
                    amount: rawAmount,
                    type: 'transfer-in',
                    date,
                    accountId: toAcc.id,
                    module: 'Cuentas',
                    category: 'Traspaso',
                    link: { kind: 'transfer', id: transferId, peerAccountId: fromAcc.id }
                });
                data.movements.unshift({
                    id: uid('mv'),
                    concept,
                    amount: -rawAmount,
                    type: 'transfer-out',
                    date,
                    accountId: fromAcc.id,
                    module: 'Cuentas',
                    category: 'Traspaso',
                    link: { kind: 'transfer', id: transferId, peerAccountId: toAcc.id }
                });

                App.saveData();
                saveData('account-transfer');
                closeModal();
                renderAll();
                toast(`Traspaso de ${fmtMoney(rawAmount)} registrado`);
                return;
            }

            /* MODOS 2 y 3: Ingreso ('in') o Gasto ('out') */
            const concept = rawConcept;
            const rawAmount = round2(parseFloat(body.querySelector('#dv2MAmt').value));
            const type = currentMode;
            const accountId = accSelect.value;
            const currency = body.querySelector('#dv2MCur').value;
            if (!concept || isNaN(rawAmount) || rawAmount <= 0) { toast('Datos incompletos', 'error'); return; }
            const eurAmount = currency === 'USD' ? round2(rawAmount / eurUsdRate) : rawAmount;
            const amount = type === 'in' ? eurAmount : -eurAmount;

            if (mv) {
                const oldAcc = getAccounts().find(a => a.id === mv.accountId);
                if (oldAcc) oldAcc.balance = round2(Number(oldAcc.balance || 0) - mv.amount);
                Object.assign(mv, {
                    concept, amount, date,
                    type, accountId, currency,
                    module: mv.module || 'Cuentas'
                });
                if (currency === 'USD') mv.eurEquivalent = eurAmount;
                else delete mv.eurEquivalent;
            } else {
                const newMv = {
                    id: uid('mv'), concept, amount, type,
                    date, accountId,
                    module: 'Cuentas',
                    currency
                };
                if (currency === 'USD') newMv.eurEquivalent = eurAmount;
                data.movements.unshift(newMv);
            }

            const newAcc = getAccounts().find(a => a.id === accountId);
            if (newAcc && ['in', 'out'].includes(type)) {
                newAcc.balance = round2(Number(newAcc.balance || 0) + amount);
            }
            App.saveData();
            saveData('account-movement');
            closeModal();
            renderAll();
            toast('Movimiento guardado');
        };
    }

    /* Modales de confirmación no bloqueantes (sin window.confirm) */
    function confirmDelete(message, onYes) {
        const body = openModal(
            '<span class="dv2-badge" style="background:#ef4444">⚠️</span> Confirmar',
            '#ef4444',
            `<div style="font-size:13px">${escapeHtml(message)}</div>`,
            `<button class="btn btn-secondary" id="dv2ConfNo">Cancelar</button><button class="btn" id="dv2ConfYes" style="background:var(--danger);color:#fff;border-color:var(--danger)"><i class="fas fa-trash"></i> Eliminar</button>`
        );
        body.parentElement.querySelector('#dv2ConfNo').onclick = closeModal;
        body.parentElement.querySelector('#dv2ConfYes').onclick = () => { closeModal(); onYes(); };
    }

    function confirmSubAction(message, actionLabel, accentColor, onYes) {
        const body = openSubModal(
            `<span class="dv2-badge" style="background:${accentColor}">⚠️</span> Confirmar`,
            `<div style="font-size:13px">${escapeHtml(message)}</div>`,
            `<button class="btn btn-secondary" id="dv2SubConfNo">Cancelar</button><button class="btn" id="dv2SubConfYes" style="background:${accentColor};color:#fff;border-color:${accentColor}">${escapeHtml(actionLabel)}</button>`
        );
        body.parentElement.querySelector('#dv2SubConfNo').onclick = closeSubModal;
        body.parentElement.querySelector('#dv2SubConfYes').onclick = () => { closeSubModal(); onYes(); };
    }

    function toast(msg, type = 'success') {
        if (window.App && App.showToast) App.showToast(msg, type);
    }

    /* =========================================================
       LISTENER DE CAMBIOS ENTRE MÓDULOS (Fase 1)
       ========================================================= */
    let _dineroBound = false;
    let _lastHandledEvent = null;
    function bindModuleChange() {
        if (_dineroBound) return;
        const handler = (e) => {
            if (!e || e === _lastHandledEvent) return;
            _lastHandledEvent = e;
            const src = e.detail && e.detail.source;
            if (!src || src === 'mi-dinero') return;
            if (e.detail && e.detail.reloadFromStorage) {
                data = loadData();
            }
            if (containerEl && containerEl.isConnected) {
                try { renderAll(); } catch (err) {}
            }
        };
        document.addEventListener('app:module-changed', handler);
        window.addEventListener('app:module-changed', handler);
        _dineroBound = true;
    }

    /* =========================================================
       API PÚBLICA
       ========================================================= */
    function init() {
        loadFxRate();
        bindModuleChange();
        try { checkAndResetWalletsForNewMonth(); } catch (e) { console.warn('[DineroApp] init close:', e); }
    }

    function onThemeChange() {}

    function getTripFundGoal() {
        return data.goals.find(g => g.id === 'g-trip-fund' || /fondo viajes/i.test(String(g.name || '')));
    }

    function syncTripGoal(payload) {
        if (!payload || !payload.tripId) return null;
        let g = data.goals.find(x => x.tripId === payload.tripId);
        if (!g) {
            g = {
                id: uid('g'), tripId: payload.tripId,
                emoji: '✈️', name: payload.name || 'Viaje',
                target: payload.target || null, saved: 0,
                frequency: 'none', contribution: 0, nextDate: '',
                contributions: [],
                includeInBudget: false, budgetAmount: 0, versions: {}, subcategories: [], plannedSplits: []
            };
            data.goals.push(g);
        } else {
            if (payload.name) g.name = payload.name;
            if (payload.target != null) g.target = payload.target;
        }
        saveData();
        return g;
    }

    function syncTripCommitments(tripId, pendings) {
        if (!tripId) return;
        data.commitments = data.commitments.filter(c => c.tripId !== tripId);
        (pendings || []).forEach(p => {
            data.commitments.push({
                id: p.id || uid('cm'), name: p.name, amount: Number(p.amount) || 0,
                dueDate: p.dueDate, accountId: p.accountId || null, executed: false,
                note: p.note || '', tripId, itemId: p.itemId || null
            });
        });
        saveData();
    }

    function distributeExtraIncome(payload) {
        const { amount, savingsPct = 0, tripsPct = 0, date = todayISO(), concept = 'Reparto de extra', accountId } = payload || {};
        const total = round2(Number(amount) || 0);
        if (total <= 0) return null;
        const accId = accountId || (getAccounts()[0] || {}).id;
        const mv = registerMovement({
            date, concept, amount: total, type: 'in', accountId: accId,
            module: 'Ingresos', category: concept,
            link: { kind: 'income', id: 'extra-' + uid('x') }
        });

        const savingsAmt = round2(total * savingsPct / 100);
        if (savingsAmt > 0) {
            const savingsAcc = getAccounts().find(a => a.id === 'acc-tr') || getAccounts().find(a => a.type === 'inversion');
            if (savingsAcc && accId) {
                const trId = uid('tr');
                registerMovement({
                    date, concept: `${concept} → Ahorro`, amount: -savingsAmt,
                    type: 'transfer-out', accountId: accId, module: 'Ingresos', category: 'Ahorro',
                    link: { kind: 'transfer', id: trId, peerAccountId: savingsAcc.id }
                });
                registerMovement({
                    date, concept: `${concept} → Ahorro`, amount: savingsAmt,
                    type: 'transfer-in', accountId: savingsAcc.id, module: 'Ingresos', category: 'Ahorro',
                    link: { kind: 'transfer', id: trId, peerAccountId: accId }
                });
            }
        }

        const tripsAmt = round2(total * tripsPct / 100);
        if (tripsAmt > 0) {
            const g = getTripFundGoal();
            if (g) {
                g.contributions = g.contributions || [];
                g.contributions.push({ id: uid('sc'), date, amount: tripsAmt, note: `${concept} → Viajes` });
                g.saved = round2(g.contributions.reduce((s, c) => s + c.amount, 0));
            }
        }
        saveData();
        return { income: mv, savings: savingsAmt, trips: tripsAmt, personal: round2(total - savingsAmt - tripsAmt) };
    }

    /* Fase 3 & Checklist: Registro idempotente de nóminas e ingresos personales */
    function registerIncomeMovement(payload) {
        const p = payload || {};
        const amt = round2(Math.abs(Number(p.amount) || 0));
        if (!amt) return null;
        const link = p.link || null;

        if (link) {
            if (link.dedupeKey) {
                const exists = data.movements.find(m => m.link && m.link.dedupeKey === link.dedupeKey);
                if (exists) return exists;
            }
            if (link.id) {
                const exists = data.movements.find(m =>
                    m.link && m.link.id === link.id && (!link.kind || m.link.kind === link.kind)
                );
                if (exists) return exists;
            }
        }

        const accId = p.accountId || (getAccounts()[0] || {}).id || null;
        const date = p.date || todayISO();
        const concept = p.concept || 'Ingreso';
        const effectiveLink = link || { kind: 'income', id: uid('inc') };

        const mv = {
            id: uid('mv'),
            date,
            concept,
            amount: amt,
            type: 'in',
            accountId: accId,
            module: p.module || 'Ingresos',
            category: p.category || 'Nóminas y Extras',
            subcategory: p.subcategory || '',
            link: effectiveLink
        };
        data.movements.unshift(mv);

        const acc = getAccounts().find(a => a.id === accId);
        if (acc) {
            acc.balance = round2(Number(acc.balance || 0) + amt);
        }

        /* Abono opcional a Wallets / Mini-Wallets asociado al ingreso (idempotente) */
        const allocations = Array.isArray(p.walletAllocations)
            ? p.walletAllocations
            : (p.walletId ? [{ walletId: p.walletId, amount: amt, subcategory: p.subcategory || '', concept }] : []);

        allocations.forEach(alloc => {
            const w = data.wallets.find(x => x.id === alloc.walletId);
            const allocAmt = round2(Math.abs(Number(alloc.amount) || 0));
            if (!w || !allocAmt) return;
            const wmId = uid('wm');
            w.movements.push({
                id: wmId,
                date,
                concept: alloc.concept || concept,
                amount: allocAmt,
                type: 'in',
                subcategory: alloc.subcategory || ''
            });
        });

        App.saveData();
        saveData('income-movement-registered');
        renderAll();
        return mv;
    }

    function registerExternalIncome(payload) {
        return registerIncomeMovement({
            ...payload,
            module: (payload && payload.module) || 'Ingresos'
        });
    }

    function registerExternalExpense(payload) {
        const amt = Math.abs(Number(payload.amount) || 0);
        if (!amt) return null;
        const link = payload.link || null;
        if (link && link.kind && link.id) {
            const exists = data.movements.find(m => m.link && m.link.kind === link.kind && m.link.id === link.id);
            if (exists) return exists;
        }
        const accId = payload.accountId || (getAccounts()[0] || {}).id;
        const mv = {
            id: uid('mv'), date: payload.date || todayISO(),
            concept: payload.concept || 'Gasto', amount: -amt, type: 'out',
            accountId: accId, module: payload.module || 'Presupuesto',
            category: payload.category || '', subcategory: payload.subcategory || '', link
        };
        data.movements.unshift(mv);
        const acc = getAccounts().find(a => a.id === accId);
        if (acc) acc.balance = round2(Number(acc.balance || 0) - amt);
        App.saveData();
        saveData();
        renderAll();
        return mv;
    }

    function getTripSavings() {
        const g = getTripFundGoal();
        return g ? {
            goalTotal: g.target,
            saved: g.saved,
            contributions: (g.contributions || []).map(c => ({
                id: c.id, date: c.date, amount: c.amount, payer: c.payer || '', note: c.note || ''
            }))
        } : { goalTotal: 0, saved: 0, contributions: [] };
    }

    function addTripSavingsContribution({ amount, date, payer, note }) {
        const g = getTripFundGoal();
        if (!g) return null;
        const amt = Number(amount) || 0;
        if (amt <= 0) return null;
        g.contributions = g.contributions || [];
        g.contributions.push({
            id: uid('sc'), date: date || todayISO(), amount: amt,
            payer: payer || '', note: note || 'Aportación'
        });
        g.saved = round2(g.contributions.reduce((s, c) => s + c.amount, 0));
        saveData();
        renderAll();
        return g;
    }

    return {
        render, init, onThemeChange,
        getDefaultDineroData,
        reloadFromStorage: () => {
            data = loadData();
            try { checkAndResetWalletsForNewMonth(); } catch (e) {}
        },

        /* Fase 1 */
        getLoans: () => data.loans.filter(l => l.status !== 'archived'),
        payLoanInstallment,
        getTripSavings,
        addTripSavingsContribution,

        /* Fase 2 · API */
        getState: () => clone(data),

        /* Fase 5 · Integración con Presupuesto Común (incluye Mini-Wallets) */
        getBudgetItems: () => {
            const items = [];
            const mk = currentMonthKey();
            const accIndex = buildAccountIndex();

            data.debts.filter(d => d.includeInBudget === true && d.returned < d.total).forEach(d => {
                const acc = resolveAccount(d, accIndex);
                const monthBudget = getDebtMonthBudget(d, mk);
                if (monthBudget <= 0) return;
                items.push({
                    id: d.id, type: 'debt', name: d.name, icon: d.emoji,
                    budgetAmount: monthBudget,
                    spentAmount: round2((d.history || []).filter(h => String(h.date).startsWith(mk)).reduce((s, h) => s + Number(h.amount || 0), 0)),
                    accountId: acc ? acc.id : d.accountId,
                    includeInBudget: true
                });
            });

            data.wallets.filter(w => w.includeInBudget === true).forEach(w => {
                const acc = resolveAccount(w, accIndex);
                const subs = (w.subcategories || []).map(sub => {
                    const subAcc = resolveSubAccount(w, sub, accIndex);
                    return {
                        id: sub.id,
                        name: sub.name,
                        icon: sub.icon || '·',
                        budgetAmount: subWalletBudget(sub, mk),
                        spentAmount: subWalletSpent(w, sub, mk),
                        balance: subWalletBalance(w, sub),
                        accountId: subAcc ? subAcc.id : null,
                        accountName: subAcc ? subAcc.name : '',
                        includeInBudget: sub.includeInBudget !== false
                    };
                });
                const totalBudget = subs.length > 0
                    ? round2(subs.reduce((s, sc) => s + sc.budgetAmount, 0))
                    : getEffectiveAmount(w, mk);
                const totalSpent = subs.length > 0
                    ? round2(subs.reduce((s, sc) => s + sc.spentAmount, 0))
                    : walletSpentThisMonth(w, mk);
                items.push({
                    id: w.id, type: 'wallet', name: w.name, icon: w.emoji,
                    budgetAmount: totalBudget,
                    spentAmount: totalSpent,
                    balance: walletBalance(w),
                    accountId: acc ? acc.id : w.accountId,
                    accountName: acc ? acc.name : (w.accountName || ''),
                    subcategories: subs,
                    includeInBudget: true
                });
            });

            data.loans.filter(l => l.includeInBudget === true && l.paidCount < l.installments).forEach(l => {
                const acc = resolveAccount(l, accIndex);
                items.push({
                    id: l.id, type: 'loan', name: l.name, icon: l.emoji,
                    budgetAmount: getEffectiveAmount(l, mk) || Number(l.installmentAmount || 0),
                    spentAmount: round2((l.payments || []).filter(p => String(p.date).startsWith(mk)).reduce((s, p) => s + Number(p.amount || 0), 0)),
                    accountId: acc ? acc.id : null,
                    accountName: acc ? acc.name : l.accountName,
                    includeInBudget: true
                });
            });

            data.goals.filter(g => g.includeInBudget === true && (g.target == null || g.target === 0 || g.saved < g.target)).forEach(g => {
                const acc = resolveAccount(g, accIndex);
                items.push({
                    id: g.id, type: 'goal', name: g.name, icon: g.emoji,
                    budgetAmount: getEffectiveAmount(g, mk) || Number(g.contribution || 0),
                    spentAmount: round2((g.contributions || []).filter(c => String(c.date).startsWith(mk)).reduce((s, c) => s + Number(c.amount || 0), 0)),
                    accountId: acc ? acc.id : (g.accountId || null),
                    includeInBudget: true
                });
            });

            data.recurring.filter(r => r.active && r.includeInBudget === true).forEach(r => {
                const acc = resolveAccount(r, accIndex);
                items.push({
                    id: r.id, type: 'recurring', name: r.name, icon: r.emoji,
                    budgetAmount: getEffectiveAmount(r, mk) || Number(r.amount || 0),
                    spentAmount: round2((r.history || []).filter(h => String(h.date).startsWith(mk)).reduce((s, h) => s + Number(h.amount || 0), 0)),
                    accountId: acc ? acc.id : (r.accountId || null),
                    accountName: acc ? acc.name : r.accountName,
                    includeInBudget: true
                });
            });

            return items;
        },

        /* Fase 2 & Checklist: Edición de presupuesto en Wallets padre o Mini-Wallets */
        updateBudgetItemAmount: (id, type, amount, period) => {
            const amt = round2(Math.abs(Number(amount) || 0));
            const collectionMap = {
                debt: data.debts,
                loan: data.loans,
                wallet: data.wallets,
                goal: data.goals,
                recurring: data.recurring
            };
            const collectionsToSearch = collectionMap[type]
                ? [collectionMap[type]]
                : [data.wallets, data.debts, data.loans, data.goals, data.recurring];

            let target = null;
            let parent = null;

            for (const list of collectionsToSearch) {
                const direct = list.find(x => x.id === id);
                if (direct) {
                    target = direct;
                    break;
                }
                for (const candidate of list) {
                    const sub = (candidate.subcategories || []).find(s => s.id === id);
                    if (sub) {
                        target = sub;
                        parent = candidate;
                        break;
                    }
                }
                if (target) break;
            }
            if (!target) return;

            const mk = period || currentMonthKey();
            setVersionBudget(target, mk, amt);
            if (parent) {
                recalcParentBudget(parent, mk);
            }
            saveData('budget-item-updated');
            renderAll();
        },

        /* Fase 3 & Checklist: Pago / tick de presupuesto trazable */
        payBudgetItem: (id, type, amount, subcategory, date) => {
            const amt = round2(Math.abs(Number(amount) || 0));
            const actionDate = date || todayISO();
            const collectionMap = {
                debt: data.debts,
                loan: data.loans,
                wallet: data.wallets,
                goal: data.goals,
                recurring: data.recurring
            };
            const list = collectionMap[type] || [];
            let targetItem = list.find(x => x.id === id);
            let subObj = null;
            let resolvedSubcat = subcategory || '';

            /* Si se recibe el ID de una subcategoría desde Presupuesto Común, resolver su padre */
            if (!targetItem) {
                for (const candidate of list) {
                    const sub = (candidate.subcategories || []).find(s => s.id === id);
                    if (sub) {
                        targetItem = candidate;
                        subObj = sub;
                        resolvedSubcat = sub.name || resolvedSubcat;
                        break;
                    }
                }
            } else if (resolvedSubcat && Array.isArray(targetItem.subcategories)) {
                subObj = targetItem.subcategories.find(s =>
                    s.id === resolvedSubcat || String(s.name || '').trim().toLowerCase() === String(resolvedSubcat).trim().toLowerCase()
                ) || null;
                if (subObj) resolvedSubcat = subObj.name;
            }
            if (!targetItem) return;
            const targetId = targetItem.id;

            if (type === 'debt') {
                const d = targetItem;
                ensureDebtEntries(d);
                const entryId = uid('de');
                const acc = resolveAccount(d);
                const conceptLabel = resolvedSubcat
                    ? `Pago desde Presupuesto (${resolvedSubcat})`
                    : 'Pago desde Presupuesto';
                let movementId = null;

                if (acc) {
                    const mv = registerMovement({
                        date: actionDate,
                        concept: `${d.kind === 'pay' ? 'Pago deuda' : 'Cobro deuda'}: ${d.name}${resolvedSubcat ? ' · ' + resolvedSubcat : ''}`,
                        amount: d.kind === 'pay' ? -amt : amt,
                        type: d.kind === 'pay' ? 'out' : 'in',
                        accountId: acc.id,
                        module: 'Deudas',
                        category: d.name,
                        subcategory: resolvedSubcat,
                        link: { kind: 'debt', id: d.id, entryId }
                    });
                    if (mv) movementId = mv.id;
                }

                d.entries.push({
                    id: entryId,
                    entryType: 'payment',
                    date: actionDate,
                    concept: conceptLabel,
                    amount: amt,
                    accountId: acc ? acc.id : '',
                    affectsAccount: !!acc,
                    movementId
                });
                recalcDebtTotals(d);
            } else if (type === 'loan') {
                payLoanInstallment(targetId);
                return;
            } else if (type === 'wallet') {
                const w = targetItem;
                const wmId = uid('wm');
                w.movements.push({
                    id: wmId, date: actionDate,
                    concept: resolvedSubcat ? `Aportación (${resolvedSubcat})` : 'Aportación desde Presupuesto',
                    amount: amt, type: 'in', subcategory: resolvedSubcat
                });
                const acc = subObj ? resolveSubAccount(w, subObj) : resolveAccount(w);
                if (acc) {
                    registerMovement({
                        date: actionDate, concept: `Monedero: ${w.name}${resolvedSubcat ? ' · ' + resolvedSubcat : ''}`,
                        amount: -amt, type: 'out', accountId: acc.id,
                        module: 'Wallets', category: w.name, subcategory: resolvedSubcat,
                        link: { kind: 'wallet', id: w.id, wmId }
                    });
                }
            } else if (type === 'goal') {
                const g = targetItem;
                g.saved = round2(g.saved + amt);
                g.contributions = g.contributions || [];
                g.contributions.push({ id: uid('gc'), date: actionDate, amount: amt, note: resolvedSubcat });
                const acc = resolveAccount(g);
                if (acc) {
                    registerMovement({
                        date: actionDate, concept: `Objetivo: ${g.name}${resolvedSubcat ? ' · ' + resolvedSubcat : ''}`,
                        amount: -amt, type: 'out', accountId: acc.id,
                        module: 'Objetivos', category: g.name, subcategory: resolvedSubcat,
                        link: { kind: 'goal', id: g.id }
                    });
                }
            } else if (type === 'recurring') {
                const r = targetItem;
                if (r && r.active) {
                    r.history = r.history || [];
                    r.history.push({ id: uid('rh'), date: actionDate, amount: amt, note: resolvedSubcat ? `Pago (${resolvedSubcat})` : 'Pago desde Presupuesto' });
                    const acc = resolveAccount(r);
                    if (acc) {
                        registerMovement({
                            date: actionDate, concept: `${r.name}${resolvedSubcat ? ' · ' + resolvedSubcat : ''}`,
                            amount: -amt, type: 'out', accountId: acc.id,
                            module: 'Recurrentes', category: r.name, subcategory: resolvedSubcat,
                            link: { kind: 'recurring', id: r.id }
                        });
                    }
                    if (r.nextDate) {
                        const stepDays = r.period === 'weekly' ? 7
                            : r.period === 'quarterly' ? 91
                            : r.period === 'semiannual' ? 182
                            : r.period === 'annual' ? 365 : 30;
                        let nd = r.nextDate;
                        while (nd <= actionDate) nd = addDays(nd, stepDays);
                        r.nextDate = nd;
                    }
                }
            }
            App.saveData();
            saveData('budget-item-paid');
            renderAll();
        },

        registerIncomeMovement,
        registerExternalIncome,
        registerExternalExpense,
        getTripCommitments: () => data.commitments.filter(c => c.tripId && !c.executed),
        syncTripGoal,
        syncTripCommitments,
        distributeExtraIncome,

        getSavings: () => {
            const byGoal = {};
            data.goals.forEach(g => { byGoal[g.name] = g.saved; });
            return { total: round2(data.goals.reduce((s, g) => s + g.saved, 0)), byGoal };
        },
        getRealBalance: realBalance,
        getAvailable: () => ({
            now: availableNow(viewFilters.accountId),
            global: availableGlobal(viewFilters.accountId),
            horizon: data.settings.horizonDays
        }),
        resetDemo: () => {
            data = getDefaultDineroData();
            saveData();
            renderAll();
        },

        /* Modales públicos para Presupuesto */
        openAccountEditor,
        openMovementModal,
        openWalletModal,
        openWalletDetailModal,
        openDebtModal,
        openDebtDetailModal,
        openLoanModal,
        openLoanDetailModal,
        openGoalModal,
        openGoalDetailModal,
        openRecurringModal,
        openRecurringDetailModal,

        /* Fase 2 & Fase 3: Registro trazable de movimientos en Wallets / Mini-Wallets y Cuadre Groceries */
        addWalletMovement: (walletId, amount, type, concept, date, subcategory) => {
            const w = data.wallets.find(x => x.id === walletId);
            if (!w) return;
            const rawAmt = round2(Number(amount) || 0);
            const absAmt = Math.abs(rawAmt);
            if (!absAmt) return;

            const subs = w.subcategories || [];
            const subObj = subcategory
                ? subs.find(s => s.id === subcategory || String(s.name || '').trim().toLowerCase() === String(subcategory).trim().toLowerCase())
                : null;
            const resolvedSubName = subObj ? subObj.name : (subcategory || '');
            const subAcc = subObj ? resolveSubAccount(w, subObj) : resolveAccount(w);
            const effectiveAccId = subAcc ? subAcc.id : w.accountId;

            const wmType = type === 'adjustment'
                ? (rawAmt >= 0 ? 'in' : 'out')
                : (type === 'in' ? 'in' : 'out');
            const signedAmt = type === 'adjustment'
                ? rawAmt
                : (wmType === 'out' ? -absAmt : absAmt);

            const wmId = uid('wm');
            const wm = {
                id: wmId,
                date: date || todayISO(),
                concept: concept || 'Movimiento',
                amount: absAmt,
                type: wmType,
                subcategory: resolvedSubName
            };
            w.movements.push(wm);

            const formattedConcept = (!concept || /ajuste\s+groceries/i.test(concept))
                ? (concept || `Ajuste ${w.name}`)
                : (concept.startsWith(w.name) ? concept : `${w.name}${resolvedSubName ? ' · ' + resolvedSubName : ''}: ${concept}`);

            const mv = {
                id: uid('mv'),
                date: date || todayISO(),
                concept: formattedConcept,
                amount: signedAmt,
                type: type === 'adjustment' ? 'adjustment' : wmType,
                accountId: effectiveAccId,
                module: 'Wallets',
                category: w.name,
                subcategory: resolvedSubName,
                link: { kind: 'wallet', id: w.id, wmId }
            };
            data.movements.unshift(mv);
            saveData('wallet-movement-added');
            renderAll();
        }
    };
})();

if (window.App) {
    App.registerSection('mi-dinero', DineroApp);
    App.registerModule('mi-dinero', DineroApp);
    App.getDineroData = () => DineroApp.getState();
    App.getBudgetItems = () => window.DineroApp.getBudgetItems();
    App.updateBudgetItemAmount = (id, type, amt, period) => window.DineroApp.updateBudgetItemAmount(id, type, amt, period);
    App.payBudgetItem = (id, type, amt, subcategory, date) => window.DineroApp.payBudgetItem(id, type, amt, subcategory, date);
    App.addWalletMovement = (walletId, amount, type, concept, date, subcategory) => window.DineroApp.addWalletMovement(walletId, amount, type, concept, date, subcategory);
    App.registerIncomeMovement = (payload) => window.DineroApp.registerIncomeMovement(payload);
}
window.DineroApp = DineroApp;