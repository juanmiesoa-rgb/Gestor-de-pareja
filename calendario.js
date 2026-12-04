/* =============================================================================
   CALENDARIO.JS · v5 — Calendario financiero conectado al puente App y Dinero
   -----------------------------------------------------------------------------
   · Selector superior de dos modos (excluyentes):
       1. "Importes pendientes" (por defecto): muestra únicamente ingresos y
          gastos pendientes de cobro/pago (Dinero, Ingresos, Presupuesto, Viajes,
          Transferencias y eventos manuales previstos).
       2. "Historial de movimientos": muestra los movimientos ya realizados /
          confirmados / registrados.
   · Vistas conservadas: Mes · Semana · Agenda (30 días)
   · Panel derecho al pinchar en un día:
       - KPIs del día (Ingresos y Gastos del modo activo)
       - Tarjeta "Dinero disponible" en la fecha seleccionada con el saldo
         disponible individual de cada tarjeta / cuenta bancaria
       - Desglose detallado de gastos e ingresos del día seleccionado
   · Modal de detalle con todas las acciones contextuales originales
   · Listener app:module-changed → re-render automático
   ============================================================================= */
const CalendarApp = (function () {
    'use strict';

    /* =========================== ESTADO =========================== */
    const state = {
        currentDate: new Date(),
        selectedDate: null,
        currentView: 'mes',        // 'mes' | 'semana' | 'agenda'
        currentMode: 'pendientes'  // 'pendientes' | 'historial'
    };

    let containerEl = null;
    let listenersBound = false;

    /* =========================== UTILIDADES FECHA Y FORMATO =========================== */
    const pad = n => String(n).padStart(2, '0');
    const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const fromISO = iso => new Date(iso + 'T00:00:00');
    const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
    const addMonths = (d, n) => {
        const r = new Date(d);
        const day = r.getDate();
        r.setMonth(r.getMonth() + n);
        if (r.getDate() !== day) r.setDate(0);
        return r;
    };
    const startOfMonth = d => new Date(d.getFullYear(), d.getMonth(), 1);
    const endOfMonth = d => new Date(d.getFullYear(), d.getMonth() + 1, 0);
    const startOfWeek = d => { const r = new Date(d); const wd = (r.getDay() + 6) % 7; return addDays(r, -wd); };
    const todayISO = () => toISO(new Date());
    const round2 = n => Math.round((Number(n) || 0) * 100) / 100;

    /* Ajuste al siguiente día hábil si cae en fin de semana (misma regla que Dinero) */
    function nextBusinessDay(iso) {
        if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
        const d = fromISO(iso);
        if (isNaN(d.getTime())) return iso;
        const dow = d.getDay();
        if (dow === 6) d.setDate(d.getDate() + 2);
        else if (dow === 0) d.setDate(d.getDate() + 1);
        return toISO(d);
    }

    function advancePeriodDate(iso, period) {
        if (!iso) return '';
        const d = fromISO(iso);
        if (isNaN(d.getTime())) return '';
        switch (period) {
            case 'weekly': return toISO(addDays(d, 7));
            case 'biweekly': return toISO(addDays(d, 14));
            case 'bimonthly': return toISO(addMonths(d, 2));
            case 'quarterly': return toISO(addMonths(d, 3));
            case 'semiannual': return toISO(addMonths(d, 6));
            case 'annual': return toISO(addMonths(d, 12));
            case 'monthly':
            default:
                return toISO(addMonths(d, 1));
        }
    }

    const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
    const WEEKDAYS_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

    const fmtMonthYear = d => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    const fmtDayLong = iso => {
        const d = fromISO(iso);
        return `${WEEKDAYS[(d.getDay() + 6) % 7]}, ${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;
    };
    const fmtAmount = n => (n == null || isNaN(n)) ? '—'
        : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(n);
    const fmtAmountShort = n => new Intl.NumberFormat('es-ES', {
        style: 'currency', currency: 'EUR', maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2
    }).format(Math.abs(n));
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));

    /* Renderizado seguro de icono: emoji o URL de imagen */
    function isIconUrl(value) {
        if (value == null || value === '') return false;
        const s = String(value).trim();
        return /^(https?:|data:image\/|blob:|\/|\.\.?\/)/i.test(s);
    }

    function stripUrlFromText(text) {
        return String(text == null ? '' : text)
            .replace(/(?:https?:\/\/|data:image\/|blob:)[^\s]+/gi, '')
            .replace(/\s{2,}/g, ' ')
            .trim();
    }

    function renderIcon(value, size, fallback) {
        const fb = fallback !== undefined ? fallback : '💳';
        if (value == null || value === '') return fb;
        const s = String(value).trim();
        const sz = size || 15;
        if (isIconUrl(s)) {
            return `<img src="${esc(s)}" alt="" onerror="this.style.display='none'" style="width:${sz}px;height:${sz}px;object-fit:contain;vertical-align:middle;border-radius:4px;display:inline-block;flex-shrink:0">`;
        }
        return esc(s);
    }

    /* Resuelve el icono (emoji o URL) de una categoría / subcategoría / entidad */
    function resolveCategoryIcon(item, dinero) {
        if (!item) return '';
        if (item.icon) return String(item.icon).trim();
        if (item.emoji) return String(item.emoji).trim();

        const catSources = [];
        if (window.App && App.data && Array.isArray(App.data.categories)) {
            catSources.push(...App.data.categories);
        }
        if (dinero && Array.isArray(dinero.categories)) {
            catSources.push(...dinero.categories);
        }

        const subId = item.subcategoryId || item.subCategoryId || item.subId;
        const catId = item.categoryId || item.category;

        if (subId) {
            for (const cat of catSources) {
                const subs = Array.isArray(cat.subcategories) ? cat.subcategories : [];
                const foundSub = subs.find(sc => sc.id === subId || sc.name === subId);
                if (foundSub && (foundSub.icon || foundSub.emoji)) {
                    return String(foundSub.icon || foundSub.emoji).trim();
                }
            }
        }
        if (catId) {
            const foundCat = catSources.find(c => c.id === catId || c.name === catId);
            if (foundCat) {
                if (subId && Array.isArray(foundCat.subcategories)) {
                    const foundSub = foundCat.subcategories.find(sc => sc.id === subId || sc.name === subId);
                    if (foundSub && (foundSub.icon || foundSub.emoji)) {
                        return String(foundSub.icon || foundSub.emoji).trim();
                    }
                }
                if (foundCat.icon || foundCat.emoji) {
                    return String(foundCat.icon || foundCat.emoji).trim();
                }
            }
        }
        return '';
    }

    function getPersonName(pid) {
        const p = ((window.App && App.data && App.data.profiles) || []).find(x => x.id === pid);
        return p ? p.name : pid;
    }

    function ensureStructures() {
        if (!window.App || !App.data) return;
        if (!Array.isArray(App.data.calendarEvents)) App.data.calendarEvents = [];
        if (!Array.isArray(App.data.transfers)) App.data.transfers = [];
    }

    /* =========================== CUENTAS / TARJETAS =========================== */
    function getAccountsList() {
        if (window.App && typeof App.getAccounts === 'function') {
            return App.getAccounts() || [];
        }
        return (window.App && App.data && Array.isArray(App.data.accounts)) ? App.data.accounts : [];
    }

    function buildAccountIndex() {
        const list = getAccountsList();
        const byId = new Map();
        const byName = new Map();
        list.forEach(a => {
            if (a.id) byId.set(a.id, a);
            if (a.name) byName.set(String(a.name).trim().toLowerCase(), a);
        });
        return { list, byId, byName };
    }

    function resolveAccountObj(item, accIndex) {
        if (!item) return null;
        const idx = accIndex || buildAccountIndex();
        const byIdAcc = (item.accountId && idx.byId.has(item.accountId))
            ? idx.byId.get(item.accountId)
            : null;
        let byNameAcc = null;
        const rawName = item.accountName || item.account || '';
        if (rawName) {
            const needle = String(rawName).trim().toLowerCase();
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

    function resolveSubWalletAccount(parentWallet, sub, accIndex) {
        const idx = accIndex || buildAccountIndex();
        if (sub && (sub.accountId || sub.accountName)) {
            const own = resolveAccountObj(sub, idx);
            if (own) return own;
        }
        return resolveAccountObj(parentWallet, idx);
    }

    /* =========================== ESTILOS DEL CALENDARIO =========================== */
    function moduleCSS() {
        return `
        .cal-mode-switch {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            background: var(--bg);
            border: 1px solid var(--border);
            border-radius: 10px;
            padding: 3px;
        }
        .cal-mode-btn {
            border: none;
            background: transparent;
            color: var(--text-secondary);
            font-size: 12px;
            font-weight: 700;
            padding: 6px 12px;
            border-radius: 7px;
            cursor: pointer;
            font-family: inherit;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            transition: all .15s ease;
            white-space: nowrap;
        }
        .cal-mode-btn:hover:not(.active) {
            color: var(--text);
            background: color-mix(in srgb, var(--border-light) 70%, transparent);
        }
        .cal-mode-btn.active.mode-pendientes {
            background: #f59e0b;
            color: #fff;
            box-shadow: 0 2px 6px rgba(245, 158, 11, .32);
        }
        .cal-mode-btn.active.mode-historial {
            background: var(--primary);
            color: #fff;
            box-shadow: 0 2px 6px color-mix(in srgb, var(--primary) 35%, transparent);
        }
        .cal-toolbar-controls {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
        }
        .cal-cards-list {
            display: flex;
            flex-direction: column;
            gap: 6px;
            margin-top: 10px;
            padding-top: 10px;
            border-top: 1px dashed var(--border);
        }
        .cal-card-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 6px 8px;
            border-radius: 8px;
            background: var(--bg-card);
            border: 1px solid var(--border-light);
            font-size: 12px;
        }
        .cal-card-left {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            min-width: 0;
            flex: 1;
        }
        .cal-card-icon {
            width: 22px;
            height: 22px;
            border-radius: 6px;
            background: var(--bg);
            border: 1px solid var(--border);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 12px;
            flex-shrink: 0;
        }
        .cal-card-name {
            font-weight: 700;
            color: var(--text);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .cal-card-right {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;
            font-variant-numeric: tabular-nums;
        }
        .cal-card-delta {
            font-size: 10px;
            font-weight: 800;
            padding: 1px 5px;
            border-radius: 999px;
        }
        .cal-card-delta.pos {
            background: color-mix(in srgb, var(--success) 14%, transparent);
            color: var(--success);
        }
        .cal-card-delta.neg {
            background: color-mix(in srgb, var(--danger) 14%, transparent);
            color: var(--danger);
        }
        .cal-card-bal {
            font-weight: 800;
            font-size: 12.5px;
            color: var(--text);
        }
        .cal-card-bal.neg {
            color: var(--danger);
        }
        .cal-card-amounts {
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            gap: 1px;
        }
        .cal-card-sub {
            font-size: 10px;
            font-weight: 600;
            color: var(--text-muted);
            white-space: nowrap;
        }
        .cal-bal-sub {
            font-size: 10.5px;
            font-weight: 600;
            color: var(--text-muted);
            margin-top: 2px;
        }
        .cal-bal-breakdown {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;
            margin-top: 10px;
        }
        .cal-bal-pill {
            background: var(--bg-card);
            border: 1px solid var(--border-light);
            border-radius: 8px;
            padding: 6px 8px;
            text-align: left;
        }
        .cal-bal-pill-lbl {
            font-size: 9.5px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: .3px;
            color: var(--text-muted);
            line-height: 1.2;
        }
        .cal-bal-pill-sub {
            font-size: 9px;
            color: var(--text-muted);
            margin-bottom: 2px;
        }
        .cal-bal-pill-val {
            font-size: 12.5px;
            font-weight: 800;
            color: var(--text);
            font-variant-numeric: tabular-nums;
        }
        .cal-bal-pill-val.neg {
            color: var(--danger);
        }
        .cal-bal-pill-val.pos {
            color: var(--success);
        }
        .cal-bal-pill-val.muted {
            color: var(--text-secondary);
        }
        .cal-chip-icon {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }
        .cal-sidebar-section-title {
            font-size: 10.5px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: .5px;
            color: var(--text-muted);
            padding: 10px 14px 4px;
            display: flex;
            align-items: center;
            justify-content: space-between;
        }
        .cal-acc-tag {
            display: inline-flex;
            align-items: center;
            gap: 3px;
            padding: 1px 6px;
            border-radius: 5px;
            background: var(--bg);
            border: 1px solid var(--border);
            font-size: 10px;
            font-weight: 700;
            color: var(--text-secondary);
        }
        `;
    }

    /* =========================== INGRESOS · LECTURA VIA PUENTE =========================== */
    /**
     * Nóminas, pagas extra y bonus con fecha.
     * Clasifica cada partida en 'pendientes' (previsto) o 'historial' (confirmado/realizado).
     */
    function getIncomeEvents(startISO, endISO, accIndex) {
        const ing = (window.App && typeof App.getIngresosData === 'function') ? App.getIngresosData() : null;
        if (!ing || !ing.profiles) return [];

        const events = [];
        const peopleIds = ((window.App && App.data && App.data.profiles) || []).map(p => p.id);
        const defaultAcc = accIndex && accIndex.list.length > 0 ? accIndex.list[0] : null;

        peopleIds.forEach(pid => {
            const profile = ing.profiles[pid];
            if (!profile || !profile.grossAnnual) return;
            const payDay = String(profile.extraPayDay || 15).padStart(2, '0');
            const profAcc = resolveAccountObj(profile, accIndex) || defaultAcc;

            const start = fromISO(startISO);
            const end = fromISO(endISO);
            let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
            const endMonth = new Date(end.getFullYear(), end.getMonth(), 1);

            while (cursor <= endMonth) {
                const mk = `${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}`;
                const payDate = `${mk}-${payDay}`;

                if (payDate >= startISO && payDate <= endISO) {
                    /* 1. Nómina mensual */
                    const sal = (window.App && typeof App.getSalary === 'function')
                        ? App.getSalary(pid, mk) : null;
                    if (sal) {
                        const ctrl = ing.monthlyControl && ing.monthlyControl[mk];
                        const isConfirmed = !!(ctrl && ctrl.confirmed && ctrl.confirmed[pid]);
                        const confirmedAccId = ctrl && ctrl.accountId && ctrl.accountId[pid];
                        const targetAcc = (confirmedAccId && accIndex && accIndex.byId.get(confirmedAccId)) || profAcc;

                        events.push({
                            id: `ing-salary-${pid}-${mk}`,
                            source: 'ingresos',
                            type: 'ingreso',
                            bucket: isConfirmed ? 'historial' : 'pendientes',
                            icon: '💼',
                            title: `Nómina ${MONTHS[cursor.getMonth()]} · ${getPersonName(pid)}`,
                            date: payDate,
                            time: '',
                            person: pid,
                            isFinancial: true,
                            amount: (isConfirmed && sal.real != null) ? sal.real : sal.theoretical,
                            status: isConfirmed ? 'registrado' : 'previsto',
                            accountId: targetAcc ? targetAcc.id : null,
                            accountName: targetAcc ? targetAcc.name : '',
                            accountIcon: targetAcc ? targetAcc.icon : '',
                            originSection: 'ingresos-personales',
                            originId: `salary-${pid}-${mk}`
                        });
                    }

                    /* 2. Paga extra (si el mes está incluido en extraDates) */
                    const monthMM = pad(cursor.getMonth() + 1);
                    const hasExtra = (profile.extraDates || []).includes(monthMM);
                    if (hasExtra && window.App && typeof App.getMonthExtras === 'function') {
                        const items = App.getMonthExtras(pid, mk) || [];
                        const extraItem = items.find(x => x.type === 'extraordinaria');
                        if (extraItem && extraItem.amount > 0) {
                            const confirmedAmt =
                                ing.extraPayments &&
                                ing.extraPayments[mk] &&
                                ing.extraPayments[mk][pid] &&
                                ing.extraPayments[mk][pid].realItems &&
                                ing.extraPayments[mk][pid].realItems[extraItem.id];
                            const isExtraConfirmed = confirmedAmt != null;
                            events.push({
                                id: `ing-extra-${pid}-${mk}`,
                                source: 'ingresos',
                                type: 'ingreso',
                                bucket: isExtraConfirmed ? 'historial' : 'pendientes',
                                icon: '🎁',
                                title: `Paga extra · ${getPersonName(pid)}`,
                                date: payDate,
                                time: '',
                                person: pid,
                                isFinancial: true,
                                amount: isExtraConfirmed ? confirmedAmt : extraItem.amount,
                                status: isExtraConfirmed ? 'registrado' : 'previsto',
                                accountId: profAcc ? profAcc.id : null,
                                accountName: profAcc ? profAcc.name : '',
                                accountIcon: profAcc ? profAcc.icon : '',
                                originSection: 'ingresos-personales',
                                originId: `extra-${pid}-${mk}-${extraItem.id}`
                            });
                        }
                    }
                }
                cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
            }

            /* 3. Bonus con fecha */
            (profile.bonuses || []).forEach(b => {
                if (!b.date || b.date < startISO || b.date > endISO) return;
                const amount = Math.max(0, Number(b.amount) - Number(b.irpfDiscount || 0));
                if (amount <= 0) return;
                const isBonusConfirmed = !!(b.confirmed || b.status === 'registrado');
                events.push({
                    id: `ing-bonus-${b.id}`,
                    source: 'ingresos',
                    type: 'ingreso',
                    bucket: isBonusConfirmed ? 'historial' : 'pendientes',
                    icon: '✨',
                    title: `Bonus · ${stripUrlFromText(b.name)} (${getPersonName(pid)})`,
                    date: b.date,
                    time: '',
                    person: pid,
                    isFinancial: true,
                    amount,
                    status: isBonusConfirmed ? 'registrado' : 'previsto',
                    accountId: profAcc ? profAcc.id : null,
                    accountName: profAcc ? profAcc.name : '',
                    accountIcon: profAcc ? profAcc.icon : '',
                    originSection: 'ingresos-personales',
                    originId: b.id
                });
            });
        });

        return events;
    }

    /* =========================== AGREGACIÓN GENERAL =========================== */
    /**
     * Recopila todos los eventos en [startISO, endISO] etiquetados con:
     *   · bucket: 'pendientes' | 'historial'
     *   · accountId / accountName: tarjeta o cuenta bancaria asociada
     *   · icon: emoji o URL de icono de categoría / subcategoría / wallet
     */
    function getAllEvents(startISO, endISO) {
        ensureStructures();
        const raw = [];
        const accIndex = buildAccountIndex();
        const inRange = d => !!d && d >= startISO && d <= endISO;
        const dinero = (window.App && typeof App.getDineroData === 'function')
            ? App.getDineroData()
            : null;

        /* -- 1 · Eventos manuales del calendario -- */
        (App.data.calendarEvents || []).forEach(ev => {
            if (!inRange(ev.date)) return;
            const isFin = ev.type === 'ingreso' || ev.type === 'gasto';
            const isDone = ev.status === 'registrado' || ev.status === 'completado' || ev.status === 'pagado';
            const acc = resolveAccountObj(ev, accIndex);
            raw.push({
                id: ev.id,
                source: 'manual',
                type: ev.type || 'manual',
                bucket: isDone ? 'historial' : 'pendientes',
                icon: resolveCategoryIcon(ev, dinero),
                title: stripUrlFromText(ev.title),
                date: ev.date,
                time: ev.time || '',
                person: ev.person,
                status: ev.status || (isDone ? 'registrado' : 'previsto'),
                notes: ev.notes,
                isFinancial: isFin,
                amount: isFin && ev.amount != null
                    ? (ev.type === 'ingreso' ? 1 : -1) * Math.abs(Number(ev.amount))
                    : null,
                accountId: acc ? acc.id : (ev.accountId || null),
                accountName: acc ? acc.name : (ev.accountName || ''),
                accountIcon: acc ? acc.icon : '',
                originSection: 'manual',
                originId: ev.id
            });
        });

        /* -- 2 · Presupuesto común (gastos previstos/pendientes vs. registrados) -- */
        (App.data.expenses || []).forEach(exp => {
            if (!inRange(exp.date)) return;
            if (exp.status === 'archivado' || exp.status === 'aportacion') return;
            if (!['previsto', 'pendiente', 'registrado'].includes(exp.status)) return;
            const isDone = exp.status === 'registrado';
            const acc = resolveAccountObj(exp, accIndex);
            raw.push({
                id: 'exp-' + exp.id,
                source: 'presupuesto',
                type: 'gasto',
                bucket: isDone ? 'historial' : 'pendientes',
                icon: resolveCategoryIcon(exp, dinero),
                title: stripUrlFromText(exp.concept || 'Gasto'),
                date: exp.date,
                time: '',
                person: exp.person,
                status: exp.status,
                notes: exp.notes || '',
                categoryId: exp.categoryId,
                subcategoryId: exp.subcategoryId,
                isFinancial: true,
                amount: -Math.abs(Number(exp.amount) || 0),
                accountId: acc ? acc.id : (exp.accountId || null),
                accountName: acc ? acc.name : (exp.account || ''),
                accountIcon: acc ? acc.icon : '',
                originSection: 'presupuesto-comun',
                originId: exp.id
            });
        });

        /* -- 3 · Módulo Dinero (todas las entidades con fecha: pendientes + historial) -- */
        if (dinero) {
            const recordedMovementLinks = new Set();
            (dinero.movements || []).forEach(m => {
                if (m.link && m.link.kind) {
                    if (m.link.id) recordedMovementLinks.add(`${m.link.kind}:${m.link.id}`);
                    if (m.link.paymentId) recordedMovementLinks.add(`loan-pay:${m.link.paymentId}`);
                    if (m.link.historyId) recordedMovementLinks.add(`rec-hist:${m.link.historyId}`);
                    if (m.link.contribId) recordedMovementLinks.add(`goal-contrib:${m.link.contribId}`);
                    if (m.link.entryId) recordedMovementLinks.add(`debt-entry:${m.link.entryId}`);
                    if (m.link.wmId) recordedMovementLinks.add(`wallet-wm:${m.link.wmId}`);
                }
            });

            /* 3.1 Compromisos puntuales (commitments) */
            (dinero.commitments || []).forEach(c => {
                const acc = resolveAccountObj(c, accIndex);
                const cIcon = resolveCategoryIcon(c, dinero);
                if (!c.executed) {
                    if (!inRange(c.dueDate)) return;
                    raw.push({
                        id: 'din-cm-' + c.id,
                        source: 'dinero',
                        type: 'gasto',
                        bucket: 'pendientes',
                        icon: cIcon,
                        title: stripUrlFromText(c.name || 'Compromiso'),
                        date: c.dueDate,
                        time: '',
                        isFinancial: true,
                        amount: -Math.abs(Number(c.amount) || 0),
                        status: 'pendiente',
                        notes: c.note || '',
                        accountId: acc ? acc.id : (c.accountId || null),
                        accountName: acc ? acc.name : '',
                        accountIcon: acc ? acc.icon : '',
                        originSection: 'mi-dinero',
                        originId: c.id,
                        entityKind: 'commitment'
                    });
                } else if (inRange(c.dueDate) && !recordedMovementLinks.has(`commitment:${c.id}`)) {
                    raw.push({
                        id: 'din-cm-done-' + c.id,
                        source: 'dinero',
                        type: 'gasto',
                        bucket: 'historial',
                        icon: cIcon,
                        title: stripUrlFromText(c.name || 'Compromiso'),
                        date: c.dueDate,
                        time: '',
                        isFinancial: true,
                        amount: -Math.abs(Number(c.amount) || 0),
                        status: 'registrado',
                        notes: c.note || '',
                        accountId: acc ? acc.id : (c.accountId || null),
                        accountName: acc ? acc.name : '',
                        accountIcon: acc ? acc.icon : '',
                        originSection: 'mi-dinero',
                        originId: c.id,
                        entityKind: 'commitment'
                    });
                }
            });

            /* 3.2 Pagos recurrentes y suscripciones (recurring) */
            (dinero.recurring || []).forEach(r => {
                const acc = resolveAccountObj(r, accIndex);
                const rIcon = resolveCategoryIcon(r, dinero);
                const rTitle = stripUrlFromText(r.name || 'Suscripción');
                const amt = Math.abs(Number(r.amount) || 0);

                // Pendientes: proyectar ocurrencias periódicas dentro de [startISO, endISO]
                if (r.active && r.nextDate && amt > 0) {
                    let dt = r.nextDate;
                    let guard = 0;
                    while (dt && dt <= endISO && guard < 60) {
                        if (dt >= startISO) {
                            raw.push({
                                id: guard === 0 ? `din-rc-${r.id}` : `din-rc-${r.id}-${guard}`,
                                source: 'dinero',
                                type: 'gasto',
                                bucket: 'pendientes',
                                icon: rIcon,
                                title: rTitle,
                                date: dt,
                                time: '',
                                isFinancial: true,
                                amount: -amt,
                                status: 'previsto',
                                accountId: acc ? acc.id : (r.accountId || null),
                                accountName: acc ? acc.name : (r.accountName || ''),
                                accountIcon: acc ? acc.icon : '',
                                originSection: 'mi-dinero',
                                originId: r.id,
                                entityKind: 'recurring'
                            });
                        }
                        const nextDt = advancePeriodDate(dt, r.period || 'monthly');
                        if (!nextDt || nextDt <= dt) break;
                        dt = nextDt;
                        guard++;
                    }
                }

                // Historial: cobros ya ejecutados en r.history
                (r.history || []).forEach(h => {
                    if (!inRange(h.date)) return;
                    if (recordedMovementLinks.has(`rec-hist:${h.id}`)) return;
                    raw.push({
                        id: 'din-rc-hist-' + (h.id || `${r.id}-${h.date}`),
                        source: 'dinero',
                        type: 'gasto',
                        bucket: 'historial',
                        icon: rIcon,
                        title: rTitle + (h.note ? ` · ${stripUrlFromText(h.note)}` : ''),
                        date: h.date,
                        time: '',
                        isFinancial: true,
                        amount: -Math.abs(Number(h.amount != null ? h.amount : amt)),
                        status: 'registrado',
                        accountId: acc ? acc.id : (r.accountId || null),
                        accountName: acc ? acc.name : (r.accountName || ''),
                        accountIcon: acc ? acc.icon : '',
                        originSection: 'mi-dinero',
                        originId: r.id,
                        entityKind: 'recurring'
                    });
                });
            });

            /* 3.3 Préstamos (loans: cuotas pendientes proyectadas + cuotas pagadas en historial) */
            (dinero.loans || []).forEach(l => {
                const acc = resolveAccountObj(l, accIndex);
                const lIcon = resolveCategoryIcon(l, dinero) || '🏦';
                const instAmt = Math.abs(Number(l.installmentAmount) || 0);
                const totalInst = Number(l.installments) || 0;
                const paidInst = Number(l.paidCount) || 0;
                const remInst = Math.max(0, totalInst - paidInst);

                if (l.nextDate && remInst > 0 && instAmt > 0) {
                    let dt = l.nextDate;
                    for (let k = 0; k < remInst; k++) {
                        if (dt > endISO) break;
                        if (dt >= startISO) {
                            const quotaNum = paidInst + k + 1;
                            raw.push({
                                id: k === 0 ? `din-ln-${l.id}` : `din-ln-${l.id}-${k}`,
                                source: 'dinero',
                                type: 'gasto',
                                bucket: 'pendientes',
                                icon: lIcon,
                                title: `Cuota ${quotaNum}/${totalInst} · ${stripUrlFromText(l.name || 'Préstamo')}`,
                                date: dt,
                                time: '',
                                isFinancial: true,
                                amount: -instAmt,
                                status: 'previsto',
                                accountId: acc ? acc.id : (l.accountId || null),
                                accountName: acc ? acc.name : (l.accountName || ''),
                                accountIcon: acc ? acc.icon : '',
                                originSection: 'mi-dinero',
                                originId: l.id,
                                entityKind: 'loan'
                            });
                        }
                        dt = toISO(addMonths(fromISO(dt), 1));
                    }
                }

                (l.payments || []).forEach(p => {
                    if (!inRange(p.date)) return;
                    if (recordedMovementLinks.has(`loan-pay:${p.id}`)) return;
                    raw.push({
                        id: 'din-ln-pay-' + (p.id || `${l.id}-${p.n}`),
                        source: 'dinero',
                        type: 'gasto',
                        bucket: 'historial',
                        icon: lIcon,
                        title: `Cuota #${p.n || ''} · ${stripUrlFromText(l.name || 'Préstamo')}`,
                        date: p.date,
                        time: '',
                        isFinancial: true,
                        amount: -Math.abs(Number(p.amount) || instAmt),
                        status: 'registrado',
                        accountId: acc ? acc.id : (l.accountId || null),
                        accountName: acc ? acc.name : (l.accountName || ''),
                        accountIcon: acc ? acc.icon : '',
                        originSection: 'mi-dinero',
                        originId: l.id,
                        entityKind: 'loan'
                    });
                });
            });

            /* 3.4 Objetivos de ahorro (goals: aportaciones programadas + aportaciones realizadas) */
            (dinero.goals || []).forEach(g => {
                const acc = resolveAccountObj(g, accIndex);
                const gIcon = resolveCategoryIcon(g, dinero) || '🎯';
                const contribAmt = Math.abs(Number(g.contribution) || 0);
                const isCompleted = g.target != null && Number(g.target) > 0 && Number(g.saved || 0) >= Number(g.target);

                if (g.id !== 'g-trip-fund' && !isCompleted && g.nextDate && g.frequency && g.frequency !== 'none' && contribAmt > 0) {
                    let dt = g.nextDate;
                    let guard = 0;
                    while (dt && dt <= endISO && guard < 60) {
                        if (dt >= startISO) {
                            raw.push({
                                id: guard === 0 ? `din-gl-${g.id}` : `din-gl-${g.id}-${guard}`,
                                source: 'dinero',
                                type: 'gasto',
                                bucket: 'pendientes',
                                icon: gIcon,
                                title: 'Aportación · ' + stripUrlFromText(g.name || 'Objetivo'),
                                date: dt,
                                time: '',
                                isFinancial: true,
                                amount: -contribAmt,
                                status: 'previsto',
                                accountId: acc ? acc.id : (g.accountId || null),
                                accountName: acc ? acc.name : '',
                                accountIcon: acc ? acc.icon : '',
                                originSection: 'mi-dinero',
                                originId: g.id,
                                entityKind: 'goal'
                            });
                        }
                        const nextDt = advancePeriodDate(dt, g.frequency);
                        if (!nextDt || nextDt <= dt) break;
                        dt = nextDt;
                        guard++;
                    }
                }

                (g.contributions || []).forEach(c => {
                    if (!inRange(c.date)) return;
                    if (recordedMovementLinks.has(`goal-contrib:${c.id}`)) return;
                    raw.push({
                        id: 'din-gl-c-' + (c.id || `${g.id}-${c.date}`),
                        source: 'dinero',
                        type: 'gasto',
                        bucket: 'historial',
                        icon: gIcon,
                        title: `Aportación · ${stripUrlFromText(g.name || 'Objetivo')}${c.note ? ` (${stripUrlFromText(c.note)})` : ''}`,
                        date: c.date,
                        time: '',
                        isFinancial: true,
                        amount: -Math.abs(Number(c.amount) || 0),
                        status: 'registrado',
                        accountId: acc ? acc.id : (g.accountId || null),
                        accountName: acc ? acc.name : '',
                        accountIcon: acc ? acc.icon : '',
                        originSection: 'mi-dinero',
                        originId: g.id,
                        entityKind: 'goal'
                    });
                });
            });

            /* 3.5 Deudas y cuentas abiertas (debts: saldo neto pendiente + apuntes realizados) */
            (dinero.debts || []).forEach(d => {
                const acc = resolveAccountObj(d, accIndex);
                const dIcon = resolveCategoryIcon(d, dinero) || '🤝';
                let signedPending = 0;
                if (typeof d.netBalance === 'number') {
                    signedPending = round2(d.netBalance);
                } else {
                    const rem = Math.max(0, (Number(d.total) || 0) - (Number(d.returned) || 0));
                    signedPending = d.kind === 'receive' ? rem : -rem;
                }

                if (inRange(d.dueDate) && Math.abs(signedPending) >= 0.005) {
                    const isReceive = signedPending > 0;
                    raw.push({
                        id: 'din-db-' + d.id,
                        source: 'dinero',
                        type: isReceive ? 'ingreso' : 'gasto',
                        bucket: 'pendientes',
                        icon: dIcon,
                        title: (isReceive ? 'Cobrar · ' : 'Devolver · ') + stripUrlFromText(d.name || 'Deuda'),
                        date: d.dueDate,
                        time: '',
                        isFinancial: true,
                        amount: signedPending,
                        status: 'pendiente',
                        accountId: acc ? acc.id : (d.accountId || null),
                        accountName: acc ? acc.name : '',
                        accountIcon: acc ? acc.icon : '',
                        originSection: 'mi-dinero',
                        originId: d.id,
                        entityKind: 'debt'
                    });
                }

                (d.entries || []).forEach(e => {
                    if (!inRange(e.date)) return;
                    if (e.movementId || recordedMovementLinks.has(`debt-entry:${e.id}`)) return;
                    const amt = Math.abs(Number(e.amount) || 0);
                    if (amt <= 0) return;
                    const isFavor = e.entryType === 'favor';
                    const eAcc = e.accountId ? resolveAccountObj(e, accIndex) : acc;
                    raw.push({
                        id: 'din-db-e-' + (e.id || `${d.id}-${e.date}`),
                        source: 'dinero',
                        type: isFavor ? 'gasto' : 'ingreso',
                        bucket: 'historial',
                        icon: dIcon,
                        title: `${stripUrlFromText(d.name || 'Deuda')} · ${stripUrlFromText(e.concept || (isFavor ? 'Pago' : 'Cargo'))}`,
                        date: e.date,
                        time: '',
                        isFinancial: true,
                        amount: isFavor ? -amt : amt,
                        status: 'registrado',
                        accountId: eAcc ? eAcc.id : null,
                        accountName: eAcc ? eAcc.name : '',
                        accountIcon: eAcc ? eAcc.icon : '',
                        originSection: 'mi-dinero',
                        originId: d.id,
                        entityKind: 'debt'
                    });
                });
            });

            /* 3.6 Wallets y Subwallets (pagos recurrentes o fechas base programadas; sin meter URLs en title) */
            (dinero.wallets || []).forEach(w => {
                const wName = stripUrlFromText(w.name || 'Wallet');
                (w.subcategories || []).forEach(sub => {
                    const subAcc = resolveSubWalletAccount(w, sub, accIndex);
                    const subIcon = (sub.icon || sub.emoji || w.icon || w.emoji || '').trim();
                    const subName = stripUrlFromText(sub.name || 'Subcategoría');
                    const rp = sub.recurringPayment && Number(sub.recurringPayment.amount) > 0
                        ? sub.recurringPayment
                        : null;

                    if (rp && rp.date) {
                        const rpAmt = Math.abs(Number(rp.amount) || 0);
                        const rpFreq = rp.frequency || 'monthly';
                        let dt = rp.date;
                        let guard = 0;
                        while (dt && guard < 60) {
                            const effDate = nextBusinessDay(dt);
                            if (effDate > endISO) break;
                            if (effDate >= startISO) {
                                raw.push({
                                    id: `din-wsub-${w.id}-${sub.id}-${guard}`,
                                    source: 'dinero',
                                    type: 'gasto',
                                    bucket: 'pendientes',
                                    icon: subIcon,
                                    title: `${subName} (${wName})`,
                                    date: effDate,
                                    time: '',
                                    isFinancial: true,
                                    amount: -rpAmt,
                                    status: 'previsto',
                                    accountId: subAcc ? subAcc.id : null,
                                    accountName: subAcc ? subAcc.name : '',
                                    accountIcon: subAcc ? subAcc.icon : '',
                                    originSection: 'mi-dinero',
                                    originId: w.id,
                                    walletId: w.id,
                                    entityKind: 'wallet-sub'
                                });
                            }
                            const nextDt = advancePeriodDate(dt, rpFreq);
                            if (!nextDt || nextDt <= dt) break;
                            dt = nextDt;
                            guard++;
                        }
                    } else if (sub.baseDate && Number(sub.budgetAmount) > 0) {
                        const effDate = nextBusinessDay(sub.baseDate);
                        if (inRange(effDate)) {
                            raw.push({
                                id: `din-wsub-base-${w.id}-${sub.id}`,
                                source: 'dinero',
                                type: 'gasto',
                                bucket: 'pendientes',
                                icon: subIcon,
                                title: `${subName} (${wName})`,
                                date: effDate,
                                time: '',
                                isFinancial: true,
                                amount: -Math.abs(Number(sub.budgetAmount) || 0),
                                status: 'previsto',
                                accountId: subAcc ? subAcc.id : null,
                                accountName: subAcc ? subAcc.name : '',
                                accountIcon: subAcc ? subAcc.icon : '',
                                originSection: 'mi-dinero',
                                originId: w.id,
                                walletId: w.id,
                                entityKind: 'wallet-sub'
                            });
                        }
                    }
                });
            });

            /* 3.7 Movimientos bancarios realizados (dinero.movements → Historial) */
            (dinero.movements || []).forEach(m => {
                if (!inRange(m.date)) return;
                if (m.internal === true || (m.link && m.link.noBankImpact === true)) return;
                if (m.type === 'transfer-in' || m.type === 'transfer-out') return;
                if (m.link && (
                    m.link.kind === 'expense' ||
                    m.link.kind === 'salary' ||
                    m.link.kind === 'extra-payment' ||
                    m.link.kind === 'extra-savings-in' ||
                    m.link.kind === 'extra-savings-out' ||
                    m.link.kind === 'trip-payment'
                )) return;
                const amt = Number(m.amount) || 0;
                if (amt === 0) return;
                const acc = resolveAccountObj(m, accIndex);
                let mvIcon = resolveCategoryIcon(m, dinero);
                if (!mvIcon && m.link && m.link.walletId && Array.isArray(dinero.wallets)) {
                    const w = dinero.wallets.find(x => x.id === m.link.walletId);
                    if (w) {
                        const sub = m.link.subId && Array.isArray(w.subcategories)
                            ? w.subcategories.find(s => s.id === m.link.subId)
                            : null;
                        mvIcon = (sub && (sub.icon || sub.emoji)) || w.icon || w.emoji || '';
                    }
                }
                raw.push({
                    id: 'din-mv-' + m.id,
                    source: 'dinero',
                    type: amt >= 0 ? 'ingreso' : 'gasto',
                    bucket: 'historial',
                    icon: mvIcon,
                    title: stripUrlFromText(m.concept || 'Movimiento'),
                    date: m.date,
                    time: '',
                    isFinancial: true,
                    amount: amt,
                    status: 'registrado',
                    accountId: acc ? acc.id : (m.accountId || null),
                    accountName: acc ? acc.name : '',
                    accountIcon: acc ? acc.icon : '',
                    originSection: 'mi-dinero',
                    originId: m.id,
                    entityKind: 'movement'
                });
            });
        }

        /* -- 4 · Ingresos personales (nóminas, pagas extra, bonus) -- */
        raw.push(...getIncomeEvents(startISO, endISO, accIndex));

        /* -- 5 · Viajes -- */
        (App.data.trips || []).forEach(t => {
            if (t.status === 'cancelado') return;
            const today = todayISO();
            if (inRange(t.startDate)) {
                raw.push({
                    id: 'trip-start-' + t.id,
                    source: 'viajes',
                    type: 'viaje',
                    bucket: t.startDate < today ? 'historial' : 'pendientes',
                    icon: '✈️',
                    title: 'Salida · ' + stripUrlFromText(t.name),
                    date: t.startDate,
                    time: '',
                    isFinancial: false,
                    amount: null,
                    originSection: 'viajes',
                    originId: t.id,
                    tripId: t.id
                });
            }
            if (inRange(t.endDate)) {
                raw.push({
                    id: 'trip-end-' + t.id,
                    source: 'viajes',
                    type: 'viaje',
                    bucket: t.endDate < today ? 'historial' : 'pendientes',
                    icon: '🏠',
                    title: 'Regreso · ' + stripUrlFromText(t.name),
                    date: t.endDate,
                    time: '',
                    isFinancial: false,
                    amount: null,
                    originSection: 'viajes',
                    originId: t.id,
                    tripId: t.id
                });
            }
        });

        (App.data.tripActivities || []).forEach(a => {
            if (!inRange(a.date)) return;
            const today = todayISO();
            const isPaid = a.status === 'pagado' || a.paid === true || a.date < today;
            raw.push({
                id: 'act-' + a.id,
                source: 'viajes',
                type: 'actividad',
                bucket: isPaid ? 'historial' : 'pendientes',
                icon: resolveCategoryIcon(a, dinero) || '🧭',
                title: stripUrlFromText(a.title),
                date: a.date,
                time: a.time || '',
                isFinancial: (a.estimatedCost || 0) > 0,
                amount: a.estimatedCost ? -Math.abs(a.estimatedCost) : null,
                status: isPaid ? 'registrado' : 'previsto',
                originSection: 'viajes',
                originId: a.id,
                tripId: a.tripId
            });
        });

        (App.data.tripReservations || []).forEach(r => {
            if (r.status === 'cancelado') return;
            const isPaid = r.status === 'pagado';
            (r.paymentDates || []).forEach(pd => {
                if (!inRange(pd)) return;
                raw.push({
                    id: 'res-pay-' + r.id + '-' + pd,
                    source: 'viajes',
                    type: 'pago',
                    bucket: isPaid ? 'historial' : 'pendientes',
                    icon: resolveCategoryIcon(r, dinero) || '🧳',
                    title: 'Pago · ' + stripUrlFromText(r.concept),
                    date: pd,
                    time: '',
                    isFinancial: true,
                    amount: -Math.abs(Number(r.pendingAmount || r.amount) || 0),
                    status: isPaid ? 'registrado' : 'previsto',
                    originSection: 'viajes',
                    originId: r.id,
                    tripId: r.tripId
                });
            });
        });

        /* -- 6 · Transferencias programadas / realizadas -- */
        (App.data.transfers || []).forEach(tr => {
            if (!inRange(tr.date) || tr.status === 'cancelado') return;
            const isDone = tr.status === 'realizado' || tr.status === 'completado' || tr.status === 'registrado';
            raw.push({
                id: 'tr-' + tr.id,
                source: 'cuentas',
                type: 'transferencia',
                bucket: isDone ? 'historial' : 'pendientes',
                icon: '🔄',
                title: stripUrlFromText(tr.concept),
                date: tr.date,
                time: '',
                isFinancial: false,
                amount: null,
                transferAmount: Number(tr.amount) || 0,
                fromAccountId: tr.fromAccountId || null,
                toAccountId: tr.toAccountId || null,
                status: isDone ? 'registrado' : 'previsto',
                originSection: 'cuentas',
                originId: tr.id
            });
        });

        return raw.sort((a, b) =>
            a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '')
        );
    }

    /**
     * Devuelve los eventos filtrados según el modo activo ('pendientes' o 'historial').
     */
    function getFilteredEvents(startISO, endISO, modeOverride) {
        const mode = modeOverride || state.currentMode || 'pendientes';
        return getAllEvents(startISO, endISO).filter(ev => ev.bucket === mode);
    }

    const getEventsForDay = (iso, modeOverride) => getFilteredEvents(iso, iso, modeOverride);

    const groupByDate = list => {
        const out = {};
        list.forEach(ev => (out[ev.date] = out[ev.date] || []).push(ev));
        return out;
    };

    /* =========================== CÁLCULOS: DINERO REAL VS. DISPONIBLE (SOLO CON FECHA) =========================== */
    const sumIncome  = evs => evs.filter(e => e.isFinancial && e.amount > 0).reduce((s, e) => s + e.amount, 0);
    const sumExpense = evs => Math.abs(evs.filter(e => e.isFinancial && e.amount < 0).reduce((s, e) => s + e.amount, 0));
    const sumNet     = evs => evs.filter(e => e.isFinancial && typeof e.amount === 'number').reduce((s, e) => s + e.amount, 0);

    const currentBalance = () => {
        return round2(getAccountsList().reduce((s, a) => s + Number(a.balance || 0), 0));
    };

    /**
     * Calcula para la fecha seleccionada `targetISO`:
     *   · Dinero real: saldo real actual en cuentas/tarjetas.
     *   · Dinero disponible: dinero real aplicando únicamente los ingresos y gastos que tienen fecha.
     * Tanto en total como desglosado por cada tarjeta/cuenta.
     */
    function getAvailableByAccountForDate(targetISO) {
        const today = todayISO();
        const accIndex = buildAccountIndex();
        const accounts = accIndex.list;
        const balances = new Map();
        const initialBalances = new Map();

        accounts.forEach(a => {
            const b = round2(Number(a.balance || 0));
            balances.set(a.id, b);
            initialBalances.set(a.id, b);
        });

        let unassignedDelta = 0;

        if (targetISO >= today) {
            const pendingEvs = getFilteredEvents(today, targetISO, 'pendientes');
            pendingEvs.forEach(ev => {
                if (!ev.date) return;
                if (ev.type === 'transferencia' && ev.transferAmount > 0) {
                    if (ev.fromAccountId && balances.has(ev.fromAccountId)) {
                        balances.set(ev.fromAccountId, round2(balances.get(ev.fromAccountId) - ev.transferAmount));
                    }
                    if (ev.toAccountId && balances.has(ev.toAccountId)) {
                        balances.set(ev.toAccountId, round2(balances.get(ev.toAccountId) + ev.transferAmount));
                    }
                    return;
                }
                if (!ev.isFinancial || typeof ev.amount !== 'number' || ev.amount === 0) return;
                const accObj = resolveAccountObj(ev, accIndex);
                if (accObj && balances.has(accObj.id)) {
                    balances.set(accObj.id, round2(balances.get(accObj.id) + ev.amount));
                } else {
                    unassignedDelta = round2(unassignedDelta + ev.amount);
                }
            });
        } else {
            const afterTarget = toISO(addDays(fromISO(targetISO), 1));
            const historyEvs = getFilteredEvents(afterTarget, today, 'historial');
            historyEvs.forEach(ev => {
                if (!ev.date) return;
                if (!ev.isFinancial || typeof ev.amount !== 'number' || ev.amount === 0) return;
                const accObj = resolveAccountObj(ev, accIndex);
                if (accObj && balances.has(accObj.id)) {
                    balances.set(accObj.id, round2(balances.get(accObj.id) - ev.amount));
                } else {
                    unassignedDelta = round2(unassignedDelta - ev.amount);
                }
            });
        }

        const perAccount = accounts.map(a => {
            const real = round2(initialBalances.get(a.id) || 0);
            const available = round2(balances.get(a.id) || 0);
            return {
                id: a.id,
                name: a.name,
                icon: a.icon || '💳',
                type: a.type || 'corriente',
                real,
                available,
                delta: round2(available - real)
            };
        });

        const realTotal = round2(perAccount.reduce((s, a) => s + a.real, 0));
        const accountsAvailableTotal = round2(perAccount.reduce((s, a) => s + a.available, 0));
        const availableTotal = round2(accountsAvailableTotal + unassignedDelta);
        const deltaTotal = round2(availableTotal - realTotal);

        return {
            total: availableTotal,
            realTotal,
            availableTotal,
            deltaTotal,
            accounts: perAccount,
            unassignedDelta
        };
    }

    /**
     * Balance disponible proyectado al cierre de targetISO (compatibilidad pública).
     */
    function getProjectedBalance(targetISO) {
        return getAvailableByAccountForDate(targetISO).availableTotal;
    }

    /* =========================== RENDER PRINCIPAL =========================== */
    function render(container) {
        if (window.App && typeof App.injectStylesheet === 'function') {
            App.injectStylesheet('calendario-v5-styles', moduleCSS());
        } else if (!document.getElementById('calendario-v5-styles')) {
            const styleEl = document.createElement('style');
            styleEl.id = 'calendario-v5-styles';
            styleEl.textContent = moduleCSS();
            document.head.appendChild(styleEl);
        }

        if (container) containerEl = container;
        if (!containerEl) return;
        if (!state.selectedDate) state.selectedDate = todayISO();

        containerEl.innerHTML = `
            <div class="cal-wrap">
                ${renderToolbar()}
                <div class="cal-layout">
                    <div class="cal-main" id="calMain">${renderMainView()}</div>
                    <aside class="cal-sidebar" id="calSidebar">${renderSidebarContent()}</aside>
                </div>
            </div>
            ${renderDetailModal()}
        `;
        bind();
    }

    function renderToolbar() {
        const isAgenda = state.currentView === 'agenda';
        const isHistorial = state.currentMode === 'historial';
        const viewBtn = (v, label) =>
            `<button class="cal-view-btn ${state.currentView === v ? 'active' : ''}" data-action="switch-view" data-view="${v}">${label}</button>`;

        return `
            <div class="cal-toolbar cal-toolbar-single">
                <div class="cal-toolbar-left">
                    ${isAgenda
                        ? `<div class="cal-date-title">${isHistorial ? 'Últimos 30 días' : 'Próximos 30 días'}</div>`
                        : `<button class="cal-nav-btn" data-action="nav-prev" aria-label="Anterior">‹</button>
                           <div class="cal-date-title">${fmtMonthYear(state.currentDate)}</div>
                           <button class="cal-nav-btn" data-action="nav-next" aria-label="Siguiente">›</button>
                           <button class="cal-today-btn" data-action="nav-today">Hoy</button>`}
                </div>
                <div class="cal-toolbar-right cal-toolbar-controls">
                    <div class="cal-mode-switch" role="group" aria-label="Filtro de movimientos">
                        <button type="button" class="cal-mode-btn mode-pendientes ${state.currentMode === 'pendientes' ? 'active' : ''}" data-action="switch-mode" data-mode="pendientes">
                            <i class="fas fa-clock"></i> Importes pendientes
                        </button>
                        <button type="button" class="cal-mode-btn mode-historial ${state.currentMode === 'historial' ? 'active' : ''}" data-action="switch-mode" data-mode="historial">
                            <i class="fas fa-receipt"></i> Historial de movimientos
                        </button>
                    </div>
                    <div class="cal-view-switch">
                        ${viewBtn('mes', 'Mes')}${viewBtn('semana', 'Semana')}${viewBtn('agenda', 'Agenda')}
                    </div>
                </div>
            </div>
        `;
    }

    function renderMainView() {
        switch (state.currentView) {
            case 'semana':  return renderWeekView();
            case 'agenda':  return renderAgendaView();
            default:        return renderMonthView();
        }
    }

    /* --- Vista Mes --- */
    function renderMonthView() {
        const d = state.currentDate;
        const first = startOfMonth(d);
        const last = endOfMonth(d);
        const startOffset = (first.getDay() + 6) % 7;
        const gridStart = addDays(first, -startOffset);
        const weeksNeeded = Math.ceil((startOffset + last.getDate()) / 7);
        const gridEnd = addDays(gridStart, weeksNeeded * 7 - 1);

        const events = getFilteredEvents(toISO(gridStart), toISO(gridEnd));
        const byDay = groupByDate(events);
        const today = todayISO();

        let html = '<div class="cal-month-grid">';
        WEEKDAYS_SHORT.forEach(w => { html += `<div class="cal-weekday">${w}</div>`; });

        let cursor = new Date(gridStart);
        while (cursor <= gridEnd) {
            const iso = toISO(cursor);
            const isOther = cursor.getMonth() !== d.getMonth();
            const isToday = iso === today;
            const isSel = iso === state.selectedDate;
            const dayEvents = byDay[iso] || [];
            const MAX = 3;

            html += `<div class="cal-day-cell ${isOther ? 'other-month' : ''} ${isToday ? 'today' : ''} ${isSel ? 'selected' : ''}" data-date="${iso}" role="button" tabindex="0">`;
            html += `<div class="cal-day-num">${cursor.getDate()}</div>`;
            html += `<div class="cal-day-events">`;
            dayEvents.slice(0, MAX).forEach(ev => {
                const sign = ev.amount > 0 ? '+' : '';
                const amtTxt = ev.amount != null ? sign + fmtAmountShort(ev.amount) : '';
                const iconHtml = ev.icon ? `<span class="cal-chip-icon">${renderIcon(ev.icon, 12, '')}</span>` : '';
                html += `<div class="cal-event-chip type-${ev.type}" data-event-id="${ev.id}" data-event-bucket="${ev.bucket}" title="${esc(ev.title)}${amtTxt ? ' · ' + amtTxt : ''}">
                    ${iconHtml}
                    ${amtTxt ? `<span class="cal-chip-amt">${amtTxt}</span>` : ''}
                    <span class="cal-chip-title">${esc(ev.title)}</span>
                </div>`;
            });
            if (dayEvents.length > MAX) {
                html += `<div class="cal-more">+${dayEvents.length - MAX} más</div>`;
            }
            html += `</div></div>`;
            cursor = addDays(cursor, 1);
        }
        html += '</div>';
        return html;
    }

    /* --- Vista Semana --- */
    function renderWeekView() {
        const start = startOfWeek(state.currentDate);
        const end = addDays(start, 6);
        const events = getFilteredEvents(toISO(start), toISO(end));
        const byDay = groupByDate(events);
        const today = todayISO();

        let html = '<div class="cal-week-grid">';
        for (let i = 0; i < 7; i++) {
            const d = addDays(start, i);
            const iso = toISO(d);
            const isToday = iso === today;
            const isSel = iso === state.selectedDate;
            const dayEvents = byDay[iso] || [];
            html += `<div class="cal-week-col ${isToday ? 'today' : ''} ${isSel ? 'selected' : ''}" data-date="${iso}">
                <div class="cal-week-head">${WEEKDAYS_SHORT[i]}</div>
                <div class="cal-week-daynum">${d.getDate()}</div>
                <div class="cal-week-events">
                    ${dayEvents.map(ev => {
                        const sign = ev.amount > 0 ? '+' : '';
                        const amtTxt = ev.amount != null ? sign + fmtAmountShort(ev.amount) : '';
                        const iconHtml = ev.icon ? `<span class="cal-chip-icon">${renderIcon(ev.icon, 12, '')}</span>` : '';
                        return `<div class="cal-event-chip type-${ev.type}" data-event-id="${ev.id}" data-event-bucket="${ev.bucket}">
                            ${iconHtml}
                            ${amtTxt ? `<span class="cal-chip-amt">${amtTxt}</span>` : ''}
                            <span class="cal-chip-title">${esc(ev.title)}</span>
                        </div>`;
                    }).join('') || `<div class="cal-sidebar-empty" style="padding:8px 0;font-size:11px;">${state.currentMode === 'historial' ? 'Sin realizados' : 'Sin pendientes'}</div>`}
                </div>
            </div>`;
        }
        html += '</div>';
        return html;
    }

    /* --- Vista Agenda: próximos 30 días en Pendientes / últimos 30 días en Historial --- */
    function renderAgendaView() {
        const today = new Date();
        const isHistorial = state.currentMode === 'historial';
        const start = isHistorial ? toISO(addDays(today, -30)) : toISO(today);
        const end = isHistorial ? toISO(today) : toISO(addDays(today, 30));
        const events = getFilteredEvents(start, end);
        const todayIso = toISO(today);

        if (!events.length) {
            return `<div class="cal-agenda-view">
                <div class="cal-sidebar-empty">${isHistorial
                    ? 'No hay movimientos realizados en los últimos 30 días.'
                    : 'No hay importes pendientes en los próximos 30 días.'}</div>
            </div>`;
        }

        const byDay = groupByDate(events);
        const sortedDays = Object.keys(byDay).sort((a, b) => isHistorial ? b.localeCompare(a) : a.localeCompare(b));

        return `<div class="cal-agenda-view">${sortedDays.map(day => {
            const availInfo = getAvailableByAccountForDate(day);
            const isToday = day === todayIso;
            return `
                <div class="cal-agenda-group ${isToday ? 'today' : ''}">
                    <div class="cal-agenda-header">
                        <span>${fmtDayLong(day)}${isToday ? '<span class="cal-today-pill">HOY</span>' : ''}</span>
                        <span>${byDay[day].length} ${isHistorial ? 'realizado' : 'pendiente'}${byDay[day].length === 1 ? '' : 's'} · Disp: ${fmtAmount(availInfo.availableTotal)} · Real: ${fmtAmount(availInfo.realTotal)}</span>
                    </div>
                    ${renderEventList(byDay[day])}
                </div>
            `;
        }).join('')}</div>`;
    }

    /* --- Lista de eventos reutilizable --- */
    function renderEventList(events) {
        const emptyTxt = state.currentMode === 'historial'
            ? 'Sin movimientos realizados este día.'
            : 'Sin gastos ni ingresos pendientes este día.';
        if (!events.length) return `<div class="cal-sidebar-empty">${emptyTxt}</div>`;

        return events.map(ev => {
            const isPos = ev.amount > 0;
            const iconBg = ev.isFinancial
                ? (isPos ? 'color-mix(in srgb, var(--success) 15%, transparent)' : 'color-mix(in srgb, var(--danger) 12%, transparent)')
                : 'color-mix(in srgb, var(--primary) 12%, transparent)';
            const iconClr = ev.isFinancial
                ? (isPos ? 'var(--success)' : 'var(--danger)')
                : 'var(--primary)';
            const faIcon = ev.amount != null ? (isPos ? 'fa-arrow-down' : 'fa-arrow-up') : 'fa-circle';
            const mainIconHtml = ev.icon
                ? renderIcon(ev.icon, 18, '')
                : `<i class="fas ${faIcon}"></i>`;

            return `
                <div class="cal-sidebar-item" data-event-id="${ev.id}" data-event-bucket="${ev.bucket}">
                    <div class="cal-sidebar-item-icon" style="background:${iconBg};color:${iconClr}">
                        ${mainIconHtml}
                    </div>
                    <div class="cal-sidebar-item-info">
                        <div class="cal-sidebar-item-title">${esc(ev.title)}</div>
                        <div class="cal-sidebar-item-meta">
                            ${ev.time ? `<span>⏰ ${esc(ev.time)}</span>` : ''}
                            ${ev.accountName ? `<span class="cal-acc-tag">${renderIcon(ev.accountIcon, 12, '💳')} ${esc(ev.accountName)}</span>` : ''}
                            <span>${ev.source}</span>
                            ${ev.status ? `<span>${ev.status}</span>` : ''}
                        </div>
                    </div>
                    ${ev.amount != null
                        ? `<div class="cal-sidebar-item-amt ${ev.amount > 0 ? 'pos' : 'neg'}">${ev.amount > 0 ? '+' : ''}${fmtAmount(ev.amount)}</div>`
                        : ''}
                </div>`;
        }).join('');
    }

    /* --- Sidebar derecho: Dinero disponible (solo ingresos/gastos con fecha) + Dinero real + tarjetas --- */
    function renderSidebarContent() {
        const iso = state.selectedDate || todayISO();
        const isHistorial = state.currentMode === 'historial';
        const events = getEventsForDay(iso);
        const income = sumIncome(events);
        const expense = sumExpense(events);
        const availData = getAvailableByAccountForDate(iso);
        const isToday = iso === todayISO();

        const cardsRowsHtml = availData.accounts.length
            ? availData.accounts.map(acc => {
                const deltaBadge = Math.abs(acc.delta) >= 0.005
                    ? `<span class="cal-card-delta ${acc.delta > 0 ? 'pos' : 'neg'}" title="Variación por movimientos con fecha">${acc.delta > 0 ? '+' : '−'}${fmtAmountShort(acc.delta)}</span>`
                    : '';
                return `
                    <div class="cal-card-row">
                        <div class="cal-card-left">
                            <span class="cal-card-icon">${renderIcon(acc.icon, 14)}</span>
                            <span class="cal-card-name" title="${esc(acc.name)}">${esc(acc.name)}</span>
                        </div>
                        <div class="cal-card-right">
                            ${deltaBadge}
                            <div class="cal-card-amounts">
                                <span class="cal-card-bal ${acc.available < 0 ? 'neg' : ''}" title="Dinero disponible (solo con fecha)">${fmtAmount(acc.available)}</span>
                                <span class="cal-card-sub" title="Dinero real actual en cuenta">Real: ${fmtAmount(acc.real)}</span>
                            </div>
                        </div>
                    </div>`;
            }).join('')
            : `<div style="font-size:11.5px;color:var(--text-muted);text-align:center;padding:4px 0;">Sin tarjetas o cuentas configuradas</div>`;

        const unassignedRowHtml = Math.abs(availData.unassignedDelta) >= 0.005
            ? `<div class="cal-card-row">
                    <div class="cal-card-left">
                        <span class="cal-card-icon">📌</span>
                        <span class="cal-card-name">Sin tarjeta asignada</span>
                    </div>
                    <div class="cal-card-right">
                        <div class="cal-card-amounts">
                            <span class="cal-card-bal ${availData.unassignedDelta < 0 ? 'neg' : ''}">${availData.unassignedDelta > 0 ? '+' : ''}${fmtAmount(availData.unassignedDelta)}</span>
                            <span class="cal-card-sub">Movimientos con fecha</span>
                        </div>
                    </div>
               </div>`
            : '';

        const modeCountLabel = isHistorial
            ? `${events.length} realizado${events.length === 1 ? '' : 's'}`
            : `${events.length} pendiente${events.length === 1 ? '' : 's'}`;

        const deltaCls = availData.deltaTotal > 0 ? 'pos' : (availData.deltaTotal < 0 ? 'neg' : 'muted');

        return `
            <div class="cal-sidebar-header ${isToday ? 'is-today' : ''}">
                <div class="cal-sidebar-date">${fmtDayLong(iso)}</div>
                <div class="cal-sidebar-sub">${modeCountLabel}${isToday ? ' · <span class="cal-today-pill sm">HOY</span>' : ''}</div>
            </div>
            <div class="cal-sidebar-kpis">
                <div class="cal-sidebar-kpi income">
                    <div class="cal-sidebar-kpi-label">${isHistorial ? 'Ingresos real.' : 'Ingresos pend.'}</div>
                    <div class="cal-sidebar-kpi-value">${fmtAmount(income)}</div>
                </div>
                <div class="cal-sidebar-kpi expense">
                    <div class="cal-sidebar-kpi-label">${isHistorial ? 'Gastos real.' : 'Gastos pend.'}</div>
                    <div class="cal-sidebar-kpi-value">${fmtAmount(expense)}</div>
                </div>
            </div>
            <div class="cal-sidebar-balance">
                <div class="cal-sidebar-balance-box">
                    <div class="cal-sidebar-balance-label">Dinero disponible</div>
                    <div class="cal-sidebar-balance-value" style="${availData.availableTotal < 0 ? 'color:var(--danger);' : ''}">${fmtAmount(availData.availableTotal)}</div>
                    <div class="cal-bal-sub">Solo ingresos y gastos con fecha</div>
                    <div class="cal-bal-breakdown">
                        <div class="cal-bal-pill" title="Saldo real actual en tus cuentas y tarjetas">
                            <div class="cal-bal-pill-lbl">Dinero real</div>
                            <div class="cal-bal-pill-sub">Saldo en cuentas</div>
                            <div class="cal-bal-pill-val ${availData.realTotal < 0 ? 'neg' : ''}">${fmtAmount(availData.realTotal)}</div>
                        </div>
                        <div class="cal-bal-pill" title="Diferencia acumulada por ingresos y gastos con fecha">
                            <div class="cal-bal-pill-lbl">Mov. con fecha</div>
                            <div class="cal-bal-pill-sub">Impacto neto</div>
                            <div class="cal-bal-pill-val ${deltaCls}">${availData.deltaTotal > 0 ? '+' : ''}${fmtAmount(availData.deltaTotal)}</div>
                        </div>
                    </div>
                    <div class="cal-cards-list">
                        ${cardsRowsHtml}
                        ${unassignedRowHtml}
                    </div>
                </div>
            </div>
            <div class="cal-sidebar-section-title">
                <span>${isHistorial ? 'Movimientos realizados' : 'Desglose pendiente'}</span>
                <span>${events.length}</span>
            </div>
            <div class="cal-sidebar-list">
                ${renderEventList(events)}
            </div>
        `;
    }

    /* --- Modal de detalle --- */
    function renderDetailModal() {
        return `
            <div class="cal-modal-overlay" id="calDetailModal">
                <div class="cal-modal">
                    <div class="cal-modal-header">
                        <div class="cal-modal-title" id="calDetailTitle">Detalle</div>
                        <button class="cal-modal-close" data-action="close-modal">×</button>
                    </div>
                    <div class="cal-modal-body" id="calDetailBody"></div>
                    <div class="cal-modal-footer" id="calDetailFooter"></div>
                </div>
            </div>
            <div class="cal-modal-overlay" id="calNumberModal">
                <div class="cal-modal" style="max-width:420px">
                    <div class="cal-modal-header">
                        <div class="cal-modal-title" id="calNumberTitle">Introducir importe</div>
                        <button class="cal-modal-close" data-action="close-number-modal">×</button>
                    </div>
                    <div class="cal-modal-body">
                        <label class="cal-form-label" style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--text-muted);display:block;margin-bottom:6px">Importe (€)</label>
                        <input class="cal-form-input" type="number" step="0.01" id="calNumberInput" style="width:100%;padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);font-size:16px;font-weight:700;font-family:inherit">
                    </div>
                    <div class="cal-modal-footer">
                        <button class="cal-btn-ghost" data-action="close-number-modal">Cancelar</button>
                        <button class="cal-btn-primary" id="calNumberConfirm">Confirmar</button>
                    </div>
                </div>
            </div>
        `;
    }

    /* =========================== EVENTOS =========================== */
    function bind() {
        if (!containerEl || listenersBound) return;
        containerEl.addEventListener('click', onClick);
        document.addEventListener('app:module-changed', onModuleChange);
        listenersBound = true;
    }

    function onModuleChange(e) {
        if (!containerEl || !containerEl.isConnected) return;
        const src = e && e.detail && e.detail.source;
        if (src === 'calendario') return;
        try { render(containerEl); } catch (err) { /* noop */ }
    }

    function onClick(e) {
        // 1. Chip o fila de evento
        const chip = e.target.closest('[data-event-id]');
        if (chip) {
            e.stopPropagation();
            openEventDetail(chip.dataset.eventId, chip.dataset.eventBucket);
            return;
        }
        // 2. Acción explícita
        const actionEl = e.target.closest('[data-action]');
        if (actionEl) {
            handleAction(actionEl.dataset.action, actionEl);
            return;
        }
        // 3. Clic en día
        const dayCell = e.target.closest('[data-date]');
        if (dayCell) {
            selectDay(dayCell.dataset.date);
            return;
        }
        // 4. Clic fuera del modal
        if (e.target.classList.contains('cal-modal-overlay')) {
            e.target.classList.remove('active');
        }
    }

    function handleAction(action, el) {
        switch (action) {
            case 'nav-prev':
                navigate(-1);
                break;
            case 'nav-next':
                navigate(+1);
                break;
            case 'nav-today':
                state.currentDate = new Date();
                state.selectedDate = todayISO();
                render(containerEl);
                break;
            case 'switch-mode':
                if (el.dataset.mode && el.dataset.mode !== state.currentMode) {
                    state.currentMode = el.dataset.mode;
                    render(containerEl);
                }
                break;
            case 'switch-view':
                state.currentView = el.dataset.view;
                render(containerEl);
                break;
            case 'close-modal':
                el.closest('.cal-modal-overlay').classList.remove('active');
                break;
            case 'close-number-modal':
                document.getElementById('calNumberModal').classList.remove('active');
                break;
            case 'go-origin':
                goToOrigin(el.dataset.section, el.dataset.originId, el.dataset.tripId);
                break;
            case 'toggle-status':
                toggleExpenseStatus(el.dataset.originId);
                break;
            case 'confirm-income':
                confirmIncome(el.dataset.originId, el.dataset.person);
                break;
            case 'mark-paid':
                markExpensePaid(el.dataset.originId);
                break;
        }
    }

    function navigate(delta) {
        if (state.currentView === 'agenda') return;
        if (state.currentView === 'semana') {
            state.currentDate = addDays(state.currentDate, delta * 7);
        } else {
            state.currentDate = addMonths(state.currentDate, delta);
        }
        render(containerEl);
    }

    function selectDay(iso) {
        state.selectedDate = iso;
        const sidebar = containerEl.querySelector('#calSidebar');
        if (sidebar) sidebar.innerHTML = renderSidebarContent();
        containerEl.querySelectorAll('[data-date]').forEach(el => {
            el.classList.toggle('selected', el.dataset.date === iso);
        });
    }

    /* =========================== ACCIONES CONTEXTUALES =========================== */

    /** Ingresos · abrir modal de importe y confirmar cobro */
    function confirmIncome(originId, pid) {
        const salaryMatch = String(originId).match(/^salary-(.+)-(\d{4}-\d{2})$/);
        if (salaryMatch) {
            const [, personId, mk] = salaryMatch;
            const sal = (window.App && typeof App.getSalary === 'function') ? App.getSalary(personId, mk) : null;
            const theo = sal ? (sal.real != null ? sal.real : sal.theoretical) : 0;
            openNumberModal(`Cobro real · ${getPersonName(personId)} · ${mk}`, theo, (amount) => {
                if (window.App && typeof App.confirmIncomeReceipt === 'function') {
                    App.confirmIncomeReceipt(personId, mk, amount);
                } else if (window.App) {
                    App.showToast('Confirma el cobro desde Ingresos personales', 'info');
                    App.navigateTo && App.navigateTo('ingresos-personales');
                }
                closeDetailModal();
                render(containerEl);
            });
            return;
        }
        const extraMatch = String(originId).match(/^extra-(.+)-(\d{4}-\d{2})-(.+)$/);
        if (extraMatch) {
            const [, personId, mk, itemId] = extraMatch;
            const items = (window.App && typeof App.getMonthExtras === 'function')
                ? App.getMonthExtras(personId, mk) || []
                : [];
            const item = items.find(x => x.id === itemId);
            const theo = item ? item.amount : 0;
            openNumberModal(`Cobro extra · ${getPersonName(personId)} · ${mk}`, theo, (amount) => {
                if (window.App && typeof App.confirmExtraReceipt === 'function') {
                    App.confirmExtraReceipt(personId, mk, itemId, amount);
                } else if (window.App) {
                    App.showToast('Confirma el cobro desde Ingresos personales', 'info');
                    App.navigateTo && App.navigateTo('ingresos-personales');
                }
                closeDetailModal();
                render(containerEl);
            });
            return;
        }
        if (window.App) App.showToast('Los bonus se confirman desde Ingresos personales', 'info');
    }

    /** Presupuesto · marcar como pagado delegando en el módulo */
    function markExpensePaid(expenseId) {
        if (!expenseId) return;
        try {
            const pcApi = window.BudgetApp;
            if (pcApi && typeof pcApi.setExpenseStatus === 'function') {
                pcApi.setExpenseStatus(expenseId, 'registrado');
            } else {
                const exp = (App.data.expenses || []).find(e => e.id === expenseId);
                if (exp) {
                    exp.status = 'registrado';
                    App.saveData();
                    App.notifyModuleChange && App.notifyModuleChange('presupuesto-comun', { reason: 'expense-status', expenseId });
                }
            }
            closeDetailModal();
            render(containerEl);
            App.showToast && App.showToast('Gasto marcado como registrado', 'success');
        } catch (err) { /* noop */ }
    }

    function goToOrigin(section, originId, tripId) {
        closeDetailModal();
        if (!section) return;
        if (section === 'presupuesto-comun' && typeof App.goTo === 'function') {
            App.goTo('presupuesto-comun', 'openExpenseModal', [originId]);
        } else if (section === 'viajes' && typeof App.goTo === 'function') {
            App.goTo('viajes', 'openTripDetail', [tripId || originId, 'resumen']);
        } else if (section === 'mi-dinero') {
            App.navigateTo && App.navigateTo('mi-dinero');
        } else if (section === 'ingresos-personales') {
            App.navigateTo && App.navigateTo('ingresos-personales');
        } else if (typeof App.navigateTo === 'function') {
            App.navigateTo(section);
        }
    }

    function toggleExpenseStatus(expenseId) {
        const exp = (App.data.expenses || []).find(x => x.id === expenseId);
        if (!exp) return;
        const cyc = { pendiente: 'registrado', previsto: 'registrado', registrado: 'pendiente' };
        exp.status = cyc[exp.status] || 'registrado';
        App.saveData();
        if (typeof App.addHistory === 'function') {
            App.addHistory('presupuesto-comun', `Estado cambiado a ${exp.status}: ${exp.concept}`);
        }
        if (typeof App.notifyModuleChange === 'function') {
            App.notifyModuleChange('calendario', { reason: 'expense-status' });
        }
        closeDetailModal();
        render(containerEl);
        if (App.showToast) App.showToast(`Estado actualizado: ${exp.status}`, 'success');
    }

    /* =========================== MODALES =========================== */
    function closeDetailModal() {
        const m = document.getElementById('calDetailModal');
        if (m) m.classList.remove('active');
    }

    function openNumberModal(label, defaultValue, onSave) {
        const modal = document.getElementById('calNumberModal');
        const title = document.getElementById('calNumberTitle');
        const input = document.getElementById('calNumberInput');
        const btn = document.getElementById('calNumberConfirm');
        title.textContent = label;
        input.value = Number(defaultValue || 0).toFixed(2);

        const close = () => modal.classList.remove('active');
        const confirm = () => {
            const val = parseFloat(input.value);
            if (isNaN(val)) return;
            modal.classList.remove('active');
            onSave(val);
        };
        btn.onclick = confirm;
        input.onkeydown = (e) => { if (e.key === 'Enter') confirm(); if (e.key === 'Escape') close(); };
        modal.classList.add('active');
        setTimeout(() => { input.focus(); input.select(); }, 50);
    }

    function findEventById(id, bucket) {
        const all = getAllEvents('2000-01-01', '2100-12-31');
        if (bucket) {
            const exact = all.find(e => e.id === id && e.bucket === bucket);
            if (exact) return exact;
        }
        return all.find(e => e.id === id) || null;
    }

    function openEventDetail(eventId, bucket) {
        const ev = findEventById(eventId, bucket);
        if (!ev) return;

        const modal = document.getElementById('calDetailModal');
        const title = document.getElementById('calDetailTitle');
        const body = document.getElementById('calDetailBody');
        const footer = document.getElementById('calDetailFooter');

        title.innerHTML = `${ev.icon ? `<span style="margin-right:6px;display:inline-flex;align-items:center">${renderIcon(ev.icon, 20, '')}</span>` : ''}${esc(ev.title)}`;

        body.innerHTML = `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px">
                <div>
                    <div class="cal-modal-meta-label">Fecha</div>
                    <div style="font-weight:600">${fmtDayLong(ev.date)}</div>
                </div>
                <div>
                    <div class="cal-modal-meta-label">Tipo</div>
                    <div style="font-weight:600;text-transform:capitalize">${ev.type}</div>
                </div>
                ${ev.amount != null ? `
                <div>
                    <div class="cal-modal-meta-label">Importe</div>
                    <div style="font-weight:800;font-size:17px;color:${ev.amount > 0 ? 'var(--success)' : 'var(--danger)'}">
                        ${ev.amount > 0 ? '+' : ''}${fmtAmount(ev.amount)}
                    </div>
                </div>` : ''}
                <div>
                    <div class="cal-modal-meta-label">Origen</div>
                    <div style="font-weight:600;text-transform:capitalize">${ev.source}</div>
                </div>
            </div>
            ${ev.accountName ? `<div class="cal-modal-row"><strong>Tarjeta / Cuenta:</strong> ${renderIcon(ev.accountIcon, 14, '💳')} ${esc(ev.accountName)}</div>` : ''}
            ${ev.time ? `<div class="cal-modal-row"><strong>Hora:</strong> ${esc(ev.time)}</div>` : ''}
            ${ev.person ? `<div class="cal-modal-row"><strong>Persona:</strong> ${App.getProfileName(ev.person)}</div>` : ''}
            ${ev.status ? `<div class="cal-modal-row"><strong>Estado:</strong> ${ev.status}</div>` : ''}
            ${ev.notes ? `<div class="cal-modal-row"><strong>Notas:</strong> ${esc(ev.notes)}</div>` : ''}
        `;

        const btns = [];

        if (ev.source === 'ingresos') {
            if (ev.status !== 'registrado' && ev.originId.startsWith('salary-')) {
                btns.push(`<button class="cal-btn-primary" data-action="confirm-income" data-origin-id="${ev.originId}" data-person="${ev.person}">✓ Registrar cobro real</button>`);
            } else if (ev.status !== 'registrado' && ev.originId.startsWith('extra-')) {
                btns.push(`<button class="cal-btn-primary" data-action="confirm-income" data-origin-id="${ev.originId}" data-person="${ev.person}">✓ Registrar cobro extra</button>`);
            }
            btns.push(`<button class="cal-btn-ghost" data-action="go-origin" data-section="ingresos-personales" data-origin-id="${ev.originId}">Abrir en Ingresos</button>`);
        } else if (ev.source === 'presupuesto') {
            if (ev.status !== 'registrado') {
                btns.push(`<button class="cal-btn-primary" data-action="mark-paid" data-origin-id="${ev.originId}">✓ Marcar pagado</button>`);
            } else {
                btns.push(`<button class="cal-btn-ghost" data-action="toggle-status" data-origin-id="${ev.originId}">↺ Marcar pendiente</button>`);
            }
            btns.push(`<button class="cal-btn-ghost" data-action="go-origin" data-section="presupuesto-comun" data-origin-id="${ev.originId}">Abrir en Presupuesto</button>`);
        } else if (ev.source === 'dinero') {
            btns.push(`<button class="cal-btn-primary" data-action="go-origin" data-section="mi-dinero" data-origin-id="${ev.originId}">Abrir en Dinero</button>`);
        } else if (ev.source === 'viajes') {
            btns.push(`<button class="cal-btn-primary" data-action="go-origin" data-section="viajes" data-origin-id="${ev.originId}" data-trip-id="${ev.tripId || ''}">Abrir en Viajes</button>`);
        }
        btns.push(`<button class="cal-btn-ghost" data-action="close-modal">Cerrar</button>`);
        footer.innerHTML = btns.join('');

        modal.classList.add('active');
    }

    /* =========================== INIT / API =========================== */
    function init(container) {
        if (container) containerEl = container;
        ensureStructures();
    }

    return {
        render,
        init,
        getEventsForDay,
        getProjectedBalance,
        getProjectedBalancesByAccount: getAvailableByAccountForDate,
        getCurrentBalance: currentBalance,
        getState: () => ({
            currentDate: toISO(state.currentDate),
            selectedDate: state.selectedDate,
            currentView: state.currentView,
            currentMode: state.currentMode
        })
    };
})();

if (window.App) {
    App.registerSection('calendario', CalendarApp);
    App.registerModule('calendario', CalendarApp);
}
window.CalendarApp = CalendarApp;