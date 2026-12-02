/* =============================================================================
   INGRESOS-PERSONALES.JS · v13 — Bucle Cerrado Solo Cuentas Comunes + Firestore
   -----------------------------------------------------------------------------
   Cambios clave respecto a v12:
     · getPcNeeds(mk) conectado directamente a BudgetApp.getPcSummary(mk) con
       desglose real por cuentas comunes del mes seleccionado.
     · Confirmar nómina (tick ✔ o importe Real) → traspaso automático e
       idempotente a las cuentas comunes (según equidad) + abono proporcional
       a cada Wallet presupuestado del mes (Groceries, Utilities, Others y
       cualquier otro wallet con presupuesto).
     · Pagas extras: sin cuentas personales; abona directamente la parte común
       de Ahorro (cuenta inversión/ahorro) y Viajes (fondo viajes).
     · Sustituidos todos los confirm() nativos por modal propio.
     · Conectado a DataService (Cloud Firestore) manteniendo todas las funciones.
     · Selector visual de meses (01 Ene - 12 Dic) en configuración de pagas extra
       validado según el número de pagas anuales.
   ============================================================================= */
const IngresosModulo = (function () {
    'use strict';

    const STORAGE_KEY = 'finanzas_ingresos_v11';
    const MODULE = 'ingresos-personales';

    /* ========================== UTILIDADES ========================== */
    const num = (v, d = 0) => {
        if (v === null || v === undefined || v === '') return d;
        const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
        return Number.isFinite(n) ? n : d;
    };
    const int = (v, d = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
    const div0 = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && Math.abs(b) > 1e-9) ? a / b : 0;
    const clamp = (v, mn, mx) => Math.min(mx, Math.max(mn, num(v, mn)));
    const round2 = n => Math.round(num(n, 0) * 100) / 100;
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const todayISO = () => new Date().toISOString().slice(0, 10);
    const monthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const fmtEur = n => num(n, 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
    const fmtPct = n => `${round2(num(n, 0))}%`;
    const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const MONTHS_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

    function monthLabel(mk, short = false) {
        const [y, m] = String(mk).split('-').map(Number);
        if (!y || !m) return mk;
        return short ? `${MONTHS[m - 1]} ${String(y).slice(2)}` : `${MONTHS[m - 1]} ${y}`;
    }
    function addMonths(mk, delta) {
        const [y, m] = String(mk).split('-').map(Number);
        return monthKey(new Date(y, m - 1 + delta, 1));
    }
    function uid(p) { return p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

    function toast(msg, type) {
        if (window.App && typeof App.showToast === 'function') {
            App.showToast(msg, type || 'info');
        }
    }

    function ensurePickerStyles() {
        const styleId = 'ip-extra-month-picker-styles';
        const css = `
            .ip-month-picker-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-bottom: 8px;
            }
            .ip-month-counter {
                font-size: 11px;
                font-weight: 700;
                padding: 2px 8px;
                border-radius: 999px;
                background: var(--bg);
                border: 1px solid var(--border);
                color: var(--text-secondary);
            }
            .ip-month-counter.ok {
                background: rgba(16, 185, 129, 0.12);
                border-color: rgba(16, 185, 129, 0.35);
                color: var(--success, #10b981);
            }
            .ip-month-counter.warn {
                background: rgba(245, 158, 11, 0.12);
                border-color: rgba(245, 158, 11, 0.35);
                color: var(--warning, #d97706);
            }
            .ip-month-counter.err {
                background: rgba(239, 68, 68, 0.12);
                border-color: rgba(239, 68, 68, 0.35);
                color: var(--danger, #ef4444);
            }
            .ip-month-grid {
                display: grid;
                grid-template-columns: repeat(4, 1fr);
                gap: 7px;
            }
            .ip-month-btn {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 2px;
                padding: 8px 4px;
                border-radius: 10px;
                border: 1.5px solid var(--border);
                background: var(--bg);
                color: var(--text);
                cursor: pointer;
                transition: all 0.15s ease;
                user-select: none;
            }
            .ip-month-btn:hover:not(.disabled) {
                border-color: var(--primary, #2563eb);
                transform: translateY(-1px);
            }
            .ip-month-btn.selected {
                background: var(--primary, #2563eb);
                border-color: var(--primary, #2563eb);
                color: #ffffff;
                box-shadow: 0 2px 8px rgba(37, 99, 235, 0.25);
            }
            .ip-month-btn.disabled {
                opacity: 0.45;
                cursor: not-allowed;
            }
            .ip-month-btn-num {
                font-size: 10px;
                font-weight: 700;
                opacity: 0.72;
                line-height: 1;
            }
            .ip-month-btn.selected .ip-month-btn-num {
                opacity: 0.9;
            }
            .ip-month-btn-name {
                font-size: 12.5px;
                font-weight: 700;
                line-height: 1.1;
            }
            .ip-month-hint {
                margin-top: 7px;
                font-size: 11.5px;
                color: var(--text-muted);
                line-height: 1.35;
            }
            .ip-month-error {
                margin-top: 7px;
                font-size: 11.5px;
                font-weight: 600;
                color: var(--danger, #ef4444);
                background: rgba(239, 68, 68, 0.08);
                border: 1px solid rgba(239, 68, 68, 0.25);
                padding: 6px 10px;
                border-radius: 8px;
                display: none;
            }
            .ip-month-error.visible {
                display: block;
            }
        `;
        if (window.App && typeof App.injectStylesheet === 'function') {
            App.injectStylesheet(styleId, css);
            return;
        }
        if (document.getElementById(styleId)) return;
        const st = document.createElement('style');
        st.id = styleId;
        st.textContent = css;
        document.head.appendChild(st);
    }

    /* ========================== PERSONAS Y CUENTAS COMUNES ========================== */
    function people() {
        const ids = ((window.App && App.data && App.data.profiles) || []).map(p => p.id);
        return ids.length ? ids : ['ana', 'carlos'];
    }
    function getPerson(id) {
        const list = (window.App && App.data && App.data.profiles) || [];
        return list.find(p => p.id === id) || { id, name: id, initial: '?', color: '#64748b' };
    }
    function getCommonAccounts() {
        return (window.App && typeof App.getAccounts === 'function')
            ? App.getAccounts()
            : ((window.App && App.data && App.data.accounts) || []);
    }
    function getSavingsAccountId() {
        const accounts = getCommonAccounts();
        const byId = accounts.find(a => a.id === 'acc-tr');
        if (byId) return byId.id;
        const byType = accounts.find(a => a.type === 'inversion' || /ahorro|trade/i.test(String(a.name || '')));
        if (byType) return byType.id;
        return (accounts[0] || {}).id || null;
    }

    /* ========================== ESTADO Y PERSISTENCIA ========================== */
    function defaultProfile() {
        return {
            grossAnnual: 0, paysPerYear: 12, accrualPeriod: 'annual', joinDate: '2020-01-01',
            extraDates: [], bonuses: [], socialSecurityPct: 6.5, irpfMode: 'auto', irpfPercent: 15, deductions: [],
            extraPayDay: 15
        };
    }
    function defaultState() {
        const profiles = {}, distribution = {};
        people().forEach(id => {
            profiles[id] = defaultProfile();
            distribution[id] = { savingsPct: 20 };
        });
        return {
            version: 11,
            updatedAt: null,
            profiles,
            distribution,
            monthlyDistribution: {},
            extraDistribution: { savings: 50, trips: 20 },
            monthlyControl: {},
            individualExpenses: {},
            extraPayments: {},
            drafts: []
        };
    }

    /** Limpia valores undefined/NaN antes de enviar a Firestore (Firestore rechaza undefined) */
    function sanitizeForFirestore(obj) {
        if (obj === null || obj === undefined) return null;
        if (typeof obj === 'number') return Number.isFinite(obj) ? obj : 0;
        if (typeof obj !== 'object') return obj;
        if (Array.isArray(obj)) return obj.map(item => sanitizeForFirestore(item));
        const out = {};
        Object.keys(obj).forEach(k => {
            const v = obj[k];
            if (v !== undefined) {
                out[k] = sanitizeForFirestore(v);
            }
        });
        return out;
    }

    /** Normaliza cualquier estado cargado desde Firestore o localStorage sin perder datos */
    function normalizeState(raw) {
        const def = defaultState();
        if (!raw || typeof raw !== 'object') return def;

        const merged = Object.assign({}, def, raw);
        merged.version = 11;
        merged.profiles = Object.assign({}, def.profiles, (raw.profiles && typeof raw.profiles === 'object') ? raw.profiles : {});
        merged.distribution = Object.assign({}, def.distribution, (raw.distribution && typeof raw.distribution === 'object') ? raw.distribution : {});
        merged.monthlyDistribution = (raw.monthlyDistribution && typeof raw.monthlyDistribution === 'object') ? raw.monthlyDistribution : {};
        merged.extraDistribution = Object.assign({ savings: 50, trips: 20 }, (raw.extraDistribution && typeof raw.extraDistribution === 'object') ? raw.extraDistribution : {});
        merged.monthlyControl = (raw.monthlyControl && typeof raw.monthlyControl === 'object') ? raw.monthlyControl : {};
        merged.individualExpenses = (raw.individualExpenses && typeof raw.individualExpenses === 'object') ? raw.individualExpenses : {};
        merged.extraPayments = (raw.extraPayments && typeof raw.extraPayments === 'object') ? raw.extraPayments : {};
        merged.drafts = Array.isArray(raw.drafts) ? raw.drafts : [];

        /* Garantiza que cada persona activa tenga su perfil y distribución completos */
        const allIds = new Set([...people(), ...Object.keys(merged.profiles)]);
        allIds.forEach(pid => {
            const baseP = defaultProfile();
            const curP = (merged.profiles[pid] && typeof merged.profiles[pid] === 'object') ? merged.profiles[pid] : {};
            merged.profiles[pid] = Object.assign({}, baseP, curP);
            merged.profiles[pid].extraDates = Array.isArray(curP.extraDates)
                ? curP.extraDates.map(d => String(d).trim().slice(0, 2).padStart(2, '0')).filter(d => /^(0[1-9]|1[0-2])$/.test(d))
                : [];
            merged.profiles[pid].bonuses = Array.isArray(curP.bonuses) ? curP.bonuses : [];
            merged.profiles[pid].deductions = Array.isArray(curP.deductions) ? curP.deductions : [];

            const curD = (merged.distribution[pid] && typeof merged.distribution[pid] === 'object') ? merged.distribution[pid] : {};
            merged.distribution[pid] = Object.assign({ savingsPct: 20 }, curD);
        });

        return merged;
    }

    function ensurePersonState(pid) {
        ensureState();
        if (!state.profiles[pid]) state.profiles[pid] = defaultProfile();
        if (!Array.isArray(state.profiles[pid].extraDates)) state.profiles[pid].extraDates = [];
        if (!Array.isArray(state.profiles[pid].bonuses)) state.profiles[pid].bonuses = [];
        if (!Array.isArray(state.profiles[pid].deductions)) state.profiles[pid].deductions = [];
        if (!state.distribution[pid]) state.distribution[pid] = { savingsPct: 20 };
        if (!state.monthlyDistribution) state.monthlyDistribution = {};
        if (!Array.isArray(state.drafts)) state.drafts = [];
    }

    function parseRawCandidate(candidate) {
        if (!candidate) return null;
        if (typeof candidate === 'string') {
            try { return JSON.parse(candidate); } catch (e) { return null; }
        }
        return (typeof candidate === 'object') ? candidate : null;
    }

    let state = null;
    function ensureState() { if (!state) state = loadState(); return state; }
    function loadState() {
        try {
            let raw = null;
            if (window.DataService && typeof DataService.loadStored === 'function') {
                raw = parseRawCandidate(DataService.loadStored(STORAGE_KEY, null));
            }
            if (!raw && window.App && typeof App.loadStored === 'function') {
                raw = parseRawCandidate(App.loadStored(STORAGE_KEY, null));
            }
            if (!raw) {
                raw = parseRawCandidate(localStorage.getItem(STORAGE_KEY));
            }
            if (!raw || typeof raw !== 'object') return defaultState();
            return normalizeState(raw);
        } catch (e) { return defaultState(); }
    }
    function save() {
        ensureState();
        state.version = 11;
        state.updatedAt = new Date().toISOString();
        const clean = sanitizeForFirestore(state);

        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
        } catch (e) { /* noop */ }

        if (window.DataService && typeof DataService.saveStored === 'function') {
            try {
                const res = DataService.saveStored(STORAGE_KEY, clean);
                if (res && typeof res.catch === 'function') {
                    res.catch(err => console.warn('[IngresosModulo] Error sincronizando con Firestore:', err));
                }
            } catch (e) {
                console.warn('[IngresosModulo] Error al llamar a DataService.saveStored:', e);
            }
        }
        if (window.App && typeof App.saveStored === 'function' && (!window.DataService || App.saveStored !== DataService.saveStored)) {
            try {
                App.saveStored(STORAGE_KEY, clean);
            } catch (e) { /* noop */ }
        }
    }
    function notify(detail) {
        save();
        if (window.App && typeof App.notifyModuleChange === 'function') App.notifyModuleChange(MODULE, detail || {});
        else document.dispatchEvent(new CustomEvent('app:module-changed', { detail: Object.assign({ source: MODULE }, detail || {}) }));
    }

    /* ========================== CÁLCULOS NÓMINA ========================== */
    const IRPF_MINIMO_EXENTO = 5550;
    const IRPF_BRACKETS = [
        { limit: 12450, pct: 19 }, { limit: 20200, pct: 24 },
        { limit: 35200, pct: 30 }, { limit: 60000, pct: 37 },
        { limit: 300000, pct: 45 }, { limit: Infinity, pct: 47 }
    ];
    function estimateIrpf(gross) {
        const g = Math.max(0, num(gross, 0));
        if (g <= IRPF_MINIMO_EXENTO) return 0;
        let taxable = g - IRPF_MINIMO_EXENTO;
        let tax = 0, prev = 0;
        for (const b of IRPF_BRACKETS) {
            const lim = Math.min(b.limit, taxable);
            if (lim > prev) { tax += (lim - prev) * b.pct / 100; prev = lim; }
            if (prev >= taxable) break;
        }
        return round2(tax);
    }
    function getMaxPays() {
        const vals = people().map(id => int(state.profiles[id] && state.profiles[id].paysPerYear, 0)).filter(v => v > 0);
        return Math.max(12, ...vals);
    }

    function computeSalary(profile) {
        profile = profile || defaultProfile();
        const grossAnnual = Math.max(0, num(profile.grossAnnual, 0));
        const pays = Math.max(12, int(profile.paysPerYear, 12));
        const ssPct = clamp(profile.socialSecurityPct, 0, 100);

        const ssAnnual = round2(grossAnnual * ssPct / 100);
        const ssPerPay = round2(div0(ssAnnual, 12));

        let irpfAnnual, irpfEffPct;
        if ((profile.irpfMode || 'auto') === 'auto') {
            irpfAnnual = estimateIrpf(grossAnnual);
            irpfEffPct = round2(div0(irpfAnnual, grossAnnual) * 100);
        } else {
            irpfAnnual = round2(grossAnnual * clamp(profile.irpfPercent, 0, 100) / 100);
            irpfEffPct = clamp(profile.irpfPercent, 0, 100);
        }
        irpfAnnual = Math.min(Math.max(0, irpfAnnual), grossAnnual);
        const irpfPerPay = round2(div0(irpfAnnual, pays));

        const deds = Array.isArray(profile.deductions) ? profile.deductions : [];
        const dedAnnual = deds.filter(d => d.kind !== 'complement').reduce((s, d) => s + (d.freq === 'annual' ? num(d.amount, 0) : num(d.amount, 0) * 12), 0);
        const compAnnual = deds.filter(d => d.kind === 'complement').reduce((s, d) => s + (d.freq === 'annual' ? num(d.amount, 0) : num(d.amount, 0) * 12), 0);

        const netAnnual = Math.max(0, round2(grossAnnual - ssAnnual - irpfAnnual - dedAnnual + compAnnual));
        const netPerPay = round2(div0(netAnnual, pays));

        const grossPerPay = round2(div0(grossAnnual, pays));
        const dedPerPay = round2(div0(dedAnnual, pays));
        const compPerPay = round2(div0(compAnnual, pays));
        const monthlyNet = round2(grossPerPay - ssPerPay - irpfPerPay - dedPerPay + compPerPay);

        const refPays = getMaxPays();
        const normalizedMonthly = round2(div0(netAnnual, refPays));
        const proratedExtra = pays < refPays ? round2(Math.max(0, netPerPay - normalizedMonthly)) : 0;

        const numExtras = Math.max(0, pays - 12);
        const grossPerExtra = numExtras > 0 ? round2(grossAnnual / pays) : 0;
        const netPerExtra = round2(grossPerExtra * (1 - irpfEffPct / 100));

        return {
            grossAnnual, pays, ssPct, ssAnnual, ssPerPay,
            irpfAnnual, irpfPerPay, irpfEffPct, dedAnnual, compAnnual,
            netAnnual, monthlyNet, netPerPay, normalizedMonthly, proratedExtra, refPays,
            numExtras, grossPerExtra, netPerExtra
        };
    }

    function getExtraDistribution() {
        const d = state.extraDistribution || { savings: 50, trips: 20 };
        const s = clamp(d.savings, 0, 100), t = clamp(d.trips, 0, 100);
        return { savings: s, trips: t, personal: round2(Math.max(0, 100 - s - t)) };
    }

    function getMonthExtras(pid, mk) {
        const p = state.profiles[pid] || defaultProfile();
        const bd = computeSalary(p);
        const list = [];

        if (bd.proratedExtra > 0) {
            list.push({ id: 'eq', type: 'equiparacion', label: 'Equiparación mensual', amount: bd.proratedExtra });
        }

        const isExtraMonth = (p.extraDates || []).some(d => mk.endsWith(d.slice(0, 2)));
        if (isExtraMonth) {
            const [cy, cm] = mk.split('-').map(Number);
            const joinDate = new Date((p.joinDate || '2020-01-01') + 'T00:00:00');
            const payDate = new Date(cy, cm - 1, 1);

            const diffTime = payDate.getTime() - joinDate.getTime();
            const diasTrabajados = Math.max(0, Math.floor(diffTime / 86400000));
            const diasDevengo = p.accrualPeriod === 'semiannual' ? 182 : 365;
            const factor = Math.min(1, diasTrabajados / diasDevengo);

            const grossExtraFull = round2(bd.grossAnnual / bd.pays);
            const irpf = round2(grossExtraFull * (bd.irpfEffPct / 100));
            const netExtraFull = round2(grossExtraFull - irpf);
            const netExtraFinal = round2(netExtraFull * factor);

            if (netExtraFinal > 0) {
                list.push({ id: 'ex', type: 'extraordinaria', label: 'Extraordinaria', amount: netExtraFinal });
            }
        }

        (p.bonuses || []).forEach(b => {
            if (String(b.date || '').startsWith(mk)) {
                const net = num(b.amount) - num(b.irpfDiscount);
                if (net > 0) list.push({ id: b.id, type: 'bonus', label: `Bonus: ${b.name}`, amount: net });
            }
        });

        return list;
    }

    function normalizeMonthly(amount, freq) {
        const a = Math.max(0, num(amount, 0));
        return ({ quarterly: a / 3, semiannual: a / 6, annual: a / 12 }[freq]) || a;
    }

    /** Obtiene los gastos individuales de una persona en un mes concreto (heredando el último mes configurado <= mk sin mutarlo) */
    function getIndividualExpenses(pid, mk) {
        ensureState();
        mk = mk || ui.month;
        const allMonths = Object.keys(state.individualExpenses || {}).filter(k => k <= mk).sort().reverse();
        for (const k of allMonths) {
            const monthObj = state.individualExpenses[k];
            if (monthObj && Array.isArray(monthObj[pid])) {
                return monthObj[pid].map(item => Object.assign({}, item));
            }
        }
        return [];
    }

    /** Garantiza una lista propia para (mk, pid) clonando la heredada si aún no existe en ese mes */
    function ensureMonthExpensesList(pid, mk) {
        ensureState();
        mk = mk || ui.month;
        if (!state.individualExpenses[mk] || typeof state.individualExpenses[mk] !== 'object') {
            state.individualExpenses[mk] = {};
        }
        if (!Array.isArray(state.individualExpenses[mk][pid])) {
            state.individualExpenses[mk][pid] = getIndividualExpenses(pid, mk);
        }
        return state.individualExpenses[mk][pid];
    }

    function individualExpensesTotal(pid, mk) {
        return round2(getIndividualExpenses(pid, mk).filter(e => e.active !== false).reduce((s, e) => s + normalizeMonthly(e.amount, e.frequency), 0));
    }

    /** Obtiene el % de ahorro personal configurado para un mes concreto (o el valor base por defecto) */
    function getMonthSavingsPct(pid, mk) {
        ensurePersonState(pid);
        mk = mk || ui.month;
        const mDist = state.monthlyDistribution && state.monthlyDistribution[mk] && state.monthlyDistribution[mk][pid];
        if (mDist && mDist.savingsPct != null) return clamp(mDist.savingsPct, 0, 100);
        const prevKeys = Object.keys(state.monthlyDistribution || {}).filter(k => k < mk).sort().reverse();
        for (const k of prevKeys) {
            const prev = state.monthlyDistribution[k] && state.monthlyDistribution[k][pid];
            if (prev && prev.savingsPct != null) return clamp(prev.savingsPct, 0, 100);
        }
        return state.distribution[pid] ? clamp(state.distribution[pid].savingsPct, 0, 100) : 20;
    }

    function monthlyIncome(pid, mk) {
        mk = mk || ui.month;
        const c = state.monthlyControl[mk];
        if (c && c.real && c.real[pid] != null) return round2(num(c.real[pid], 0));
        const keys = Object.keys(state.monthlyControl || {}).filter(k => k < mk).sort().reverse();
        for (const k of keys) {
            const cc = state.monthlyControl[k];
            if (cc && cc.real && cc.real[pid] != null) return round2(num(cc.real[pid], 0));
        }
        return computeSalary(state.profiles[pid] || defaultProfile()).normalizedMonthly;
    }
    function theoreticalMonthly(pid, mk) {
        return computeSalary(state.profiles[pid] || defaultProfile()).normalizedMonthly;
    }

    /* ========================== CONEXIÓN CON PRESUPUESTO COMÚN ========================== */
    function getPcNeeds(mk) {
        mk = mk || ui.month;
        try {
            let pc = null;
            if (window.BudgetApp && typeof window.BudgetApp.getPcSummary === 'function') {
                pc = window.BudgetApp.getPcSummary(mk);
            } else if (window.App && typeof App.pcSummary === 'function') {
                pc = App.pcSummary(mk);
            }
            if (!pc) return null;
            const total = pc.total != null ? round2(num(pc.total, 0)) : round2(num(pc.fixed, 0) + num(pc.variable, 0));
            return {
                period: pc.period || mk,
                total,
                fixed: round2(num(pc.fixed, 0)),
                variable: round2(num(pc.variable, 0)),
                byAccount: pc.byAccount || {}
            };
        } catch (e) { return null; }
    }

    function getEquity(mk) {
        mk = mk || ui.month;
        const ids = people(), rem = {};
        ids.forEach(id => { rem[id] = round2(monthlyIncome(id, mk) - individualExpensesTotal(id, mk)); });
        const positive = ids.reduce((s, id) => s + Math.max(0, rem[id]), 0);
        const shares = {};
        if (positive <= 1e-9) {
            const even = round2(div0(100, ids.length || 1));
            ids.forEach(id => { shares[id] = { pct: even, remaining: rem[id] }; });
        } else {
            ids.forEach(id => { shares[id] = { pct: round2(Math.max(0, rem[id]) / positive * 100), remaining: rem[id] }; });
        }
        const totalRemaining = round2(ids.reduce((s, id) => s + rem[id], 0));
        return { shares, totalRemaining };
    }

    function getDistributionAmounts(pid, mk) {
        mk = mk || ui.month;
        const remaining = round2(monthlyIncome(pid, mk) - individualExpensesTotal(pid, mk));
        const eq = getEquity(mk);
        const share = eq.shares[pid] ? eq.shares[pid].pct : 50;
        const savingsPct = getMonthSavingsPct(pid, mk);
        const pc = getPcNeeds(mk);
        const shared = pc && pc.total > 0 ? round2(pc.total * share / 100) : round2(remaining * share / 100);
        const savings = round2(remaining * savingsPct / 100);
        const free = round2(remaining - shared - savings);

        /* Desglose proporcional de lo que aporta esta persona a cada cuenta común */
        const accountSplits = [];
        if (pc && pc.byAccount) {
            Object.values(pc.byAccount).forEach(group => {
                if (!group || group.total <= 0) return;
                accountSplits.push({
                    accountId: group.accountId,
                    accountName: group.accountName,
                    amount: round2(group.total * share / 100),
                    items: group.items || []
                });
            });
        }

        return {
            remaining, share, shared,
            sharedPct: remaining > 0 ? round2(shared / remaining * 100) : 0,
            savings, savingsPct, free,
            freePct: remaining > 0 ? round2(free / remaining * 100) : 0,
            accountSplits
        };
    }

    /** Traspaso automático a cuentas comunes y wallets al confirmar cobro de nómina */
    function executeSharedContributionTransfer(pid, mk, opts) {
        opts = opts || {};
        ensureState();
        mk = mk || ui.month;

        if (!state.monthlyControl[mk]) state.monthlyControl[mk] = { theoretical: {}, real: {}, confirmed: {}, transferred: {} };
        if (!state.monthlyControl[mk].transferred) state.monthlyControl[mk].transferred = {};

        /* Evita duplicar traspasos si esta persona ya transfirió este mes */
        if (state.monthlyControl[mk].transferred[pid] && !opts.force) {
            return { alreadyTransferred: true, totalTransferred: 0, accountsCount: 0, walletsCount: 0 };
        }

        const person = getPerson(pid);
        const profile = state.profiles[pid] || defaultProfile();
        const day = String(profile.extraPayDay || 15).padStart(2, '0');
        const date = `${mk}-${day}`;
        const pc = getPcNeeds(mk);
        const dist = getDistributionAmounts(pid, mk);
        const shareFactor = dist.share / 100;

        let totalTransferred = 0;
        let accountsCount = 0;
        let walletsCount = 0;

        if (pc && pc.byAccount && Object.keys(pc.byAccount).length > 0) {
            Object.values(pc.byAccount).forEach(group => {
                if (!group || group.total <= 0) return;
                const accAmt = round2(group.total * shareFactor);
                if (accAmt <= 0) return;

                /* 1 · Ingreso del aporte proporcional en la cuenta común */
                if (group.accountId && window.App && typeof App.registerIncomeMovement === 'function') {
                    try {
                        App.registerIncomeMovement({
                            amount: accAmt,
                            date,
                            concept: `Aporte común ${monthLabel(mk)} · ${person.name}`,
                            accountId: group.accountId,
                            link: { kind: 'shared-contribution', id: `contrib-${pid}-${mk}-${group.accountId}` }
                        });
                        totalTransferred = round2(totalTransferred + accAmt);
                        accountsCount++;
                    } catch (err) { /* noop */ }
                }

                /* 2 · Abono proporcional a cada Wallet presupuestado vinculado a esta cuenta */
                (group.items || []).forEach(item => {
                    if (item.type !== 'wallet' || item.budget <= 0) return;
                    const walletAmt = round2(item.budget * shareFactor);
                    if (walletAmt <= 0) return;
                    if (window.App && typeof App.addWalletMovement === 'function') {
                        try {
                            App.addWalletMovement(
                                item.id,
                                walletAmt,
                                'in',
                                `Aporte presupuesto ${monthLabel(mk)} · ${person.name}`,
                                date
                            );
                            walletsCount++;
                        } catch (err) { /* noop */ }
                    }
                });
            });
        } else if (dist.shared > 0) {
            /* Fallback: si todavía no hay cuentas asignadas en presupuesto, ingresa en la primera cuenta común */
            const fallbackAcc = getCommonAccounts()[0];
            if (fallbackAcc && window.App && typeof App.registerIncomeMovement === 'function') {
                try {
                    App.registerIncomeMovement({
                        amount: dist.shared,
                        date,
                        concept: `Aporte común ${monthLabel(mk)} · ${person.name}`,
                        accountId: fallbackAcc.id,
                        link: { kind: 'shared-contribution', id: `contrib-${pid}-${mk}-${fallbackAcc.id}` }
                    });
                    totalTransferred = dist.shared;
                    accountsCount = 1;
                } catch (err) { /* noop */ }
            }
        }

        state.monthlyControl[mk].transferred[pid] = {
            date,
            amount: totalTransferred,
            share: dist.share,
            accountsCount,
            walletsCount
        };

        return { alreadyTransferred: false, totalTransferred, accountsCount, walletsCount };
    }

    function getSharedContributionRules(mk) {
        mk = mk || ui.month;
        const eq = getEquity(mk), out = {};
        people().forEach(id => {
            const a = getDistributionAmounts(id, mk);
            const bd = computeSalary(state.profiles[id] || defaultProfile());
            out[id] = {
                pct: eq.shares[id] ? eq.shares[id].pct : 50,
                amount: a.shared,
                remaining: a.remaining,
                salary: bd.normalizedMonthly,
                netMonthly: bd.monthlyNet,
                accountSplits: a.accountSplits
            };
        });
        out.total = round2(people().reduce((s, id) => s + out[id].amount, 0));
        return out;
    }

    /* ========================== API DEL PUENTE ========================== */
    function getSalary(pid, mk) {
        mk = mk || ui.month;
        const profile = state.profiles[pid] || defaultProfile();
        const bd = computeSalary(profile);
        const ctrl = state.monthlyControl[mk];
        const real = ctrl && ctrl.real && ctrl.real[pid] != null ? round2(num(ctrl.real[pid], 0)) : null;
        return {
            theoretical: bd.normalizedMonthly,
            real,
            netMonthly: bd.monthlyNet,
            netPerPay: bd.netPerPay,
            grossAnnual: bd.grossAnnual,
            irpfEffPct: bd.irpfEffPct,
            ssPerPay: bd.ssPerPay,
            irpfPerPay: bd.irpfPerPay,
            pays: bd.pays,
            refPays: bd.refPays
        };
    }

    function getIncomeForMonth(mk) {
        mk = mk || ui.month;
        let total = 0;
        people().forEach(pid => {
            const sal = getSalary(pid, mk);
            total += sal.real != null ? sal.real : sal.theoretical;
        });
        return round2(total);
    }

    /* ========================== HISTÓRICO ========================== */
    function getHistoryYears() {
        const now = new Date();
        return [now.getFullYear(), now.getFullYear() - 1, now.getFullYear() - 2];
    }

    function generateHistoryData() {
        ensureState();
        const now = new Date();
        const historyData = {};
        people().forEach(pid => { historyData[pid] = []; });

        for (let i = 23; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const mk = monthKey(d);
            const ex = getExtraDistribution();

            people().forEach(pid => {
                const p = state.profiles[pid] || defaultProfile();
                const items = getMonthExtras(pid, mk);
                const overrides = state.extraPayments[mk]?.[pid]?.realItems || {};

                let equiparacion = 0, extraordinaria = 0, bonus = 0;
                items.forEach(e => {
                    const amt = overrides[e.id] != null ? num(overrides[e.id], 0) : e.amount;
                    if (e.type === 'equiparacion') equiparacion += amt;
                    if (e.type === 'extraordinaria') extraordinaria += amt;
                    if (e.type === 'bonus') bonus += amt;
                });

                const total = round2(equiparacion + extraordinaria + bonus);
                const realMonthIncome = state.monthlyControl[mk]?.real?.[pid];
                const monthly = realMonthIncome != null ? num(realMonthIncome, 0) : computeSalary(p).netPerPay;

                historyData[pid].push({
                    mk,
                    equiparacion: round2(equiparacion),
                    extraordinaria: round2(extraordinaria),
                    bonus: round2(bonus),
                    savings: round2(total * ex.savings / 100),
                    trips: round2(total * ex.trips / 100),
                    personal: round2(total * ex.personal / 100),
                    monthly: round2(monthly)
                });
            });
        }
        return historyData;
    }

    /* ========================== UI STATE ========================== */
    const ui = {
        tab: 'base',
        month: monthKey(new Date()),
        expCol: 'extra',
        showExtraExpanded: false,
        expandedRows: new Set(),
        histFilterPerson: 'both',
        histFilterYear: 'all',
        selectedChartMonth: null
    };

    /* ========================== HELPERS UI ========================== */
    function infoBtn(formula) {
        return `<span class="pc-info" tabindex="0">ⓘ<span class="pc-info-tip">${esc(formula)}</span></span>`;
    }
    function numericField(label, value, opts) {
        opts = opts || {};
        const display = opts.format ? opts.format(value) : (value != null && value !== '' ? fmtEur(value) : '—');
        return `<div class="ip-numeric" data-action="edit-number"
                    data-field="${opts.field}" data-person="${opts.person || ''}"
                    data-label="${esc(label)}" data-value="${value != null ? value : ''}"
                    data-formula="${esc(opts.formula || '')}" tabindex="0" role="button">
            <span class="ip-numeric-label">${esc(label)} ${opts.formula ? infoBtn(opts.formula) : ''}</span>
            <span class="ip-numeric-value">${display}</span>
        </div>`;
    }

    /* ========================== TABS ========================== */
    const TABS = [
        { key: 'base', num: 1, icon: '📄', label: 'Base de Nómina' },
        { key: 'dist', num: 2, icon: '⚖️', label: 'Gastos y Distribución' },
        { key: 'extras', num: 3, icon: '💶', label: 'Pagas Extras' },
        { key: 'sim', num: 4, icon: '🔮', label: 'Simulador' }
    ];
    function renderTabs() {
        return `<div class="ip-tabs">${TABS.map(t =>
            `<button class="ip-tab ${ui.tab === t.key ? 'active' : ''}" data-action="switch-tab" data-tab="${t.key}">
                <span class="ip-tab-num">${t.num}</span>${t.icon} ${t.label}
            </button>`).join('')}</div>`;
    }

    /* ========================== TAB 1 · BASE ========================== */
    function renderBase() {
        return `<div class="ip-duo">${people().map(renderBasePerson).join('')}</div>
        <div class="ip-duo" style="margin-top:16px">
            ${people().map(renderExtraInfoCard).join('')}
        </div>`;
    }

    function renderBasePerson(pid) {
        const p = state.profiles[pid] || defaultProfile();
        const bd = computeSalary(p);
        const person = getPerson(pid);
        const color = person.color || '#2563eb';

        const kpis = `<div class="ip-kpis">
            <div class="ip-kpi ip-kpi-main" style="--pc:${color}">
                <div class="ip-kpi-label">Sueldo Neto (Mensual) ${infoBtn('(Bruto mensual - SS - IRPF - deducciones)')}</div>
                <div class="ip-kpi-value">${fmtEur(bd.monthlyNet)}</div>
                <div class="ip-kpi-sub">Calculado con ${bd.pays} pagas totales</div>
            </div>
            <div class="ip-kpi" style="display:flex; flex-direction:column; justify-content:center;">
                <div class="ip-kpi-label">Neto en ${bd.refPays} pagas</div>
                <div class="ip-kpi-value" style="font-size:18px;color:var(--text-secondary)">${fmtEur(bd.normalizedMonthly)}</div>
                <div class="ip-kpi-sub">normalizado a la pareja</div>
            </div>
        </div>`;

        const inputs = `
            ${numericField('Salario Bruto Anual', p.grossAnnual, { field: 'grossAnnual', person: pid })}
            <div class="ip-fields-grid">
                <div class="ip-field"><label>Nº de Pagas</label>
                    <select data-action="change-field" data-field="paysPerYear" data-person="${pid}">
                        ${[12, 14, 15, 16].map(n => `<option value="${n}" ${int(p.paysPerYear, 12) === n ? 'selected' : ''}>${n} pagas</option>`).join('')}
                    </select></div>
                <div class="ip-field"><label>Modo IRPF</label>
                    <select data-action="change-field" data-field="irpfMode" data-person="${pid}">
                        <option value="auto" ${(p.irpfMode || 'auto') === 'auto' ? 'selected' : ''}>Automático</option>
                        <option value="manual" ${p.irpfMode === 'manual' ? 'selected' : ''}>Manual (%)</option>
                    </select></div>
            </div>
            <div class="ip-row-split">
                <div class="ip-half">
                    <div class="ip-numeric" data-action="edit-number" data-field="socialSecurityPct" data-person="${pid}" data-label="SS (%)" data-value="${p.socialSecurityPct}">
                        <span class="ip-numeric-label">Seg. Social ${infoBtn('Cotización aplicada al bruto anual. Solo sobre 12 pagas.')}</span>
                        <span class="ip-numeric-value">${fmtPct(p.socialSecurityPct)}</span>
                    </div>
                    <div class="ip-sub-kpi">Descuento: ${fmtEur(bd.ssPerPay)} / paga</div>
                </div>
                <div class="ip-half">
                    <div class="ip-numeric" data-action="edit-number" data-field="irpfPercent" data-person="${pid}" data-label="IRPF (%)" data-value="${p.irpfMode === 'manual' ? p.irpfPercent : bd.irpfEffPct}">
                        <span class="ip-numeric-label">IRPF ${infoBtn('Retención aplicada sobre el bruto anual.')}</span>
                        <span class="ip-numeric-value">${fmtPct(p.irpfMode === 'manual' ? p.irpfPercent : bd.irpfEffPct)}</span>
                    </div>
                    <div class="ip-sub-kpi">Retención: ${fmtEur(bd.irpfPerPay)} / paga</div>
                </div>
            </div>`;

        const dedList = (p.deductions || []).map(d => `
            <div class="ip-ded-line" data-action="edit-ded" data-person="${pid}" data-id="${d.id}">
                <div class="ip-ded-line-name">${esc(d.name)}</div>
                <div class="ip-ded-line-amt ${d.kind === 'complement' ? 'ip-pos' : 'ip-neg'}">
                    ${d.kind === 'complement' ? '+' : '−'}${fmtEur(d.amount)}<span class="ip-ded-freq">/${d.freq === 'annual' ? 'año' : 'mes'}</span>
                </div>
            </div>`).join('');

        return `<section class="ip-person" style="--pc:${color}">
            <header class="ip-person-head">
                <span class="ip-avatar" style="background:${color}">${esc(person.initial || '?')}</span>
                <span class="ip-person-name">${esc(person.name)}</span>
            </header>
            <div class="ip-person-body">
                ${kpis} ${inputs}
                <div class="ip-ded-section">
                    <div class="ip-ded-head">
                        <strong>Deducciones</strong>
                        <button class="ip-add-btn" data-action="add-ded" data-person="${pid}">+ Añadir</button>
                    </div>
                    ${dedList || '<div class="ip-empty">Sin registros</div>'}
                </div>
            </div>
        </section>`;
    }

    function renderExtraInfoCard(pid) {
        const p = state.profiles[pid] || defaultProfile();
        const person = getPerson(pid);
        const bd = computeSalary(p);

        const grossPerPay = round2(bd.grossAnnual / bd.pays);
        const irpf = round2(grossPerPay * (bd.irpfEffPct / 100));
        const nominaBase = round2(grossPerPay - irpf);

        const today = new Date();
        const upcoming = [];

        for (let i = 0; i < 12; i++) {
            const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
            const mk = monthKey(d);
            const isExtraMonth = (p.extraDates || []).some(ed => mk.endsWith(ed.slice(0, 2)));

            if (isExtraMonth) {
                const [cy, cm] = mk.split('-').map(Number);
                const day = String(p.extraPayDay || 15).padStart(2, '0');
                const joinDate = new Date((p.joinDate || '2020-01-01') + 'T00:00:00');
                const payDate = new Date(cy, cm - 1, 1);

                const diffTime = payDate.getTime() - joinDate.getTime();
                const diasTrabajados = Math.max(0, Math.floor(diffTime / 86400000));
                const diasDevengo = p.accrualPeriod === 'semiannual' ? 182 : 365;

                const factor = Math.min(1, diasTrabajados / diasDevengo);
                const netExtraFinal = round2(nominaBase * factor);

                if (netExtraFinal > 0) {
                    upcoming.push({ date: `${mk}-${day}`, label: 'Extraordinaria', amount: netExtraFinal, icon: '💶' });
                }
            }
        }
        upcoming.sort((a, b) => a.date.localeCompare(b.date));

        return `<div class="ip-extra-card" style="--pc:${person.color}">
            <div class="ip-extra-header">
                <div class="ip-extra-title">Pagas Extraordinarias · ${esc(person.name)}</div>
                <button class="ip-add-btn" data-action="edit-extra-config" data-person="${pid}">⚙️ Configurar</button>
            </div>
            <div class="ip-extra-grid" style="grid-template-columns: 1fr;">
                <div class="ip-extra-stat">
                    <div class="ip-kpi-label">Paga Base (Normal)</div>
                    <div class="ip-kpi-value">${fmtEur(nominaBase)}</div>
                </div>
            </div>
            <div class="ip-ded-head" style="margin-top:12px; border-top:1px dashed var(--border); padding-top:10px">
                <strong>Próximas Pagas Extraordinarias</strong>
            </div>
            <div class="ip-upcoming-list">
                ${upcoming.map(u => `
                    <div class="ip-upcoming-row">
                        <span class="ip-upcoming-date">${u.date}</span>
                        <span class="ip-upcoming-label">${u.icon} ${esc(u.label)}</span>
                        <strong class="ip-upcoming-amt">${fmtEur(u.amount)}</strong>
                    </div>
                `).join('') || '<div class="ip-empty">Sin pagas extra previstas</div>'}
            </div>
            <div class="ip-ded-head" style="margin-top:12px; border-top:1px dashed var(--border); padding-top:10px">
                <strong>Bonus Configurados</strong>
                <button class="ip-add-btn" data-action="add-bonus" data-person="${pid}">+ Añadir Bonus</button>
            </div>
            ${(p.bonuses || []).map(b => `
                <div class="ip-ded-line" data-action="edit-bonus" data-person="${pid}" data-id="${b.id}">
                    <div class="ip-ded-line-name">🎁 ${esc(b.name)}</div>
                    <div class="ip-ded-line-amt ip-pos">
                        +${fmtEur(b.amount - b.irpfDiscount)}<span class="ip-ded-freq"> / ${b.date}</span>
                    </div>
                </div>`).join('') || '<div class="ip-empty">Sin bonus registrados</div>'}
        </div>`;
    }

    /* ========================== TAB 2 · DISTRIBUCIÓN ========================== */
    function renderDist() {
        const eq = getEquity(ui.month);
        const rules = getSharedContributionRules(ui.month);
        const pc = getPcNeeds(ui.month);
        const aportePct = eq.totalRemaining > 0 ? round2((rules.total / eq.totalRemaining) * 100) : 0;

        /* Desglose exacto por cuentas comunes para el mes ui.month */
        const byAccountList = pc && pc.byAccount ? Object.values(pc.byAccount).filter(g => g.total > 0) : [];
        const desgloseTexto = byAccountList.length > 0
            ? byAccountList.map(g => `${esc(g.accountName)}: ${fmtEur(g.total)}`).join(' · ')
            : 'Sin asignación por cuentas en este mes';

        return `
        <div class="ip-period-bar">
            <button class="ip-nav-btn" data-action="prev-month">‹</button>
            <div class="ip-period-label">${monthLabel(ui.month)}</div>
            <button class="ip-nav-btn" data-action="next-month">›</button>
        </div>

        <div class="ip-kpis-row">
            <div class="ip-kpi ip-kpi-main" style="--pc:var(--primary); display: flex; align-items: center; justify-content: space-between; text-align: left;">
                <div>
                    <div class="ip-kpi-label">Aporte Común (${monthLabel(ui.month)})</div>
                    <div class="ip-kpi-value">${fmtEur(rules.total)}</div>
                    <div class="ip-kpi-sub">${fmtPct(aportePct)} del remanente</div>
                </div>
                <div style="text-align: right; border-left: 1px dashed var(--border); padding-left: 16px; margin-left: 16px;">
                    <div style="font-size:10px; text-transform:uppercase; color:var(--text-muted); font-weight:800; margin-bottom:4px;">Reparto por Cuentas Comunes</div>
                    <div style="font-size:12px; color:var(--primary); font-weight:700;">
                        ${desgloseTexto}
                    </div>
                </div>
            </div>
            <div class="ip-kpi ip-kpi-main" style="--pc:var(--success)">
                <div class="ip-kpi-label">Remanente Total</div>
                <div class="ip-kpi-value">${fmtEur(eq.totalRemaining)}</div>
                <div class="ip-kpi-sub">Ingresos − Gastos Ind.</div>
            </div>
        </div>

        ${renderControlTable()}

        <div class="ip-duo">${people().map(renderDistPerson).join('')}</div>
        `;
    }

    function renderControlTable() {
        const ids = people();
        const ctrl = state.monthlyControl[ui.month] || { theoretical: {}, real: {}, confirmed: {}, transferred: {} };
        return `<div class="ip-control-card">
            <div class="ip-ded-head">
                <strong>Control del Mes · ${monthLabel(ui.month)}</strong>
                <span style="font-size:11px;color:var(--text-muted);font-weight:500;">Pulsa ✔ al cobrar para traspasar a cuentas comunes y wallets</span>
            </div>
            <div class="ip-control-grid-2">
                ${ids.map(pid => {
                    const person = getPerson(pid);
                    const theo = ctrl.theoretical && ctrl.theoretical[pid] != null ? ctrl.theoretical[pid] : theoreticalMonthly(pid, ui.month);
                    const realVal = ctrl.real && ctrl.real[pid] != null ? ctrl.real[pid] : null;
                    const confirmed = !!(ctrl.confirmed && ctrl.confirmed[pid]);
                    const transferred = ctrl.transferred && ctrl.transferred[pid];
                    const tickTitle = confirmed
                        ? `Cobro confirmado (${transferred ? 'Traspasado: ' + fmtEur(transferred.amount) : 'Traspasado'})`
                        : 'Confirmar cobro y traspasar aporte común a cuentas y wallets';
                    return `<div class="ip-control-row" style="--pc:${person.color}">
                        <div class="ip-control-name">
                            <span class="ip-avatar sm" style="background:${person.color}">${esc(person.initial || '?')}</span>
                            ${esc(person.name)}
                        </div>
                        <div class="ip-control-theo">
                            <div class="ip-kpi-label">Teórica</div>
                            <strong>${fmtEur(theo)}</strong>
                        </div>
                        <button class="ip-tick-btn ${confirmed ? 'done' : ''}" data-action="tick-month" data-person="${pid}" title="${esc(tickTitle)}">✔</button>
                        <div class="ip-control-real" data-action="edit-number" data-field="monthlyReal" data-person="${pid}" data-label="Cobro Real (${esc(person.name)})" data-value="${realVal != null ? realVal : theo}">
                            <div class="ip-kpi-label">Real</div>
                            <span class="ip-numeric-value">${realVal != null ? fmtEur(realVal) : '—'}</span>
                        </div>
                    </div>`;
                }).join('')}
            </div>
        </div>`;
    }

    function renderDistPerson(pid) {
        const person = getPerson(pid);
        const color = person.color || '#2563eb';
        const income = monthlyIncome(pid, ui.month);
        const expenses = individualExpensesTotal(pid, ui.month);
        const netAfterExpenses = round2(income - expenses);
        const a = getDistributionAmounts(pid, ui.month);

        const expList = getIndividualExpenses(pid, ui.month).map(e => `
            <div class="ip-exp-row" data-action="edit-exp" data-person="${pid}" data-id="${e.id}">
                <span>${esc(e.name) || 'Gasto'}</span>
                <span class="ip-exp-amt">${fmtEur(normalizeMonthly(e.amount, e.frequency))}</span>
                <span class="ip-ded-del">✏️</span>
            </div>`).join('');

        const splitsHtml = a.accountSplits.length > 0
            ? `<div style="margin-top:6px;font-size:11px;color:var(--text-muted);display:flex;flex-wrap:wrap;gap:6px;">
                ${a.accountSplits.map(s => `<span style="background:var(--bg);border:1px solid var(--border);padding:2px 7px;border-radius:999px;">🏦 ${esc(s.accountName)}: <b style="color:var(--text)">${fmtEur(s.amount)}</b></span>`).join('')}
               </div>`
            : '';

        return `<section class="ip-person" style="--pc:${color}">
            <header class="ip-person-head">
                <span class="ip-avatar" style="background:${color}">${esc(person.initial || '?')}</span>
                <span class="ip-person-name">${esc(person.name)}</span>
                <span class="ip-equity-badge">${fmtPct(a.share)} equidad</span>
            </header>
            <div class="ip-person-body">
                <div class="ip-pay-row-double">
                    <div class="ip-pay-box">
                        <div class="ip-kpi-label">Ingreso Real</div>
                        <div class="ip-kpi-value">${fmtEur(income)}</div>
                    </div>
                    <div class="ip-pay-box ip-pay-box-minus">
                        <div class="ip-kpi-label">Restando Gastos Ind.</div>
                        <div class="ip-kpi-value">${fmtEur(netAfterExpenses)}</div>
                    </div>
                </div>
                <div class="ip-dist-blocks">
                    <div class="ip-dist-block">
                        <div class="ip-dist-top">
                            <span class="ip-dist-pct">${fmtPct(a.sharedPct)}</span>
                            <span class="ip-dist-name">Gastos Compartidos</span>
                            <span class="ip-dist-amt">${fmtEur(a.shared)}</span>
                        </div>
                        <div class="ip-bar"><div style="width:${Math.min(100, a.sharedPct)}%;background:var(--primary)"></div></div>
                        ${splitsHtml}
                    </div>
                    <div class="ip-dist-block">
                        <div class="ip-dist-top">
                            <button class="ip-pct-btn" data-action="edit-number" data-field="savingsPct" data-person="${pid}" data-label="% Ahorro Personal" data-value="${a.savingsPct}" data-suffix="%">${fmtPct(a.savingsPct)}</button>
                            <span class="ip-dist-name">Ahorro Personal</span>
                            <span class="ip-dist-amt">${fmtEur(a.savings)}</span>
                        </div>
                        <div class="ip-bar"><div style="width:${Math.min(100, a.savingsPct)}%;background:var(--success)"></div></div>
                    </div>
                    <div class="ip-dist-block ${a.free < 0 ? 'ip-dist-warn' : ''}">
                        <div class="ip-dist-top">
                            <span class="ip-dist-pct">${fmtPct(a.freePct)}</span>
                            <span class="ip-dist-name">Dinero Libre</span>
                            <span class="ip-dist-amt">${fmtEur(a.free)}</span>
                        </div>
                        <div class="ip-bar"><div style="width:${Math.max(0, Math.min(100, a.freePct))}%;background:${a.free < 0 ? 'var(--danger)' : 'var(--warning)'}"></div></div>
                    </div>
                </div>
                <div class="ip-exp-section">
                    <div class="ip-ded-head">
                        <strong>Gastos Individuales</strong>
                        <button class="ip-add-btn" data-action="add-exp" data-person="${pid}">+ Añadir</button>
                    </div>
                    ${expList || '<div class="ip-empty">Sin gastos</div>'}
                </div>
            </div>
        </section>`;
    }

    /* ========================== TAB 3 · EXTRAS ========================== */
    function renderExtras() {
        const ex = getExtraDistribution();
        const ids = people();

        const monthExtras = ids.map(pid => ({ pid, items: getMonthExtras(pid, ui.month) }));
        const hasAnyExtraThisMonth = monthExtras.some(me => me.items.length > 0);

        return `
        <div class="ip-period-bar">
            <button class="ip-nav-btn" data-action="prev-month">‹</button>
            <div class="ip-period-label">${monthLabel(ui.month)}</div>
            <button class="ip-nav-btn" data-action="next-month">›</button>
        </div>

        <div class="ip-card">
            <div class="ip-ded-head"><strong>Reparto Global de Extras</strong></div>
            <div class="ip-extra-dist">
                <div class="ip-extra-item"><span>% Ahorro</span><button class="ip-pct-btn" data-action="edit-number" data-field="extraSavings" data-value="${ex.savings}" data-suffix="%">${fmtPct(ex.savings)}</button></div>
                <div class="ip-extra-item"><span>% Viajes</span><button class="ip-pct-btn" data-action="edit-number" data-field="extraTrips" data-value="${ex.trips}" data-suffix="%">${fmtPct(ex.trips)}</button></div>
                <div class="ip-extra-item"><span>% Personal</span><div class="ip-pct-static">${fmtPct(ex.personal)}</div></div>
            </div>
        </div>

        ${hasAnyExtraThisMonth ? `
        <div class="ip-card">
            <div class="ip-ded-head"><strong>Confirmación de Cobros</strong></div>
            <div class="ip-control-grid-2">
                ${monthExtras.map(({ pid, items }) => {
                    const person = getPerson(pid);
                    const realItems = state.extraPayments[ui.month]?.[pid]?.realItems || {};
                    const totalEfectivo = items.reduce((sumAcc, e) => {
                        const val = realItems[e.id] != null ? num(realItems[e.id], 0) : e.amount;
                        return sumAcc + val;
                    }, 0);
                    const s = round2(totalEfectivo * ex.savings / 100);
                    const t = round2(totalEfectivo * ex.trips / 100);
                    const p = round2(totalEfectivo * ex.personal / 100);

                    const rows = items.filter(e => e.type !== 'equiparacion').map(e => {
                        const ov = realItems[e.id];
                        return `<div class="ip-confirm-row">
                            <div class="ip-confirm-label">${esc(e.label)}</div>
                            <div class="ip-confirm-theo">${fmtEur(e.amount)}</div>
                            <button class="ip-tick-btn sm ${ov != null ? 'done' : ''}" data-action="tick-extra-item" data-person="${pid}" data-item="${e.id}" data-theo="${e.amount}" title="Confirmar cobro y abonar parte común (Ahorro y Viajes)">✔</button>
                            <div class="ip-confirm-real" data-action="edit-extra-item-real" data-person="${pid}" data-item="${e.id}" data-real="${ov != null ? ov : ''}">
                                ${ov != null ? fmtEur(ov) : '—'}
                            </div>
                        </div>`;
                    }).join('') || '<div style="font-size:11px;color:var(--text-muted)">Sin cobros extra</div>';

                    return `<div class="ip-control-row" style="--pc:${person.color}; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start;">
                        <div>
                            <div class="ip-control-name" style="margin-bottom:8px">
                                <span class="ip-avatar sm" style="background:${person.color}">${esc(person.initial || '?')}</span>
                                ${esc(person.name)}
                            </div>
                            ${rows}
                        </div>
                        <div style="text-align:right; border-left:1px dashed var(--border); padding-left:12px">
                            <div class="ip-mini-bars">
                                <div class="ip-mini-bar"><span>Ahorro</span><div style="width:${ex.savings}%;background:var(--success)"></div><b>${fmtEur(s)}</b></div>
                                <div class="ip-mini-bar"><span>Viajes</span><div style="width:${ex.trips}%;background:var(--info)"></div><b>${fmtEur(t)}</b></div>
                                <div class="ip-mini-bar"><span>Personal</span><div style="width:${ex.personal}%;background:var(--warning)"></div><b>${fmtEur(p)}</b></div>
                            </div>
                        </div>
                    </div>`;
                }).join('')}
            </div>
        </div>` : `<div class="ip-card"><div class="ip-empty">No hay pagas extras ni bonus en ${monthLabel(ui.month)}</div></div>`}

        <div class="ip-card">
            <div class="ip-ded-head">
                <strong>Proyección Anual</strong>
                ${(ui.showExtraExpanded || ui.expCol !== 'extra') ? `<button class="ip-btn ghost" data-action="reset-col">← Volver a vista general</button>` : ''}
            </div>
            ${renderTable(ids, ex)}
        </div>

        <div class="ip-card">
            <div class="ip-ded-head" style="flex-wrap: wrap;">
                <strong style="flex: none;">Histórico</strong>
                <div class="ip-hist-filters" style="margin-left: auto; display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
                    <select class="ip-select-sm" data-action="hist-year">
                        <option value="all" ${ui.histFilterYear === 'all' ? 'selected' : ''}>Todos los años</option>
                        ${getHistoryYears().map(y => `<option value="${y}" ${ui.histFilterYear == y ? 'selected' : ''}>${y}</option>`).join('')}
                    </select>
                    <div class="ip-hist-chips" style="display: flex; gap: 4px;">
                        <button class="ip-fchip ${ui.histFilterPerson === 'both' ? 'sel' : ''}" data-action="set-hist-person" data-val="both">Ambos</button>
                        ${ids.map(id => `<button class="ip-fchip ${ui.histFilterPerson === id ? 'sel' : ''}" data-action="set-hist-person" data-val="${id}">${esc(getPerson(id).name)}</button>`).join('')}
                    </div>
                </div>
            </div>
            ${renderChart()}
        </div>`;
    }

    function renderTable(ids, ex) {
        const isExpanded = ui.expCol !== 'extra';
        const isExtraExpanded = ui.showExtraExpanded;

        let expName = '';
        if (isExpanded) expName = { savings: 'Ahorro', trips: 'Viajes', personal: 'Personal' }[ui.expCol];
        if (isExtraExpanded) expName = 'Paga Extra';

        const now = new Date();
        const monthsData = [];
        for (let i = 0; i < 12; i++) {
            const mk = addMonths(monthKey(now), i);
            const rowData = { month: mk, theoretical: {}, real: {}, savings: {}, trips: {}, personal: {}, breakdown: {} };
            let hasAny = false;

            ids.forEach(pid => {
                const items = getMonthExtras(pid, mk);
                if (items.length) hasAny = true;

                const overrides = state.extraPayments[mk]?.[pid] || {};
                const realItems = overrides.realItems || {};
                const totalTeorico = items.reduce((s, e) => s + e.amount, 0);
                const hasAnyReal = items.some(e => realItems[e.id] != null);
                const totalFinal = items.reduce((s, e) => s + (realItems[e.id] != null ? num(realItems[e.id], 0) : e.amount), 0);
                const realVal = hasAnyReal ? round2(totalFinal) : (overrides.realTotal != null ? overrides.realTotal : null);
                const valFinal = realVal != null ? realVal : totalTeorico;

                rowData.theoretical[pid] = totalTeorico;
                rowData.real[pid] = realVal;
                rowData.savings[pid] = round2(valFinal * ex.savings / 100);
                rowData.trips[pid] = round2(valFinal * ex.trips / 100);
                rowData.personal[pid] = round2(valFinal * ex.personal / 100);
                rowData.breakdown[pid] = items.map(e => Object.assign({}, e, {
                    effectiveAmount: realItems[e.id] != null ? num(realItems[e.id], 0) : e.amount
                }));
            });
            if (hasAny) monthsData.push(rowData);
        }

        const sum = (f, id) => monthsData.reduce((s, r) => s + (r[f][id] || 0), 0);
        const sumAll = f => ids.reduce((s, id) => s + sum(f, id), 0);

        let headHtml = '';
        if (!isExpanded && !isExtraExpanded) {
            headHtml = `
            <tr>
                <th rowspan="2" style="text-align:left;padding-left:12px">Mes</th>
                <th rowspan="2" class="ip-th-clickable" data-action="expand-extra-col">Paga Extra ↕</th>
                <th rowspan="2" class="ip-th-clickable" data-action="expand-col" data-col="savings">Ahorro ↕</th>
                <th rowspan="2" class="ip-th-clickable" data-action="expand-col" data-col="trips">Viajes ↕</th>
                <th rowspan="2" class="ip-th-clickable" data-action="expand-col" data-col="personal">Personal ↕</th>
            </tr>`;
        } else {
            headHtml = `
            <tr>
                <th style="text-align:left;padding-left:12px">Mes</th>
                <th>${esc(getPerson(ids[0]).name)}</th>
                <th>${esc(getPerson(ids[1]).name)}</th>
                <th class="ip-td-total">Total ${expName}</th>
            </tr>`;
        }

        return `<div class="ip-table-scroll">
            <table class="ip-proj-table">
                <thead>${headHtml}</thead>
                <tbody>
                    ${monthsData.map(row => {
                        const isExpandedRow = ui.expandedRows.has(row.month);
                        const hasMultiple = ids.some(id => (row.breakdown[id] || []).length > 1);

                        let html = `<tr class="${isExpandedRow ? 'ip-row-expanded' : ''}">
                            <td class="ip-td-month">
                                ${monthLabel(row.month)}
                                ${hasMultiple ? `<button class="ip-expand-row" data-action="toggle-row" data-month="${row.month}">${isExpandedRow ? '▲' : '▼'}</button>` : ''}
                            </td>`;

                        if (!isExpanded && !isExtraExpanded) {
                            html += `
                                <td class="ip-td-total">${fmtEur(ids.reduce((s, id) => s + (row.real[id] != null ? row.real[id] : row.theoretical[id]), 0))}</td>
                                <td>${fmtEur(ids.reduce((s, id) => s + row.savings[id], 0))}</td>
                                <td>${fmtEur(ids.reduce((s, id) => s + row.trips[id], 0))}</td>
                                <td>${fmtEur(ids.reduce((s, id) => s + row.personal[id], 0))}</td>
                            `;
                        } else {
                            let colKey = isExtraExpanded ? 'extra' : ui.expCol;
                            ids.forEach(id => {
                                let val = 0;
                                if (colKey === 'extra') val = row.real[id] != null ? row.real[id] : row.theoretical[id];
                                else val = row[colKey][id];
                                html += `<td>${fmtEur(val)}</td>`;
                            });

                            let totalVal = 0;
                            if (colKey === 'extra') totalVal = ids.reduce((s, id) => s + (row.real[id] != null ? row.real[id] : row.theoretical[id]), 0);
                            else totalVal = ids.reduce((s, id) => s + row[colKey][id], 0);

                            html += `<td class="ip-td-total">${fmtEur(totalVal)}</td>`;
                        }

                        html += `</tr>`;

                        if (isExpandedRow) {
                            const labels = new Set();
                            ids.forEach(id => {
                                (row.breakdown[id] || []).forEach(b => labels.add(b.label));
                            });

                            labels.forEach(label => {
                                html += `<tr class="ip-row-sub">
                                    <td style="text-align:right; color:var(--text-secondary); font-style:italic;">${esc(label)}</td>`;

                                if (!isExpanded && !isExtraExpanded) {
                                    let totalVal = 0;
                                    ids.forEach(id => {
                                        const b = (row.breakdown[id] || []).find(x => x.label === label);
                                        if (b) {
                                            totalVal += b.effectiveAmount != null ? b.effectiveAmount : b.amount;
                                        }
                                    });
                                    html += `
                                        <td>${fmtEur(totalVal)}</td>
                                        <td>${fmtEur(totalVal * ex.savings / 100)}</td>
                                        <td>${fmtEur(totalVal * ex.trips / 100)}</td>
                                        <td>${fmtEur(totalVal * ex.personal / 100)}</td>
                                    `;
                                } else {
                                    let totalVal = 0;
                                    let colKey = isExtraExpanded ? 'extra' : ui.expCol;

                                    ids.forEach(id => {
                                        const b = (row.breakdown[id] || []).find(x => x.label === label);
                                        let val = 0;
                                        if (b) {
                                            const rawVal = b.effectiveAmount != null ? b.effectiveAmount : b.amount;
                                            if (colKey === 'extra') val = rawVal;
                                            else val = round2(rawVal * ex[colKey] / 100);
                                        }
                                        html += `<td>${val > 0 ? fmtEur(val) : '—'}</td>`;
                                        totalVal += val;
                                    });
                                    html += `<td class="ip-td-total">${fmtEur(totalVal)}</td>`;
                                }
                                html += `</tr>`;
                            });
                        }
                        return html;
                    }).join('')}
                </tbody>
                <tfoot>
                    <tr class="ip-proj-totals">
                        <td>TOTALES</td>
                        ${!isExpanded && !isExtraExpanded ? `
                        <td>${fmtEur(sumAll('real') || sumAll('theoretical'))}</td>
                        <td>${fmtEur(sumAll('savings'))}</td>
                        <td>${fmtEur(sumAll('trips'))}</td>
                        <td>${fmtEur(sumAll('personal'))}</td>
                        ` : `
                        ${ids.map(id => {
                            if (isExtraExpanded) return `<td>${fmtEur(sum('real', id) || sum('theoretical', id))}</td>`;
                            return `<td>${fmtEur(sum(ui.expCol, id))}</td>`;
                        }).join('')}
                        <td>${fmtEur(isExtraExpanded ? (sumAll('real') || sumAll('theoretical')) : sumAll(ui.expCol))}</td>
                        `}
                    </tr>
                </tfoot>
            </table>
        </div>`;
    }

    function renderChart() {
        const hist = generateHistoryData();
        const ids = ui.histFilterPerson === 'both' ? people() : [ui.histFilterPerson];
        const targetYear = ui.histFilterYear;

        const chartData = hist[people()[0]].map((_, i) => {
            const mk = hist[people()[0]][i].mk;
            if (targetYear !== 'all' && !mk.startsWith(targetYear)) return null;

            const row = { mk, savings: 0, trips: 0, personal: 0, monthly: 0, totalExtra: 0, eq: 0, ex: 0, bo: 0 };
            ids.forEach(pid => {
                row.savings += hist[pid][i].savings;
                row.trips += hist[pid][i].trips;
                row.personal += hist[pid][i].personal;
                row.monthly += hist[pid][i].monthly;
                row.eq += hist[pid][i].equiparacion;
                row.ex += hist[pid][i].extraordinaria;
                row.bo += hist[pid][i].bonus;
            });
            row.totalExtra = row.eq + row.ex + row.bo;
            return row;
        }).filter(Boolean);

        if (!chartData.length) return '<div class="ip-empty">Sin datos para el filtro seleccionado.</div>';

        if (!ui.selectedChartMonth || !chartData.some(d => d.mk === ui.selectedChartMonth)) {
            ui.selectedChartMonth = chartData[chartData.length - 1].mk;
        }

        const selectedData = chartData.find(d => d.mk === ui.selectedChartMonth);
        const maxVal = Math.max(...chartData.map(d => Math.max(d.savings + d.trips + d.personal, d.monthly)), 100);
        const max = maxVal * 1.1;

        const w = chartData.length * 55;
        let svgPath = '';
        let svgCircles = '';

        chartData.forEach((d, i) => {
            const x = i * 55 + 20;
            const y = 200 - (d.monthly / max) * 200;
            if (i === 0) svgPath += `M ${x} ${y} `;
            else svgPath += `L ${x} ${y} `;
            svgCircles += `<circle cx="${x}" cy="${y}" r="3" fill="var(--bg-card)" stroke="var(--text-muted)" stroke-width="2"/>`;
        });

        setTimeout(() => {
            const container = document.querySelector('.ip-chart-scroll');
            if (container) container.scrollLeft = container.scrollWidth;
        }, 100);

        return `<div class="ip-chart-layout">
            <div class="ip-chart-main">
                <div class="ip-chart-scroll">
                    <div class="ip-chart-container" style="min-width: ${w + 100}px;">
                        <div class="ip-chart-y-axis">
                            <span>${fmtEur(max)}</span>
                            <span>${fmtEur(max / 2)}</span>
                            <span>0</span>
                        </div>
                        <div class="ip-chart-area">
                            <svg class="ip-chart-line-svg" height="200" width="${w}" style="position:absolute; bottom:0; left:0; pointer-events:none; z-index:1;">
                                <path d="${svgPath}" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-dasharray="4 4" />
                                ${svgCircles}
                            </svg>
                            ${chartData.map(d => {
                                const hS = (d.savings / max) * 100;
                                const hT = (d.trips / max) * 100;
                                const hP = (d.personal / max) * 100;
                                const isSelected = d.mk === ui.selectedChartMonth;
                                return `<div class="ip-chart-col ${isSelected ? 'selected' : ''}" data-action="select-chart-month" data-month="${d.mk}">
                                    <div class="ip-chart-bars">
                                        <div class="ip-chart-bar" style="height:${hS}%;background:var(--success)"></div>
                                        <div class="ip-chart-bar" style="height:${hT}%;background:var(--info)"></div>
                                        <div class="ip-chart-bar" style="height:${hP}%;background:var(--warning)"></div>
                                    </div>
                                    <div class="ip-chart-label">${monthLabel(d.mk, true)}</div>
                                </div>`;
                            }).join('')}
                        </div>
                    </div>
                </div>
                <div class="ip-chart-legend">
                    <span><i style="background:var(--success)"></i> Ahorro</span>
                    <span><i style="background:var(--info)"></i> Viajes</span>
                    <span><i style="background:var(--warning)"></i> Personal</span>
                    <span><i style="background:var(--text-muted);height:2px;width:12px;border-radius:0;border-top:2px dashed var(--text-muted)"></i> Nómina mensual</span>
                </div>
            </div>
            <div class="ip-chart-panel">
                <div class="ip-ded-head" style="margin-bottom:12px; font-size:14px; font-weight:800; color:var(--primary);">
                    ${monthLabel(ui.selectedChartMonth)}
                </div>
                <div class="ip-panel-row"><span>Nómina mensual</span><b>${fmtEur(selectedData.monthly)}</b></div>
                <div class="ip-panel-row" style="margin-top:8px; border-top:1px dashed var(--border); padding-top:8px;">
                    <span>Total Paga Extra</span><b>${fmtEur(selectedData.totalExtra)}</b>
                </div>
                <div class="ip-panel-sub">
                    <div><span>Equiparación:</span><b>${fmtEur(selectedData.eq)}</b></div>
                    <div><span>Extraordinaria:</span><b>${fmtEur(selectedData.ex)}</b></div>
                    <div><span>Bonus:</span><b>${fmtEur(selectedData.bo)}</b></div>
                </div>
                <div class="ip-panel-row" style="margin-top:8px; border-top:1px dashed var(--border); padding-top:8px;">
                    <span>Ahorro</span><b style="color:var(--success)">${fmtEur(selectedData.savings)}</b>
                </div>
                <div class="ip-panel-row">
                    <span>Viajes</span><b style="color:var(--info)">${fmtEur(selectedData.trips)}</b>
                </div>
                <div class="ip-panel-row">
                    <span>Personal</span><b style="color:var(--warning)">${fmtEur(selectedData.personal)}</b>
                </div>
            </div>
        </div>`;
    }

    /* ========================== TAB 4 · SIMULADOR ========================== */
    function renderSim() {
        return `<div class="ip-duo">${people().map(renderSimPerson).join('')}</div>`;
    }

    function renderSimPerson(pid) {
        const person = getPerson(pid);
        const drafts = (state.drafts || []).filter(d => d.personId === pid);

        return `<section class="ip-person" style="--pc:${person.color}">
            <header class="ip-person-head">
                <span class="ip-avatar" style="background:${person.color}">${esc(person.initial || '?')}</span>
                <span class="ip-person-name">${esc(person.name)}</span>
                <button class="ip-add-btn" data-action="new-draft" data-person="${pid}">+ Nuevo escenario</button>
            </header>
            <div class="ip-person-body">
                ${drafts.map(d => {
                    const pv = previewDraft(d);
                    const curNet = previewDraft({ personId: pid, profile: {} }).netPerPay;
                    const maxNet = Math.max(pv.netPerPay, curNet, 1);
                    return `<div class="ip-draft ${d.applied ? 'applied' : ''}">
                        <div class="ip-draft-head">
                            <strong>${esc(d.label)}</strong>
                            ${d.applied ? '<span class="ip-badge ok">Aplicado</span>' : '<span class="ip-badge pending">Simulación</span>'}
                        </div>
                        <div class="ip-sim-hero">
                            <div class="ip-sim-col">
                                <div class="ip-kpi-label">Sueldo Neto (${pv.profile.paysPerYear} pagas)</div>
                                <div class="ip-kpi-value">${fmtEur(pv.netPerPay)}</div>
                            </div>
                            <div class="ip-sim-col">
                                <div class="ip-kpi-label">Normalizado (${pv.refPays} pagas)</div>
                                <div class="ip-kpi-value" style="color:var(--primary)">${fmtEur(pv.normalizedMonthly)}</div>
                            </div>
                        </div>
                        <div class="ip-sim-comparison">
                            <div class="ip-sim-bar-wrap">
                                <div class="ip-sim-bar-label">Actual: ${fmtEur(curNet)}</div>
                                <div class="ip-bar-h"><div style="width:${(curNet / maxNet) * 100}%;background:var(--text-muted)"></div></div>
                            </div>
                            <div class="ip-sim-bar-wrap">
                                <div class="ip-sim-bar-label" style="color:var(--primary)">Simulado: ${fmtEur(pv.netPerPay)}</div>
                                <div class="ip-bar-h"><div style="width:${(pv.netPerPay / maxNet) * 100}%;background:var(--primary)"></div></div>
                            </div>
                        </div>
                        <div class="ip-sim-breakdown">
                            <div class="ip-sim-data"><span>Inicio:</span> <b>${esc(d.startDate)}</b></div>
                            <div class="ip-sim-data"><span>SS:</span> <b>${fmtEur(pv.bd.ssPerPay)}</b></div>
                            <div class="ip-sim-data"><span>IRPF:</span> <b>${fmtPct(pv.bd.irpfEffPct)}</b></div>
                            <div class="ip-sim-data"><span>Paga Extra:</span> <b>${fmtEur(pv.bd.netPerExtra)}</b></div>
                        </div>
                        ${pv.proration.days != null ? `
                        <div class="ip-sim-proration">
                            <b>Primer mes:</b> ${pv.proration.days}/${pv.proration.totalDays} días → <b>${fmtEur(pv.firstMonth)}</b>
                        </div>` : ''}
                        <div class="ip-draft-actions">
                            <button class="ip-btn ghost" data-action="edit-draft" data-id="${d.id}">✏️ Editar</button>
                            <button class="ip-btn danger" data-action="del-draft" data-id="${d.id}">🗑️ Borrar</button>
                            ${d.applied
                                ? `<button class="ip-btn warn" data-action="revert-draft" data-id="${d.id}">↩ Revertir</button>`
                                : `<button class="ip-btn success" data-action="apply-draft" data-id="${d.id}">▶ Aplicar</button>`}
                        </div>
                    </div>`;
                }).join('') || '<div class="ip-empty">Crea un escenario para simular un cambio laboral.</div>'}
            </div>
        </section>`;
    }

    function previewDraft(d) {
        const profile = Object.assign({}, state.profiles[d.personId] || defaultProfile(), d.profile || {});
        const bd = computeSalary(profile);
        const pr = firstMonthProration(d.startDate || todayISO());
        return {
            netPerPay: bd.netPerPay,
            normalizedMonthly: bd.normalizedMonthly,
            refPays: bd.refPays,
            bd,
            proration: pr,
            firstMonth: round2(bd.netPerPay * pr.factor),
            profile
        };
    }
    function firstMonthProration(startDate) {
        const d = new Date(String(startDate) + 'T00:00:00');
        if (isNaN(d.getTime())) return { days: null, totalDays: null, factor: 1 };
        const totalDays = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        const days = Math.max(1, totalDays - d.getDate() + 1);
        return { days, totalDays, factor: div0(days, totalDays) };
    }

    /* ========================== MODALES ========================== */
    let modalRoot = null;
    function closeModal() { if (modalRoot) { modalRoot.remove(); modalRoot = null; } }

    function openConfirmModal(message, onConfirm) {
        if (window.App && typeof App.showConfirm === 'function') {
            App.showConfirm('Confirmar acción', message, onConfirm);
            return;
        }
        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header"><h3 class="ip-modal-title">Confirmar acción</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body"><p style="margin:0;font-size:13.5px;color:var(--text-secondary);">${esc(message)}</p></div>
            <div class="ip-modal-footer">
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="ok-confirm">Confirmar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);
        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot || e.target.closest('[data-action="close-modal"]')) closeModal();
            if (e.target.closest('[data-action="ok-confirm"]')) {
                closeModal();
                if (typeof onConfirm === 'function') onConfirm();
            }
        });
    }

    function openNumberModal(opts) {
        closeModal();
        let done = false;
        const commit = () => {
            if (done) return; done = true;
            const input = modalRoot && modalRoot.querySelector('#ipNumInput');
            if (input && opts.onSave) opts.onSave(num(input.value, 0));
            closeModal();
        };
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header"><h3 class="ip-modal-title">✏️ ${esc(opts.label || 'Editar')}</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group">
                    <label class="ip-input-label">Valor${opts.suffix === '%' ? ' (%)' : ''}</label>
                    <input class="ip-input" id="ipNumInput" type="number" step="${opts.step || '0.01'}" value="${num(opts.value, 0)}">
                </div>
                ${opts.hint ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:6px;">${esc(opts.hint)}</div>` : ''}
            </div>
            <div class="ip-modal-footer">
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="confirm-number">Confirmar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);
        const input = modalRoot.querySelector('#ipNumInput');
        setTimeout(() => { input.focus(); input.select(); }, 50);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') closeModal(); });
        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot) return closeModal();
            if (e.target.closest('[data-action="close-modal"]')) return closeModal();
            if (e.target.closest('[data-action="confirm-number"]')) return commit();
        });
    }

    function openExpenseModal(pid, expId) {
        ensurePersonState(pid);
        const existing = expId ? getIndividualExpenses(pid, ui.month).find(x => x.id === expId) : null;
        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header"><h3 class="ip-modal-title">${existing ? 'Editar' : 'Nuevo'} Gasto (${monthLabel(ui.month)})</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group"><label class="ip-input-label">Concepto</label><input class="ip-input" id="eName" value="${existing ? esc(existing.name) : ''}"></div>
                <div class="ip-input-group"><label class="ip-input-label">Importe (€)</label><input class="ip-input" id="eAmount" type="number" step="0.01" value="${existing ? existing.amount : ''}"></div>
                <div class="ip-input-group"><label class="ip-input-label">Frecuencia</label>
                    <select class="ip-input" id="eFreq"><option value="monthly" ${existing && existing.frequency === 'monthly' ? 'selected' : ''}>Mensual</option><option value="annual" ${existing && existing.frequency === 'annual' ? 'selected' : ''}>Anual</option></select></div>
            </div>
            <div class="ip-modal-footer">
                ${existing ? `<button class="btn btn-secondary" style="margin-right:auto; color:var(--danger)" data-action="del-exp-modal">🗑️ Eliminar</button>` : ''}
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="save-exp" data-id="${existing ? existing.id : ''}" data-person="${pid}">Guardar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);
        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot || e.target.closest('[data-action="close-modal"]')) closeModal();
            if (e.target.closest('[data-action="del-exp-modal"]')) {
                const list = ensureMonthExpensesList(pid, ui.month);
                state.individualExpenses[ui.month][pid] = list.filter(x => x.id !== expId);
                closeModal();
                notify({ reason: 'expense-deleted', month: ui.month });
                render();
            }
            if (e.target.closest('[data-action="save-exp"]')) {
                const exp = existing ? Object.assign({}, existing) : { id: null, active: true };
                exp.name = modalRoot.querySelector('#eName').value.trim() || 'Gasto';
                exp.amount = Math.max(0, num(modalRoot.querySelector('#eAmount').value));
                exp.frequency = modalRoot.querySelector('#eFreq').value;
                saveIndividualExpense(pid, exp); closeModal(); render();
            }
        });
    }

    function saveIndividualExpense(pid, exp) {
        const list = ensureMonthExpensesList(pid, ui.month);
        if (exp.id) {
            const idx = list.findIndex(x => x.id === exp.id);
            if (idx !== -1) list[idx] = exp;
            else list.push(exp);
        } else {
            exp.id = uid('exp');
            list.push(exp);
        }
        notify({ reason: 'expense-saved', month: ui.month });
    }

    function openDeductionModal(pid, dedId) {
        ensurePersonState(pid);
        const p = state.profiles[pid];
        const existing = dedId ? (p.deductions || []).find(d => d.id === dedId) : null;
        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header"><h3 class="ip-modal-title">${existing ? 'Editar' : 'Nueva'} Deducción</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group"><label class="ip-input-label">Concepto</label><input class="ip-input" id="dName" value="${existing ? esc(existing.name) : ''}"></div>
                <div class="ip-input-group"><label class="ip-input-label">Importe (€)</label><input class="ip-input" id="dAmount" type="number" step="0.01" value="${existing ? existing.amount : ''}"></div>
                <div class="ip-input-group"><label class="ip-input-label">Tipo</label>
                    <select class="ip-input" id="dKind"><option value="deduction" ${existing && existing.kind === 'deduction' ? 'selected' : ''}>Deducción</option><option value="complement" ${existing && existing.kind === 'complement' ? 'selected' : ''}>Complemento</option></select></div>
                <div class="ip-input-group"><label class="ip-input-label">Frecuencia</label>
                    <select class="ip-input" id="dFreq"><option value="monthly" ${existing && existing.freq === 'monthly' ? 'selected' : ''}>Mensual</option><option value="annual" ${existing && existing.freq === 'annual' ? 'selected' : ''}>Anual</option></select></div>
            </div>
            <div class="ip-modal-footer">
                ${existing ? `<button class="btn btn-secondary" style="margin-right:auto; color:var(--danger)" data-action="del-ded-modal">🗑️ Eliminar</button>` : ''}
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="save-ded" data-id="${existing ? existing.id : ''}" data-person="${pid}">Guardar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);
        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot || e.target.closest('[data-action="close-modal"]')) closeModal();
            if (e.target.closest('[data-action="del-ded-modal"]')) {
                state.profiles[pid].deductions = (state.profiles[pid].deductions || []).filter(d => d.id !== dedId);
                closeModal(); notify({ reason: 'ded-removed' }); render();
            }
            if (e.target.closest('[data-action="save-ded"]')) {
                const name = modalRoot.querySelector('#dName').value.trim() || 'Deducción';
                const amount = Math.max(0, num(modalRoot.querySelector('#dAmount').value));
                const kind = modalRoot.querySelector('#dKind').value;
                const freq = modalRoot.querySelector('#dFreq').value;
                if (existing) { existing.name = name; existing.amount = amount; existing.kind = kind; existing.freq = freq; }
                else { p.deductions = p.deductions || []; p.deductions.push({ id: uid('ded'), name, amount, kind, freq }); }
                closeModal(); notify({ reason: 'ded-saved' }); render();
            }
        });
    }

    function openExtraConfigModal(pid) {
        ensurePickerStyles();
        ensurePersonState(pid);
        const p = state.profiles[pid];
        const pays = Math.max(12, int(p.paysPerYear, 12));
        const expectedExtras = Math.max(0, pays - 12);

        const selectedSet = new Set(
            (p.extraDates || [])
                .map(s => String(s).trim().slice(0, 2).padStart(2, '0'))
                .filter(s => /^(0[1-9]|1[0-2])$/.test(s))
        );

        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';

        const monthButtonsHtml = MONTHS.map((shortName, idx) => {
            const mm = String(idx + 1).padStart(2, '0');
            const isSel = selectedSet.has(mm);
            const isDisabled = expectedExtras === 0;
            return `<button type="button"
                class="ip-month-btn ${isSel ? 'selected' : ''} ${isDisabled ? 'disabled' : ''}"
                data-action="toggle-extra-month"
                data-month="${mm}"
                title="${MONTHS_FULL[idx]} (${mm})">
                <span class="ip-month-btn-num">${mm}</span>
                <span class="ip-month-btn-name">${shortName}</span>
            </button>`;
        }).join('');

        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header"><h3 class="ip-modal-title">Configurar Pagas Extra</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group">
                    <div class="ip-month-picker-head">
                        <label class="ip-input-label" style="margin:0;">Meses de Cobro</label>
                        <span class="ip-month-counter" id="exMonthCounter"></span>
                    </div>
                    <div class="ip-month-grid" id="exMonthGrid">${monthButtonsHtml}</div>
                    <div class="ip-month-hint" id="exMonthHint"></div>
                    <div class="ip-month-error" id="exMonthError"></div>
                </div>
                <div class="ip-input-group"><label class="ip-input-label">Día de pago habitual</label>
                    <input class="ip-input" id="exPayDay" type="number" min="1" max="31" value="${p.extraPayDay || 15}"></div>
                <div class="ip-input-group"><label class="ip-input-label">Fecha de entrada a la empresa</label>
                    <input class="ip-input" id="exJoinDate" type="date" value="${p.joinDate || '2020-01-01'}"></div>
                <div class="ip-input-group"><label class="ip-input-label">Periodo de Devengo</label>
                    <select class="ip-input" id="exAccrual"><option value="annual" ${p.accrualPeriod === 'annual' ? 'selected' : ''}>Anual</option><option value="semiannual" ${p.accrualPeriod === 'semiannual' ? 'selected' : ''}>Semestral</option></select></div>
            </div>
            <div class="ip-modal-footer">
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="save-extra-config" data-person="${pid}">Guardar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);

        const counterEl = modalRoot.querySelector('#exMonthCounter');
        const hintEl = modalRoot.querySelector('#exMonthHint');
        const errorEl = modalRoot.querySelector('#exMonthError');

        function showInlineError(msg) {
            if (!errorEl) return;
            if (!msg) {
                errorEl.textContent = '';
                errorEl.classList.remove('visible');
            } else {
                errorEl.textContent = msg;
                errorEl.classList.add('visible');
            }
        }

        function refreshMonthPickerUI() {
            const count = selectedSet.size;
            modalRoot.querySelectorAll('.ip-month-btn').forEach(btn => {
                const mm = btn.dataset.month;
                btn.classList.toggle('selected', selectedSet.has(mm));
                btn.classList.toggle('disabled', expectedExtras === 0);
            });

            if (expectedExtras === 0) {
                counterEl.className = 'ip-month-counter';
                counterEl.textContent = '0 pagas extra (12 pagas)';
                hintEl.textContent = 'Con 12 pagas anuales no hay pagas extraordinarias separadas. Si tienes pagas extra, cambia primero el Nº de Pagas a 14, 15 o 16.';
                return;
            }

            if (count === expectedExtras) {
                counterEl.className = 'ip-month-counter ok';
                counterEl.textContent = `✓ ${count} / ${expectedExtras} ${expectedExtras === 1 ? 'mes' : 'meses'}`;
            } else if (count > expectedExtras) {
                counterEl.className = 'ip-month-counter err';
                counterEl.textContent = `${count} / ${expectedExtras} (sobra ${count - expectedExtras})`;
            } else {
                counterEl.className = 'ip-month-counter warn';
                counterEl.textContent = `${count} / ${expectedExtras} ${expectedExtras === 1 ? 'mes' : 'meses'}`;
            }

            const sortedNames = Array.from(selectedSet)
                .sort()
                .map(mm => `${MONTHS_FULL[parseInt(mm, 10) - 1]} (${mm})`);

            hintEl.textContent = sortedNames.length
                ? `Nómina de ${pays} pagas (${expectedExtras} extra): ${sortedNames.join(', ')}.`
                : `Nómina de ${pays} pagas: selecciona ${expectedExtras} ${expectedExtras === 1 ? 'mes' : 'meses'} de cobro.`;
        }

        refreshMonthPickerUI();

        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot || e.target.closest('[data-action="close-modal"]')) {
                closeModal();
                return;
            }

            const monthBtn = e.target.closest('[data-action="toggle-extra-month"]');
            if (monthBtn) {
                if (expectedExtras === 0) {
                    showInlineError('Con 12 pagas no hay pagas extra. Selecciona 14, 15 o 16 pagas en la ficha de nómina.');
                    return;
                }
                const mm = monthBtn.dataset.month;
                if (selectedSet.has(mm)) {
                    selectedSet.delete(mm);
                    showInlineError('');
                } else {
                    if (selectedSet.size >= expectedExtras) {
                        showInlineError(`Para ${pays} pagas solo puedes elegir ${expectedExtras} ${expectedExtras === 1 ? 'mes' : 'meses'}. Desmarca uno antes de seleccionar otro.`);
                        return;
                    }
                    selectedSet.add(mm);
                    showInlineError('');
                }
                refreshMonthPickerUI();
                return;
            }

            if (e.target.closest('[data-action="save-extra-config"]')) {
                if (expectedExtras > 0 && selectedSet.size !== expectedExtras) {
                    showInlineError(`Debes seleccionar exactamente ${expectedExtras} ${expectedExtras === 1 ? 'mes' : 'meses'} de cobro para ${pays} pagas (actualmente tienes ${selectedSet.size}).`);
                    return;
                }
                p.extraDates = expectedExtras === 0 ? [] : Array.from(selectedSet).sort();
                p.accrualPeriod = modalRoot.querySelector('#exAccrual').value;
                p.extraPayDay = Math.max(1, Math.min(31, int(modalRoot.querySelector('#exPayDay').value, 15)));
                p.joinDate = modalRoot.querySelector('#exJoinDate').value || '2020-01-01';
                closeModal();
                notify({ reason: 'extra-config' });
                render();
            }
        });
    }

    function openBonusModal(pid, bonusId) {
        ensurePersonState(pid);
        const p = state.profiles[pid];
        const existing = bonusId ? (p.bonuses || []).find(b => b.id === bonusId) : null;
        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header"><h3 class="ip-modal-title">${existing ? 'Editar' : 'Añadir'} Bonus</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group"><label class="ip-input-label">Concepto</label><input class="ip-input" id="bName" value="${existing ? esc(existing.name) : ''}" placeholder="Ej. Bonus anual"></div>
                <div class="ip-input-group"><label class="ip-input-label">Fecha de pago aprox.</label><input class="ip-input" id="bDate" type="date" value="${existing ? existing.date : todayISO()}"></div>
                <div class="ip-input-group"><label class="ip-input-label">Importe Bruto (€)</label><input class="ip-input" id="bAmount" type="number" step="0.01" value="${existing ? existing.amount : ''}"></div>
                <div class="ip-input-group"><label class="ip-input-label">IRPF a descontar (€) <span style="font-weight:normal;font-size:10px;color:var(--text-muted)">Dejar en 0 si la empresa ya lo retiene</span></label><input class="ip-input" id="bIrpf" type="number" step="0.01" value="${existing ? existing.irpfDiscount : '0'}"></div>
            </div>
            <div class="ip-modal-footer">
                ${existing ? `<button class="btn btn-secondary" style="margin-right:auto; color:var(--danger)" data-action="del-bonus-modal">🗑️ Eliminar</button>` : ''}
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="save-bonus" data-id="${existing ? existing.id : ''}" data-person="${pid}">Guardar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);
        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot || e.target.closest('[data-action="close-modal"]')) closeModal();
            if (e.target.closest('[data-action="del-bonus-modal"]')) {
                p.bonuses = (p.bonuses || []).filter(b => b.id !== bonusId);
                closeModal(); notify({ reason: 'bonus-removed' }); render();
            }
            if (e.target.closest('[data-action="save-bonus"]')) {
                const name = modalRoot.querySelector('#bName').value.trim() || 'Bonus';
                const date = modalRoot.querySelector('#bDate').value;
                const amount = Math.max(0, num(modalRoot.querySelector('#bAmount').value));
                const irpfDiscount = Math.max(0, num(modalRoot.querySelector('#bIrpf').value));
                if (existing) { existing.name = name; existing.date = date; existing.amount = amount; existing.irpfDiscount = irpfDiscount; }
                else { p.bonuses = p.bonuses || []; p.bonuses.push({ id: uid('bon'), name, date, amount, irpfDiscount }); }
                closeModal(); notify({ reason: 'bonus-saved' }); render();
            }
        });
    }

    function openDraftModal(pid, draftId) {
        ensurePersonState(pid);
        const existing = draftId ? (state.drafts || []).find(d => d.id === draftId) : null;
        const base = existing ? Object.assign({}, state.profiles[pid] || defaultProfile(), existing.profile || {}) : (state.profiles[pid] || defaultProfile());
        const defDate = existing ? existing.startDate : (addMonths(monthKey(new Date()), 1) + '-01');
        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal ip-modal-wide">
            <div class="ip-modal-header"><h3 class="ip-modal-title">${existing ? 'Modificar' : 'Nuevo'} Escenario</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group"><label class="ip-input-label">Etiqueta</label><input class="ip-input" id="dLabel" value="${esc(existing ? existing.label : '')}" placeholder="Ej. Nuevo trabajo"></div>
                <div class="ip-input-group"><label class="ip-input-label">Fecha de inicio</label><input class="ip-input" id="dStart" type="date" value="${defDate}"></div>
                <div class="ip-fields-grid">
                    <div class="ip-input-group"><label class="ip-input-label">Bruto anual (€)</label><input class="ip-input" id="dGross" type="number" value="${num(base.grossAnnual)}" step="100"></div>
                    <div class="ip-input-group"><label class="ip-input-label">Nº pagas</label><select class="ip-input" id="dPays">${[12, 14, 15, 16].map(n => `<option value="${n}" ${int(base.paysPerYear, 12) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
                    <div class="ip-input-group"><label class="ip-input-label">SS %</label><input class="ip-input" id="dSS" type="number" value="${num(base.socialSecurityPct, 6.5)}" step="0.01"></div>
                    <div class="ip-input-group"><label class="ip-input-label">Modo IRPF</label><select class="ip-input" id="dIrpfMode"><option value="auto" ${(base.irpfMode || 'auto') === 'auto' ? 'selected' : ''}>Automático</option><option value="manual" ${base.irpfMode === 'manual' ? 'selected' : ''}>Manual (%)</option></select></div>
                    <div class="ip-input-group"><label class="ip-input-label">IRPF % (si manual)</label><input class="ip-input" id="dIrpf" type="number" value="${num(base.irpfPercent, 15)}" step="0.1"></div>
                </div>
            </div>
            <div class="ip-modal-footer">
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="save-draft" data-person="${pid}" data-id="${existing ? existing.id : ''}">💾 Guardar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);
        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot || e.target.closest('[data-action="close-modal"]')) closeModal();
            const btn = e.target.closest('[data-action="save-draft"]');
            if (btn) {
                const count = (state.drafts || []).filter(d => d.personId === pid).length;
                const label = modalRoot.querySelector('#dLabel').value.trim() || `Escenario ${count + 1}`;
                const startDate = modalRoot.querySelector('#dStart').value || defDate;
                const profile = {
                    grossAnnual: Math.max(0, num(modalRoot.querySelector('#dGross').value)),
                    paysPerYear: int(modalRoot.querySelector('#dPays').value, 12),
                    socialSecurityPct: clamp(modalRoot.querySelector('#dSS').value, 0, 100),
                    irpfMode: modalRoot.querySelector('#dIrpfMode').value || 'manual',
                    irpfPercent: clamp(modalRoot.querySelector('#dIrpf').value, 0, 100)
                };
                if (!Array.isArray(state.drafts)) state.drafts = [];
                if (existing) { existing.label = label; existing.startDate = startDate; existing.profile = profile; }
                else { state.drafts.push({ id: uid('dr'), personId: pid, label, startDate, profile, applied: false }); }
                closeModal(); notify({ reason: 'draft-saved' }); render();
            }
        });
    }

    /* ========================== CONFIRMACIÓN DE COBROS ========================== */
    function confirmMonthlySalaryAndTransfer(pid, mk, realAmount) {
        ensureState();
        mk = mk || ui.month;
        const theo = theoreticalMonthly(pid, mk);
        if (!state.monthlyControl[mk]) state.monthlyControl[mk] = { theoretical: {}, real: {}, confirmed: {}, transferred: {} };
        if (!state.monthlyControl[mk].transferred) state.monthlyControl[mk].transferred = {};

        const val = realAmount != null ? Math.max(0, round2(num(realAmount))) : (
            state.monthlyControl[mk].real[pid] != null ? state.monthlyControl[mk].real[pid] : theo
        );

        state.monthlyControl[mk].theoretical[pid] = theo;
        state.monthlyControl[mk].real[pid] = val;
        state.monthlyControl[mk].confirmed[pid] = true;

        const res = executeSharedContributionTransfer(pid, mk);
        if (res.alreadyTransferred) {
            toast(`El aporte común de ${getPerson(pid).name} ya estaba traspasado este mes`, 'info');
        } else if (res.totalTransferred > 0) {
            toast(`Traspasado ${fmtEur(res.totalTransferred)} a ${res.accountsCount} cuenta(s) común(es) y ${res.walletsCount} wallet(s)`, 'success');
        } else {
            toast(`Cobro confirmado para ${getPerson(pid).name}`, 'success');
        }
        return res;
    }

    function distributeCommonExtra(pid, mk, itemId, amount) {
        ensurePersonState(pid);
        const val = Math.max(0, round2(num(amount)));
        if (!state.extraPayments[mk]) state.extraPayments[mk] = {};
        if (!state.extraPayments[mk][pid]) state.extraPayments[mk][pid] = { realItems: {}, transferredItems: {} };
        if (!state.extraPayments[mk][pid].realItems) state.extraPayments[mk][pid].realItems = {};
        if (!state.extraPayments[mk][pid].transferredItems) state.extraPayments[mk][pid].transferredItems = {};

        state.extraPayments[mk][pid].realItems[itemId] = val;

        const items = getMonthExtras(pid, mk);
        state.extraPayments[mk][pid].realTotal = round2(
            items.reduce((sumAcc, it) => sumAcc + (state.extraPayments[mk][pid].realItems[it.id] != null ? num(state.extraPayments[mk][pid].realItems[it.id], 0) : it.amount), 0)
        );

        if (state.extraPayments[mk][pid].transferredItems[itemId]) {
            toast('Importe actualizado para esta paga extra', 'info');
            return;
        }

        const profile = state.profiles[pid] || defaultProfile();
        const day = String(profile.extraPayDay || 15).padStart(2, '0');
        const person = getPerson(pid);
        const item = items.find(x => x.id === itemId);
        const date = `${mk}-${day}`;
        const linkId = `extra-${pid}-${mk}-${itemId}`;

        if (item && val > 0) {
            const ex = getExtraDistribution();
            const savingsAmt = round2(val * ex.savings / 100);
            const tripsAmt = round2(val * ex.trips / 100);

            /* 1 · Ahorro común (directo a la cuenta de inversión/ahorro común) */
            const savingsAccId = getSavingsAccountId();
            if (savingsAmt > 0 && savingsAccId && window.App && typeof App.registerIncomeMovement === 'function') {
                try {
                    App.registerIncomeMovement({
                        amount: savingsAmt,
                        date,
                        concept: `${item.label} · ${person.name} → Ahorro Común`,
                        accountId: savingsAccId,
                        link: { kind: 'extra-savings-in', id: linkId }
                    });
                } catch (err) { /* noop */ }
            }

            /* 2 · Viajes (aportación directa al fondo común de viajes) */
            if (tripsAmt > 0 && window.App && typeof App.addTripSavingsContribution === 'function') {
                try {
                    App.addTripSavingsContribution({
                        amount: tripsAmt,
                        date,
                        note: `${item.label} · Viajes`,
                        payer: person.name
                    });
                } catch (err) { /* noop */ }
            }

            state.extraPayments[mk][pid].transferredItems[itemId] = { date, savingsAmt, tripsAmt };
            toast(`Extra confirmada: ${fmtEur(savingsAmt)} a Ahorro y ${fmtEur(tripsAmt)} a Viajes`, 'success');
        }
    }

    /* ========================== RENDER PRINCIPAL ========================== */
    let containerEl = null;
    function render(container) {
        if (container) containerEl = container;
        if (!containerEl) return;
        ensureState();
        let body = '';
        switch (ui.tab) {
            case 'base': body = renderBase(); break;
            case 'dist': body = renderDist(); break;
            case 'extras': body = renderExtras(); break;
            case 'sim': body = renderSim(); break;
        }
        containerEl.innerHTML = `<div class="ip-wrap">${renderTabs()}<div class="ip-tab-body">${body}</div></div>`;
        bindEvents();
    }

    /* ========================== EVENTOS ========================== */
    function bindEvents() {
        if (!containerEl || containerEl._ipBound) return;
        containerEl._ipBound = true;
        containerEl.addEventListener('click', onClick);
        containerEl.addEventListener('change', onChange);
    }

    function onClick(e) {
        const target = e.target.closest('[data-action]');
        if (!target) return;
        const action = target.dataset.action;
        const pid = target.dataset.person;
        const id = target.dataset.id;

        switch (action) {
            case 'switch-tab':
                ui.tab = target.dataset.tab;
                render();
                break;
            case 'prev-month':
                ui.month = addMonths(ui.month, -1);
                render();
                break;
            case 'next-month':
                ui.month = addMonths(ui.month, 1);
                render();
                break;
            case 'edit-number':
                e.stopPropagation();
                openNumberModal({
                    label: target.dataset.label,
                    value: target.dataset.value,
                    suffix: target.dataset.suffix || '',
                    hint: target.dataset.field === 'monthlyReal'
                        ? 'Al guardar el cobro real se recalcula la equidad y, si aún no estaba confirmado, se traspasa el aporte común a las cuentas y wallets.'
                        : '',
                    onSave: val => applyNumericField(target.dataset.field, pid, val)
                });
                break;
            case 'add-ded':
                openDeductionModal(pid);
                break;
            case 'edit-ded':
                openDeductionModal(pid, id);
                break;
            case 'add-exp':
                openExpenseModal(pid);
                break;
            case 'edit-exp':
                openExpenseModal(pid, id);
                break;
            case 'select-chart-month':
                ui.selectedChartMonth = target.dataset.month;
                render();
                break;

            /* Confirmar cobro mensual → traspaso automático a cuentas comunes y wallets */
            case 'tick-month': {
                confirmMonthlySalaryAndTransfer(pid, ui.month);
                notify({ reason: 'month-tick' });
                render();
                break;
            }

            /* Confirmar extra/bonus → distribución directa a Ahorro común y Viajes */
            case 'tick-extra-item': {
                const itemId = target.dataset.item;
                const theo = num(target.dataset.theo);
                distributeCommonExtra(pid, ui.month, itemId, theo);
                notify({ reason: 'extra-item-tick' });
                render();
                break;
            }

            case 'edit-extra-item-real': {
                const itemId = target.dataset.item;
                openNumberModal({
                    label: `Real ${getPerson(pid).name}`,
                    value: target.dataset.real || 0,
                    onSave: val => {
                        distributeCommonExtra(pid, ui.month, itemId, val);
                        notify({ reason: 'extra-item-real' });
                        render();
                    }
                });
                break;
            }

            case 'expand-col':
                ui.expCol = target.dataset.col;
                ui.showExtraExpanded = false;
                render();
                break;
            case 'reset-col':
                ui.expCol = 'extra';
                ui.showExtraExpanded = false;
                render();
                break;
            case 'expand-extra-col':
                ui.showExtraExpanded = true;
                ui.expCol = 'extra';
                render();
                break;
            case 'reset-extra-col':
                ui.showExtraExpanded = false;
                render();
                break;
            case 'toggle-row': {
                const mk = target.dataset.month;
                if (ui.expandedRows.has(mk)) ui.expandedRows.delete(mk);
                else ui.expandedRows.add(mk);
                render();
                break;
            }
            case 'set-hist-person':
                ui.histFilterPerson = target.dataset.val;
                render();
                break;
            case 'new-draft':
                openDraftModal(pid);
                break;
            case 'edit-draft':
                openDraftModal(pid, id);
                break;
            case 'del-draft':
                openConfirmModal('¿Eliminar este escenario de simulación?', () => {
                    state.drafts = state.drafts.filter(d => d.id !== id);
                    notify({ reason: 'draft-del' });
                    render();
                });
                break;
            case 'apply-draft': {
                const d = state.drafts.find(x => x.id === id);
                if (d) {
                    openConfirmModal(`¿Aplicar el escenario «${d.label}» a la nómina actual?`, () => {
                        if (!d.beforeProfile) d.beforeProfile = JSON.parse(JSON.stringify(state.profiles[d.personId] || {}));
                        Object.assign(state.profiles[d.personId], d.profile);
                        d.applied = true;
                        notify({ reason: 'draft-applied' });
                        render();
                    });
                }
                break;
            }
            case 'revert-draft': {
                const d = state.drafts.find(x => x.id === id);
                if (d && d.beforeProfile) {
                    openConfirmModal(`¿Revertir el escenario «${d.label}» a la nómina anterior?`, () => {
                        state.profiles[d.personId] = d.beforeProfile;
                        d.applied = false;
                        delete d.beforeProfile;
                        notify({ reason: 'draft-reverted' });
                        render();
                    });
                }
                break;
            }
            case 'edit-extra-config':
                openExtraConfigModal(pid);
                break;
            case 'add-bonus':
                openBonusModal(pid);
                break;
            case 'edit-bonus':
                openBonusModal(pid, id);
                break;
        }
    }

    function onChange(e) {
        const target = e.target.closest('[data-action]');
        if (!target) return;
        if (target.dataset.action === 'change-field') {
            const pid = target.dataset.person, field = target.dataset.field;
            ensurePersonState(pid);
            const p = state.profiles[pid];
            if (!p) return;
            let val = target.value;
            if (field === 'paysPerYear') val = int(val, 12);
            p[field] = val;
            notify({ reason: 'profile-changed' });
            render();
        } else if (target.dataset.action === 'hist-year') {
            ui.histFilterYear = target.value;
            render();
        }
    }

    function applyNumericField(field, pid, val) {
        ensureState();
        if (pid) ensurePersonState(pid);
        switch (field) {
            case 'grossAnnual': state.profiles[pid].grossAnnual = Math.max(0, num(val)); break;
            case 'socialSecurityPct': state.profiles[pid].socialSecurityPct = clamp(val, 0, 100); break;
            case 'irpfPercent': state.profiles[pid].irpfMode = 'manual'; state.profiles[pid].irpfPercent = clamp(val, 0, 100); break;
            case 'savingsPct': {
                const pct = clamp(val, 0, 100);
                state.distribution[pid].savingsPct = pct;
                if (!state.monthlyDistribution[ui.month]) state.monthlyDistribution[ui.month] = {};
                state.monthlyDistribution[ui.month][pid] = { savingsPct: pct };
                break;
            }
            case 'monthlyReal': {
                confirmMonthlySalaryAndTransfer(pid, ui.month, val);
                break;
            }
            case 'extraSavings': {
                state.extraDistribution.savings = clamp(val, 0, 100);
                if (state.extraDistribution.savings + state.extraDistribution.trips > 100) state.extraDistribution.trips = 100 - state.extraDistribution.savings;
                break;
            }
            case 'extraTrips': {
                state.extraDistribution.trips = clamp(val, 0, 100);
                if (state.extraDistribution.savings + state.extraDistribution.trips > 100) state.extraDistribution.savings = 100 - state.extraDistribution.trips;
                break;
            }
        }
        notify({ reason: 'numeric-updated' });
        render();
    }

    /* ========================== LISTENER app:module-changed ========================== */
    let _ingresosBound = false;
    function syncFromCloudAndRerender() {
        state = loadState();
        const cont = document.querySelector('#sec-ingresos-personales');
        if (cont && cont.isConnected && cont.innerHTML.trim()) {
            try { render(cont); } catch (err) { /* noop */ }
        }
    }
    function bindModuleChange() {
        if (_ingresosBound) return;
        document.addEventListener('app:module-changed', (e) => {
            const src = e.detail && e.detail.source;
            if (!src || src === MODULE) return;
            const cont = document.querySelector('#sec-ingresos-personales');
            if (cont && cont.isConnected && cont.innerHTML.trim()) {
                try { render(cont); } catch (err) { /* noop */ }
            }
        });
        ['app:data-refreshed', 'dataservice:ready', 'dataservice:updated', 'firestore:synced'].forEach(evtName => {
            document.addEventListener(evtName, syncFromCloudAndRerender);
        });
        window.addEventListener('storage', (e) => {
            if (e.key === STORAGE_KEY) syncFromCloudAndRerender();
        });
        _ingresosBound = true;
    }

    function init(container) {
        if (container) containerEl = container;
        state = loadState();
        bindModuleChange();

        /* Rehidrata si Firestore termina de conectar instantes después de montar el módulo, sin sobrescribir datos remotos */
        [800, 2200].forEach(delay => {
            setTimeout(() => {
                if (window.DataService && typeof DataService.loadStored === 'function') {
                    const remote = parseRawCandidate(DataService.loadStored(STORAGE_KEY, null));
                    if (remote && (!state.updatedAt || (remote.updatedAt && remote.updatedAt > state.updatedAt))) {
                        syncFromCloudAndRerender();
                    }
                }
            }, delay);
        });
    }
    function onThemeChange() {}

    return {
        render, init, onThemeChange,
        reloadFromStorage: () => { state = loadState(); },
        computeSalary, estimateIrpf, getMaxPays,
        getEquity, getDistributionAmounts, getSharedContributionRules, getPcNeeds,
        getState: () => { ensureState(); return JSON.parse(JSON.stringify(state)); },

        /* API del puente */
        getSalary,
        getIncomeForMonth,
        getIndividualExpenses,
        getMonthExtras: (pid, mk) => getMonthExtras(pid, mk || ui.month),

        confirmIncomeReceipt: (pid, mk, amount) => {
            confirmMonthlySalaryAndTransfer(pid, mk || ui.month, amount);
            save();
            return true;
        },

        confirmExtraReceipt: (pid, mk, itemId, amount) => {
            distributeCommonExtra(pid, mk || ui.month, itemId, amount);
            save();
            return true;
        }
    };
})();

window.IngresosModulo = IngresosModulo;
if (window.App) {
    if (typeof App.registerSection === 'function') App.registerSection('ingresos-personales', IngresosModulo);
    if (typeof App.registerModule === 'function') App.registerModule('ingresos-personales', IngresosModulo);
}