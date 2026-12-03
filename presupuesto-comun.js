/* =============================================================================
   PRESUPUESTO-COMUN.JS · v30.1 — Sincronizado con Dinero v4.4
   - Restaurada la regla estricta "Enviar al presupuesto" (includeInBudget) en todas
     las categorías (incluyendo Wallets y subcategorías) y panel rápido de gestión
   - Ticks de pago directo: igualan gasto real al presupuesto y registran movimiento
   - KPIs simplificados (Presupuesto Total y Saldo Real Cuentas)
   - Panel Groceries & Leisure por semanas limpio (sin resumen superior, sin chinchetas,
     sin botón lateral de mover; gestión completa al abrir cada semana)
   - Soporte completo para Debts con saldo con signo y subcategorías programadas de Wallets
   ============================================================================= */
const BudgetApp = (function () {
    'use strict';

    const FIRST_MONTH = '2026-11';
    const FIRST_WEEK_START = '2026-11-02'; // Lunes 2 de noviembre de 2026

    function data() { return App.data; }

    function round2(n) {
        return Math.round((Number(n) || 0) * 100) / 100;
    }

    function uid(prefix) {
        return prefix + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36);
    }

    function localTodayISO() {
        const d = new Date();
        const p = x => String(x).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }

    function currentMk() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    /* Suma días a una fecha ISO YYYY-MM-DD usando mediodía local para evitar desfases horarios */
    function addDaysISO(iso, days) {
        const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
        const dt = new Date(y, m - 1, d + Number(days || 0), 12, 0, 0);
        const p = x => String(x).padStart(2, '0');
        return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
    }

    function addMonthsISO(iso, months) {
        const [y, m, d] = String(iso || localTodayISO()).slice(0, 10).split('-').map(Number);
        const dt = new Date(y, (m - 1) + Number(months || 0), d, 12, 0, 0);
        const p = x => String(x).padStart(2, '0');
        return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
    }

    function nextMonthKey(mk) {
        let [y, m] = String(mk).split('-').map(Number);
        m++;
        if (m > 12) { m = 1; y++; }
        return `${y}-${String(m).padStart(2, '0')}`;
    }

    function prevMonthKey(mk) {
        let [y, m] = String(mk).split('-').map(Number);
        m--;
        if (m < 1) { m = 12; y--; }
        return `${y}-${String(m).padStart(2, '0')}`;
    }

    let currentPeriod = currentMk();
    if (currentPeriod < FIRST_MONTH) currentPeriod = FIRST_MONTH;

    let containerEl = null;
    let _moduleChangeBound = false;
    let _tickBusy = false;

    /* Categorías cuyas subcategorías el usuario ha ocultado manualmente (por defecto todas visibles) */
    const collapsedCategories = new Set();

    /* =========================================================
       ESTILOS AUXILIARES (2 KPIs y tabla semanal de 4 columnas)
       ========================================================= */
    function injectModuleStyles() {
        if (!window.App || typeof App.injectStylesheet !== 'function') return;
        App.injectStylesheet('presupuesto-comun-v30-styles', `
            .pc-kpis-v4.pc-kpis-2col {
                grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            }
            @media (max-width: 680px) {
                .pc-kpis-v4.pc-kpis-2col {
                    grid-template-columns: 1fr !important;
                }
            }
            .pc-week-list.pc-week-4col .pc-week-row {
                grid-template-columns: minmax(82px, 1.05fr) minmax(112px, 1.35fr) minmax(88px, 1fr) minmax(82px, 0.95fr) !important;
            }
            .pc-stb-group {
                margin-bottom: 14px;
            }
            .pc-stb-group-title {
                font-size: 11px;
                font-weight: 800;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                color: var(--text-muted);
                margin-bottom: 6px;
                padding-bottom: 4px;
                border-bottom: 1px solid var(--border);
                display: flex;
                align-items: center;
                justify-content: space-between;
            }
            .pc-stb-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                padding: 8px 10px;
                border-radius: 8px;
                background: var(--bg);
                border: 1px solid var(--border);
                margin-bottom: 6px;
            }
            .pc-stb-row.is-sub {
                margin-left: 20px;
                padding: 6px 10px;
                background: transparent;
                border-style: dashed;
            }
            .pc-switch {
                position: relative;
                display: inline-block;
                width: 38px;
                height: 22px;
                flex-shrink: 0;
                cursor: pointer;
            }
            .pc-switch input {
                opacity: 0;
                width: 0;
                height: 0;
            }
            .pc-switch-slider {
                position: absolute;
                inset: 0;
                background: var(--border);
                border-radius: 999px;
                transition: background 0.18s ease;
            }
            .pc-switch-slider::before {
                content: '';
                position: absolute;
                height: 16px;
                width: 16px;
                left: 3px;
                top: 3px;
                background: #fff;
                border-radius: 50%;
                transition: transform 0.18s ease;
                box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
            }
            .pc-switch input:checked + .pc-switch-slider {
                background: var(--primary, #2563eb);
            }
            .pc-switch input:checked + .pc-switch-slider::before {
                transform: translateX(16px);
            }
        `);
    }

    /* =========================================================
       HELPERS BÁSICOS
       ========================================================= */
    function focusInput(inp) {
        if (!inp) return;
        requestAnimationFrame(() => { inp.focus(); inp.select(); });
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function fmt(n) {
        return App.formatCurrency(Number(n) || 0);
    }

    function badge(text, cls) {
        return `<span class="pc-badge ${cls || 'pc-badge-gray'}">${text}</span>`;
    }

    function shortDate(iso) {
        if (!iso) return '—';
        const clean = String(iso).slice(0, 10);
        const d = new Date(clean + 'T00:00:00');
        return isNaN(d) ? '—' : d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
    }

    function getAccounts() {
        return (window.App && typeof App.getAccounts === 'function')
            ? App.getAccounts()
            : (data().accounts || []);
    }

    function renderIcon(icon, size) {
        if (icon == null || icon === '') return '';
        const s = String(icon).trim();
        const sz = size || 16;
        if (/^(https?:|data:|\/)/.test(s)) {
            return `<img src="${esc(s)}" alt="" style="width:${sz}px;height:${sz}px;object-fit:contain;vertical-align:middle;border-radius:4px;display:inline-block">`;
        }
        return esc(s);
    }

    /* Resuelve la cuenta bancaria asociada a cualquier entidad de Dinero */
    function resolveItemAccount(item) {
        if (!item) return null;
        const accounts = getAccounts();
        if (item.accountId) {
            const byId = accounts.find(a => a.id === item.accountId);
            if (byId) return byId;
        }
        if (item.accountName) {
            const needle = String(item.accountName).trim().toLowerCase();
            const exact = accounts.find(a => String(a.name || '').trim().toLowerCase() === needle);
            if (exact) return exact;
            const firstWord = needle.split(' ')[0];
            if (firstWord) {
                return accounts.find(a => String(a.name || '').toLowerCase().includes(firstWord)) || null;
            }
        }
        return null;
    }

    function resolveSubAccount(parentItem, sub) {
        if (sub && (sub.accountId || sub.accountName)) {
            const own = resolveItemAccount(sub);
            if (own) return own;
        }
        return resolveItemAccount(parentItem);
    }

    function itemBelongsToAccount(item, accId) {
        const acc = resolveItemAccount(item);
        return !!(acc && acc.id === accId);
    }

    /* =========================================================
       ACCESO A DINERO v4.4 Y CÁLCULO DE PRESUPUESTOS / GASTOS
       ========================================================= */
    function getDinero() {
        return (window.App && typeof App.getDineroData === 'function')
            ? App.getDineroData()
            : null;
    }

    function persistDineroAndSync(d, reason) {
        if (!d) return;
        if (window.App && typeof App.saveStored === 'function') {
            App.saveStored('finanzas_dinero_v2', d);
        }
        if (window.App && typeof App.saveData === 'function') {
            App.saveData();
        }
        if (window.DineroApp && typeof window.DineroApp.reloadFromStorage === 'function') {
            window.DineroApp.reloadFromStorage();
        }
        if (window.App && typeof App.notifyModuleChange === 'function') {
            App.notifyModuleChange('presupuesto-comun', { reason: reason || 'updated', reloadFromStorage: true });
        }
    }

    /** Recalcula totales de una ficha de Deuda (compatible con dinero_2.js v4.4) */
    function recalcDebtTotals(debt) {
        if (!debt) return;
        const entries = Array.isArray(debt.entries) ? debt.entries : [];
        const totalAgainst = round2(entries
            .filter(e => e.entryType === 'against' || e.entryType === 'charge')
            .reduce((s, e) => s + (Number(e.amount) || 0), 0));
        const totalFavor = round2(entries
            .filter(e => e.entryType === 'favor' || e.entryType === 'payment')
            .reduce((s, e) => s + (Number(e.amount) || 0), 0));
        const netBalance = round2(totalFavor - totalAgainst);

        debt.totalAgainst = totalAgainst;
        debt.totalFavor = totalFavor;
        debt.netBalance = netBalance;
        debt.kind = netBalance > 0.005 ? 'receive' : 'pay';
        debt.total = netBalance > 0.005 ? totalFavor : totalAgainst;
        debt.returned = netBalance > 0.005 ? totalAgainst : totalFavor;
        debt.history = entries
            .filter(e => e.entryType === 'favor' || e.entryType === 'payment')
            .map(e => ({
                id: e.id,
                date: e.date,
                amount: round2(Number(e.amount) || 0),
                note: e.concept || 'Abono'
            }));
    }

    function getDebtNetBalance(debt) {
        if (!debt) return 0;
        if (typeof debt.netBalance === 'number') return round2(debt.netBalance);
        const pending = round2(Number(debt.total || 0) - Number(debt.returned || 0));
        return debt.kind === 'receive' ? pending : -pending;
    }

    /** Versión efectiva de un item para el mes mk (con herencia y plannedSplits) */
    function effectiveVersion(item, mk) {
        mk = mk || currentPeriod;
        if (!item || !item.versions) return { budgetAmount: Number(item?.budgetAmount || 0) };
        if (item.versions[mk]) return item.versions[mk];
        const past = Object.keys(item.versions).filter(m => m < mk).sort().reverse();
        if (past.length) return item.versions[past[0]];
        return { budgetAmount: Number(item.budgetAmount || 0) };
    }

    function effectiveBudget(item, mk) {
        mk = mk || currentPeriod;
        if (!item) return 0;
        if (Array.isArray(item.plannedSplits) && item.plannedSplits.length > 0) {
            const split = item.plannedSplits.find(s => s.month === mk);
            if (split) return round2(Number(split.amount || 0));
            if (item.versions && item.versions[mk] && item.versions[mk]._manualOverride) {
                return round2(Number(item.versions[mk].budgetAmount || 0));
            }
            return 0;
        }
        return round2(Number(effectiveVersion(item, mk).budgetAmount || 0));
    }

    function isGroceriesWalletObj(w) {
        if (!w) return false;
        return w.id === 'w-groceries' || /groceries/i.test(String(w.name || ''));
    }

    /** Comprueba si una fecha ISO pertenece al mes lógico mk (rango semanal continuo L-D para Groceries) */
    function dateInLogicalMonth(isoDate, mk, isGroceries) {
        const d = String(isoDate || '').slice(0, 10);
        if (!d) return false;
        if (isGroceries) {
            const ranges = getWeekRanges(mk);
            if (ranges.length > 0) {
                return d >= ranges[0].start && d <= ranges[ranges.length - 1].end;
            }
        }
        return d.startsWith(mk);
    }

    function entryMatchesSub(entry, sub) {
        if (!entry || !sub) return false;
        const subName = String(sub.name || '').trim().toLowerCase();
        const subId = String(sub.id || '').trim();
        if (entry.subcategory) {
            const es = String(entry.subcategory).trim();
            if (subId && es === subId) return true;
            if (subName && es.toLowerCase() === subName) return true;
            return false;
        }
        if (subName) {
            const noteOrConcept = String(entry.note || entry.concept || '').toLowerCase();
            return noteOrConcept.includes(`(${subName})`);
        }
        return false;
    }

    /** Determina si un movimiento de entrada en wallet es un reembolso/ajuste de saldo */
    function isWalletBalanceRefund(m) {
        if (!m || m.type !== 'in') return false;
        const c = String(m.concept || '').toLowerCase();
        return c.includes('ajuste groceries') || c.includes('ajuste de saldo') || c.includes('devolución compra');
    }

    /** Saldo real acumulado en un wallet */
    function walletRealBalance(w) {
        if (!w) return 0;
        if (Array.isArray(w.movements) && w.movements.length > 0) {
            return round2(w.movements.reduce((s, m) => s + (m.type === 'out' ? -Number(m.amount || 0) : Number(m.amount || 0)), 0));
        }
        return round2(Number(w.balance || 0));
    }

    /** Saldo real de una subcategoría (mini-wallet) dentro de un wallet */
    function subWalletRealBalance(parentWallet, sub) {
        if (!parentWallet || !sub) return 0;
        return round2((parentWallet.movements || [])
            .filter(m => entryMatchesSub(m, sub))
            .reduce((s, m) => s + (m.type === 'out' ? -Number(m.amount || 0) : Number(m.amount || 0)), 0));
    }

    /** Gastos reales del mes para un item padre */
    function spentFor(type, item, mk) {
        mk = mk || currentPeriod;
        if (!item) return 0;

        if (type === 'wallet') {
            const isGroc = isGroceriesWalletObj(item);
            return round2((item.movements || [])
                .filter(m => dateInLogicalMonth(m.date, mk, isGroc))
                .reduce((s, m) => {
                    if (m.type === 'out') return s + Number(m.amount || 0);
                    if (isWalletBalanceRefund(m)) return s - Number(m.amount || 0);
                    return s;
                }, 0));
        }
        if (type === 'recurring') {
            return round2((item.history || [])
                .filter(h => String(h.date || '').startsWith(mk))
                .reduce((s, h) => s + Math.abs(Number(h.amount || 0)), 0));
        }
        if (type === 'loan') {
            return round2((item.payments || [])
                .filter(p => String(p.date || '').startsWith(mk))
                .reduce((s, p) => s + Number(p.amount || 0), 0));
        }
        if (type === 'goal') {
            return round2((item.contributions || [])
                .filter(c => String(c.date || '').startsWith(mk))
                .reduce((s, c) => s + Number(c.amount || 0), 0));
        }
        if (type === 'debt') {
            if (Array.isArray(item.entries) && item.entries.length > 0) {
                return round2(item.entries
                    .filter(e => (e.entryType === 'favor' || e.entryType === 'payment') && String(e.date || '').startsWith(mk))
                    .reduce((s, e) => s + Number(e.amount || 0), 0));
            }
            return round2((item.history || [])
                .filter(h => String(h.date || '').startsWith(mk))
                .reduce((s, h) => s + Number(h.amount || 0), 0));
        }
        return 0;
    }

    /** Gastos reales del mes para una subcategoría concreta */
    function spentForSubcat(type, parentItem, sub, mk) {
        mk = mk || currentPeriod;
        if (!parentItem || !sub) return 0;

        if (type === 'wallet') {
            const isGroc = isGroceriesWalletObj(parentItem);
            return round2((parentItem.movements || [])
                .filter(m => dateInLogicalMonth(m.date, mk, isGroc) && entryMatchesSub(m, sub))
                .reduce((s, m) => {
                    if (m.type === 'out') return s + Number(m.amount || 0);
                    if (isWalletBalanceRefund(m)) return s - Number(m.amount || 0);
                    return s;
                }, 0));
        }
        if (type === 'recurring') {
            return round2((parentItem.history || [])
                .filter(h => String(h.date || '').startsWith(mk) && entryMatchesSub(h, sub))
                .reduce((s, h) => s + Math.abs(Number(h.amount || 0)), 0));
        }
        if (type === 'goal') {
            return round2((parentItem.contributions || [])
                .filter(c => String(c.date || '').startsWith(mk) && entryMatchesSub(c, sub))
                .reduce((s, c) => s + Number(c.amount || 0), 0));
        }
        if (type === 'debt') {
            return round2((parentItem.history || [])
                .filter(h => String(h.date || '').startsWith(mk) && entryMatchesSub(h, sub))
                .reduce((s, h) => s + Number(h.amount || 0), 0));
        }
        return 0;
    }

    /** Presupuesto efectivo de una subcategoría en el mes mk (respetando frecuencia en Mini-Wallets) */
    function effectiveSubBudget(parentType, sub, mk) {
        mk = mk || currentPeriod;
        if (!sub || sub.includeInBudget === false) return 0;
        const base = effectiveBudget(sub, mk);
        if (parentType === 'wallet' && sub.frequency && sub.frequency !== 'none') {
            const sched = getProjectedSchedule('subcat', sub, mk);
            if (sched && !sched.activeInMonth) return 0;
        }
        return base;
    }

    /**
     * Comprueba si una fila o subcategoría está pagada en el mes mk:
     * Regla única y directa -> gasto real >= presupuesto (cuando presupuesto > 0).
     */
    function isRowPaid(budget, spent) {
        return budget > 0 && spent >= budget - 0.005;
    }

    /** Construye las filas de presupuesto sincronizadas con Dinero v4.4 */
    function getMoneyRows(mk) {
        const d = getDinero();
        const empty = { recurring: [], wallets: [], loans: [], goals: [], debts: [] };
        if (!d) return empty;
        mk = mk || currentPeriod;

        /* Regla estricta: solo entran elementos con "Enviar al presupuesto" (includeInBudget) activado */
        const recurring = (d.recurring || [])
            .filter(r => r.active && Boolean(r.includeInBudget))
            .filter(r => !r.nextDate || String(r.nextDate).slice(0, 7) <= mk || spentFor('recurring', r, mk) > 0)
            .map(r => {
                const subs = (Array.isArray(r.subcategories) ? r.subcategories : [])
                    .filter(sc => sc.includeInBudget !== false);
                const subSum = round2(subs.reduce((s, sc) => s + effectiveSubBudget('recurring', sc, mk), 0));
                const schedule = getProjectedSchedule('recurring', r, mk);
                const rawBudget = (subs.length > 0 && subSum > 0) ? subSum : (effectiveBudget(r, mk) || Number(r.amount || 0));
                const budget = (schedule && !schedule.activeInMonth) ? 0 : rawBudget;
                return {
                    id: r.id,
                    type: 'recurring',
                    icon: r.emoji,
                    name: r.name,
                    budget,
                    spent: spentFor('recurring', r, mk),
                    subcats: subs,
                    schedule,
                    raw: r
                };
            })
            .sort((a, b) => (a.schedule?.day || 99) - (b.schedule?.day || 99));

        const wallets = (d.wallets || [])
            .filter(w => Boolean(w.includeInBudget))
            .map(w => {
                const subs = (Array.isArray(w.subcategories) ? w.subcategories : [])
                    .filter(sc => sc.includeInBudget !== false);
                const hasSubs = subs.length > 0;
                const budget = hasSubs
                    ? round2(subs.reduce((s, sc) => s + effectiveSubBudget('wallet', sc, mk), 0))
                    : effectiveBudget(w, mk);
                const spent = spentFor('wallet', w, mk);
                const realBalance = walletRealBalance(w);

                const nextSubSched = subs
                    .map(sc => getProjectedSchedule('subcat', sc, mk))
                    .filter(s => s && s.activeInMonth)
                    .sort((a, b) => a.day - b.day)[0] || null;

                return {
                    id: w.id,
                    type: 'wallet',
                    icon: w.emoji,
                    name: w.name,
                    budget,
                    spent,
                    realBalance,
                    subcats: subs,
                    schedule: nextSubSched,
                    raw: w
                };
            });

        const loans = (d.loans || [])
            .filter(l => Boolean(l.includeInBudget) && ((l.paidCount || 0) < (l.installments || 0) || spentFor('loan', l, mk) > 0))
            .map(l => ({
                id: l.id,
                type: 'loan',
                icon: l.emoji,
                name: l.name,
                budget: effectiveBudget(l, mk) || Number(l.installmentAmount || 0),
                spent: spentFor('loan', l, mk),
                subcats: (l.subcategories || []).filter(sc => sc.includeInBudget !== false),
                schedule: getProjectedSchedule('loan', l, mk),
                raw: l
            }))
            .sort((a, b) => (a.schedule?.day || 99) - (b.schedule?.day || 99));

        const goals = (d.goals || [])
            .filter(g => Boolean(g.includeInBudget) && ((g.target == null || g.target === 0 || g.saved < g.target) || spentFor('goal', g, mk) > 0))
            .map(g => ({
                id: g.id,
                type: 'goal',
                icon: g.emoji,
                name: g.name,
                budget: effectiveBudget(g, mk) || Number(g.contribution || 0),
                spent: spentFor('goal', g, mk),
                subcats: (g.subcategories || []).filter(sc => sc.includeInBudget !== false),
                schedule: getProjectedSchedule('goal', g, mk),
                raw: g
            }))
            .sort((a, b) => (a.schedule?.day || 99) - (b.schedule?.day || 99));

        const debts = (d.debts || [])
            .filter(x => {
                if (!x.includeInBudget) return false;
                const net = getDebtNetBalance(x);
                const sp = spentFor('debt', x, mk);
                return net < -0.005 || sp > 0 || effectiveBudget(x, mk) > 0;
            })
            .map(x => {
                const spent = spentFor('debt', x, mk);
                const net = getDebtNetBalance(x);
                const absOwed = net < -0.005 ? Math.abs(net) : 0;
                const hasSplits = Array.isArray(x.plannedSplits) && x.plannedSplits.length > 0;
                const effBud = effectiveBudget(x, mk);
                let budget = 0;
                if (hasSplits) {
                    budget = effBud;
                } else if (effBud > 0) {
                    budget = effBud;
                } else {
                    budget = round2(absOwed + spent);
                }
                return {
                    id: x.id,
                    type: 'debt',
                    icon: x.emoji,
                    name: x.name,
                    budget,
                    spent,
                    subcats: (x.subcategories || []).filter(sc => sc.includeInBudget !== false),
                    schedule: getProjectedSchedule('debt', x, mk),
                    raw: x
                };
            })
            .sort((a, b) => (a.schedule?.day || 99) - (b.schedule?.day || 99));

        return { recurring, wallets, loans, goals, debts };
    }

    function findRowOrSubcat(type, id, mk) {
        const rows = getMoneyRows(mk);
        const key = type === 'recurring' ? 'recurring' : type + 's';
        const list = rows[key] || [];

        const direct = list.find(r => r.id === id);
        if (direct) return { isSub: false, row: direct, parent: direct, sub: null };

        for (const r of list) {
            const sub = (r.subcats || []).find(s => s.id === id);
            if (sub) {
                const subBudget = effectiveSubBudget(type, sub, mk);
                const subSpent = spentForSubcat(type, r.raw, sub, mk);
                return {
                    isSub: true,
                    row: {
                        id: sub.id,
                        type,
                        icon: sub.icon || '·',
                        name: sub.name,
                        budget: subBudget,
                        spent: subSpent,
                        raw: sub
                    },
                    parent: r,
                    sub
                };
            }
        }
        return null;
    }

    /* =========================================================
       PROYECCIÓN DE FECHAS (COLUMNA DATE) Y CASCADA DE LIQUIDEZ
       ========================================================= */
    function getProjectedSchedule(type, raw, mk) {
        mk = mk || currentPeriod;
        if (!raw) return null;

        const baseIso = type === 'subcat'
            ? raw.baseDate
            : (type === 'debt' ? (raw.dueDate || raw.nextDate) : (raw.nextDate || raw.dueDate));
        if (!baseIso) return null;

        const clean = String(baseIso).slice(0, 10);
        const parts = clean.split('-').map(Number);
        if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;

        const [baseY, baseM, baseDay] = parts;
        const [targetY, targetM] = mk.split('-').map(Number);
        const monthDiff = (targetY - baseY) * 12 + (targetM - baseM);

        const rawFreq = type === 'subcat'
            ? String(raw.frequency || 'none').toLowerCase()
            : String(raw.period || raw.frequency || 'monthly').toLowerCase();

        if (type === 'subcat' && rawFreq === 'none') return null;

        const stepMonths = (rawFreq === 'bimonthly' || rawFreq === 'bimestral') ? 2
            : (rawFreq === 'quarterly' || rawFreq === 'trimestral') ? 3
            : (rawFreq === 'semiannual' || rawFreq === 'semestral') ? 6
            : (rawFreq === 'annual' || rawFreq === 'anual') ? 12
            : 1;

        if (stepMonths > 1 && (monthDiff < 0 || monthDiff % stepMonths !== 0)) {
            let nextIso = clean;
            if (monthDiff > 0) {
                const addM = stepMonths - (monthDiff % stepMonths);
                const curAnchor = `${mk}-${String(Math.min(28, baseDay)).padStart(2, '0')}`;
                const nextMoved = addMonthsISO(curAnchor, addM);
                nextIso = `${nextMoved.slice(0, 7)}-${String(baseDay).padStart(2, '0')}`;
            }
            return { activeInMonth: false, nextIso, day: 99 };
        }

        const maxDayInMonth = new Date(targetY, targetM, 0).getDate();
        const clampedDay = Math.min(baseDay, maxDayInMonth);
        const p = x => String(x).padStart(2, '0');
        const projIso = `${targetY}-${p(targetM)}-${p(clampedDay)}`;

        const dt = new Date(targetY, targetM - 1, clampedDay, 12, 0, 0);
        const dow = dt.getDay();
        const daysEs = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
        const weekday = daysEs[dow];

        let effectiveIso = projIso;
        let bankShiftNote = '';
        if (dow === 6) {
            effectiveIso = addDaysISO(projIso, 2);
            bankShiftNote = '→Lun';
        } else if (dow === 0) {
            effectiveIso = addDaysISO(projIso, 1);
            bankShiftNote = '→Lun';
        }

        const ranges = getWeekRanges(mk);
        let weekIdx = null;
        if (ranges.length > 0) {
            const hit = ranges.find(r => effectiveIso >= r.start && effectiveIso <= r.end)
                || ranges.find(r => projIso >= r.start && projIso <= r.end);
            if (hit) weekIdx = hit.idx;
            else if (effectiveIso < ranges[0].start) weekIdx = 1;
            else weekIdx = ranges[ranges.length - 1].idx;
        }

        return {
            activeInMonth: true,
            iso: projIso,
            effectiveIso,
            day: clampedDay,
            shortLabel: `${p(clampedDay)}/${p(targetM)}`,
            weekday,
            bankShiftNote,
            weekIdx
        };
    }

    function renderScheduleBadge(sched, isDone) {
        if (!sched) return '';
        if (!sched.activeInMonth) {
            return `<span style="font-size:10px;padding:1px 6px;border-radius:999px;background:var(--bg);border:1px dashed var(--border);color:var(--text-muted);font-weight:600;text-transform:none;white-space:nowrap;" title="No toca este mes (próximo: ${esc(sched.nextIso)})">Próx: ${shortDate(sched.nextIso)}</span>`;
        }
        const label = `${sched.shortLabel} · ${sched.weekday}${sched.bankShiftNote}${sched.weekIdx ? ` · WK ${sched.weekIdx}` : ''}`;
        const tip = `Previsto: ${sched.weekday} ${sched.shortLabel}${sched.bankShiftNote ? ' (cargo hábil lunes)' : ''}${sched.weekIdx ? ` · Semana ${sched.weekIdx}` : ''}`;
        const style = isDone
            ? 'background:var(--bg);color:var(--text-muted);border:1px solid var(--border);'
            : 'background:color-mix(in srgb, var(--cat-accent, #0ea5e9) 12%, var(--bg-card));color:var(--text-secondary);border:1px solid color-mix(in srgb, var(--cat-accent, #0ea5e9) 30%, var(--border));';

        return `<span style="font-size:10px;padding:1px 6px;border-radius:999px;${style}font-weight:700;text-transform:none;white-space:nowrap;" title="${esc(tip)}">${isDone ? '✓ ' : '📅 '}${esc(label)}</span>`;
    }

    function extractDueDay(type, raw, mk) {
        const sched = getProjectedSchedule(type, raw, mk || currentPeriod);
        return (sched && sched.activeInMonth) ? sched.day : 99;
    }

    function getGroceriesWallet() {
        const d = getDinero();
        if (!d) return null;
        return (d.wallets || []).find(w => isGroceriesWalletObj(w)) || null;
    }

    function getAccountBreakdown(accId, mk) {
        mk = mk || currentPeriod;
        const account = getAccounts().find(a => a.id === accId);
        const balance = round2(Number(account ? account.balance : 0) || 0);
        const rows = getMoneyRows(mk);
        const gw = getGroceriesWallet();
        const gwActiveInBudget = !!(gw && gw.includeInBudget);
        const gwBelongs = !!(gwActiveInBudget && itemBelongsToAccount(gw, accId));

        const breakdown = {
            account,
            balance,
            hasGroceries: gwBelongs,
            groceries: null,
            otherWallets: [],
            pendingLoans: [],
            pendingRecurring: [],
            pendingGoals: [],
            pendingDebts: [],
            totalPendingOthers: 0,
            totalOtherWalletsReserved: 0,
            totalCommittedOthers: 0,
            groceriesPending: 0,
            totalPendingAll: 0,
            availableAfterPending: balance
        };

        const addPending = (list, targetArr) => {
            list.forEach(r => {
                if (!itemBelongsToAccount(r.raw, accId)) return;
                const pending = round2(Math.max(0, r.budget - r.spent));
                if (pending > 0.005) {
                    targetArr.push({ id: r.id, name: r.name, icon: r.icon, pending, budget: r.budget, spent: r.spent });
                    breakdown.totalPendingOthers = round2(breakdown.totalPendingOthers + pending);
                }
            });
        };

        addPending(rows.recurring, breakdown.pendingRecurring);
        addPending(rows.loans, breakdown.pendingLoans);
        addPending(rows.goals, breakdown.pendingGoals);
        addPending(rows.debts, breakdown.pendingDebts);

        const d = getDinero();
        const allWallets = (d && d.wallets) || [];
        allWallets.forEach(w => {
            if (!itemBelongsToAccount(w, accId)) return;
            const isGroc = gw && w.id === gw.id;
            const subs = (Array.isArray(w.subcategories) ? w.subcategories : [])
                .filter(sc => sc.includeInBudget !== false);
            const wBudget = !w.includeInBudget
                ? 0
                : (isGroc
                    ? getGroceriesBudget(mk)
                    : (subs.length > 0 ? round2(subs.reduce((s, sc) => s + effectiveSubBudget('wallet', sc, mk), 0)) : effectiveBudget(w, mk)));
            const wSpent = spentFor('wallet', w, mk);
            const wPending = round2(Math.max(0, wBudget - wSpent));
            const wBalance = walletRealBalance(w);

            if (isGroc && gwActiveInBudget) {
                breakdown.groceries = {
                    id: w.id,
                    name: w.name,
                    budget: wBudget,
                    spent: wSpent,
                    pending: wPending,
                    walletBalance: wBalance
                };
                breakdown.groceriesPending = wPending;
            } else {
                const reserved = w.includeInBudget
                    ? round2(Math.max(wPending, Math.max(0, wBalance)))
                    : round2(Math.max(0, wBalance));
                if (reserved > 0.005) {
                    breakdown.otherWallets.push({
                        id: w.id,
                        name: w.name,
                        icon: w.emoji || '👛',
                        reserved,
                        pending: wPending,
                        walletBalance: wBalance
                    });
                    breakdown.totalOtherWalletsReserved = round2(breakdown.totalOtherWalletsReserved + reserved);
                }
            }
        });

        breakdown.totalCommittedOthers = round2(breakdown.totalPendingOthers + breakdown.totalOtherWalletsReserved);
        breakdown.totalPendingAll = round2(breakdown.totalCommittedOthers + breakdown.groceriesPending);
        breakdown.availableAfterPending = round2(balance - breakdown.totalPendingAll);

        return breakdown;
    }

    /** Cascada de Liquidez por Fecha (Waterfall Allocation) */
    function computeWaterfallAvailability(mk) {
        mk = mk || currentPeriod;
        const rows = getMoneyRows(mk);
        const map = new Map();
        const accounts = getAccounts();
        const typePriority = { loan: 1, recurring: 2, debt: 3, goal: 4 };

        const allCommitments = [].concat(rows.recurring, rows.loans, rows.debts, rows.goals);

        allCommitments.forEach(r => {
            const pending = round2(Math.max(0, r.budget - r.spent));
            const acc = resolveItemAccount(r.raw);
            if (pending <= 0.005) {
                map.set(`${r.type}::${r.id}`, {
                    status: 'paid', available: 0, pending: 0, shortfall: 0,
                    dueDay: extractDueDay(r.type, r.raw, mk),
                    accountName: acc ? acc.name : null
                });
            } else if (!acc) {
                map.set(`${r.type}::${r.id}`, {
                    status: 'unassigned', available: pending, pending, shortfall: 0,
                    dueDay: extractDueDay(r.type, r.raw, mk),
                    accountName: null
                });
            }
        });

        accounts.forEach(acc => {
            const bd = getAccountBreakdown(acc.id, mk);
            const walletsReserve = round2(bd.totalOtherWalletsReserved + bd.groceriesPending);
            let remainingPool = round2(bd.balance - walletsReserve);

            const accItems = allCommitments
                .filter(r => {
                    const pending = round2(Math.max(0, r.budget - r.spent));
                    if (pending <= 0.005) return false;
                    const itemAcc = resolveItemAccount(r.raw);
                    return itemAcc && itemAcc.id === acc.id;
                })
                .map(r => ({
                    row: r,
                    pending: round2(Math.max(0, r.budget - r.spent)),
                    dueDay: extractDueDay(r.type, r.raw, mk),
                    prio: typePriority[r.type] || 9
                }))
                .sort((a, b) => (a.dueDay - b.dueDay) || (a.prio - b.prio));

            accItems.forEach(item => {
                const covered = round2(Math.min(item.pending, Math.max(0, remainingPool)));
                const shortfall = round2(Math.max(0, item.pending - covered));
                remainingPool = round2(remainingPool - covered);

                let status = 'covered';
                if (shortfall > 0.005) {
                    status = covered > 0.005 ? 'partial' : 'uncovered';
                }

                map.set(`${item.row.type}::${item.row.id}`, {
                    status,
                    available: covered,
                    pending: item.pending,
                    shortfall,
                    dueDay: item.dueDay,
                    accountName: acc.name
                });
            });
        });

        return map;
    }

    function accountsPanelHtml() {
        const accounts = getAccounts();
        const html = accounts.map(a => {
            const bd = getAccountBreakdown(a.id, currentPeriod);
            const iconHtml = renderIcon(a.icon || '🏦', 18);
            const gwTag = bd.hasGroceries
                ? `<span style="font-size:10px;background:color-mix(in srgb, #10b981 14%, transparent);color:#10b981;padding:1px 6px;border-radius:999px;font-weight:700;margin-left:6px;">🛒 Groceries</span>`
                : '';
            const pendingNote = bd.totalPendingAll > 0.005
                ? `Pendiente mes: ${fmt(bd.totalPendingAll)}`
                : 'Sin pendientes este mes';

            return `<div class="pc-account-row">
                <div style="display:flex; align-items:center; cursor:pointer; min-width:0;" onclick="BudgetApp.openEditAccountModal('${a.id}')" title="Editar cuenta">
                    <div class="pc-account-icon">${iconHtml}</div>
                    <div style="min-width:0;">
                        <div style="display:flex;align-items:center;flex-wrap:wrap;">
                            <b>${esc(a.name)}</b>${gwTag}
                        </div>
                        <div style="font-size:10.5px;color:var(--text-muted);">${pendingNote}</div>
                    </div>
                </div>
                <div style="text-align:right; cursor:pointer; flex-shrink:0;" onclick="BudgetApp.openUpdateBalanceModal('${a.id}')" title="Actualizar saldo real de esta cuenta">
                    <div class="pc-num" style="font-size:15px;font-weight:800;color:var(--text)">${fmt(bd.balance)}</div>
                    <div style="font-size:11px;color:${bd.availableAfterPending < 0 ? 'var(--pc-neg)' : 'var(--text-muted)'};">
                        Libre: ${fmt(bd.availableAfterPending)}
                    </div>
                </div>
            </div>`;
        }).join('');

        return `<div class="pc-panel pc-panel--accent" style="--panel-accent:#2563eb;">
            <div class="pc-panel-title" style="justify-content:space-between;">
                <div style="display:flex; align-items:center; gap:8px;"><span class="pc-dot"></span> 🏦 Estado de Cuentas</div>
                <button class="btn btn-ghost btn-sm" onclick="BudgetApp.openNewAccountModal()" style="padding:2px 8px; font-size:11px; border:1px dashed var(--border);">＋ Añadir</button>
            </div>
            ${html || '<div class="pc-empty">Sin cuentas</div>'}
        </div>`;
    }

    /* =========================================================
       SEMANAS · CALENDARIO LUNES-DOMINGO CONTINUO Y PRESUPUESTO
       ========================================================= */
    function getWeekCount(mk) {
        mk = mk || currentPeriod;
        const cfg = (data().pcWeekConfig && data().pcWeekConfig[mk]) || {};
        return Math.max(1, Math.min(6, Number(cfg.numWeeks) || 4));
    }

    function setWeekCount(mk, n) {
        if (!data().pcWeekConfig) data().pcWeekConfig = {};
        if (!data().pcWeekConfig[mk]) data().pcWeekConfig[mk] = {};
        const nextN = Math.max(1, Math.min(6, Number(n) || 4));
        data().pcWeekConfig[mk].numWeeks = nextN;

        const manual = data().pcWeekConfig[mk].manualBudgets;
        if (manual && typeof manual === 'object') {
            Object.keys(manual).forEach(k => {
                if (Number(k) > nextN) delete manual[k];
            });
            if (Object.keys(manual).length >= nextN) {
                delete manual[nextN];
            }
        }
    }

    function getGroceriesBudget(mk) {
        const gw = getGroceriesWallet();
        if (!gw) return 0;
        const subs = Array.isArray(gw.subcategories) ? gw.subcategories : [];
        if (subs.length > 0) {
            const subSum = round2(subs.reduce((s, sc) => s + effectiveSubBudget('wallet', sc, mk), 0));
            if (subSum > 0) return subSum;
        }
        return effectiveBudget(gw, mk);
    }

    function getWeekBaseBudget(mk) {
        const gw = getGroceriesBudget(mk);
        const n = getWeekCount(mk);
        return n > 0 ? round2(gw / n) : 0;
    }

    /**
     * Rangos semanales continuos de lunes a domingo desde el lunes 02/11/2026.
     */
    function getWeekRanges(mk) {
        mk = mk || currentPeriod;
        if (mk < FIRST_MONTH) {
            const [y, m] = mk.split('-').map(Number);
            const firstOfMonth = new Date(y, m - 1, 1, 12, 0, 0);
            const dow = firstOfMonth.getDay();
            const offsetToMonday = dow === 0 ? 1 : (dow === 1 ? 0 : 8 - dow);
            const start = addDaysISO(`${y}-${String(m).padStart(2, '0')}-01`, offsetToMonday);
            const n = getWeekCount(mk);
            const res = [];
            for (let i = 0; i < n; i++) {
                const s = addDaysISO(start, i * 7);
                const e = addDaysISO(s, 6);
                res.push({ idx: i + 1, label: `Semana ${i + 1}`, start: s, end: e });
            }
            return res;
        }

        let iterMk = FIRST_MONTH;
        let cursorMonday = FIRST_WEEK_START;

        while (iterMk <= mk) {
            const n = getWeekCount(iterMk);
            if (iterMk === mk) {
                const ranges = [];
                for (let i = 0; i < n; i++) {
                    const start = addDaysISO(cursorMonday, i * 7);
                    const end = addDaysISO(start, 6);
                    ranges.push({ idx: i + 1, label: `Semana ${i + 1}`, start, end });
                }
                return ranges;
            }
            cursorMonday = addDaysISO(cursorMonday, n * 7);
            iterMk = nextMonthKey(iterMk);
        }

        return [];
    }

    function getActiveWeekIdx(mk) {
        mk = mk || currentPeriod;
        const ranges = getWeekRanges(mk);
        if (!ranges.length) return 1;
        const today = localTodayISO();
        const hit = ranges.find(r => today >= r.start && today <= r.end);
        if (hit) return hit.idx;
        if (today < ranges[0].start) return 1;
        return ranges[ranges.length - 1].idx;
    }

    function getDateInsideWeek(idx, mk) {
        mk = mk || currentPeriod;
        const range = getWeekRanges(mk).find(r => r.idx === Number(idx));
        const today = localTodayISO();
        if (!range) return today;
        if (today >= range.start && today <= range.end) return today;
        return range.end;
    }

    function getTransfersForMonth(mk) {
        mk = mk || currentPeriod;
        const list = data().pcWeekTransfers || [];
        return list.filter(t => String(t.period || '').slice(0, 7) === mk);
    }

    function getReleasesForMonth(mk) {
        mk = mk || currentPeriod;
        const list = data().pcReleases || [];
        return list.filter(r => String(r.period || '').slice(0, 7) === mk);
    }

    function getWeekTransferDelta(idx, mk) {
        const transfers = getTransfersForMonth(mk);
        let delta = 0;
        transfers.forEach(t => {
            if (Number(t.fromWeekIdx) === idx) delta -= Number(t.amount || 0);
            if (Number(t.toWeekIdx) === idx)   delta += Number(t.amount || 0);
        });
        const releases = getReleasesForMonth(mk);
        releases.forEach(r => {
            if (Number(r.weekIdx) === idx) delta -= Number(r.amount || 0);
        });
        return round2(delta);
    }

    /** Reparto semanal inteligente respetando el tope total de Groceries & Leisure */
    function computeWeekAllocations(mk, overrideManual) {
        mk = mk || currentPeriod;
        const total = round2(Math.max(0, getGroceriesBudget(mk)));
        const n = getWeekCount(mk);
        const cfg = (data().pcWeekConfig && data().pcWeekConfig[mk]) || {};
        const rawManual = overrideManual !== undefined ? overrideManual : (cfg.manualBudgets || {});

        const pinned = {};
        const unpinned = [];
        for (let i = 1; i <= n; i++) {
            const val = rawManual[i];
            if (val !== undefined && val !== null && val !== '' && !isNaN(Number(val)) && Number(val) >= 0) {
                pinned[i] = round2(Number(val));
            } else {
                unpinned.push(i);
            }
        }

        let runningPinned = 0;
        for (let i = 1; i <= n; i++) {
            if (pinned[i] !== undefined) {
                const maxAllowed = round2(Math.max(0, total - runningPinned));
                if (pinned[i] > maxAllowed) pinned[i] = maxAllowed;
                runningPinned = round2(runningPinned + pinned[i]);
            }
        }

        const result = {};
        for (let i = 1; i <= n; i++) {
            if (pinned[i] !== undefined) result[i] = pinned[i];
        }

        const remaining = round2(Math.max(0, total - runningPinned));
        if (unpinned.length > 0) {
            const per = round2(remaining / unpinned.length);
            const diffCents = round2(remaining - per * unpinned.length);
            unpinned.forEach((idx, pos) => {
                result[idx] = pos === unpinned.length - 1 ? round2(per + diffCents) : per;
            });
        } else if (n > 0 && Math.abs(remaining) > 0.005) {
            result[n] = round2((result[n] || 0) + remaining);
        }

        return result;
    }

    function getWeekEffectiveBudget(idx, mk) {
        mk = mk || currentPeriod;
        const allocs = computeWeekAllocations(mk);
        const baseForWeek = allocs[idx] != null ? allocs[idx] : getWeekBaseBudget(mk);
        return round2(baseForWeek + getWeekTransferDelta(idx, mk));
    }

    function setManualWeekBudget(idx, newAmount, mk) {
        mk = mk || currentPeriod;
        const n = getWeekCount(mk);
        const total = round2(Math.max(0, getGroceriesBudget(mk)));
        if (!data().pcWeekConfig) data().pcWeekConfig = {};
        if (!data().pcWeekConfig[mk]) data().pcWeekConfig[mk] = {};
        if (!data().pcWeekConfig[mk].manualBudgets) data().pcWeekConfig[mk].manualBudgets = {};

        const manual = data().pcWeekConfig[mk].manualBudgets;
        const val = round2(Math.max(0, Number(newAmount) || 0));

        const otherKeys = [];
        for (let i = 1; i <= n; i++) {
            if (i !== idx && manual[i] !== undefined) otherKeys.push(i);
        }
        if (otherKeys.length >= n - 1 && n > 1) {
            const releaseIdx = idx !== n ? n : n - 1;
            delete manual[releaseIdx];
        }

        let otherPinnedSum = 0;
        for (let i = 1; i <= n; i++) {
            if (i !== idx && manual[i] !== undefined) {
                otherPinnedSum = round2(otherPinnedSum + Number(manual[i] || 0));
            }
        }
        const maxForThisWeek = round2(Math.max(0, total - otherPinnedSum));
        manual[idx] = Math.min(val, maxForThisWeek);

        if (Array.isArray(data().pcWeekTransfers)) {
            data().pcWeekTransfers = data().pcWeekTransfers.filter(
                t => !(String(t.period || '').slice(0, 7) === mk && (Number(t.fromWeekIdx) === idx || Number(t.toWeekIdx) === idx))
            );
        }
        App.saveData();
        return manual[idx];
    }

    function getWeekSpent(idx, mk) {
        const ranges = getWeekRanges(mk);
        const r = ranges.find(x => x.idx === idx);
        if (!r) return 0;

        const gw = getGroceriesWallet();
        if (gw && Array.isArray(gw.movements)) {
            return round2(gw.movements
                .filter(m => {
                    const d = String(m.date || '').slice(0, 10);
                    return d >= r.start && d <= r.end;
                })
                .reduce((s, m) => {
                    if (m.type === 'out') return s + Number(m.amount || 0);
                    if (isWalletBalanceRefund(m)) return s - Number(m.amount || 0);
                    return s;
                }, 0));
        }

        return round2((data().expenses || [])
            .filter(e => {
                if (e.status === 'archivado' || e.status === 'aportacion') return false;
                if (e.pcWeekId && String(e.pcWeekId).startsWith('wk-' + mk)) {
                    const parts = String(e.pcWeekId).split('-');
                    return Number(parts[parts.length - 1]) === idx;
                }
                const d = String(e.date || '').slice(0, 10);
                return d >= r.start && d <= r.end;
            })
            .reduce((s, e) => s + Number(e.amount || 0), 0));
    }

    function addWeekTransfer(fromIdx, toIdx, amount, mk) {
        mk = mk || currentPeriod;
        const amt = round2(Number(amount) || 0);
        if (amt <= 0 || fromIdx === toIdx) return false;

        const fromBudget = getWeekEffectiveBudget(fromIdx, mk);
        if (fromBudget - amt < -0.005) {
            App.showToast(`La semana origen solo tiene ${fmt(fromBudget)}`, 'warning');
            return false;
        }
        if (!Array.isArray(data().pcWeekTransfers)) data().pcWeekTransfers = [];
        data().pcWeekTransfers.push({
            id: 'wt-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            fromWeekIdx: Number(fromIdx),
            toWeekIdx: Number(toIdx),
            amount: amt,
            date: localTodayISO(),
            period: mk
        });
        App.saveData();
        return true;
    }

    function releaseFromGroceries(idx, amount, mk) {
        mk = mk || currentPeriod;
        const amt = round2(Number(amount) || 0);
        if (amt <= 0) return false;

        const gw = getGroceriesWallet();
        if (!gw) { App.showToast('No hay cartera Groceries', 'warning'); return false; }

        const currentBudget = getGroceriesBudget(mk);
        if (amt > currentBudget + 0.005) { App.showToast(`Groceries solo tiene ${fmt(currentBudget)}`, 'warning'); return false; }

        const weekBudget = getWeekEffectiveBudget(idx, mk);
        if (amt > weekBudget + 0.005) { App.showToast(`La semana solo tiene ${fmt(weekBudget)}`, 'warning'); return false; }

        if (!Array.isArray(data().pcReleases)) data().pcReleases = [];
        data().pcReleases.push({
            id: 'rel-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            weekIdx: Number(idx),
            amount: amt,
            date: localTodayISO(),
            period: mk
        });

        const nextBudget = Math.max(0, round2(currentBudget - amt));
        if (window.App && typeof App.updateBudgetItemAmount === 'function') {
            App.updateBudgetItemAmount(gw.id, 'wallet', nextBudget, mk);
        }

        const n = getWeekCount(mk);
        const perOther = round2(amt / n);
        for (let i = 1; i <= n; i++) {
            if (i === idx) continue;
            if (perOther > 0) addWeekTransfer(i, idx, perOther, mk);
        }

        if (window.App && typeof App.registerIncomeMovement === 'function' && gw.accountId) {
            try {
                App.registerIncomeMovement({
                    amount: amt,
                    concept: `Liberado de Groceries · Semana ${idx}`,
                    date: localTodayISO(),
                    accountId: gw.accountId,
                    link: { kind: 'groceries-release', id: 'rel-' + Date.now().toString(36) }
                });
            } catch (err) {}
        }

        App.saveData();
        return true;
    }

    /* =========================================================
       RENDER · CABECERA Y KPIs (2 tarjetas limpias)
       ========================================================= */
    function headerHtml() {
        const [cy, cm] = currentPeriod.split('-').map(Number);
        const dateObj = new Date(cy, cm - 1, 1);
        const capLabel = dateObj.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }).replace(/^\w/, c => c.toUpperCase());
        return `<div class="pc-topbar-v5" style="margin-bottom: 20px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px;">
            <div class="pc-period-nav" style="display:flex; align-items:center; gap:16px; background:var(--bg-card); padding:6px 12px; border-radius:12px; border:1px solid var(--border); box-shadow:var(--shadow-sm)">
                <button class="btn btn-ghost btn-sm" id="pcPrevMonth" style="padding:4px 8px; font-size:16px;" ${currentPeriod <= FIRST_MONTH ? 'disabled style="opacity:0.3;cursor:not-allowed;"' : ''}>‹</button>
                <span style="font-weight:800; font-size:15px; width:150px; text-align:center;">${capLabel}</span>
                <button class="btn btn-ghost btn-sm" id="pcNextMonth" style="padding:4px 8px; font-size:16px;">›</button>
            </div>
            <button class="btn btn-ghost btn-sm" id="pcSendToBudgetBtn" style="padding:8px 14px; font-size:12.5px; font-weight:700; background:var(--bg-card); border:1px solid var(--border); border-radius:10px; box-shadow:var(--shadow-sm); display:flex; align-items:center; gap:6px;" title="Activar o desactivar qué elementos de Dinero se envían al presupuesto">
                <span>📤</span>
                <span>Enviar al presupuesto</span>
            </button>
        </div>`;
    }

    function kpisHtml() {
        const rows = getMoneyRows();
        const allRows = [].concat(rows.recurring, rows.wallets, rows.loans, rows.goals, rows.debts);
        const presup = round2(allRows.reduce((s, r) => s + r.budget, 0));
        const gastos = round2(allRows.reduce((s, r) => s + r.spent, 0));
        const saldos = round2(getAccounts().reduce((s, a) => s + Number(a.balance || 0), 0));

        return `<div class="pc-kpis-v4 pc-kpis-2col" style="margin-bottom: 20px;">
            <div class="pc-kpi-card" style="--kpi-accent:var(--primary)">
                <span class="pc-kpi-icon">🎯</span>
                <div class="pc-kpi-label">Presupuesto Total</div>
                <div class="pc-kpi-big">${fmt(presup)}</div>
                <div class="pc-kpi-note">${esc(App.formatPeriod(currentPeriod))} · Gastado: <b>${fmt(gastos)}</b></div>
            </div>
            <div class="pc-kpi-card" style="--kpi-accent:#8b5cf6">
                <span class="pc-kpi-icon">🏦</span>
                <div class="pc-kpi-label">Saldo Real Cuentas</div>
                <div class="pc-kpi-big">${fmt(saldos)}</div>
                <div class="pc-kpi-note">Bancos y tarjetas combinados</div>
            </div>
        </div>`;
    }

    /* =========================================================
       RENDER · PANEL SEMANAS (Limpio: sin subtítulo, sin pin, sin col ↪️)
       ========================================================= */
    function weeksPanelHtml() {
        const mk = currentPeriod;
        const gw = getGroceriesWallet();
        const gwAcc = gw ? resolveItemAccount(gw) : null;
        const ranges = getWeekRanges(mk);
        const today = localTodayISO();

        const rows = ranges.map(r => {
            const eff = getWeekEffectiveBudget(r.idx, mk);
            const spent = getWeekSpent(r.idx, mk);
            const remaining = round2(eff - spent);
            let spentColor = 'pc-pos';
            if (remaining < -0.005) spentColor = 'pc-neg';
            else if (eff > 0 && remaining < eff * 0.2) spentColor = 'pc-warn';

            let cls = '';
            if (today >= r.start && today <= r.end) cls = 'week-en-curso';
            else if (today > r.end) cls = 'week-pasada';

            const transferDelta = getWeekTransferDelta(r.idx, mk);
            const badgeDelta = Math.abs(transferDelta) > 0.005
                ? `<span style="font-size:10px;color:${transferDelta > 0 ? 'var(--pc-pos)' : 'var(--pc-neg)'};margin-left:4px">(${transferDelta > 0 ? '+' : ''}${fmt(transferDelta)})</span>`
                : '';

            return `<div class="pc-week-row ${cls}" data-week="${r.idx}" onclick="BudgetApp.openWeekRowModal(${r.idx})">
                <div class="pc-week-name-col"><span>${esc(r.label)}</span></div>
                <div class="pc-week-date-col">${shortDate(r.start)} → ${shortDate(r.end)}</div>
                <div class="pc-week-budget-col pc-num" onclick="event.stopPropagation();BudgetApp.openWeekBudgetModal(${r.idx})" title="Editar presupuesto de esta semana">${fmt(eff)}${badgeDelta}</div>
                <div class="pc-week-spent-col pc-num ${spentColor}" onclick="event.stopPropagation();BudgetApp.openWeekSpentModal(${r.idx})" title="Ver gasto / movimientos">${fmt(spent)}</div>
            </div>`;
        }).join('');

        const totalEffective = round2(ranges.reduce((s, r) => s + getWeekEffectiveBudget(r.idx, mk), 0));
        const syncCardBtn = gwAcc
            ? `<button class="btn btn-ghost btn-sm" onclick="BudgetApp.openUpdateBalanceModal('${gwAcc.id}')" style="padding:2px 8px; font-size:11px; border:1px solid color-mix(in srgb, #10b981 40%, var(--border)); color:#10b981; font-weight:700;" title="Actualizar saldo de ${esc(gwAcc.name)} para calcular el gasto semanal">💳 Saldo tarjeta</button>`
            : '';

        return `<div class="pc-panel pc-panel--accent" style="--panel-accent:#10b981; display: flex; flex-direction: column;">
            <div class="pc-panel-title" style="margin-bottom: 12px; flex-wrap: wrap; gap: 6px;">
                <span class="pc-dot"></span>
                <span>🛒 Groceries &amp; Leisure</span>
                <div style="margin-left:auto; display:flex; align-items:center; gap:4px;">
                    ${syncCardBtn}
                    <button class="btn btn-ghost btn-sm" onclick="BudgetApp.openWeekCountModal()" style="padding:2px 6px; font-size:14px;" title="Configurar nº de semanas">⚙️</button>
                    <button class="btn btn-ghost btn-sm" onclick="BudgetApp.openMonthTransfersModal()" style="padding:2px 6px; font-size:14px;" title="Ver todos los arrastres del mes">📋</button>
                    <span>${badge('Total ' + fmt(totalEffective), 'pc-badge-blue')}</span>
                </div>
            </div>
            <div class="pc-week-list pc-week-4col">
                <div class="pc-week-row pc-week-header">
                    <div class="pc-week-name-col">SEMANA</div>
                    <div class="pc-week-date-col">FECHAS</div>
                    <div class="pc-week-budget-col">PRESUPUESTO</div>
                    <div class="pc-week-spent-col" style="color:var(--text-muted); text-decoration:none;">GASTADO</div>
                </div>
                ${rows || '<div class="pc-empty">Sin semanas configuradas.</div>'}
            </div>
        </div>`;
    }

    /* =========================================================
       RENDER · TABLAS DINERO (Con columna DATE y ticks de pago directo)
       ========================================================= */
    function renderMoneyTable(config) {
        const { icon, title, accent, rows, headerAction, waterfallMap } = config;
        if ((!rows || !rows.length) && !headerAction) return '';
        const totalBudget = round2((rows || []).reduce((s, r) => s + r.budget, 0));
        const totalSpent = round2((rows || []).reduce((s, r) => s + r.spent, 0));
        const wfMap = waterfallMap || computeWaterfallAvailability(currentPeriod);

        const rowsHtml = (rows || []).map(r => {
            const hasSubcats = (r.subcats || []).length > 0;
            const catKey = `${r.type}-${r.id}`;
            const isCollapsed = collapsedCategories.has(catKey);

            const pct = r.budget > 0
                ? Math.min(100, Math.round((r.spent / r.budget) * 100))
                : (r.spent > 0 ? 100 : 0);

            const budgetedSubs = hasSubcats
                ? r.subcats.filter(s => effectiveSubBudget(r.type, s, currentPeriod) > 0)
                : [];
            const done = budgetedSubs.length > 0
                ? budgetedSubs.every(s => isRowPaid(effectiveSubBudget(r.type, s, currentPeriod), spentForSubcat(r.type, r.raw, s, currentPeriod)))
                : isRowPaid(r.budget, r.spent);

            let availHtml = '';
            if (r.type === 'wallet') {
                const avail = round2(r.realBalance != null ? r.realBalance : walletRealBalance(r.raw));
                const monthRem = round2(r.budget - r.spent);
                const cls = avail < 0 ? 'pc-neg' : (avail > 0 ? 'pc-pos' : '');
                const availTitle = `Saldo real en wallet: ${fmt(avail)} · Restante presupuesto mes: ${fmt(monthRem)}`;
                availHtml = `<td class="pc-td-num ${cls}" title="${esc(availTitle)}">${fmt(avail)}</td>`;
            } else {
                const wf = wfMap.get(`${r.type}::${r.id}`);
                if (!wf || wf.status === 'paid') {
                    availHtml = `<td class="pc-td-num" style="color:var(--text-muted);" title="Pagado este mes">${fmt(0)}</td>`;
                } else if (wf.status === 'unassigned') {
                    availHtml = `<td class="pc-td-num" title="Sin cuenta vinculada (pendiente del mes)">${fmt(wf.available)}</td>`;
                } else if (wf.status === 'covered') {
                    const dayTxt = wf.dueDay < 99 ? ` · día ${wf.dueDay}` : '';
                    availHtml = `<td class="pc-td-num pc-pos" title="${esc(`Cubierto en ${wf.accountName}${dayTxt}`)}">${fmt(wf.available)}</td>`;
                } else if (wf.status === 'partial') {
                    const dayTxt = wf.dueDay < 99 ? ` (día ${wf.dueDay})` : '';
                    availHtml = `<td class="pc-td-num pc-warn" title="${esc(`Cobertura parcial en ${wf.accountName}${dayTxt}: cubre ${fmt(wf.available)} de ${fmt(wf.pending)}`)}">
                        <div>${fmt(wf.available)}</div>
                        <div style="font-size:10px;line-height:1.1;opacity:0.9;">faltan ${fmt(wf.shortfall)}</div>
                    </td>`;
                } else {
                    const dayTxt = wf.dueDay < 99 ? ` (día ${wf.dueDay})` : '';
                    availHtml = `<td class="pc-td-num pc-neg" title="${esc(`Sin saldo en ${wf.accountName}${dayTxt} para cubrir ${fmt(wf.pending)}`)}">
                        <div>${fmt(0)}</div>
                        <div style="font-size:10px;line-height:1.1;opacity:0.9;">faltan ${fmt(wf.shortfall)}</div>
                    </td>`;
                }
            }

            const acc = resolveItemAccount(r.raw);
            const accIcon = acc ? (acc.icon || '🏦') : '';
            const accTitle = acc ? `Cuenta: ${acc.name}` : 'Sin cuenta vinculada';
            const schedBadge = renderScheduleBadge(r.schedule, done);

            let html = `<tr class="pc-row-cat" style="--cat-accent:${accent}">
                <td class="pc-td-cat">
                    ${hasSubcats ? `<button type="button" class="pc-expand-arrow" data-expand="${catKey}" title="${isCollapsed ? 'Mostrar subcategorías' : 'Ocultar subcategorías'}">${isCollapsed ? '▶' : '▼'}</button>` : ''}
                    <button type="button" class="pc-tick-btn ${done ? 'done' : ''}" data-mtick="${r.type}::${r.id}" title="${done ? 'Pagado este mes' : 'Marcar como pagado (gasto real = presupuesto)'}"></button>
                    <div class="pc-title-bar" style="--fill:${pct}%;--fill-col:color-mix(in srgb, ${accent} 30%, transparent);border:none">
                        <span class="pc-title-inner" style="padding:4px 8px;font-size:13px; text-transform:uppercase;">
                            ${renderIcon(r.icon, 16)} <span class="pc-cat-name" data-mname="${r.type}::${r.id}" style="cursor:pointer;" title="Abrir detalle y movimientos">${esc(r.name)}</span>
                        </span>
                        <b class="pc-title-pct pc-num">${pct}%</b>
                    </div>
                </td>
                <td class="pc-td-num"><span class="pc-cell-edit" data-mbudget="${r.type}::${r.id}" title="Editar presupuesto del mes">${r.budget > 0 ? fmt(r.budget) : '—'}</span></td>
                <td class="pc-td-num"><span class="pc-cell-edit" data-mspent="${r.type}::${r.id}" title="Registrar o ver gastos reales">${fmt(r.spent)}</span></td>
                ${availHtml}
                <td class="pc-td-num" style="width:40px;text-align:center;" title="${esc(accTitle)}">${renderIcon(accIcon, 16)}</td>
                <td class="pc-td-num" style="white-space:nowrap;">${schedBadge}</td>
            </tr>`;

            if (hasSubcats) {
                r.subcats.forEach(sub => {
                    const subBudget = effectiveSubBudget(r.type, sub, currentPeriod);
                    const subSpent = spentForSubcat(r.type, r.raw, sub, currentPeriod);
                    const subPct = subBudget > 0
                        ? Math.min(100, Math.round((subSpent / subBudget) * 100))
                        : (subSpent > 0 ? 100 : 0);

                    const subDone = isRowPaid(subBudget, subSpent);
                    const subAvail = r.type === 'wallet'
                        ? subWalletRealBalance(r.raw, sub)
                        : round2(subBudget - subSpent);
                    const subAcc = resolveSubAccount(r.raw, sub);
                    const subAccIcon = subAcc ? (subAcc.icon || '🏦') : '';
                    const subAccTitle = subAcc ? `Cuenta: ${subAcc.name}` : '';
                    const subSchedBadge = renderScheduleBadge(
                        getProjectedSchedule('subcat', sub, currentPeriod),
                        subDone
                    );
                    const subNameAttr = `${r.type}::${r.id}::${sub.id}`;

                    html += `<tr class="pc-row-sub" data-parent="${catKey}" style="--cat-accent:${accent};display:${isCollapsed ? 'none' : 'table-row'}">
                        <td class="pc-td-cat">
                            <button type="button" class="pc-tick-btn ${subDone ? 'done' : ''}" data-mtick="${r.type}::${sub.id}" title="${subDone ? 'Pagado este mes' : 'Marcar subcategoría como pagada (gasto real = presupuesto)'}"></button>
                            <div class="pc-title-bar" style="--fill:${subPct}%;--fill-col:color-mix(in srgb, ${accent} 20%, transparent);border:none">
                                <span class="pc-title-inner" style="padding:3px 6px;font-size:12px; text-transform:uppercase;">
                                    ${renderIcon(sub.icon || '·', 14)} <span class="pc-cat-name" data-mname="${subNameAttr}" style="cursor:pointer;" title="Abrir detalle de subcategoría">${esc(sub.name)}</span>
                                </span>
                                <b class="pc-title-pct pc-num">${subPct}%</b>
                            </div>
                        </td>
                        <td class="pc-td-num"><span class="pc-cell-edit" data-mbudget="${r.type}::${sub.id}" title="Editar presupuesto de subcategoría">${subBudget > 0 ? fmt(subBudget) : '—'}</span></td>
                        <td class="pc-td-num"><span class="pc-cell-edit" data-mspent="${subNameAttr}" title="Registrar o ver gastos reales de subcategoría">${fmt(subSpent)}</span></td>
                        <td class="pc-td-num ${subAvail < 0 ? 'pc-neg' : (subAvail > 0 ? 'pc-pos' : '')}">${fmt(subAvail)}</td>
                        <td class="pc-td-num" style="width:40px;text-align:center;" title="${esc(subAccTitle)}">${renderIcon(subAccIcon, 14)}</td>
                        <td class="pc-td-num" style="white-space:nowrap;">${subSchedBadge}</td>
                    </tr>`;
                });
            }
            return html;
        }).join('');

        return `<div class="pc-panel pc-money-table-panel" style="--panel-accent:${accent};padding:0;overflow:hidden;margin-bottom:16px">
            <div class="pc-panel-title" style="margin:0;padding:14px 18px;background:color-mix(in srgb, ${accent} 8%, var(--bg));border-bottom:1px solid var(--border);gap:8px;">
                <span class="pc-dot"></span>
                <span>${icon} ${title}</span>
                <div style="margin-left:auto;display:flex;align-items:center;gap:8px;">
                    ${headerAction || ''}
                    <span class="pc-badge pc-badge-blue pc-num">${fmt(totalSpent)} / ${fmt(totalBudget)}</span>
                </div>
            </div>
            <div class="pc-table-wrap" style="border:none;box-shadow:none;border-radius:0">
                <table class="pc-table pc-table-compact">
                    <thead><tr>
                        <th>CATEGORÍA / SUBCATEGORÍA</th>
                        <th class="pc-th-num">PRESUPUESTO</th>
                        <th class="pc-th-num">GASTO REAL</th>
                        <th class="pc-th-num">DISPONIBLE</th>
                        <th class="pc-th-num" style="width:40px;"></th>
                        <th class="pc-th-num">DATE</th>
                    </tr></thead>
                    <tbody>${rowsHtml || '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:14px;font-size:12px;">Sin elementos presupuestados este mes</td></tr>'}</tbody>
                </table>
            </div>
        </div>`;
    }
    function getUnbudgetedWallets() {
        const d = getDinero();
        if (!d || !Array.isArray(d.wallets)) return [];
        return d.wallets.filter(w => !w.includeInBudget);
    }

    function budgetTablesHtml() {
        const rows = getMoneyRows();
        const wfMap = computeWaterfallAvailability(currentPeriod);
        const extraWallets = getUnbudgetedWallets();
        const addWalletBtn = extraWallets.length > 0
            ? `<button class="btn btn-ghost btn-sm" onclick="BudgetApp.openAddWalletToBudgetModal()" style="padding:2px 8px;font-size:11px;border:1px dashed var(--border);" title="Activar 'Enviar al presupuesto' para otro wallet">＋ Wallet</button>`
            : '';

        const parts = [
            renderMoneyTable({ icon: '🔄', title: 'Gastos recurrentes', accent: '#0ea5e9', rows: rows.recurring, waterfallMap: wfMap }),
            renderMoneyTable({ icon: '👛', title: 'Wallets',             accent: '#f59e0b', rows: rows.wallets, headerAction: addWalletBtn, waterfallMap: wfMap }),
            renderMoneyTable({ icon: '🏦', title: 'Préstamos',           accent: '#8b5cf6', rows: rows.loans, waterfallMap: wfMap }),
            renderMoneyTable({ icon: '🎯', title: 'Objetivos de ahorro', accent: '#10b981', rows: rows.goals, waterfallMap: wfMap }),
            renderMoneyTable({ icon: '🔄', title: 'Deudas',              accent: '#ef4444', rows: rows.debts, waterfallMap: wfMap })
        ].filter(Boolean);

        if (!parts.length) {
            return `<div class="pc-panel" style="padding:24px;text-align:center;color:var(--text-muted);">
                <div style="font-size:36px;margin-bottom:8px;">📋</div>
                <div style="font-weight:700;margin-bottom:4px;">Sin categorías enviadas al presupuesto</div>
                <div style="font-size:12.5px;margin-bottom:14px;">Activa la opción <b>"Enviar al presupuesto"</b> en Dinero o selecciónalas directamente desde aquí.</div>
                <button class="pc-btn pc-btn-primary" onclick="BudgetApp.openSendToBudgetModal()">📤 Elegir elementos de Dinero</button>
            </div>`;
        }
        return `<div class="pc-money-tables">${parts.join('')}</div>`;
    }

    /* =========================================================
       RENDER PRINCIPAL Y SINCRONIZACIÓN
       ========================================================= */
    function render(container) {
        if (container) containerEl = container;
        if (!containerEl) return;
        injectModuleStyles();
        containerEl.innerHTML = headerHtml() + kpisHtml() +
            `<div class="pc-layout-grid">
                <div class="pc-col-left">
                    ${accountsPanelHtml()}
                    ${weeksPanelHtml()}
                </div>
                <div class="pc-col-right">
                    ${budgetTablesHtml()}
                </div>
            </div>`;
        bind();
    }

    function bindModuleChangeListener() {
        if (_moduleChangeBound) return;
        document.addEventListener('app:module-changed', (e) => {
            const src = e.detail && e.detail.source;
            if (!src || src === 'presupuesto-comun') return;
            if (containerEl && containerEl.isConnected) {
                try { render(); } catch (err) {}
            }
        });
        _moduleChangeBound = true;
    }

    /* =========================================================
       EVENTOS DE INTERFAZ
       ========================================================= */
    function bind() {
        const $ = sel => containerEl.querySelector(sel);

        const btnPrev = $('#pcPrevMonth');
        if (btnPrev) btnPrev.onclick = () => {
            if (currentPeriod <= FIRST_MONTH) return;
            currentPeriod = prevMonthKey(currentPeriod);
            render();
        };

        const btnNext = $('#pcNextMonth');
        if (btnNext) btnNext.onclick = () => {
            currentPeriod = nextMonthKey(currentPeriod);
            render();
        };

        const btnSendBudget = $('#pcSendToBudgetBtn');
        if (btnSendBudget) btnSendBudget.onclick = () => openSendToBudgetModal();

        if (!containerEl._moneyBound) {
            containerEl.addEventListener('click', e => {
                const tick = e.target.closest('[data-mtick]');
                if (tick) {
                    e.stopPropagation();
                    e.preventDefault();
                    const [t, id] = tick.dataset.mtick.split('::');
                    payMoneyRow(t, id);
                    return;
                }
                const bud = e.target.closest('[data-mbudget]');
                if (bud) {
                    e.stopPropagation();
                    const [t, id] = bud.dataset.mbudget.split('::');
                    openMoneyBudgetModal(t, id);
                    return;
                }
                const sp = e.target.closest('[data-mspent]');
                if (sp) {
                    e.stopPropagation();
                    const [t, id, subId] = sp.dataset.mspent.split('::');
                    openMoneySpentModal(t, id, subId || null);
                    return;
                }
                const nm = e.target.closest('[data-mname]');
                if (nm) {
                    e.stopPropagation();
                    const [t, id, subId] = nm.dataset.mname.split('::');
                    openMoneyModal(t, id, subId || null);
                    return;
                }
                const exp = e.target.closest('[data-expand]');
                if (exp) {
                    e.stopPropagation();
                    const key = exp.dataset.expand;
                    const subs = containerEl.querySelectorAll(`[data-parent="${key}"]`);
                    const willHide = !collapsedCategories.has(key);
                    if (willHide) {
                        collapsedCategories.add(key);
                    } else {
                        collapsedCategories.delete(key);
                    }
                    subs.forEach(s => { s.style.display = willHide ? 'none' : 'table-row'; });
                    exp.textContent = willHide ? '▶' : '▼';
                    exp.title = willHide ? 'Mostrar subcategorías' : 'Ocultar subcategorías';
                }
            });
            containerEl._moneyBound = true;
        }
    }

    /* =========================================================
       ACCIONES SOBRE FILAS DE DINERO
       TICKS: Solo marcan como pagado (gasto real = presupuesto + movimiento)
       ========================================================= */
    function getActionDateForPeriod(mk) {
        const today = localTodayISO();
        if (today.startsWith(mk)) return today;
        return `${mk}-01`;
    }

    /** Registra un pago real en la entidad y en el historial unificado de Dinero */
    function recordDirectPayment(d, type, parentItem, subObj, amount, actionDate, customConcept) {
        const amt = round2(Number(amount) || 0);
        if (!d || !parentItem || amt <= 0.005) return false;

        const acc = subObj ? resolveSubAccount(parentItem, subObj) : resolveItemAccount(parentItem);
        const accId = acc ? acc.id : null;
        const subName = subObj ? (subObj.name || '') : '';
        const conceptBase = customConcept || (subName ? `${parentItem.name} · ${subName}` : parentItem.name);

        if (!Array.isArray(d.movements)) d.movements = [];

        const pushBankMovement = (mvObj) => {
            d.movements.unshift(mvObj);
            if (accId) {
                const liveAcc = getAccounts().find(a => a.id === accId);
                if (liveAcc) {
                    liveAcc.balance = round2(Number(liveAcc.balance || 0) + mvObj.amount);
                }
            }
        };

        if (type === 'wallet') {
            parentItem.movements = parentItem.movements || [];
            const wmId = uid('wm');
            parentItem.movements.push({
                id: wmId,
                date: actionDate,
                concept: customConcept || (subName ? `${subName}` : `Pago ${parentItem.name}`),
                amount: amt,
                type: 'out',
                subcategory: subName
            });
            pushBankMovement({
                id: uid('mv'),
                date: actionDate,
                concept: conceptBase,
                amount: -amt,
                type: 'out',
                accountId: accId,
                module: 'Wallets',
                category: parentItem.name,
                subcategory: subName,
                link: { kind: 'wallet', id: parentItem.id, wmId }
            });
            return true;
        }

        if (type === 'recurring') {
            parentItem.history = parentItem.history || [];
            const historyId = uid('rh');
            parentItem.history.push({
                id: historyId,
                date: actionDate,
                amount: amt,
                note: customConcept || (subName ? `Pago ${subName}` : `Pago ${parentItem.name}`),
                subcategory: subName
            });
            if (parentItem.nextDate && String(parentItem.nextDate).slice(0, 7) <= actionDate.slice(0, 7)) {
                const period = String(parentItem.period || 'monthly').toLowerCase();
                if (period === 'weekly') parentItem.nextDate = addDaysISO(parentItem.nextDate, 7);
                else if (period === 'biweekly') parentItem.nextDate = addDaysISO(parentItem.nextDate, 14);
                else if (period === 'bimonthly') parentItem.nextDate = addMonthsISO(parentItem.nextDate, 2);
                else if (period === 'quarterly') parentItem.nextDate = addMonthsISO(parentItem.nextDate, 3);
                else if (period === 'semiannual') parentItem.nextDate = addMonthsISO(parentItem.nextDate, 6);
                else if (period === 'annual') parentItem.nextDate = addMonthsISO(parentItem.nextDate, 12);
                else parentItem.nextDate = addMonthsISO(parentItem.nextDate, 1);
            }
            pushBankMovement({
                id: uid('mv'),
                date: actionDate,
                concept: conceptBase,
                amount: -amt,
                type: 'out',
                accountId: accId,
                module: 'Recurrentes',
                category: parentItem.name,
                subcategory: subName,
                link: { kind: 'recurring', id: parentItem.id, historyId }
            });
            return true;
        }

        if (type === 'loan') {
            parentItem.payments = parentItem.payments || [];
            const nextN = Math.min(Number(parentItem.installments || 1), Number(parentItem.paidCount || 0) + 1);
            const paymentId = uid('lp');
            parentItem.payments.push({
                id: paymentId,
                date: actionDate,
                amount: amt,
                n: nextN,
                note: customConcept || `Cuota #${nextN} · ${parentItem.name}`
            });
            if (Number(parentItem.paidCount || 0) < Number(parentItem.installments || 0)) {
                parentItem.paidCount = Number(parentItem.paidCount || 0) + 1;
                parentItem.nextDate = parentItem.paidCount < parentItem.installments
                    ? addMonthsISO(parentItem.nextDate || actionDate, 1)
                    : null;
            }
            pushBankMovement({
                id: uid('mv'),
                date: actionDate,
                concept: customConcept || `Cuota #${nextN} · ${parentItem.name}`,
                amount: -amt,
                type: 'out',
                accountId: accId,
                module: 'Préstamos',
                category: parentItem.name,
                subcategory: '',
                link: { kind: 'loan', id: parentItem.id, paymentId }
            });
            return true;
        }

        if (type === 'goal') {
            parentItem.contributions = parentItem.contributions || [];
            const contribId = uid('gc');
            parentItem.contributions.push({
                id: contribId,
                date: actionDate,
                amount: amt,
                note: customConcept || (subName ? `Aportación ${subName}` : 'Aportación'),
                subcategory: subName
            });
            parentItem.saved = round2(Number(parentItem.saved || 0) + amt);
            if (parentItem.nextDate && parentItem.frequency && parentItem.frequency !== 'none') {
                let nd = parentItem.nextDate;
                while (nd <= actionDate) {
                    if (parentItem.frequency === 'weekly') nd = addDaysISO(nd, 7);
                    else if (parentItem.frequency === 'biweekly') nd = addDaysISO(nd, 14);
                    else nd = addMonthsISO(nd, 1);
                }
                parentItem.nextDate = nd;
            }
            pushBankMovement({
                id: uid('mv'),
                date: actionDate,
                concept: conceptBase,
                amount: -amt,
                type: 'out',
                accountId: accId,
                module: 'Objetivos',
                category: parentItem.name,
                subcategory: subName,
                link: { kind: 'goal', id: parentItem.id, contribId }
            });
            return true;
        }

        if (type === 'debt') {
            const entryId = uid('de');
            if (Array.isArray(parentItem.entries)) {
                parentItem.entries.push({
                    id: entryId,
                    date: actionDate,
                    amount: amt,
                    entryType: 'favor',
                    concept: customConcept || `Devolución · ${parentItem.name}`,
                    subcategory: subName
                });
                recalcDebtTotals(parentItem);
            } else {
                parentItem.history = parentItem.history || [];
                parentItem.history.push({
                    id: entryId,
                    date: actionDate,
                    amount: amt,
                    note: customConcept || `Devolución · ${parentItem.name}`,
                    subcategory: subName
                });
                parentItem.returned = round2(Number(parentItem.returned || 0) + amt);
            }
            pushBankMovement({
                id: uid('mv'),
                date: actionDate,
                concept: customConcept || `Devolución · ${parentItem.name}`,
                amount: -amt,
                type: 'out',
                accountId: accId,
                module: 'Deudas',
                category: parentItem.name,
                subcategory: subName,
                link: { kind: 'debt', id: parentItem.id, entryId }
            });
            return true;
        }

        return false;
    }

    /**
     * Marca una fila o subcategoría como pagada en un solo sentido:
     * registra la diferencia pendiente para que el gasto real iguale al presupuesto.
     */
    function payMoneyRow(type, id) {
        if (_tickBusy) return;
        const mk = currentPeriod;
        const found = findRowOrSubcat(type, id, mk);
        if (!found) return;

        const d = getDinero();
        if (!d) return;

        const key = type === 'recurring' ? 'recurring' : type + 's';
        const parentRaw = (d[key] || []).find(x => x.id === found.parent.id);
        if (!parentRaw) return;

        const actionDate = getActionDateForPeriod(mk);
        _tickBusy = true;

        try {
            let paidTotal = 0;

            if (!found.isSub && (found.row.subcats || []).length > 0) {
                const activeSubs = found.row.subcats.filter(s => effectiveSubBudget(type, s, mk) > 0);
                if (activeSubs.length > 0) {
                    activeSubs.forEach(s => {
                        const subBudget = effectiveSubBudget(type, s, mk);
                        const subSpent = spentForSubcat(type, parentRaw, s, mk);
                        const pending = round2(subBudget - subSpent);
                        if (pending > 0.005) {
                            const liveSub = (parentRaw.subcategories || []).find(x => x.id === s.id) || s;
                            if (recordDirectPayment(d, type, parentRaw, liveSub, pending, actionDate)) {
                                paidTotal = round2(paidTotal + pending);
                            }
                        }
                    });
                } else {
                    const pending = round2(found.row.budget - found.row.spent);
                    if (pending > 0.005 && recordDirectPayment(d, type, parentRaw, null, pending, actionDate)) {
                        paidTotal = pending;
                    }
                }
            } else {
                const pending = round2(found.row.budget - found.row.spent);
                if (found.row.budget <= 0) {
                    if (window.App && App.showToast) App.showToast('Asigna primero un presupuesto a esta fila', 'warning');
                    return;
                }
                if (pending <= 0.005) return;

                const liveSub = found.isSub
                    ? ((parentRaw.subcategories || []).find(x => x.id === found.sub.id) || found.sub)
                    : null;
                if (recordDirectPayment(d, type, parentRaw, liveSub, pending, actionDate)) {
                    paidTotal = pending;
                }
            }

            if (paidTotal > 0.005) {
                persistDineroAndSync(d, 'budget-tick-paid');
                if (window.App && App.showToast) {
                    App.showToast(`Pagado: ${found.row.name} (${fmt(paidTotal)})`, 'success');
                }
                render();
            }
        } catch (err) {
            console.error('[BudgetApp] Error al marcar pago:', err);
            if (window.App && App.showToast) App.showToast('No se pudo registrar el pago', 'error');
        } finally {
            _tickBusy = false;
        }
    }

    /** Modal para editar el presupuesto mensual de una categoría o subcategoría */
    function openMoneyBudgetModal(type, id) {
        const mk = currentPeriod;
        const found = findRowOrSubcat(type, id, mk);
        if (!found) return;

        const hasBudgetedSubs = !found.isSub && (found.row.subcats || []).some(s => effectiveSubBudget(type, s, mk) > 0);
        const titleLabel = found.isSub ? `${found.parent.name} · ${found.row.name}` : found.row.name;

        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:440px;">
            <h3>✏️ Presupuesto · ${esc(titleLabel)}</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">
                Periodo: <b>${esc(App.formatPeriod(mk))}</b>
            </div>
            ${hasBudgetedSubs ? `<div style="font-size:12px;background:var(--bg);border:1px dashed var(--border);border-radius:8px;padding:8px 10px;margin-bottom:10px;color:var(--text-secondary);">
                ℹ️ Esta categoría suma automáticamente el presupuesto de sus subcategorías. Edita cada subcategoría para cambiar el total.
            </div>` : ''}
            <div class="pc-field">
                <label>Presupuesto mensual (€)</label>
                <input id="mbVal" type="number" step="0.01" min="0" value="${Number(found.row.budget || 0).toFixed(2)}" ${hasBudgetedSubs ? 'disabled' : ''}>
            </div>
            <div class="pc-modal-actions">
                <button class="pc-btn pc-btn-ghost" id="mbCancel">Cancelar</button>
                ${hasBudgetedSubs ? '' : '<button class="pc-btn pc-btn-primary" id="mbSave">Guardar</button>'}
            </div>
        </div>`;

        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });
        div.querySelector('#mbCancel').onclick = closeModal;

        const inp = div.querySelector('#mbVal');
        const saveBtn = div.querySelector('#mbSave');
        if (!hasBudgetedSubs && inp && saveBtn) {
            focusInput(inp);
            const save = () => {
                const amt = round2(parseFloat(inp.value));
                if (isNaN(amt) || amt < 0) return;

                const d = getDinero();
                if (!d) return;
                const key = type === 'recurring' ? 'recurring' : type + 's';
                const parentRaw = (d[key] || []).find(x => x.id === found.parent.id);
                if (!parentRaw) return;

                if (found.isSub) {
                    const liveSub = (parentRaw.subcategories || []).find(s => s.id === found.sub.id);
                    if (!liveSub) return;
                    liveSub.versions = liveSub.versions || {};
                    liveSub.versions[mk] = { ...(liveSub.versions[mk] || {}), budgetAmount: amt, _manualOverride: true };
                    liveSub.budgetAmount = amt;
                    persistDineroAndSync(d, 'subcat-budget-updated');
                } else {
                    if (Array.isArray(parentRaw.plannedSplits) && parentRaw.plannedSplits.length > 0) {
                        const existingSplit = parentRaw.plannedSplits.find(s => s.month === mk);
                        if (existingSplit) existingSplit.amount = amt;
                        else parentRaw.plannedSplits.push({ month: mk, amount: amt });
                    }
                    parentRaw.versions = parentRaw.versions || {};
                    parentRaw.versions[mk] = { ...(parentRaw.versions[mk] || {}), budgetAmount: amt, _manualOverride: true };
                    if (type === 'wallet' || type === 'debt') parentRaw.budgetAmount = amt;
                    else if (type === 'recurring') parentRaw.amount = amt;
                    else if (type === 'loan') parentRaw.installmentAmount = amt;
                    else if (type === 'goal') parentRaw.contribution = amt;

                    if (window.App && typeof App.updateBudgetItemAmount === 'function' && (!parentRaw.plannedSplits || !parentRaw.plannedSplits.length)) {
                        App.updateBudgetItemAmount(parentRaw.id, type, amt, mk);
                    } else {
                        persistDineroAndSync(d, 'budget-amount-updated');
                    }
                }

                if (window.App && App.showToast) {
                    App.showToast(`Presupuesto actualizado a ${fmt(amt)}`, 'success');
                }
                closeModal();
                render();
            };
            saveBtn.onclick = save;
            inp.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
        }
    }

    /** Activa o desactiva la opción "Enviar al presupuesto" (includeInBudget) en Dinero */
    function setItemBudgetInclusion(type, id, include, subId) {
        const d = getDinero();
        if (!d) return false;
        const key = type === 'recurring' ? 'recurring' : type + 's';
        const list = Array.isArray(d[key]) ? d[key] : [];
        const item = list.find(x => x.id === id);
        if (!item) return false;

        const nextVal = Boolean(include);
        if (subId) {
            const sub = (item.subcategories || []).find(s => s.id === subId);
            if (!sub) return false;
            sub.includeInBudget = nextVal;
            /* Si se activa una subcategoría, aseguramos que la categoría padre también esté enviada */
            if (nextVal && !item.includeInBudget) {
                item.includeInBudget = true;
            }
        } else {
            item.includeInBudget = nextVal;
        }

        persistDineroAndSync(d, 'budget-inclusion-changed');
        return true;
    }

    /** Modal centralizado para activar/desactivar "Enviar al presupuesto" de cualquier item de Dinero */
    function openSendToBudgetModal() {
        const d = getDinero();
        if (!d) {
            if (window.App && App.showToast) App.showToast('No se han encontrado datos de Dinero', 'warning');
            return;
        }

        const mk = currentPeriod;
        const groups = [
            { type: 'recurring', title: '🔄 Gastos recurrentes', items: (d.recurring || []).filter(r => r.active !== false) },
            { type: 'wallet',    title: '👛 Wallets',            items: d.wallets || [] },
            { type: 'loan',      title: '🏦 Préstamos',          items: (d.loans || []).filter(l => (l.paidCount || 0) < (l.installments || 0) || l.includeInBudget) },
            { type: 'goal',      title: '🎯 Objetivos de ahorro', items: d.goals || [] },
            { type: 'debt',      title: '🔄 Deudas',             items: d.debts || [] }
        ].filter(g => g.items.length > 0);

        const buildBody = () => {
            if (!groups.length) {
                return `<div class="pc-empty" style="padding:18px;">No hay elementos creados todavía en Dinero.</div>`;
            }
            return groups.map(g => {
                const activeCount = g.items.filter(it => Boolean(it.includeInBudget)).length;
                const rowsHtml = g.items.map(it => {
                    const checked = Boolean(it.includeInBudget);
                    const estBud = g.type === 'loan'
                        ? (effectiveBudget(it, mk) || Number(it.installmentAmount || 0))
                        : g.type === 'goal'
                            ? (effectiveBudget(it, mk) || Number(it.contribution || 0))
                            : g.type === 'recurring'
                                ? (effectiveBudget(it, mk) || Number(it.amount || 0))
                                : effectiveBudget(it, mk);

                    const subs = Array.isArray(it.subcategories) ? it.subcategories : [];
                    const subsHtml = subs.map(sc => {
                        const subChecked = checked && sc.includeInBudget !== false;
                        const subBud = effectiveBudget(sc, mk);
                        return `<div class="pc-stb-row is-sub">
                            <div style="min-width:0;">
                                <div style="font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                    ${renderIcon(sc.icon || '·', 13)} ${esc(sc.name)}
                                </div>
                                <div style="font-size:10.5px;color:var(--text-muted);">Presupuesto: ${subBud > 0 ? fmt(subBud) : '—'}</div>
                            </div>
                            <label class="pc-switch" title="${subChecked ? 'Incluida en el presupuesto' : 'Excluida del presupuesto'}">
                                <input type="checkbox" data-stb-type="${g.type}" data-stb-id="${esc(it.id)}" data-stb-sub="${esc(sc.id)}" ${subChecked ? 'checked' : ''}>
                                <span class="pc-switch-slider"></span>
                            </label>
                        </div>`;
                    }).join('');

                    return `<div class="pc-stb-row">
                        <div style="min-width:0;">
                            <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                ${renderIcon(it.emoji, 15)} ${esc(it.name)}
                            </div>
                            <div style="font-size:11px;color:var(--text-muted);">
                                ${estBud > 0 ? `Presupuesto mes: <b>${fmt(estBud)}</b>` : 'Sin presupuesto mensual asignado'}
                            </div>
                        </div>
                        <label class="pc-switch" title="${checked ? 'Enviado al presupuesto' : 'No aparece en el presupuesto'}">
                            <input type="checkbox" data-stb-type="${g.type}" data-stb-id="${esc(it.id)}" ${checked ? 'checked' : ''}>
                            <span class="pc-switch-slider"></span>
                        </label>
                    </div>${subsHtml}`;
                }).join('');

                return `<div class="pc-stb-group">
                    <div class="pc-stb-group-title">
                        <span>${g.title}</span>
                        <span>${activeCount} / ${g.items.length} activos</span>
                    </div>
                    ${rowsHtml}
                </div>`;
            }).join('');
        };

        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:540px;">
            <h3>📤 Enviar al Presupuesto (Dinero)</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">
                Solo los elementos con el interruptor activado aparecerán en <b>Presupuesto Común</b>. Los cambios se sincronizan automáticamente con Dinero.
            </div>
            <div id="stbList" style="max-height:420px;overflow-y:auto;padding-right:4px;">
                ${buildBody()}
            </div>
            <div class="pc-modal-actions" style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px;">
                <button class="pc-btn pc-btn-primary" id="stbClose">Listo</button>
            </div>
        </div>`;

        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });
        div.querySelector('#stbClose').onclick = closeModal;

        const listEl = div.querySelector('#stbList');
        listEl.addEventListener('change', e => {
            const cb = e.target.closest('input[data-stb-type]');
            if (!cb) return;
            const type = cb.dataset.stbType;
            const id = cb.dataset.stbId;
            const subId = cb.dataset.stbSub || null;
            const ok = setItemBudgetInclusion(type, id, cb.checked, subId);
            if (ok) {
                render();
                listEl.innerHTML = buildBody();
                if (window.App && App.showToast) {
                    App.showToast(cb.checked ? 'Enviado al presupuesto' : 'Quitado del presupuesto', 'info');
                }
            }
        });
    }

    /** Modal rápido para incluir cualquier otro wallet en el presupuesto del mes actual */
    function openAddWalletToBudgetModal() {
        const available = getUnbudgetedWallets();
        if (!available.length) {
            if (window.App && App.showToast) App.showToast('Todos los wallets ya están enviados al presupuesto', 'info');
            return;
        }
        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:440px;">
            <h3>👛 Enviar Wallet al Presupuesto</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">
                Activará <b>"Enviar al presupuesto"</b> en Dinero para este wallet y fijará su presupuesto desde <b>${esc(App.formatPeriod(currentPeriod))}</b>.
            </div>
            <div class="pc-field">
                <label>Wallet</label>
                <select id="awWalletId" style="width:100%;">
                    ${available.map(w => `<option value="${esc(w.id)}">${esc(w.name)} (Saldo actual: ${fmt(walletRealBalance(w))})</option>`).join('')}
                </select>
            </div>
            <div class="pc-field">
                <label>Presupuesto mensual (€)</label>
                <input id="awBudgetVal" type="number" step="0.01" min="0" value="50.00">
            </div>
            <div class="pc-modal-actions">
                <button class="pc-btn pc-btn-ghost" id="awCancel">Cancelar</button>
                <button class="pc-btn pc-btn-primary" id="awSave">Activar y añadir</button>
            </div>
        </div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });

        const inp = div.querySelector('#awBudgetVal');
        const sel = div.querySelector('#awWalletId');
        const syncDefaultBudget = () => {
            const w = available.find(x => x.id === sel.value);
            if (!w) return;
            const curBud = effectiveBudget(w, currentPeriod);
            if (curBud > 0) inp.value = curBud.toFixed(2);
        };
        sel.addEventListener('change', syncDefaultBudget);
        syncDefaultBudget();
        focusInput(inp);
        div.querySelector('#awCancel').onclick = closeModal;

        const save = () => {
            const wid = sel.value;
            const amt = round2(parseFloat(inp.value));
            if (!wid || isNaN(amt) || amt < 0) return;

            /* 1. Activamos includeInBudget en Dinero */
            setItemBudgetInclusion('wallet', wid, true);

            /* 2. Guardamos el importe presupuestado para el mes */
            if (window.App && typeof App.updateBudgetItemAmount === 'function') {
                App.updateBudgetItemAmount(wid, 'wallet', amt, currentPeriod);
            } else {
                const d = getDinero();
                const w = d && (d.wallets || []).find(x => x.id === wid);
                if (w) {
                    w.budgetAmount = amt;
                    w.versions = w.versions || {};
                    w.versions[currentPeriod] = { ...(w.versions[currentPeriod] || {}), budgetAmount: amt };
                    persistDineroAndSync(d, 'wallet-budget-updated');
                }
            }
            if (window.App && App.showToast) App.showToast('Wallet enviado al presupuesto', 'success');
            closeModal();
            render();
        };
        div.querySelector('#awSave').onclick = save;
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    }

    /** Obtiene los movimientos del mes para el modal de detalle */
    function getMonthEntriesForEntity(type, rawItem, sub, mk) {
        mk = mk || currentPeriod;
        if (!rawItem) return [];

        let list = [];
        if (type === 'wallet') {
            const isGroc = isGroceriesWalletObj(rawItem);
            list = (rawItem.movements || [])
                .filter(m => dateInLogicalMonth(m.date, mk, isGroc) && (!sub || entryMatchesSub(m, sub)))
                .map(m => ({
                    date: m.date,
                    concept: m.concept || (m.type === 'in' ? 'Aportación' : 'Gasto'),
                    amount: Number(m.amount || 0),
                    sign: m.type === 'in' ? '+' : '−',
                    cls: m.type === 'in' ? 'pc-pos' : 'pc-neg',
                    sub: m.subcategory || ''
                }));
        } else if (type === 'recurring') {
            list = (rawItem.history || [])
                .filter(h => String(h.date || '').startsWith(mk) && (!sub || entryMatchesSub(h, sub)))
                .map(h => ({
                    date: h.date,
                    concept: h.note || h.concept || rawItem.name,
                    amount: Math.abs(Number(h.amount || 0)),
                    sign: '−',
                    cls: 'pc-neg',
                    sub: h.subcategory || ''
                }));
        } else if (type === 'loan') {
            list = (rawItem.payments || [])
                .filter(p => String(p.date || '').startsWith(mk))
                .map(p => ({
                    date: p.date,
                    concept: p.note || `Cuota ${rawItem.name}`,
                    amount: Number(p.amount || 0),
                    sign: '−',
                    cls: 'pc-neg',
                    sub: ''
                }));
        } else if (type === 'goal') {
            list = (rawItem.contributions || [])
                .filter(c => String(c.date || '').startsWith(mk) && (!sub || entryMatchesSub(c, sub)))
                .map(c => ({
                    date: c.date,
                    concept: c.note || `Aportación ${rawItem.name}`,
                    amount: Number(c.amount || 0),
                    sign: '+',
                    cls: 'pc-pos',
                    sub: c.subcategory || ''
                }));
        } else if (type === 'debt') {
            const source = (Array.isArray(rawItem.entries) && rawItem.entries.length > 0)
                ? rawItem.entries.filter(e => e.entryType === 'favor' || e.entryType === 'payment')
                : (rawItem.history || []);
            list = source
                .filter(h => String(h.date || '').startsWith(mk) && (!sub || entryMatchesSub(h, sub)))
                .map(h => ({
                    date: h.date,
                    concept: h.concept || h.note || `Devolución ${rawItem.name}`,
                    amount: Number(h.amount || 0),
                    sign: '−',
                    cls: 'pc-neg',
                    sub: h.subcategory || ''
                }));
        }
        return list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    }

    /** Modal operativo unificado para registrar gasto real o consultar movimientos */
    function openEntityDetailModal(type, parentId, subId, focusSpent) {
        const targetId = subId || parentId;
        const found = findRowOrSubcat(type, targetId, currentPeriod);
        if (!found) return;

        const parentRaw = found.parent.raw;
        const sub = found.isSub ? found.sub : null;
        const acc = sub ? resolveSubAccount(parentRaw, sub) : resolveItemAccount(parentRaw);
        const mk = currentPeriod;

        const budget = found.row.budget;
        const spent = found.row.spent;
        const pendingMonth = round2(Math.max(0, budget - spent));

        let availLabel = 'Disponible';
        let availVal = round2(budget - spent);
        if (type === 'wallet') {
            availLabel = found.isSub ? 'Saldo Subcategoría' : 'Saldo Real Wallet';
            availVal = found.isSub ? subWalletRealBalance(parentRaw, sub) : walletRealBalance(parentRaw);
        } else if (type === 'loan') {
            availLabel = 'Capital Pendiente';
            availVal = round2((Number(parentRaw.installments || 0) - Number(parentRaw.paidCount || 0)) * Number(parentRaw.installmentAmount || 0));
        } else if (type === 'goal' && parentRaw.target != null) {
            availLabel = 'Falta para Meta';
            availVal = Math.max(0, round2(Number(parentRaw.target) - Number(parentRaw.saved || 0)));
        } else if (type === 'debt') {
            availLabel = 'Deuda Pendiente';
            const net = getDebtNetBalance(parentRaw);
            availVal = net < 0 ? Math.abs(net) : 0;
        }

        const entries = getMonthEntriesForEntity(type, parentRaw, sub, mk);
        const today = localTodayISO();
        const defaultDate = today.startsWith(mk) ? today : `${mk}-01`;
        const subcats = Array.isArray(parentRaw.subcategories) ? parentRaw.subcategories : [];

        const titleLabel = found.isSub
            ? `${found.parent.name} · ${found.row.name}`
            : found.row.name;

        const typeActionLabel = {
            wallet: 'Registrar movimiento',
            recurring: 'Registrar pago real',
            loan: 'Registrar cuota / pago',
            goal: 'Registrar aportación',
            debt: 'Registrar devolución'
        }[type] || 'Registrar movimiento';

        const subcatSelectorHtml = (type === 'wallet' && subcats.length > 0)
            ? `<div class="pc-field" style="margin:0;">
                <label>Subcategoría</label>
                <select id="emSubcat" style="width:100%;">
                    <option value="">(General · ${esc(found.parent.name)})</option>
                    ${subcats.map(s => `<option value="${esc(s.name)}" ${sub && sub.id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
                </select>
               </div>`
            : '';

        const walletTypeHtml = type === 'wallet'
            ? `<div class="pc-field" style="margin:0;">
                <label>Tipo</label>
                <select id="emMovType" style="width:100%;">
                    <option value="out" selected>💸 Gasto (salida)</option>
                    <option value="in">💰 Aportación / Ingreso</option>
                </select>
               </div>`
            : '';

        const loanQuickBtn = (type === 'loan' && !found.isSub)
            ? `<button class="pc-btn pc-btn-primary" id="emPayLoanCuota" style="width:100%;margin-bottom:10px;">✔ Pagar cuota mensual (${fmt(parentRaw.installmentAmount || budget)})</button>`
            : '';

        const entriesHtml = entries.length
            ? entries.map(en => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px dashed var(--border-light);font-size:13px;gap:8px;">
                <div style="min-width:0;">
                    <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(en.concept)}</div>
                    <div style="font-size:11px;color:var(--text-muted);">${App.formatDate(en.date)}${en.sub ? ` · ${esc(en.sub)}` : ''}</div>
                </div>
                <b class="${en.cls}" style="flex-shrink:0;">${en.sign}${fmt(en.amount)}</b>
            </div>`).join('')
            : `<div class="pc-empty" style="padding:12px;font-size:12px;">Sin movimientos registrados en ${esc(App.formatPeriod(mk))}</div>`;

        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:540px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px;">
                <h3 style="margin:0;display:flex;align-items:center;gap:8px;">
                    ${renderIcon(found.row.icon || found.parent.icon, 20)}
                    <span>${esc(titleLabel)}</span>
                </h3>
                ${acc ? `<span style="font-size:11px;padding:3px 8px;border-radius:999px;background:var(--bg);border:1px solid var(--border);color:var(--text-secondary);font-weight:700;">${renderIcon(acc.icon || '🏦', 13)} ${esc(acc.name)}</span>` : ''}
            </div>
            <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:12px;">
                Periodo: <b>${esc(App.formatPeriod(mk))}</b>
            </div>

            <div class="pc-week-modal-kpis">
                <div class="pc-wm-kpi" style="cursor:pointer;" id="emEditBudgetKpi" title="Clic para editar presupuesto">
                    <small>Presupuesto ✏️</small>
                    <strong>${fmt(budget)}</strong>
                </div>
                <div class="pc-wm-kpi">
                    <small>Gasto Real</small>
                    <strong class="${spent > budget && budget > 0 ? 'pc-neg' : 'pc-pos'}">${fmt(spent)}</strong>
                </div>
                <div class="pc-wm-kpi">
                    <small>${esc(availLabel)}</small>
                    <strong class="${availVal < 0 ? 'pc-neg' : 'pc-pos'}">${fmt(availVal)}</strong>
                </div>
            </div>

            <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:12px;margin:12px 0;">
                <div style="font-weight:700;font-size:12.5px;margin-bottom:10px;color:var(--text-secondary);">➕ ${esc(typeActionLabel)}</div>
                ${loanQuickBtn}
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
                    <div class="pc-field" style="margin:0;">
                        <label>Importe (€)</label>
                        <input id="emAmount" type="number" step="0.01" min="0.01" value="${pendingMonth > 0 ? pendingMonth.toFixed(2) : ''}" placeholder="0.00">
                    </div>
                    <div class="pc-field" style="margin:0;">
                        <label>Fecha</label>
                        <input id="emDate" type="date" value="${defaultDate}">
                    </div>
                    ${walletTypeHtml}
                    ${subcatSelectorHtml}
                </div>
                <div class="pc-field" style="margin:0 0 10px 0;">
                    <label>Concepto / Nota</label>
                    <input id="emConcept" type="text" placeholder="${esc(found.row.name)}" value="">
                </div>
                <button class="pc-btn pc-btn-primary" id="emAddMov" style="width:100%;">💾 Guardar movimiento</button>
            </div>

            <div class="pc-wm-section" style="margin-top:10px;">
                <div class="pc-wm-title">🧾 Movimientos de ${esc(App.formatPeriod(mk))} (${entries.length})</div>
                <div style="max-height:200px;overflow-y:auto;">${entriesHtml}</div>
            </div>
            <div class="pc-modal-actions" style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px;flex-wrap:wrap;">
                <button class="pc-btn pc-btn-ghost" id="emEditBudgetBtn">✏️ Cambiar presupuesto</button>
                <button class="pc-btn pc-btn-ghost" id="emRemoveFromBudget" style="color:var(--pc-neg);" title="Desactivar 'Enviar al presupuesto' en Dinero">📤 Quitar del presupuesto</button>
                <button class="pc-btn pc-btn-ghost" id="emClose" style="margin-left:auto;">Cerrar</button>
            </div>
        </div>`;

        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });

        const amtInp = div.querySelector('#emAmount');
        if (focusSpent && amtInp) focusInput(amtInp);

        div.querySelector('#emClose').onclick = closeModal;
        const goEditBudget = () => { closeModal(); openMoneyBudgetModal(type, targetId); };
        div.querySelector('#emEditBudgetBtn').onclick = goEditBudget;
        div.querySelector('#emEditBudgetKpi').onclick = goEditBudget;

        const rmBudgetBtn = div.querySelector('#emRemoveFromBudget');
        if (rmBudgetBtn) {
            rmBudgetBtn.onclick = () => {
                setItemBudgetInclusion(type, parentRaw.id, false, found.isSub ? sub.id : null);
                if (window.App && App.showToast) {
                    App.showToast(`«${titleLabel}» quitado del presupuesto`, 'info');
                }
                closeModal();
                render();
            };
        }

        const payLoanBtn = div.querySelector('#emPayLoanCuota');
        if (payLoanBtn) {
            payLoanBtn.onclick = () => {
                const cuotaAmt = round2(Number(parentRaw.installmentAmount || budget || 0));
                if (cuotaAmt <= 0) return;
                const d = getDinero();
                if (!d) return;
                const liveLoan = (d.loans || []).find(l => l.id === parentRaw.id);
                if (!liveLoan) return;
                const dateVal = (div.querySelector('#emDate') && div.querySelector('#emDate').value) || defaultDate;
                if (recordDirectPayment(d, 'loan', liveLoan, null, cuotaAmt, dateVal)) {
                    persistDineroAndSync(d, 'loan-cuota-paid');
                    if (window.App && App.showToast) App.showToast(`Cuota registrada (${fmt(cuotaAmt)})`, 'success');
                    render();
                    openEntityDetailModal(type, parentId, subId, false);
                }
            };
        }

        const submitMove = () => {
            const amount = round2(parseFloat(amtInp.value));
            if (isNaN(amount) || amount <= 0) {
                if (window.App && App.showToast) App.showToast('Introduce un importe válido mayor que 0', 'warning');
                focusInput(amtInp);
                return;
            }
            const dateVal = (div.querySelector('#emDate') && div.querySelector('#emDate').value) || defaultDate;
            const rawConcept = (div.querySelector('#emConcept') && div.querySelector('#emConcept').value.trim()) || found.row.name;
            const subSel = div.querySelector('#emSubcat');
            const chosenSubName = subSel ? subSel.value : (sub ? sub.name : '');

            const d = getDinero();
            if (!d) return;
            const key = type === 'recurring' ? 'recurring' : type + 's';
            const liveParent = (d[key] || []).find(x => x.id === parentRaw.id) || parentRaw;
            const liveSubcats = Array.isArray(liveParent.subcategories) ? liveParent.subcategories : [];
            const chosenSubObj = chosenSubName
                ? (liveSubcats.find(s => String(s.name || '').toLowerCase() === chosenSubName.toLowerCase()) || sub)
                : null;

            if (type === 'wallet') {
                const movType = (div.querySelector('#emMovType') && div.querySelector('#emMovType').value) || 'out';
                if (movType === 'out') {
                    recordDirectPayment(d, 'wallet', liveParent, chosenSubObj, amount, dateVal, rawConcept);
                    persistDineroAndSync(d, 'wallet-movement-added');
                } else {
                    liveParent.movements = liveParent.movements || [];
                    const wmId = uid('wm');
                    liveParent.movements.push({
                        id: wmId,
                        date: dateVal,
                        concept: rawConcept,
                        amount,
                        type: 'in',
                        subcategory: chosenSubObj ? chosenSubObj.name : ''
                    });
                    persistDineroAndSync(d, 'wallet-movement-added');
                }
                if (window.App && App.showToast) App.showToast(`Movimiento guardado (${fmt(amount)})`, 'success');
                render();
                openEntityDetailModal(type, parentId, subId, false);
                return;
            }

            if (recordDirectPayment(d, type, liveParent, chosenSubObj, amount, dateVal, rawConcept)) {
                persistDineroAndSync(d, 'budget-movement-added');
                if (window.App && App.showToast) App.showToast(`Registro guardado (${fmt(amount)})`, 'success');
                render();
                openEntityDetailModal(type, parentId, subId, false);
            }
        };

        div.querySelector('#emAddMov').onclick = submitMove;
        if (amtInp) amtInp.addEventListener('keydown', e => { if (e.key === 'Enter') submitMove(); });
    }

    function openMoneyModal(type, id, subId) {
        openEntityDetailModal(type, id, subId || null, false);
    }

    function openMoneySpentModal(type, id, subId) {
        openEntityDetailModal(type, id, subId || null, true);
    }

    /* =========================================================
       MODALES DE SEMANA
       ========================================================= */
    function closeModal() {
        const b = document.getElementById('pcBackdrop');
        if (b) b.remove();
    }

    function openWeekCountModal() {
        closeModal();
        const cur = getWeekCount(currentPeriod);
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal"><h3>⚙️ Configurar Semanas · ${esc(App.formatPeriod(currentPeriod))}</h3>
            <div class="pc-field"><label>Número de semanas</label>
                <select id="wcN">
                    <option value="4" ${cur === 4 ? 'selected' : ''}>4 semanas</option>
                    <option value="5" ${cur === 5 ? 'selected' : ''}>5 semanas</option>
                </select>
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin:8px 0 12px;">
                💡 Cada semana va de <b>lunes a domingo</b>. La semana 1 del mes siguiente comenzará automáticamente el lunes posterior al último domingo de este mes.
            </div>
            <div class="pc-modal-actions"><button class="pc-btn pc-btn-ghost" id="wcCancel">Cancelar</button>
            <button class="pc-btn pc-btn-primary" id="wcSave">Aplicar</button></div></div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });
        div.querySelector('#wcCancel').onclick = closeModal;
        div.querySelector('#wcSave').onclick = () => {
            const n = Number(div.querySelector('#wcN').value);
            setWeekCount(currentPeriod, n);
            App.saveData();
            closeModal();
            render();
        };
    }

    function openWeekRowModal(idx) {
        const mk = currentPeriod;
        const range = getWeekRanges(mk).find(r => r.idx === idx);
        if (!range) return;
        const eff = getWeekEffectiveBudget(idx, mk);
        const spent = getWeekSpent(idx, mk);

        const gw = getGroceriesWallet();
        const gwAcc = gw ? resolveItemAccount(gw) : null;
        const movs = gw && Array.isArray(gw.movements)
            ? gw.movements.filter(m => {
                const d = String(m.date || '').slice(0, 10);
                return d >= range.start && d <= range.end && (m.type === 'out' || isWalletBalanceRefund(m));
            })
            : [];

        const transfers = getTransfersForMonth(mk).filter(t => Number(t.fromWeekIdx) === idx || Number(t.toWeekIdx) === idx);
        const releases = getReleasesForMonth(mk).filter(r => Number(r.weekIdx) === idx);

        const transferHtml = (transfers.length || releases.length)
            ? transfers.map(t => {
                const isIn = Number(t.toWeekIdx) === idx;
                return `<div class="pc-week-transfer-line ${isIn ? 'in' : 'out'}">
                    <span>${isIn ? '⬅️ Recibido de' : '➡️ Enviado a'} Semana ${isIn ? t.fromWeekIdx : t.toWeekIdx}</span>
                    <strong>${isIn ? '+' : '−'}${fmt(t.amount)}</strong>
                    <small>${App.formatDate(t.date)}</small>
                </div>`;
            }).concat(releases.map(r => `
                <div class="pc-week-transfer-line out">
                    <span>💸 Liberado de Groceries</span>
                    <strong>−${fmt(r.amount)}</strong>
                    <small>${App.formatDate(r.date)}</small>
                </div>`)).join('')
            : '<div class="pc-empty" style="padding:10px;font-size:12px;">Sin arrastres ni liberaciones</div>';

        const movsHtml = movs.length
            ? movs.map(m => `<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px dashed var(--border-light);font-size:13px;">
                <div><div style="font-weight:600;">${esc(m.concept)}</div>
                     <div style="font-size:11px;color:var(--text-muted);">${App.formatDate(m.date)}</div></div>
                <b class="${m.type === 'out' ? 'pc-neg' : 'pc-pos'}">${m.type === 'out' ? '−' : '+'}${fmt(m.amount)}</b>
            </div>`).join('')
            : '<div class="pc-empty" style="padding:10px;font-size:12px;">Sin movimientos registrados en esta semana</div>';

        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:520px;">
            <h3>📅 Semana ${idx} · ${shortDate(range.start)} → ${shortDate(range.end)}</h3>

            <div class="pc-week-modal-kpis">
                <div class="pc-wm-kpi"><small>Presupuesto</small><strong>${fmt(eff)}</strong></div>
                <div class="pc-wm-kpi"><small>Gastado</small><strong class="${spent > eff ? 'pc-neg' : 'pc-pos'}">${fmt(spent)}</strong></div>
                <div class="pc-wm-kpi"><small>Disponible</small><strong class="${eff - spent >= 0 ? 'pc-pos' : 'pc-neg'}">${fmt(eff - spent)}</strong></div>
            </div>

            <div class="pc-wm-section">
                <div class="pc-wm-title">🔄 Historial de arrastres y liberaciones</div>
                ${transferHtml}
            </div>

            <div class="pc-wm-section">
                <div class="pc-wm-title">🧾 Movimientos / ajustes de esta semana</div>
                ${movsHtml}
            </div>

            <div class="pc-modal-actions" style="margin-top:18px;border-top:1px solid var(--border);padding-top:14px;flex-wrap:wrap;">
                ${gwAcc ? `<button class="pc-btn pc-btn-ghost" id="wrmSyncCard">💳 Actualizar saldo</button>` : ''}
                <button class="pc-btn pc-btn-ghost" id="wrmTransfer">↪️ Mover</button>
                <button class="pc-btn pc-btn-ghost" id="wrmCancel">Cerrar</button>
                <button class="pc-btn pc-btn-primary" id="wrmEdit">Editar presupuesto</button>
            </div>
        </div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });
        div.querySelector('#wrmCancel').onclick = closeModal;
        div.querySelector('#wrmTransfer').onclick = () => { closeModal(); openTransferBudgetModal(idx); };
        div.querySelector('#wrmEdit').onclick = () => { closeModal(); openWeekBudgetModal(idx); };
        const syncBtn = div.querySelector('#wrmSyncCard');
        if (syncBtn && gwAcc) {
            syncBtn.onclick = () => { closeModal(); openUpdateBalanceModal(gwAcc.id, idx); };
        }
    }

    function openWeekBudgetModal(idx) {
        const mk = currentPeriod;
        const n = getWeekCount(mk);
        const totalBudget = round2(Math.max(0, getGroceriesBudget(mk)));
        const ranges = getWeekRanges(mk);
        const eff = getWeekEffectiveBudget(idx, mk);

        const cfg = (data().pcWeekConfig && data().pcWeekConfig[mk]) || {};
        const currentManual = { ...(cfg.manualBudgets || {}) };

        const simulatedManualForMax = { ...currentManual };
        const otherPinnedKeys = [];
        for (let i = 1; i <= n; i++) {
            if (i !== idx && simulatedManualForMax[i] !== undefined) otherPinnedKeys.push(i);
        }
        if (otherPinnedKeys.length >= n - 1 && n > 1) {
            const releaseIdx = idx !== n ? n : n - 1;
            delete simulatedManualForMax[releaseIdx];
        }
        let otherPinnedSum = 0;
        for (let i = 1; i <= n; i++) {
            if (i !== idx && simulatedManualForMax[i] !== undefined) {
                otherPinnedSum = round2(otherPinnedSum + Number(simulatedManualForMax[i] || 0));
            }
        }
        const maxForThisWeek = round2(Math.max(0, totalBudget - otherPinnedSum));

        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:480px;">
            <h3>✏️ Presupuesto · Semana ${idx}</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">
                Presupuesto total Groceries &amp; Leisure: <b>${fmt(totalBudget)}</b> · Máximo para Semana ${idx}: <b>${fmt(maxForThisWeek)}</b>
            </div>
            <div class="pc-field">
                <label>Presupuesto para Semana ${idx} (€)</label>
                <input id="wbVal" type="number" step="0.01" min="0" max="${maxForThisWeek.toFixed(2)}" value="${eff.toFixed(2)}">
            </div>
            <div id="wbWarn" style="display:none;font-size:11.5px;color:var(--pc-neg);margin-top:4px;font-weight:700;"></div>
            <div id="wbPreview" style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-top:10px;font-size:12px;"></div>
            <div style="font-size:11.5px;color:var(--text-muted);margin-top:8px;">
                ⚖️ El resto del presupuesto total (<b>${fmt(totalBudget)}</b>) se reparte automáticamente entre las semanas restantes.
            </div>
            <div class="pc-modal-actions" style="margin-top:14px;flex-wrap:wrap;">
                ${Object.keys(currentManual).length > 0 ? `<button type="button" class="pc-btn pc-btn-ghost" id="wbResetAuto" style="margin-right:auto;font-size:11.5px;">🔄 Reparto igualitario</button>` : ''}
                <button class="pc-btn pc-btn-ghost" id="wbCancel">Cancelar</button>
                <button class="pc-btn pc-btn-primary" id="wbSave">Guardar</button>
            </div>
        </div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });

        const inp = div.querySelector('#wbVal');
        const warnEl = div.querySelector('#wbWarn');
        const previewEl = div.querySelector('#wbPreview');

        function updateLivePreview() {
            const raw = parseFloat(inp.value);
            const entered = isNaN(raw) ? 0 : round2(Math.max(0, raw));
            const clamped = Math.min(entered, maxForThisWeek);

            if (entered > maxForThisWeek + 0.005) {
                warnEl.style.display = 'block';
                warnEl.textContent = `⚠️ El total de Groceries es ${fmt(totalBudget)}. Se ajustará al máximo disponible (${fmt(maxForThisWeek)}).`;
            } else {
                warnEl.style.display = 'none';
            }

            const nextManual = { ...simulatedManualForMax, [idx]: clamped };
            const previewAllocs = computeWeekAllocations(mk, nextManual);

            const lines = ranges.map(r => {
                const isTarget = r.idx === idx;
                const val = previewAllocs[r.idx] != null ? previewAllocs[r.idx] : 0;
                return `<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;${isTarget ? 'font-weight:800;color:var(--primary);' : 'color:var(--text-secondary);'}">
                    <span>${esc(r.label)} (${shortDate(r.start)}–${shortDate(r.end)})</span>
                    <span class="pc-num">${fmt(val)}</span>
                </div>`;
            }).join('');

            const sumAll = round2(Object.values(previewAllocs).reduce((s, v) => s + Number(v || 0), 0));
            previewEl.innerHTML = `
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--text-muted);margin-bottom:4px;">Vista previa del mes</div>
                ${lines}
                <div style="display:flex;justify-content:space-between;border-top:1px dashed var(--border);margin-top:5px;padding-top:5px;font-weight:800;">
                    <span>Total asignado</span>
                    <span class="pc-num">${fmt(sumAll)} / ${fmt(totalBudget)}</span>
                </div>`;
        }

        inp.addEventListener('input', updateLivePreview);
        updateLivePreview();
        focusInput(inp);

        div.querySelector('#wbCancel').onclick = closeModal;

        const resetBtn = div.querySelector('#wbResetAuto');
        if (resetBtn) {
            resetBtn.onclick = () => {
                if (data().pcWeekConfig && data().pcWeekConfig[mk]) {
                    delete data().pcWeekConfig[mk].manualBudgets;
                }
                App.saveData();
                closeModal();
                render();
                if (window.App && App.showToast) App.showToast('Presupuesto semanal restablecido a reparto equitativo', 'success');
            };
        }

        const save = () => {
            const raw = parseFloat(inp.value);
            if (isNaN(raw) || raw < 0) return;
            const applied = setManualWeekBudget(idx, raw, mk);
            if (round2(raw) > applied + 0.005 && window.App && App.showToast) {
                App.showToast(`Ajustado a ${fmt(applied)} para no superar el presupuesto total (${fmt(totalBudget)})`, 'info');
            }
            closeModal();
            render();
        };
        div.querySelector('#wbSave').onclick = save;
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    }

    function openWeekSpentModal(idx) {
        openWeekRowModal(idx);
    }

    /* =========================================================
       MODAL MOVER PRESUPUESTO (Accesible desde el detalle de la semana)
       ========================================================= */
    function openTransferBudgetModal(idx) {
        const mk = currentPeriod;
        const n = getWeekCount(mk);
        const others = [];
        for (let i = 1; i <= n; i++) if (i !== idx) others.push(i);
        const eff = getWeekEffectiveBudget(idx, mk);

        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:460px">
            <h3>↪️ Gestionar presupuesto · Semana ${idx}</h3>
            <div class="pc-field" style="margin-bottom: 12px;">
                <label>Elige una acción</label>
                <select id="tbAction" style="width:100%; padding: 10px; border-radius: 8px; border: 1px solid var(--border); font-weight: 600;">
                    <option value="next">➡️ Arrastrar a la semana siguiente</option>
                    <option value="custom">🎯 Arrastrar a una semana específica</option>
                    <option value="release">💸 Liberar de Groceries</option>
                </select>
            </div>

            <div id="tbNextFields" style="display: none;">
                <div class="pc-field"><label>Importe a mover (€)</label><input id="tbNextAmt" type="number" step="0.01" min="0" value="10" style="width:100%;"></div>
            </div>

            <div id="tbCustomFields" style="display: none;">
                <div class="pc-field"><label>Semana destino</label>
                    <select id="tbCustomTo" style="width:100%; padding: 10px; border-radius: 8px; border: 1px solid var(--border);">
                        ${others.map(i => `<option value="${i}">Semana ${i}</option>`).join('')}
                    </select></div>
                <div class="pc-field"><label>Importe a mover (€)</label><input id="tbCustomAmt" type="number" step="0.01" min="0" value="10" style="width:100%;"></div>
            </div>

            <div id="tbReleaseFields" style="display: none;">
                <div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px;">El importe sale de esta semana y vuelve a la cuenta.</div>
                <div class="pc-field"><label>Importe a liberar (€)</label><input id="tbReleaseAmt" type="number" step="0.01" min="0" value="${eff.toFixed(2)}" style="width:100%;"></div>
            </div>

            <div class="pc-modal-actions" style="margin-top:16px">
                <button class="pc-btn pc-btn-ghost" id="tbCancel">Cancelar</button>
                <button class="pc-btn pc-btn-primary" id="tbSave">Aplicar</button>
            </div>
        </div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });

        const sel = div.querySelector('#tbAction');
        const fNext = div.querySelector('#tbNextFields');
        const fCustom = div.querySelector('#tbCustomFields');
        const fRelease = div.querySelector('#tbReleaseFields');
        sel.onchange = () => {
            fNext.style.display = sel.value === 'next' ? 'block' : 'none';
            fCustom.style.display = sel.value === 'custom' ? 'block' : 'none';
            fRelease.style.display = sel.value === 'release' ? 'block' : 'none';
        };
        sel.value = 'next';
        sel.onchange();

        div.querySelector('#tbCancel').onclick = closeModal;
        div.querySelector('#tbSave').onclick = () => {
            const action = sel.value;
            if (action === 'next') {
                const amt = Number(div.querySelector('#tbNextAmt').value);
                if (idx < n) { addWeekTransfer(idx, idx + 1, amt, mk); closeModal(); render(); }
                else App.showToast('No hay semana siguiente', 'warning');
            } else if (action === 'custom') {
                const toIdx = Number(div.querySelector('#tbCustomTo').value);
                const amt = Number(div.querySelector('#tbCustomAmt').value);
                addWeekTransfer(idx, toIdx, amt, mk);
                closeModal();
                render();
            } else if (action === 'release') {
                const amt = Number(div.querySelector('#tbReleaseAmt').value);
                releaseFromGroceries(idx, amt, mk);
                closeModal();
                render();
            }
        };
    }

    function openMonthTransfersModal() {
        const mk = currentPeriod;
        const transfers = getTransfersForMonth(mk);
        const releases = getReleasesForMonth(mk);
        const all = transfers.map(t => ({ date: t.date, label: `S${t.fromWeekIdx} → S${t.toWeekIdx}`, amount: t.amount, kind: 'transfer' }))
            .concat(releases.map(r => ({ date: r.date, label: `Liberado de S${r.weekIdx}`, amount: r.amount, kind: 'release' })))
            .sort((a, b) => String(a.date).localeCompare(String(b.date)));

        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:520px;">
            <h3>📋 Arrastres y liberaciones · ${esc(App.formatPeriod(mk))}</h3>
            <div style="max-height:400px;overflow-y:auto;margin-top:14px;">
                ${all.length ? all.map(t => `
                    <div class="pc-week-transfer-line ${t.kind === 'release' ? 'out' : ''}">
                        <span>${t.kind === 'transfer' ? '🔁' : '💸'} ${esc(t.label)}</span>
                        <strong>${fmt(t.amount)}</strong>
                        <small>${App.formatDate(t.date)}</small>
                    </div>`).join('') : '<div class="pc-empty">Sin arrastres este mes</div>'}
            </div>
            <div class="pc-modal-actions" style="margin-top:16px">
                <button class="pc-btn pc-btn-ghost" id="mtmClose">Cerrar</button>
            </div>
        </div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });
        div.querySelector('#mtmClose').onclick = closeModal;
    }

    /* =========================================================
       CUENTAS · ACTUALIZACIÓN INTELIGENTE DE SALDO
       ========================================================= */
    function openUpdateBalanceModal(accId, preselectedWeekIdx) {
        const acc = getAccounts().find(a => a.id === accId);
        if (!acc) return;

        const mk = currentPeriod;
        const cur = round2(Number(acc.balance) || 0);
        const bd = getAccountBreakdown(accId, mk);
        const gw = bd.hasGroceries ? getGroceriesWallet() : null;
        const ranges = getWeekRanges(mk);
        const defaultWeekIdx = preselectedWeekIdx || getActiveWeekIdx(mk);

        const linkedSummaryLines = [];
        bd.pendingRecurring.forEach(x => linkedSummaryLines.push(`<span>🔄 ${esc(x.name)} (pendiente)</span><b>${fmt(x.pending)}</b>`));
        bd.pendingLoans.forEach(x => linkedSummaryLines.push(`<span>🏦 ${esc(x.name)} (pendiente)</span><b>${fmt(x.pending)}</b>`));
        bd.pendingGoals.forEach(x => linkedSummaryLines.push(`<span>🎯 ${esc(x.name)} (pendiente)</span><b>${fmt(x.pending)}</b>`));
        bd.pendingDebts.forEach(x => linkedSummaryLines.push(`<span>🔄 ${esc(x.name)} (pendiente)</span><b>${fmt(x.pending)}</b>`));
        bd.otherWallets.forEach(x => linkedSummaryLines.push(`<span>${renderIcon(x.icon, 13)} ${esc(x.name)} (reservado)</span><b>${fmt(x.reserved)}</b>`));

        const linkedBoxHtml = linkedSummaryLines.length
            ? `<div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin:10px 0;font-size:12px;">
                <div style="font-weight:700;color:var(--text-secondary);margin-bottom:6px;display:flex;justify-content:space-between;">
                    <span>🔒 Otros compromisos / wallets en esta tarjeta</span>
                    <span>${fmt(bd.totalCommittedOthers)}</span>
                </div>
                <div style="display:flex;flex-direction:column;gap:4px;max-height:120px;overflow-y:auto;">
                    ${linkedSummaryLines.map(l => `<div style="display:flex;justify-content:space-between;gap:8px;color:var(--text-muted);">${l}</div>`).join('')}
                </div>
               </div>`
            : '';

        const groceriesControlsHtml = gw ? `
            <div style="background:color-mix(in srgb, #10b981 8%, var(--bg));border:1px solid color-mix(in srgb, #10b981 30%, var(--border));border-radius:10px;padding:12px;margin:10px 0;">
                <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:13px;cursor:pointer;margin-bottom:10px;">
                    <input type="checkbox" id="eaApplyGroceries" checked>
                    <span>🛒 Imputar gasto a Groceries &amp; Leisure</span>
                </label>

                <div id="eaGroceriesOptions">
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
                        <div class="pc-field" style="margin:0;">
                            <label>Semana destino</label>
                            <select id="eaWeekIdx" style="width:100%;">
                                ${ranges.map(r => `<option value="${r.idx}" ${r.idx === defaultWeekIdx ? 'selected' : ''}>${esc(r.label)} (${shortDate(r.start)}–${shortDate(r.end)})</option>`).join('')}
                            </select>
                        </div>
                        <div class="pc-field" style="margin:0;">
                            <label>Modo de cálculo</label>
                            <select id="eaCalcMode" style="width:100%;">
                                <option value="reconcile" ${bd.totalCommittedOthers > 0 ? 'selected' : ''}>Cuadre tarjeta (descontando otros)</option>
                                <option value="delta" ${bd.totalCommittedOthers === 0 ? 'selected' : ''}>Diferencia desde saldo anterior</option>
                            </select>
                        </div>
                    </div>

                    <div id="eaPreviewBox" style="font-size:12px;background:var(--bg-card);border:1px dashed var(--border);border-radius:8px;padding:8px 10px;line-height:1.5;"></div>
                </div>
            </div>` : '';

        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:500px;">
            <h3>💳 Actualizar Saldo · ${esc(acc.name)}</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">
                Saldo registrado actualmente: <b>${fmt(cur)}</b>
            </div>
            <div class="pc-field">
                <label>Nuevo saldo real en banco / tarjeta (€)</label>
                <input id="eaVal" type="number" step="0.01" value="${cur.toFixed(2)}">
            </div>
            ${linkedBoxHtml}
            ${groceriesControlsHtml}
            <div class="pc-modal-actions" style="margin-top:14px;">
                <button class="pc-btn pc-btn-ghost" id="eaCancel2">Cancelar</button>
                <button class="pc-btn pc-btn-primary" id="eaSave2">Guardar y ajustar</button>
            </div>
        </div>`;

        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });

        const inp = div.querySelector('#eaVal');
        const chkApply = div.querySelector('#eaApplyGroceries');
        const optWrap = div.querySelector('#eaGroceriesOptions');
        const selWeek = div.querySelector('#eaWeekIdx');
        const selMode = div.querySelector('#eaCalcMode');
        const previewBox = div.querySelector('#eaPreviewBox');

        function computeGroceriesAdjustment() {
            if (!gw || !chkApply || !chkApply.checked) {
                return { shouldApply: false, expenseDelta: 0, weekIdx: defaultWeekIdx, newWeekSpent: 0, groceriesRemaining: 0 };
            }
            const newVal = round2(parseFloat(inp.value) || 0);
            const weekIdx = Number(selWeek ? selWeek.value : defaultWeekIdx);
            const mode = selMode ? selMode.value : 'delta';
            const currentWeekSpent = getWeekSpent(weekIdx, mk);

            if (mode === 'reconcile') {
                const groceriesBudget = getGroceriesBudget(mk);
                const groceriesRemaining = round2(newVal - bd.totalCommittedOthers);
                const totalImpliedSpent = round2(groceriesBudget - groceriesRemaining);

                let spentOtherWeeks = 0;
                ranges.forEach(r => {
                    if (r.idx !== weekIdx) spentOtherWeeks = round2(spentOtherWeeks + getWeekSpent(r.idx, mk));
                });

                const targetWeekSpent = round2(totalImpliedSpent - spentOtherWeeks);
                const expenseDelta = round2(targetWeekSpent - currentWeekSpent);

                return {
                    shouldApply: Math.abs(expenseDelta) > 0.005,
                    mode,
                    weekIdx,
                    expenseDelta,
                    currentWeekSpent,
                    newWeekSpent: targetWeekSpent,
                    groceriesRemaining,
                    groceriesBudget,
                    spentOtherWeeks
                };
            }

            const expenseDelta = round2(cur - newVal);
            return {
                shouldApply: Math.abs(expenseDelta) > 0.005,
                mode: 'delta',
                weekIdx,
                expenseDelta,
                currentWeekSpent,
                newWeekSpent: round2(currentWeekSpent + expenseDelta),
                groceriesRemaining: round2(newVal - bd.totalCommittedOthers)
            };
        }

        function updatePreview() {
            if (!gw || !previewBox) return;
            if (!chkApply.checked) {
                optWrap.style.display = 'none';
                return;
            }
            optWrap.style.display = 'block';
            const calc = computeGroceriesAdjustment();
            const weekBudget = getWeekEffectiveBudget(calc.weekIdx, mk);
            const signLabel = calc.expenseDelta > 0.005
                ? `<b class="pc-neg">+${fmt(calc.expenseDelta)} de gasto</b>`
                : calc.expenseDelta < -0.005
                    ? `<b class="pc-pos">−${fmt(Math.abs(calc.expenseDelta))} (ajuste/reembolso)</b>`
                    : `<b style="color:var(--text-muted)">Sin cambio (0,00 €)</b>`;

            if (calc.mode === 'reconcile') {
                previewBox.innerHTML = `
                    <div>Saldo tarjeta tras otros compromisos: <b>${fmt(calc.groceriesRemaining)}</b> para Groceries</div>
                    <div>Ajuste en <b>Semana ${calc.weekIdx}</b>: ${signLabel}</div>
                    <div style="margin-top:4px;color:var(--text-muted);">
                        Gastado Semana ${calc.weekIdx}: <b>${fmt(calc.currentWeekSpent)}</b> → <b class="${calc.newWeekSpent > weekBudget ? 'pc-neg' : 'pc-pos'}">${fmt(calc.newWeekSpent)}</b> (Presup: ${fmt(weekBudget)})
                    </div>`;
            } else {
                previewBox.innerHTML = `
                    <div>Diferencia de saldo: ${signLabel} en <b>Semana ${calc.weekIdx}</b></div>
                    <div style="margin-top:4px;color:var(--text-muted);">
                        Gastado Semana ${calc.weekIdx}: <b>${fmt(calc.currentWeekSpent)}</b> → <b class="${calc.newWeekSpent > weekBudget ? 'pc-neg' : 'pc-pos'}">${fmt(calc.newWeekSpent)}</b> (Presup: ${fmt(weekBudget)})
                    </div>`;
            }
        }

        if (chkApply) chkApply.addEventListener('change', updatePreview);
        if (selWeek) selWeek.addEventListener('change', updatePreview);
        if (selMode) selMode.addEventListener('change', updatePreview);
        inp.addEventListener('input', updatePreview);
        updatePreview();

        focusInput(inp);
        div.querySelector('#eaCancel2').onclick = closeModal;

        const save = () => {
            const newVal = round2(parseFloat(inp.value));
            if (isNaN(newVal)) return;

            if (gw && chkApply && chkApply.checked) {
                const calc = computeGroceriesAdjustment();
                if (calc.shouldApply) {
                    const movType = calc.expenseDelta > 0 ? 'out' : 'in';
                    const movAmt = round2(Math.abs(calc.expenseDelta));
                    const movDate = getDateInsideWeek(calc.weekIdx, mk);
                    const movConcept = `Ajuste Groceries (Saldo · S${calc.weekIdx})`;
                    if (typeof App.addWalletMovement === 'function') {
                        App.addWalletMovement(gw.id, movAmt, movType, movConcept, movDate);
                    } else {
                        const d = getDinero();
                        if (d) {
                            gw.movements = gw.movements || [];
                            gw.movements.push({
                                id: uid('wm'),
                                date: movDate,
                                concept: movConcept,
                                amount: movAmt,
                                type: movType,
                                subcategory: ''
                            });
                            persistDineroAndSync(d, 'groceries-balance-adjusted');
                        }
                    }
                }
            }

            const accToUpdate = data().accounts.find(a => a.id === acc.id);
            if (accToUpdate) accToUpdate.balance = newVal;

            App.saveData();
            if (window.App && typeof App.notifyModuleChange === 'function') {
                App.notifyModuleChange('presupuesto-comun', { reason: 'account-balance-updated', accountId: acc.id });
            }
            if (window.App && App.showToast) {
                App.showToast(`Saldo de ${acc.name} actualizado a ${fmt(newVal)}`, 'success');
            }
            closeModal();
            render();
        };

        div.querySelector('#eaSave2').onclick = save;
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    }

    function openEditAccountModal(accId) {
        const acc = getAccounts().find(a => a.id === accId);
        if (!acc) return;
        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal"><h3>Editar Cuenta</h3>
            <div class="pc-field"><label>Nombre</label><input id="eaName" value="${esc(acc.name)}"></div>
            <div class="pc-field"><label>Icono (Emoji o URL)</label><input id="eaIcon" value="${esc(acc.icon || '')}"></div>
            <div class="pc-field"><label>Tipo</label>
                <select id="eaType">
                    <option value="conjunta" ${acc.type === 'conjunta' ? 'selected' : ''}>Conjunta</option>
                    <option value="inversion" ${acc.type === 'inversion' ? 'selected' : ''}>Inversión</option>
                    <option value="banco" ${acc.type === 'banco' ? 'selected' : ''}>Banco</option>
                    <option value="efectivo" ${acc.type === 'efectivo' ? 'selected' : ''}>Efectivo</option>
                </select>
            </div>
            <div class="pc-modal-actions">
                <button class="pc-btn pc-btn-danger" id="eaDel" style="margin-right:auto;">Eliminar</button>
                <button class="pc-btn pc-btn-ghost" id="eaCancel">Cancelar</button>
                <button class="pc-btn pc-btn-primary" id="eaSave">Guardar</button>
            </div></div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });
        focusInput(div.querySelector('#eaName'));
        div.querySelector('#eaCancel').onclick = closeModal;
        div.querySelector('#eaSave').onclick = () => {
            acc.name = div.querySelector('#eaName').value.trim() || acc.name;
            acc.icon = div.querySelector('#eaIcon').value.trim() || acc.icon;
            acc.type = div.querySelector('#eaType').value;
            App.saveData();
            if (window.App && typeof App.notifyModuleChange === 'function') {
                App.notifyModuleChange('presupuesto-comun', { reason: 'account-updated' });
            }
            closeModal();
            render();
        };
        div.querySelector('#eaDel').onclick = () => {
            const doDelete = () => {
                data().accounts = data().accounts.filter(a => a.id !== acc.id);
                App.saveData();
                if (window.App && typeof App.notifyModuleChange === 'function') {
                    App.notifyModuleChange('presupuesto-comun', { reason: 'account-deleted' });
                }
                closeModal();
                render();
            };
            if (window.App && typeof App.showConfirm === 'function') {
                App.showConfirm(`¿Eliminar la cuenta ${acc.name}?`, doDelete);
            } else {
                doDelete();
            }
        };
    }

    function openNewAccountModal() {
        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal"><h3>Nueva Cuenta</h3>
            <div class="pc-field"><label>Nombre</label><input id="naName" value=""></div>
            <div class="pc-field"><label>Icono (Emoji o URL)</label><input id="naIcon" value="🏦"></div>
            <div class="pc-field"><label>Tipo</label>
                <select id="naType">
                    <option value="conjunta">Conjunta</option>
                    <option value="inversion">Inversión</option>
                    <option value="banco">Banco</option>
                    <option value="efectivo">Efectivo</option>
                </select>
            </div>
            <div class="pc-modal-actions">
                <button class="pc-btn pc-btn-ghost" id="naCancel">Cancelar</button>
                <button class="pc-btn pc-btn-primary" id="naSave">Crear</button>
            </div></div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });
        focusInput(div.querySelector('#naName'));
        div.querySelector('#naCancel').onclick = closeModal;
        div.querySelector('#naSave').onclick = () => {
            const name = div.querySelector('#naName').value.trim();
            if (!name) return;
            data().accounts.push({
                id: 'acc-' + Date.now().toString(36),
                name,
                icon: div.querySelector('#naIcon').value.trim() || '🏦',
                type: div.querySelector('#naType').value,
                balance: 0,
                owners: ['ana', 'carlos'],
                color: '#2563eb'
            });
            App.saveData();
            if (window.App && typeof App.notifyModuleChange === 'function') {
                App.notifyModuleChange('presupuesto-comun', { reason: 'account-created' });
            }
            closeModal();
            render();
        };
    }

    /* =========================================================
       API PÚBLICA
       ========================================================= */
    return {
        init: (container) => {
            containerEl = container;
            if (!Array.isArray(data().pcWeekTransfers)) data().pcWeekTransfers = [];
            if (!Array.isArray(data().pcReleases)) data().pcReleases = [];
            if (!data().pcWeekConfig) data().pcWeekConfig = {};
            bindModuleChangeListener();
        },
        render,

        /* Acciones semanas */
        openWeekCountModal,
        openWeekRowModal,
        openWeekBudgetModal,
        openWeekSpentModal,
        openTransferBudgetModal,
        openMonthTransfersModal,

        /* Acciones cuentas */
        openEditAccountModal,
        openNewAccountModal,
        openUpdateBalanceModal,

        /* Acciones filas Dinero */
        payMoneyRow,
        openMoneyBudgetModal,
        openMoneySpentModal,
        openEntityDetailModal,
        openAddWalletToBudgetModal,
        openSendToBudgetModal,
        setItemBudgetInclusion,
        getAccountBreakdown,

        /* Compatibilidad con el bridge App */
        getState: () => ({
            currentPeriod,
            weeks: getWeekRanges(currentPeriod),
            weekTransfers: data().pcWeekTransfers || [],
            releases: data().pcReleases || [],
            weekConfig: data().pcWeekConfig || {},
            expenses: data().expenses || []
        }),
        getPcSummary: (mk) => {
            const period = mk || currentPeriod;
            const rows = getMoneyRows(period);
            const fixedList = [].concat(rows.recurring, rows.loans, rows.debts);
            const variableList = [].concat(rows.wallets, rows.goals);
            const all = [].concat(fixedList, variableList);

            const byAccount = {};
            all.forEach(r => {
                if (r.budget <= 0) return;
                const acc = resolveItemAccount(r.raw);
                const accId = acc ? acc.id : 'unassigned';
                if (!byAccount[accId]) {
                    byAccount[accId] = {
                        accountId: acc ? acc.id : null,
                        accountName: acc ? acc.name : 'Sin cuenta',
                        total: 0,
                        items: []
                    };
                }
                byAccount[accId].total = round2(byAccount[accId].total + r.budget);
                byAccount[accId].items.push({ id: r.id, type: r.type, name: r.name, budget: r.budget });
            });

            return {
                period,
                fixed: round2(fixedList.reduce((s, r) => s + r.budget, 0)),
                variable: round2(variableList.reduce((s, r) => s + r.budget, 0)),
                total: round2(all.reduce((s, r) => s + r.budget, 0)),
                spent: round2(all.reduce((s, r) => s + r.spent, 0)),
                byAccount
            };
        },

        /* Stubs para compatibilidad */
        openExpenseModal: () => {},
        openCategoryModal: () => {},
        openMovementModal: () => {},
        addMovement: () => {},
        editWeekBudget: openWeekBudgetModal,
        openCatSpentModal: () => {},
        openSubSpentModal: () => {},
        equalizeWeek: () => {}
    };
})();

window.BudgetApp = BudgetApp;
if (window.App && typeof App.registerSection === 'function') {
    App.registerSection('presupuesto-comun', BudgetApp);
}