/* =============================================================================
   PRESUPUESTO.JS · v4.2 — Módulo de Presupuesto Común
   - Sincronización bidireccional en tiempo real con Mi Dinero (DineroApp v4.2)
   - Soporte completo para partidas vinculadas (Wallets, Debts, Loans, Goals,
     Recurring), subcategorías, versiones mensuales y troceos (plannedSplits)
   - Gestión de Ingresos previstos/cobrados, Partidas propias y Gastos del mes
   - Actualización automática de compromisos pendientes en App.data.expenses
   ============================================================================= */
const PresupuestoApp = (function () {
    'use strict';

    /* =========================================================
       FORMATEADORES CACHEADOS
       ========================================================= */
    const FMT_EUR = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
    const FMT_DATE = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
    const MONTH_NAMES = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    const MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    /* =========================================================
       UTILIDADES DE FECHA, FORMATO Y HELPERS
       ========================================================= */
    function toISO(d) {
        const p = x => String(x).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }

    function todayISO() {
        return toISO(new Date());
    }

    function currentMonthKey() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    function shiftMonthKey(mk, delta) {
        const [y, m] = String(mk || currentMonthKey()).split('-').map(Number);
        const d = new Date(y, (m - 1) + delta, 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    function fmtMonthLong(mk) {
        if (!mk) return '';
        const [y, m] = String(mk).split('-').map(Number);
        if (!y || !m) return mk;
        return `${MONTH_NAMES[m - 1] || m} ${y}`;
    }

    function fmtMonthShort(mk) {
        if (!mk) return '';
        const [y, m] = String(mk).split('-').map(Number);
        if (!y || !m) return mk;
        return `${MONTH_SHORT[m - 1] || m} ${y}`;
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

    function round2(n) {
        return Math.round((Number(n) || 0) * 100) / 100;
    }

    function uid(prefix) {
        return `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`;
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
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

    const clone = o => JSON.parse(JSON.stringify(o));

    /* =========================================================
       ESTADO Y PERSISTENCIA DEL MÓDULO
       ========================================================= */
    const STORAGE_KEY = 'finanzas_presupuesto_v2';

    const DEFAULT_STATE = {
        version: 2,
        categories: [], // Partidas propias del presupuesto: { id, emoji, name, color, accountId, budgetAmount, versions, subcategories }
        incomes: [],    // Ingresos del presupuesto: { id, concept, amount, date, month, accountId, status: 'previsto'|'cobrado', category, note }
        expenses: []    // Gastos del presupuesto: { id, concept, amount, date, month, accountId, targetKind: 'custom'|'wallet'|'none', targetId, subcategory, status: 'previsto'|'pendiente'|'pagado', note }
    };

    function loadData() {
        const parsed = (window.App && typeof App.loadStored === 'function')
            ? (App.loadStored(STORAGE_KEY, DEFAULT_STATE) || {})
            : clone(DEFAULT_STATE);

        if (!parsed.version) parsed.version = 2;
        if (!Array.isArray(parsed.categories)) parsed.categories = [];
        if (!Array.isArray(parsed.incomes)) parsed.incomes = [];
        if (!Array.isArray(parsed.expenses)) parsed.expenses = [];

        /* Normalizar versiones y subcategorías en categorías propias */
        parsed.categories.forEach(cat => {
            if (!cat.versions || typeof cat.versions !== 'object') cat.versions = {};
            if (!Array.isArray(cat.subcategories)) cat.subcategories = [];
            if (typeof cat.budgetAmount !== 'number') cat.budgetAmount = 0;
            cat.subcategories.forEach(sub => {
                if (!sub.versions || typeof sub.versions !== 'object') sub.versions = {};
                if (typeof sub.budgetAmount !== 'number') sub.budgetAmount = 0;
            });
        });

        /* Hidratar desde App.data.expenses si existen gastos externos previos no importados */
        if (window.App && App.data && Array.isArray(App.data.expenses) && parsed.expenses.length === 0) {
            App.data.expenses.forEach(e => {
                if (e && e.id) {
                    parsed.expenses.push({
                        id: e.id,
                        concept: e.concept || 'Gasto',
                        amount: round2(Number(e.amount) || 0),
                        date: e.date || todayISO(),
                        month: String(e.date || todayISO()).slice(0, 7),
                        accountId: e.accountId || null,
                        targetKind: e.targetKind || 'none',
                        targetId: e.targetId || '',
                        subcategory: e.subcategory || '',
                        status: e.status || 'pendiente',
                        note: e.note || ''
                    });
                }
            });
        }

        return parsed;
    }

    let data = loadData();
    let containerEl = null;
    let _notifyingExternal = false;

    /* Sincroniza los gastos previstos/pendientes con App.data.expenses para que DineroApp
       los considere en Disponible Ahora y Disponible Global */
    function syncAppExpenses() {
        if (!window.App) return;
        if (!App.data) App.data = {};
        App.data.expenses = data.expenses.map(e => ({
            id: e.id,
            concept: e.concept,
            amount: round2(Number(e.amount) || 0),
            date: e.date,
            status: e.status,
            accountId: e.accountId || null,
            targetKind: e.targetKind || 'none',
            targetId: e.targetId || '',
            subcategory: e.subcategory || '',
            note: e.note || ''
        }));
        if (typeof App.saveData === 'function') {
            App.saveData();
        }
    }

    function notifyExternalChange(reason) {
        if (_notifyingExternal) return;
        if (window.App && typeof App.notifyModuleChange === 'function') {
            _notifyingExternal = true;
            try {
                App.notifyModuleChange('presupuesto', { reason: reason || 'updated' });
            } finally {
                _notifyingExternal = false;
            }
        }
    }

    function saveData(reason) {
        syncAppExpenses();
        if (window.App && typeof App.saveStored === 'function') {
            App.saveStored(STORAGE_KEY, data);
        }
        notifyExternalChange(reason);
    }

    /* =========================================================
       FILTROS Y ESTADO DE INTERFAZ
       ========================================================= */
    const viewState = {
        month: currentMonthKey(),
        accountId: 'all',
        sourceFilter: 'all',    // 'all' | 'dinero' | 'custom'
        statusFilter: 'all',    // 'all' | 'pending' | 'done'
        expenseStatus: 'all',   // 'all' | 'pending' | 'pagado'
        searchQuery: '',
        expandedIds: new Set()
    };

    const SECTION_COLORS = {
        summary: '#2563eb',
        incomes: '#10b981',
        linked: '#8b5cf6',
        custom: '#0ea5e9',
        expenses: '#f59e0b'
    };

    /* =========================================================
       ACCESO A CUENTAS Y DATOS DE MI DINERO (DineroApp)
       ========================================================= */
    function getAccounts() {
        if (!window.App) return [];
        if (!App.data) App.data = {};
        if (!Array.isArray(App.data.accounts)) App.data.accounts = [];
        return App.data.accounts;
    }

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

    function getAccountName(item, accIndex) {
        const acc = resolveAccount(item, accIndex);
        if (acc) return acc.name;
        if (item && item.accountName) return item.accountName;
        return 'Sin cuenta';
    }

    /* =========================================================
       RESOLUCIÓN DE VERSIONES MENSUALES Y TROCEOS (v4.2)
       ========================================================= */
    function getEffectiveVersion(item, mk) {
        mk = mk || viewState.month;
        if (!item.versions) item.versions = {};
        if (item.versions[mk]) return item.versions[mk];
        const past = Object.keys(item.versions).filter(m => m < mk).sort().reverse();
        if (past.length) return item.versions[past[0]];
        return {
            budgetAmount: Number(item.budgetAmount || 0),
            subcategories: (item.subcategories || []).map(sub => ({
                id: sub.id,
                name: sub.name,
                icon: sub.icon,
                budgetAmount: Number(sub.budgetAmount || 0)
            }))
        };
    }

    function getEffectiveBudgetAmount(item, mk, fallbackAmt) {
        mk = mk || viewState.month;
        /* Si el item tiene troceo mensual (plannedSplits en Deudas u Objetivos) */
        if (Array.isArray(item.plannedSplits) && item.plannedSplits.length > 0) {
            const split = item.plannedSplits.find(s => s.month === mk);
            if (split) return round2(Number(split.amount || 0));
            if (item.versions && item.versions[mk] && item.versions[mk]._manualOverride) {
                return round2(Number(item.versions[mk].budgetAmount || 0));
            }
            return 0;
        }
        const v = getEffectiveVersion(item, mk);
        const val = Number(v.budgetAmount || 0);
        return val > 0 ? round2(val) : round2(Number(fallbackAmt || 0));
    }

    /* Obtiene todas las partidas vinculadas desde DineroApp para el mes seleccionado */
    function getLinkedDineroItems(mk, accIndex) {
        const targetMonth = mk || viewState.month;
        const idx = accIndex || buildAccountIndex();
        const result = [];

        if (!window.DineroApp || typeof DineroApp.getState !== 'function') {
            return result;
        }

        const state = DineroApp.getState() || {};
        const isCurrentMonth = targetMonth === currentMonthKey();
        const liveItems = (isCurrentMonth && typeof DineroApp.getBudgetItems === 'function')
            ? (DineroApp.getBudgetItems() || [])
            : [];
        const liveMap = new Map(liveItems.map(x => [`${x.type}:${x.id}`, x]));

        /* 1. Wallets (Monederos) */
        (state.wallets || []).filter(w => w.includeInBudget).forEach(w => {
            const acc = resolveAccount(w, idx);
            const live = liveMap.get(`wallet:${w.id}`);
            const budgeted = live
                ? round2(Number(live.budgetAmount || 0))
                : getEffectiveBudgetAmount(w, targetMonth, 0);
            const spent = live
                ? round2(Number(live.spentAmount || 0))
                : round2((w.movements || [])
                    .filter(m => m.type === 'out' && String(m.date || '').startsWith(targetMonth))
                    .reduce((s, m) => s + Number(m.amount || 0), 0));
            const fundedThisMonth = round2((w.movements || [])
                .filter(m => m.type === 'in' && String(m.date || '').startsWith(targetMonth))
                .reduce((s, m) => s + Number(m.amount || 0), 0));

            result.push({
                id: w.id,
                type: 'wallet',
                typeLabel: 'Monedero',
                typeBadgeColor: '#f59e0b',
                name: w.name,
                icon: w.emoji || '👛',
                accountId: acc ? acc.id : (w.accountId || null),
                accountName: getAccountName(w, idx),
                budgetAmount: budgeted,
                spentAmount: spent,
                executedAmount: fundedThisMonth,
                subcategories: (w.subcategories || []).map(sub => {
                    const subVer = getEffectiveVersion(sub, targetMonth);
                    const subSpent = round2((w.movements || [])
                        .filter(m => m.type === 'out' && String(m.date || '').startsWith(targetMonth) && m.subcategory === sub.name)
                        .reduce((s, m) => s + Number(m.amount || 0), 0));
                    return {
                        id: sub.id,
                        name: sub.name,
                        icon: sub.icon || '·',
                        budgetAmount: round2(Number(subVer.budgetAmount || 0)),
                        spentAmount: subSpent
                    };
                }),
                raw: w
            });
        });

        /* 2. Debts (Deudas a devolver o recuperar) */
        (state.debts || []).filter(d => d.includeInBudget && (d.returned < d.total || (d.history || []).some(h => String(h.date || '').startsWith(targetMonth)))).forEach(d => {
            const acc = resolveAccount(d, idx);
            const live = liveMap.get(`debt:${d.id}`);
            const remainingTotal = Math.max(0, round2(d.total - d.returned));
            const budgeted = live
                ? round2(Number(live.budgetAmount || 0))
                : getEffectiveBudgetAmount(d, targetMonth, remainingTotal);
            const paidMonth = live
                ? round2(Number(live.spentAmount || 0))
                : round2((d.history || [])
                    .filter(h => String(h.date || '').startsWith(targetMonth))
                    .reduce((s, h) => s + Number(h.amount || 0), 0));

            result.push({
                id: d.id,
                type: 'debt',
                typeLabel: d.kind === 'receive' ? 'Deuda a cobrar' : 'Deuda a devolver',
                typeBadgeColor: d.kind === 'receive' ? '#0ea5e9' : '#ef4444',
                debtKind: d.kind || 'pay',
                name: d.name,
                icon: d.emoji || '🔄',
                accountId: acc ? acc.id : (d.accountId || null),
                accountName: getAccountName(d, idx),
                budgetAmount: budgeted,
                spentAmount: paidMonth,
                executedAmount: paidMonth,
                hasSplits: Array.isArray(d.plannedSplits) && d.plannedSplits.length > 0,
                dueDate: d.dueDate || '',
                subcategories: (d.subcategories || []).map(sub => {
                    const subVer = getEffectiveVersion(sub, targetMonth);
                    return {
                        id: sub.id,
                        name: sub.name,
                        icon: sub.icon || '·',
                        budgetAmount: round2(Number(subVer.budgetAmount || 0)),
                        spentAmount: 0
                    };
                }),
                raw: d
            });
        });

        /* 3. Loans (Préstamos) */
        (state.loans || []).filter(l => l.includeInBudget && (l.paidCount < l.installments || (l.payments || []).some(p => String(p.date || '').startsWith(targetMonth)))).forEach(l => {
            const acc = resolveAccount(l, idx);
            const live = liveMap.get(`loan:${l.id}`);
            const budgeted = live
                ? round2(Number(live.budgetAmount || 0))
                : getEffectiveBudgetAmount(l, targetMonth, Number(l.installmentAmount || 0));
            const paidMonth = live
                ? round2(Number(live.spentAmount || 0))
                : round2((l.payments || [])
                    .filter(p => String(p.date || '').startsWith(targetMonth))
                    .reduce((s, p) => s + Number(p.amount || 0), 0));

            result.push({
                id: l.id,
                type: 'loan',
                typeLabel: `Préstamo (${l.paidCount}/${l.installments})`,
                typeBadgeColor: '#8b5cf6',
                name: l.name,
                icon: l.emoji || '🏦',
                accountId: acc ? acc.id : (l.accountId || null),
                accountName: getAccountName(l, idx),
                budgetAmount: budgeted,
                spentAmount: paidMonth,
                executedAmount: paidMonth,
                dueDate: l.nextDate || '',
                subcategories: (l.subcategories || []).map(sub => {
                    const subVer = getEffectiveVersion(sub, targetMonth);
                    return {
                        id: sub.id,
                        name: sub.name,
                        icon: sub.icon || '·',
                        budgetAmount: round2(Number(subVer.budgetAmount || 0)),
                        spentAmount: 0
                    };
                }),
                raw: l
            });
        });

        /* 4. Goals (Objetivos de Ahorro) */
        (state.goals || []).filter(g => g.includeInBudget && (g.target == null || g.saved < g.target || (g.contributions || []).some(c => String(c.date || '').startsWith(targetMonth)))).forEach(g => {
            const acc = resolveAccount(g, idx);
            const live = liveMap.get(`goal:${g.id}`);
            const budgeted = live
                ? round2(Number(live.budgetAmount || 0))
                : getEffectiveBudgetAmount(g, targetMonth, Number(g.contribution || 0));
            const savedMonth = live
                ? round2(Number(live.spentAmount || 0))
                : round2((g.contributions || [])
                    .filter(c => String(c.date || '').startsWith(targetMonth))
                    .reduce((s, c) => s + Number(c.amount || 0), 0));

            result.push({
                id: g.id,
                type: 'goal',
                typeLabel: 'Objetivo ahorro',
                typeBadgeColor: '#10b981',
                name: g.name,
                icon: g.emoji || '🎯',
                accountId: acc ? acc.id : (g.accountId || null),
                accountName: getAccountName(g, idx),
                budgetAmount: budgeted,
                spentAmount: savedMonth,
                executedAmount: savedMonth,
                hasSplits: Array.isArray(g.plannedSplits) && g.plannedSplits.length > 0,
                dueDate: g.nextDate || '',
                subcategories: (g.subcategories || []).map(sub => {
                    const subVer = getEffectiveVersion(sub, targetMonth);
                    return {
                        id: sub.id,
                        name: sub.name,
                        icon: sub.icon || '·',
                        budgetAmount: round2(Number(subVer.budgetAmount || 0)),
                        spentAmount: 0
                    };
                }),
                raw: g
            });
        });

        /* 5. Recurring (Pagos recurrentes / suscripciones) */
        (state.recurring || []).filter(r => r.active && r.includeInBudget).forEach(r => {
            const acc = resolveAccount(r, idx);
            const live = liveMap.get(`recurring:${r.id}`);
            const budgeted = live
                ? round2(Number(live.budgetAmount || 0))
                : getEffectiveBudgetAmount(r, targetMonth, Number(r.amount || 0));
            const paidMonth = live
                ? round2(Number(live.spentAmount || 0))
                : round2((r.history || [])
                    .filter(h => String(h.date || '').startsWith(targetMonth))
                    .reduce((s, h) => s + Number(h.amount || 0), 0));

            result.push({
                id: r.id,
                type: 'recurring',
                typeLabel: 'Recurrente',
                typeBadgeColor: '#0ea5e9',
                name: r.name,
                icon: r.emoji || '🔁',
                accountId: acc ? acc.id : (r.accountId || null),
                accountName: getAccountName(r, idx),
                budgetAmount: budgeted,
                spentAmount: paidMonth,
                executedAmount: paidMonth,
                dueDate: r.nextDate || '',
                subcategories: (r.subcategories || []).map(sub => {
                    const subVer = getEffectiveVersion(sub, targetMonth);
                    return {
                        id: sub.id,
                        name: sub.name,
                        icon: sub.icon || '·',
                        budgetAmount: round2(Number(subVer.budgetAmount || 0)),
                        spentAmount: 0
                    };
                }),
                raw: r
            });
        });

        return result;
    }

    /* =========================================================
       CÁLCULOS AGREGADOS DEL MES
       ========================================================= */
    function passesAccountFilter(accountId) {
        if (viewState.accountId === 'all') return true;
        return accountId === viewState.accountId;
    }

    function computeMonthMetrics(mk, accIndex) {
        const targetMonth = mk || viewState.month;
        const idx = accIndex || buildAccountIndex();

        /* Ingresos del mes */
        const monthIncomes = data.incomes.filter(inc => {
            const m = inc.month || String(inc.date || '').slice(0, 7);
            return m === targetMonth && passesAccountFilter(inc.accountId);
        });
        const incomePlanned = round2(monthIncomes.reduce((s, i) => s + Number(i.amount || 0), 0));
        const incomeCollected = round2(monthIncomes
            .filter(i => i.status === 'cobrado')
            .reduce((s, i) => s + Number(i.amount || 0), 0));

        /* Partidas vinculadas a Mi Dinero */
        const linkedAll = getLinkedDineroItems(targetMonth, idx)
            .filter(item => passesAccountFilter(item.accountId));

        /* Separar deudas a cobrar (son entradas) de salidas/ahorro */
        const linkedOutflows = linkedAll.filter(item => !(item.type === 'debt' && item.debtKind === 'receive'));
        const linkedReceivables = linkedAll.filter(item => item.type === 'debt' && item.debtKind === 'receive');

        const linkedBudgetTotal = round2(linkedOutflows.reduce((s, i) => s + Number(i.budgetAmount || 0), 0));
        const linkedSpentTotal = round2(linkedOutflows.reduce((s, i) => s + Number(i.spentAmount || 0), 0));
        const linkedReceivableTotal = round2(linkedReceivables.reduce((s, i) => s + Number(i.budgetAmount || 0), 0));

        /* Partidas propias del presupuesto */
        const customCats = data.categories
            .filter(cat => passesAccountFilter(cat.accountId))
            .map(cat => {
                const effBudget = getEffectiveBudgetAmount(cat, targetMonth, 0);
                const catExpenses = data.expenses.filter(e => {
                    const em = e.month || String(e.date || '').slice(0, 7);
                    return em === targetMonth && e.targetKind === 'custom' && e.targetId === cat.id;
                });
                const spent = round2(catExpenses
                    .filter(e => e.status === 'pagado')
                    .reduce((s, e) => s + Number(e.amount || 0), 0));
                const committed = round2(catExpenses
                    .reduce((s, e) => s + Number(e.amount || 0), 0));

                return {
                    ...cat,
                    effectiveBudget: effBudget,
                    spentAmount: spent,
                    committedAmount: committed
                };
            });

        const customBudgetTotal = round2(customCats.reduce((s, c) => s + Number(c.effectiveBudget || 0), 0));
        const customSpentTotal = round2(customCats.reduce((s, c) => s + Number(c.spentAmount || 0), 0));

        /* Gastos sueltos (no asignados a una categoría propia ni a un monedero) */
        const monthExpenses = data.expenses.filter(e => {
            const em = e.month || String(e.date || '').slice(0, 7);
            return em === targetMonth && passesAccountFilter(e.accountId);
        });
        const uncategorizedExpenses = monthExpenses.filter(e => !e.targetKind || e.targetKind === 'none');
        const uncatPlanned = round2(uncategorizedExpenses.reduce((s, e) => s + Number(e.amount || 0), 0));
        const uncatPaid = round2(uncategorizedExpenses
            .filter(e => e.status === 'pagado')
            .reduce((s, e) => s + Number(e.amount || 0), 0));

        /* Totales consolidados */
        const totalIncomesBudget = round2(incomePlanned + linkedReceivableTotal);
        const totalOutflowsBudget = round2(linkedBudgetTotal + customBudgetTotal + uncatPlanned);
        const totalExecutedOutflows = round2(linkedSpentTotal + customSpentTotal + uncatPaid);
        const projectedBalance = round2(totalIncomesBudget - totalOutflowsBudget);
        const realCashflow = round2(incomeCollected - totalExecutedOutflows);

        /* Desglose por bloque para barra visual */
        const savingsPlanned = round2(linkedOutflows
            .filter(i => i.type === 'goal')
            .reduce((s, i) => s + Number(i.budgetAmount || 0), 0));
        const debtLoanPlanned = round2(linkedOutflows
            .filter(i => i.type === 'debt' || i.type === 'loan')
            .reduce((s, i) => s + Number(i.budgetAmount || 0), 0));
        const walletsRecurringPlanned = round2(linkedOutflows
            .filter(i => i.type === 'wallet' || i.type === 'recurring')
            .reduce((s, i) => s + Number(i.budgetAmount || 0), 0));

        return {
            monthIncomes,
            incomePlanned,
            incomeCollected,
            linkedAll,
            linkedOutflows,
            linkedReceivables,
            linkedBudgetTotal,
            linkedSpentTotal,
            customCats,
            customBudgetTotal,
            customSpentTotal,
            monthExpenses,
            uncatPlanned,
            uncatPaid,
            totalIncomesBudget,
            totalOutflowsBudget,
            totalExecutedOutflows,
            projectedBalance,
            realCashflow,
            breakdown: {
                walletsRecurring: walletsRecurringPlanned,
                debtLoan: debtLoanPlanned,
                savings: savingsPlanned,
                custom: round2(customBudgetTotal + uncatPlanned)
            }
        };
    }

    /* =========================================================
       CSS DEL MÓDULO (Armonizado con DineroApp v4.2)
       ========================================================= */
    function moduleCSS() { return `
        .pr2-wrap { display: grid; grid-template-columns: minmax(0, 66fr) minmax(0, 34fr); gap: 22px; align-items: start; }
        @media (max-width: 1120px) { .pr2-wrap { grid-template-columns: 1fr; } }
        .pr2-col-left { display: flex; flex-direction: column; gap: 24px; min-width: 0; }
        .pr2-col-right { position: sticky; top: 14px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
        @media (max-width: 1120px) { .pr2-col-right { position: static; } }

        /* Barra de navegación de mes y filtros */
        .pr2-topbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 12px 16px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; margin-bottom: 16px; }
        .pr2-month-nav { display: inline-flex; align-items: center; gap: 8px; }
        .pr2-month-btn { width: 32px; height: 32px; border-radius: 9px; border: 1px solid var(--border); background: var(--bg); color: var(--text); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all .15s; }
        .pr2-month-btn:hover { border-color: var(--primary); color: var(--primary); }
        .pr2-month-pill { display: inline-flex; align-items: center; gap: 8px; padding: 6px 14px; border-radius: 999px; background: color-mix(in srgb, var(--primary) 12%, var(--bg)); border: 1px solid color-mix(in srgb, var(--primary) 35%, transparent); font-weight: 800; font-size: 13.5px; color: var(--primary); }
        .pr2-month-input { border: none; background: transparent; color: var(--primary); font-weight: 800; font-size: 13px; font-family: inherit; cursor: pointer; outline: none; }
        .pr2-filter-group { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
        .pr2-filter-label { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); }
        .pr2-pill { border: 1px solid var(--border); background: var(--bg); color: var(--text-secondary); border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; transition: all .15s; display: inline-flex; align-items: center; gap: 5px; }
        .pr2-pill.sel { background: var(--primary); color: #fff; border-color: var(--primary); }
        .pr2-pill:hover:not(.sel) { border-color: var(--primary); color: var(--primary); }

        /* Banner Resumen Ejecutivo */
        .pr2-summary-banner { position: relative; overflow: hidden; border-radius: 18px; padding: 18px 18px 20px; background: linear-gradient(135deg, color-mix(in srgb, #2563eb 15%, var(--bg-card)) 0%, color-mix(in srgb, #10b981 12%, var(--bg-card)) 52%, color-mix(in srgb, #8b5cf6 12%, var(--bg-card)) 100%); border: 1px solid color-mix(in srgb, #2563eb 28%, var(--border)); box-shadow: var(--shadow-md); }
        .pr2-summary-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
        .pr2-summary-title { display: inline-flex; align-items: center; gap: 10px; font-size: 15.5px; font-weight: 800; color: var(--text); }
        .pr2-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
        @media (max-width: 900px) { .pr2-kpis { grid-template-columns: 1fr; } }
        .pr2-kpi { background: color-mix(in srgb, var(--bg-card) 90%, transparent); backdrop-filter: blur(4px); border: 1px solid color-mix(in srgb, var(--pr2-accent, var(--primary)) 28%, var(--border)); border-radius: 14px; padding: 15px 16px; box-shadow: var(--shadow-sm); }
        .pr2-kpi-label { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .6px; color: var(--pr2-accent, var(--text-muted)); display: flex; align-items: center; gap: 7px; margin-bottom: 7px; }
        .pr2-kpi-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--pr2-accent, var(--primary)); }
        .pr2-kpi-val { font-size: 24px; font-weight: 800; line-height: 1.1; margin-bottom: 5px; color: var(--text); font-variant-numeric: tabular-nums; }
        .pr2-kpi-val.neg { color: var(--danger); }
        .pr2-kpi-val.pos { color: var(--success); }
        .pr2-kpi-sub { font-size: 11.5px; color: var(--text-secondary); display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }

        /* Barra segmentada de distribución del presupuesto */
        .pr2-alloc-bar { margin-top: 14px; background: color-mix(in srgb, var(--bg-card) 86%, transparent); border: 1px solid var(--border); border-radius: 12px; padding: 11px 14px; }
        .pr2-alloc-track { height: 10px; border-radius: 999px; background: var(--border-light); overflow: hidden; display: flex; gap: 2px; margin: 8px 0; }
        .pr2-alloc-seg { height: 100%; transition: width .35s ease; }
        .pr2-alloc-legend { display: flex; flex-wrap: wrap; gap: 12px; font-size: 11px; color: var(--text-secondary); }
        .pr2-alloc-item { display: inline-flex; align-items: center; gap: 5px; font-weight: 600; }
        .pr2-alloc-swatch { width: 9px; height: 9px; border-radius: 3px; }

        /* Cabeceras de sección y tarjetas */
        .pr2-section { min-width: 0; }
        .pr2-section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; padding: 10px 14px; border-radius: 12px; background: color-mix(in srgb, var(--pr2-accent, var(--primary)) 15%, var(--bg-card)); border: 1px solid color-mix(in srgb, var(--pr2-accent, var(--primary)) 34%, transparent); box-shadow: inset 4px 0 0 var(--pr2-accent, var(--primary)); flex-wrap: wrap; }
        .pr2-section-title { display: inline-flex; align-items: center; gap: 10px; font-size: 14.5px; font-weight: 800; color: var(--pr2-accent, var(--text)); }
        .pr2-badge { width: 29px; height: 29px; border-radius: 9px; display: inline-flex; align-items: center; justify-content: center; font-size: 13.5px; color: #fff; background: var(--pr2-accent, var(--primary)); box-shadow: 0 2px 6px color-mix(in srgb, var(--pr2-accent, var(--primary)) 38%, transparent); flex-shrink: 0; }
        .pr2-section-sub { font-size: 11.5px; color: var(--text-muted); font-weight: 600; }
        .pr2-add-btn { border: 1.5px dashed var(--pr2-accent, var(--primary)); color: var(--pr2-accent, var(--primary)); background: var(--bg-card); border-radius: 9px; padding: 6px 11px; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 6px; transition: all .15s; white-space: nowrap; }
        .pr2-add-btn:hover { background: color-mix(in srgb, var(--pr2-accent, var(--primary)) 12%, transparent); }

        .pr2-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(265px, 1fr)); gap: 12px; }
        .pr2-card { background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; padding: 15px 15px 14px 18px; box-shadow: var(--shadow-sm); position: relative; overflow: hidden; transition: box-shadow .2s, transform .15s; }
        .pr2-card::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--pr2-accent, var(--primary)); }
        .pr2-card:hover { box-shadow: var(--shadow-md); }

        .pr2-card-top { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
        .pr2-emoji { width: 36px; height: 36px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; font-size: 18px; background: color-mix(in srgb, var(--pr2-accent, var(--primary)) 14%, var(--bg)); flex-shrink: 0; }
        .pr2-card-title { font-weight: 800; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .pr2-card-meta { font-size: 10.5px; color: var(--text-muted); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
        .pr2-type-tag { font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .4px; padding: 2px 7px; border-radius: 999px; background: color-mix(in srgb, var(--pr2-accent, var(--primary)) 15%, transparent); color: var(--pr2-accent, var(--primary)); }
        .pr2-amt-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
        .pr2-amt { font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; }
        .pr2-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; color: var(--text-secondary); background: var(--bg); border: 1px solid var(--border); border-radius: 999px; padding: 2px 9px; }
        .pr2-chip.ok { color: var(--success); border-color: color-mix(in srgb, var(--success) 35%, transparent); background: color-mix(in srgb, var(--success) 10%, transparent); }
        .pr2-chip.over { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 35%, transparent); background: color-mix(in srgb, var(--danger) 10%, transparent); }

        .pr2-progress { height: 8px; border-radius: 999px; background: var(--border-light); overflow: hidden; margin: 9px 0 6px; }
        .pr2-progress-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--pr2-accent, var(--primary)), color-mix(in srgb, var(--pr2-accent, var(--primary)) 55%, #ffffff)); transition: width .35s ease; }
        .pr2-progress-fill.over { background: var(--danger); }
        .pr2-progress-meta { display: flex; justify-content: space-between; font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; }

        .pr2-card-actions { display: flex; gap: 6px; align-items: center; margin-top: 11px; padding-top: 9px; border-top: 1px dashed var(--border); flex-wrap: wrap; }
        .pr2-mini-btn { border: 1px solid var(--border); background: var(--bg); color: var(--text-secondary); border-radius: 8px; padding: 5px 9px; font-size: 11.5px; font-weight: 700; cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 5px; transition: all .15s; }
        .pr2-mini-btn:hover { border-color: var(--primary); color: var(--primary); }
        .pr2-mini-btn.exec { background: color-mix(in srgb, var(--pr2-accent, var(--success)) 14%, var(--bg-card)); border-color: color-mix(in srgb, var(--pr2-accent, var(--success)) 40%, transparent); color: var(--pr2-accent, var(--success)); }
        .pr2-mini-btn.exec:hover { background: var(--pr2-accent, var(--success)); color: #fff; }

        /* Subcategorías desplegables */
        .pr2-expand-arrow { background: none; border: 1px solid var(--border); color: var(--text-secondary); width: 24px; height: 24px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-size: 10px; flex-shrink: 0; }
        .pr2-expand-arrow.open i { transform: rotate(90deg); }
        .pr2-expand-arrow i { transition: transform .2s; }
        .pr2-subcats { display: none; margin-top: 10px; border-top: 1px dashed var(--border); padding-top: 8px; }
        .pr2-subcats.open { display: block; }
        .pr2-subcat-row { display: flex; align-items: center; gap: 8px; padding: 6px 6px; border-radius: 8px; font-size: 12px; }
        .pr2-subcat-row:hover { background: var(--bg); }
        .pr2-subcat-name { flex: 1; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .pr2-subcat-amt { font-variant-numeric: tabular-nums; font-size: 11.5px; color: var(--text-secondary); font-weight: 700; }

        /* Lista de ingresos */
        .pr2-income-list { display: flex; flex-direction: column; gap: 8px; }
        .pr2-income-row { display: flex; align-items: center; gap: 10px; padding: 11px 14px; background: var(--bg-card); border: 1px solid var(--border); border-left: 4px solid #10b981; border-radius: 12px; transition: box-shadow .15s; }
        .pr2-income-row:hover { box-shadow: var(--shadow-sm); }
        .pr2-income-main { flex: 1; min-width: 0; cursor: pointer; }
        .pr2-income-title { font-size: 13px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .pr2-income-sub { font-size: 11px; color: var(--text-muted); }
        .pr2-income-amt { font-size: 14.5px; font-weight: 800; color: var(--success); font-variant-numeric: tabular-nums; white-space: nowrap; }

        /* Columna derecha: Lista de gastos del mes */
        .pr2-exp-filters { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
        .pr2-exp-list { max-height: 560px; overflow-y: auto; display: flex; flex-direction: column; }
        .pr2-exp-row { display: flex; align-items: center; gap: 10px; padding: 10px 4px; border-bottom: 1px solid var(--border-light); }
        .pr2-exp-row:last-child { border-bottom: none; }
        .pr2-exp-check { width: 28px; height: 28px; border-radius: 8px; border: 1.5px solid var(--border); background: var(--bg); color: var(--text-muted); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; transition: all .15s; }
        .pr2-exp-check.paid { background: var(--success); border-color: var(--success); color: #fff; }
        .pr2-exp-check:hover:not(.paid) { border-color: var(--success); color: var(--success); }
        .pr2-exp-main { flex: 1; min-width: 0; cursor: pointer; }
        .pr2-exp-concept { font-size: 12.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .pr2-exp-concept.paid { text-decoration: line-through; color: var(--text-muted); }
        .pr2-exp-sub { font-size: 10.5px; color: var(--text-muted); }
        .pr2-exp-amt { font-size: 13px; font-weight: 800; white-space: nowrap; font-variant-numeric: tabular-nums; }

        /* Inputs, formularios y modales */
        .pr2-select, .pr2-input { background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: 8px; padding: 7px 9px; font-size: 12.5px; font-family: inherit; outline: none; transition: border-color .15s; min-width: 0; }
        .pr2-select:focus, .pr2-input:focus { border-color: var(--primary); }
        .pr2-empty { text-align: center; color: var(--text-muted); font-size: 12.5px; padding: 18px 10px; border: 1.5px dashed var(--border); border-radius: 12px; }

        .pr2-modal-backdrop { position: fixed; inset: 0; background: rgba(2,6,23,.55); backdrop-filter: blur(3px); display: flex; align-items: center; justify-content: center; z-index: 1250; opacity: 0; pointer-events: none; transition: opacity .2s; padding: 18px; }
        .pr2-modal-backdrop.sub { z-index: 1350; background: rgba(2,6,23,.65); }
        .pr2-modal-backdrop.show { opacity: 1; pointer-events: auto; }
        .pr2-modal { background: var(--bg-card); border: 1px solid var(--border); border-radius: 16px; width: min(490px, 94vw); max-height: 88vh; overflow-y: auto; box-shadow: 0 18px 50px rgba(0,0,0,.25); transform: translateY(10px) scale(.98); transition: transform .2s; }
        .pr2-modal-backdrop.show .pr2-modal { transform: none; }
        .pr2-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 15px 18px; border-bottom: 1px solid var(--border); position: sticky; top: 0; background: var(--bg-card); z-index: 1; }
        .pr2-modal-title { font-size: 15px; font-weight: 800; display: flex; align-items: center; gap: 9px; }
        .pr2-modal-close { background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 16px; padding: 4px 6px; border-radius: 8px; }
        .pr2-modal-close:hover { background: var(--border-light); color: var(--text); }
        .pr2-modal-body { padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
        .pr2-modal-foot { padding: 13px 18px; border-top: 1px solid var(--border); display: flex; justify-content: flex-end; gap: 8px; position: sticky; bottom: 0; background: var(--bg-card); }
        .pr2-field label { display: block; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); margin-bottom: 5px; }
        .pr2-field .pr2-input, .pr2-field .pr2-select { width: 100%; }
        .pr2-row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .pr2-emoji-picker { display: flex; gap: 6px; flex-wrap: wrap; }
        .pr2-emoji-opt { width: 34px; height: 34px; border-radius: 9px; border: 1.5px solid var(--border); background: var(--bg); cursor: pointer; font-size: 16px; display: inline-flex; align-items: center; justify-content: center; transition: all .12s; }
        .pr2-emoji-opt.sel { border-color: var(--primary); background: var(--primary-light); transform: scale(1.06); }
        .pr2-danger-link { color: var(--danger); background: none; border: none; font-size: 12px; font-weight: 700; cursor: pointer; font-family: inherit; margin-right: auto; padding: 8px 4px; }
        .pr2-danger-link:hover { text-decoration: underline; }
        .pr2-subcat-editor-row { display: grid; grid-template-columns: 1fr 95px 30px; gap: 6px; align-items: center; margin-bottom: 6px; }
        .pr2-subcat-editor-row input { width: 100%; padding: 6px 8px; font-size: 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--text); }
        .pr2-subcat-editor-row .del { background: none; border: none; color: var(--text-muted); cursor: pointer; width: 30px; height: 30px; border-radius: 6px; }
        .pr2-subcat-editor-row .del:hover { color: var(--danger); background: var(--danger-light); }
    `; }

    /* =========================================================
       RENDER PRINCIPAL
       ========================================================= */
    function render(container) {
        if (window.App && typeof App.injectStylesheet === 'function') {
            App.injectStylesheet('presupuesto-v2-styles', moduleCSS());
        }
        if (container) containerEl = container;
        const target = container || containerEl;
        if (!target) return;

        target.innerHTML = `
            <div id="pr2TopBar"></div>
            <div class="pr2-wrap">
                <div class="pr2-col-left" id="pr2Left"></div>
                <aside class="pr2-col-right" id="pr2Right"></aside>
            </div>
            <div class="pr2-modal-backdrop" id="pr2ModalRoot"></div>
            <div class="pr2-modal-backdrop sub" id="pr2SubModalRoot"></div>
        `;
        bindEvents();
        renderAll();
    }

    function renderAll() {
        if (!containerEl) return;
        const accIndex = buildAccountIndex();
        const metrics = computeMonthMetrics(viewState.month, accIndex);
        renderTopBar(accIndex);
        renderLeft(metrics, accIndex);
        renderRight(metrics, accIndex);
    }

    /* --------------------- BARRA SUPERIOR --------------------- */
    function renderTopBar(accIndex) {
        const bar = containerEl.querySelector('#pr2TopBar');
        if (!bar) return;

        const isCurrent = viewState.month === currentMonthKey();
        const accountPills = accIndex.list.map(a => {
            const sel = viewState.accountId === a.id;
            return `<button class="pr2-pill ${sel ? 'sel' : ''}" data-acc-filter="${a.id}">
                ${renderIcon(a.icon || '🏦', 13)} ${escapeHtml(a.name)}
            </button>`;
        }).join('');

        const sourcePills = [
            { v: 'all', l: 'Todo' },
            { v: 'dinero', l: '🔗 Mi Dinero' },
            { v: 'custom', l: '📝 Propios' }
        ].map(o => `<button class="pr2-pill ${viewState.sourceFilter === o.v ? 'sel' : ''}" data-src-filter="${o.v}">${o.l}</button>`).join('');

        bar.innerHTML = `
            <div class="pr2-topbar">
                <div class="pr2-month-nav">
                    <button class="pr2-month-btn" id="pr2PrevMonth" title="Mes anterior"><i class="fas fa-chevron-left"></i></button>
                    <div class="pr2-month-pill">
                        <i class="fas fa-calendar-alt"></i>
                        <span>${fmtMonthLong(viewState.month)}</span>
                        <input type="month" class="pr2-month-input" id="pr2MonthPicker" value="${viewState.month}" title="Seleccionar mes">
                    </div>
                    <button class="pr2-month-btn" id="pr2NextMonth" title="Mes siguiente"><i class="fas fa-chevron-right"></i></button>
                    ${!isCurrent ? `<button class="pr2-pill" id="pr2TodayMonth" title="Volver al mes actual">Hoy</button>` : ''}
                </div>
                <div class="pr2-filter-group">
                    <span class="pr2-filter-label">Cuenta:</span>
                    <button class="pr2-pill ${viewState.accountId === 'all' ? 'sel' : ''}" data-acc-filter="all">Todas</button>
                    ${accountPills}
                    <span class="pr2-filter-label" style="margin-left:8px;">Origen:</span>
                    ${sourcePills}
                </div>
            </div>
        `;
    }

    function sectionHead(key, title, sub, actionsHtml) {
        const c = SECTION_COLORS[key];
        const icons = {
            summary: '📊',
            incomes: '💰',
            linked: '🔗',
            custom: '🧾',
            expenses: '🛒'
        };
        return `
            <div class="pr2-section-head" style="--pr2-accent:${c}">
                <div class="pr2-section-title">
                    <span class="pr2-badge">${icons[key] || '💠'}</span>
                    <span>${title}</span>
                    ${sub ? `<span class="pr2-section-sub">· ${sub}</span>` : ''}
                </div>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${actionsHtml || ''}</div>
            </div>`;
    }

    /* --------------------- COLUMNA IZQUIERDA --------------------- */
    function renderLeft(metrics, accIndex) {
        const left = containerEl.querySelector('#pr2Left');
        if (!left) return;

        left.innerHTML = `
            ${renderSummaryBanner(metrics)}
            ${renderIncomesSection(metrics, accIndex)}
            ${viewState.sourceFilter !== 'custom' ? renderLinkedSection(metrics) : ''}
            ${viewState.sourceFilter !== 'dinero' ? renderCustomCategoriesSection(metrics, accIndex) : ''}
        `;
    }

    /* 1. Resumen del mes */
    function renderSummaryBanner(metrics) {
        const {
            totalIncomesBudget,
            incomeCollected,
            totalOutflowsBudget,
            totalExecutedOutflows,
            projectedBalance,
            realCashflow,
            breakdown
        } = metrics;

        const execPct = totalOutflowsBudget > 0
            ? Math.min(100, Math.round((totalExecutedOutflows / totalOutflowsBudget) * 100))
            : 0;

        const totalAlloc = Math.max(1, totalOutflowsBudget);
        const wRecPct = Math.round((breakdown.walletsRecurring / totalAlloc) * 100);
        const wDebtPct = Math.round((breakdown.debtLoan / totalAlloc) * 100);
        const wSavPct = Math.round((breakdown.savings / totalAlloc) * 100);
        const wCustPct = Math.max(0, 100 - wRecPct - wDebtPct - wSavPct);

        return `
        <section class="pr2-section">
            <div class="pr2-summary-banner">
                <div class="pr2-summary-head">
                    <div class="pr2-summary-title">
                        <span class="pr2-badge" style="background:linear-gradient(135deg,#2563eb,#10b981)">📊</span>
                        <span>Presupuesto · ${fmtMonthLong(viewState.month)}</span>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                        <button class="pr2-mini-btn" id="pr2CopyPrevMonth" title="Copiar ingresos y categorías propias del mes anterior">
                            <i class="fas fa-copy"></i> Copiar mes anterior
                        </button>
                    </div>
                </div>

                <div class="pr2-kpis">
                    <div class="pr2-kpi" style="--pr2-accent:#10b981">
                        <div class="pr2-kpi-label"><span class="pr2-kpi-dot"></span> Ingresos del Mes</div>
                        <div class="pr2-kpi-val pos">${fmtMoney(totalIncomesBudget)}</div>
                        <div class="pr2-kpi-sub">
                            <span>Cobrados: <strong>${fmtMoney(incomeCollected)}</strong></span>
                            <span>Pendientes: <strong>${fmtMoney(Math.max(0, totalIncomesBudget - incomeCollected))}</strong></span>
                        </div>
                    </div>

                    <div class="pr2-kpi" style="--pr2-accent:#f59e0b">
                        <div class="pr2-kpi-label"><span class="pr2-kpi-dot"></span> Presupuesto Asignado</div>
                        <div class="pr2-kpi-val">${fmtMoney(totalOutflowsBudget)}</div>
                        <div class="pr2-kpi-sub">
                            <span>Ejecutado: <strong>${fmtMoney(totalExecutedOutflows)} (${execPct}%)</strong></span>
                            <span>Restante: <strong>${fmtMoney(round2(totalOutflowsBudget - totalExecutedOutflows))}</strong></span>
                        </div>
                    </div>

                    <div class="pr2-kpi" style="--pr2-accent:#2563eb">
                        <div class="pr2-kpi-label"><span class="pr2-kpi-dot"></span> Margen Proyectado</div>
                        <div class="pr2-kpi-val ${projectedBalance < 0 ? 'neg' : 'pos'}">${fmtMoney(projectedBalance)}</div>
                        <div class="pr2-kpi-sub">
                            <span>Flujo real actual: <strong style="color:${realCashflow < 0 ? 'var(--danger)' : 'var(--success)'}">${fmtMoney(realCashflow)}</strong></span>
                        </div>
                    </div>
                </div>

                ${totalOutflowsBudget > 0 ? `
                <div class="pr2-alloc-bar">
                    <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:var(--text-muted)">
                        <span>DISTRIBUCIÓN DEL PRESUPUESTO</span>
                        <span>${fmtMoney(totalOutflowsBudget)}</span>
                    </div>
                    <div class="pr2-alloc-track">
                        <div class="pr2-alloc-seg" style="width:${wRecPct}%;background:#f59e0b" title="Monederos y Recurrentes"></div>
                        <div class="pr2-alloc-seg" style="width:${wDebtPct}%;background:#8b5cf6" title="Deudas y Préstamos"></div>
                        <div class="pr2-alloc-seg" style="width:${wSavPct}%;background:#10b981" title="Objetivos de Ahorro"></div>
                        <div class="pr2-alloc-seg" style="width:${wCustPct}%;background:#0ea5e9" title="Partidas Propias"></div>
                    </div>
                    <div class="pr2-alloc-legend">
                        <span class="pr2-alloc-item"><span class="pr2-alloc-swatch" style="background:#f59e0b"></span>Monederos/Fijos: ${fmtMoney(breakdown.walletsRecurring)}</span>
                        <span class="pr2-alloc-item"><span class="pr2-alloc-swatch" style="background:#8b5cf6"></span>Deudas/Préstamos: ${fmtMoney(breakdown.debtLoan)}</span>
                        <span class="pr2-alloc-item"><span class="pr2-alloc-swatch" style="background:#10b981"></span>Ahorro: ${fmtMoney(breakdown.savings)}</span>
                        <span class="pr2-alloc-item"><span class="pr2-alloc-swatch" style="background:#0ea5e9"></span>Partidas propias: ${fmtMoney(breakdown.custom)}</span>
                    </div>
                </div>` : ''}
            </div>
        </section>`;
    }

    /* 2. Ingresos del mes */
    function renderIncomesSection(metrics, accIndex) {
        const list = metrics.monthIncomes.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        const rows = list.map(inc => {
            const acc = inc.accountId ? accIndex.byId.get(inc.accountId) : null;
            const isPaid = inc.status === 'cobrado';
            return `
            <div class="pr2-income-row">
                <button class="pr2-exp-check ${isPaid ? 'paid' : ''}" data-toggle-income="${inc.id}" title="${isPaid ? 'Cobrado (clic para revertir)' : 'Marcar como cobrado'}">
                    <i class="fas ${isPaid ? 'fa-check' : 'fa-coins'}"></i>
                </button>
                <div class="pr2-income-main" data-edit-income="${inc.id}">
                    <div class="pr2-income-title">${escapeHtml(inc.concept)}</div>
                    <div class="pr2-income-sub">
                        ${fmtDate(inc.date)} · ${escapeHtml(acc ? acc.name : 'Sin cuenta')}
                        ${inc.category ? ` · ${escapeHtml(inc.category)}` : ''}
                        · <strong style="color:${isPaid ? 'var(--success)' : 'var(--warning)'}">${isPaid ? 'Cobrado' : 'Previsto'}</strong>
                    </div>
                </div>
                <span class="pr2-income-amt">+${fmtMoney(inc.amount)}</span>
            </div>`;
        }).join('');

        return `
        <section class="pr2-section" style="--pr2-accent:${SECTION_COLORS.incomes}">
            ${sectionHead(
                'incomes',
                'INGRESOS DEL MES',
                `${fmtMoney(metrics.incomeCollected)} / ${fmtMoney(metrics.incomePlanned)}`,
                `<button class="pr2-add-btn" id="pr2AddIncome" style="--pr2-accent:${SECTION_COLORS.incomes}"><i class="fas fa-plus"></i> Nuevo ingreso</button>`
            )}
            <div class="pr2-income-list">
                ${rows || '<div class="pr2-empty">No hay ingresos registrados para este mes</div>'}
            </div>
        </section>`;
    }

    /* 3. Partidas vinculadas desde Mi Dinero */
    function renderLinkedSection(metrics) {
        const items = metrics.linkedAll;
        const cards = items.map(item => {
            const budgeted = Number(item.budgetAmount || 0);
            const used = Number(item.spentAmount || 0);
            const remaining = round2(budgeted - used);
            const pct = budgeted > 0 ? Math.min(100, Math.round((used / budgeted) * 100)) : (used > 0 ? 100 : 0);
            const isOver = budgeted > 0 && used > budgeted;
            const isDone = budgeted > 0 && used >= budgeted;
            const isExpanded = viewState.expandedIds.has(`linked:${item.id}`);
            const hasSubcats = Array.isArray(item.subcategories) && item.subcategories.length > 0;

            const actionLabel = item.type === 'wallet'
                ? 'Aportar saldo'
                : item.type === 'goal'
                    ? 'Aportar ahorro'
                    : item.type === 'loan'
                        ? 'Pagar cuota'
                        : (item.type === 'debt' && item.debtKind === 'receive')
                            ? 'Registrar cobro'
                            : 'Registrar pago';

            const subcatsHtml = hasSubcats ? `
                <div class="pr2-subcats ${isExpanded ? 'open' : ''}">
                    ${item.subcategories.map(sub => `
                        <div class="pr2-subcat-row">
                            <span>${renderIcon(sub.icon || '·', 13)}</span>
                            <span class="pr2-subcat-name">${escapeHtml(sub.name)}</span>
                            <span class="pr2-subcat-amt">${item.type === 'wallet' ? `${fmtMoney(sub.spentAmount)} / ` : ''}${fmtMoney(sub.budgetAmount)}</span>
                            ${item.type === 'wallet' ? `
                                <button class="pr2-mini-btn" data-wallet-quick-spend="${item.id}::${escapeHtml(sub.name)}" title="Registrar gasto en ${escapeHtml(sub.name)}">
                                    <i class="fas fa-minus"></i>
                                </button>` : ''}
                        </div>
                    `).join('')}
                </div>` : '';

            return `
            <div class="pr2-card" style="--pr2-accent:${item.typeBadgeColor}">
                <div class="pr2-card-top">
                    ${hasSubcats
                        ? `<button class="pr2-expand-arrow ${isExpanded ? 'open' : ''}" data-toggle-expand="linked:${item.id}"><i class="fas fa-caret-right"></i></button>`
                        : ''}
                    <span class="pr2-emoji">${renderIcon(item.icon, 18)}</span>
                    <div style="flex:1;min-width:0">
                        <div class="pr2-card-title">${escapeHtml(item.name)}</div>
                        <div class="pr2-card-meta">
                            <span class="pr2-type-tag">${escapeHtml(item.typeLabel)}</span>
                            <span><i class="fas fa-link"></i> ${escapeHtml(item.accountName)}</span>
                            ${item.hasSplits ? '<span title="Importe mensual troceado">✂️ Troceo</span>' : ''}
                        </div>
                    </div>
                </div>

                <div class="pr2-amt-row">
                    <div class="pr2-amt">${fmtMoney(budgeted)}</div>
                    <span class="pr2-chip ${isOver ? 'over' : isDone ? 'ok' : ''}">${pct}%</span>
                </div>

                <div class="pr2-progress">
                    <div class="pr2-progress-fill ${isOver ? 'over' : ''}" style="width:${pct}%"></div>
                </div>
                <div class="pr2-progress-meta">
                    <span>${item.type === 'wallet' ? 'Gastado' : 'Ejecutado'}: ${fmtMoney(used)}</span>
                    <span>${remaining >= 0 ? `Disponible: ${fmtMoney(remaining)}` : `Exceso: ${fmtMoney(Math.abs(remaining))}`}</span>
                </div>

                ${subcatsHtml}

                <div class="pr2-card-actions">
                    <button class="pr2-mini-btn exec" data-pay-linked="${item.type}::${item.id}" data-default-amt="${Math.max(0, remaining > 0 ? remaining : budgeted)}">
                        <i class="fas fa-bolt"></i> ${actionLabel}
                    </button>
                    ${item.type === 'wallet' ? `
                        <button class="pr2-mini-btn" data-wallet-quick-spend="${item.id}::" title="Registrar gasto del monedero">
                            <i class="fas fa-receipt"></i> Gasto
                        </button>` : ''}
                    <button class="pr2-mini-btn" data-open-dinero="${item.type}::${item.id}" style="margin-left:auto" title="Abrir en Mi Dinero">
                        <i class="fas fa-arrow-up-right-from-square"></i>
                    </button>
                </div>
            </div>`;
        }).join('');

        const quickCreateBtns = `
            <button class="pr2-add-btn" id="pr2NewDineroWallet" style="--pr2-accent:#f59e0b" title="Crear monedero en Mi Dinero"><i class="fas fa-plus"></i> Monedero</button>
            <button class="pr2-add-btn" id="pr2NewDineroDebt" style="--pr2-accent:#ef4444" title="Crear deuda en Mi Dinero"><i class="fas fa-plus"></i> Deuda</button>
            <button class="pr2-add-btn" id="pr2NewDineroGoal" style="--pr2-accent:#10b981" title="Crear objetivo en Mi Dinero"><i class="fas fa-plus"></i> Objetivo</button>
        `;

        return `
        <section class="pr2-section" style="--pr2-accent:${SECTION_COLORS.linked}">
            ${sectionHead(
                'linked',
                'PARTIDAS VINCULADAS (MI DINERO)',
                `${items.length} activas · ${fmtMoney(metrics.linkedBudgetTotal)}`,
                quickCreateBtns
            )}
            <div class="pr2-grid">
                ${cards || '<div class="pr2-empty">No hay partidas vinculadas al presupuesto en Mi Dinero. Activa «Añadir al Presupuesto» en tus monederos, deudas, préstamos, objetivos o pagos recurrentes.</div>'}
            </div>
        </section>`;
    }

    /* 4. Partidas propias del presupuesto */
    function renderCustomCategoriesSection(metrics, accIndex) {
        const cards = metrics.customCats.map(cat => {
            const budgeted = Number(cat.effectiveBudget || 0);
            const spent = Number(cat.spentAmount || 0);
            const remaining = round2(budgeted - spent);
            const pct = budgeted > 0 ? Math.min(100, Math.round((spent / budgeted) * 100)) : (spent > 0 ? 100 : 0);
            const isOver = budgeted > 0 && spent > budgeted;
            const acc = cat.accountId ? accIndex.byId.get(cat.accountId) : null;
            const hasSubcats = Array.isArray(cat.subcategories) && cat.subcategories.length > 0;
            const isExpanded = viewState.expandedIds.has(`custom:${cat.id}`);

            const subcatsHtml = hasSubcats ? `
                <div class="pr2-subcats ${isExpanded ? 'open' : ''}">
                    ${cat.subcategories.map(sub => {
                        const sv = getEffectiveVersion(sub, viewState.month);
                        const subBudget = round2(Number(sv.budgetAmount || 0));
                        const subSpent = round2(metrics.monthExpenses
                            .filter(e => e.targetKind === 'custom' && e.targetId === cat.id && e.subcategory === sub.name && e.status === 'pagado')
                            .reduce((s, e) => s + Number(e.amount || 0), 0));
                        return `
                        <div class="pr2-subcat-row">
                            <span class="pr2-subcat-name">${escapeHtml(sub.name)}</span>
                            <span class="pr2-subcat-amt">${fmtMoney(subSpent)} / ${fmtMoney(subBudget)}</span>
                        </div>`;
                    }).join('')}
                </div>` : '';

            return `
            <div class="pr2-card" style="--pr2-accent:${cat.color || '#0ea5e9'}">
                <div class="pr2-card-top">
                    ${hasSubcats
                        ? `<button class="pr2-expand-arrow ${isExpanded ? 'open' : ''}" data-toggle-expand="custom:${cat.id}"><i class="fas fa-caret-right"></i></button>`
                        : ''}
                    <span class="pr2-emoji">${renderIcon(cat.emoji || '🧾', 18)}</span>
                    <div style="flex:1;min-width:0">
                        <div class="pr2-card-title">${escapeHtml(cat.name)}</div>
                        <div class="pr2-card-meta">
                            <span><i class="fas fa-wallet"></i> ${escapeHtml(acc ? acc.name : 'Cualquier cuenta')}</span>
                        </div>
                    </div>
                </div>

                <div class="pr2-amt-row">
                    <div class="pr2-amt">${fmtMoney(budgeted)}</div>
                    <span class="pr2-chip ${isOver ? 'over' : ''}">${pct}%</span>
                </div>

                <div class="pr2-progress">
                    <div class="pr2-progress-fill ${isOver ? 'over' : ''}" style="width:${pct}%"></div>
                </div>
                <div class="pr2-progress-meta">
                    <span>Pagado: ${fmtMoney(spent)}</span>
                    <span>${remaining >= 0 ? `Disponible: ${fmtMoney(remaining)}` : `Exceso: ${fmtMoney(Math.abs(remaining))}`}</span>
                </div>

                ${subcatsHtml}

                <div class="pr2-card-actions">
                    <button class="pr2-mini-btn exec" data-custom-quick-exp="${cat.id}">
                        <i class="fas fa-plus"></i> Añadir gasto
                    </button>
                    <button class="pr2-mini-btn" data-edit-custom="${cat.id}" style="margin-left:auto">
                        <i class="fas fa-pen"></i> Editar
                    </button>
                </div>
            </div>`;
        }).join('');

        return `
        <section class="pr2-section" style="--pr2-accent:${SECTION_COLORS.custom}">
            ${sectionHead(
                'custom',
                'PARTIDAS PROPIAS DEL PRESUPUESTO',
                `${metrics.customCats.length} partidas · ${fmtMoney(metrics.customBudgetTotal)}`,
                `<button class="pr2-add-btn" id="pr2AddCustomCat" style="--pr2-accent:${SECTION_COLORS.custom}"><i class="fas fa-plus"></i> Nueva partida</button>`
            )}
            <div class="pr2-grid">
                ${cards || '<div class="pr2-empty">Crea partidas propias (Suministros, Ocio, Impuestos...) para controlar límites mensuales independientes.</div>'}
            </div>
        </section>`;
    }

    /* --------------------- COLUMNA DERECHA: GASTOS DEL MES --------------------- */
    function renderRight(metrics, accIndex) {
        const right = containerEl.querySelector('#pr2Right');
        if (!right) return;

        const q = viewState.searchQuery.trim().toLowerCase();
        const filteredExpenses = metrics.monthExpenses
            .filter(e => {
                if (viewState.expenseStatus === 'pending') return e.status !== 'pagado';
                if (viewState.expenseStatus === 'pagado') return e.status === 'pagado';
                return true;
            })
            .filter(e => !q || String(e.concept || '').toLowerCase().includes(q) || String(e.subcategory || '').toLowerCase().includes(q))
            .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

        const totalShown = round2(filteredExpenses.reduce((s, e) => s + Number(e.amount || 0), 0));

        const rows = filteredExpenses.map(exp => {
            const isPaid = exp.status === 'pagado';
            const acc = exp.accountId ? accIndex.byId.get(exp.accountId) : null;
            const targetBadge = resolveExpenseTargetLabel(exp);

            return `
            <div class="pr2-exp-row">
                <button class="pr2-exp-check ${isPaid ? 'paid' : ''}" data-toggle-expense="${exp.id}" title="${isPaid ? 'Pagado (clic para marcar pendiente)' : 'Marcar como pagado y descontar de cuenta'}">
                    <i class="fas ${isPaid ? 'fa-check' : 'fa-clock'}"></i>
                </button>
                <div class="pr2-exp-main" data-edit-expense="${exp.id}">
                    <div class="pr2-exp-concept ${isPaid ? 'paid' : ''}">${escapeHtml(exp.concept)}</div>
                    <div class="pr2-exp-sub">
                        ${fmtDate(exp.date)} · ${escapeHtml(acc ? acc.name : 'Sin cuenta')}
                        ${targetBadge ? ` · ${escapeHtml(targetBadge)}` : ''}
                        ${exp.subcategory ? ` (${escapeHtml(exp.subcategory)})` : ''}
                    </div>
                </div>
                <span class="pr2-exp-amt" style="color:${isPaid ? 'var(--text-muted)' : 'var(--danger)'}">−${fmtMoney(exp.amount)}</span>
            </div>`;
        }).join('');

        right.innerHTML = `
        <section class="pr2-section" style="--pr2-accent:${SECTION_COLORS.expenses}">
            ${sectionHead(
                'expenses',
                'Gastos del mes',
                `${filteredExpenses.length} · ${fmtMoney(totalShown)}`,
                `<button class="pr2-add-btn" id="pr2AddExpense" style="--pr2-accent:${SECTION_COLORS.expenses}"><i class="fas fa-plus"></i> Gasto</button>`
            )}
            <div class="pr2-card" style="--pr2-accent:${SECTION_COLORS.expenses};padding:14px">
                <div class="pr2-exp-filters">
                    <input class="pr2-input" id="pr2ExpSearch" placeholder="Buscar gasto o subcategoría..." value="${escapeHtml(viewState.searchQuery)}">
                    <select class="pr2-select" id="pr2ExpStatusFilter">
                        <option value="all" ${viewState.expenseStatus === 'all' ? 'selected' : ''}>Todos los estados</option>
                        <option value="pending" ${viewState.expenseStatus === 'pending' ? 'selected' : ''}>⏳ Previstos / Pendientes</option>
                        <option value="pagado" ${viewState.expenseStatus === 'pagado' ? 'selected' : ''}>✅ Pagados</option>
                    </select>
                </div>
                <div class="pr2-exp-list">
                    ${rows || '<div class="pr2-empty">No hay gastos registrados en este mes</div>'}
                </div>
            </div>
        </section>`;
    }

    function resolveExpenseTargetLabel(exp) {
        if (!exp || !exp.targetId) return '';
        if (exp.targetKind === 'custom') {
            const cat = data.categories.find(c => c.id === exp.targetId);
            return cat ? cat.name : '';
        }
        if (exp.targetKind === 'wallet' && window.DineroApp && typeof DineroApp.getState === 'function') {
            const st = DineroApp.getState();
            const w = (st.wallets || []).find(x => x.id === exp.targetId);
            return w ? `👛 ${w.name}` : '';
        }
        return '';
    }

    /* =========================================================
       DELEGACIÓN DE EVENTOS
       ========================================================= */
    let _keyboardBound = false;
    let _moduleSyncBound = false;

    function bindEvents() {
        if (!containerEl || containerEl.dataset.pr2Bound) return;
        containerEl.dataset.pr2Bound = '1';

        containerEl.addEventListener('click', (e) => {
            /* Navegación de meses */
            if (e.target.closest('#pr2PrevMonth')) {
                viewState.month = shiftMonthKey(viewState.month, -1);
                renderAll();
                return;
            }
            if (e.target.closest('#pr2NextMonth')) {
                viewState.month = shiftMonthKey(viewState.month, 1);
                renderAll();
                return;
            }
            if (e.target.closest('#pr2TodayMonth')) {
                viewState.month = currentMonthKey();
                renderAll();
                return;
            }

            /* Filtros globales */
            const accPill = e.target.closest('[data-acc-filter]');
            if (accPill) {
                viewState.accountId = accPill.dataset.accFilter;
                renderAll();
                return;
            }
            const srcPill = e.target.closest('[data-src-filter]');
            if (srcPill) {
                viewState.sourceFilter = srcPill.dataset.srcFilter;
                renderAll();
                return;
            }

            /* Copiar mes anterior */
            if (e.target.closest('#pr2CopyPrevMonth')) {
                copyFromPreviousMonth();
                return;
            }

            /* Botones de creación */
            if (e.target.closest('#pr2AddIncome')) { openIncomeModal(null); return; }
            if (e.target.closest('#pr2AddCustomCat')) { openCustomCategoryModal(null); return; }
            if (e.target.closest('#pr2AddExpense')) { openExpenseModal(null); return; }

            /* Creación directa en Mi Dinero */
            if (e.target.closest('#pr2NewDineroWallet') && window.DineroApp) { DineroApp.openWalletModal(); return; }
            if (e.target.closest('#pr2NewDineroDebt') && window.DineroApp) { DineroApp.openDebtModal(); return; }
            if (e.target.closest('#pr2NewDineroGoal') && window.DineroApp) { DineroApp.openGoalModal(); return; }

            /* Desplegar subcategorías */
            const expToggle = e.target.closest('[data-toggle-expand]');
            if (expToggle) {
                const key = expToggle.dataset.toggleExpand;
                if (viewState.expandedIds.has(key)) viewState.expandedIds.delete(key);
                else viewState.expandedIds.add(key);
                renderAll();
                return;
            }

            /* Acciones sobre partidas vinculadas a Mi Dinero */
            const payLinked = e.target.closest('[data-pay-linked]');
            if (payLinked) {
                const [type, id] = payLinked.dataset.payLinked.split('::');
                const defaultAmt = parseFloat(payLinked.dataset.defaultAmt) || 0;
                openPayLinkedModal(type, id, defaultAmt);
                return;
            }

            const walletSpendBtn = e.target.closest('[data-wallet-quick-spend]');
            if (walletSpendBtn) {
                const [walletId, subcat] = walletSpendBtn.dataset.walletQuickSpend.split('::');
                openExpenseModal(null, { targetKind: 'wallet', targetId: walletId, subcategory: subcat || '' });
                return;
            }

            const openDineroBtn = e.target.closest('[data-open-dinero]');
            if (openDineroBtn && window.DineroApp) {
                const [type, id] = openDineroBtn.dataset.openDinero.split('::');
                if (type === 'wallet') DineroApp.openWalletDetailModal(id);
                else if (type === 'debt') DineroApp.openDebtDetailModal(id);
                else if (type === 'loan') DineroApp.openLoanDetailModal(id);
                else if (type === 'goal') DineroApp.openGoalDetailModal(id);
                else if (type === 'recurring') DineroApp.openRecurringDetailModal(id);
                return;
            }

            /* Acciones sobre partidas propias */
            const quickCustomExp = e.target.closest('[data-custom-quick-exp]');
            if (quickCustomExp) {
                openExpenseModal(null, { targetKind: 'custom', targetId: quickCustomExp.dataset.customQuickExp });
                return;
            }
            const editCustomBtn = e.target.closest('[data-edit-custom]');
            if (editCustomBtn) {
                openCustomCategoryModal(editCustomBtn.dataset.editCustom);
                return;
            }

            /* Acciones sobre Ingresos */
            const toggleInc = e.target.closest('[data-toggle-income]');
            if (toggleInc) {
                toggleIncomeCollected(toggleInc.dataset.toggleIncome);
                return;
            }
            const editInc = e.target.closest('[data-edit-income]');
            if (editInc) {
                openIncomeModal(editInc.dataset.editIncome);
                return;
            }

            /* Acciones sobre Gastos */
            const toggleExp = e.target.closest('[data-toggle-expense]');
            if (toggleExp) {
                toggleExpensePaid(toggleExp.dataset.toggleExpense);
                return;
            }
            const editExp = e.target.closest('[data-edit-expense]');
            if (editExp) {
                openExpenseModal(editExp.dataset.editExpense);
                return;
            }
        });

        containerEl.addEventListener('change', (e) => {
            if (e.target && e.target.id === 'pr2MonthPicker' && e.target.value) {
                viewState.month = e.target.value;
                renderAll();
            } else if (e.target && e.target.id === 'pr2ExpStatusFilter') {
                viewState.expenseStatus = e.target.value;
                renderAll();
            }
        });

        containerEl.addEventListener('input', (e) => {
            if (e.target && e.target.id === 'pr2ExpSearch') {
                viewState.searchQuery = e.target.value;
                const accIndex = buildAccountIndex();
                const metrics = computeMonthMetrics(viewState.month, accIndex);
                renderRight(metrics, accIndex);
                const inp = containerEl.querySelector('#pr2ExpSearch');
                if (inp) {
                    inp.focus();
                    inp.setSelectionRange(inp.value.length, inp.value.length);
                }
            }
        });

        if (!_keyboardBound) {
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    const sub = document.getElementById('pr2SubModalRoot');
                    if (sub && sub.classList.contains('show')) closeSubModal();
                    else closeModal();
                }
            });
            _keyboardBound = true;
        }
    }

    function bindModuleChange() {
        if (_moduleSyncBound) return;
        document.addEventListener('app:module-changed', (e) => {
            const src = e.detail && e.detail.source;
            if (!src || src === 'presupuesto') return;
            if (containerEl && containerEl.isConnected) {
                try { renderAll(); } catch (err) {}
            }
        });
        _moduleSyncBound = true;
    }

    /* =========================================================
       ACCIONES DE NEGOCIO E INTEGRACIÓN CON MI DINERO
       ========================================================= */
    function copyFromPreviousMonth() {
        const prevMk = shiftMonthKey(viewState.month, -1);
        const curMk = viewState.month;
        let copied = 0;

        /* Copiar ingresos del mes anterior que no existan aún en el mes actual */
        const prevIncomes = data.incomes.filter(i => (i.month || String(i.date || '').slice(0, 7)) === prevMk);
        prevIncomes.forEach(inc => {
            const already = data.incomes.some(x =>
                (x.month || String(x.date || '').slice(0, 7)) === curMk &&
                x.concept.toLowerCase() === inc.concept.toLowerCase()
            );
            if (!already) {
                const day = String(inc.date || '2026-01-01').slice(8, 10) || '01';
                data.incomes.push({
                    id: uid('inc'),
                    concept: inc.concept,
                    amount: round2(inc.amount),
                    date: `${curMk}-${day}`,
                    month: curMk,
                    accountId: inc.accountId || null,
                    status: 'previsto',
                    category: inc.category || '',
                    note: inc.note || ''
                });
                copied++;
            }
        });

        /* Fijar versiones del mes anterior en categorías propias si no tienen versión propia */
        data.categories.forEach(cat => {
            if (!cat.versions) cat.versions = {};
            if (!cat.versions[curMk]) {
                const prevVer = getEffectiveVersion(cat, prevMk);
                cat.versions[curMk] = clone(prevVer);
                copied++;
            }
        });

        if (copied > 0) {
            saveData('copied-previous-month');
            renderAll();
            toast(`Copiados ${copied} elementos desde ${fmtMonthShort(prevMk)}`, 'success');
        } else {
            toast(`No había elementos nuevos que copiar de ${fmtMonthShort(prevMk)}`, 'info');
        }
    }

    function toggleIncomeCollected(incomeId) {
        const inc = data.incomes.find(x => x.id === incomeId);
        if (!inc) return;

        if (inc.status !== 'cobrado') {
            inc.status = 'cobrado';
            if (window.DineroApp && typeof DineroApp.registerExternalIncome === 'function') {
                DineroApp.registerExternalIncome({
                    amount: inc.amount,
                    date: inc.date || todayISO(),
                    concept: inc.concept,
                    accountId: inc.accountId || null,
                    module: 'Presupuesto',
                    category: inc.category || 'Ingresos',
                    link: { kind: 'income', id: inc.id }
                });
            } else if (inc.accountId) {
                const acc = getAccounts().find(a => a.id === inc.accountId);
                if (acc) acc.balance = round2(Number(acc.balance || 0) + Number(inc.amount || 0));
            }
            toast(`Ingreso «${inc.concept}» marcado como cobrado`, 'success');
        } else {
            inc.status = 'previsto';
            /* Revertir impacto en cuenta si existía movimiento vinculado */
            if (inc.accountId) {
                const acc = getAccounts().find(a => a.id === inc.accountId);
                if (acc) acc.balance = round2(Number(acc.balance || 0) - Number(inc.amount || 0));
            }
            toast(`Ingreso «${inc.concept}» vuelto a previsto`, 'info');
        }

        saveData('income-toggled');
        renderAll();
    }

    function toggleExpensePaid(expenseId) {
        const exp = data.expenses.find(x => x.id === expenseId);
        if (!exp) return;

        if (exp.status !== 'pagado') {
            exp.status = 'pagado';
            /* Si está asociado a un monedero (Wallet), registrar movimiento en el monedero */
            if (exp.targetKind === 'wallet' && exp.targetId && window.DineroApp && typeof DineroApp.addWalletMovement === 'function') {
                DineroApp.addWalletMovement(
                    exp.targetId,
                    round2(exp.amount),
                    'out',
                    exp.concept,
                    exp.date || todayISO(),
                    exp.subcategory || ''
                );
            } else if (window.DineroApp && typeof DineroApp.registerExternalExpense === 'function') {
                DineroApp.registerExternalExpense({
                    amount: exp.amount,
                    date: exp.date || todayISO(),
                    concept: exp.concept,
                    accountId: exp.accountId || null,
                    module: 'Presupuesto',
                    category: resolveExpenseTargetLabel(exp) || 'Presupuesto',
                    link: { kind: 'expense', id: exp.id }
                });
            } else if (exp.accountId) {
                const acc = getAccounts().find(a => a.id === exp.accountId);
                if (acc) acc.balance = round2(Number(acc.balance || 0) - Number(exp.amount || 0));
            }
            toast(`Gasto «${exp.concept}» pagado`, 'success');
        } else {
            exp.status = 'pendiente';
            if (exp.accountId && exp.targetKind !== 'wallet') {
                const acc = getAccounts().find(a => a.id === exp.accountId);
                if (acc) acc.balance = round2(Number(acc.balance || 0) + Number(exp.amount || 0));
            }
            toast(`Gasto «${exp.concept}» marcado como pendiente`, 'info');
        }

        saveData('expense-toggled');
        renderAll();
    }

    /* =========================================================
       SISTEMA DE MODALES (Sin alert ni confirm nativos)
       ========================================================= */
    function ensureModalRoot(rootId, isSub) {
        let root = document.getElementById(rootId);
        if (!root) {
            root = document.createElement('div');
            root.className = 'pr2-modal-backdrop' + (isSub ? ' sub' : '');
            root.id = rootId;
            document.body.appendChild(root);
        }
        if (!root.dataset.bound) {
            root.dataset.bound = '1';
            root.addEventListener('click', (e) => {
                if (e.target === root) {
                    if (isSub) closeSubModal();
                    else closeModal();
                }
            });
        }
        return root;
    }

    function openModal(titleHtml, bodyHtml, footHtml) {
        const root = ensureModalRoot('pr2ModalRoot', false);
        root.innerHTML = `
            <div class="pr2-modal" role="dialog" aria-modal="true">
                <div class="pr2-modal-head">
                    <div class="pr2-modal-title">${titleHtml}</div>
                    <button class="pr2-modal-close" id="pr2ModalX"><i class="fas fa-times"></i></button>
                </div>
                <div class="pr2-modal-body">${bodyHtml}</div>
                <div class="pr2-modal-foot">${footHtml}</div>
            </div>`;
        (window.requestAnimationFrame || (cb => setTimeout(cb, 16)))(() => root.classList.add('show'));
        root.querySelector('#pr2ModalX').onclick = closeModal;
        return root.querySelector('.pr2-modal-body');
    }

    function closeModal() {
        closeSubModal();
        const root = document.getElementById('pr2ModalRoot');
        if (!root) return;
        root.classList.remove('show');
        setTimeout(() => { if (!root.classList.contains('show')) root.innerHTML = ''; }, 220);
    }

    function openSubModal(titleHtml, bodyHtml, footHtml) {
        const root = ensureModalRoot('pr2SubModalRoot', true);
        root.innerHTML = `
            <div class="pr2-modal" role="dialog" aria-modal="true">
                <div class="pr2-modal-head">
                    <div class="pr2-modal-title">${titleHtml}</div>
                    <button class="pr2-modal-close" id="pr2SubModalX"><i class="fas fa-times"></i></button>
                </div>
                <div class="pr2-modal-body">${bodyHtml}</div>
                <div class="pr2-modal-foot">${footHtml}</div>
            </div>`;
        (window.requestAnimationFrame || (cb => setTimeout(cb, 16)))(() => root.classList.add('show'));
        root.querySelector('#pr2SubModalX').onclick = closeSubModal;
        return root.querySelector('.pr2-modal-body');
    }

    function closeSubModal() {
        const root = document.getElementById('pr2SubModalRoot');
        if (!root) return;
        root.classList.remove('show');
        setTimeout(() => { if (!root.classList.contains('show')) root.innerHTML = ''; }, 220);
    }

    function confirmModal(message, onConfirm) {
        const body = openSubModal(
            `<span class="pr2-badge" style="--pr2-accent:#ef4444;background:#ef4444">⚠️</span> Confirmar acción`,
            `<div style="font-size:13px">${escapeHtml(message)}</div>`,
            `<button class="btn btn-secondary" id="pr2ConfNo">Cancelar</button>
             <button class="btn" id="pr2ConfYes" style="background:var(--danger);color:#fff;border-color:var(--danger)"><i class="fas fa-trash"></i> Eliminar</button>`
        );
        body.parentElement.querySelector('#pr2ConfNo').onclick = closeSubModal;
        body.parentElement.querySelector('#pr2ConfYes').onclick = () => {
            closeSubModal();
            onConfirm();
        };
    }

    const fieldHtml = (label, inner) => `<div class="pr2-field"><label>${label}</label>${inner}</div>`;
    const inputHtml = (id, opts = {}) => `<input class="pr2-input" id="${id}" ${Object.entries(opts).map(([k, v]) => `${k}="${escapeHtml(v)}"`).join(' ')}>`;
    const selectHtml = (id, options, value) => `<select class="pr2-select" id="${id}">${options.map(o => `<option value="${escapeHtml(o.v)}" ${String(o.v) === String(value) ? 'selected' : ''}>${escapeHtml(o.l)}</option>`).join('')}</select>`;

    /* =========================================================
       MODAL: EJECUTAR / PAGAR PARTIDA VINCULADA A MI DINERO
       ========================================================= */
    function openPayLinkedModal(type, id, defaultAmt) {
        const linkedItems = getLinkedDineroItems(viewState.month);
        const item = linkedItems.find(x => x.type === type && x.id === id);
        if (!item) return;

        const subs = item.subcategories || [];
        const subField = subs.length > 0
            ? fieldHtml('Subcategoría (opcional)', selectHtml('pr2PaySub', [{ v: '', l: '— General —' }].concat(subs.map(s => ({ v: s.name, l: s.name }))), ''))
            : '';

        const body = openModal(
            `<span class="pr2-badge" style="background:${item.typeBadgeColor}">${renderIcon(item.icon, 16)}</span> Ejecutar · ${escapeHtml(item.name)}`,
            `
            <div style="font-size:12.5px;color:var(--text-secondary)">
                Se registrará directamente en <strong>Mi Dinero</strong> (${escapeHtml(item.typeLabel)}) y actualizará la cuenta <strong>${escapeHtml(item.accountName)}</strong>.
            </div>
            ${fieldHtml('Importe (€)', inputHtml('pr2PayAmt', { type: 'number', step: '0.01', min: '0.01', value: round2(defaultAmt || item.budgetAmount || 0) }))}
            ${subField}
            `,
            `<button class="btn btn-secondary" id="pr2PayCancel">Cancelar</button>
             <button class="btn btn-primary" id="pr2PayConfirm"><i class="fas fa-check"></i> Confirmar ejecución</button>`
        );

        body.parentElement.querySelector('#pr2PayCancel').onclick = closeModal;
        body.parentElement.querySelector('#pr2PayConfirm').onclick = () => {
            const amt = round2(parseFloat(body.querySelector('#pr2PayAmt').value));
            if (isNaN(amt) || amt <= 0) {
                toast('Introduce un importe válido', 'error');
                return;
            }
            const subcatEl = body.querySelector('#pr2PaySub');
            const subcat = subcatEl ? subcatEl.value : '';

            if (window.DineroApp && typeof DineroApp.payBudgetItem === 'function') {
                DineroApp.payBudgetItem(item.id, item.type, amt, subcat);
            }
            closeModal();
            renderAll();
            toast(`Ejecutado ${fmtMoney(amt)} en «${item.name}»`, 'success');
        };
    }

    /* =========================================================
       MODAL: INGRESO DEL PRESUPUESTO
       ========================================================= */
    function openIncomeModal(editId) {
        const inc = editId ? data.incomes.find(x => x.id === editId) : null;
        const accOpts = [{ v: '', l: '— Sin cuenta —' }].concat(getAccounts().map(a => ({ v: a.id, l: a.name })));
        const defaultDate = inc ? inc.date : (viewState.month === currentMonthKey() ? todayISO() : `${viewState.month}-01`);

        const body = openModal(
            `<span class="pr2-badge" style="background:#10b981">💰</span> ${inc ? 'Editar ingreso' : 'Nuevo ingreso del mes'}`,
            `
            ${fieldHtml('Concepto', inputHtml('pr2IncConcept', { value: inc ? inc.concept : '', placeholder: 'Ej. Nómina, Pagas extras, Devolución...' }))}
            <div class="pr2-row2">
                ${fieldHtml('Importe (€)', inputHtml('pr2IncAmt', { type: 'number', step: '0.01', min: '0', value: inc ? inc.amount : '' }))}
                ${fieldHtml('Fecha prevista', inputHtml('pr2IncDate', { type: 'date', value: defaultDate }))}
            </div>
            <div class="pr2-row2">
                ${fieldHtml('Cuenta destino', selectHtml('pr2IncAcc', accOpts, inc ? (inc.accountId || '') : (getAccounts()[0]?.id || '')))}
                ${fieldHtml('Estado', selectHtml('pr2IncStatus', [{ v: 'previsto', l: '⏳ Previsto' }, { v: 'cobrado', l: '✅ Cobrado' }], inc ? inc.status : 'previsto'))}
            </div>
            ${fieldHtml('Categoría / Nota', inputHtml('pr2IncCat', { value: inc ? (inc.category || '') : '', placeholder: 'Ej. Salario principal' }))}
            `,
            `${inc ? '<button class="pr2-danger-link" id="pr2IncDel">Eliminar</button>' : ''}
             <button class="btn btn-secondary" id="pr2IncCancel">Cancelar</button>
             <button class="btn btn-primary" id="pr2IncSave"><i class="fas fa-save"></i> Guardar</button>`
        );

        body.parentElement.querySelector('#pr2IncCancel').onclick = closeModal;
        body.parentElement.querySelector('#pr2IncSave').onclick = () => {
            const concept = body.querySelector('#pr2IncConcept').value.trim();
            const amount = round2(parseFloat(body.querySelector('#pr2IncAmt').value));
            const date = body.querySelector('#pr2IncDate').value || defaultDate;
            const accountId = body.querySelector('#pr2IncAcc').value || null;
            const status = body.querySelector('#pr2IncStatus').value;
            const category = body.querySelector('#pr2IncCat').value.trim();

            if (!concept || isNaN(amount) || amount <= 0) {
                toast('Completa el concepto y un importe válido', 'error');
                return;
            }

            const month = date.slice(0, 7);

            if (inc) {
                const wasCollected = inc.status === 'cobrado';
                Object.assign(inc, { concept, amount, date, month, accountId, status, category });
                if (!wasCollected && status === 'cobrado' && window.DineroApp && typeof DineroApp.registerExternalIncome === 'function') {
                    DineroApp.registerExternalIncome({
                        amount, date, concept, accountId, module: 'Presupuesto', category: category || 'Ingresos',
                        link: { kind: 'income', id: inc.id }
                    });
                }
                toast('Ingreso actualizado', 'success');
            } else {
                const newInc = {
                    id: uid('inc'),
                    concept,
                    amount,
                    date,
                    month,
                    accountId,
                    status,
                    category
                };
                data.incomes.push(newInc);
                if (status === 'cobrado' && window.DineroApp && typeof DineroApp.registerExternalIncome === 'function') {
                    DineroApp.registerExternalIncome({
                        amount, date, concept, accountId, module: 'Presupuesto', category: category || 'Ingresos',
                        link: { kind: 'income', id: newInc.id }
                    });
                }
                toast('Ingreso añadido', 'success');
            }

            saveData('income-saved');
            closeModal();
            renderAll();
        };

        if (inc) {
            body.parentElement.querySelector('#pr2IncDel').onclick = () => {
                confirmModal(`¿Eliminar el ingreso «${inc.concept}»?`, () => {
                    data.incomes = data.incomes.filter(x => x.id !== inc.id);
                    saveData('income-deleted');
                    closeModal();
                    renderAll();
                    toast('Ingreso eliminado', 'info');
                });
            };
        }
    }

    /* =========================================================
       MODAL: PARTIDA PROPIA DEL PRESUPUESTO
       ========================================================= */
    const CAT_EMOJIS = ['🧾', '💡', '🏠', '🛒', '🚗', '🍽️', '🎬', '🏥', '📚', '🐾', '🎁', '🛡️'];

    function openCustomCategoryModal(editId) {
        const cat = editId ? data.categories.find(x => x.id === editId) : null;
        const accOpts = [{ v: '', l: '— Cualquier cuenta —' }].concat(getAccounts().map(a => ({ v: a.id, l: a.name })));
        const mk = viewState.month;
        const curVersion = cat ? getEffectiveVersion(cat, mk) : { budgetAmount: 0, subcategories: [] };
        const initialSubs = clone(cat ? (cat.subcategories || []) : []);

        const body = openModal(
            `<span class="pr2-badge" style="background:#0ea5e9">${cat ? renderIcon(cat.emoji, 16) : '🧾'}</span> ${cat ? 'Editar partida' : 'Nueva partida de presupuesto'}`,
            `
            ${fieldHtml('Icono', `
                <div class="pr2-emoji-picker" id="pr2CatEmojis">
                    ${CAT_EMOJIS.map(em => `<button type="button" class="pr2-emoji-opt ${(cat ? cat.emoji : '🧾') === em ? 'sel' : ''}" data-em="${em}">${em}</button>`).join('')}
                </div>
            `)}
            ${fieldHtml('Nombre de la partida', inputHtml('pr2CatName', { value: cat ? cat.name : '', placeholder: 'Ej. Suministros hogar, Ocio fin de semana...' }))}
            <div class="pr2-row2">
                ${fieldHtml(`Presupuesto (${fmtMonthShort(mk)}) (€)`, inputHtml('pr2CatBudget', { type: 'number', step: '0.01', min: '0', value: curVersion.budgetAmount || '' }))}
                ${fieldHtml('Cuenta asociada', selectHtml('pr2CatAcc', accOpts, cat ? (cat.accountId || '') : ''))}
            </div>
            <div style="border-top:1px dashed var(--border);padding-top:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                    <span style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--text-muted)">Subcategorías (opcional)</span>
                    <button type="button" class="pr2-mini-btn" id="pr2CatAddSub"><i class="fas fa-plus"></i> Añadir</button>
                </div>
                <div id="pr2CatSubList"></div>
            </div>
            `,
            `${cat ? '<button class="pr2-danger-link" id="pr2CatDel">Eliminar</button>' : ''}
             <button class="btn btn-secondary" id="pr2CatCancel">Cancelar</button>
             <button class="btn btn-primary" id="pr2CatSave"><i class="fas fa-save"></i> Guardar</button>`
        );

        let selectedEmoji = cat ? (cat.emoji || '🧾') : '🧾';
        body.querySelector('#pr2CatEmojis').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-em]');
            if (!btn) return;
            selectedEmoji = btn.dataset.em;
            body.querySelectorAll('#pr2CatEmojis .pr2-emoji-opt').forEach(b => b.classList.toggle('sel', b === btn));
        });

        const subListEl = body.querySelector('#pr2CatSubList');
        function renderSubRows() {
            if (!initialSubs.length) {
                subListEl.innerHTML = '<div style="font-size:11.5px;color:var(--text-muted)">Sin subcategorías</div>';
                return;
            }
            subListEl.innerHTML = initialSubs.map((s, idx) => {
                const sv = getEffectiveVersion(s, mk);
                return `
                <div class="pr2-subcat-editor-row" data-sub-idx="${idx}">
                    <input class="sub-name" placeholder="Nombre" value="${escapeHtml(s.name || '')}">
                    <input class="sub-amt" type="number" step="0.01" min="0" placeholder="€" value="${Number(sv.budgetAmount || 0)}">
                    <button type="button" class="del" data-del-sub="${idx}"><i class="fas fa-times"></i></button>
                </div>`;
            }).join('');
        }

        subListEl.addEventListener('input', (e) => {
            const row = e.target.closest('[data-sub-idx]');
            if (!row) return;
            const idx = Number(row.dataset.subIdx);
            if (!initialSubs[idx]) return;
            if (e.target.classList.contains('sub-name')) initialSubs[idx].name = e.target.value;
            if (e.target.classList.contains('sub-amt')) {
                const v = round2(parseFloat(e.target.value) || 0);
                initialSubs[idx].budgetAmount = v;
                if (!initialSubs[idx].versions) initialSubs[idx].versions = {};
                initialSubs[idx].versions[mk] = { budgetAmount: v };
            }
        });

        subListEl.addEventListener('click', (e) => {
            const delBtn = e.target.closest('[data-del-sub]');
            if (delBtn) {
                initialSubs.splice(Number(delBtn.dataset.delSub), 1);
                renderSubRows();
            }
        });

        body.querySelector('#pr2CatAddSub').onclick = () => {
            initialSubs.push({
                id: uid('psub'),
                name: '',
                budgetAmount: 0,
                versions: { [mk]: { budgetAmount: 0 } }
            });
            renderSubRows();
        };
        renderSubRows();

        body.parentElement.querySelector('#pr2CatCancel').onclick = closeModal;
        body.parentElement.querySelector('#pr2CatSave').onclick = () => {
            const name = body.querySelector('#pr2CatName').value.trim();
            if (!name) {
                toast('La partida necesita un nombre', 'error');
                return;
            }
            const cleanSubs = initialSubs.filter(s => String(s.name || '').trim() !== '').map(s => {
                const sv = getEffectiveVersion(s, mk);
                const amt = round2(Number(sv.budgetAmount || s.budgetAmount || 0));
                return {
                    id: s.id || uid('psub'),
                    name: s.name.trim(),
                    budgetAmount: amt,
                    versions: { ...(s.versions || {}), [mk]: { budgetAmount: amt } }
                };
            });

            const manualBudget = round2(parseFloat(body.querySelector('#pr2CatBudget').value) || 0);
            const finalBudget = cleanSubs.length > 0
                ? round2(cleanSubs.reduce((sum, s) => sum + s.budgetAmount, 0))
                : manualBudget;

            const accountId = body.querySelector('#pr2CatAcc').value || null;

            if (cat) {
                cat.emoji = selectedEmoji;
                cat.name = name;
                cat.accountId = accountId;
                cat.subcategories = cleanSubs;
                if (!cat.versions) cat.versions = {};
                cat.versions[mk] = {
                    budgetAmount: finalBudget,
                    subcategories: cleanSubs.map(s => ({ id: s.id, name: s.name, budgetAmount: s.budgetAmount }))
                };
                if (mk === currentMonthKey()) cat.budgetAmount = finalBudget;
                toast('Partida actualizada', 'success');
            } else {
                data.categories.push({
                    id: uid('pcat'),
                    emoji: selectedEmoji,
                    name,
                    color: '#0ea5e9',
                    accountId,
                    budgetAmount: finalBudget,
                    versions: {
                        [mk]: {
                            budgetAmount: finalBudget,
                            subcategories: cleanSubs.map(s => ({ id: s.id, name: s.name, budgetAmount: s.budgetAmount }))
                        }
                    },
                    subcategories: cleanSubs
                });
                toast('Partida creada', 'success');
            }

            saveData('custom-category-saved');
            closeModal();
            renderAll();
        };

        if (cat) {
            body.parentElement.querySelector('#pr2CatDel').onclick = () => {
                confirmModal(`¿Eliminar la partida «${cat.name}»?`, () => {
                    data.categories = data.categories.filter(x => x.id !== cat.id);
                    saveData('custom-category-deleted');
                    closeModal();
                    renderAll();
                    toast('Partida eliminada', 'info');
                });
            };
        }
    }

    /* =========================================================
       MODAL: GASTO DEL PRESUPUESTO
       ========================================================= */
    function openExpenseModal(editId, preset) {
        const exp = editId ? data.expenses.find(x => x.id === editId) : null;
        const p = preset || {};
        const accOpts = [{ v: '', l: '— Sin cuenta —' }].concat(getAccounts().map(a => ({ v: a.id, l: a.name })));

        /* Opciones de destino: Partida propia o Monedero de Mi Dinero */
        const targetOptions = [{ v: 'none::', l: '— Gasto general del mes —' }];
        data.categories.forEach(c => {
            targetOptions.push({ v: `custom::${c.id}`, l: `🧾 ${c.name} (Partida propia)` });
        });
        if (window.DineroApp && typeof DineroApp.getState === 'function') {
            (DineroApp.getState().wallets || []).forEach(w => {
                targetOptions.push({ v: `wallet::${w.id}`, l: `👛 ${w.name} (Monedero)` });
            });
        }

        const initialTargetVal = exp
            ? `${exp.targetKind || 'none'}::${exp.targetId || ''}`
            : `${p.targetKind || 'none'}::${p.targetId || ''}`;
        const defaultDate = exp ? exp.date : (viewState.month === currentMonthKey() ? todayISO() : `${viewState.month}-01`);

        const body = openModal(
            `<span class="pr2-badge" style="background:#f59e0b">🛒</span> ${exp ? 'Editar gasto' : 'Nuevo gasto del mes'}`,
            `
            ${fieldHtml('Concepto', inputHtml('pr2ExpConcept', { value: exp ? exp.concept : '', placeholder: 'Ej. Factura luz, Compra supermercado...' }))}
            <div class="pr2-row2">
                ${fieldHtml('Importe (€)', inputHtml('pr2ExpAmt', { type: 'number', step: '0.01', min: '0', value: exp ? exp.amount : '' }))}
                ${fieldHtml('Fecha', inputHtml('pr2ExpDate', { type: 'date', value: defaultDate }))}
            </div>
            ${fieldHtml('Asignar a partida / monedero', selectHtml('pr2ExpTarget', targetOptions, initialTargetVal))}
            <div id="pr2ExpSubWrap"></div>
            <div class="pr2-row2">
                ${fieldHtml('Cuenta de cargo', selectHtml('pr2ExpAcc', accOpts, exp ? (exp.accountId || '') : (getAccounts()[0]?.id || '')))}
                ${fieldHtml('Estado', selectHtml('pr2ExpStatus', [
                    { v: 'previsto', l: '📅 Previsto' },
                    { v: 'pendiente', l: '⏳ Pendiente' },
                    { v: 'pagado', l: '✅ Pagado' }
                ], exp ? exp.status : 'pendiente'))}
            </div>
            `,
            `${exp ? '<button class="pr2-danger-link" id="pr2ExpDel">Eliminar</button>' : ''}
             <button class="btn btn-secondary" id="pr2ExpCancel">Cancelar</button>
             <button class="btn btn-primary" id="pr2ExpSave"><i class="fas fa-save"></i> Guardar</button>`
        );

        const targetSel = body.querySelector('#pr2ExpTarget');
        const subWrap = body.querySelector('#pr2ExpSubWrap');
        let currentSub = exp ? (exp.subcategory || '') : (p.subcategory || '');

        function updateSubcategoryField() {
            const [kind, tid] = targetSel.value.split('::');
            let subs = [];
            if (kind === 'custom') {
                const cat = data.categories.find(c => c.id === tid);
                subs = cat ? (cat.subcategories || []) : [];
            } else if (kind === 'wallet' && window.DineroApp && typeof DineroApp.getState === 'function') {
                const w = (DineroApp.getState().wallets || []).find(x => x.id === tid);
                subs = w ? (w.subcategories || []) : [];
            }

            if (subs.length > 0) {
                subWrap.innerHTML = fieldHtml(
                    'Subcategoría',
                    selectHtml('pr2ExpSub', [{ v: '', l: '— General —' }].concat(subs.map(s => ({ v: s.name, l: s.name }))), currentSub)
                );
            } else {
                subWrap.innerHTML = '';
            }
        }

        targetSel.addEventListener('change', () => {
            currentSub = '';
            updateSubcategoryField();
        });
        updateSubcategoryField();

        body.parentElement.querySelector('#pr2ExpCancel').onclick = closeModal;
        body.parentElement.querySelector('#pr2ExpSave').onclick = () => {
            const concept = body.querySelector('#pr2ExpConcept').value.trim();
            const amount = round2(parseFloat(body.querySelector('#pr2ExpAmt').value));
            const date = body.querySelector('#pr2ExpDate').value || defaultDate;
            const [targetKind, targetId] = targetSel.value.split('::');
            const subEl = body.querySelector('#pr2ExpSub');
            const subcategory = subEl ? subEl.value : '';
            const accountId = body.querySelector('#pr2ExpAcc').value || null;
            const status = body.querySelector('#pr2ExpStatus').value;

            if (!concept || isNaN(amount) || amount <= 0) {
                toast('Introduce concepto e importe válido', 'error');
                return;
            }

            const month = date.slice(0, 7);

            if (exp) {
                const wasPaid = exp.status === 'pagado';
                Object.assign(exp, { concept, amount, date, month, targetKind, targetId, subcategory, accountId, status });
                if (!wasPaid && status === 'pagado') {
                    executePaidExpenseEffect(exp);
                }
                toast('Gasto actualizado', 'success');
            } else {
                const newExp = {
                    id: uid('exp'),
                    concept,
                    amount,
                    date,
                    month,
                    targetKind,
                    targetId,
                    subcategory,
                    accountId,
                    status
                };
                data.expenses.push(newExp);
                if (status === 'pagado') {
                    executePaidExpenseEffect(newExp);
                }
                toast('Gasto registrado', 'success');
            }

            saveData('expense-saved');
            closeModal();
            renderAll();
        };

        if (exp) {
            body.parentElement.querySelector('#pr2ExpDel').onclick = () => {
                confirmModal(`¿Eliminar el gasto «${exp.concept}»?`, () => {
                    data.expenses = data.expenses.filter(x => x.id !== exp.id);
                    saveData('expense-deleted');
                    closeModal();
                    renderAll();
                    toast('Gasto eliminado', 'info');
                });
            };
        }
    }

    function executePaidExpenseEffect(exp) {
        if (exp.targetKind === 'wallet' && exp.targetId && window.DineroApp && typeof DineroApp.addWalletMovement === 'function') {
            DineroApp.addWalletMovement(
                exp.targetId,
                round2(exp.amount),
                'out',
                exp.concept,
                exp.date || todayISO(),
                exp.subcategory || ''
            );
        } else if (window.DineroApp && typeof DineroApp.registerExternalExpense === 'function') {
            DineroApp.registerExternalExpense({
                amount: exp.amount,
                date: exp.date || todayISO(),
                concept: exp.concept,
                accountId: exp.accountId || null,
                module: 'Presupuesto',
                category: resolveExpenseTargetLabel(exp) || 'Presupuesto',
                link: { kind: 'expense', id: exp.id }
            });
        }
    }

    function toast(msg, type = 'success') {
        if (window.App && typeof App.showToast === 'function') {
            App.showToast(msg, type);
        }
    }

    /* =========================================================
       API PÚBLICA DEL MÓDULO
       ========================================================= */
    function init() {
        bindModuleChange();
        syncAppExpenses();
    }

    function onThemeChange() {}

    return {
        render,
        init,
        onThemeChange,
        reloadFromStorage: () => {
            data = loadData();
            syncAppExpenses();
        },
        getState: () => clone(data),
        getMonthMetrics: (mk) => computeMonthMetrics(mk || viewState.month)
    };
})();

if (window.App) {
    App.registerSection('presupuesto', PresupuestoApp);
    App.registerModule('presupuesto', PresupuestoApp);
}
window.PresupuestoApp = PresupuestoApp;