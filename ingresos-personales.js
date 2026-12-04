/* =============================================================================
   INGRESOS-PERSONALES.JS · v18 — Un movimiento por cuenta común (presupuesto)
   -----------------------------------------------------------------------------
   Cambios clave respecto a v17:
     · No registra la nómina completa ni movimientos en cuentas personales.
     · Cuando ambos titulares confirman su cobro mensual, registra exactamente
       UN movimiento de ingreso por cada cuenta común con el saldo de su
       presupuesto mensual (Reparto por Cuentas Comunes, ej. MyInvestor y
       Trade Republic).
     · Al desconfirmar cualquiera de los cobros del mes, revierte los
       movimientos de las cuentas comunes en DineroApp y restaura sus saldos.
   ============================================================================= */
const IngresosModulo = (function () {
    'use strict';

    const STORAGE_KEY = 'finanzas_ingresos_v11';
    const MODULE = 'ingresos-personales';
    const MIN_MONTH = '2026-11';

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
    const clampMinMonth = mk => (!mk || String(mk) < MIN_MONTH) ? MIN_MONTH : String(mk);
    const fmtEur = n => num(n, 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
    const fmtPct = n => `${round2(num(n, 0))}%`;
    const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const MONTHS_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const WEEKDAYS_ES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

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

    /* ========================== CÁLCULO DE DÍAS HÁBILES Y FECHA DE PAGO ========================== */
    const FIXED_HOLIDAYS_MD = new Set([
        '01-01', '01-06', '05-01', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25'
    ]);

    function isBusinessDay(dateObj) {
        const dow = dateObj.getDay();
        if (dow === 0 || dow === 6) return false;
        const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
        const dd = String(dateObj.getDate()).padStart(2, '0');
        return !FIXED_HOLIDAYS_MD.has(`${mm}-${dd}`);
    }

    function getBusinessDaysOfMonth(year, month1to12) {
        const daysInMonth = new Date(year, month1to12, 0).getDate();
        const out = [];
        for (let d = 1; d <= daysInMonth; d++) {
            const dt = new Date(year, month1to12 - 1, d);
            if (isBusinessDay(dt)) out.push(dt);
        }
        return out;
    }

    function defaultSalaryPayRule() {
        return {
            mode: 'prev_penultimate_bd',
            offsetDays: 2,
            fixedDay: 1
        };
    }

    function formatSalaryPayRuleLabel(rule) {
        const r = Object.assign(defaultSalaryPayRule(), rule || {});
        switch (r.mode) {
            case 'prev_penultimate_bd': return 'Penúltimo día hábil mes ant.';
            case 'prev_last_bd': return 'Último día hábil mes ant.';
            case 'prev_offset_bd': {
                const n = clamp(int(r.offsetDays, 2), 1, 15);
                return n === 1 ? '1 día hábil antes fin mes ant.' : `${n} días hábiles antes fin mes ant.`;
            }
            case 'curr_first_bd': return '1er día hábil del mes';
            case 'curr_second_bd': return '2º día hábil del mes';
            case 'curr_offset_bd': {
                const n = clamp(int(r.offsetDays, 1), 1, 20);
                return `${n}º día hábil del mes`;
            }
            case 'fixed_prev_day': return `Día ${clamp(int(r.fixedDay, 28), 1, 31)} del mes anterior`;
            case 'fixed_curr_day': return `Día ${clamp(int(r.fixedDay, 1), 1, 31)} del mes`;
            default: return 'Penúltimo día hábil mes ant.';
        }
    }

    /** Calcula la fecha exacta de cobro de la nómina ordinaria imputable al presupuesto del mes budgetMk */
    function computeSalaryPayDate(profile, budgetMk) {
        const mk = clampMinMonth(budgetMk || ui.month);
        const [cy, cm] = mk.split('-').map(Number);
        const rule = Object.assign(defaultSalaryPayRule(), (profile && profile.salaryPayRule) || {});
        let targetDate = null;

        if (rule.mode === 'prev_penultimate_bd' || rule.mode === 'prev_last_bd' || rule.mode === 'prev_offset_bd') {
            const prevMk = addMonths(mk, -1);
            const [py, pm] = prevMk.split('-').map(Number);
            const bdays = getBusinessDaysOfMonth(py, pm);
            if (bdays.length) {
                if (rule.mode === 'prev_last_bd') {
                    targetDate = bdays[bdays.length - 1];
                } else if (rule.mode === 'prev_penultimate_bd') {
                    targetDate = bdays[Math.max(0, bdays.length - 2)];
                } else {
                    const offset = clamp(int(rule.offsetDays, 2), 1, 15);
                    targetDate = bdays[Math.max(0, bdays.length - 1 - offset)];
                }
            } else {
                targetDate = new Date(py, pm, 0);
            }
        } else if (rule.mode === 'curr_first_bd' || rule.mode === 'curr_second_bd' || rule.mode === 'curr_offset_bd') {
            const bdays = getBusinessDaysOfMonth(cy, cm);
            if (bdays.length) {
                if (rule.mode === 'curr_first_bd') {
                    targetDate = bdays[0];
                } else if (rule.mode === 'curr_second_bd') {
                    targetDate = bdays[Math.min(1, bdays.length - 1)];
                } else {
                    const nth = clamp(int(rule.offsetDays, 1), 1, 20);
                    targetDate = bdays[Math.min(nth - 1, bdays.length - 1)];
                }
            } else {
                targetDate = new Date(cy, cm - 1, 1);
            }
        } else if (rule.mode === 'fixed_prev_day') {
            const prevMk = addMonths(mk, -1);
            const [py, pm] = prevMk.split('-').map(Number);
            const maxD = new Date(py, pm, 0).getDate();
            const d = clamp(int(rule.fixedDay, 28), 1, maxD);
            targetDate = new Date(py, pm - 1, d);
        } else {
            const maxD = new Date(cy, cm, 0).getDate();
            const d = clamp(int(rule.fixedDay, 1), 1, maxD);
            targetDate = new Date(cy, cm - 1, d);
        }

        const yyyy = targetDate.getFullYear();
        const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
        const dd = String(targetDate.getDate()).padStart(2, '0');
        const iso = `${yyyy}-${mm}-${dd}`;
        const display = `${dd}/${mm}/${yyyy}`;
        const weekday = WEEKDAYS_ES[targetDate.getDay()];
        return {
            iso,
            display,
            weekday,
            shortLabel: formatSalaryPayRuleLabel(rule),
            budgetMonth: mk
        };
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
            .ip-pay-preview-box {
                margin-top: 10px;
                padding: 10px 12px;
                border-radius: 10px;
                background: var(--bg);
                border: 1px solid var(--border);
                font-size: 12px;
            }
            .ip-pay-preview-row {
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 4px 0;
                border-bottom: 1px dashed var(--border);
            }
            .ip-pay-preview-row:last-child {
                border-bottom: none;
            }

            /* Recuadro amarillo-verdoso suave para Gastos Compartidos por persona */
            .ip-dist-block.ip-dist-shared-highlight {
                background: linear-gradient(135deg, rgba(163, 230, 53, 0.14), rgba(250, 204, 21, 0.14));
                border: 1.5px solid rgba(132, 204, 22, 0.45);
                border-radius: 12px;
                padding: 10px 12px;
                box-shadow: 0 2px 8px rgba(132, 204, 22, 0.08);
            }
            .ip-dist-shared-highlight .ip-dist-name {
                font-weight: 700;
                color: var(--text);
            }
            .ip-dist-shared-highlight .ip-dist-amt {
                font-size: 15px;
                font-weight: 800;
                padding: 2px 9px;
                border-radius: 8px;
                background: rgba(132, 204, 22, 0.18);
                border: 1px solid rgba(132, 204, 22, 0.4);
                color: var(--text);
            }

            /* Estilo limpio y alineado para Confirmación de Cobros en Pagas Extras */
            .ip-extra-confirm-card {
                display: grid;
                grid-template-columns: 1.25fr 1fr;
                gap: 14px;
                align-items: center;
                padding: 12px 14px;
            }
            @media (max-width: 780px) {
                .ip-extra-confirm-card {
                    grid-template-columns: 1fr;
                }
            }
            .ip-extra-confirm-list {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .ip-extra-confirm-row {
                display: grid;
                grid-template-columns: 1fr auto auto;
                align-items: center;
                gap: 10px;
                padding: 8px 10px;
                border-radius: 10px;
                background: var(--bg);
                border: 1px solid var(--border);
            }
            .ip-extra-confirm-info {
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
            }
            .ip-extra-confirm-title {
                font-size: 12.5px;
                font-weight: 700;
                color: var(--text);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .ip-extra-confirm-theo {
                font-size: 11px;
                color: var(--text-muted);
                font-weight: 600;
            }
            .ip-extra-real-box {
                display: flex;
                flex-direction: column;
                align-items: flex-end;
                justify-content: center;
                min-width: 88px;
                padding: 5px 10px;
                border-radius: 9px;
                background: var(--bg-card);
                border: 1.5px solid var(--border);
                cursor: pointer;
                transition: border-color 0.15s ease, background 0.15s ease;
            }
            .ip-extra-real-box:hover {
                border-color: var(--primary, #2563eb);
            }
            .ip-extra-real-box.has-val {
                border-color: rgba(16, 185, 129, 0.45);
                background: rgba(16, 185, 129, 0.06);
            }
            .ip-extra-real-lbl {
                font-size: 9.5px;
                font-weight: 800;
                letter-spacing: 0.04em;
                text-transform: uppercase;
                color: var(--text-muted);
                line-height: 1.1;
            }
            .ip-extra-real-val {
                font-size: 12.5px;
                font-weight: 700;
                color: var(--text);
                line-height: 1.25;
                margin-top: 1px;
            }
            .ip-acc-icon {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                margin-right: 5px;
                font-size: 12px;
                flex-shrink: 0;
            }
            .ip-acc-img {
                width: 15px;
                height: 15px;
                border-radius: 4px;
                object-fit: cover;
                display: block;
                flex-shrink: 0;
            }

            /* Tabla de Proyección Anual (Pagas Extras) */
            .ip-table-wrap {
                width: 100%;
                overflow-x: auto;
                border: 1px solid var(--border);
                border-radius: 12px;
                background: var(--bg-card);
                margin-top: 6px;
                box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
            }
            .ip-table {
                width: 100%;
                border-collapse: separate;
                border-spacing: 0;
                font-size: 12.5px;
                color: var(--text);
                font-variant-numeric: tabular-nums;
            }
            .ip-table thead th {
                background: var(--bg);
                color: var(--text-muted);
                font-size: 10.5px;
                font-weight: 800;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                padding: 10px 14px;
                border-bottom: 1px solid var(--border);
                text-align: right;
                white-space: nowrap;
                vertical-align: middle;
            }
            .ip-table thead th.ip-th-left {
                text-align: left;
            }
            .ip-table thead th.ip-th-group {
                text-align: center;
                border-left: 1px solid var(--border);
                border-right: 1px solid var(--border);
                background: rgba(37, 99, 235, 0.05);
                color: var(--primary, #2563eb);
            }
            .ip-table thead th.ip-th-sub {
                font-size: 10px;
                padding: 7px 12px;
                background: var(--bg);
                border-bottom: 1px solid var(--border);
            }
            .ip-table thead th.ip-th-sub-first {
                border-left: 1px solid var(--border);
            }
            .ip-table thead th.ip-th-sub-last {
                border-right: 1px solid var(--border);
            }
            .ip-th-clickable {
                cursor: pointer;
                user-select: none;
                transition: background 0.15s ease, color 0.15s ease;
            }
            .ip-th-clickable:hover {
                background: rgba(37, 99, 235, 0.08) !important;
                color: var(--primary, #2563eb) !important;
            }
            .ip-th-arrow {
                display: inline-block;
                margin-left: 4px;
                font-size: 10px;
                opacity: 0.65;
            }
            .ip-table tbody tr.ip-main-row {
                cursor: pointer;
                transition: background 0.14s ease;
            }
            .ip-table tbody tr.ip-main-row:hover td {
                background: rgba(148, 163, 184, 0.08);
            }
            .ip-table tbody tr.ip-main-row.is-selected-month td {
                background: rgba(37, 99, 235, 0.045);
            }
            .ip-table tbody td {
                padding: 10px 14px;
                border-bottom: 1px solid var(--border);
                text-align: right;
                white-space: nowrap;
                vertical-align: middle;
                color: var(--text);
            }
            .ip-table tbody td.ip-td-month {
                text-align: left;
                font-weight: 600;
            }
            .ip-table tbody td.ip-td-group-start {
                border-left: 1px dashed var(--border);
            }
            .ip-table tbody td.ip-td-group-end {
                border-right: 1px dashed var(--border);
                background: rgba(148, 163, 184, 0.03);
            }
            .ip-row-caret {
                display: inline-block;
                width: 14px;
                color: var(--text-muted);
                font-size: 11px;
                transition: transform 0.15s ease, color 0.15s ease;
            }
            .ip-main-row.is-open .ip-row-caret {
                color: var(--primary, #2563eb);
            }
            .ip-month-tag {
                display: inline-flex;
                align-items: center;
                margin-left: 6px;
                padding: 1px 6px;
                border-radius: 999px;
                font-size: 9.5px;
                font-weight: 700;
                letter-spacing: 0.02em;
                background: rgba(37, 99, 235, 0.1);
                color: var(--primary, #2563eb);
                border: 1px solid rgba(37, 99, 235, 0.22);
            }
            .ip-month-tag.bonus {
                background: rgba(16, 185, 129, 0.1);
                color: var(--success, #10b981);
                border-color: rgba(16, 185, 129, 0.25);
            }
            .ip-cat-dot {
                display: inline-block;
                width: 7px;
                height: 7px;
                border-radius: 50%;
                margin-right: 5px;
                vertical-align: middle;
            }
            .ip-confirmed-check {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                margin-left: 4px;
                font-size: 10px;
                font-weight: 800;
                color: var(--success, #10b981);
            }
            .ip-table tbody tr.ip-sub-row td {
                padding: 12px 16px;
                background: var(--bg);
                border-bottom: 1px solid var(--border);
                text-align: left;
                white-space: normal;
            }
            .ip-sub-grid {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
                gap: 10px;
            }
            .ip-sub-person-card {
                background: var(--bg-card);
                border: 1px solid var(--border);
                border-radius: 10px;
                padding: 8px 11px;
            }
            .ip-sub-person-head {
                display: flex;
                align-items: center;
                gap: 6px;
                font-size: 11.5px;
                font-weight: 700;
                margin-bottom: 6px;
                padding-bottom: 5px;
                border-bottom: 1px dashed var(--border);
            }
            .ip-sub-item-line {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                font-size: 11.5px;
                padding: 2px 0;
                color: var(--text-secondary);
            }
            .ip-table tfoot tr.ip-total-row td {
                background: var(--bg);
                padding: 11px 14px;
                text-align: right;
                font-weight: 800;
                color: var(--text);
                border-top: 2px solid var(--border);
                white-space: nowrap;
            }
            .ip-table tfoot tr.ip-total-row td.ip-td-month {
                text-align: left;
            }
            .ip-table tfoot tr.ip-total-row td.ip-td-group-start {
                border-left: 1px dashed var(--border);
            }
            .ip-table tfoot tr.ip-total-row td.ip-td-group-end {
                border-right: 1px dashed var(--border);
            }
            .ip-btn.ghost {
                background: var(--bg);
                border: 1px solid var(--border);
                color: var(--text-secondary);
                border-radius: 8px;
                padding: 5px 10px;
                font-size: 11.5px;
                font-weight: 600;
                cursor: pointer;
                transition: all 0.15s ease;
            }
            .ip-btn.ghost:hover {
                border-color: var(--primary, #2563eb);
                color: var(--primary, #2563eb);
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
    function getAllKnownAccounts() {
        const list = [];
        const seen = new Set();
        const pushAcc = acc => {
            if (!acc || typeof acc !== 'object') return;
            const key = acc.id || acc.name;
            if (!key || seen.has(key)) return;
            seen.add(key);
            list.push(acc);
        };
        getCommonAccounts().forEach(pushAcc);
        const d = getDineroLiveState();
        if (d) {
            if (Array.isArray(d.accounts)) d.accounts.forEach(pushAcc);
            if (Array.isArray(d.personalAccounts)) d.personalAccounts.forEach(pushAcc);
        }
        return list;
    }
    function findPersonalAccount(pid) {
        if (window.DineroApp && typeof DineroApp.getPersonalAccount === 'function') {
            try {
                const acc = DineroApp.getPersonalAccount(pid);
                if (acc) return acc;
            } catch (e) { /* noop */ }
        }
        if (window.App && typeof App.getPersonalAccount === 'function') {
            try {
                const acc = App.getPersonalAccount(pid);
                if (acc) return acc;
            } catch (e) { /* noop */ }
        }

        const person = getPerson(pid);
        const accounts = getAllKnownAccounts();
        if (!accounts.length) return null;

        const explicitId = person.personalAccountId || person.accountId || person.bankAccountId;
        if (explicitId) {
            const byExplicit = accounts.find(a => a.id === explicitId);
            if (byExplicit) return byExplicit;
        }

        const normPid = String(pid || '').trim().toLowerCase();
        const normName = String(person.name || '').trim().toLowerCase();

        const byOwner = accounts.find(a => {
            const owner = String(a.owner || a.personId || a.profileId || a.holder || a.holderId || '').trim().toLowerCase();
            return owner && (owner === normPid || (normName && owner === normName));
        });
        if (byOwner) return byOwner;

        const personalTyped = accounts.filter(a => a.type === 'personal' || a.isPersonal === true || a.scope === 'personal');
        if (personalTyped.length) {
            const matchedPersonal = personalTyped.find(a => {
                const aid = String(a.id || '').toLowerCase();
                const aname = String(a.name || '').toLowerCase();
                return (normPid && (aid.includes(normPid) || aname.includes(normPid)))
                    || (normName && aname.includes(normName));
            });
            if (matchedPersonal) return matchedPersonal;
            if (personalTyped.length === 1) return personalTyped[0];
        }

        const byNameOrId = accounts.find(a => {
            const aid = String(a.id || '').toLowerCase();
            const aname = String(a.name || '').toLowerCase();
            return (normPid && (aid.includes(normPid) || aname.includes(normPid)))
                || (normName && aname.includes(normName));
        });
        if (byNameOrId) return byNameOrId;

        return null;
    }
    function findCommonAccount(accountId, accountName) {
        const accounts = getCommonAccounts();
        if (accountId) {
            const byId = accounts.find(a => a.id === accountId);
            if (byId) return byId;
        }
        if (accountName) {
            const norm = String(accountName).trim().toLowerCase();
            const byName = accounts.find(a => String(a.name || '').trim().toLowerCase() === norm);
            if (byName) return byName;
        }
        return null;
    }
    function renderAccountIcon(accountId, accountName) {
        const acc = findCommonAccount(accountId, accountName);
        const rawIcon = acc ? (acc.icon || acc.logo || acc.image || '') : '';
        const icon = String(rawIcon).trim();
        const color = acc && acc.color ? String(acc.color).trim() : '';
        if (!icon) {
            return `<span class="ip-acc-icon">🏦</span>`;
        }
        if (/^(https?:\/\/|data:image\/|blob:|\/|\.\.?\/)/i.test(icon)) {
            return `<span class="ip-acc-icon"><img src="${esc(icon)}" alt="${esc(accountName || '')}" class="ip-acc-img" onerror="this.style.display='none'"></span>`;
        }
        if (/^fa[srlbd]?\s+fa-|^fa-/i.test(icon)) {
            const cls = /^fa-/i.test(icon) ? `fas ${icon}` : icon;
            const style = color ? ` style="color:${esc(color)}"` : '';
            return `<span class="ip-acc-icon"><i class="${esc(cls)}"${style}></i></span>`;
        }
        return `<span class="ip-acc-icon">${esc(icon)}</span>`;
    }
    function getSavingsAccountId() {
        const accounts = getCommonAccounts();
        if (window.App && typeof App.getSavings === 'function') {
            try {
                const sav = App.getSavings();
                if (sav && sav.accountId && accounts.some(a => a.id === sav.accountId)) {
                    return sav.accountId;
                }
            } catch (e) { /* noop */ }
        }
        const byId = accounts.find(a => a.id === 'acc-tr');
        if (byId) return byId.id;
        const byType = accounts.find(a => a.type === 'inversion' || /ahorro|trade|myinvestor/i.test(String(a.name || '')));
        if (byType) return byType.id;
        return (accounts[0] || {}).id || null;
    }

    /** Acceso unificado al estado vivo de DineroApp y guardado persistente */
    function getDineroLiveState() {
        if (window.DineroApp && typeof DineroApp.getState === 'function') {
            try { return DineroApp.getState(); } catch (e) { /* noop */ }
        }
        if (window.App && typeof App.getDineroData === 'function') {
            try { return App.getDineroData(); } catch (e) { /* noop */ }
        }
        return null;
    }

    function persistDineroAndAccounts(dineroState, detail) {
        if (window.App && typeof App.saveData === 'function') {
            try { App.saveData(); } catch (e) { /* noop */ }
        }
        if (dineroState) {
            if (window.App && typeof App.saveStored === 'function') {
                try { App.saveStored('finanzas_dinero_v2', dineroState); } catch (e) { /* noop */ }
            } else if (window.DataService && typeof DataService.saveStored === 'function') {
                try { DataService.saveStored('finanzas_dinero_v2', dineroState); } catch (e) { /* noop */ }
            }
        }
        if (window.App && typeof App.notifyModuleChange === 'function') {
            try { App.notifyModuleChange('mi-dinero', detail || { reason: 'ingresos-sync' }); } catch (e) { /* noop */ }
        }
    }

    /* ========================== ESTADO Y PERSISTENCIA (SIN LOCALSTORAGE) ========================== */
    function defaultProfile() {
        return {
            grossAnnual: 0,
            paysPerYear: 12,
            accrualPeriod: 'annual',
            joinDate: '2020-01-01',
            extraDates: [],
            bonuses: [],
            socialSecurityPct: 6.5,
            irpfMode: 'auto',
            irpfPercent: 15,
            deductions: [],
            extraPayDay: 15,
            salaryPayRule: defaultSalaryPayRule()
        };
    }
    function defaultState() {
        const profiles = {}, profileVersions = {}, distribution = {};
        people().forEach(id => {
            profiles[id] = defaultProfile();
            profileVersions[id] = { [MIN_MONTH]: defaultProfile() };
            distribution[id] = { savingsPct: 20 };
        });
        return {
            version: 11,
            minMonth: MIN_MONTH,
            updatedAt: null,
            profiles,
            profileVersions,
            distribution,
            monthlyDistribution: {},
            extraDistribution: { savings: 50, trips: 20 },
            extraDistributionByMonth: { [MIN_MONTH]: { savings: 50, trips: 20 } },
            monthlyControl: {},
            individualExpenses: {},
            extraPayments: {},
            drafts: []
        };
    }

    function normalizeSingleProfile(rawP) {
        const baseP = defaultProfile();
        const curP = (rawP && typeof rawP === 'object') ? rawP : {};
        const p = Object.assign({}, baseP, curP);
        p.extraDates = Array.isArray(curP.extraDates)
            ? curP.extraDates.map(d => String(d).trim().slice(0, 2).padStart(2, '0')).filter(d => /^(0[1-9]|1[0-2])$/.test(d))
            : [];
        p.bonuses = Array.isArray(curP.bonuses)
            ? curP.bonuses.filter(b => b && (!b.date || String(b.date) >= `${MIN_MONTH}-01`)).map(b => Object.assign({}, b))
            : [];
        p.deductions = Array.isArray(curP.deductions) ? curP.deductions.map(d => Object.assign({}, d)) : [];
        p.salaryPayRule = Object.assign(defaultSalaryPayRule(), (curP.salaryPayRule && typeof curP.salaryPayRule === 'object') ? curP.salaryPayRule : {});
        return p;
    }

    /** Elimina todos los meses anteriores a noviembre de 2026 (MIN_MONTH) */
    function pruneBeforeMinMonth(st) {
        const monthlyMaps = [
            'monthlyControl',
            'individualExpenses',
            'extraPayments',
            'monthlyDistribution',
            'extraDistributionByMonth'
        ];
        monthlyMaps.forEach(mapKey => {
            if (!st[mapKey] || typeof st[mapKey] !== 'object') {
                st[mapKey] = {};
                return;
            }
            Object.keys(st[mapKey]).forEach(k => {
                if (k < MIN_MONTH) {
                    delete st[mapKey][k];
                }
            });
        });

        if (st.profileVersions && typeof st.profileVersions === 'object') {
            Object.keys(st.profileVersions).forEach(pid => {
                const vMap = st.profileVersions[pid];
                if (!vMap || typeof vMap !== 'object') return;
                const oldKeys = Object.keys(vMap).filter(k => k < MIN_MONTH).sort();
                if (oldKeys.length > 0) {
                    const latestOld = oldKeys[oldKeys.length - 1];
                    if (!vMap[MIN_MONTH]) {
                        vMap[MIN_MONTH] = normalizeSingleProfile(vMap[latestOld]);
                    }
                    oldKeys.forEach(k => delete vMap[k]);
                }
            });
        }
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

    /** Normaliza cualquier estado cargado desde Firestore sin perder datos */
    function normalizeState(raw) {
        const def = defaultState();
        if (!raw || typeof raw !== 'object') return def;

        const merged = Object.assign({}, def, raw);
        merged.version = 11;
        merged.minMonth = MIN_MONTH;
        merged.profiles = Object.assign({}, def.profiles, (raw.profiles && typeof raw.profiles === 'object') ? raw.profiles : {});
        merged.profileVersions = (raw.profileVersions && typeof raw.profileVersions === 'object') ? raw.profileVersions : {};
        merged.distribution = Object.assign({}, def.distribution, (raw.distribution && typeof raw.distribution === 'object') ? raw.distribution : {});
        merged.monthlyDistribution = (raw.monthlyDistribution && typeof raw.monthlyDistribution === 'object') ? raw.monthlyDistribution : {};
        merged.extraDistribution = Object.assign({ savings: 50, trips: 20 }, (raw.extraDistribution && typeof raw.extraDistribution === 'object') ? raw.extraDistribution : {});
        merged.extraDistributionByMonth = (raw.extraDistributionByMonth && typeof raw.extraDistributionByMonth === 'object') ? raw.extraDistributionByMonth : {};
        merged.monthlyControl = (raw.monthlyControl && typeof raw.monthlyControl === 'object') ? raw.monthlyControl : {};
        merged.individualExpenses = (raw.individualExpenses && typeof raw.individualExpenses === 'object') ? raw.individualExpenses : {};
        merged.extraPayments = (raw.extraPayments && typeof raw.extraPayments === 'object') ? raw.extraPayments : {};
        merged.drafts = Array.isArray(raw.drafts) ? raw.drafts : [];

        /* Purga todos los meses anteriores a noviembre de 2026 */
        pruneBeforeMinMonth(merged);

        if (!merged.extraDistributionByMonth[MIN_MONTH]) {
            const futureKeys = Object.keys(merged.extraDistributionByMonth).sort();
            if (!futureKeys.length) {
                merged.extraDistributionByMonth[MIN_MONTH] = {
                    savings: clamp(merged.extraDistribution.savings, 0, 100),
                    trips: clamp(merged.extraDistribution.trips, 0, 100)
                };
            }
        }

        /* Garantiza que cada persona activa tenga su perfil, versiones y distribución completos */
        const allIds = new Set([...people(), ...Object.keys(merged.profiles), ...Object.keys(merged.profileVersions)]);
        allIds.forEach(pid => {
            merged.profiles[pid] = normalizeSingleProfile(merged.profiles[pid]);

            if (!merged.profileVersions[pid] || typeof merged.profileVersions[pid] !== 'object') {
                merged.profileVersions[pid] = {};
            }
            const vKeys = Object.keys(merged.profileVersions[pid]).filter(k => k >= MIN_MONTH).sort();
            if (vKeys.length === 0) {
                merged.profileVersions[pid][MIN_MONTH] = normalizeSingleProfile(merged.profiles[pid]);
            } else {
                vKeys.forEach(vk => {
                    merged.profileVersions[pid][vk] = normalizeSingleProfile(merged.profileVersions[pid][vk]);
                });
                const latestVk = vKeys[vKeys.length - 1];
                merged.profiles[pid] = normalizeSingleProfile(merged.profileVersions[pid][latestVk]);
            }

            const curD = (merged.distribution[pid] && typeof merged.distribution[pid] === 'object') ? merged.distribution[pid] : {};
            merged.distribution[pid] = Object.assign({ savingsPct: 20 }, curD);
        });

        return merged;
    }

    function ensurePersonState(pid) {
        ensureState();
        if (!state.profiles[pid]) state.profiles[pid] = defaultProfile();
        state.profiles[pid] = normalizeSingleProfile(state.profiles[pid]);
        if (!state.profileVersions) state.profileVersions = {};
        if (!state.profileVersions[pid] || typeof state.profileVersions[pid] !== 'object') {
            state.profileVersions[pid] = { [MIN_MONTH]: normalizeSingleProfile(state.profiles[pid]) };
        }
        if (!state.distribution[pid]) state.distribution[pid] = { savingsPct: 20 };
        if (!state.monthlyDistribution) state.monthlyDistribution = {};
        if (!state.extraDistributionByMonth) state.extraDistributionByMonth = {};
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
            if (!raw || typeof raw !== 'object') return defaultState();
            return normalizeState(raw);
        } catch (e) { return defaultState(); }
    }
    function save() {
        ensureState();
        pruneBeforeMinMonth(state);
        state.version = 11;
        state.minMonth = MIN_MONTH;
        state.updatedAt = new Date().toISOString();
        const clean = sanitizeForFirestore(state);

        if (window.DataService && typeof DataService.saveStored === 'function') {
            try {
                const res = DataService.saveStored(STORAGE_KEY, clean);
                if (res && typeof res.catch === 'function') {
                    res.catch(err => console.warn('[IngresosModulo] Error sincronizando con Firestore:', err));
                }
            } catch (e) {
                console.warn('[IngresosModulo] Error al llamar a DataService.saveStored:', e);
            }
        } else if (window.App && typeof App.saveStored === 'function') {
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

    /* ========================== VIGENCIA DE NÓMINA POR MES ========================== */
    function getProfileInfoForMonth(pid, mk) {
        ensurePersonState(pid);
        const targetMk = clampMinMonth(mk || ui.baseMonth || ui.month);
        const vMap = state.profileVersions[pid] || {};
        const keys = Object.keys(vMap).filter(k => k >= MIN_MONTH && k <= targetMk).sort().reverse();
        if (keys.length > 0) {
            return {
                profile: normalizeSingleProfile(vMap[keys[0]]),
                effectiveFrom: keys[0],
                isExactMonth: keys[0] === targetMk
            };
        }
        const allFuture = Object.keys(vMap).filter(k => k >= MIN_MONTH).sort();
        if (allFuture.length > 0) {
            return {
                profile: normalizeSingleProfile(vMap[allFuture[0]]),
                effectiveFrom: allFuture[0],
                isExactMonth: allFuture[0] === targetMk
            };
        }
        return {
            profile: normalizeSingleProfile(state.profiles[pid]),
            effectiveFrom: MIN_MONTH,
            isExactMonth: targetMk === MIN_MONTH
        };
    }

    function getProfileForMonth(pid, mk) {
        return getProfileInfoForMonth(pid, mk).profile;
    }

    /** Guarda la base completa de nómina de una persona a partir de effectiveMk (propagándose a los meses siguientes) */
    function saveProfileForMonth(pid, effectiveMk, updatedProfile) {
        ensurePersonState(pid);
        const mk = clampMinMonth(effectiveMk || ui.baseMonth || MIN_MONTH);
        const cleanProf = normalizeSingleProfile(updatedProfile);
        state.profileVersions[pid][mk] = cleanProf;

        /* Actualiza state.profiles[pid] con la vigencia activa en el mes actual (o la última definida) */
        const currentMk = clampMinMonth(monthKey(new Date()));
        state.profiles[pid] = getProfileForMonth(pid, currentMk);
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
    function getMaxPays(mk) {
        const targetMk = clampMinMonth(mk || ui.month);
        const vals = people().map(id => {
            const prof = getProfileForMonth(id, targetMk);
            return int(prof && prof.paysPerYear, 0);
        }).filter(v => v > 0);
        return Math.max(12, ...vals);
    }

    function computeSalary(profile, mk) {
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

        /* Neto mensual equivalente en refPays pagas (manteniendo la Seguridad Social prorrateada en 12 meses) */
        const refPays = getMaxPays(mk);
        const netBaseForPays = grossAnnual - irpfAnnual - dedAnnual + compAnnual;
        const normalizedMonthly = pays === refPays
            ? monthlyNet
            : Math.max(0, round2(div0(netBaseForPays, refPays) - ssPerPay));
        const proratedExtra = pays < refPays ? round2(Math.max(0, monthlyNet - normalizedMonthly)) : 0;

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

    /** Devuelve los porcentajes de Ahorro, Viajes y Personal vigentes en el mes mk (heredando hacia meses siguientes) */
    function getExtraDistribution(mk) {
        ensureState();
        const targetMk = clampMinMonth(mk || ui.month);
        const byMonth = state.extraDistributionByMonth || {};
        const keys = Object.keys(byMonth).filter(k => k >= MIN_MONTH && k <= targetMk).sort().reverse();
        const d = keys.length > 0
            ? byMonth[keys[0]]
            : (state.extraDistribution || { savings: 50, trips: 20 });
        const s = clamp(d.savings, 0, 100), t = clamp(d.trips, 0, 100);
        return { savings: s, trips: t, personal: round2(Math.max(0, 100 - s - t)) };
    }

    function getMonthExtras(pid, mk) {
        mk = clampMinMonth(mk || ui.month);
        const p = getProfileForMonth(pid, mk);
        const bd = computeSalary(p, mk);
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
        mk = clampMinMonth(mk || ui.month);
        const allMonths = Object.keys(state.individualExpenses || {}).filter(k => k >= MIN_MONTH && k <= mk).sort().reverse();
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
        mk = clampMinMonth(mk || ui.month);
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
        mk = clampMinMonth(mk || ui.month);
        const mDist = state.monthlyDistribution && state.monthlyDistribution[mk] && state.monthlyDistribution[mk][pid];
        if (mDist && mDist.savingsPct != null) return clamp(mDist.savingsPct, 0, 100);
        const prevKeys = Object.keys(state.monthlyDistribution || {}).filter(k => k >= MIN_MONTH && k < mk).sort().reverse();
        for (const k of prevKeys) {
            const prev = state.monthlyDistribution[k] && state.monthlyDistribution[k][pid];
            if (prev && prev.savingsPct != null) return clamp(prev.savingsPct, 0, 100);
        }
        return state.distribution[pid] ? clamp(state.distribution[pid].savingsPct, 0, 100) : 20;
    }

    function monthlyIncome(pid, mk) {
        mk = clampMinMonth(mk || ui.month);
        const c = state.monthlyControl[mk];
        if (c && c.real && c.real[pid] != null) return round2(num(c.real[pid], 0));
        const keys = Object.keys(state.monthlyControl || {}).filter(k => k >= MIN_MONTH && k < mk).sort().reverse();
        for (const k of keys) {
            const cc = state.monthlyControl[k];
            if (cc && cc.real && cc.real[pid] != null) return round2(num(cc.real[pid], 0));
        }
        return computeSalary(getProfileForMonth(pid, mk), mk).normalizedMonthly;
    }
    function theoreticalMonthly(pid, mk) {
        mk = clampMinMonth(mk || ui.month);
        return computeSalary(getProfileForMonth(pid, mk), mk).normalizedMonthly;
    }

    /* ========================== CONEXIÓN CON PRESUPUESTO COMÚN ========================== */
    function buildByAccountFallbackFromDinero(mk) {
        const d = getDineroLiveState();
        const accounts = getCommonAccounts();
        if (!d || !accounts.length) return {};

        const byAccount = {};
        const findAcc = (item, fallback) => {
            const ids = [item && item.accountId, fallback && fallback.accountId].filter(Boolean);
            for (const id of ids) {
                const hit = accounts.find(a => a.id === id);
                if (hit) return hit;
            }
            const names = [item && item.accountName, fallback && fallback.accountName].filter(Boolean);
            for (const nm of names) {
                const norm = String(nm).trim().toLowerCase();
                const hit = accounts.find(a => String(a.name || '').trim().toLowerCase() === norm);
                if (hit) return hit;
            }
            return accounts[0] || null;
        };
        const effBudget = item => {
            if (!item) return 0;
            if (item.versions && item.versions[mk] && item.versions[mk].budgetAmount != null) {
                return num(item.versions[mk].budgetAmount, 0);
            }
            if (item.versions) {
                const past = Object.keys(item.versions).filter(m => m < mk).sort().reverse();
                if (past.length && item.versions[past[0]].budgetAmount != null) {
                    return num(item.versions[past[0]].budgetAmount, 0);
                }
            }
            return num(item.budgetAmount != null ? item.budgetAmount : item.budget, 0);
        };
        const pushItem = (acc, entry) => {
            if (!acc || !entry || entry.budget <= 0) return;
            if (!byAccount[acc.id]) {
                byAccount[acc.id] = { accountId: acc.id, accountName: acc.name, total: 0, items: [] };
            }
            byAccount[acc.id].items.push(entry);
            byAccount[acc.id].total = round2(byAccount[acc.id].total + entry.budget);
        };

        (d.recurring || []).forEach(r => {
            if (!r || !r.active || r.includeInBudget === false) return;
            pushItem(findAcc(r), { id: r.id, type: 'recurring', name: r.name, budget: round2(num(r.amount, 0)) });
        });
        (d.loans || []).forEach(l => {
            if (!l || l.paidCount >= l.installments || l.includeInBudget === false) return;
            pushItem(findAcc(l), { id: l.id, type: 'loan', name: l.name, budget: round2(num(l.installmentAmount, 0)) });
        });
        (d.wallets || []).forEach(w => {
            if (!w) return;
            const subs = Array.isArray(w.subcategories) ? w.subcategories : [];
            if (subs.length > 0) {
                subs.forEach(sub => {
                    if (!sub || sub.includeInBudget === false) return;
                    pushItem(findAcc(sub, w), {
                        id: w.id,
                        subId: sub.id,
                        type: 'wallet',
                        name: `${w.name} · ${sub.name}`,
                        budget: round2(effBudget(sub))
                    });
                });
            } else if (w.includeInBudget) {
                pushItem(findAcc(w), { id: w.id, type: 'wallet', name: w.name, budget: round2(effBudget(w)) });
            }
        });
        (d.goals || []).forEach(g => {
            if (!g || !g.includeInBudget) return;
            const amt = round2(effBudget(g) || num(g.contribution, 0));
            pushItem(findAcc(g), { id: g.id, type: 'goal', name: g.name, budget: amt });
        });
        (d.debts || []).forEach(debt => {
            if (!debt || !debt.includeInBudget || num(debt.netBalance, 0) >= -0.005) return;
            const absOwed = Math.abs(num(debt.netBalance, 0));
            const amt = Math.min(absOwed, round2(effBudget(debt) || absOwed));
            pushItem(findAcc(debt), { id: debt.id, type: 'debt', name: debt.name, budget: amt });
        });

        return byAccount;
    }

    function getPcNeeds(mk) {
        mk = clampMinMonth(mk || ui.month);
        try {
            let pc = null;
            if (window.BudgetApp && typeof window.BudgetApp.getPcSummary === 'function') {
                pc = window.BudgetApp.getPcSummary(mk);
            } else if (window.App && typeof App.pcSummary === 'function') {
                pc = App.pcSummary(mk);
            }
            if (!pc) return null;
            const total = pc.total != null ? round2(num(pc.total, 0)) : round2(num(pc.fixed, 0) + num(pc.variable, 0));
            let byAccount = (pc.byAccount && typeof pc.byAccount === 'object') ? pc.byAccount : {};
            if (total > 0 && Object.keys(byAccount).length === 0) {
                byAccount = buildByAccountFallbackFromDinero(mk);
            }
            return {
                period: pc.period || mk,
                total,
                fixed: round2(num(pc.fixed, 0)),
                variable: round2(num(pc.variable, 0)),
                byAccount
            };
        } catch (e) { return null; }
    }

    function getEquity(mk) {
        mk = clampMinMonth(mk || ui.month);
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
        mk = clampMinMonth(mk || ui.month);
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

    /** Avisa al módulo Dinero de que las transferencias a cuentas comunes ya están hechas
     *  para que DineroApp ejecute el reparto en Wallets, Subwallets y Saving Goals */
    function notifyDineroBudgetTransferCompleted(mk, date, accounts, totalAmount) {
        const note = `Reparto presupuesto común ${monthLabel(mk)}`;
        const payload = {
            month: mk,
            budgetMonth: mk,
            date,
            accounts,
            totalAmount,
            note
        };

        let result = null;
        if (window.DineroApp && typeof DineroApp.notifyBudgetTransfer === 'function') {
            result = DineroApp.notifyBudgetTransfer(payload);
        } else if (window.App && typeof App.notifyDineroBudgetTransfer === 'function') {
            result = App.notifyDineroBudgetTransfer(payload);
        }

        try {
            const ev = new CustomEvent('dinero:budget-transfer-completed', { detail: payload });
            window.dispatchEvent(ev);
            document.dispatchEvent(ev);
        } catch (err) { /* noop */ }

        if (window.App && typeof App.notifyModuleChange === 'function') {
            try {
                App.notifyModuleChange('ingresos-personales', {
                    reason: 'budget-transfer-completed',
                    month: mk,
                    date
                });
            } catch (err) { /* noop */ }
        }

        return {
            distributedTotal: round2(num(result && result.distributedTotal, 0)),
            allocations: Array.isArray(result && result.allocations) ? result.allocations : []
        };
    }

    /** Cuando ambos titulares confirman el cobro del mes:
     *  1) Registra UN movimiento de ingreso por cada cuenta común con su presupuesto mensual.
     *  2) Avisa a DineroApp para que ejecute el reparto completo en Wallets, Subwallets y Objetivos. */
    function executeSharedContributionTransfer(pid, mk, opts) {
        opts = opts || {};
        ensureState();
        mk = clampMinMonth(mk || ui.month);

        if (!state.monthlyControl[mk]) state.monthlyControl[mk] = { theoretical: {}, real: {}, confirmed: {}, transferred: {} };
        if (!state.monthlyControl[mk].confirmed) state.monthlyControl[mk].confirmed = {};
        if (!state.monthlyControl[mk].transferred) state.monthlyControl[mk].transferred = {};

        const allIds = people();
        const confirmedMap = state.monthlyControl[mk].confirmed;
        const pendingNames = allIds
            .filter(id => !confirmedMap[id])
            .map(id => getPerson(id).name);
        const allConfirmed = pendingNames.length === 0;

        /* Si aún falta algún titular por confirmar, no se transfiere ni reparte todavía */
        if (!allConfirmed) {
            return {
                alreadyTransferred: false,
                waitingOther: true,
                totalTransferred: 0,
                distributedTotal: 0,
                accounts: [],
                allocations: [],
                allConfirmed: false,
                pendingNames
            };
        }

        /* Si ya se ejecutó el ingreso y reparto para este mes, evita duplicarlos */
        if (state.monthlyControl[mk].commonTransferred && !opts.force) {
            const prev = state.monthlyControl[mk].commonTransferred;
            return {
                alreadyTransferred: true,
                waitingOther: false,
                totalTransferred: num(prev.totalAmount, 0),
                distributedTotal: num(prev.distributedTotal, 0),
                accounts: Array.isArray(prev.accounts) ? prev.accounts : [],
                allocations: Array.isArray(prev.allocations) ? prev.allocations : [],
                allConfirmed: true,
                pendingNames: []
            };
        }

        /* Fecha efectiva: la última fecha de cobro de nómina entre los titulares del mes */
        const payDates = allIds
            .map(id => computeSalaryPayDate(getProfileForMonth(id, mk), mk).iso)
            .filter(Boolean)
            .sort();
        const date = payDates.length ? payDates[payDates.length - 1] : `${mk}-01`;

        const pc = getPcNeeds(mk);
        const accountGroups = (pc && pc.byAccount)
            ? Object.values(pc.byAccount).filter(g => g && g.accountId && round2(num(g.total, 0)) > 0)
            : [];

        const registerFn = (window.DineroApp && typeof DineroApp.registerIncomeMovement === 'function')
            ? DineroApp.registerIncomeMovement.bind(DineroApp)
            : ((window.App && typeof App.registerIncomeMovement === 'function')
                ? App.registerIncomeMovement.bind(App)
                : null);

        const createdAccounts = [];
        let totalTransferred = 0;

        /* Paso 1: Ingreso en cada cuenta común (deferDistribution: true para hacer un único reparto al terminar) */
        if (registerFn && accountGroups.length > 0) {
            accountGroups.forEach(group => {
                const amt = round2(num(group.total, 0));
                if (amt <= 0) return;

                const linkId = `budget-acc-${mk}-${group.accountId}`;
                const concept = `Presupuesto común ${monthLabel(mk)} · ${group.accountName}`;
                let txId = null;

                try {
                    const createdTx = registerFn({
                        amount: amt,
                        date,
                        budgetMonth: mk,
                        month: mk,
                        concept,
                        accountId: group.accountId,
                        holder: 'common',
                        distributeBudget: true,
                        deferDistribution: true,
                        skipSalaryCheckin: true,
                        link: { kind: 'shared-budget-account', id: linkId, budgetMonth: mk }
                    });
                    const txObj = createdTx && createdTx.movement ? createdTx.movement : createdTx;
                    txId = txObj && (typeof txObj === 'string' ? txObj : txObj.id);
                } catch (err) { /* noop */ }

                totalTransferred = round2(totalTransferred + amt);
                createdAccounts.push({
                    accountId: group.accountId,
                    accountName: group.accountName,
                    amount: amt,
                    txId: txId || null,
                    linkId
                });
            });
        }

        /* Paso 2: Avisar a DineroApp para que ejecute el reparto completo del mes en Wallets y Saving Goals */
        const distResult = notifyDineroBudgetTransferCompleted(mk, date, createdAccounts, totalTransferred);
        const combinedDistributedTotal = round2(num(distResult.distributedTotal, 0));
        const combinedAllocations = Array.isArray(distResult.allocations) ? distResult.allocations : [];

        const transferSummary = {
            date,
            totalAmount: totalTransferred,
            distributedTotal: combinedDistributedTotal,
            accounts: createdAccounts,
            allocations: combinedAllocations
        };
        state.monthlyControl[mk].commonTransferred = transferSummary;

        allIds.forEach(id => {
            state.monthlyControl[mk].transferred[id] = {
                date,
                amount: totalTransferred,
                distributedTotal: combinedDistributedTotal,
                accounts: createdAccounts
            };
        });

        return {
            alreadyTransferred: false,
            waitingOther: false,
            totalTransferred,
            distributedTotal: combinedDistributedTotal,
            accounts: createdAccounts,
            allocations: combinedAllocations,
            allConfirmed: true,
            pendingNames: []
        };
    }

    /** Revierte en DineroApp tanto los movimientos de presupuesto por cuenta común como
     *  el reparto del presupuesto del mes en Wallets, Subwallets y Objetivos */
    function revertSharedContributionTransfer(pid, mk) {
        ensureState();
        mk = clampMinMonth(mk || ui.month);
        const person = getPerson(pid);
        const ctrl = state.monthlyControl[mk];
        const commonRecord = ctrl && ctrl.commonTransferred;
        const transferRecord = ctrl && ctrl.transferred && ctrl.transferred[pid];

        const budgetAccLinkPrefix = `budget-acc-${mk}-`;
        const budgetConceptPrefix = `Presupuesto común ${monthLabel(mk)} · `;
        const legacyBudgetConcept = `Nómina - Presupuesto común ${monthLabel(mk)}`;
        const distNoteLabel = `Reparto presupuesto común ${monthLabel(mk)}`;
        const legacyDistNoteLabel = `Presupuesto completo · Nena y Bombón`;
        const legacySalaryLinkId = `salary-${pid}-${mk}`;
        const legacyLinkPrefix = `contrib-${pid}-${mk}-`;
        const legacyWalletLinkPrefix = `wallet-contrib-${pid}-${mk}-`;
        const legacySalaryConcept = `Nómina ${monthLabel(mk)} · ${person.name}`;
        const legacyConcept = `Aporte común ${monthLabel(mk)} · ${person.name}`;
        const legacyWalletConcept = `Aporte presupuesto ${monthLabel(mk)} · ${person.name}`;

        /* Si DineroApp expone un método dedicado de reversión del reparto presupuestario, lo invocamos */
        if (window.DineroApp && typeof DineroApp.revertBudgetTransfer === 'function') {
            try {
                DineroApp.revertBudgetTransfer({ month: mk, budgetMonth: mk, note: distNoteLabel });
            } catch (err) { /* noop */ }
        }

        const recordedTxIds = new Set();
        const recordedLinkIds = new Set();
        const recordedAllocIds = new Set();

        if (commonRecord) {
            if (Array.isArray(commonRecord.accounts)) {
                commonRecord.accounts.forEach(a => {
                    if (a && a.txId) recordedTxIds.add(a.txId);
                    if (a && a.linkId) recordedLinkIds.add(a.linkId);
                });
            }
            if (Array.isArray(commonRecord.allocations)) {
                commonRecord.allocations.forEach(al => {
                    if (!al) return;
                    if (al.id) recordedAllocIds.add(al.id);
                    if (al.txId) recordedAllocIds.add(al.txId);
                    if (al.movementId) recordedAllocIds.add(al.movementId);
                });
            }
        }
        if (transferRecord) {
            if (Array.isArray(transferRecord.txIds)) transferRecord.txIds.forEach(id => recordedTxIds.add(id));
            if (Array.isArray(transferRecord.linkIds)) transferRecord.linkIds.forEach(id => recordedLinkIds.add(id));
            if (Array.isArray(transferRecord.accounts)) {
                transferRecord.accounts.forEach(a => {
                    if (a && a.txId) recordedTxIds.add(a.txId);
                    if (a && a.linkId) recordedLinkIds.add(a.linkId);
                });
            }
        }

        let removedTxCount = 0;
        let removedWalletCount = 0;
        let removedGoalCount = 0;
        const dineroState = getDineroLiveState();
        const accounts = getAllKnownAccounts();

        const adjustAccountBalance = (accId, delta) => {
            if (!accId || !delta) return;
            const acc = accounts.find(a => a.id === accId);
            if (acc && typeof acc.balance === 'number') {
                acc.balance = round2(acc.balance + delta);
            }
        };

        const isBudgetDistNote = str => str === distNoteLabel || str === legacyDistNoteLabel;

        if (dineroState) {
            const removedRelatedIds = new Set([...recordedTxIds, ...recordedAllocIds]);

            /* 1 · Eliminar movimientos de ingreso en cuentas comunes y movimientos del reparto en historial */
            if (Array.isArray(dineroState.movements)) {
                const keptMovs = [];

                dineroState.movements.forEach(tx => {
                    if (!tx) return;
                    const txLinkKind = tx.link && typeof tx.link.kind === 'string' ? tx.link.kind : '';
                    const txLinkId = tx.link && typeof tx.link.id === 'string' ? tx.link.id : (typeof tx.linkId === 'string' ? tx.linkId : '');
                    const txConcept = String(tx.concept || '');
                    const txNote = String(tx.note || '');
                    const txMonth = tx.budgetMonth || tx.month || '';

                    const isCommonAccountIncome = (tx.id && recordedTxIds.has(tx.id))
                        || (txLinkId && recordedLinkIds.has(txLinkId))
                        || (txLinkKind === 'shared-budget-account' && txLinkId.startsWith(budgetAccLinkPrefix))
                        || ((txConcept.startsWith(budgetConceptPrefix) || txConcept === legacyBudgetConcept)
                            && (!commonRecord || !commonRecord.date || tx.date === commonRecord.date));

                    const isDistributionMov = (tx.id && recordedAllocIds.has(tx.id))
                        || isBudgetDistNote(txNote)
                        || isBudgetDistNote(txConcept)
                        || ((txMonth === mk) && (txLinkKind === 'budget-distribution' || tx.source === 'budget-distribution'));

                    const isLegacyMatch = (txLinkKind === 'personal-salary' && txLinkId === legacySalaryLinkId)
                        || (txLinkKind === 'shared-contribution' && txLinkId.startsWith(legacyLinkPrefix))
                        || ((txConcept === legacySalaryConcept || txConcept === legacyConcept)
                            && (!transferRecord || !transferRecord.date || tx.date === transferRecord.date));

                    if (isCommonAccountIncome || isDistributionMov || isLegacyMatch) {
                        removedTxCount++;
                        if (tx.id) removedRelatedIds.add(tx.id);
                        if (tx.walletMovementId) removedRelatedIds.add(tx.walletMovementId);

                        /* Solo ajustamos el saldo bancario si era un ingreso/transferencia real en cuenta bancaria */
                        if (isCommonAccountIncome || isLegacyMatch) {
                            const amt = num(tx.amount, 0);
                            if (tx.type === 'transfer' || (tx.fromAccountId && tx.toAccountId)) {
                                adjustAccountBalance(tx.fromAccountId, amt);
                                adjustAccountBalance(tx.toAccountId, -amt);
                            } else {
                                const accId = tx.accountId || tx.account || (isLegacyMatch && transferRecord && transferRecord.accountId);
                                const signedDelta = tx.type === 'expense' ? amt : -amt;
                                adjustAccountBalance(accId, signedDelta);
                            }
                        }
                    } else {
                        keptMovs.push(tx);
                    }
                });

                if (keptMovs.length !== dineroState.movements.length) {
                    dineroState.movements = keptMovs;
                }
            }

            /* 2 · Revertir abonos del reparto en Wallets y Subwallets */
            const filterWalletMovements = movList => {
                if (!Array.isArray(movList)) return movList;
                return movList.filter(m => {
                    if (!m) return false;
                    const mLinkKind = m.link && typeof m.link.kind === 'string' ? m.link.kind : '';
                    const mLinkId = m.link && typeof m.link.id === 'string' ? m.link.id : '';
                    const mConcept = String(m.concept || m.description || '');
                    const mNote = String(m.note || '');
                    const mMonth = m.budgetMonth || m.month || '';

                    const isDistMatch = (m.id && removedRelatedIds.has(m.id))
                        || (m.movementId && removedRelatedIds.has(m.movementId))
                        || isBudgetDistNote(mNote)
                        || isBudgetDistNote(mConcept)
                        || ((mMonth === mk) && (mLinkKind === 'budget-distribution' || m.source === 'budget-distribution'));

                    const isLegacyWalletMatch = (mLinkKind === 'shared-contribution' && mLinkId.startsWith(legacyWalletLinkPrefix))
                        || ((m.type === 'in' || !m.type) && mConcept === legacyWalletConcept
                            && (!transferRecord || !transferRecord.date || !m.date || m.date === transferRecord.date));

                    if (isDistMatch || isLegacyWalletMatch) {
                        removedWalletCount++;
                        return false;
                    }
                    return true;
                });
            };

            if (Array.isArray(dineroState.wallets)) {
                dineroState.wallets.forEach(w => {
                    if (!w) return;
                    if (Array.isArray(w.movements)) {
                        w.movements = filterWalletMovements(w.movements);
                    }
                    if (Array.isArray(w.subcategories)) {
                        w.subcategories.forEach(sub => {
                            if (sub && Array.isArray(sub.movements)) {
                                sub.movements = filterWalletMovements(sub.movements);
                            }
                        });
                    }
                });
            }

            /* 3 · Revertir aportaciones del reparto en Objetivos de Ahorro (Saving Goals) */
            if (Array.isArray(dineroState.goals)) {
                dineroState.goals.forEach(g => {
                    if (!g || !Array.isArray(g.contributions)) return;
                    let revertedSaved = 0;
                    const keptContribs = [];
                    g.contributions.forEach(c => {
                        if (!c) return;
                        const cNote = String(c.note || c.concept || '');
                        const cMonth = c.budgetMonth || c.month || '';
                        const isGoalMatch = (c.id && removedRelatedIds.has(c.id))
                            || isBudgetDistNote(cNote)
                            || ((cMonth === mk) && (c.source === 'budget-distribution' || (c.link && c.link.kind === 'budget-distribution')));
                        if (isGoalMatch) {
                            removedGoalCount++;
                            revertedSaved = round2(revertedSaved + num(c.amount, 0));
                        } else {
                            keptContribs.push(c);
                        }
                    });
                    if (keptContribs.length !== g.contributions.length) {
                        g.contributions = keptContribs;
                        if (typeof g.saved === 'number') {
                            g.saved = Math.max(0, round2(g.saved - revertedSaved));
                        }
                    }
                });
            }

            /* 4 · Limpiar marcas de idempotencia del mes en DineroApp para permitir re-ejecución si se vuelve a confirmar */
            if (dineroState.budgetDistributedMonths && typeof dineroState.budgetDistributedMonths === 'object') {
                delete dineroState.budgetDistributedMonths[mk];
            }
            if (dineroState.distributedMonths && typeof dineroState.distributedMonths === 'object') {
                delete dineroState.distributedMonths[mk];
            }
        }

        if (ctrl) {
            delete ctrl.commonTransferred;
            ctrl.transferred = {};
        }

        if (removedTxCount > 0 || removedWalletCount > 0 || removedGoalCount > 0) {
            persistDineroAndAccounts(dineroState, { reason: 'shared-budget-reverted', pid, month: mk });
        }

        return { removedTxCount, removedWalletCount, removedGoalCount };
    }

    function getSharedContributionRules(mk) {
        mk = clampMinMonth(mk || ui.month);
        const eq = getEquity(mk), out = {};
        people().forEach(id => {
            const a = getDistributionAmounts(id, mk);
            const bd = computeSalary(getProfileForMonth(id, mk), mk);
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
        mk = clampMinMonth(mk || ui.month);
        const profile = getProfileForMonth(pid, mk);
        const bd = computeSalary(profile, mk);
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
            refPays: bd.refPays,
            payDate: computeSalaryPayDate(profile, mk).iso
        };
    }

    function getIncomeForMonth(mk) {
        mk = clampMinMonth(mk || ui.month);
        let total = 0;
        people().forEach(pid => {
            const sal = getSalary(pid, mk);
            total += sal.real != null ? sal.real : sal.theoretical;
        });
        return round2(total);
    }

    /* ========================== HISTÓRICO (DESDE NOVIEMBRE 2026) ========================== */
    function getHistoryYears() {
        const nowYear = Math.max(2026, new Date().getFullYear());
        const years = [];
        for (let y = nowYear; y >= 2026; y--) {
            years.push(y);
        }
        return years;
    }

    function generateHistoryData() {
        ensureState();
        const nowMk = clampMinMonth(monthKey(new Date()));
        const historyData = {};
        people().forEach(pid => { historyData[pid] = []; });

        const monthsList = [];
        let cursor = MIN_MONTH;
        let safety = 0;
        while (cursor <= nowMk && safety < 120) {
            monthsList.push(cursor);
            cursor = addMonths(cursor, 1);
            safety++;
        }
        if (!monthsList.length) monthsList.push(MIN_MONTH);

        monthsList.forEach(mk => {
            const ex = getExtraDistribution(mk);

            people().forEach(pid => {
                const p = getProfileForMonth(pid, mk);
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
                const monthly = realMonthIncome != null ? num(realMonthIncome, 0) : computeSalary(p, mk).netPerPay;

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
        });

        return historyData;
    }

    /* ========================== UI STATE ========================== */
    const initialMk = clampMinMonth(monthKey(new Date()));
    const ui = {
        tab: 'base',
        month: initialMk,
        baseMonth: initialMk,
        expCol: 'extra',
        showExtraExpanded: false,
        expandedRows: new Set(),
        histFilterPerson: 'both',
        histFilterYear: 'all',
        selectedChartMonth: null,
        chartScrolledOnce: false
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

    /* ========================== TAB 1 · BASE DE NÓMINA ========================== */
    function renderBase() {
        ui.baseMonth = clampMinMonth(ui.baseMonth);
        const isAtMin = ui.baseMonth <= MIN_MONTH;

        return `
        <div class="ip-period-bar" style="justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:8px;">
                <button class="ip-nav-btn" data-action="prev-base-month" ${isAtMin ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''}>‹</button>
                <div class="ip-period-label">${monthLabel(ui.baseMonth)}</div>
                <button class="ip-nav-btn" data-action="next-base-month">›</button>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span style="font-size:11.5px;color:var(--text-muted);">
                    Vigencia editada: <strong>${monthLabel(ui.baseMonth)}</strong> en adelante
                </span>
                <button class="ip-add-btn" data-action="define-base-month">📅 Definir mes de cambio</button>
            </div>
        </div>
        <div class="ip-duo">${people().map(renderBasePerson).join('')}</div>
        <div class="ip-duo" style="margin-top:16px">
            ${people().map(renderExtraInfoCard).join('')}
        </div>`;
    }

    function renderBasePerson(pid) {
        const info = getProfileInfoForMonth(pid, ui.baseMonth);
        const p = info.profile;
        const bd = computeSalary(p, ui.baseMonth);
        const person = getPerson(pid);
        const color = person.color || '#2563eb';
        const payInfo = computeSalaryPayDate(p, ui.baseMonth);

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

        const payDateField = `
            <div class="ip-numeric" data-action="edit-salary-pay-date" data-person="${pid}" tabindex="0" role="button" style="margin-top:8px;">
                <span class="ip-numeric-label">Fecha de pago (Nómina) ${infoBtn('Fecha de cobro de la nómina ordinaria imputada al presupuesto del mes seleccionado. Si cobras a final del mes anterior, se imputa al presupuesto del mes siguiente.')}</span>
                <span class="ip-numeric-value" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                    <span style="font-size:11px;font-weight:600;color:var(--text-muted);">${esc(payInfo.shortLabel)}</span>
                    <span>${payInfo.display}</span>
                </span>
            </div>`;

        const inputs = `
            ${numericField('Salario Bruto Anual', p.grossAnnual, { field: 'grossAnnual', person: pid })}
            ${payDateField}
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

        const versionBadge = info.isExactMonth && ui.baseMonth > MIN_MONTH
            ? `<span class="ip-equity-badge" style="margin-left:auto;">Cambio en ${monthLabel(info.effectiveFrom)}</span>
               <button class="ip-btn ghost" style="padding:2px 6px;font-size:11px;" data-action="remove-base-version" data-person="${pid}" title="Eliminar cambio específico de este mes y heredar el anterior">↩</button>`
            : `<span class="ip-equity-badge" style="margin-left:auto;">Desde ${monthLabel(info.effectiveFrom)}</span>`;

        return `<section class="ip-person" style="--pc:${color}">
            <header class="ip-person-head">
                <span class="ip-avatar" style="background:${color}">${esc(person.initial || '?')}</span>
                <span class="ip-person-name">${esc(person.name)}</span>
                ${versionBadge}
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
        const p = getProfileForMonth(pid, ui.baseMonth);
        const person = getPerson(pid);
        const bd = computeSalary(p, ui.baseMonth);

        const grossPerPay = round2(bd.grossAnnual / bd.pays);
        const irpf = round2(grossPerPay * (bd.irpfEffPct / 100));
        const nominaBase = round2(grossPerPay - irpf);

        const [startY, startM] = ui.baseMonth.split('-').map(Number);
        const upcoming = [];

        for (let i = 0; i < 12; i++) {
            const d = new Date(startY, startM - 1 + i, 1);
            const mk = monthKey(d);
            if (mk < MIN_MONTH) continue;
            const profForMk = getProfileForMonth(pid, mk);
            const isExtraMonth = (profForMk.extraDates || []).some(ed => mk.endsWith(ed.slice(0, 2)));

            if (isExtraMonth) {
                const bdMk = computeSalary(profForMk, mk);
                const grossMk = round2(bdMk.grossAnnual / bdMk.pays);
                const irpfMk = round2(grossMk * (bdMk.irpfEffPct / 100));
                const baseMk = round2(grossMk - irpfMk);

                const [cy, cm] = mk.split('-').map(Number);
                const day = String(profForMk.extraPayDay || 15).padStart(2, '0');
                const joinDate = new Date((profForMk.joinDate || '2020-01-01') + 'T00:00:00');
                const payDate = new Date(cy, cm - 1, 1);

                const diffTime = payDate.getTime() - joinDate.getTime();
                const diasTrabajados = Math.max(0, Math.floor(diffTime / 86400000));
                const diasDevengo = profForMk.accrualPeriod === 'semiannual' ? 182 : 365;

                const factor = Math.min(1, diasTrabajados / diasDevengo);
                const netExtraFinal = round2(baseMk * factor);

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
        ensurePickerStyles();
        ui.month = clampMinMonth(ui.month);
        const eq = getEquity(ui.month);
        const rules = getSharedContributionRules(ui.month);
        const pc = getPcNeeds(ui.month);
        const aportePct = eq.totalRemaining > 0 ? round2((rules.total / eq.totalRemaining) * 100) : 0;
        const isAtMin = ui.month <= MIN_MONTH;

        /* Desglose exacto por cuentas comunes para el mes ui.month con sus iconos reales en una sola fila */
        const byAccountList = pc && pc.byAccount ? Object.values(pc.byAccount).filter(g => g.total > 0) : [];
        const desgloseTexto = byAccountList.length > 0
            ? `<div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:nowrap;white-space:nowrap;">${byAccountList.map(g => `<span style="display:inline-flex;align-items:center;background:var(--bg-card);border:1px solid var(--border);padding:3px 9px;border-radius:999px;font-size:11.5px;white-space:nowrap;">${renderAccountIcon(g.accountId, g.accountName)}<span>${esc(g.accountName)}:</span><b style="margin-left:4px;color:var(--text);">${fmtEur(g.total)}</b></span>`).join('')}</div>`
            : '<span style="font-size:12px;color:var(--text-muted);font-weight:600;">Sin asignación por cuentas en este mes</span>';

        return `
        <div class="ip-period-bar">
            <button class="ip-nav-btn" data-action="prev-month" ${isAtMin ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''}>‹</button>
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
        const commonTransferred = ctrl.commonTransferred;
        return `<div class="ip-control-card">
            <div class="ip-ded-head">
                <strong>Control del Mes · ${monthLabel(ui.month)}</strong>
                <span style="font-size:11px;color:var(--text-muted);font-weight:500;">Pulsa ✔ al cobrar cada nómina; al confirmar ambos se registra un movimiento por cuenta común con su presupuesto</span>
            </div>
            <div class="ip-control-grid-2">
                ${ids.map(pid => {
                    const person = getPerson(pid);
                    const prof = getProfileForMonth(pid, ui.month);
                    const payInfo = computeSalaryPayDate(prof, ui.month);
                    const theo = ctrl.theoretical && ctrl.theoretical[pid] != null ? ctrl.theoretical[pid] : theoreticalMonthly(pid, ui.month);
                    const realVal = ctrl.real && ctrl.real[pid] != null ? ctrl.real[pid] : null;
                    const confirmed = !!(ctrl.confirmed && ctrl.confirmed[pid]);
                    const accountsSummary = (commonTransferred && Array.isArray(commonTransferred.accounts) && commonTransferred.accounts.length)
                        ? commonTransferred.accounts.map(a => `${a.accountName}: ${fmtEur(a.amount)}`).join(', ')
                        : '';
                    const tickTitle = confirmed
                        ? (accountsSummary
                            ? `Cobro confirmado · Presupuesto común ingresado (${accountsSummary}) · Clic para desconfirmar y revertir`
                            : `Cobro confirmado · Pendiente del otro titular para registrar en cuentas comunes · Clic para desconfirmar`)
                        : `Confirmar cobro (${payInfo.display}) · Al confirmar ambos se ingresará el presupuesto en cada cuenta común`;
                    return `<div class="ip-control-row" style="--pc:${person.color}">
                        <div class="ip-control-name">
                            <span class="ip-avatar sm" style="background:${person.color}">${esc(person.initial || '?')}</span>
                            <div>
                                <div>${esc(person.name)}</div>
                                <div style="font-size:10px;color:var(--text-muted);font-weight:500;">Cobro: ${payInfo.display}</div>
                            </div>
                        </div>
                        <div class="ip-control-theo">
                            <div class="ip-kpi-label">Teórica</div>
                            <strong>${fmtEur(theo)}</strong>
                        </div>
                        <button class="ip-tick-btn ${confirmed ? 'done' : ''}" data-action="tick-month" data-person="${pid}" title="${esc(tickTitle)}">✔</button>
                        <div class="ip-control-real" data-action="edit-number" data-field="monthlyReal" data-person="${pid}" data-label="Cobro Real (${esc(person.name)})" data-value="${realVal != null ? realVal : theo}" data-can-reset="${(confirmed || realVal != null) ? '1' : '0'}" title="Clic para introducir o modificar el cobro real">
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
            ? `<div style="margin-top:8px;font-size:11px;color:var(--text-muted);display:flex;align-items:center;gap:6px;flex-wrap:nowrap;overflow-x:auto;">
                ${a.accountSplits.map(s => `<span style="background:var(--bg-card);border:1px solid var(--border);padding:3px 9px;border-radius:999px;display:inline-flex;align-items:center;white-space:nowrap;flex-shrink:0;">${renderAccountIcon(s.accountId, s.accountName)}<span>${esc(s.accountName)}:</span><b style="color:var(--text);margin-left:3px;">${fmtEur(s.amount)}</b></span>`).join('')}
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
                    <div class="ip-dist-block ip-dist-shared-highlight">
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
        ensurePickerStyles();
        ui.month = clampMinMonth(ui.month);
        const ex = getExtraDistribution(ui.month);
        const ids = people();
        const isAtMin = ui.month <= MIN_MONTH;

        const monthExtras = ids.map(pid => ({ pid, items: getMonthExtras(pid, ui.month) }));
        const hasAnyExtraThisMonth = monthExtras.some(me => me.items.length > 0);

        return `
        <div class="ip-period-bar">
            <button class="ip-nav-btn" data-action="prev-month" ${isAtMin ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''}>‹</button>
            <div class="ip-period-label">${monthLabel(ui.month)}</div>
            <button class="ip-nav-btn" data-action="next-month">›</button>
        </div>

        <div class="ip-card">
            <div class="ip-ded-head">
                <strong>Reparto de Extras (${monthLabel(ui.month)} y siguientes)</strong>
                <span style="font-size:11px;color:var(--text-muted);font-weight:500;">Se aplica desde ${monthLabel(ui.month)} en adelante</span>
            </div>
            <div class="ip-extra-dist">
                <div class="ip-extra-item"><span>% Ahorro</span><button class="ip-pct-btn" data-action="edit-number" data-field="extraSavings" data-value="${ex.savings}" data-suffix="%">${fmtPct(ex.savings)}</button></div>
                <div class="ip-extra-item"><span>% Viajes</span><button class="ip-pct-btn" data-action="edit-number" data-field="extraTrips" data-value="${ex.trips}" data-suffix="%">${fmtPct(ex.trips)}</button></div>
                <div class="ip-extra-item"><span>% Personal</span><div class="ip-pct-static">${fmtPct(ex.personal)}</div></div>
            </div>
        </div>

        ${hasAnyExtraThisMonth ? `
        <div class="ip-card">
            <div class="ip-ded-head">
                <strong>Confirmación de Cobros</strong>
                <span style="font-size:11px;color:var(--text-muted);font-weight:500;">Pulsa ✔ para confirmar teórica o haz clic en Real para editar</span>
            </div>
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
                        const isDone = ov != null;
                        const tickTitle = isDone
                            ? 'Cobro confirmado · Clic para desconfirmar / restablecer'
                            : 'Confirmar cobro teórico y abonar parte común (Ahorro y Viajes)';
                        return `<div class="ip-extra-confirm-row">
                            <div class="ip-extra-confirm-info">
                                <span class="ip-extra-confirm-title">${esc(e.label)}</span>
                                <span class="ip-extra-confirm-theo">Teórica: ${fmtEur(e.amount)}</span>
                            </div>
                            <button class="ip-tick-btn sm ${isDone ? 'done' : ''}" data-action="tick-extra-item" data-person="${pid}" data-item="${e.id}" data-theo="${e.amount}" title="${esc(tickTitle)}">✔</button>
                            <div class="ip-extra-real-box ${isDone ? 'has-val' : ''}" data-action="edit-extra-item-real" data-person="${pid}" data-item="${e.id}" data-label="${esc(e.label)}" data-theo="${e.amount}" data-real="${isDone ? ov : ''}" title="Clic para introducir o modificar el importe real">
                                <span class="ip-extra-real-lbl">Real ✏️</span>
                                <span class="ip-extra-real-val">${isDone ? fmtEur(ov) : '—'}</span>
                            </div>
                        </div>`;
                    }).join('') || '<div style="font-size:11.5px;color:var(--text-muted);padding:6px 0;">Solo equiparación mensual automática</div>';

                    return `<div class="ip-control-row ip-extra-confirm-card" style="--pc:${person.color};">
                        <div>
                            <div class="ip-control-name" style="margin-bottom:10px">
                                <span class="ip-avatar sm" style="background:${person.color}">${esc(person.initial || '?')}</span>
                                <strong>${esc(person.name)}</strong>
                            </div>
                            <div class="ip-extra-confirm-list">
                                ${rows}
                            </div>
                        </div>
                        <div style="text-align:right; border-left:1px dashed var(--border); padding-left:14px">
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
            ${renderTable(ids)}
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

    function renderTable(ids) {
        ensurePickerStyles();
        const isExpanded = ui.expCol !== 'extra';
        const isExtraExpanded = ui.showExtraExpanded;

        let expName = '';
        if (isExpanded) expName = { savings: 'Ahorro', trips: 'Viajes', personal: 'Personal' }[ui.expCol];
        if (isExtraExpanded) expName = 'Paga Extra';

        const baseStartMk = clampMinMonth(monthKey(new Date()));
        const monthsData = [];
        for (let i = 0; i < 12; i++) {
            const mk = addMonths(baseStartMk, i);
            if (mk < MIN_MONTH) continue;
            const exMonth = getExtraDistribution(mk);
            const rowData = {
                month: mk,
                exMonth,
                theoretical: {},
                real: {},
                savings: {},
                trips: {},
                personal: {},
                breakdown: {},
                hasExtraPay: false,
                hasBonus: false
            };
            let hasAny = false;

            ids.forEach(pid => {
                const items = getMonthExtras(pid, mk);
                if (items.length) hasAny = true;
                if (items.some(it => it.type === 'extraordinaria')) rowData.hasExtraPay = true;
                if (items.some(it => it.type === 'bonus')) rowData.hasBonus = true;

                const overrides = state.extraPayments[mk]?.[pid] || {};
                const realItems = overrides.realItems || {};
                const totalTeorico = items.reduce((s, e) => s + e.amount, 0);
                const hasAnyReal = items.some(e => realItems[e.id] != null);
                const totalFinal = items.reduce((s, e) => s + (realItems[e.id] != null ? num(realItems[e.id], 0) : e.amount), 0);
                const realVal = hasAnyReal ? round2(totalFinal) : (overrides.realTotal != null ? overrides.realTotal : null);
                const valFinal = realVal != null ? realVal : totalTeorico;

                rowData.theoretical[pid] = totalTeorico;
                rowData.real[pid] = realVal;
                rowData.savings[pid] = round2(valFinal * exMonth.savings / 100);
                rowData.trips[pid] = round2(valFinal * exMonth.trips / 100);
                rowData.personal[pid] = round2(valFinal * exMonth.personal / 100);
                rowData.breakdown[pid] = items.map(e => Object.assign({}, e, {
                    isConfirmed: realItems[e.id] != null,
                    effectiveAmount: realItems[e.id] != null ? num(realItems[e.id], 0) : e.amount
                }));
            });
            if (hasAny) monthsData.push(rowData);
        }

        const sum = (f, id) => monthsData.reduce((s, r) => s + (r[f][id] || 0), 0);
        const sumAll = f => ids.reduce((s, id) => s + sum(f, id), 0);

        if (!monthsData.length) {
            return '<div class="ip-empty">Sin pagas extras ni equiparaciones previstas en los próximos 12 meses.</div>';
        }

        const otherCols = ['savings', 'trips', 'personal'].filter(c => c !== ui.expCol);
        const colLabels = { savings: 'Ahorro', trips: 'Viajes', personal: 'Personal' };
        const colColors = { savings: 'var(--success)', trips: 'var(--info)', personal: 'var(--warning)' };

        const renderPersonSubHeaders = () => ids.map((pid, idx) => {
            const person = getPerson(pid);
            return `<th class="ip-th-sub ${idx === 0 ? 'ip-th-sub-first' : ''}">
                <span class="ip-cat-dot" style="background:${esc(person.color || 'var(--primary)')}"></span>${esc(person.name)}
            </th>`;
        }).join('') + `<th class="ip-th-sub ip-th-sub-last">Total</th>`;

        let headHtml = '';
        if (!isExpanded && !isExtraExpanded) {
            headHtml = `
            <tr>
                <th class="ip-th-left">Mes</th>
                <th class="ip-th-clickable" data-action="expand-extra-col">Paga Extra <span class="ip-th-arrow">↕</span></th>
                <th class="ip-th-clickable" data-action="expand-col" data-col="savings"><span class="ip-cat-dot" style="background:var(--success)"></span>Ahorro <span class="ip-th-arrow">↕</span></th>
                <th class="ip-th-clickable" data-action="expand-col" data-col="trips"><span class="ip-cat-dot" style="background:var(--info)"></span>Viajes <span class="ip-th-arrow">↕</span></th>
                <th class="ip-th-clickable" data-action="expand-col" data-col="personal"><span class="ip-cat-dot" style="background:var(--warning)"></span>Personal <span class="ip-th-arrow">↕</span></th>
            </tr>`;
        } else if (isExtraExpanded) {
            headHtml = `
            <tr>
                <th rowspan="2" class="ip-th-left">Mes</th>
                <th colspan="${ids.length + 1}" class="ip-th-clickable ip-th-group" data-action="reset-extra-col">Paga Extra <span class="ip-th-arrow">↙</span></th>
                <th rowspan="2" class="ip-th-clickable" data-action="expand-col" data-col="savings"><span class="ip-cat-dot" style="background:var(--success)"></span>Ahorro <span class="ip-th-arrow">↕</span></th>
                <th rowspan="2" class="ip-th-clickable" data-action="expand-col" data-col="trips"><span class="ip-cat-dot" style="background:var(--info)"></span>Viajes <span class="ip-th-arrow">↕</span></th>
                <th rowspan="2" class="ip-th-clickable" data-action="expand-col" data-col="personal"><span class="ip-cat-dot" style="background:var(--warning)"></span>Personal <span class="ip-th-arrow">↕</span></th>
            </tr>
            <tr>${renderPersonSubHeaders()}</tr>`;
        } else {
            headHtml = `
            <tr>
                <th rowspan="2" class="ip-th-left">Mes</th>
                <th rowspan="2" class="ip-th-clickable" data-action="expand-extra-col">Paga Extra <span class="ip-th-arrow">↕</span></th>
                <th colspan="${ids.length + 1}" class="ip-th-clickable ip-th-group" data-action="reset-col"><span class="ip-cat-dot" style="background:${colColors[ui.expCol]}"></span>${esc(expName)} <span class="ip-th-arrow">↙</span></th>
                ${otherCols.map(c => `<th rowspan="2" class="ip-th-clickable" data-action="expand-col" data-col="${c}"><span class="ip-cat-dot" style="background:${colColors[c]}"></span>${colLabels[c]} <span class="ip-th-arrow">↕</span></th>`).join('')}
            </tr>
            <tr>${renderPersonSubHeaders()}</tr>`;
        }

        const totalColSpan = (!isExpanded && !isExtraExpanded) ? 5 : (4 + ids.length + 1);

        const bodyHtml = monthsData.map(r => {
            const getEffectiveExtra = pid => (r.real[pid] != null ? r.real[pid] : (r.theoretical[pid] || 0));
            const rowExtraTotal = round2(ids.reduce((s, pid) => s + getEffectiveExtra(pid), 0));
            const rowSavingsTotal = round2(ids.reduce((s, pid) => s + (r.savings[pid] || 0), 0));
            const rowTripsTotal = round2(ids.reduce((s, pid) => s + (r.trips[pid] || 0), 0));
            const rowPersonalTotal = round2(ids.reduce((s, pid) => s + (r.personal[pid] || 0), 0));
            const anyConfirmed = ids.some(pid => r.real[pid] != null);
            const isRowOpen = ui.expandedRows.has(r.month);
            const isSelectedMonth = r.month === ui.month;

            const monthBadges = [
                r.hasExtraPay ? `<span class="ip-month-tag">Extra</span>` : '',
                r.hasBonus ? `<span class="ip-month-tag bonus">Bonus</span>` : ''
            ].join('');

            let cellsHtml = '';
            if (!isExpanded && !isExtraExpanded) {
                cellsHtml = `
                    <td><strong>${fmtEur(rowExtraTotal)}</strong>${anyConfirmed ? `<span class="ip-confirmed-check" title="Cobro confirmado">✔</span>` : ''}</td>
                    <td>${fmtEur(rowSavingsTotal)}</td>
                    <td>${fmtEur(rowTripsTotal)}</td>
                    <td>${fmtEur(rowPersonalTotal)}</td>`;
            } else if (isExtraExpanded) {
                cellsHtml = `
                    ${ids.map((pid, idx) => `<td class="${idx === 0 ? 'ip-td-group-start' : ''}">${fmtEur(getEffectiveExtra(pid))}${r.real[pid] != null ? `<span class="ip-confirmed-check" title="Confirmado">✔</span>` : ''}</td>`).join('')}
                    <td class="ip-td-group-end"><strong>${fmtEur(rowExtraTotal)}</strong></td>
                    <td>${fmtEur(rowSavingsTotal)}</td>
                    <td>${fmtEur(rowTripsTotal)}</td>
                    <td>${fmtEur(rowPersonalTotal)}</td>`;
            } else {
                const expTotal = round2(ids.reduce((s, pid) => s + (r[ui.expCol][pid] || 0), 0));
                cellsHtml = `
                    <td><strong>${fmtEur(rowExtraTotal)}</strong>${anyConfirmed ? `<span class="ip-confirmed-check" title="Cobro confirmado">✔</span>` : ''}</td>
                    ${ids.map((pid, idx) => `<td class="${idx === 0 ? 'ip-td-group-start' : ''}">${fmtEur(r[ui.expCol][pid] || 0)}</td>`).join('')}
                    <td class="ip-td-group-end"><strong>${fmtEur(expTotal)}</strong></td>
                    ${otherCols.map(c => `<td>${fmtEur(round2(ids.reduce((s, pid) => s + (r[c][pid] || 0), 0)))}</td>`).join('')}`;
            }

            let detailRowHtml = '';
            if (isRowOpen) {
                const detailCards = ids.map(pid => {
                    const person = getPerson(pid);
                    const items = r.breakdown[pid] || [];
                    if (!items.length) return '';
                    return `<div class="ip-sub-person-card">
                        <div class="ip-sub-person-head">
                            <span class="ip-cat-dot" style="background:${esc(person.color || 'var(--primary)')}"></span>
                            <span>${esc(person.name)}</span>
                        </div>
                        ${items.map(it => `<div class="ip-sub-item-line">
                            <span>${esc(it.label)}${it.isConfirmed ? ' <span class="ip-confirmed-check">✔</span>' : ''}</span>
                            <strong>${fmtEur(it.effectiveAmount)}</strong>
                        </div>`).join('')}
                    </div>`;
                }).filter(Boolean).join('');

                detailRowHtml = `<tr class="ip-sub-row">
                    <td colspan="${totalColSpan}">
                        <div class="ip-sub-grid">${detailCards || 'Sin desglose adicional'}</div>
                    </td>
                </tr>`;
            }

            return `<tr class="ip-main-row ${isRowOpen ? 'is-open' : ''} ${isSelectedMonth ? 'is-selected-month' : ''}" data-action="toggle-row" data-month="${r.month}" title="Clic para ver desglose por persona">
                <td class="ip-td-month"><span class="ip-row-caret">${isRowOpen ? '▾' : '▸'}</span>${monthLabel(r.month)}${monthBadges}</td>
                ${cellsHtml}
            </tr>${detailRowHtml}`;
        }).join('');

        const totalExtraPerson = pid => round2(monthsData.reduce((s, r) => s + (r.real[pid] != null ? r.real[pid] : (r.theoretical[pid] || 0)), 0));
        const totalExtraAll = round2(ids.reduce((s, pid) => s + totalExtraPerson(pid), 0));

        let footHtml = '';
        if (!isExpanded && !isExtraExpanded) {
            footHtml = `<tr class="ip-total-row">
                <td class="ip-td-month">Total 12 meses</td>
                <td>${fmtEur(totalExtraAll)}</td>
                <td>${fmtEur(round2(sumAll('savings')))}</td>
                <td>${fmtEur(round2(sumAll('trips')))}</td>
                <td>${fmtEur(round2(sumAll('personal')))}</td>
            </tr>`;
        } else if (isExtraExpanded) {
            footHtml = `<tr class="ip-total-row">
                <td class="ip-td-month">Total 12 meses</td>
                ${ids.map((pid, idx) => `<td class="${idx === 0 ? 'ip-td-group-start' : ''}">${fmtEur(totalExtraPerson(pid))}</td>`).join('')}
                <td class="ip-td-group-end">${fmtEur(totalExtraAll)}</td>
                <td>${fmtEur(round2(sumAll('savings')))}</td>
                <td>${fmtEur(round2(sumAll('trips')))}</td>
                <td>${fmtEur(round2(sumAll('personal')))}</td>
            </tr>`;
        } else {
            footHtml = `<tr class="ip-total-row">
                <td class="ip-td-month">Total 12 meses</td>
                <td>${fmtEur(totalExtraAll)}</td>
                ${ids.map((pid, idx) => `<td class="${idx === 0 ? 'ip-td-group-start' : ''}">${fmtEur(round2(sum(ui.expCol, pid)))}</td>`).join('')}
                <td class="ip-td-group-end">${fmtEur(round2(sumAll(ui.expCol)))}</td>
                ${otherCols.map(c => `<td>${fmtEur(round2(sumAll(c)))}</td>`).join('')}
            </tr>`;
        }

        return `<div class="ip-table-wrap">
            <table class="ip-table">
                <thead>${headHtml}</thead>
                <tbody>${bodyHtml}</tbody>
                <tfoot>${footHtml}</tfoot>
            </table>
        </div>`;
    }

    /** Revierte en DineroApp el ingreso a Ahorro Común y la aportación a Fondo Viajes de una paga extra */
    function revertCommonExtraTransfer(pid, mk, itemId) {
        ensurePersonState(pid);
        mk = clampMinMonth(mk || ui.month);
        const entry = state.extraPayments[mk]?.[pid];
        const tr = entry && entry.transferredItems && entry.transferredItems[itemId];
        if (!tr) return false;

        const dineroState = getDineroLiveState();
        const accounts = getCommonAccounts();
        const linkId = `extra-${pid}-${mk}-${itemId}`;
        let changed = false;

        /* 1 · Eliminar movimiento en cuenta de ahorro común y restar su saldo */
        if (dineroState && Array.isArray(dineroState.movements)) {
            const kept = [];
            dineroState.movements.forEach(tx => {
                if (!tx) return;
                const txLinkId = tx.link && typeof tx.link.id === 'string' ? tx.link.id : '';
                const isMatch = (tr.savingsTxId && tx.id === tr.savingsTxId)
                    || (tx.link && tx.link.kind === 'extra-savings-in' && txLinkId === linkId);
                if (isMatch) {
                    changed = true;
                    const accId = tx.accountId || tx.account || tr.savingsAccId;
                    const amt = num(tx.amount, 0);
                    if (accId && amt !== 0) {
                        const acc = accounts.find(a => a.id === accId);
                        if (acc && typeof acc.balance === 'number') {
                            acc.balance = round2(acc.balance - amt);
                        }
                    }
                } else {
                    kept.push(tx);
                }
            });
            if (kept.length !== dineroState.movements.length) {
                dineroState.movements = kept;
            }
        }

        /* 2 · Eliminar aportación en Fondo Viajes (g-trip-fund) y restar su acumulado */
        if (dineroState && Array.isArray(dineroState.goals) && num(tr.tripsAmt, 0) > 0) {
            const tripGoal = dineroState.goals.find(g => g && g.id === 'g-trip-fund');
            if (tripGoal) {
                if (Array.isArray(tripGoal.contributions)) {
                    const beforeLen = tripGoal.contributions.length;
                    if (tr.tripContribId) {
                        tripGoal.contributions = tripGoal.contributions.filter(c => c && c.id !== tr.tripContribId);
                    } else {
                        const personName = getPerson(pid).name;
                        const idx = tripGoal.contributions.findIndex(c =>
                            c && round2(num(c.amount, 0)) === round2(num(tr.tripsAmt, 0))
                            && (!tr.date || c.date === tr.date)
                            && (!c.payer || c.payer === personName)
                        );
                        if (idx !== -1) tripGoal.contributions.splice(idx, 1);
                    }
                    if (tripGoal.contributions.length !== beforeLen) changed = true;
                }
                if (typeof tripGoal.saved === 'number') {
                    tripGoal.saved = Math.max(0, round2(tripGoal.saved - num(tr.tripsAmt, 0)));
                    changed = true;
                }
            }
        }

        if (changed) {
            persistDineroAndAccounts(dineroState, { reason: 'extra-transfer-reverted', pid, month: mk, itemId });
        }
        return changed;
    }

    function resetCommonExtraConfirmation(pid, mk, itemId) {
        ensurePersonState(pid);
        mk = clampMinMonth(mk || ui.month);
        const entry = state.extraPayments[mk]?.[pid];
        if (!entry) return false;

        const revertedInDinero = revertCommonExtraTransfer(pid, mk, itemId);
        if (entry.realItems) delete entry.realItems[itemId];
        if (entry.transferredItems) delete entry.transferredItems[itemId];

        const items = getMonthExtras(pid, mk);
        const remainingReals = items.filter(it => entry.realItems && entry.realItems[it.id] != null);
        if (remainingReals.length > 0) {
            entry.realTotal = round2(
                items.reduce((sumAcc, it) => sumAcc + (entry.realItems[it.id] != null ? num(entry.realItems[it.id], 0) : it.amount), 0)
            );
        } else {
            delete entry.realTotal;
        }
        toast(
            revertedInDinero
                ? `Confirmación de ${getPerson(pid).name} restablecida y movimientos revertidos en Dinero`
                : `Confirmación restablecida para ${getPerson(pid).name}`,
            'info'
        );
        return true;
    }

    function distributeCommonExtra(pid, mk, itemId, amount) {
        ensurePersonState(pid);
        mk = clampMinMonth(mk || ui.month);
        const val = Math.max(0, round2(num(amount)));
        if (!state.extraPayments[mk]) state.extraPayments[mk] = {};
        if (!state.extraPayments[mk][pid]) state.extraPayments[mk][pid] = { realItems: {}, transferredItems: {} };
        if (!state.extraPayments[mk][pid].realItems) state.extraPayments[mk][pid].realItems = {};
        if (!state.extraPayments[mk][pid].transferredItems) state.extraPayments[mk][pid].transferredItems = {};

        /* Si ya estaba confirmada y se modifica el importe real, revierte primero los movimientos anteriores */
        const wasAlreadyTransferred = !!state.extraPayments[mk][pid].transferredItems[itemId];
        if (wasAlreadyTransferred) {
            revertCommonExtraTransfer(pid, mk, itemId);
            delete state.extraPayments[mk][pid].transferredItems[itemId];
        }

        state.extraPayments[mk][pid].realItems[itemId] = val;

        const items = getMonthExtras(pid, mk);
        state.extraPayments[mk][pid].realTotal = round2(
            items.reduce((sumAcc, it) => sumAcc + (state.extraPayments[mk][pid].realItems[it.id] != null ? num(state.extraPayments[mk][pid].realItems[it.id], 0) : it.amount), 0)
        );

        const ex = getExtraDistribution(mk);
        const savingsAmt = round2(val * ex.savings / 100);
        const tripsAmt = round2(val * ex.trips / 100);

        const profile = getProfileForMonth(pid, mk);
        const day = String(profile.extraPayDay || 15).padStart(2, '0');
        const person = getPerson(pid);
        const item = items.find(x => x.id === itemId);
        const date = `${mk}-${day}`;
        const linkId = `extra-${pid}-${mk}-${itemId}`;

        if (item && val > 0) {
            let savingsTxId = null;
            let tripContribId = null;

            /* 1 · Ahorro común (directo a la cuenta de inversión/ahorro común) */
            const savingsAccId = getSavingsAccountId();
            if (savingsAmt > 0 && savingsAccId && window.App && typeof App.registerIncomeMovement === 'function') {
                try {
                    const createdSavings = App.registerIncomeMovement({
                        amount: savingsAmt,
                        date,
                        concept: `${item.label} · ${person.name} → Ahorro Común`,
                        accountId: savingsAccId,
                        link: { kind: 'extra-savings-in', id: linkId }
                    });
                    savingsTxId = createdSavings && (typeof createdSavings === 'string' ? createdSavings : createdSavings.id);
                } catch (err) { /* noop */ }
            }

            /* 2 · Viajes (aportación directa al fondo común de viajes) */
            if (tripsAmt > 0 && window.App && typeof App.addTripSavingsContribution === 'function') {
                try {
                    const updatedGoal = App.addTripSavingsContribution({
                        amount: tripsAmt,
                        date,
                        note: `${item.label} · Viajes`,
                        payer: person.name
                    });
                    if (updatedGoal && Array.isArray(updatedGoal.contributions) && updatedGoal.contributions.length > 0) {
                        tripContribId = updatedGoal.contributions[updatedGoal.contributions.length - 1].id || null;
                    }
                } catch (err) { /* noop */ }
            }

            state.extraPayments[mk][pid].transferredItems[itemId] = {
                date,
                savingsAmt,
                tripsAmt,
                savingsTxId,
                savingsAccId,
                tripContribId
            };
            toast(
                wasAlreadyTransferred
                    ? `Importe real actualizado a ${fmtEur(val)} (${fmtEur(savingsAmt)} a Ahorro y ${fmtEur(tripsAmt)} a Viajes)`
                    : `Extra confirmada: ${fmtEur(savingsAmt)} a Ahorro y ${fmtEur(tripsAmt)} a Viajes`,
                'success'
            );
        }
    }

    function getFilteredChartData() {
        const rawHist = generateHistoryData();
        const targetIds = ui.histFilterPerson === 'both' ? people() : [ui.histFilterPerson];
        const yearFilter = String(ui.histFilterYear || 'all');

        const monthsSet = new Set();
        targetIds.forEach(pid => {
            (rawHist[pid] || []).forEach(entry => {
                if (yearFilter === 'all' || entry.mk.startsWith(yearFilter)) {
                    monthsSet.add(entry.mk);
                }
            });
        });

        const sortedMonths = Array.from(monthsSet).sort();
        return sortedMonths.map(mk => {
            const agg = {
                mk,
                equiparacion: 0,
                extraordinaria: 0,
                bonus: 0,
                savings: 0,
                trips: 0,
                personal: 0,
                monthly: 0,
                byPerson: {}
            };
            targetIds.forEach(pid => {
                const entry = (rawHist[pid] || []).find(item => item.mk === mk);
                if (!entry) return;
                agg.equiparacion = round2(agg.equiparacion + entry.equiparacion);
                agg.extraordinaria = round2(agg.extraordinaria + entry.extraordinaria);
                agg.bonus = round2(agg.bonus + entry.bonus);
                agg.savings = round2(agg.savings + entry.savings);
                agg.trips = round2(agg.trips + entry.trips);
                agg.personal = round2(agg.personal + entry.personal);
                agg.monthly = round2(agg.monthly + entry.monthly);
                agg.byPerson[pid] = entry;
            });
            return agg;
        });
    }

    function renderChartPanelHtml(selectedData, mk) {
        if (!selectedData || !mk) {
            return '<div class="ip-empty">Selecciona un mes en la gráfica para ver el detalle.</div>';
        }
        const totalExtras = round2(selectedData.equiparacion + selectedData.extraordinaria + selectedData.bonus);
        return `
            <div style="font-size:13px;font-weight:800;color:var(--text);margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--border);">
                Detalle · ${monthLabel(mk)}
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;font-size:12px;">
                <div style="display:flex;justify-content:space-between;">
                    <span style="color:var(--text-muted);">Nómina mensual:</span>
                    <strong>${fmtEur(selectedData.monthly)}</strong>
                </div>
                <div style="display:flex;justify-content:space-between;">
                    <span style="color:var(--text-muted);">Total extras mes:</span>
                    <strong style="color:var(--primary);">${fmtEur(totalExtras)}</strong>
                </div>
                ${selectedData.equiparacion > 0 ? `<div style="display:flex;justify-content:space-between;padding-left:8px;font-size:11.5px;">
                    <span style="color:var(--text-muted);">· Equiparación:</span>
                    <span>${fmtEur(selectedData.equiparacion)}</span>
                </div>` : ''}
                ${selectedData.extraordinaria > 0 ? `<div style="display:flex;justify-content:space-between;padding-left:8px;font-size:11.5px;">
                    <span style="color:var(--text-muted);">· Extraordinaria:</span>
                    <span>${fmtEur(selectedData.extraordinaria)}</span>
                </div>` : ''}
                ${selectedData.bonus > 0 ? `<div style="display:flex;justify-content:space-between;padding-left:8px;font-size:11.5px;">
                    <span style="color:var(--text-muted);">· Bonus:</span>
                    <span>${fmtEur(selectedData.bonus)}</span>
                </div>` : ''}
                <div style="border-top:1px dashed var(--border);margin:4px 0;"></div>
                <div style="display:flex;justify-content:space-between;">
                    <span style="color:var(--success);font-weight:600;">● Ahorro:</span>
                    <strong>${fmtEur(selectedData.savings)}</strong>
                </div>
                <div style="display:flex;justify-content:space-between;">
                    <span style="color:var(--info);font-weight:600;">● Viajes:</span>
                    <strong>${fmtEur(selectedData.trips)}</strong>
                </div>
                <div style="display:flex;justify-content:space-between;">
                    <span style="color:var(--warning);font-weight:600;">● Personal:</span>
                    <strong>${fmtEur(selectedData.personal)}</strong>
                </div>
            </div>
        `;
    }

    function updateChartSelectionInPlace(mk) {
        if (!mk) return;
        ui.selectedChartMonth = mk;
        if (!containerEl) return;
        containerEl.querySelectorAll('.ip-chart-col').forEach(col => {
            col.classList.toggle('selected', col.dataset.month === mk);
        });
        const panel = containerEl.querySelector('#ipChartDetailPanel');
        if (panel) {
            const chartData = getFilteredChartData();
            const selectedData = chartData.find(d => d.mk === mk);
            panel.innerHTML = renderChartPanelHtml(selectedData, mk);
        }
    }

    function renderChart() {
        const chartData = getFilteredChartData();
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
                                    <div class="ip-chart-bars" style="transition:none;">
                                        <div class="ip-chart-bar" style="height:${hS}%;background:var(--success);transition:none;"></div>
                                        <div class="ip-chart-bar" style="height:${hT}%;background:var(--info);transition:none;"></div>
                                        <div class="ip-chart-bar" style="height:${hP}%;background:var(--warning);transition:none;"></div>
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
            <div class="ip-chart-panel" id="ipChartDetailPanel">
                ${renderChartPanelHtml(selectedData, ui.selectedChartMonth)}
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
        const effMk = d.startDate && String(d.startDate).length >= 7 ? clampMinMonth(String(d.startDate).slice(0, 7)) : ui.baseMonth;
        const profile = Object.assign({}, getProfileForMonth(d.personId, effMk), d.profile || {});
        const bd = computeSalary(profile, effMk);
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
        const doReset = () => {
            if (done) return; done = true;
            if (opts.onReset) opts.onReset();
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
                ${opts.onReset ? `<button class="btn btn-secondary" style="margin-right:auto;color:var(--danger)" data-action="reset-number">${esc(opts.resetLabel || '↩ Restablecer')}</button>` : ''}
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
            if (e.target.closest('[data-action="reset-number"]')) return doReset();
            if (e.target.closest('[data-action="confirm-number"]')) return commit();
        });
    }

    /** Modal para definir un mes concreto a partir del cual entra en vigor una base de nómina */
    function openBaseEffectiveMonthModal() {
        ensureState();
        const ids = people();
        const defaultTarget = ui.baseMonth > MIN_MONTH ? ui.baseMonth : addMonths(MIN_MONTH, 1);
        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header"><h3 class="ip-modal-title">📅 Definir mes de vigencia de nómina</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group">
                    <label class="ip-input-label">Aplicar a partir de este mes</label>
                    <input class="ip-input" id="bmMonthInput" type="month" min="${MIN_MONTH}" value="${defaultTarget}">
                </div>
                <div class="ip-input-group">
                    <label class="ip-input-label">Persona</label>
                    <select class="ip-input" id="bmPersonSelect">
                        <option value="all">Ambas personas</option>
                        ${ids.map(pid => `<option value="${pid}">${esc(getPerson(pid).name)}</option>`).join('')}
                    </select>
                </div>
                <div class="ip-input-group">
                    <label class="ip-input-label">Plantilla inicial de la base</label>
                    <select class="ip-input" id="bmInitMode">
                        <option value="inherit">Mantener valores vigentes hasta ese mes para editarlos</option>
                        <option value="blank">Empezar base de nómina en blanco (0 €)</option>
                    </select>
                </div>
                <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px;">
                    Los meses anteriores conservarán su base de nómina sin cambios; los cambios que hagas en este mes se propagarán a los meses siguientes.
                </div>
            </div>
            <div class="ip-modal-footer">
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="confirm-base-month">Continuar y editar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);
        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot || e.target.closest('[data-action="close-modal"]')) closeModal();
            if (e.target.closest('[data-action="confirm-base-month"]')) {
                const rawMk = modalRoot.querySelector('#bmMonthInput').value;
                const targetMk = clampMinMonth(rawMk);
                const who = modalRoot.querySelector('#bmPersonSelect').value;
                const initMode = modalRoot.querySelector('#bmInitMode').value;
                const targetIds = who === 'all' ? ids : [who];

                targetIds.forEach(pid => {
                    const baseProf = initMode === 'blank'
                        ? defaultProfile()
                        : getProfileForMonth(pid, targetMk);
                    saveProfileForMonth(pid, targetMk, baseProf);
                });

                ui.baseMonth = targetMk;
                closeModal();
                notify({ reason: 'base-month-defined', month: targetMk });
                toast(`Editando base de nómina vigente desde ${monthLabel(targetMk)}`, 'success');
                render();
            }
        });
    }

    /** Modal propio para configurar la fecha de cobro de la nómina ordinaria (días hábiles o día fijo) */
    function openSalaryPayDateModal(pid) {
        ensurePickerStyles();
        ensurePersonState(pid);
        const person = getPerson(pid);
        const prof = getProfileForMonth(pid, ui.baseMonth);
        const curRule = Object.assign(defaultSalaryPayRule(), prof.salaryPayRule || {});

        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header">
                <h3 class="ip-modal-title">🗓️ Fecha de pago nómina · ${esc(person.name)}</h3>
                <button class="ip-modal-close" data-action="close-modal">×</button>
            </div>
            <div class="ip-modal-body">
                <div class="ip-input-group">
                    <label class="ip-input-label">Regla de cobro respecto al mes presupuestado</label>
                    <select class="ip-input" id="spMode">
                        <option value="prev_penultimate_bd" ${curRule.mode === 'prev_penultimate_bd' ? 'selected' : ''}>Penúltimo día hábil del mes anterior (para presupuesto del mes siguiente)</option>
                        <option value="prev_last_bd" ${curRule.mode === 'prev_last_bd' ? 'selected' : ''}>Último día hábil del mes anterior (para presupuesto del mes siguiente)</option>
                        <option value="prev_offset_bd" ${curRule.mode === 'prev_offset_bd' ? 'selected' : ''}>N días hábiles antes de fin del mes anterior</option>
                        <option value="curr_first_bd" ${curRule.mode === 'curr_first_bd' ? 'selected' : ''}>Primer día hábil del mes</option>
                        <option value="curr_second_bd" ${curRule.mode === 'curr_second_bd' ? 'selected' : ''}>Segundo día hábil del mes</option>
                        <option value="curr_offset_bd" ${curRule.mode === 'curr_offset_bd' ? 'selected' : ''}>N-ésimo día hábil del mes</option>
                        <option value="fixed_prev_day" ${curRule.mode === 'fixed_prev_day' ? 'selected' : ''}>Día fijo del mes anterior</option>
                        <option value="fixed_curr_day" ${curRule.mode === 'fixed_curr_day' ? 'selected' : ''}>Día fijo del mes actual</option>
                    </select>
                </div>

                <div class="ip-input-group" id="spOffsetGroup" style="display:none;">
                    <label class="ip-input-label" id="spOffsetLabel">Número de días hábiles</label>
                    <input class="ip-input" id="spOffsetInput" type="number" min="1" max="20" value="${clamp(int(curRule.offsetDays, 2), 1, 20)}">
                </div>

                <div class="ip-input-group" id="spFixedGroup" style="display:none;">
                    <label class="ip-input-label">Día del mes (1–31)</label>
                    <input class="ip-input" id="spFixedInput" type="number" min="1" max="31" value="${clamp(int(curRule.fixedDay, 1), 1, 31)}">
                </div>

                <div class="ip-pay-preview-box" id="spPreviewBox"></div>
            </div>
            <div class="ip-modal-footer">
                <button class="btn btn-secondary" data-action="close-modal">Cancelar</button>
                <button class="btn btn-primary" data-action="save-salary-pay-date" data-person="${pid}">Guardar</button>
            </div>
        </div>`;
        document.body.appendChild(modalRoot);

        const modeSel = modalRoot.querySelector('#spMode');
        const offsetGrp = modalRoot.querySelector('#spOffsetGroup');
        const offsetLbl = modalRoot.querySelector('#spOffsetLabel');
        const offsetInp = modalRoot.querySelector('#spOffsetInput');
        const fixedGrp = modalRoot.querySelector('#spFixedGroup');
        const fixedInp = modalRoot.querySelector('#spFixedInput');
        const previewBox = modalRoot.querySelector('#spPreviewBox');

        function readDraftRule() {
            return {
                mode: modeSel.value,
                offsetDays: clamp(int(offsetInp.value, 2), 1, 20),
                fixedDay: clamp(int(fixedInp.value, 1), 1, 31)
            };
        }

        function updatePreview() {
            const r = readDraftRule();
            offsetGrp.style.display = (r.mode === 'prev_offset_bd' || r.mode === 'curr_offset_bd') ? 'block' : 'none';
            if (r.mode === 'prev_offset_bd') {
                offsetLbl.textContent = 'Días hábiles antes del último día hábil del mes anterior (1 = penúltimo, 2 = 2 días antes...)';
            } else if (r.mode === 'curr_offset_bd') {
                offsetLbl.textContent = 'Posición de día hábil del mes (1 = 1er día hábil, 2 = 2º día hábil...)';
            }
            fixedGrp.style.display = (r.mode === 'fixed_prev_day' || r.mode === 'fixed_curr_day') ? 'block' : 'none';

            const tempProf = Object.assign({}, prof, { salaryPayRule: r });
            const sampleMonths = [0, 1, 2].map(d => addMonths(ui.baseMonth, d));
            previewBox.innerHTML = `
                <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:var(--text-muted);margin-bottom:6px;">
                    Vista previa · Imputación al presupuesto mensual
                </div>
                ${sampleMonths.map(mk => {
                    const info = computeSalaryPayDate(tempProf, mk);
                    return `<div class="ip-pay-preview-row">
                        <span>Presupuesto <strong>${monthLabel(mk)}</strong></span>
                        <span>Cobro: <strong>${info.display}</strong> <span style="color:var(--text-muted);">(${info.weekday})</span></span>
                    </div>`;
                }).join('')}
            `;
        }

        modeSel.addEventListener('change', updatePreview);
        offsetInp.addEventListener('input', updatePreview);
        fixedInp.addEventListener('input', updatePreview);
        updatePreview();

        modalRoot.addEventListener('click', e => {
            if (e.target === modalRoot || e.target.closest('[data-action="close-modal"]')) closeModal();
            if (e.target.closest('[data-action="save-salary-pay-date"]')) {
                const updated = Object.assign({}, prof, { salaryPayRule: readDraftRule() });
                saveProfileForMonth(pid, ui.baseMonth, updated);
                closeModal();
                notify({ reason: 'salary-pay-date-saved', month: ui.baseMonth });
                render();
            }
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
        const p = getProfileForMonth(pid, ui.baseMonth);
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
                p.deductions = (p.deductions || []).filter(d => d.id !== dedId);
                saveProfileForMonth(pid, ui.baseMonth, p);
                closeModal(); notify({ reason: 'ded-removed', month: ui.baseMonth }); render();
            }
            if (e.target.closest('[data-action="save-ded"]')) {
                const name = modalRoot.querySelector('#dName').value.trim() || 'Deducción';
                const amount = Math.max(0, num(modalRoot.querySelector('#dAmount').value));
                const kind = modalRoot.querySelector('#dKind').value;
                const freq = modalRoot.querySelector('#dFreq').value;
                if (existing) { existing.name = name; existing.amount = amount; existing.kind = kind; existing.freq = freq; }
                else { p.deductions = p.deductions || []; p.deductions.push({ id: uid('ded'), name, amount, kind, freq }); }
                saveProfileForMonth(pid, ui.baseMonth, p);
                closeModal(); notify({ reason: 'ded-saved', month: ui.baseMonth }); render();
            }
        });
    }

    function openExtraConfigModal(pid) {
        ensurePickerStyles();
        ensurePersonState(pid);
        const p = getProfileForMonth(pid, ui.baseMonth);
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
                <div class="ip-input-group"><label class="ip-input-label">Día de pago habitual (pagas extra)</label>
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
                saveProfileForMonth(pid, ui.baseMonth, p);
                closeModal();
                notify({ reason: 'extra-config', month: ui.baseMonth });
                render();
            }
        });
    }

    function openBonusModal(pid, bonusId) {
        ensurePersonState(pid);
        const p = getProfileForMonth(pid, ui.baseMonth);
        const existing = bonusId ? (p.bonuses || []).find(b => b.id === bonusId) : null;
        const defaultBonusDate = `${ui.baseMonth}-15`;
        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal">
            <div class="ip-modal-header"><h3 class="ip-modal-title">${existing ? 'Editar' : 'Añadir'} Bonus</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group"><label class="ip-input-label">Concepto</label><input class="ip-input" id="bName" value="${existing ? esc(existing.name) : ''}" placeholder="Ej. Bonus anual"></div>
                <div class="ip-input-group"><label class="ip-input-label">Fecha de pago aprox.</label><input class="ip-input" id="bDate" type="date" min="${MIN_MONTH}-01" value="${existing ? existing.date : defaultBonusDate}"></div>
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
                saveProfileForMonth(pid, ui.baseMonth, p);
                closeModal(); notify({ reason: 'bonus-removed', month: ui.baseMonth }); render();
            }
            if (e.target.closest('[data-action="save-bonus"]')) {
                const name = modalRoot.querySelector('#bName').value.trim() || 'Bonus';
                let date = modalRoot.querySelector('#bDate').value || defaultBonusDate;
                if (date < `${MIN_MONTH}-01`) date = `${MIN_MONTH}-01`;
                const amount = Math.max(0, num(modalRoot.querySelector('#bAmount').value));
                const irpfDiscount = Math.max(0, num(modalRoot.querySelector('#bIrpf').value));
                if (existing) { existing.name = name; existing.date = date; existing.amount = amount; existing.irpfDiscount = irpfDiscount; }
                else { p.bonuses = p.bonuses || []; p.bonuses.push({ id: uid('bon'), name, date, amount, irpfDiscount }); }
                saveProfileForMonth(pid, ui.baseMonth, p);
                closeModal(); notify({ reason: 'bonus-saved', month: ui.baseMonth }); render();
            }
        });
    }

    function openDraftModal(pid, draftId) {
        ensurePersonState(pid);
        const existing = draftId ? (state.drafts || []).find(d => d.id === draftId) : null;
        const base = existing
            ? Object.assign({}, getProfileForMonth(pid, ui.baseMonth), existing.profile || {})
            : getProfileForMonth(pid, ui.baseMonth);
        const defDate = existing ? existing.startDate : (addMonths(clampMinMonth(monthKey(new Date())), 1) + '-01');
        closeModal();
        modalRoot = document.createElement('div');
        modalRoot.className = 'ip-modal-overlay active';
        modalRoot.innerHTML = `<div class="ip-modal ip-modal-wide">
            <div class="ip-modal-header"><h3 class="ip-modal-title">${existing ? 'Modificar' : 'Nuevo'} Escenario</h3><button class="ip-modal-close" data-action="close-modal">×</button></div>
            <div class="ip-modal-body">
                <div class="ip-input-group"><label class="ip-input-label">Etiqueta</label><input class="ip-input" id="dLabel" value="${esc(existing ? existing.label : '')}" placeholder="Ej. Nuevo trabajo"></div>
                <div class="ip-input-group"><label class="ip-input-label">Fecha de inicio</label><input class="ip-input" id="dStart" type="date" min="${MIN_MONTH}-01" value="${defDate}"></div>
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
                let startDate = modalRoot.querySelector('#dStart').value || defDate;
                if (startDate < `${MIN_MONTH}-01`) startDate = `${MIN_MONTH}-01`;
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

    /* ========================== CONFIRMACIÓN Y REVERSIÓN DE COBROS ========================== */
    function resetMonthlySalaryConfirmation(pid, mk) {
        ensureState();
        mk = clampMinMonth(mk || ui.month);
        const ctrl = state.monthlyControl[mk];
        if (!ctrl) return false;

        /* Elimina los movimientos de presupuesto por cuenta común del mes si ya estaban registrados */
        const rev = revertSharedContributionTransfer(pid, mk);

        if (ctrl.confirmed) delete ctrl.confirmed[pid];
        if (ctrl.real) delete ctrl.real[pid];
        if (ctrl.theoretical) delete ctrl.theoretical[pid];
        if (ctrl.transferred) delete ctrl.transferred[pid];

        const totalDeleted = (rev.removedTxCount || 0) + (rev.removedWalletCount || 0);
        if (totalDeleted > 0) {
            toast(`Cobro de ${getPerson(pid).name} desconfirmado y ${totalDeleted} movimiento(s) de cuentas comunes revertido(s) en Dinero`, 'info');
        } else {
            toast(`Cobro de ${getPerson(pid).name} restablecido; ya puedes modificarlo`, 'info');
        }
        return true;
    }

    function confirmMonthlySalaryAndTransfer(pid, mk, realAmount) {
        ensureState();
        mk = clampMinMonth(mk || ui.month);
        const theo = theoreticalMonthly(pid, mk);
        if (!state.monthlyControl[mk]) state.monthlyControl[mk] = { theoretical: {}, real: {}, confirmed: {}, transferred: {} };
        if (!state.monthlyControl[mk].confirmed) state.monthlyControl[mk].confirmed = {};
        if (!state.monthlyControl[mk].transferred) state.monthlyControl[mk].transferred = {};

        const hadPrevCommonTransfer = !!state.monthlyControl[mk].commonTransferred;
        const val = realAmount != null ? Math.max(0, round2(num(realAmount))) : (
            state.monthlyControl[mk].real[pid] != null ? state.monthlyControl[mk].real[pid] : theo
        );

        state.monthlyControl[mk].theoretical[pid] = theo;
        state.monthlyControl[mk].real[pid] = val;
        state.monthlyControl[mk].confirmed[pid] = true;

        const res = executeSharedContributionTransfer(pid, mk);
        const personName = getPerson(pid).name;
        const accBreakdown = (res.accounts && res.accounts.length)
            ? res.accounts.map(a => `${a.accountName}: ${fmtEur(a.amount)}`).join(' · ')
            : '';
        const distInfo = res.distributedTotal > 0 ? ` · Repartido en presupuesto: ${fmtEur(res.distributedTotal)}` : '';

        if (hadPrevCommonTransfer && realAmount != null) {
            toast(
                `Cobro real de ${personName} actualizado a ${fmtEur(val)} (reparto por equidad actualizado)`,
                'success'
            );
        } else if (res.waitingOther) {
            toast(
                `Cobro de ${personName} (${fmtEur(val)}) confirmado. Pendiente de ${res.pendingNames.join(' y ')} para registrar el reparto en cuentas comunes`,
                'success'
            );
        } else if (res.totalTransferred > 0 && accBreakdown) {
            toast(
                `Ambos cobros confirmados · Cuentas comunes: ${accBreakdown}${distInfo}`,
                'success'
            );
        } else {
            toast(`Cobro confirmado para ${personName}`, 'success');
        }
        return res;
    }

    /* ========================== RENDER PRINCIPAL ========================== */
    let containerEl = null;
    function render(container) {
        if (container) containerEl = container;
        if (!containerEl) return;
        ensureState();

        /* Conserva la posición de desplazamiento horizontal de la gráfica si ya existe */
        const prevChartScroll = containerEl.querySelector('.ip-chart-scroll');
        const savedScrollLeft = prevChartScroll ? prevChartScroll.scrollLeft : null;

        let body = '';
        switch (ui.tab) {
            case 'base': body = renderBase(); break;
            case 'dist': body = renderDist(); break;
            case 'extras': body = renderExtras(); break;
            case 'sim': body = renderSim(); break;
        }
        containerEl.innerHTML = `<div class="ip-wrap">${renderTabs()}<div class="ip-tab-body">${body}</div></div>`;

        const newChartScroll = containerEl.querySelector('.ip-chart-scroll');
        if (newChartScroll) {
            if (savedScrollLeft !== null) {
                newChartScroll.scrollLeft = savedScrollLeft;
            } else if (!ui.chartScrolledOnce) {
                newChartScroll.scrollLeft = newChartScroll.scrollWidth;
                ui.chartScrolledOnce = true;
            }
        }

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
            case 'prev-month': {
                const prev = addMonths(ui.month, -1);
                if (prev >= MIN_MONTH) {
                    ui.month = prev;
                    render();
                }
                break;
            }
            case 'next-month':
                ui.month = addMonths(ui.month, 1);
                render();
                break;
            case 'prev-base-month': {
                const prev = addMonths(ui.baseMonth, -1);
                if (prev >= MIN_MONTH) {
                    ui.baseMonth = prev;
                    render();
                }
                break;
            }
            case 'next-base-month':
                ui.baseMonth = addMonths(ui.baseMonth, 1);
                render();
                break;
            case 'define-base-month':
                openBaseEffectiveMonthModal();
                break;
            case 'remove-base-version': {
                if (pid && ui.baseMonth > MIN_MONTH && state.profileVersions && state.profileVersions[pid]) {
                    openConfirmModal(`¿Eliminar la base específica de ${monthLabel(ui.baseMonth)} para ${getPerson(pid).name} y heredar la del mes anterior?`, () => {
                        delete state.profileVersions[pid][ui.baseMonth];
                        const currentMk = clampMinMonth(monthKey(new Date()));
                        state.profiles[pid] = getProfileForMonth(pid, currentMk);
                        notify({ reason: 'base-version-removed', month: ui.baseMonth });
                        render();
                    });
                }
                break;
            }
            case 'edit-salary-pay-date':
                e.stopPropagation();
                openSalaryPayDateModal(pid);
                break;
            case 'edit-number': {
                e.stopPropagation();
                const isMonthlyReal = target.dataset.field === 'monthlyReal';
                const canReset = isMonthlyReal && target.dataset.canReset === '1';
                openNumberModal({
                    label: target.dataset.label,
                    value: target.dataset.value,
                    suffix: target.dataset.suffix || '',
                    hint: isMonthlyReal
                        ? 'Puedes modificar el cobro real tantas veces como necesites o restablecerlo para volver a la nómina teórica.'
                        : '',
                    onReset: canReset ? () => {
                        resetMonthlySalaryConfirmation(pid, ui.month);
                        notify({ reason: 'month-reset', pid, month: ui.month });
                        render();
                    } : null,
                    resetLabel: '↩ Restablecer',
                    onSave: val => applyNumericField(target.dataset.field, pid, val)
                });
                break;
            }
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
                updateChartSelectionInPlace(target.dataset.month);
                break;

            /* Confirmar cobro mensual o echar marcha atrás si ya estaba confirmado */
            case 'tick-month': {
                const ctrl = state.monthlyControl[ui.month];
                const isConfirmed = !!(ctrl && ctrl.confirmed && ctrl.confirmed[pid]);
                if (isConfirmed) {
                    openConfirmModal(`¿Desconfirmar el cobro de ${getPerson(pid).name} en ${monthLabel(ui.month)} y restablecer su importe real para poder modificarlo?`, () => {
                        resetMonthlySalaryConfirmation(pid, ui.month);
                        notify({ reason: 'month-untick', pid, month: ui.month });
                        render();
                    });
                } else {
                    confirmMonthlySalaryAndTransfer(pid, ui.month);
                    notify({ reason: 'month-tick', pid, month: ui.month });
                    render();
                }
                break;
            }

            /* Confirmar extra/bonus o echar marcha atrás si ya estaba confirmado */
            case 'tick-extra-item': {
                const itemId = target.dataset.item;
                const theo = num(target.dataset.theo);
                const ov = (state.extraPayments[ui.month]?.[pid]?.realItems || {})[itemId];
                if (ov != null) {
                    openConfirmModal(`¿Desconfirmar esta paga extra de ${getPerson(pid).name} y restablecer su importe real?`, () => {
                        resetCommonExtraConfirmation(pid, ui.month, itemId);
                        notify({ reason: 'extra-item-untick', pid, month: ui.month, itemId });
                        render();
                    });
                } else {
                    distributeCommonExtra(pid, ui.month, itemId, theo);
                    notify({ reason: 'extra-item-tick', pid, month: ui.month, itemId });
                    render();
                }
                break;
            }

            case 'edit-extra-item-real': {
                e.stopPropagation();
                const itemId = target.dataset.item;
                const theo = num(target.dataset.theo, 0);
                const hasExistingReal = target.dataset.real !== '' && target.dataset.real != null;
                const initialVal = hasExistingReal ? num(target.dataset.real, theo) : theo;
                openNumberModal({
                    label: `Real ${target.dataset.label || 'Paga Extra'} (${getPerson(pid).name})`,
                    value: initialVal,
                    hint: 'Introduce el importe neto real cobrado. Si te equivocas, puedes volver a editarlo o restablecerlo.',
                    onReset: hasExistingReal ? () => {
                        resetCommonExtraConfirmation(pid, ui.month, itemId);
                        notify({ reason: 'extra-item-reset', pid, month: ui.month, itemId });
                        render();
                    } : null,
                    resetLabel: '↩ Restablecer',
                    onSave: val => {
                        distributeCommonExtra(pid, ui.month, itemId, val);
                        notify({ reason: 'extra-item-real', pid, month: ui.month, itemId });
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
                    const effMk = d.startDate && String(d.startDate).length >= 7 ? clampMinMonth(String(d.startDate).slice(0, 7)) : ui.baseMonth;
                    openConfirmModal(`¿Aplicar el escenario «${d.label}» a la nómina desde ${monthLabel(effMk)}?`, () => {
                        const currentProf = getProfileForMonth(d.personId, effMk);
                        if (!d.beforeProfile) d.beforeProfile = JSON.parse(JSON.stringify(currentProf));
                        d.appliedMonth = effMk;
                        const nextProf = Object.assign({}, currentProf, d.profile);
                        saveProfileForMonth(d.personId, effMk, nextProf);
                        d.applied = true;
                        notify({ reason: 'draft-applied', month: effMk });
                        render();
                    });
                }
                break;
            }
            case 'revert-draft': {
                const d = state.drafts.find(x => x.id === id);
                if (d && d.beforeProfile) {
                    const effMk = clampMinMonth(d.appliedMonth || ui.baseMonth);
                    openConfirmModal(`¿Revertir el escenario «${d.label}» en ${monthLabel(effMk)} a la nómina anterior?`, () => {
                        saveProfileForMonth(d.personId, effMk, d.beforeProfile);
                        d.applied = false;
                        delete d.beforeProfile;
                        delete d.appliedMonth;
                        notify({ reason: 'draft-reverted', month: effMk });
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
            const p = getProfileForMonth(pid, ui.baseMonth);
            if (!p) return;
            let val = target.value;
            if (field === 'paysPerYear') val = int(val, 12);
            p[field] = val;
            saveProfileForMonth(pid, ui.baseMonth, p);
            notify({ reason: 'profile-changed', month: ui.baseMonth });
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
            case 'grossAnnual': {
                const p = getProfileForMonth(pid, ui.baseMonth);
                p.grossAnnual = Math.max(0, num(val));
                saveProfileForMonth(pid, ui.baseMonth, p);
                break;
            }
            case 'socialSecurityPct': {
                const p = getProfileForMonth(pid, ui.baseMonth);
                p.socialSecurityPct = clamp(val, 0, 100);
                saveProfileForMonth(pid, ui.baseMonth, p);
                break;
            }
            case 'irpfPercent': {
                const p = getProfileForMonth(pid, ui.baseMonth);
                p.irpfMode = 'manual';
                p.irpfPercent = clamp(val, 0, 100);
                saveProfileForMonth(pid, ui.baseMonth, p);
                break;
            }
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
                const cur = getExtraDistribution(ui.month);
                const s = clamp(val, 0, 100);
                const t = (s + cur.trips > 100) ? round2(100 - s) : cur.trips;
                if (!state.extraDistributionByMonth) state.extraDistributionByMonth = {};
                state.extraDistributionByMonth[ui.month] = { savings: s, trips: t };
                state.extraDistribution = { savings: s, trips: t };
                break;
            }
            case 'extraTrips': {
                const cur = getExtraDistribution(ui.month);
                const t = clamp(val, 0, 100);
                const s = (cur.savings + t > 100) ? round2(100 - t) : cur.savings;
                if (!state.extraDistributionByMonth) state.extraDistributionByMonth = {};
                state.extraDistributionByMonth[ui.month] = { savings: s, trips: t };
                state.extraDistribution = { savings: s, trips: t };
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