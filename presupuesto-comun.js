/* =============================================================================
   PRESUPUESTO-COMUN.JS · v27 — Sincronización total con Dinero, Ticks en
   categorías/subcategorías y Cuadre Inteligente de Saldo para Groceries
   ============================================================================= */
const BudgetApp = (function () {
    'use strict';

    const FIRST_MONTH = '2026-11';

    function data() { return App.data; }

    function round2(n) {
        return Math.round((Number(n) || 0) * 100) / 100;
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

    let currentPeriod = currentMk();
    if (currentPeriod < FIRST_MONTH) currentPeriod = FIRST_MONTH;

    let containerEl = null;
    let _moduleChangeBound = false;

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

    /* Resuelve si un ítem de Dinero pertenece a una cuenta concreta */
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

    function itemBelongsToAccount(item, accId) {
        const acc = resolveItemAccount(item);
        return !!(acc && acc.id === accId);
    }

    /* =========================================================
       ACCESO A DINERO Y CÁLCULO DE VERSIONES / GASTOS
       ========================================================= */
    function getDinero() {
        return (window.App && typeof App.getDineroData === 'function')
            ? App.getDineroData()
            : null;
    }

    /** Versión efectiva de un item para el mes (con herencia y soporte para plannedSplits) */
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

    /** Determina si un movimiento de wallet es un ajuste de saldo (reembolso) y no una aportación */
    function isWalletBalanceRefund(m) {
        if (!m || m.type !== 'in') return false;
        const c = String(m.concept || '').toLowerCase();
        return c.includes('ajuste groceries') || c.includes('ajuste de saldo') || c.includes('devolución compra');
    }

    /** Saldo real acumulado en un wallet (aportaciones - gastos) */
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
        const subName = String(sub.name || '').trim().toLowerCase();
        if (!subName) return 0;
        return round2((parentWallet.movements || [])
            .filter(m => {
                if (m.subcategory && String(m.subcategory).trim().toLowerCase() === subName) return true;
                const txt = String(m.note || m.concept || '').toLowerCase();
                return txt.includes(`(${subName})`);
            })
            .reduce((s, m) => s + (m.type === 'out' ? -Number(m.amount || 0) : Number(m.amount || 0)), 0));
    }

    /** Gastos reales del mes para un item padre */
    function spentFor(type, item, mk) {
        mk = mk || currentPeriod;
        if (!item) return 0;

        if (type === 'wallet') {
            return round2((item.movements || [])
                .filter(m => String(m.date || '').startsWith(mk))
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
        const subName = String(sub.name || '').trim().toLowerCase();
        if (!subName) return 0;

        const matchesSub = (entry) => {
            if (!entry) return false;
            if (entry.subcategory && String(entry.subcategory).trim().toLowerCase() === subName) return true;
            const noteOrConcept = String(entry.note || entry.concept || '').toLowerCase();
            return noteOrConcept.includes(`(${subName})`);
        };

        if (type === 'wallet') {
            return round2((parentItem.movements || [])
                .filter(m => String(m.date || '').startsWith(mk) && matchesSub(m))
                .reduce((s, m) => {
                    if (m.type === 'out') return s + Number(m.amount || 0);
                    if (isWalletBalanceRefund(m)) return s - Number(m.amount || 0);
                    return s;
                }, 0));
        }
        if (type === 'recurring') {
            return round2((parentItem.history || [])
                .filter(h => String(h.date || '').startsWith(mk) && matchesSub(h))
                .reduce((s, h) => s + Math.abs(Number(h.amount || 0)), 0));
        }
        if (type === 'goal') {
            return round2((parentItem.contributions || [])
                .filter(c => String(c.date || '').startsWith(mk) && matchesSub(c))
                .reduce((s, c) => s + Number(c.amount || 0), 0));
        }
        if (type === 'debt') {
            return round2((parentItem.history || [])
                .filter(h => String(h.date || '').startsWith(mk) && matchesSub(h))
                .reduce((s, h) => s + Number(h.amount || 0), 0));
        }
        return 0;
    }

    /** Construye filas por módulo sincronizadas con Dinero */
    function getMoneyRows(mk) {
        const d = getDinero();
        const empty = { recurring: [], wallets: [], loans: [], goals: [], debts: [] };
        if (!d) return empty;
        mk = mk || currentPeriod;

        const recurring = (d.recurring || [])
            .filter(r => r.active && r.includeInBudget)
            .filter(r => !r.nextDate || String(r.nextDate).slice(0, 7) <= mk)
            .map(r => ({
                id: r.id, type: 'recurring',
                icon: r.emoji, name: r.name,
                budget: effectiveBudget(r, mk) || Number(r.amount || 0),
                spent: spentFor('recurring', r, mk),
                subcats: r.subcategories || [],
                raw: r
            }));

        const wallets = (d.wallets || [])
            .filter(w => {
                const subs = Array.isArray(w.subcategories) ? w.subcategories : [];
                const subSum = subs.reduce((s, sc) => s + effectiveBudget(sc, mk), 0);
                return effectiveBudget(w, mk) > 0 || subSum > 0 || w.includeInBudget;
            })
            .map(w => {
                const subs = Array.isArray(w.subcategories) ? w.subcategories : [];
                const hasSubs = subs.length > 0;
                const budget = hasSubs
                    ? round2(subs.reduce((s, sc) => s + effectiveBudget(sc, mk), 0))
                    : effectiveBudget(w, mk);
                const spent = hasSubs
                    ? round2(subs.reduce((s, sc) => s + spentForSubcat('wallet', w, sc, mk), 0))
                    : spentFor('wallet', w, mk);
                const realBalance = hasSubs
                    ? round2(subs.reduce((s, sc) => s + subWalletRealBalance(w, sc), 0))
                    : walletRealBalance(w);

                return {
                    id: w.id, type: 'wallet',
                    icon: w.emoji, name: w.name,
                    budget,
                    spent,
                    realBalance,
                    subcats: subs,
                    raw: w
                };
            });

        const loans = (d.loans || [])
            .filter(l => l.includeInBudget && (l.paidCount || 0) < (l.installments || 0))
            .map(l => ({
                id: l.id, type: 'loan',
                icon: l.emoji, name: l.name,
                budget: effectiveBudget(l, mk) || Number(l.installmentAmount || 0),
                spent: spentFor('loan', l, mk),
                subcats: l.subcategories || [],
                raw: l
            }));

        const goals = (d.goals || [])
            .filter(g => g.includeInBudget && (g.target == null || g.target === 0 || g.saved < g.target))
            .map(g => ({
                id: g.id, type: 'goal',
                icon: g.emoji, name: g.name,
                budget: effectiveBudget(g, mk) || Number(g.contribution || 0),
                spent: spentFor('goal', g, mk),
                subcats: g.subcategories || [],
                raw: g
            }))
            .filter(g => g.budget > 0 || g.spent > 0);

        const debts = (d.debts || [])
            .filter(x => x.includeInBudget && Number(x.returned || 0) < Number(x.total || 0))
            .map(x => ({
                id: x.id, type: 'debt',
                icon: x.emoji, name: x.name,
                budget: effectiveBudget(x, mk) || Math.max(0, round2(Number(x.total) - Number(x.returned))),
                spent: spentFor('debt', x, mk),
                subcats: x.subcategories || [],
                raw: x
            }));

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
                const subBudget = effectiveBudget(sub, mk);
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
       ANÁLISIS FINANCIERO DE CUENTAS (Compromisos y Reservas)
       ========================================================= */
    function getGroceriesWallet() {
        const d = getDinero();
        if (!d) return null;
        return (d.wallets || []).find(w =>
            w.id === 'w-groceries' ||
            /groceries/i.test(String(w.name || ''))
        ) || null;
    }

    function getAccountBreakdown(accId, mk) {
        mk = mk || currentPeriod;
        const account = getAccounts().find(a => a.id === accId);
        const balance = round2(Number(account ? account.balance : 0) || 0);
        const rows = getMoneyRows(mk);
        const gw = getGroceriesWallet();
        const gwBelongs = !!(gw && itemBelongsToAccount(gw, accId));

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

        /* Wallets vinculados a esta cuenta */
        const d = getDinero();
        const allWallets = (d && d.wallets) || [];
        allWallets.forEach(w => {
            if (!itemBelongsToAccount(w, accId)) return;
            const wBudget = effectiveBudget(w, mk);
            const wSpent = spentFor('wallet', w, mk);
            const wPending = round2(Math.max(0, wBudget - wSpent));
            const wBalance = round2((w.movements || []).reduce((s, m) => s + (m.type === 'out' ? -Number(m.amount || 0) : Number(m.amount || 0)), 0));

            if (gw && w.id === gw.id) {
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
                /* Para otros wallets en esta misma tarjeta: reservamos lo que queda por gastar del mes
                   o el saldo positivo acumulado en ese monedero si es mayor */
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

    /** Extrae el día del mes (1..31) de vencimiento/cobro de un ítem para ordenar la cascada */
    function extractDueDay(type, raw, mk) {
        if (!raw) return 99;
        const iso = type === 'debt' ? raw.dueDate : raw.nextDate;
        if (!iso) return 99;
        const clean = String(iso).slice(0, 10);
        const parts = clean.split('-').map(Number);
        if (parts.length === 3 && parts[2] >= 1 && parts[2] <= 31) {
            return parts[2];
        }
        return 99;
    }

    /**
     * Cascada de Liquidez por Fecha (Waterfall Allocation):
     * Para cada tarjeta/cuenta, descuenta primero los Wallets reservados en ella
     * y reparte el saldo real restante por orden cronológico del mes entre los
     * compromisos pendientes (préstamos, recurrentes, deudas y objetivos).
     */
    function computeWaterfallAvailability(mk) {
        mk = mk || currentPeriod;
        const rows = getMoneyRows(mk);
        const map = new Map();
        const accounts = getAccounts();
        const typePriority = { loan: 1, recurring: 2, debt: 3, goal: 4 };

        const allCommitments = []
            .concat(rows.recurring, rows.loans, rows.debts, rows.goals);

        /* Primero marcar los ya pagados del mes o sin cuenta asociada */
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

        /* Para cada cuenta/tarjeta, repartir saldo disponible en cascada por fecha */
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
       SEMANAS · DERIVADAS DE GROCERIES
       ========================================================= */
    function getWeekCount(mk) {
        mk = mk || currentPeriod;
        const cfg = (data().pcWeekConfig && data().pcWeekConfig[mk]) || {};
        return Math.max(1, Math.min(6, Number(cfg.numWeeks) || 4));
    }

    function setWeekCount(mk, n) {
        if (!data().pcWeekConfig) data().pcWeekConfig = {};
        if (!data().pcWeekConfig[mk]) data().pcWeekConfig[mk] = {};
        data().pcWeekConfig[mk].numWeeks = Math.max(1, Math.min(6, Number(n) || 4));
    }

    function getGroceriesBudget(mk) {
        const gw = getGroceriesWallet();
        if (!gw) return 0;
        return effectiveBudget(gw, mk);
    }

    function getWeekBaseBudget(mk) {
        const gw = getGroceriesBudget(mk);
        const n = getWeekCount(mk);
        return n > 0 ? round2(gw / n) : 0;
    }

    function getWeekRanges(mk) {
        const [y, m] = mk.split('-').map(Number);
        const n = getWeekCount(mk);
        const totalDays = new Date(y, m, 0).getDate();
        const daysPerWeek = totalDays / n;
        const ranges = [];
        for (let i = 0; i < n; i++) {
            const startDay = Math.floor(i * daysPerWeek) + 1;
            const endDay = Math.floor((i + 1) * daysPerWeek);
            const start = `${y}-${String(m).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`;
            const end = `${y}-${String(m).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`;
            ranges.push({ idx: i + 1, label: `Semana ${i + 1}`, start, end });
        }
        return ranges;
    }

    function getActiveWeekIdx(mk) {
        mk = mk || currentPeriod;
        const ranges = getWeekRanges(mk);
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

    function getWeekEffectiveBudget(idx, mk) {
        return round2(getWeekBaseBudget(mk) + getWeekTransferDelta(idx, mk));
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

        // Fallback por si no hay cartera Groceries (compatibilidad)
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

    function redistributeFromWeek(fromIdx, delta, mk) {
        mk = mk || currentPeriod;
        const n = getWeekCount(mk);
        const others = [];
        for (let i = 1; i <= n; i++) if (i !== fromIdx) others.push(i);
        if (!others.length) return;

        if (delta < 0) {
            const per = round2(-delta / others.length);
            const remainder = round2(-delta - per * others.length);
            others.forEach((o, i) => {
                const amt = round2(per + (i === 0 ? remainder : 0));
                if (amt > 0) addWeekTransfer(fromIdx, o, amt, mk);
            });
        } else if (delta > 0) {
            const per = round2(delta / others.length);
            const remainder = round2(delta - per * others.length);
            others.forEach((o, i) => {
                const amt = round2(per + (i === 0 ? remainder : 0));
                if (amt > 0) addWeekTransfer(o, fromIdx, amt, mk);
            });
        }
    }

    function releaseFromGroceries(idx, amount, mk) {
        mk = mk || currentPeriod;
        const amt = round2(Number(amount) || 0);
        if (amt <= 0) return false;

        const gw = getGroceriesWallet();
        if (!gw) { App.showToast('No hay cartera Groceries', 'warning'); return false; }

        const currentBudget = effectiveBudget(gw, mk);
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

        /* Persistir el nuevo presupuesto en DineroApp (no sobre el clon local) */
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
       RENDER · CABECERA Y KPIs
       ========================================================= */
    function headerHtml() {
        const [cy, cm] = currentPeriod.split('-').map(Number);
        const dateObj = new Date(cy, cm - 1, 1);
        const capLabel = dateObj.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }).replace(/^\w/, c => c.toUpperCase());
        return `<div class="pc-topbar-v5" style="margin-bottom: 20px;">
            <div class="pc-period-nav" style="display:flex; align-items:center; gap:16px; background:var(--bg-card); padding:6px 12px; border-radius:12px; border:1px solid var(--border); box-shadow:var(--shadow-sm)">
                <button class="btn btn-ghost btn-sm" id="pcPrevMonth" style="padding:4px 8px; font-size:16px;" ${currentPeriod <= FIRST_MONTH ? 'disabled style="opacity:0.3;cursor:not-allowed;"' : ''}>‹</button>
                <span style="font-weight:800; font-size:15px; width:150px; text-align:center;">${capLabel}</span>
                <button class="btn btn-ghost btn-sm" id="pcNextMonth" style="padding:4px 8px; font-size:16px;">›</button>
            </div>
        </div>`;
    }

    function kpisHtml() {
        const rows = getMoneyRows();
        const allRows = [].concat(rows.recurring, rows.wallets, rows.loans, rows.goals, rows.debts);
        const presup = round2(allRows.reduce((s, r) => s + r.budget, 0));
        const gastos = round2(allRows.reduce((s, r) => s + r.spent, 0));
        const disponible = round2(presup - gastos);
        const saldos = round2(getAccounts().reduce((s, a) => s + Number(a.balance || 0), 0));
        const desv = round2(gastos - presup);

        return `<div class="pc-kpis-v4" style="grid-template-columns: repeat(3, 1fr); margin-bottom: 20px;">
            <div class="pc-kpi-card" style="--kpi-accent:var(--primary)">
                <span class="pc-kpi-icon">🎯</span>
                <div class="pc-kpi-label">Presupuesto Total</div>
                <div class="pc-kpi-big">${fmt(presup)}</div>
                <div class="pc-kpi-note">Asignaciones de ${esc(App.formatPeriod(currentPeriod))}</div>
            </div>
            <div class="pc-kpi-card" style="--kpi-accent:${disponible >= 0 ? 'var(--success)' : 'var(--danger)'}">
                <span class="pc-kpi-icon">💶</span>
                <div class="pc-kpi-label">Restante Presupuesto</div>
                <div class="pc-kpi-big ${disponible >= 0 ? 'pc-pos' : 'pc-neg'}">${fmt(disponible)}</div>
                <div class="pc-kpi-note">Gastado: <b>${fmt(gastos)}</b> · Desv: <b class="pc-num ${desv <= 0 ? 'pc-pos' : 'pc-neg'}">${desv > 0 ? '+' : ''}${fmt(desv)}</b></div>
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
       RENDER · PANEL SEMANAS
       ========================================================= */
    function weeksPanelHtml() {
        const mk = currentPeriod;
        const gw = getGroceriesWallet();
        const gwAcc = gw ? resolveItemAccount(gw) : null;
        const gBudget = getGroceriesBudget(mk);
        const n = getWeekCount(mk);
        const base = getWeekBaseBudget(mk);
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
                <div class="pc-week-transfer-col">
                    <button class="pc-transfer-btn" onclick="event.stopPropagation();BudgetApp.openTransferBudgetModal(${r.idx})" title="Mover presupuesto">↪️</button>
                </div>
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
            <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:10px;">
                Presupuesto de Groceries: <b>${fmt(gBudget)}</b> ÷ ${n} semanas = <b>${fmt(base)}</b>/semana
                ${gwAcc ? ` · Tarjeta: <b>${esc(gwAcc.name)}</b>` : ''}
            </div>
            <div class="pc-week-list">
                <div class="pc-week-row pc-week-header">
                    <div class="pc-week-name-col">SEMANA</div>
                    <div class="pc-week-date-col">FECHAS</div>
                    <div class="pc-week-budget-col">PRESUPUESTO</div>
                    <div class="pc-week-spent-col" style="color:var(--text-muted); text-decoration:none;">GASTADO</div>
                    <div class="pc-week-transfer-col"></div>
                </div>
                ${rows || '<div class="pc-empty">Sin semanas configuradas.</div>'}
            </div>
        </div>`;
    }

    /* =========================================================
       RENDER · TABLAS DINERO (Con ticks en padre y subcategorías)
       ========================================================= */
    function renderMoneyTable(config) {
        const { icon, title, accent, rows, headerAction, waterfallMap } = config;
        if ((!rows || !rows.length) && !headerAction) return '';
        const totalBudget = round2((rows || []).reduce((s, r) => s + r.budget, 0));
        const totalSpent = round2((rows || []).reduce((s, r) => s + r.spent, 0));
        const wfMap = waterfallMap || computeWaterfallAvailability(currentPeriod);

        const rowsHtml = (rows || []).map(r => {
            const pct = r.budget > 0 ? Math.min(100, Math.round(r.spent / r.budget * 100)) : (r.spent > 0 ? 100 : 0);
            const done = r.budget > 0 && r.spent >= r.budget - 0.005;

            /* Disponible: en Wallets es el saldo real del monedero; en el resto aplica la Cascada de Liquidez */
            let availHtml = '';
            let availTitle = '';
            if (r.type === 'wallet') {
                const avail = round2(r.realBalance != null ? r.realBalance : walletRealBalance(r.raw));
                const monthRem = round2(r.budget - r.spent);
                const cls = avail < 0 ? 'pc-neg' : (avail > 0 ? 'pc-pos' : '');
                availTitle = `Saldo real en wallet: ${fmt(avail)} · Restante presupuesto mes: ${fmt(monthRem)}`;
                availHtml = `<td class="pc-td-num ${cls}" title="${esc(availTitle)}">${fmt(avail)}</td>`;
            } else {
                const wf = wfMap.get(`${r.type}::${r.id}`);
                if (!wf || wf.status === 'paid') {
                    availTitle = 'Pagado este mes';
                    availHtml = `<td class="pc-td-num" style="color:var(--text-muted);" title="${esc(availTitle)}">${fmt(0)}</td>`;
                } else if (wf.status === 'unassigned') {
                    availTitle = 'Sin cuenta vinculada (pendiente del mes)';
                    availHtml = `<td class="pc-td-num" title="${esc(availTitle)}">${fmt(wf.available)}</td>`;
                } else if (wf.status === 'covered') {
                    const dayTxt = wf.dueDay < 99 ? ` · día ${wf.dueDay}` : '';
                    availTitle = `Cubierto en ${wf.accountName}${dayTxt}`;
                    availHtml = `<td class="pc-td-num pc-pos" title="${esc(availTitle)}">${fmt(wf.available)}</td>`;
                } else if (wf.status === 'partial') {
                    const dayTxt = wf.dueDay < 99 ? ` (día ${wf.dueDay})` : '';
                    availTitle = `Cobertura parcial en ${wf.accountName}${dayTxt}: cubre ${fmt(wf.available)} de ${fmt(wf.pending)}`;
                    availHtml = `<td class="pc-td-num pc-warn" title="${esc(availTitle)}">
                        <div>${fmt(wf.available)}</div>
                        <div style="font-size:10px;line-height:1.1;opacity:0.9;">faltan ${fmt(wf.shortfall)}</div>
                    </td>`;
                } else {
                    const dayTxt = wf.dueDay < 99 ? ` (día ${wf.dueDay})` : '';
                    availTitle = `Sin saldo en ${wf.accountName}${dayTxt} para cubrir ${fmt(wf.pending)}`;
                    availHtml = `<td class="pc-td-num pc-neg" title="${esc(availTitle)}">
                        <div>${fmt(0)}</div>
                        <div style="font-size:10px;line-height:1.1;opacity:0.9;">faltan ${fmt(wf.shortfall)}</div>
                    </td>`;
                }
            }

            const hasSubcats = (r.subcats || []).length > 0;
            const acc = resolveItemAccount(r.raw);
            const accIcon = acc ? (acc.icon || '🏦') : '';
            const accTitle = acc ? `Cuenta: ${acc.name}` : 'Sin cuenta vinculada';

            let html = `<tr class="pc-row-cat" style="--cat-accent:${accent}">
                <td class="pc-td-cat">
                    ${hasSubcats ? `<button class="pc-expand-arrow" data-expand="${r.type}-${r.id}" title="Ver subcategorías">▶</button>` : ''}
                    <button class="pc-tick-btn ${done ? 'done' : ''}" data-mtick="${r.type}::${r.id}" title="${done ? 'Pagado este mes' : 'Marcar como pagado'}"></button>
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
            </tr>`;

            if (hasSubcats) {
                r.subcats.forEach(sub => {
                    const subBudget = effectiveBudget(sub, currentPeriod);
                    const subSpent = spentForSubcat(r.type, r.raw, sub, currentPeriod);
                    const subPct = subBudget > 0 ? Math.min(100, Math.round((subSpent / subBudget) * 100)) : (subSpent > 0 ? 100 : 0);
                    const subDone = subBudget > 0 && subSpent >= subBudget - 0.005;
                    const subAvail = r.type === 'wallet'
                        ? subWalletRealBalance(r.raw, sub)
                        : round2(subBudget - subSpent);
                    const subAcc = resolveItemAccount(sub) || acc;
                    const subAccIcon = subAcc ? (subAcc.icon || '🏦') : '';
                    const subAccTitle = subAcc ? `Cuenta: ${subAcc.name}` : '';

                    html += `<tr class="pc-row-sub" data-parent="${r.type}-${r.id}" style="--cat-accent:${accent};display:none">
                        <td class="pc-td-cat">
                            <button class="pc-tick-btn ${subDone ? 'done' : ''}" data-mtick="${r.type}::${sub.id}" title="${subDone ? 'Pagado este mes' : 'Marcar subcategoría como pagada'}"></button>
                            <div class="pc-title-bar" style="--fill:${subPct}%;--fill-col:color-mix(in srgb, ${accent} 20%, transparent);border:none">
                                <span class="pc-title-inner" style="padding:3px 6px;font-size:12px; text-transform:uppercase;">
                                    ${renderIcon(sub.icon || '·', 14)} <span class="pc-cat-name" data-mname="${r.type}::${r.id}::${sub.id}" style="cursor:pointer;" title="Abrir detalle de subcategoría">${esc(sub.name)}</span>
                                </span>
                                <b class="pc-title-pct pc-num">${subPct}%</b>
                            </div>
                        </td>
                        <td class="pc-td-num"><span class="pc-cell-edit" data-mbudget="${r.type}::${sub.id}" title="Editar presupuesto de subcategoría">${subBudget > 0 ? fmt(subBudget) : '—'}</span></td>
                        <td class="pc-td-num"><span class="pc-cell-edit" data-mspent="${r.type}::${r.id}::${sub.id}" title="Registrar o ver gastos reales de subcategoría">${fmt(subSpent)}</span></td>
                        <td class="pc-td-num ${subAvail < 0 ? 'pc-neg' : (subAvail > 0 ? 'pc-pos' : '')}">${fmt(subAvail)}</td>
                        <td class="pc-td-num" style="width:40px;text-align:center;" title="${esc(subAccTitle)}">${renderIcon(subAccIcon, 14)}</td>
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
                    </tr></thead>
                    <tbody>${rowsHtml || '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:14px;font-size:12px;">Sin elementos presupuestados este mes</td></tr>'}</tbody>
                </table>
            </div>
        </div>`;
    }

    function getUnbudgetedWallets(mk) {
        const d = getDinero();
        if (!d || !Array.isArray(d.wallets)) return [];
        return d.wallets.filter(w => effectiveBudget(w, mk) <= 0 && !w.includeInBudget);
    }

    function budgetTablesHtml() {
        const rows = getMoneyRows();
        const wfMap = computeWaterfallAvailability(currentPeriod);
        const extraWallets = getUnbudgetedWallets(currentPeriod);
        const addWalletBtn = extraWallets.length > 0
            ? `<button class="btn btn-ghost btn-sm" onclick="BudgetApp.openAddWalletToBudgetModal()" style="padding:2px 8px;font-size:11px;border:1px dashed var(--border);" title="Asignar presupuesto este mes a otro wallet">＋ Wallet</button>`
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
                <div style="font-weight:700;margin-bottom:4px;">Sin categorías incluidas en presupuesto</div>
                <div style="font-size:12.5px;">Activa el interruptor "Añadir al Presupuesto" en cualquier item de Dinero para verlo aquí.</div>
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
            let [y, m] = currentPeriod.split('-').map(Number);
            m--; if (m < 1) { m = 12; y--; }
            currentPeriod = `${y}-${String(m).padStart(2, '0')}`;
            render();
        };

        const btnNext = $('#pcNextMonth');
        if (btnNext) btnNext.onclick = () => {
            let [y, m] = currentPeriod.split('-').map(Number);
            m++; if (m > 12) { m = 1; y++; }
            currentPeriod = `${y}-${String(m).padStart(2, '0')}`;
            render();
        };

        if (!containerEl._moneyBound) {
            containerEl.addEventListener('click', e => {
                const tick = e.target.closest('[data-mtick]');
                if (tick) {
                    e.stopPropagation();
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
                    const isHidden = subs.length && subs[0].style.display === 'none';
                    subs.forEach(s => { s.style.display = isHidden ? 'table-row' : 'none'; });
                    exp.textContent = isHidden ? '▼' : '▶';
                }
            });
            containerEl._moneyBound = true;
        }
    }

    /* =========================================================
       ACCIONES SOBRE FILAS DE DINERO (TICKS Y EDICIÓN)
       ========================================================= */
    function payMoneyRow(type, id) {
        const found = findRowOrSubcat(type, id, currentPeriod);
        if (!found) return;

        if (type === 'loan' && !found.isSub) {
            if (window.DineroApp && typeof window.DineroApp.payLoanInstallment === 'function') {
                window.DineroApp.payLoanInstallment(id);
                setTimeout(() => render(), 60);
            }
            return;
        }

        const diff = round2(found.row.budget - found.row.spent);
        if (diff <= 0.005) {
            if (window.App && App.showToast) {
                App.showToast(`«${found.row.name}» ya está completado este mes`, 'info');
            }
            return;
        }

        if (window.DineroApp && typeof window.DineroApp.payBudgetItem === 'function') {
            window.DineroApp.payBudgetItem(id, type, diff, found.isSub ? found.sub.name : undefined);
            if (window.App && App.showToast) {
                App.showToast(`Pagado: ${found.row.name} (${fmt(diff)})`, 'success');
            }
            setTimeout(() => render(), 60);
        }
    }

    function openMoneyBudgetModal(type, id) {
        const found = findRowOrSubcat(type, id, currentPeriod);
        if (!found) return;

        closeModal();
        const cur = Number(found.row.budget || 0);
        const label = found.isSub ? `${found.parent.name} · ${found.row.name}` : found.row.name;
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal">
            <h3>✏️ Presupuesto · ${esc(App.formatPeriod(currentPeriod))}</h3>
            <div style="font-size:13px;font-weight:700;margin-bottom:10px;color:var(--text-secondary);">
                ${renderIcon(found.row.icon, 16)} ${esc(label)}
            </div>
            <div class="pc-field">
                <label>Importe presupuestado (€)</label>
                <input id="mbVal" type="number" step="0.01" min="0" value="${cur.toFixed(2)}">
            </div>
            <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px;">
                Se guardará como versión para <b>${esc(App.formatPeriod(currentPeriod))}</b> en Dinero.
            </div>
            <div class="pc-modal-actions">
                <button class="pc-btn pc-btn-ghost" id="mbCancel">Cancelar</button>
                <button class="pc-btn pc-btn-primary" id="mbSave">Guardar</button>
            </div>
        </div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });

        const inp = div.querySelector('#mbVal');
        focusInput(inp);
        div.querySelector('#mbCancel').onclick = closeModal;

        const save = () => {
            const n = round2(parseFloat(inp.value));
            if (isNaN(n) || n < 0) return;
            if (window.App && typeof App.updateBudgetItemAmount === 'function') {
                App.updateBudgetItemAmount(id, type, n, currentPeriod);
            }
            closeModal();
            render();
        };
        div.querySelector('#mbSave').onclick = save;
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    }

    /** Modal rápido para incluir cualquier otro wallet en el presupuesto del mes actual */
    function openAddWalletToBudgetModal() {
        const available = getUnbudgetedWallets(currentPeriod);
        if (!available.length) {
            if (window.App && App.showToast) App.showToast('Todos los wallets ya están en el presupuesto', 'info');
            return;
        }
        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal" style="max-width:440px;">
            <h3>👛 Añadir Wallet al Presupuesto</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">
                Al escribir un presupuesto para <b>${esc(App.formatPeriod(currentPeriod))}</b>, este wallet entrará en el presupuesto desde este mes en adelante.
            </div>
            <div class="pc-field">
                <label>Wallet</label>
                <select id="awWalletId" style="width:100%;">
                    ${available.map(w => `<option value="${esc(w.id)}">${esc(w.name)} (Saldo actual: ${fmt(walletRealBalance(w))})</option>`).join('')}
                </select>
            </div>
            <div class="pc-field">
                <label>Presupuesto mensual (€)</label>
                <input id="awBudgetVal" type="number" step="0.01" min="0.01" value="50.00">
            </div>
            <div class="pc-modal-actions">
                <button class="pc-btn pc-btn-ghost" id="awCancel">Cancelar</button>
                <button class="pc-btn pc-btn-primary" id="awSave">Añadir al mes</button>
            </div>
        </div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });

        const inp = div.querySelector('#awBudgetVal');
        focusInput(inp);
        div.querySelector('#awCancel').onclick = closeModal;

        const save = () => {
            const wid = div.querySelector('#awWalletId').value;
            const amt = round2(parseFloat(inp.value));
            if (!wid || isNaN(amt) || amt <= 0) return;
            if (window.App && typeof App.updateBudgetItemAmount === 'function') {
                App.updateBudgetItemAmount(wid, 'wallet', amt, currentPeriod);
            }
            if (window.App && App.showToast) App.showToast('Wallet añadido al presupuesto del mes', 'success');
            closeModal();
            render();
        };
        div.querySelector('#awSave').onclick = save;
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    }

    /** Obtiene la lista de movimientos/pagos del mes para el modal unificado */
    function getMonthEntriesForEntity(type, rawItem, sub, mk) {
        mk = mk || currentPeriod;
        if (!rawItem) return [];
        const subName = sub ? String(sub.name || '').trim().toLowerCase() : null;
        const matchesSub = (entry) => {
            if (!subName) return true;
            if (entry.subcategory && String(entry.subcategory).trim().toLowerCase() === subName) return true;
            const txt = String(entry.note || entry.concept || '').toLowerCase();
            return txt.includes(`(${subName})`);
        };

        let list = [];
        if (type === 'wallet') {
            list = (rawItem.movements || [])
                .filter(m => String(m.date || '').startsWith(mk) && matchesSub(m))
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
                .filter(h => String(h.date || '').startsWith(mk) && matchesSub(h))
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
                .filter(c => String(c.date || '').startsWith(mk) && matchesSub(c))
                .map(c => ({
                    date: c.date,
                    concept: c.note || `Aportación ${rawItem.name}`,
                    amount: Number(c.amount || 0),
                    sign: '+',
                    cls: 'pc-pos',
                    sub: c.subcategory || ''
                }));
        } else if (type === 'debt') {
            list = (rawItem.history || [])
                .filter(h => String(h.date || '').startsWith(mk) && matchesSub(h))
                .map(h => ({
                    date: h.date,
                    concept: h.note || `Devolución ${rawItem.name}`,
                    amount: Number(h.amount || 0),
                    sign: '−',
                    cls: 'pc-neg',
                    sub: h.subcategory || ''
                }));
        }
        return list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    }

    /** Modal operativo unificado (idéntico al de Dinero, sin salir de Presupuesto Común) */
    function openEntityDetailModal(type, parentId, subId, focusSpent) {
        const targetId = subId || parentId;
        const found = findRowOrSubcat(type, targetId, currentPeriod);
        if (!found) return;

        const parentRaw = found.parent.raw;
        const sub = found.isSub ? found.sub : null;
        const acc = resolveItemAccount(parentRaw);
        const mk = currentPeriod;

        const budget = found.row.budget;
        const spent = found.row.spent;
        const pendingMonth = round2(Math.max(0, budget - spent));

        let availLabel = 'Disponible';
        let availVal = round2(budget - spent);
        if (type === 'wallet' && !found.isSub) {
            availLabel = 'Saldo Real Wallet';
            availVal = walletRealBalance(parentRaw);
        } else if (type === 'loan') {
            availLabel = 'Capital Pendiente';
            availVal = round2((Number(parentRaw.installments || 0) - Number(parentRaw.paidCount || 0)) * Number(parentRaw.installmentAmount || 0));
        } else if (type === 'goal' && parentRaw.target != null) {
            availLabel = 'Falta para Meta';
            availVal = Math.max(0, round2(Number(parentRaw.target) - Number(parentRaw.saved || 0)));
        } else if (type === 'debt') {
            availLabel = 'Deuda Pendiente';
            availVal = Math.max(0, round2(Number(parentRaw.total || 0) - Number(parentRaw.returned || 0)));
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

            <div class="pc-modal-actions" style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px;">
                <button class="pc-btn pc-btn-ghost" id="emEditBudgetBtn">✏️ Cambiar presupuesto</button>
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

        const loanBtn = div.querySelector('#emPayLoanCuota');
        if (loanBtn) {
            loanBtn.onclick = () => {
                if (window.DineroApp && typeof window.DineroApp.payLoanInstallment === 'function') {
                    window.DineroApp.payLoanInstallment(parentRaw.id);
                    if (window.App && App.showToast) App.showToast(`Cuota registrada: ${parentRaw.name}`, 'success');
                    setTimeout(() => { render(); openEntityDetailModal(type, parentId, subId, false); }, 60);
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

            if (type === 'wallet') {
                const movType = (div.querySelector('#emMovType') && div.querySelector('#emMovType').value) || 'out';
                const finalConcept = chosenSubName && !rawConcept.toLowerCase().includes(`(${chosenSubName.toLowerCase()})`)
                    ? `${rawConcept} (${chosenSubName})`
                    : rawConcept;

                if (window.App && typeof App.addWalletMovement === 'function') {
                    App.addWalletMovement(parentRaw.id, amount, movType, finalConcept, dateVal, chosenSubName || '');
                    if (window.App && App.showToast) App.showToast(`Movimiento guardado (${fmt(amount)})`, 'success');
                    setTimeout(() => { render(); openEntityDetailModal(type, parentId, subId, false); }, 60);
                }
            } else if (window.DineroApp && typeof window.DineroApp.payBudgetItem === 'function') {
                window.DineroApp.payBudgetItem(targetId, type, amount, chosenSubName || undefined);
                if (window.App && App.showToast) App.showToast(`Registro guardado (${fmt(amount)})`, 'success');
                setTimeout(() => { render(); openEntityDetailModal(type, parentId, subId, false); }, 60);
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
                💡 El presupuesto de Groceries se divide entre el nº de semanas. Los arrastres y ajustes manuales del mes se mantienen.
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
        const eff = getWeekEffectiveBudget(idx, mk);
        closeModal();
        const div = document.createElement('div');
        div.className = 'pc-modal-backdrop show';
        div.id = 'pcBackdrop';
        div.innerHTML = `<div class="pc-modal"><h3>Presupuesto · Semana ${idx}</h3>
            <div class="pc-field"><label>Presupuesto semanal (€)</label>
                <input id="wbVal" type="number" step="0.01" value="${eff.toFixed(2)}"></div>
            <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px">
                ⚖️ Al cambiar esta semana, el resto se reajustará equitativamente para que la suma siga coincidiendo con el presupuesto de Groceries.
            </div>
            <div class="pc-modal-actions"><button class="pc-btn pc-btn-ghost" id="wbCancel">Cancelar</button>
            <button class="pc-btn pc-btn-primary" id="wbSave">Guardar</button></div></div>`;
        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) closeModal(); });
        const inp = div.querySelector('#wbVal');
        focusInput(inp);
        div.querySelector('#wbCancel').onclick = closeModal;
        const save = () => {
            const newVal = round2(Number(inp.value));
            if (isNaN(newVal) || newVal < 0) return;
            const delta = round2(newVal - eff);
            if (Math.abs(delta) < 0.005) { closeModal(); return; }
            redistributeFromWeek(idx, delta, mk);
            App.saveData();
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
       MODAL ↪️ · 3 OPCIONES EN UN SELECTOR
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
       Calcula el gasto de la semana (1..4/5) en Groceries
       descontando otros wallets, préstamos, objetivos, deudas
       y recurrentes vinculados a la misma tarjeta/cuenta.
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

        /* Construye resumen de otros elementos vinculados a esta misma tarjeta */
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

        /**
         * Calcula el ajuste a registrar en la semana seleccionada de Groceries:
         * - Modo 'reconcile': Saldo real tarjeta - Otros compromisos/wallets = Restante real de Groceries.
         *   Gasto total implícito del mes = Presupuesto Groceries - Restante real.
         *   Gasto implícito de esta semana = Gasto total implícito - Gastado en otras semanas.
         *   Ajuste a registrar = Gasto implícito semana - Ya registrado en esta semana.
         * - Modo 'delta': Ajuste a registrar = Saldo anterior - Nuevo saldo.
         * Devuelve un valor positivo si hay que registrar un GASTO ('out'),
         * o negativo si hay que registrar una devolución/ajuste favorable ('in').
         */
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

            /* Modo 'delta' */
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
                if (calc.shouldApply && typeof App.addWalletMovement === 'function') {
                    const movType = calc.expenseDelta > 0 ? 'out' : 'in';
                    const movAmt = round2(Math.abs(calc.expenseDelta));
                    const movDate = getDateInsideWeek(calc.weekIdx, mk);
                    const movConcept = `Ajuste Groceries (Saldo · S${calc.weekIdx})`;
                    App.addWalletMovement(gw.id, movAmt, movType, movConcept, movDate);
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