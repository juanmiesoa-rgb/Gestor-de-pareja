/* =============================================================================
   VIAJES.JS · v4.1 — Módulo de Planificación y Finanzas de Viajes
   -----------------------------------------------------------------------------
   Mejoras implementadas en esta versión:
     1. Pagadores / Fuentes 100% dinámicos en la base de datos del viaje:
        · Eliminados los pagadores predefinidos en código; se crean y guardan
          directamente en trip.fundingSources dentro de cada viaje.
        · Corregido el botón «+ Mov.» y «✏️» (eliminado stopPropagation bloqueante).
        · Cabeceras de columna únicas en la parte superior de la tabla/lista.
     2. Resumen global de pagadores en la pestaña principal «Ahorro y Financiación»:
        · Agrega todos los pagadores/fuentes de todos los viajes con su
          presupuestado, pagado ya, pendiente y desglose por viaje y movimiento.
     3. Presupuesto Diario mejorado:
        · Dial numérico rápido 100% opaco, con visor editable y guardado directo
          e inmediato en el estado y almacenamiento persistente.
        · Iconos de estado (⬜ / 🔖 / ✅) totalmente reactivos manteniendo la
          posición de desplazamiento del carrusel.
        · Arrastre (Drag & Drop) vertical para reordenar conceptos dentro de un
          mismo día y horizontal para mover conceptos entre distintos días
          (actualizando también Planificación Diaria si están vinculados).
     4. Planificación Diaria sincronizada:
        · Selector de hora nativo (<input type="time">) con botones rápidos
          (09:30, 13:30, 17:00, 21:00, Sin hora).
        · Al marcar «Incluir en Planificación Diaria» dentro de Presupuesto
          Diario se despliegan inmediatamente las opciones de horario y notas
          de planificación.
   ============================================================================= */
(function () {
    'use strict';

    /* =========================================================================
       1. CONSTANTES Y METADATOS DE CATEGORÍAS Y ESTADOS
       ========================================================================= */
    const CSS_ID = 'tm-viajes-styles';

    const CATEGORY_META = {
        'Avión':       { icon: '✈️', color: '#2563eb' },
        'Transporte':  { icon: '🚆', color: '#06b6d4' },
        'Alojamiento': { icon: '🏨', color: '#7c3aed' },
        'Comida':      { icon: '🍽️', color: '#f59e0b' },
        'Actividades': { icon: '🎟️', color: '#10b981' },
        'Seguro':      { icon: '🛡️', color: '#0ea5e9' },
        'Compras':     { icon: '🛍️', color: '#ec4899' },
        'Otros':       { icon: '📦', color: '#64748b' }
    };

    const ITEM_STATUS_META = {
        no_reservado: { icon: '⬜', short: 'Sin reservar', label: 'No reservado' },
        reservado:    { icon: '🔖', short: 'Reservado',    label: 'Reservado (pendiente de pago)' },
        pagado:       { icon: '✅', short: 'Pagado',       label: 'Pagado' }
    };

    /* =========================================================================
       2. DATOS INICIALES POR DEFECTO (Si aún no existe almacenamiento previo)
       ========================================================================= */
    const mockData = {
        savings: {
            goalTotal: 3000,
            contributions: [
                { amount: 600, date: '2026-01-15', payer: 'Nena', note: 'Aportación inicial fondo viajes' },
                { amount: 600, date: '2026-02-15', payer: 'Bombón', note: 'Aportación mensual viajes' }
            ]
        },
        trips: [
            {
                id: 'trip-roma-demo',
                name: 'Escapada a Roma',
                destination: 'Roma, Italia',
                image: 'https://images.unsplash.com/photo-1552832230-c0197dd311b5?auto=format&fit=crop&w=1200&q=80',
                startDate: '2026-05-14',
                endDate: '2026-05-17',
                travelers: ['Nena', 'Bombón'],
                budgetLimit: 1650,
                notes: 'Llevar calzado cómodo y reservar entradas al Coliseo con antelación.',
                categories: [
                    {
                        id: 'cat-avion',
                        name: 'Avión',
                        icon: '✈️',
                        items: [
                            {
                                id: 'item-vuelo-roma',
                                subcategory: 'Vuelos ida y vuelta Madrid - Roma',
                                provider: 'Iberia',
                                city: 'Roma',
                                total: 340,
                                dueDate: '2026-04-01',
                                payments: [
                                    { id: 'pay-1', amount: 340, date: '2026-02-20', payer: 'Ambos', method: 'Tarjeta de crédito' }
                                ]
                            }
                        ]
                    },
                    {
                        id: 'cat-alojamiento',
                        name: 'Alojamiento',
                        icon: '🏨',
                        items: [
                            {
                                id: 'item-hotel-roma',
                                subcategory: 'Hotel Boutique Monti (3 noches)',
                                provider: 'Booking.com',
                                city: 'Roma',
                                total: 540,
                                dueDate: '2026-05-01',
                                payments: [
                                    { id: 'pay-2', amount: 180, date: '2026-03-01', payer: 'Nena', method: 'Tarjeta de débito' }
                                ]
                            }
                        ]
                    },
                    { id: 'cat-transporte', name: 'Transporte', icon: '🚆', items: [] },
                    { id: 'cat-comida', name: 'Comida', icon: '🍽️', items: [] },
                    { id: 'cat-actividades', name: 'Actividades', icon: '🎟️', items: [] },
                    { id: 'cat-otros', name: 'Otros', icon: '📦', items: [] }
                ],
                days: [
                    {
                        date: '2026-05-14',
                        items: [
                            {
                                id: 'di-1',
                                activityId: 'act-1',
                                category: 'Transporte',
                                description: 'Leonardo Express Aeropuerto → Termini',
                                time: '11:30–12:05',
                                budgeted: 28,
                                real: 28,
                                status: 'pagado',
                                dueDate: '',
                                notifyDaysBefore: 0,
                                notes: '2 billetes tren directo'
                            },
                            {
                                id: 'di-2',
                                activityId: 'act-2',
                                category: 'Comida',
                                description: 'Almuerzo Trattoria en Monti',
                                time: '14:00–15:30',
                                budgeted: 55,
                                real: 0,
                                status: 'no_reservado',
                                dueDate: '',
                                notifyDaysBefore: 0,
                                notes: ''
                            }
                        ]
                    },
                    {
                        date: '2026-05-15',
                        items: [
                            {
                                id: 'di-3',
                                activityId: 'act-3',
                                category: 'Actividades',
                                description: 'Entradas Coliseo, Foro y Palatino',
                                time: '09:30–12:30',
                                budgeted: 48,
                                real: 48,
                                status: 'reservado',
                                dueDate: '2026-05-10',
                                notifyDaysBefore: 15,
                                notes: 'Pase Arena incluido'
                            }
                        ]
                    },
                    { date: '2026-05-16', items: [] },
                    { date: '2026-05-17', items: [] }
                ],
                activities: [
                    {
                        id: 'act-1',
                        day: '2026-05-14',
                        category: 'Transporte',
                        title: 'Leonardo Express Aeropuerto → Termini',
                        time: '11:30–12:05',
                        location: 'Roma Termini',
                        mapUrl: 'https://www.google.com/maps/search/?api=1&query=Roma+Termini',
                        cost: 28,
                        payer: 'Nena',
                        notes: '2 billetes tren directo',
                        paid: true
                    },
                    {
                        id: 'act-2',
                        day: '2026-05-14',
                        category: 'Comida',
                        title: 'Almuerzo Trattoria en Monti',
                        time: '14:00–15:30',
                        location: 'Rione Monti, Roma',
                        mapUrl: '',
                        cost: 55,
                        payer: 'Bombón',
                        notes: '',
                        paid: false
                    },
                    {
                        id: 'act-4',
                        day: '2026-05-14',
                        category: 'Actividades',
                        title: 'Paseo al atardecer por Fontana di Trevi y Panteón',
                        time: '18:30–20:30',
                        location: 'Fontana di Trevi, Roma',
                        mapUrl: 'https://www.google.com/maps/dir/Fontana+di+Trevi,+Roma/Pantheon,+Roma',
                        cost: 0,
                        payer: 'Nena',
                        notes: 'Ruta a pie gratuita por el centro histórico',
                        paid: false
                    },
                    {
                        id: 'act-3',
                        day: '2026-05-15',
                        category: 'Actividades',
                        title: 'Entradas Coliseo, Foro y Palatino',
                        time: '09:30–12:30',
                        location: 'Coliseo de Roma',
                        mapUrl: 'https://www.google.com/maps/search/?api=1&query=Coliseo+Roma',
                        cost: 48,
                        payer: 'Nena',
                        notes: 'Pase Arena incluido',
                        paid: false
                    }
                ],
                documents: [],
                planningTips: [
                    { topic: 'Agua potable', detail: 'Llevar cantimplora reutilizable para rellenar en las fuentes Nasone.' }
                ],
                planningNotes: '',
                fundingSources: [
                    {
                        id: 'fs-1',
                        name: 'Nena',
                        icon: '👩',
                        budgeted: 650,
                        movements: [
                            { id: 'pm-1', concept: 'Reserva hotel', amount: 180, date: '2026-03-01', paid: true }
                        ]
                    },
                    {
                        id: 'fs-2',
                        name: 'Bombón',
                        icon: '👨',
                        budgeted: 650,
                        movements: []
                    },
                    {
                        id: 'fs-3',
                        name: 'Fondo Ahorro Viajes',
                        icon: '🏦',
                        budgeted: 350,
                        movements: [
                            { id: 'pm-2', concept: 'Vuelos Iberia', amount: 340, date: '2026-02-20', paid: true }
                        ]
                    }
                ]
            }
        ]
    };

    /* =========================================================================
       3. ESTILOS ENCAPSULADOS DEL MÓDULO
       ========================================================================= */
    function moduleCSS() {
        return `
        .tm-root {
            --tm-bg: var(--bg, #f8fafc);
            --tm-bg-card: var(--bg-card, #ffffff);
            --tm-text: var(--text, #0f172a);
            --tm-text-secondary: var(--text-secondary, #475569);
            --tm-text-muted: var(--text-muted, #94a3b8);
            --tm-primary: var(--primary, #2563eb);
            --tm-success: #10b981;
            --tm-warning: #f59e0b;
            --tm-danger: #ef4444;
            --tm-border: var(--border, rgba(148, 163, 184, 0.25));
            --tm-radius: 12px;
            --tm-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
            color: var(--tm-text);
            font-family: inherit;
        }
        body.dark .tm-root,
        body.dark-mode .tm-root,
        [data-theme="dark"] .tm-root {
            --tm-bg: #0f172a;
            --tm-bg-card: #1e293b;
            --tm-text: #f8fafc;
            --tm-text-secondary: #cbd5e1;
            --tm-text-muted: #94a3b8;
            --tm-border: rgba(148, 163, 184, 0.2);
            --tm-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
        }

        /* Cabecera superior compacta en detalle */
        .tm-header {
            display: flex;
            flex-wrap: wrap;
            gap: 12px;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 10px;
        }
        .tm-header-trip-title {
            display: flex;
            align-items: center;
            gap: 10px;
            font-size: 16px;
            font-weight: 800;
        }
        .tm-controls { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        .tm-select {
            padding: 9px 12px;
            border-radius: var(--tm-radius);
            border: 1px solid var(--tm-border);
            background: var(--tm-bg-card);
            color: var(--tm-text);
            font-size: 13px;
            cursor: pointer;
            min-width: 200px;
            font-family: inherit;
        }
        .tm-btn {
            padding: 8px 14px;
            border-radius: var(--tm-radius);
            border: 1px solid transparent;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
            transition: all .15s ease;
            font-family: inherit;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            text-decoration: none;
        }
        .tm-btn:disabled { opacity: 0.55; cursor: not-allowed; transform: none !important; }
        .tm-btn-primary { background: var(--tm-primary); color: #fff; }
        .tm-btn-primary:hover:not(:disabled) { opacity: .92; transform: translateY(-1px); }
        .tm-btn-ghost { background: transparent; color: var(--tm-text-secondary); border-color: var(--tm-border); }
        .tm-btn-ghost:hover:not(:disabled) { color: var(--tm-text); border-color: var(--tm-text-muted); background: rgba(148,163,184,.08); }
        .tm-btn-ai {
            background: linear-gradient(135deg, #2563eb, #7c3aed);
            color: #fff;
            border: none;
            box-shadow: 0 3px 10px rgba(124, 58, 237, .25);
        }
        .tm-btn-ai:hover:not(:disabled) { opacity: .94; transform: translateY(-1px); }
        .tm-btn-sm { padding: 5px 10px; font-size: 12px; }
        .tm-btn-xs { padding: 3px 7px; font-size: 11px; border-radius: 6px; }

        /* Tabs principales */
        .tm-tabs {
            display: flex;
            gap: 4px;
            border-bottom: 1px solid var(--tm-border);
            margin-bottom: 20px;
            overflow-x: auto;
            scrollbar-width: thin;
        }
        .tm-tab {
            padding: 11px 16px;
            background: none;
            border: none;
            color: var(--tm-text-secondary);
            font-size: 13.5px;
            font-weight: 500;
            cursor: pointer;
            white-space: nowrap;
            border-bottom: 2px solid transparent;
            margin-bottom: -1px;
            transition: all .15s;
            font-family: inherit;
            display: inline-flex;
            align-items: center;
            gap: 7px;
        }
        .tm-tab:hover { color: var(--tm-text); }
        .tm-tab.active { color: var(--tm-primary); border-bottom-color: var(--tm-primary); font-weight: 700; }

        /* Subtabs arriba del todo en vista de viaje */
        .tm-subtabs-top {
            display: flex;
            gap: 6px;
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 14px;
            padding: 5px;
            margin-bottom: 14px;
            overflow-x: auto;
            scrollbar-width: none;
            box-shadow: 0 1px 2px rgba(0,0,0,.04);
        }
        .tm-subtabs-top::-webkit-scrollbar { display: none; }
        .tm-subtab {
            border: none;
            background: transparent;
            color: var(--tm-text-secondary);
            font-size: 13px;
            font-weight: 600;
            padding: 8px 14px;
            border-radius: 10px;
            cursor: pointer;
            font-family: inherit;
            transition: all .15s ease;
            white-space: nowrap;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .tm-subtab:hover { color: var(--tm-text); background: rgba(148,163,184,.1); }
        .tm-subtab.active {
            background: var(--tm-primary);
            color: #fff;
            box-shadow: 0 2px 8px color-mix(in srgb, var(--tm-primary) 30%, transparent);
        }

        .tm-view { display: none; animation: tmFade .2s ease; }
        .tm-view.active { display: block; }
        @keyframes tmFade { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }

        /* Badges */
        .tm-badge {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 3px 9px;
            border-radius: 999px;
            font-size: 10.5px;
            font-weight: 700;
            letter-spacing: .3px;
            text-transform: uppercase;
        }
        .tm-badge-proximo   { background: rgba(245,158,11,.15); color: #b45309; }
        .tm-badge-en-curso  { background: rgba(16,185,129,.18); color: #047857; }
        .tm-badge-realizado { background: rgba(100,116,139,.15); color: #64748b; }
        .tm-badge-pagado    { background: rgba(16,185,129,.15); color: #047857; }
        .tm-badge-pendiente { background: rgba(239,68,68,.14);  color: #b91c1c; }
        .tm-badge-reservado { background: rgba(245,158,11,.16); color: #b45309; }

        /* Grid tarjetas resumen */
        .tm-trips-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 18px; }
        .tm-trip-card {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: var(--tm-radius);
            overflow: hidden;
            cursor: pointer;
            transition: transform .18s ease, box-shadow .18s ease;
            display: flex;
            flex-direction: column;
        }
        .tm-trip-card:hover { transform: translateY(-4px); box-shadow: var(--tm-shadow); }
        .tm-trip-img { position: relative; height: 150px; background: linear-gradient(135deg,#1e3a8a,#7c3aed); }
        .tm-trip-img img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }
        .tm-trip-img .tm-badge { position: absolute; top: 10px; right: 10px; box-shadow: 0 2px 6px rgba(0,0,0,.25); }
        .tm-trip-countdown {
            position: absolute;
            left: 10px;
            bottom: 10px;
            background: rgba(15,23,42,.76);
            color: #fff;
            padding: 4px 10px;
            border-radius: 999px;
            font-size: 11.5px;
            font-weight: 600;
            backdrop-filter: blur(4px);
        }
        .tm-trip-body { padding: 14px 16px 16px; flex: 1; display: flex; flex-direction: column; gap: 10px; }
        .tm-trip-name { font-size: 16px; font-weight: 700; margin: 0; }
        .tm-trip-meta { font-size: 12.5px; color: var(--tm-text-secondary); display: flex; gap: 12px; flex-wrap: wrap; }
        .tm-metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .tm-metric { background: rgba(148,163,184,.08); border: 1px solid var(--tm-border); border-radius: 8px; padding: 8px; }
        .tm-metric small { display: block; font-size: 10px; color: var(--tm-text-muted); text-transform: uppercase; letter-spacing: .4px; }
        .tm-metric strong { font-size: 13.5px; }
        .tm-progress-track { height: 7px; border-radius: 999px; background: rgba(148,163,184,.25); overflow: hidden; }
        .tm-progress-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--tm-primary), #7c3aed); transition: width .4s ease; }
        .tm-progress-fill.warn { background: linear-gradient(90deg, var(--tm-warning), var(--tm-danger)); }
        .tm-progress-fill.ok { background: linear-gradient(90deg, var(--tm-success), #34d399); }
        .tm-progress-label { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--tm-text-secondary); margin-top: 5px; }

        /* Alertas y dashboard resumen */
        .tm-alerts { margin-top: 20px; display: flex; flex-direction: column; gap: 9px; }
        .tm-alert {
            display: flex; gap: 11px; align-items: flex-start;
            padding: 11px 14px; border-radius: var(--tm-radius);
            border: 1px solid var(--tm-border); background: var(--tm-bg-card);
            cursor: pointer; transition: transform .12s ease;
        }
        .tm-alert:hover { transform: translateX(2px); }
        .tm-alert-icon { font-size: 17px; line-height: 1.2; }
        .tm-alert strong { display: block; font-size: 13px; margin-bottom: 2px; }
        .tm-alert span { font-size: 12px; color: var(--tm-text-secondary); }
        .tm-alert-warning { border-left: 4px solid var(--tm-warning); }
        .tm-alert-danger  { border-left: 4px solid var(--tm-danger); }
        .tm-alert-ok      { border-left: 4px solid var(--tm-success); cursor: default; }
        .tm-dash-row { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; }
        .tm-panel { background: var(--tm-bg-card); border: 1px solid var(--tm-border); border-radius: var(--tm-radius); padding: 16px; }
        .tm-panel h3 { margin: 0 0 12px; font-size: 15px; display: flex; align-items: center; gap: 8px; }
        .tm-chart-wrap { display: flex; gap: 18px; align-items: center; flex-wrap: wrap; }
        .tm-chart-legend { display: flex; flex-direction: column; gap: 8px; font-size: 12.5px; }
        .tm-legend-item { display: flex; align-items: center; gap: 8px; color: var(--tm-text-secondary); }
        .tm-legend-dot { width: 11px; height: 11px; border-radius: 3px; flex-shrink: 0; }

        /* Configuración y Categorías Compacta (2 Columnas) */
        .tm-config-grid {
            display: grid;
            grid-template-columns: minmax(310px, 390px) minmax(0, 1fr);
            gap: 18px;
            align-items: start;
        }
        .tm-config-left-card {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 14px;
            padding: 14px;
            box-shadow: 0 1px 3px rgba(0,0,0,.05);
        }
        .tm-config-cover {
            width: 100%;
            height: 148px;
            border-radius: 10px;
            overflow: hidden;
            background: linear-gradient(135deg, #1e3a8a, #7c3aed);
            margin-bottom: 12px;
            border: 1px solid var(--tm-border);
        }
        .tm-config-cover img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            object-position: center;
            display: block;
        }
        .tm-config-title {
            font-size: 18px;
            font-weight: 800;
            margin: 4px 0 2px;
            letter-spacing: -.2px;
        }
        .tm-config-sub {
            font-size: 12.5px;
            color: var(--tm-text-secondary);
            margin-bottom: 10px;
        }
        .tm-config-meta-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 7px 10px;
            font-size: 12px;
            color: var(--tm-text-secondary);
            background: rgba(148,163,184,.07);
            border: 1px solid var(--tm-border);
            border-radius: 9px;
            padding: 9px 10px;
            margin-bottom: 10px;
        }
        .tm-config-notes {
            font-size: 12px;
            color: var(--tm-text-secondary);
            background: rgba(148,163,184,.06);
            border: 1px dashed var(--tm-border);
            border-radius: 8px;
            padding: 7px 10px;
            margin-bottom: 10px;
        }
        .tm-config-right-panel {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 14px;
            padding: 14px 16px;
            box-shadow: 0 1px 3px rgba(0,0,0,.05);
        }

        /* Acordeón compacto de categorías */
        .tm-accordion { display: flex; flex-direction: column; gap: 8px; }
        .tm-acc-item { background: var(--tm-bg-card); border: 1px solid var(--tm-border); border-radius: 10px; overflow: hidden; }
        .tm-acc-head {
            width: 100%;
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 10px 13px;
            background: none;
            border: none;
            cursor: pointer;
            color: var(--tm-text);
            font-family: inherit;
        }
        .tm-acc-head:hover { background: rgba(148,163,184,.07); }
        .tm-acc-icon { font-size: 16px; }
        .tm-acc-title { font-weight: 700; font-size: 13.5px; flex: 1; text-align: left; }
        .tm-acc-sum { font-size: 12.5px; color: var(--tm-text-secondary); font-weight: 700; font-variant-numeric: tabular-nums; }
        .tm-acc-chev { transition: transform .2s; color: var(--tm-text-muted); font-size: 11px; }
        .tm-acc-item.open .tm-acc-chev { transform: rotate(90deg); }
        .tm-acc-body { display: none; border-top: 1px solid var(--tm-border); padding: 6px 13px 11px; }
        .tm-acc-item.open .tm-acc-body { display: block; }
        .tm-subcat-row { display: flex; align-items: center; gap: 10px; padding: 8px 2px; border-bottom: 1px dashed var(--tm-border); }
        .tm-subcat-row:last-child { border-bottom: none; }
        .tm-subcat-info { flex: 1; min-width: 0; }
        .tm-subcat-name { font-size: 13px; font-weight: 600; }
        .tm-subcat-detail { font-size: 11.5px; color: var(--tm-text-muted); margin-top: 1px; }
        .tm-subcat-paid { font-size: 11px; color: var(--tm-success); white-space: nowrap; }
        .tm-subcat-total { font-size: 13px; font-weight: 700; white-space: nowrap; }
        .tm-pay-arrow {
            width: 30px; height: 30px; border-radius: 50%;
            border: 1px solid var(--tm-border); background: var(--tm-bg-card);
            color: var(--tm-primary); font-size: 13px; cursor: pointer;
            display: inline-flex; align-items: center; justify-content: center;
            transition: all .15s; flex-shrink: 0;
        }
        .tm-pay-arrow:hover { background: var(--tm-primary); color: #fff; transform: scale(1.06); }

        .tm-detail-section { margin-bottom: 22px; }
        .tm-detail-section-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
            margin-bottom: 12px;
        }
        .tm-detail-section-head h3 { margin: 0; font-size: 15.5px; display: flex; align-items: center; gap: 8px; }

        /* Minicalendario interactivo (sin mapa incrustado) */
        .tm-cal-strip-wrap {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 14px;
            padding: 12px 14px;
            margin-bottom: 14px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
        }
        .tm-cal-left-col {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
            width: 100%;
        }
        .tm-mini-cal-row { display: flex; gap: 10px; flex-wrap: wrap; }
        .tm-mini-cal {
            background: rgba(148,163,184,.06);
            border: 1px solid var(--tm-border);
            border-radius: 9px;
            padding: 7px 8px;
        }
        .tm-mini-cal-title {
            font-size: 10.5px; font-weight: 700; text-transform: capitalize;
            color: var(--tm-text-secondary); margin-bottom: 4px; text-align: center;
        }
        .tm-cal-grid { display: grid; grid-template-columns: repeat(7, 23px); gap: 2px; }
        .tm-cal-dow { font-size: 8.5px; font-weight: 800; color: var(--tm-text-muted); text-align: center; }
        .tm-cal-day {
            font-size: 10px;
            line-height: 22px;
            text-align: center;
            border-radius: 5px;
            color: var(--tm-text-muted);
            user-select: none;
            transition: all .14s ease;
        }
        .tm-cal-day.in {
            background: rgba(37,99,235,.13);
            color: var(--tm-primary);
            font-weight: 700;
            cursor: pointer;
        }
        .tm-cal-day.in:hover {
            background: rgba(37,99,235,.28);
            transform: scale(1.08);
        }
        .tm-cal-day.edge {
            background: rgba(37,99,235,.22);
            color: var(--tm-primary);
            font-weight: 800;
            cursor: pointer;
            border: 1px solid rgba(37,99,235,.4);
        }
        .tm-cal-day.selected-day {
            background: var(--tm-primary) !important;
            color: #fff !important;
            font-weight: 800 !important;
            box-shadow: 0 2px 6px rgba(37,99,235,.4);
        }
        .tm-cal-day.today-trip {
            background: var(--tm-success) !important;
            color: #fff !important;
            font-weight: 800 !important;
            box-shadow: 0 0 0 2px var(--tm-bg-card), 0 0 0 4px var(--tm-success);
        }
        .tm-cal-day.today-trip.selected-day {
            background: linear-gradient(135deg, var(--tm-success), var(--tm-primary)) !important;
        }
        .tm-cal-legend-inline {
            display: flex;
            flex-direction: column;
            gap: 5px;
            font-size: 12px;
            color: var(--tm-text-secondary);
        }
        .tm-cal-legend-item { display: flex; align-items: center; gap: 7px; }
        .tm-cal-swatch { width: 11px; height: 11px; border-radius: 4px; display: inline-block; }

        /* Carrusel horizontal de días */
        .tm-carousel { display: flex; align-items: stretch; gap: 10px; min-width: 0; }
        .tm-car-track {
            display: flex;
            gap: 14px;
            overflow-x: auto;
            scroll-behavior: smooth;
            padding: 4px 2px 12px;
            scrollbar-width: thin;
            flex: 1;
            min-width: 0;
        }
        .tm-car-track::-webkit-scrollbar { height: 6px; }
        .tm-car-track::-webkit-scrollbar-thumb { background: rgba(148,163,184,.4); border-radius: 999px; }
        .tm-car-arrow {
            flex: none;
            align-self: center;
            width: 38px;
            height: 38px;
            border-radius: 50%;
            border: 1px solid var(--tm-border);
            background: var(--tm-bg-card);
            color: var(--tm-text);
            font-size: 20px;
            line-height: 1;
            cursor: pointer;
            box-shadow: 0 3px 10px rgba(0,0,0,.1);
            display: flex;
            align-items: center;
            justify-content: center;
            transition: all .15s ease;
        }
        .tm-car-arrow:hover { background: var(--tm-primary); color: #fff; transform: scale(1.06); }

        .tm-day-card {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 12px;
            padding: 14px;
            transition: border-color .2s ease, box-shadow .2s ease, transform .15s ease;
        }
        .tm-day-card-h { flex: 0 0 435px; width: 435px; display: flex; flex-direction: column; }
        .tm-day-card.is-selected {
            border: 2px solid var(--tm-primary);
            box-shadow: 0 0 0 3px color-mix(in srgb, var(--tm-primary) 16%, transparent);
        }
        .tm-day-card.is-today {
            border: 2px solid var(--tm-success);
            background: linear-gradient(180deg, color-mix(in srgb, var(--tm-success) 7%, var(--tm-bg-card)) 0%, var(--tm-bg-card) 45%);
        }
        .tm-day-card.is-today.is-selected {
            border-color: var(--tm-success);
            box-shadow: 0 0 0 3px color-mix(in srgb, var(--tm-success) 22%, transparent);
        }
        .tm-today-badge {
            display: inline-block;
            background: var(--tm-success);
            color: #fff;
            font-size: 9.5px;
            font-weight: 800;
            padding: 2px 7px;
            border-radius: 999px;
            margin-left: 6px;
            vertical-align: middle;
            letter-spacing: .4px;
        }
        .tm-day-head {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 8px;
            margin-bottom: 10px;
            cursor: pointer;
        }
        .tm-day-title { font-size: 13.5px; font-weight: 700; }
        .tm-day-title small { display: block; font-weight: 500; color: var(--tm-text-muted); font-size: 11.5px; margin-top: 1px; }

        /* Resumen diario (Presupuesto, Real, Queda) */
        .tm-day-summary-pills {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 6px;
            background: rgba(148,163,184,.08);
            border: 1px solid var(--tm-border);
            border-radius: 8px;
            padding: 6px 8px;
            margin-bottom: 10px;
            font-variant-numeric: tabular-nums;
        }
        .tm-day-pill { text-align: center; }
        .tm-day-pill small { display: block; font-size: 9.5px; text-transform: uppercase; color: var(--tm-text-muted); font-weight: 700; }
        .tm-day-pill strong { font-size: 12.5px; }
        .tm-day-pill.pos strong { color: var(--tm-success); }
        .tm-day-pill.neg strong { color: var(--tm-danger); }

        /* Layout unificado: Carrusel izquierda + Resumen categorías con flechitas derecha */
        .tm-daily-layout {
            display: grid;
            grid-template-columns: minmax(0, 1fr) 320px;
            gap: 16px;
            align-items: start;
        }
        .tm-daily-layout.sidebar-collapsed {
            grid-template-columns: minmax(0, 1fr) 235px;
        }
        .tm-daily-cat-sidebar {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 14px;
            padding: 13px 14px;
            box-shadow: 0 1px 2px rgba(0,0,0,.04);
        }
        .tm-sidebar-toggle-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            cursor: pointer;
            user-select: none;
            padding: 2px 0;
        }
        .tm-sidebar-toggle-head:hover h4 { color: var(--tm-primary); }
        .tm-daily-cat-row {
            padding: 8px 10px;
            border-radius: 9px;
            border: 1px solid var(--tm-border);
            margin-bottom: 8px;
            transition: all .15s ease;
            background: var(--tm-bg-card);
        }
        .tm-daily-cat-row:hover { border-color: var(--tm-primary); }
        .tm-daily-cat-row.active-filter {
            border-color: var(--tm-primary);
            background: color-mix(in srgb, var(--tm-primary) 8%, var(--tm-bg-card));
            box-shadow: 0 0 0 2px color-mix(in srgb, var(--tm-primary) 20%, transparent);
        }
        .tm-cat-row-top {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 6px;
            cursor: pointer;
        }
        .tm-cat-chev-btn {
            background: none;
            border: none;
            color: var(--tm-text-muted);
            cursor: pointer;
            font-size: 10px;
            padding: 2px 5px;
            border-radius: 4px;
            transition: transform .15s, color .15s;
        }
        .tm-cat-chev-btn:hover { color: var(--tm-primary); background: rgba(148,163,184,.12); }
        .tm-cat-subitems {
            margin-top: 7px;
            padding-top: 6px;
            border-top: 1px dashed var(--tm-border);
            display: flex;
            flex-direction: column;
            gap: 4px;
            font-size: 11px;
        }
        .tm-cat-subitem-line {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 6px;
            color: var(--tm-text-secondary);
        }

        /* Fila unificada de Planificación + Presupuesto por día (ordenada por tiempo) */
        .tm-unified-head {
            display: grid;
            grid-template-columns: 1fr 64px 64px;
            gap: 6px;
            padding: 2px 6px 5px;
            font-size: 9px;
            font-weight: 800;
            letter-spacing: .5px;
            text-transform: uppercase;
            color: var(--tm-text-muted);
        }
        .tm-unified-list {
            display: flex;
            flex-direction: column;
            gap: 7px;
            flex: 1;
        }
        .tm-unified-row {
            display: grid;
            grid-template-columns: minmax(0, 1fr) 64px 64px;
            gap: 6px;
            align-items: center;
            padding: 8px 9px;
            border-radius: 10px;
            border: 1px solid var(--tm-border);
            border-left: 4px solid var(--act-color, var(--tm-primary));
            background: var(--tm-bg-card);
            transition: all .14s ease;
        }
        .tm-unified-row:hover {
            border-color: var(--tm-primary);
            box-shadow: 0 2px 8px rgba(15,23,42,.06);
        }
        .tm-unified-row.over {
            background: rgba(239,68,68,.05);
            border-color: rgba(239,68,68,.35);
        }
        .tm-unified-row.is-paid-line {
            background: rgba(16,185,129,.06);
        }
        .tm-unified-row.no-budget {
            grid-template-columns: minmax(0, 1fr) auto;
        }
        .tm-unified-main {
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 3px;
            cursor: pointer;
        }
        .tm-unified-top {
            display: flex;
            align-items: center;
            gap: 5px;
            flex-wrap: wrap;
        }
        .tm-unified-title-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
        }
        .tm-unified-title {
            font-size: 12.5px;
            font-weight: 700;
            color: var(--tm-text);
            line-height: 1.25;
            word-break: break-word;
        }
        .tm-add-budget-pill {
            padding: 4px 8px;
            border-radius: 7px;
            border: 1px dashed var(--tm-border);
            background: rgba(148,163,184,.07);
            color: var(--tm-text-secondary);
            font-size: 11px;
            font-weight: 700;
            cursor: pointer;
            white-space: nowrap;
            font-family: inherit;
            transition: all .14s ease;
        }
        .tm-add-budget-pill:hover {
            border-color: var(--tm-primary);
            color: var(--tm-primary);
            background: rgba(37,99,235,.08);
        }

        .tm-act-map-btn {
            flex: none;
            width: 28px;
            height: 28px;
            border-radius: 7px;
            border: 1px solid var(--tm-border);
            background: var(--tm-bg);
            color: var(--tm-text-secondary);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            text-decoration: none;
            transition: all .15s ease;
        }
        .tm-act-map-btn.has-url {
            background: rgba(37,99,235,.12);
            border-color: rgba(37,99,235,.45);
            color: var(--tm-primary);
        }
        .tm-act-map-btn:hover {
            background: var(--tm-primary);
            border-color: var(--tm-primary);
            color: #fff;
            transform: scale(1.07);
        }
        .tm-act-cat-pill {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 10px;
            font-weight: 700;
            padding: 1px 7px;
            border-radius: 999px;
            background: color-mix(in srgb, var(--act-color, var(--tm-primary)) 14%, transparent);
            color: var(--act-color, var(--tm-primary));
        }
        .tm-act-time { font-size: 11px; color: var(--tm-text-muted); font-weight: 600; }
        .tm-act-note {
            font-size: 10.5px;
            color: var(--tm-text-secondary);
            background: rgba(148,163,184,.08);
            padding: 3px 6px;
            border-radius: 6px;
            line-height: 1.3;
        }
        .tm-due-tag {
            font-size: 9px;
            padding: 1px 4px;
            border-radius: 4px;
            background: rgba(245,158,11,.15);
            color: #b45309;
            font-weight: 700;
            flex: none;
        }

        .tm-input {
            width: 100%;
            padding: 8px 10px;
            border-radius: 8px;
            border: 1px solid var(--tm-border);
            background: var(--tm-bg);
            color: var(--tm-text);
            font-size: 13px;
            font-family: inherit;
        }
        .tm-input:focus { outline: 2px solid var(--tm-primary); outline-offset: -1px; }
        .tm-input-xs { padding: 4px 5px; font-size: 11.5px; border-radius: 6px; text-align: right; cursor: pointer; }
        .tm-input-xs.neg { border-color: var(--tm-danger); color: var(--tm-danger); font-weight: 700; }
        .tm-del { background: none; border: none; color: var(--tm-text-muted); cursor: pointer; font-size: 13px; padding: 0; }
        .tm-del:hover { color: var(--tm-danger); }

        .tm-status-tick {
            width: 23px;
            height: 23px;
            border-radius: 6px;
            border: 1.5px solid var(--tm-border);
            background: var(--tm-bg);
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 12px;
            padding: 0;
            transition: transform .12s, border-color .12s, background .12s;
        }
        .tm-status-tick:hover { transform: scale(1.12); border-color: var(--tm-primary); }
        .tm-status-tick.st-paid { border-color: var(--tm-success); background: rgba(16,185,129,.2); }
        .tm-status-tick.st-res  { border-color: var(--tm-warning); background: rgba(245,158,11,.2); }

        /* Mini-dial numérico flotante 100% OPACO */
        .tm-num-dial {
            position: fixed;
            z-index: 2500;
            background: #ffffff !important;
            color: #0f172a !important;
            border: 2px solid #2563eb;
            border-radius: 13px;
            padding: 11px;
            box-shadow: 0 18px 42px rgba(15,23,42,.38);
            width: 264px;
            opacity: 1 !important;
            backdrop-filter: none !important;
            animation: tmPop .14s ease;
        }
        body.dark .tm-num-dial,
        body.dark-mode .tm-num-dial,
        [data-theme="dark"] .tm-num-dial {
            background: #1e293b !important;
            color: #f8fafc !important;
            border-color: #3b82f6;
        }
        .tm-num-dial-head {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 11px;
            font-weight: 800;
            margin-bottom: 7px;
        }
        .tm-dial-direct-row {
            display: flex;
            align-items: center;
            gap: 6px;
            margin-bottom: 8px;
        }
        .tm-dial-direct-input {
            width: 100%;
            padding: 6px 9px;
            border-radius: 8px;
            border: 1.5px solid #2563eb;
            background: #f8fafc;
            color: #0f172a;
            font-size: 15px;
            font-weight: 800;
            text-align: right;
            font-family: inherit;
        }
        body.dark .tm-dial-direct-input,
        body.dark-mode .tm-dial-direct-input,
        [data-theme="dark"] .tm-dial-direct-input {
            background: #0f172a;
            color: #f8fafc;
            border-color: #3b82f6;
        }
        .tm-num-dial-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 5px;
            margin-bottom: 8px;
        }
        .tm-dial-btn {
            padding: 6px 4px;
            border-radius: 7px;
            border: 1px solid #cbd5e1;
            background: #eff6ff;
            color: #1d4ed8;
            font-size: 12px;
            font-weight: 800;
            cursor: pointer;
            font-family: inherit;
            transition: transform .1s, background .12s;
        }
        .tm-dial-btn:hover { background: #dbeafe; transform: translateY(-1px); }
        .tm-dial-btn.sub {
            background: #fef2f2;
            border-color: #fecaca;
            color: #b91c1c;
        }
        .tm-dial-btn.sub:hover { background: #fee2e2; }
        body.dark .tm-dial-btn,
        body.dark-mode .tm-dial-btn,
        [data-theme="dark"] .tm-dial-btn {
            background: #1e3a8a;
            border-color: #3b82f6;
            color: #dbeafe;
        }
        body.dark .tm-dial-btn.sub,
        body.dark-mode .tm-dial-btn.sub,
        [data-theme="dark"] .tm-dial-btn.sub {
            background: #450a0a;
            border-color: #ef4444;
            color: #fecaca;
        }
        .tm-dial-actions {
            display: flex;
            gap: 6px;
            align-items: center;
            justify-content: flex-end;
        }

        /* Selector de hora inicio y fin */
        .tm-time-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
        }
        .tm-time-box {
            background: rgba(148,163,184,.07);
            border: 1px solid var(--tm-border);
            border-radius: 9px;
            padding: 8px 9px;
        }
        .tm-time-box-head {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 10.5px;
            font-weight: 800;
            text-transform: uppercase;
            color: var(--tm-text-secondary);
            margin-bottom: 6px;
        }
        .tm-time-selects {
            display: flex;
            align-items: center;
            gap: 4px;
        }
        .tm-time-sel {
            padding: 5px 6px;
            border-radius: 7px;
            border: 1px solid var(--tm-border);
            background: var(--tm-bg-card);
            color: var(--tm-text);
            font-size: 13px;
            font-weight: 700;
            font-family: inherit;
            cursor: pointer;
            flex: 1;
            min-width: 54px;
        }
        .tm-time-chips {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
            margin-top: 6px;
        }

        .tm-ai-config-box {
            border: 1px solid var(--tm-border);
            border-radius: 10px;
            padding: 9px 12px;
            background: rgba(148,163,184,.06);
            font-size: 12px;
        }
        .tm-ai-config-box summary {
            cursor: pointer;
            font-weight: 700;
            color: var(--tm-text-secondary);
            user-select: none;
        }

        /* Pestaña Documentos */
        .tm-drive-banner {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            flex-wrap: wrap;
            padding: 13px 16px;
            border-radius: 12px;
            border: 1px dashed var(--tm-primary);
            background: color-mix(in srgb, var(--tm-primary) 6%, var(--tm-bg-card));
            margin-bottom: 16px;
        }
        .tm-doc-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
            gap: 14px;
        }
        .tm-doc-card {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 12px;
            padding: 14px 16px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            transition: box-shadow .15s;
        }
        .tm-doc-card:hover { box-shadow: var(--tm-shadow); }

        /* Ahorro y financiación */
        .tm-fund-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; margin-bottom: 16px; }
        .tm-fund-card { background: var(--tm-bg-card); border: 1px solid var(--tm-border); border-radius: 12px; padding: 13px 15px; }
        .tm-fund-card small { display: block; font-size: 10.5px; text-transform: uppercase; letter-spacing: .5px; color: var(--tm-text-muted); margin-bottom: 4px; }
        .tm-fund-card strong { font-size: 17px; letter-spacing: -.3px; }

        .tm-payers-table-wrap {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 12px;
            overflow: hidden;
        }
        .tm-payers-col-header {
            display: grid;
            grid-template-columns: minmax(160px, 1.4fr) repeat(3, minmax(100px, 1fr)) 135px;
            gap: 12px;
            padding: 10px 16px;
            background: rgba(148,163,184,.09);
            border-bottom: 1px solid var(--tm-border);
            font-size: 10.5px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: .5px;
            color: var(--tm-text-muted);
        }
        .tm-payers-list { display: flex; flex-direction: column; }
        .tm-payer-card {
            border-bottom: 1px solid var(--tm-border);
        }
        .tm-payer-card:last-child { border-bottom: none; }
        .tm-payer-head {
            display: grid;
            grid-template-columns: minmax(160px, 1.4fr) repeat(3, minmax(100px, 1fr)) 135px;
            gap: 12px;
            align-items: center;
            padding: 12px 16px;
            cursor: pointer;
            transition: background .12s;
        }
        .tm-payer-head:hover { background: rgba(148,163,184,.05); }
        .tm-payer-stat strong { font-size: 13.5px; font-variant-numeric: tabular-nums; }
        .tm-payer-body {
            display: none;
            border-top: 1px dashed var(--tm-border);
            padding: 12px 16px 14px;
            background: rgba(148,163,184,.03);
        }
        .tm-payer-card.open .tm-payer-body { display: block; }

        .tm-save-hero { text-align: center; padding: 24px 18px; }
        .tm-save-hero .tm-big { font-size: 32px; font-weight: 800; letter-spacing: -1px; }
        .tm-save-bar { height: 12px; border-radius: 999px; background: rgba(148,163,184,.25); overflow: hidden; margin: 14px 0 8px; }
        .tm-save-bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--tm-success), #34d399); transition: width .5s ease; }
        .tm-two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 18px; }
        .tm-list { list-style: none; margin: 0; padding: 0; }
        .tm-list li { display: flex; justify-content: space-between; gap: 10px; padding: 9px 4px; border-bottom: 1px dashed var(--tm-border); font-size: 13px; }
        .tm-list li:last-child { border-bottom: none; }
        .tm-list .muted { color: var(--tm-text-muted); font-size: 12px; }

        /* Modales 100% opacos */
        .tm-modal-overlay {
            position: fixed;
            inset: 0;
            background: rgba(15,23,42,.62);
            backdrop-filter: blur(3px);
            display: none;
            align-items: center;
            justify-content: center;
            z-index: 1000;
            padding: 18px;
        }
        .tm-modal-overlay.active { display: flex; animation: tmFade .2s ease; }
        .tm-modal {
            background: #ffffff;
            color: var(--tm-text);
            border-radius: 14px;
            width: 100%;
            max-width: 580px;
            max-height: 88vh;
            overflow-y: auto;
            box-shadow: 0 24px 60px rgba(0,0,0,.35);
            border: 1px solid var(--tm-border);
            animation: tmPop .22s ease;
        }
        body.dark .tm-modal,
        body.dark-mode .tm-modal,
        [data-theme="dark"] .tm-modal {
            background: #1e293b;
        }
        .tm-modal.tm-modal-lg { max-width: 720px; }
        .tm-modal.tm-modal-xl { max-width: 960px; }
        .tm-ai-dropzone {
            border: 2px dashed var(--tm-primary);
            border-radius: 12px;
            padding: 16px;
            text-align: center;
            background: color-mix(in srgb, var(--tm-primary) 5%, var(--tm-bg-card));
            cursor: pointer;
            transition: background .15s, border-color .15s;
        }
        .tm-ai-dropzone:hover, .tm-ai-dropzone.dragover {
            background: color-mix(in srgb, var(--tm-primary) 12%, var(--tm-bg-card));
        }
        .tm-ai-preview-wrap {
            max-height: 330px;
            overflow: auto;
            border: 1px solid var(--tm-border);
            border-radius: 10px;
            margin-top: 12px;
        }
        .tm-ai-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 12px;
        }
        .tm-ai-table th, .tm-ai-table td {
            padding: 6px 7px;
            border-bottom: 1px solid var(--tm-border);
            text-align: left;
            vertical-align: middle;
        }
        .tm-ai-table thead th {
            position: sticky;
            top: 0;
            background: var(--tm-bg-card);
            z-index: 1;
            font-size: 10px;
            text-transform: uppercase;
            color: var(--tm-text-muted);
        }
        @keyframes tmPop { from { transform: scale(.96) translateY(10px); opacity: 0; } to { transform: none; opacity: 1; } }
        .tm-modal-head {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 12px;
            padding: 16px 20px 13px;
            border-bottom: 1px solid var(--tm-border);
            position: sticky;
            top: 0;
            background: inherit;
            z-index: 2;
        }
        .tm-modal-head h3 { margin: 0; font-size: 16px; }
        .tm-modal-head p { margin: 3px 0 0; font-size: 12.5px; color: var(--tm-text-muted); }
        .tm-modal-close { background: none; border: none; font-size: 22px; color: var(--tm-text-muted); cursor: pointer; line-height: 1; }
        .tm-modal-close:hover { color: var(--tm-danger); }
        .tm-modal-body { padding: 15px 20px 18px; }
        .tm-form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
        .tm-field label { display: block; font-size: 11px; font-weight: 700; color: var(--tm-text-secondary); margin-bottom: 4px; text-transform: uppercase; letter-spacing: .3px; }
        .tm-field.full { grid-column: 1 / -1; }
        .tm-kv { display: grid; grid-template-columns: 130px 1fr; gap: 6px 12px; font-size: 13.5px; margin-bottom: 14px; }
        .tm-kv dt { color: var(--tm-text-muted); }
        .tm-kv dd { margin: 0; font-weight: 600; }

        /* Tabla global de categorías y filtros */
        .tm-empty { text-align: center; padding: 30px 18px; color: var(--tm-text-muted); font-size: 13px; }
        .tm-filterbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
        .tm-seg { display: inline-flex; background: rgba(148,163,184,.14); border: 1px solid var(--tm-border); border-radius: 999px; padding: 3px; gap: 2px; }
        .tm-seg-btn { border: none; background: transparent; color: var(--tm-text-secondary); font-size: 12.5px; font-weight: 600; padding: 6px 13px; border-radius: 999px; cursor: pointer; font-family: inherit; transition: all .15s ease; white-space: nowrap; }
        .tm-seg-btn:hover { color: var(--tm-text); }
        .tm-seg-btn.active { background: var(--tm-bg-card); color: var(--tm-primary); box-shadow: 0 1px 4px rgba(0,0,0,.12); }
        .tm-select-sm { padding: 7px 10px; font-size: 12.5px; min-width: 170px; }
        .tm-xscroll { overflow-x: auto; scrollbar-width: thin; }
        .tm-xtable { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 540px; }
        .tm-xtable th, .tm-xtable td { padding: 9px 11px; border-bottom: 1px solid var(--tm-border); text-align: left; white-space: nowrap; }
        .tm-xtable thead th { font-size: 10px; text-transform: uppercase; letter-spacing: .5px; color: var(--tm-text-muted); background: rgba(148,163,184,.07); position: sticky; top: 0; }
        .tm-th-num, .tm-td-num { text-align: right; font-variant-numeric: tabular-nums; }
        .tm-td-num.tm-zero { color: var(--tm-text-muted); }
        .tm-td-num.tm-strong { font-weight: 800; }
        .tm-xrow { cursor: pointer; transition: background .12s ease; }
        .tm-xrow:hover { background: rgba(37,99,235,.06); }
        .tm-xtotal td { font-weight: 800; border-top: 2px solid var(--tm-border); border-bottom: none; background: rgba(148,163,184,.07); }
        .tm-hint { font-size: 12px; color: var(--tm-text-muted); margin: 10px 2px 0; }

        @media (max-width: 980px) {
            .tm-dash-row, .tm-two-col, .tm-daily-layout, .tm-config-grid { grid-template-columns: 1fr; }
            .tm-payers-col-header { display: none; }
            .tm-payer-head { grid-template-columns: 1fr 1fr; }
        }
        @media (max-width: 640px) {
            .tm-metrics { grid-template-columns: 1fr; }
            .tm-form-grid { grid-template-columns: 1fr; }
            .tm-select { min-width: 160px; }
            .tm-day-card-h { flex: 0 0 345px; width: 345px; }
            .tm-modal { width: 100%; max-width: 100vw; max-height: 92vh; border-radius: 18px 18px 0 0; margin: auto 0 0 0; }
        }
    `;
    }

    /* =========================================================================
       4. CLASE PRINCIPAL TripManager
       ========================================================================= */
    class TripManager {
        constructor(mountOrSelector, options = {}) {
            this.mount = typeof mountOrSelector === 'string'
                ? document.querySelector(mountOrSelector)
                : mountOrSelector;
            if (!this.mount) throw new Error('[TripManager] No se encontró el contenedor de montaje.');

            this.data = options.data || JSON.parse(JSON.stringify(mockData));
            this.onChange = typeof options.onChange === 'function' ? options.onChange : null;

            this.state = {
                activeTab: 'resumen',
                detailTab: 'config',
                selectedTripId: null,
                selectedDayIso: null,
                dailyCatFilter: '',
                dailyScope: 'day', // 'day' | 'all'
                catSidebarCollapsed: false,
                openDailyCatItems: {},
                openCategories: {},
                openPayers: {},
                openGlobalPayers: {},
                statusFilter: 'proximos',
                monthFilter: ''
            };

            this._activeDial = null;

            this._onKeydown = (e) => {
                if (e.key === 'Escape') {
                    this._closeNumberDial();
                    this.closeModal();
                }
            };

            this._reloadFromStorage = () => {
                try {
                    const parsed = (window.App && typeof App.loadStored === 'function')
                        ? App.loadStored('finanzas_viajes_v2', null)
                        : JSON.parse(localStorage.getItem('finanzas_viajes_v2') || 'null');
                    if (parsed && Array.isArray(parsed.trips)) this.data = parsed;
                } catch (e) {}
            };

            this._onModuleChange = (e) => {
                if (this._isInternalSync) return;
                const src = e && e.detail && e.detail.source;
                if (src === 'viajes') return;
                this._reloadFromStorage();
                if (this.mounted && this.mount && this.mount.isConnected) {
                    try { this.render(); } catch (err) {}
                }
            };
            this._onDataRefreshed = () => {
                if (this._isInternalSync) return;
                this._reloadFromStorage();
                if (this.mounted && this.mount && this.mount.isConnected) {
                    try { this.render(); } catch (err) {}
                }
            };
            document.addEventListener('app:module-changed', this._onModuleChange);
            document.addEventListener('app:data-refreshed', this._onDataRefreshed);

            this._reloadFromStorage();

            this._isInternalSync = false;
            this._persistTimer = null;
            this._persist = () => {
                this._isInternalSync = true;
                try {
                    if (window.App && typeof App.saveStored === 'function') {
                        App.saveStored('finanzas_viajes_v2', this.data);
                    } else {
                        try { localStorage.setItem('finanzas_viajes_v2', JSON.stringify(this.data)); } catch (e) {}
                    }
                } finally {
                    this._isInternalSync = false;
                }
            };
            this._schedulePersist = () => {
                clearTimeout(this._persistTimer);
                this._persistTimer = setTimeout(() => this._persist(), 350);
            };
            window.addEventListener('beforeunload', () => this._persist());

            this.mounted = false;
        }

        /* --------------------- Helpers de perfiles y cuentas --------------------- */
        _getProfiles() {
            try {
                const d = window.App && App.data ? App.data : null;
                if (d && Array.isArray(d.profiles) && d.profiles.length) {
                    const names = d.profiles.map(p => p && p.name).filter(Boolean);
                    if (names.length) return names;
                }
            } catch (e) {}
            return ['Nena', 'Bombón'];
        }

        _getAccounts() {
            try {
                if (window.App && typeof App.getAccounts === 'function') {
                    const accs = App.getAccounts();
                    if (Array.isArray(accs) && accs.length) return accs.map(a => a.name).filter(Boolean);
                }
                const st = window.DineroApp && typeof DineroApp.getState === 'function' ? DineroApp.getState() : null;
                if (st) {
                    const list = (st.accounts || []).concat(st.wallets || []);
                    if (list.length) return [...new Set(list.map(a => a.name).filter(Boolean))];
                }
            } catch (e) {}
            return ['Cuenta Común', 'Trade Republic'];
        }

        _catStyle(name) {
            if (CATEGORY_META[name]) return CATEGORY_META[name];
            const palette = ['#2563eb', '#7c3aed', '#06b6d4', '#f59e0b', '#10b981', '#ec4899', '#0ea5e9', '#a855f7'];
            let h = 0;
            for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
            return { icon: '📌', color: palette[h % palette.length] };
        }

        /* --------------------- Utilidades de fecha y formato --------------------- */
        static fmt(n) {
            return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n || 0);
        }
        static parseDate(str) { return new Date(String(str).slice(0, 10) + 'T00:00:00'); }
        static iso(d) {
            const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${dd}`;
        }
        static longDate(str) {
            const d = TripManager.parseDate(str);
            return d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        }
        static shortDate(str) {
            return TripManager.parseDate(str).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
        }
        static dayShort(str) {
            return TripManager.parseDate(str).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
        }
        static cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
        static esc(s) {
            return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            }[c]));
        }
        static daysBetween(a, b) {
            return Math.round((TripManager.parseDate(b) - TripManager.parseDate(a)) / 86400000);
        }
        static uid(prefix) { return prefix + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3); }

        _parseTimeRange(raw) {
            const str = String(raw || '').trim();
            if (!str || str === '—') return { start: '', end: '' };
            const matches = str.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g);
            if (!matches || !matches.length) return { start: '', end: '' };
            const pad = (t) => {
                const [h, m] = t.split(':');
                return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
            };
            return {
                start: pad(matches[0]),
                end: matches[1] ? pad(matches[1]) : ''
            };
        }

        _formatTimeRange(start, end) {
            const s = (start || '').trim();
            const e = (end || '').trim();
            if (s && e) return `${s}–${e}`;
            if (s) return s;
            if (e) return `Hasta ${e}`;
            return '—';
        }

        _timeSortKey(rawTime) {
            const str = String(rawTime || '').trim();
            if (!str || str === '—') return 99999;
            const m = str.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
            if (!m) return 99999;
            return (parseInt(m[1], 10) * 60) + parseInt(m[2], 10);
        }

        _renderTimePickerWidget(prefix, startVal, endVal) {
            const buildOptions = (max, step, curVal) => {
                const vals = [];
                for (let i = 0; i < max; i += step) vals.push(String(i).padStart(2, '0'));
                if (curVal && !vals.includes(curVal)) vals.push(curVal);
                vals.sort();
                return ['<option value="">--</option>'].concat(
                    vals.map(v => `<option value="${v}" ${v === curVal ? 'selected' : ''}>${v}</option>`)
                ).join('');
            };

            const [sh, sm] = startVal ? startVal.split(':') : ['', ''];
            const [eh, em] = endVal ? endVal.split(':') : ['', ''];

            return `
            <div class="tm-time-grid">
                <div class="tm-time-box">
                    <div class="tm-time-box-head">
                        <span>🕒 Hora inicio (opcional)</span>
                        <button type="button" class="tm-del" data-tp-clear="start" title="Quitar hora inicio">✕</button>
                    </div>
                    <div class="tm-time-selects">
                        <select class="tm-time-sel" id="${prefix}-sh" aria-label="Hora inicio">${buildOptions(24, 1, sh)}</select>
                        <strong>:</strong>
                        <select class="tm-time-sel" id="${prefix}-sm" aria-label="Minutos inicio">${buildOptions(60, 5, sm)}</select>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-step="start:-15" title="-15 min">-15m</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-step="start:15" title="+15 min">+15m</button>
                    </div>
                    <div class="tm-time-chips">
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-preset="08:30">08:30</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-preset="10:00">10:00</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-preset="13:30">13:30</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-preset="16:30">16:30</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-preset="20:30">20:30</button>
                    </div>
                </div>

                <div class="tm-time-box">
                    <div class="tm-time-box-head">
                        <span>🏁 Hora fin (opcional)</span>
                        <button type="button" class="tm-del" data-tp-clear="end" title="Quitar hora fin">✕</button>
                    </div>
                    <div class="tm-time-selects">
                        <select class="tm-time-sel" id="${prefix}-eh" aria-label="Hora fin">${buildOptions(24, 1, eh)}</select>
                        <strong>:</strong>
                        <select class="tm-time-sel" id="${prefix}-em" aria-label="Minutos fin">${buildOptions(60, 5, em)}</select>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-step="end:-15" title="-15 min">-15m</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-step="end:15" title="+15 min">+15m</button>
                    </div>
                    <div class="tm-time-chips">
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-dur="30">+30m</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-dur="60">+1h</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-dur="90">+1h30</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-dur="120">+2h</button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-tp-dur="180">+3h</button>
                    </div>
                </div>
            </div>`;
        }

        _bindTimePickerWidget(container, prefix) {
            const shEl = container.querySelector(`#${prefix}-sh`);
            const smEl = container.querySelector(`#${prefix}-sm`);
            const ehEl = container.querySelector(`#${prefix}-eh`);
            const emEl = container.querySelector(`#${prefix}-em`);

            const setPair = (hEl, mEl, totalMins) => {
                const wrapped = ((totalMins % 1440) + 1440) % 1440;
                const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
                const mm = String(wrapped % 60).padStart(2, '0');
                if (![...mEl.options].some(o => o.value === mm)) {
                    const opt = document.createElement('option');
                    opt.value = mm;
                    opt.textContent = mm;
                    mEl.appendChild(opt);
                }
                hEl.value = hh;
                mEl.value = mm;
            };

            const getMins = (hEl, mEl) => {
                if (!hEl.value) return null;
                return (parseInt(hEl.value, 10) * 60) + (parseInt(mEl.value || '0', 10) || 0);
            };

            shEl.addEventListener('change', () => {
                if (shEl.value && !smEl.value) smEl.value = '00';
                if (!shEl.value) smEl.value = '';
            });
            ehEl.addEventListener('change', () => {
                if (ehEl.value && !emEl.value) emEl.value = '00';
                if (!ehEl.value) emEl.value = '';
            });

            container.querySelectorAll('[data-tp-clear]').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (btn.dataset.tpClear === 'start') { shEl.value = ''; smEl.value = ''; }
                    else { ehEl.value = ''; emEl.value = ''; }
                });
            });

            container.querySelectorAll('[data-tp-preset]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const [h, m] = btn.dataset.tpPreset.split(':');
                    shEl.value = h;
                    smEl.value = m;
                });
            });

            container.querySelectorAll('[data-tp-step]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const [which, deltaStr] = btn.dataset.tpStep.split(':');
                    const delta = parseInt(deltaStr, 10);
                    if (which === 'start') {
                        const cur = getMins(shEl, smEl);
                        setPair(shEl, smEl, (cur !== null ? cur : 9 * 60) + delta);
                    } else {
                        const cur = getMins(ehEl, emEl);
                        const base = cur !== null ? cur : (getMins(shEl, smEl) !== null ? getMins(shEl, smEl) + 60 : 10 * 60);
                        setPair(ehEl, emEl, base + delta);
                    }
                });
            });

            container.querySelectorAll('[data-tp-dur]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const dur = parseInt(btn.dataset.tpDur, 10);
                    let startM = getMins(shEl, smEl);
                    if (startM === null) {
                        startM = 9 * 60;
                        setPair(shEl, smEl, startM);
                    }
                    setPair(ehEl, emEl, startM + dur);
                });
            });

            return {
                getStart: () => (shEl.value ? `${shEl.value}:${smEl.value || '00'}` : ''),
                getEnd: () => (ehEl.value ? `${ehEl.value}:${emEl.value || '00'}` : '')
            };
        }

        get today() { return TripManager.iso(new Date()); }
        get trips() { return this.data.trips; }
        get selectedTrip() { return this.trips.find(t => t.id === this.state.selectedTripId) || null; }
        getState() { return JSON.parse(JSON.stringify(this.data)); }

        /* --------------------- Inicialización y migración segura --------------------- */
        _generateDaysForTrip(startDate, endDate) {
            const days = [];
            const cur = TripManager.parseDate(startDate);
            const end = TripManager.parseDate(endDate);
            if (isNaN(cur.getTime()) || isNaN(end.getTime())) return days;
            while (cur <= end) {
                days.push({ date: TripManager.iso(cur), items: [] });
                cur.setDate(cur.getDate() + 1);
            }
            return days;
        }

        _ensureDays(trip) {
            if (!trip || !trip.startDate || !trip.endDate) return;
            if (!Array.isArray(trip.days) || trip.days.length === 0) {
                trip.days = this._generateDaysForTrip(trip.startDate, trip.endDate);
            }
            if (!Array.isArray(trip.activities)) trip.activities = [];
            if (!Array.isArray(trip.documents)) trip.documents = [];
            if (!Array.isArray(trip.planningTips)) trip.planningTips = [];
            if (typeof trip.planningNotes !== 'string') trip.planningNotes = '';
            if (!Array.isArray(trip.fundingSources)) trip.fundingSources = [];

            const actById = new Map((trip.activities || []).map(a => [a.id, a]));
            trip.days.forEach(d => {
                if (!Array.isArray(d.items)) d.items = [];
                d.items.forEach(it => {
                    if (!it.id) it.id = TripManager.uid('di');
                    if (!it.status || !ITEM_STATUS_META[it.status]) {
                        it.status = ((it.real || 0) >= (it.budgeted || 0) && (it.real || 0) > 0) ? 'pagado' : 'no_reservado';
                    }
                    if (typeof it.dueDate !== 'string') it.dueDate = '';
                    if (typeof it.notifyDaysBefore !== 'number') it.notifyDaysBefore = 0;
                    if (typeof it.notes !== 'string') it.notes = '';
                    if (it.activityId && actById.has(it.activityId)) {
                        it.time = actById.get(it.activityId).time || '—';
                    }
                });
            });
        }

        _getOrCreateDefaultCategories(trip) {
            if (!Array.isArray(trip.categories)) trip.categories = [];
            if (trip.categories.length === 0) {
                trip.categories = [
                    { id: 'cat-avion',       name: 'Avión',       icon: '✈️', items: [] },
                    { id: 'cat-transporte',  name: 'Transporte',  icon: '🚆', items: [] },
                    { id: 'cat-alojamiento', name: 'Alojamiento', icon: '🏨', items: [] },
                    { id: 'cat-comida',      name: 'Comida',      icon: '🍽️', items: [] },
                    { id: 'cat-actividades', name: 'Actividades', icon: '🎟️', items: [] },
                    { id: 'cat-otros',       name: 'Otros',       icon: '📦', items: [] }
                ];
                this._schedulePersist();
            }
            return trip.categories;
        }

        /* =========================================================================
           SINCRONIZACIÓN BIDIRECCIONAL: PLANIFICACIÓN <-> PRESUPUESTO DIARIO
           ========================================================================= */
        _sortDayItemsLikePlanning(trip, dayObj) {
            if (!dayObj || !Array.isArray(dayObj.items)) return;

            const actById = new Map((trip.activities || []).map(a => [a.id, a]));
            dayObj.items.forEach(it => {
                if (it.activityId && actById.has(it.activityId)) {
                    it.time = actById.get(it.activityId).time || it.time || '—';
                }
            });

            dayObj.items.sort((a, b) => {
                const ta = this._timeSortKey(a.time);
                const tb = this._timeSortKey(b.time);
                if (ta !== tb) return ta - tb;
                return String(a.description || a.category || '').localeCompare(String(b.description || b.category || ''));
            });
        }

        _syncActivityToDailyBudget(trip, activity, extraBudgetFields = null) {
            this._ensureDays(trip);
            trip.days.forEach(d => {
                if (d.date !== activity.day) {
                    d.items = (d.items || []).filter(it => it.activityId !== activity.id);
                }
            });

            const targetDay = trip.days.find(d => d.date === activity.day);
            if (!targetDay) return;

            const existingIdx = targetDay.items.findIndex(it => it.activityId === activity.id);
            const shouldLink = extraBudgetFields ? !!extraBudgetFields.linkToBudget : ((Number(activity.cost) || 0) > 0 || existingIdx >= 0);

            if (!shouldLink) {
                if (existingIdx >= 0) targetDay.items.splice(existingIdx, 1);
                return;
            }

            const cost = Math.max(Number(activity.cost) || 0, 0);
            const realVal = extraBudgetFields && typeof extraBudgetFields.real === 'number'
                ? Math.max(extraBudgetFields.real, 0)
                : (existingIdx >= 0 ? (targetDay.items[existingIdx].real || 0) : 0);

            const statusVal = extraBudgetFields && extraBudgetFields.status
                ? extraBudgetFields.status
                : (existingIdx >= 0 ? (targetDay.items[existingIdx].status || 'no_reservado') : 'no_reservado');

            const dueDateVal = extraBudgetFields && typeof extraBudgetFields.dueDate === 'string'
                ? extraBudgetFields.dueDate
                : (existingIdx >= 0 ? (targetDay.items[existingIdx].dueDate || '') : '');

            const notifyVal = extraBudgetFields && typeof extraBudgetFields.notifyDaysBefore === 'number'
                ? extraBudgetFields.notifyDaysBefore
                : (existingIdx >= 0 ? (targetDay.items[existingIdx].notifyDaysBefore || 0) : 0);

            if (existingIdx >= 0) {
                Object.assign(targetDay.items[existingIdx], {
                    category: activity.category || 'Actividades',
                    description: activity.title,
                    time: activity.time || '—',
                    budgeted: cost,
                    real: realVal,
                    status: statusVal,
                    dueDate: dueDateVal,
                    notifyDaysBefore: notifyVal,
                    notes: activity.notes || ''
                });
            } else {
                targetDay.items.push({
                    id: TripManager.uid('di'),
                    activityId: activity.id,
                    category: activity.category || 'Actividades',
                    description: activity.title,
                    time: activity.time || '—',
                    budgeted: cost,
                    real: realVal,
                    status: statusVal,
                    dueDate: dueDateVal,
                    notifyDaysBefore: notifyVal,
                    notes: activity.notes || ''
                });
            }

            this._sortDayItemsLikePlanning(trip, targetDay);
        }

        _removeActivityFromDailyBudget(trip, activityId) {
            if (!trip || !Array.isArray(trip.days)) return;
            trip.days.forEach(d => {
                d.items = (d.items || []).filter(it => it.activityId !== activityId);
            });
        }

        /* --------------------- Cálculos financieros del viaje --------------------- */
        filteredTrips() {
            let list = [...this.trips];
            if (this.state.statusFilter === 'finalizados') list = list.filter(t => this.statusOf(t) === 'realizado');
            else list = list.filter(t => this.statusOf(t) !== 'realizado');
            if (this.state.monthFilter) list = list.filter(t => this._tripMonths(t).includes(this.state.monthFilter));
            return list.sort((a, b) => a.startDate.localeCompare(b.startDate));
        }

        _tripMonths(trip) {
            const months = [];
            const s = TripManager.parseDate(trip.startDate), e = TripManager.parseDate(trip.endDate);
            const d = new Date(s.getFullYear(), s.getMonth(), 1);
            while (d <= e) {
                months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
                d.setMonth(d.getMonth() + 1);
            }
            return months;
        }

        _monthOptions() {
            const set = new Set();
            this.trips.forEach(t => this._tripMonths(t).forEach(m => set.add(m)));
            return [...set].sort();
        }

        statusOf(trip) {
            const today = this.today;
            if (today > trip.endDate) return 'realizado';
            if (today >= trip.startDate) return 'en-curso';
            return 'proximo';
        }

        statusLabel(trip) {
            return { proximo: 'Próximo', 'en-curso': 'En curso', realizado: 'Realizado' }[this.statusOf(trip)];
        }

        daysUntil(trip) { return TripManager.daysBetween(this.today, trip.startDate); }

        plannedOf(trip) {
            const catTotal = (trip.categories || []).reduce((s, c) => s + c.items.reduce((x, i) => x + (i.total || 0), 0), 0);
            const dayTotal = (trip.days || []).reduce((s, d) => s + d.items.reduce((x, i) => x + (i.budgeted || 0), 0), 0);
            return catTotal + dayTotal;
        }

        paidOf(trip) {
            const catPaid = (trip.categories || []).reduce((s, c) => s + c.items.reduce(
                (x, i) => x + i.payments.reduce((p, q) => p + (q.amount || 0), 0), 0), 0);
            const dayPaid = (trip.days || []).reduce((s, d) => s + d.items.reduce((x, i) => x + (i.real || 0), 0), 0);
            return catPaid + dayPaid;
        }

        pendingOf(trip) { return Math.max(this.plannedOf(trip) - this.paidOf(trip), 0); }
        dailyBudgetedOf(trip) { return (trip.days || []).reduce((s, d) => s + d.items.reduce((x, i) => x + (i.budgeted || 0), 0), 0); }
        dailyRealOf(trip) { return (trip.days || []).reduce((s, d) => s + d.items.reduce((x, i) => x + (i.real || 0), 0), 0); }
        spentPlannedOf(trip) { return this.plannedOf(trip); }

        categoryTotals(trip) {
            const totals = {};
            (trip.categories || []).forEach(c => {
                totals[c.name] = (totals[c.name] || 0) + c.items.reduce((s, i) => s + (i.total || 0), 0);
            });
            (trip.days || []).forEach(d => {
                d.items.forEach(i => {
                    totals[i.category] = (totals[i.category] || 0) + (i.budgeted || 0);
                });
            });
            return Object.entries(totals).map(([name, value]) => ({ name, value })).filter(c => c.value > 0);
        }

        _getTripSavingsData() {
            if (window.App && typeof App.getTripSavings === 'function') {
                const ts = App.getTripSavings();
                if (ts && (Number(ts.saved) > 0 || Number(ts.goalTotal) > 0 || (ts.contributions && ts.contributions.length))) {
                    return {
                        goalTotal: Number(ts.goalTotal) || 0,
                        saved: Number(ts.saved) || 0,
                        contributions: Array.isArray(ts.contributions) ? ts.contributions : []
                    };
                }
            }
            try {
                const rawDinero = JSON.parse(localStorage.getItem('finanzas_dinero_v2') || 'null');
                if (rawDinero && Array.isArray(rawDinero.goals)) {
                    const tripGoal = rawDinero.goals.find(g => g.id === 'g-trip-fund' || /viaje/i.test(g.name || ''));
                    if (tripGoal) {
                        return {
                            goalTotal: Number(tripGoal.targetAmount || tripGoal.target || 0),
                            saved: Number(tripGoal.currentAmount || tripGoal.saved || 0),
                            contributions: Array.isArray(tripGoal.contributions) ? tripGoal.contributions : []
                        };
                    }
                }
            } catch (e) {}
            return {
                goalTotal: Number(this.data.savings && this.data.savings.goalTotal) || 0,
                saved: (this.data.savings && Array.isArray(this.data.savings.contributions))
                    ? this.data.savings.contributions.reduce((s, c) => s + (Number(c.amount) || 0), 0) : 0,
                contributions: (this.data.savings && this.data.savings.contributions) || []
            };
        }

        savedTotal() { return this._getTripSavingsData().saved; }

        upcomingPayments(trip = null) {
            const list = [];
            const trips = trip ? [trip] : this.trips;
            trips.forEach(t => {
                if (this.statusOf(t) === 'realizado') return;
                (t.categories || []).forEach(c => c.items.forEach(i => {
                    const paid = i.payments.reduce((s, p) => s + p.amount, 0);
                    const pending = (i.total || 0) - paid;
                    if (pending > 0.005) {
                        list.push({
                            trip: t,
                            title: i.subcategory,
                            categoryName: c.name,
                            pending,
                            dueDate: i.dueDate || t.startDate,
                            status: paid > 0 ? 'reservado' : 'no_reservado',
                            notifyDaysBefore: 30
                        });
                    }
                }));
                (t.days || []).forEach(d => (d.items || []).forEach(it => {
                    if (it.status !== 'pagado') {
                        const pending = Math.max((it.budgeted || 0) - (it.real || 0), 0);
                        list.push({
                            trip: t,
                            title: it.description || it.category,
                            categoryName: it.category || 'Otros',
                            pending,
                            dueDate: it.dueDate || d.date,
                            status: it.status || 'no_reservado',
                            notifyDaysBefore: Number(it.notifyDaysBefore) || 0
                        });
                    }
                }));
            });
            return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        }

        /* --------------------- Ciclo de vida --------------------- */
        mountApp() {
            if (this.mounted) return this;
            if (this.mount.__tmInstance && this.mount.__tmInstance !== this) {
                try { this.mount.__tmInstance.destroy(); } catch (e) {}
            }
            this.mount.__tmInstance = this;

            const shell = window.App;
            if (!shell) {
                console.error('[TripManager] window.App no está disponible');
                return this;
            }
            shell.injectStylesheet(CSS_ID, moduleCSS());
            this.mount.classList.add('tm-root');
            this.mount.innerHTML = `
                <header class="tm-header" id="tm-detail-topbar" style="display:none">
                    <div class="tm-header-trip-title" id="tm-topbar-title"></div>
                    <div class="tm-controls">
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" id="tm-back-btn" data-action="back-btn">← Volver a viajes</button>
                    </div>
                </header>
                <nav class="tm-tabs" role="tablist">
                    <button class="tm-tab" data-tab="resumen" role="tab">📊 Resumen</button>
                    <button class="tm-tab" data-tab="categorias" role="tab">🗂️ Categorías</button>
                    <button class="tm-tab" data-tab="ahorro" role="tab">💶 Ahorro y Financiación</button>
                </nav>
                <div id="tm-view-resumen"     class="tm-view" role="tabpanel"></div>
                <div id="tm-view-categorias"  class="tm-view" role="tabpanel"></div>
                <div id="tm-view-ahorro"      class="tm-view" role="tabpanel"></div>
                <div id="tm-view-detail"      class="tm-view" role="region"></div>
                <div class="tm-modal-overlay" id="tm-modal-overlay" aria-hidden="true">
                    <div class="tm-modal" role="dialog" aria-modal="true"><div id="tm-modal-inner"></div></div>
                </div>`;

            this.mount.addEventListener('click', (e) => this._onClick(e));
            this.mount.addEventListener('input', (e) => this._onInput(e));
            this.mount.addEventListener('change', (e) => this._onChange(e));

            const overlay = this.mount.querySelector('#tm-modal-overlay');
            overlay.addEventListener('click', (e) => { if (e.target === overlay) this.closeModal(); });
            document.addEventListener('keydown', this._onKeydown);

            if (!this._sidebarNavBound) {
                this._sidebarNavBound = true;
                document.addEventListener('click', (e) => {
                    const navItem = e.target.closest('.nav-item[data-section="viajes"]');
                    if (navItem && this.mounted) {
                        this.closeTripDetail();
                    }
                });
            }

            this.mounted = true;
            this.render();
            this.trips.forEach(t => this._syncTripToBridge(t));
            return this;
        }

        destroy() {
            this._closeNumberDial();
            document.removeEventListener('keydown', this._onKeydown);
            if (this._onModuleChange) {
                document.removeEventListener('app:module-changed', this._onModuleChange);
                this._onModuleChange = null;
            }
            if (this._onDataRefreshed) {
                document.removeEventListener('app:data-refreshed', this._onDataRefreshed);
                this._onDataRefreshed = null;
            }
            if (this.mount) this.mount.innerHTML = '';
            this.mounted = false;
        }

        _syncTripToBridge(trip) {
            if (!window.App) return;
            this._isInternalSync = true;
            try {
                if (typeof App.syncTripGoal === 'function') {
                    try {
                        App.syncTripGoal({
                            tripId: trip.id,
                            name: `Viaje: ${trip.name}`,
                            target: trip.budgetLimit,
                            spent: this.plannedOf(trip),
                            paid: this.paidOf(trip)
                        });
                    } catch (err) {}
                }
                if (typeof App.syncTripCommitments === 'function') {
                    const pendings = [];
                    (trip.categories || []).forEach(cat => cat.items.forEach(item => {
                        const paid = item.payments.reduce((s, p) => s + p.amount, 0);
                        const remaining = (item.total || 0) - paid;
                        if (remaining > 0.005 && item.dueDate) {
                            pendings.push({
                                id: `trip-${trip.id}-${item.id}`,
                                name: `${item.subcategory} · ${trip.name}`,
                                amount: remaining,
                                dueDate: item.dueDate,
                                tripId: trip.id,
                                itemId: item.id
                            });
                        }
                    }));
                    (trip.days || []).forEach(d => (d.items || []).forEach(it => {
                        if (it.status !== 'pagado' && it.dueDate) {
                            const stTag = it.status === 'reservado' ? 'Reservado - Pendiente pago' : 'Sin reservar';
                            const rem = Math.max((it.budgeted || 0) - (it.real || 0), 0);
                            pendings.push({
                                id: `trip-${trip.id}-${it.id}`,
                                name: `[${stTag}] ${it.description || it.category} · ${trip.name}`,
                                amount: rem,
                                dueDate: it.dueDate,
                                tripId: trip.id,
                                itemId: it.id
                            });
                        }
                    }));
                    try { App.syncTripCommitments(trip.id, pendings); } catch (err) {}
                }
            } finally {
                this._isInternalSync = false;
            }
        }

        /* --------------------- Navegación interna --------------------- */
        selectTrip(id) {
            if (id) this.openTripDetail(id);
            else this.closeTripDetail();
        }

        switchTab(tab) {
            this._closeNumberDial();
            this.state.activeTab = tab;
            this.render();
        }

        openTripDetail(id, targetDetailTab = 'config') {
            this._closeNumberDial();
            this.state.selectedTripId = id;
            this.state.activeTab = 'detail';
            this.state.detailTab = targetDetailTab === 'actividades' ? 'diario' : targetDetailTab;
            this.state.dailyCatFilter = '';
            this.state.dailyScope = 'day';

            const trip = this.trips.find(t => t.id === id);
            if (trip) {
                this._ensureDays(trip);
                const today = this.today;
                if (today >= trip.startDate && today <= trip.endDate) {
                    this.state.selectedDayIso = today;
                } else {
                    this.state.selectedDayIso = trip.startDate;
                }
            }
            this.render();
            if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
        }

        closeTripDetail() {
            this._closeNumberDial();
            this.state.selectedTripId = null;
            this.state.activeTab = 'resumen';
            this.render();
        }

        /* --------------------- Render maestro --------------------- */
        render() {
            if (!this.mounted) return;
            this._renderHeader();
            this._renderTabs();
            this['_render_' + this.state.activeTab]();
        }

        _renderHeader() {
            const inDetail = this.state.activeTab === 'detail';
            const header = this.mount.querySelector('#tm-detail-topbar');
            const titleEl = this.mount.querySelector('#tm-topbar-title');
            if (header) header.style.display = inDetail ? '' : 'none';
            if (inDetail && titleEl && this.selectedTrip) {
                const st = this.statusOf(this.selectedTrip);
                titleEl.innerHTML = `<span>✈️ ${TripManager.esc(this.selectedTrip.name)}</span>
                    <span class="tm-badge tm-badge-${st}">${this.statusLabel(this.selectedTrip)}</span>`;
            }
        }

        _renderTabs() {
            const global = this.state.activeTab !== 'detail';
            this.mount.querySelector('.tm-tabs').style.display = global ? '' : 'none';
            this.mount.querySelectorAll('.tm-tab').forEach(btn => {
                const active = btn.dataset.tab === this.state.activeTab;
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-selected', String(active));
            });
            this.mount.querySelectorAll('.tm-view').forEach(v => {
                v.classList.toggle('active', v.id === 'tm-view-' + this.state.activeTab);
            });
        }

        _filtersBarHTML() {
            const months = this._monthOptions();
            const monthOpts = months.map(ym => {
                const [y, m] = ym.split('-');
                const label = new Date(Number(y), Number(m) - 1, 1)
                    .toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
                return `<option value="${ym}" ${this.state.monthFilter === ym ? 'selected' : ''}>${TripManager.cap(label)}</option>`;
            }).join('');

            return `
            <div class="tm-filterbar">
                <div class="tm-seg" role="group" aria-label="Filtrar viajes por estado">
                    <button type="button" class="tm-seg-btn ${this.state.statusFilter !== 'finalizados' ? 'active' : ''}"
                            data-action="status-filter" data-val="proximos">✈️ Próximos y en curso</button>
                    <button type="button" class="tm-seg-btn ${this.state.statusFilter === 'finalizados' ? 'active' : ''}"
                            data-action="status-filter" data-val="finalizados">🏁 Realizados</button>
                </div>
                <select class="tm-select tm-select-sm" data-action="month-filter" aria-label="Filtrar por mes">
                    <option value="">📅 Todos los meses</option>
                    ${monthOpts}
                </select>
                <div style="margin-left:auto;">
                    <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="new-trip">＋ Nuevo viaje</button>
                </div>
            </div>`;
        }

        /* =========================================================
           TAB GLOBAL 1 · RESUMEN
           ========================================================= */
        _render_resumen() {
            const view = this.mount.querySelector('#tm-view-resumen');
            const trips = this.filteredTrips();
            trips.forEach(t => this._ensureDays(t));
            const cards = trips.map(t => this._tripCardHTML(t)).join('');
            const pieTrip = trips.slice().sort((a, b) => a.startDate.localeCompare(b.startDate))[0];

            view.innerHTML = `
                ${this._filtersBarHTML()}
                <div class="tm-trips-grid">${cards || this._emptyTripsState()}</div>
                ${pieTrip ? `
                <div class="tm-dash-row">
                    <div class="tm-panel">
                        <h3>🥧 Distribución del gasto por categoría</h3>
                        <div class="tm-chart-wrap">
                            <canvas id="tm-pie-canvas" width="220" height="220" aria-label="Gráfica de rosco por categoría"></canvas>
                            <div class="tm-chart-legend" id="tm-pie-legend"></div>
                        </div>
                        <p style="font-size:12px;color:var(--tm-text-muted);margin:12px 0 0;">
                            Datos del viaje: <strong>${TripManager.esc(pieTrip.name)}</strong>
                        </p>
                    </div>
                    <div class="tm-panel">
                        <h3>🔔 Notificaciones pendientes de reservas y pagos</h3>
                        <div class="tm-alerts" style="margin-top:0;">${this._alertsHTML()}</div>
                    </div>
                </div>` : ''}`;

            if (pieTrip) this._drawPie(pieTrip);
        }

        _emptyTripsState() {
            return `
            <div class="tm-empty" style="padding:48px 24px;text-align:center;grid-column:1/-1">
                <div style="font-size:56px;margin-bottom:16px;line-height:1">✈️</div>
                <div style="font-size:17px;font-weight:700;margin-bottom:8px;color:var(--tm-text)">No hay viajes en esta vista</div>
                <div style="margin-bottom:20px;color:var(--tm-text-muted);max-width:360px;margin-left:auto;margin-right:auto">
                    Crea un nuevo viaje para planificar itinerario, presupuesto diario, documentos y ahorro compartido.
                </div>
                <button type="button" class="tm-btn tm-btn-primary" data-action="new-trip">✈️ Crear nuevo viaje</button>
            </div>`;
        }

        _tripCardHTML(trip) {
            const st = this.statusOf(trip);
            const limit = trip.budgetLimit;
            const planned = this.spentPlannedOf(trip);
            const paid = this.paidOf(trip);
            const pct = limit > 0 ? Math.min(Math.round(planned / limit * 100), 100) : 0;
            const days = this.daysUntil(trip);
            const countdown = st === 'realizado'
                ? 'Finalizado'
                : st === 'en-curso' ? '🟢 ¡En viaje hoy!' : `Faltan ${days} días`;

            return `
            <article class="tm-trip-card" data-action="open-trip" data-trip="${trip.id}" tabindex="0" role="button"
                     aria-label="Abrir detalle del viaje ${TripManager.esc(trip.name)}">
                <div class="tm-trip-img">
                    <img src="${trip.image}" alt="${TripManager.esc(trip.destination)}" loading="lazy"
                         onerror="this.style.display='none'">
                    <span class="tm-badge tm-badge-${st}">${this.statusLabel(trip)}</span>
                    <span class="tm-trip-countdown">${countdown}</span>
                </div>
                <div class="tm-trip-body">
                    <h3 class="tm-trip-name">${TripManager.esc(trip.name)}</h3>
                    <div class="tm-trip-meta">
                        <span>📍 ${TripManager.esc(trip.destination)}</span>
                        <span>🗓️ ${TripManager.shortDate(trip.startDate)} → ${TripManager.shortDate(trip.endDate)}</span>
                    </div>
                    <div class="tm-metrics">
                        <div class="tm-metric"><small>Presupuesto límite</small><strong>${TripManager.fmt(limit)}</strong></div>
                        <div class="tm-metric"><small>Planificado</small><strong>${TripManager.fmt(planned)}</strong></div>
                        <div class="tm-metric"><small>Pagado / Real</small><strong style="color:var(--tm-success)">${TripManager.fmt(paid)}</strong></div>
                    </div>
                    <div>
                        <div class="tm-progress-track"><div class="tm-progress-fill ${pct >= 85 ? 'warn' : ''}" style="width:${pct}%"></div></div>
                        <div class="tm-progress-label">
                            <span>${pct}% del presupuesto comprometido</span>
                            <span>${TripManager.fmt(limit - planned)} libres</span>
                        </div>
                    </div>
                </div>
            </article>`;
        }

        _alertsHTML() {
            const alerts = [];
            const todayIso = this.today;
            const allUpcoming = this.upcomingPayments();

            allUpcoming.forEach(u => {
                const daysToDue = TripManager.daysBetween(todayIso, u.dueDate);
                const notifyMargin = u.notifyDaysBefore > 0 ? u.notifyDaysBefore : 45;
                if (daysToDue <= notifyMargin || u.status === 'reservado') {
                    const isUrgent = daysToDue <= 14;
                    const stateDesc = u.status === 'reservado'
                        ? '🔖 Reservado · Pendiente de pagar'
                        : '⬜ Sin reservar todavía';
                    const timeDesc = daysToDue < 0
                        ? `⚠️ Vencido hace ${Math.abs(daysToDue)} día(s) (${TripManager.shortDate(u.dueDate)})`
                        : daysToDue === 0
                            ? `⏰ Límite HOY (${TripManager.shortDate(u.dueDate)})`
                            : `Límite: ${TripManager.shortDate(u.dueDate)} (faltan ${daysToDue} días)`;

                    alerts.push(`
                        <div class="tm-alert ${isUrgent ? 'tm-alert-danger' : 'tm-alert-warning'}"
                             data-action="open-trip-budget" data-trip="${u.trip.id}">
                            <span class="tm-alert-icon">${isUrgent ? '🚨' : '🔔'}</span>
                            <div>
                                <strong>${TripManager.esc(u.trip.name)} · ${TripManager.esc(u.title)} ${u.pending > 0 ? `(${TripManager.fmt(u.pending)})` : ''}</strong>
                                <span>${stateDesc} · ${timeDesc}</span>
                            </div>
                        </div>`);
                }
            });

            if (!alerts.length) {
                alerts.push(`<div class="tm-alert tm-alert-ok"><span class="tm-alert-icon">✅</span><div><strong>Todo al día</strong><span>No hay reservas ni pagos pendientes dentro del plazo de aviso.</span></div></div>`);
            }
            return alerts.slice(0, 8).join('');
        }

        _drawPie(trip) {
            const canvas = this.mount.querySelector('#tm-pie-canvas');
            if (!canvas || typeof canvas.getContext !== 'function') return;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            const dpr = window.devicePixelRatio || 1;
            const size = 220;
            canvas.width = size * dpr; canvas.height = size * dpr;
            canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const slices = this.categoryTotals(trip);
            const total = slices.reduce((s, x) => s + x.value, 0);
            ctx.clearRect(0, 0, size, size);
            const cx = size / 2, cy = size / 2, r = size / 2 - 8, inner = r * 0.58;
            let angle = -Math.PI / 2;
            slices.forEach((sl) => {
                const sliceAngle = total > 0 ? (sl.value / total) * Math.PI * 2 : 0;
                ctx.beginPath(); ctx.moveTo(cx, cy);
                ctx.arc(cx, cy, r, angle, angle + sliceAngle);
                ctx.closePath();
                ctx.fillStyle = this._catStyle(sl.name).color;
                ctx.fill();
                angle += sliceAngle;
            });
            ctx.globalCompositeOperation = 'destination-out';
            ctx.beginPath(); ctx.arc(cx, cy, inner, 0, Math.PI * 2); ctx.fill();
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--text') || '#0f172a';
            ctx.font = '700 15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(TripManager.fmt(total), cx, cy - 8);
            ctx.font = '500 10px sans-serif'; ctx.fillStyle = '#94a3b8';
            ctx.fillText('TOTAL PLANIFICADO', cx, cy + 10);
            const legend = this.mount.querySelector('#tm-pie-legend');
            legend.innerHTML = slices.map((sl) => `
                <div class="tm-legend-item">
                    <span class="tm-legend-dot" style="background:${this._catStyle(sl.name).color}"></span>
                    <span>${TripManager.esc(sl.name)} — <strong>${TripManager.fmt(sl.value)}</strong>
                    (${total ? Math.round(sl.value / total * 100) : 0}%)</span>
                </div>`).join('');
        }

        /* =========================================================
           TAB GLOBAL 2 · CATEGORÍAS (Comparativa global de viajes)
           ========================================================= */
        _render_categorias() {
            const view = this.mount.querySelector('#tm-view-categorias');
            const trips = this.filteredTrips();
            trips.forEach(t => this._ensureDays(t));

            const baseCats = Object.keys(CATEGORY_META);
            const extraCats = new Set();
            trips.forEach(t => {
                this.categoryTotals(t).forEach(ct => {
                    if (!baseCats.includes(ct.name)) extraCats.add(ct.name);
                });
            });
            const allCats = baseCats.concat([...extraCats]);

            if (!trips.length) {
                view.innerHTML = `${this._filtersBarHTML()}${this._emptyTripsState()}`;
                return;
            }

            const colTotals = {};
            allCats.forEach(c => { colTotals[c] = 0; });
            let grandPlanned = 0;
            let grandPaid = 0;

            const rowsHTML = trips.map(t => {
                const map = {};
                this.categoryTotals(t).forEach(ct => { map[ct.name] = ct.value; });
                const planned = this.plannedOf(t);
                const paid = this.paidOf(t);
                grandPlanned += planned;
                grandPaid += paid;

                const cells = allCats.map(c => {
                    const val = map[c] || 0;
                    colTotals[c] += val;
                    return `<td class="tm-td-num ${val === 0 ? 'tm-zero' : ''}">${TripManager.fmt(val)}</td>`;
                }).join('');

                return `
                <tr class="tm-xrow" data-action="open-trip" data-trip="${t.id}">
                    <td>
                        <strong>${TripManager.esc(t.name)}</strong>
                        <div style="font-size:11px;color:var(--tm-text-muted);">${TripManager.shortDate(t.startDate)} → ${TripManager.shortDate(t.endDate)}</div>
                    </td>
                    ${cells}
                    <td class="tm-td-num tm-strong">${TripManager.fmt(planned)}</td>
                    <td class="tm-td-num" style="color:var(--tm-success);font-weight:700;">${TripManager.fmt(paid)}</td>
                </tr>`;
            }).join('');

            const headCols = allCats.map(c => {
                const st = this._catStyle(c);
                return `<th class="tm-th-num">${st.icon} ${TripManager.esc(c)}</th>`;
            }).join('');

            const footCols = allCats.map(c => `<td class="tm-td-num">${TripManager.fmt(colTotals[c])}</td>`).join('');

            view.innerHTML = `
                ${this._filtersBarHTML()}
                <div class="tm-panel">
                    <h3>🗂️ Comparativa de gasto planificado por categoría y viaje</h3>
                    <div class="tm-xscroll">
                        <table class="tm-xtable">
                            <thead>
                                <tr>
                                    <th>Viaje</th>
                                    ${headCols}
                                    <th class="tm-th-num">Total planificado</th>
                                    <th class="tm-th-num">Pagado / Real</th>
                                </tr>
                            </thead>
                            <tbody>${rowsHTML}</tbody>
                            <tfoot>
                                <tr class="tm-xtotal">
                                    <td>TOTAL (${trips.length} ${trips.length === 1 ? 'viaje' : 'viajes'})</td>
                                    ${footCols}
                                    <td class="tm-td-num">${TripManager.fmt(grandPlanned)}</td>
                                    <td class="tm-td-num" style="color:var(--tm-success)">${TripManager.fmt(grandPaid)}</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                    <p class="tm-hint">💡 Pincha sobre cualquier fila de viaje para abrir su ficha completa y gestionar sus categorías o presupuesto diario.</p>
                </div>`;
        }

        /* =========================================================
           TAB GLOBAL 3 · AHORRO Y FINANCIACIÓN GLOBAL
           ========================================================= */
        _render_ahorro() {
            const view = this.mount.querySelector('#tm-view-ahorro');
            const ts = this._getTripSavingsData();
            const saved = ts.saved;
            const goal = ts.goalTotal;
            const pct = goal > 0 ? Math.min(Math.round((saved / goal) * 100), 100) : (saved > 0 ? 100 : 0);

            const contribRows = (ts.contributions || []).slice().reverse().map(c => `
                <li>
                    <span>
                        <strong>${TripManager.esc(c.payer || 'Aportación')}</strong>
                        <span class="muted"> · ${TripManager.esc(c.note || 'Ahorro viaje')} (${c.date ? TripManager.shortDate(c.date) : 'Sin fecha'})</span>
                    </span>
                    <strong style="color:var(--tm-success)">+${TripManager.fmt(c.amount)}</strong>
                </li>
            `).join('');

            const activeTrips = this.trips
                .filter(t => this.statusOf(t) !== 'realizado')
                .sort((a, b) => a.startDate.localeCompare(b.startDate));

            const tripFinanceRows = activeTrips.map(t => {
                this._ensureDays(t);
                const planned = this.plannedOf(t);
                const paid = this.paidOf(t);
                const pending = Math.max(planned - paid, 0);
                return `
                <li style="cursor:pointer;" data-action="open-trip-savings" data-trip="${t.id}">
                    <span>
                        <strong>✈️ ${TripManager.esc(t.name)}</strong>
                        <span class="muted"> · Salida ${TripManager.shortDate(t.startDate)}</span>
                    </span>
                    <span style="text-align:right;">
                        <strong>${TripManager.fmt(planned)}</strong>
                        <span class="muted" style="display:block;">Pagado ${TripManager.fmt(paid)} · Pend. ${TripManager.fmt(pending)}</span>
                    </span>
                </li>`;
            }).join('');

            const globalPayersMap = new Map();
            this.trips.forEach(t => {
                this._ensureDays(t);
                (t.fundingSources || []).forEach(src => {
                    const key = String(src.name || 'Sin nombre').trim().toLowerCase();
                    if (!globalPayersMap.has(key)) {
                        globalPayersMap.set(key, {
                            key,
                            name: src.name,
                            icon: src.icon || '💳',
                            budgeted: 0,
                            paid: 0,
                            scheduled: 0,
                            entries: []
                        });
                    }
                    const agg = globalPayersMap.get(key);
                    const movs = src.movements || [];
                    const sPaid = movs.filter(m => m.paid).reduce((s, m) => s + (Number(m.amount) || 0), 0);
                    const sSched = movs.filter(m => !m.paid).reduce((s, m) => s + (Number(m.amount) || 0), 0);
                    agg.budgeted += Number(src.budgeted) || 0;
                    agg.paid += sPaid;
                    agg.scheduled += sSched;
                    agg.entries.push({ trip: t, src, paid: sPaid, scheduled: sSched });
                });
            });

            const globalPayers = [...globalPayersMap.values()];
            const globalPayerCards = globalPayers.map(gp => {
                const pending = Math.max(gp.budgeted - gp.paid, 0);
                const gpPct = gp.budgeted > 0 ? Math.min(Math.round((gp.paid / gp.budgeted) * 100), 100) : (gp.paid > 0 ? 100 : 0);
                const isOpen = !!this.state.openGlobalPayers[gp.key];

                const detailRows = gp.entries.map(ent => `
                    <div class="tm-subcat-row" style="cursor:pointer;" data-action="open-trip-savings" data-trip="${ent.trip.id}">
                        <div class="tm-subcat-info">
                            <div class="tm-subcat-name">✈️ ${TripManager.esc(ent.trip.name)}</div>
                            <div class="tm-subcat-detail">Presupuestado: ${TripManager.fmt(ent.src.budgeted)} · Pagado: ${TripManager.fmt(ent.paid)}</div>
                        </div>
                        <span class="tm-subcat-total" style="color:${(ent.src.budgeted - ent.paid) > 0 ? 'var(--tm-danger)' : 'var(--tm-success)'}">
                            Queda ${TripManager.fmt(Math.max((Number(ent.src.budgeted) || 0) - ent.paid, 0))}
                        </span>
                    </div>
                `).join('');

                return `
                <div class="tm-payer-card ${isOpen ? 'open' : ''}">
                    <div class="tm-payer-head" data-action="toggle-global-payer" data-gpkey="${TripManager.esc(gp.key)}">
                        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                            <span style="font-size:20px;">${gp.icon}</span>
                            <div style="min-width:0;">
                                <div style="font-weight:800;font-size:14px;">${TripManager.esc(gp.name)}</div>
                                <div class="tm-progress-track" style="height:5px;width:110px;margin-top:4px;">
                                    <div class="tm-progress-fill ok" style="width:${gpPct}%"></div>
                                </div>
                            </div>
                        </div>
                        <div class="tm-payer-stat"><strong>${TripManager.fmt(gp.budgeted)}</strong></div>
                        <div class="tm-payer-stat"><strong style="color:var(--tm-success)">${TripManager.fmt(gp.paid)}</strong></div>
                        <div class="tm-payer-stat"><strong style="color:${pending > 0 ? 'var(--tm-danger)' : 'var(--tm-success)'}">${TripManager.fmt(pending)}</strong></div>
                        <div style="text-align:right;font-size:11px;color:var(--tm-text-muted);">${gp.entries.length} viaje(s) ${isOpen ? '▼' : '▶'}</div>
                    </div>
                    <div class="tm-payer-body">${detailRows}</div>
                </div>`;
            }).join('');

            view.innerHTML = `
                <div class="tm-panel tm-save-hero">
                    <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--tm-text-muted);margin-bottom:6px;">
                        💶 Fondo común de ahorro para viajes
                    </div>
                    <div class="tm-big" style="color:var(--tm-success)">${TripManager.fmt(saved)}</div>
                    ${goal > 0 ? `<div style="font-size:13px;color:var(--tm-text-secondary);margin-top:4px;">de <strong>${TripManager.fmt(goal)}</strong> objetivo (${pct}%)</div>` : ''}
                    <div class="tm-save-bar"><div class="tm-save-bar-fill" style="width:${pct}%"></div></div>
                    <div style="margin-top:14px;">
                        <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="contribution-modal">＋ Registrar aportación</button>
                    </div>
                </div>

                <div class="tm-two-col">
                    <div class="tm-panel">
                        <h3>📥 Historial de aportaciones</h3>
                        <ul class="tm-list">${contribRows || '<li><span class="muted">Aún no hay aportaciones registradas en el fondo.</span></li>'}</ul>
                    </div>
                    <div class="tm-panel">
                        <h3>🧳 Compromiso financiero por viaje próximo</h3>
                        <ul class="tm-list">${tripFinanceRows || '<li><span class="muted">No hay viajes próximos activos.</span></li>'}</ul>
                    </div>
                </div>

                ${globalPayers.length ? `
                <div class="tm-panel" style="margin-top:18px;">
                    <h3>👥 Resumen global por pagador / fuente (todos los viajes)</h3>
                    <div class="tm-payers-table-wrap">
                        <div class="tm-payers-col-header">
                            <span>Pagador / Fuente</span>
                            <span>Presupuestado</span>
                            <span>Pagado ya</span>
                            <span>Pendiente</span>
                            <span style="text-align:right">Desglose</span>
                        </div>
                        <div class="tm-payers-list">${globalPayerCards}</div>
                    </div>
                </div>` : ''}`;
        }

        /* --------------------- Minicalendario --------------------- */
        _miniMonth(trip, ymStr) {
            const [yStr, mStr] = ymStr.split('-');
            const year = Number(yStr);
            const monthIdx = Number(mStr) - 1;
            const firstDay = new Date(year, monthIdx, 1);
            const monthTitle = firstDay.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
            const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
            const startDow = (firstDay.getDay() + 6) % 7;

            const dows = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
                .map(d => `<span class="tm-cal-dow">${d}</span>`).join('');

            const cells = [];
            for (let i = 0; i < startDow; i++) {
                cells.push(`<span class="tm-cal-day"></span>`);
            }

            const todayIso = this.today;
            const selIso = this.state.selectedDayIso;

            for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
                const iso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                const inTrip = iso >= trip.startDate && iso <= trip.endDate;
                const isEdge = iso === trip.startDate || iso === trip.endDate;
                const isSel = inTrip && iso === selIso;
                const isTodayTrip = inTrip && iso === todayIso;

                const cls = [
                    'tm-cal-day',
                    inTrip ? 'in' : '',
                    isEdge ? 'edge' : '',
                    isSel ? 'selected-day' : '',
                    isTodayTrip ? 'today-trip' : ''
                ].filter(Boolean).join(' ');

                cells.push(inTrip
                    ? `<span class="${cls}" data-action="select-cal-day" data-date="${iso}" title="${TripManager.shortDate(iso)}">${dayNum}</span>`
                    : `<span class="${cls}">${dayNum}</span>`);
            }

            return `
            <div class="tm-mini-cal">
                <div class="tm-mini-cal-title">${TripManager.esc(monthTitle)}</div>
                <div class="tm-cal-grid">${dows}${cells.join('')}</div>
            </div>`;
        }

        _calHTML(trip, interactiveHint = true) {
            const months = this._tripMonths(trip);
            const isCurrentlyTraveling = this.today >= trip.startDate && this.today <= trip.endDate;
            const cals = `<div class="tm-mini-cal-row">${months.slice(0, 4).map(m => this._miniMonth(trip, m)).join('')}</div>`;
            if (!interactiveHint) return cals;

            const selIdx = (trip.days || []).findIndex(d => d.date === this.state.selectedDayIso);
            const activeDateIso = selIdx >= 0 ? this.state.selectedDayIso : trip.startDate;
            const selLabel = selIdx >= 0
                ? `Día ${selIdx + 1} (${TripManager.cap(TripManager.dayShort(activeDateIso))})`
                : TripManager.shortDate(trip.startDate);

            return `
            <div class="tm-cal-strip-wrap">
                <div class="tm-cal-left-col">
                    ${cals}
                    <div class="tm-cal-legend-inline">
                        <div class="tm-cal-legend-item">
                            <span class="tm-cal-swatch" style="background:var(--tm-primary)"></span>
                            <span>Día seleccionado: <strong>${selLabel}</strong> (pincha un día en el calendario para saltar a él)</span>
                        </div>
                        ${isCurrentlyTraveling ? `
                        <div class="tm-cal-legend-item">
                            <span class="tm-cal-swatch" style="background:var(--tm-success)"></span>
                            <span style="color:var(--tm-success);font-weight:700">🟢 ¡Estás de viaje hoy! (${TripManager.shortDate(this.today)})</span>
                        </div>` : ''}
                    </div>
                </div>
            </div>`;
        }

        /* =========================================================
           VISTA DE DETALLE DEL VIAJE
           ========================================================= */
        _render_detail(preserveScroll = false) {
            const view = this.mount.querySelector('#tm-view-detail');
            const trip = this.selectedTrip;
            if (!trip) { this.closeTripDetail(); return; }

            const oldTrackDay = view.querySelector('#tm-track-day');
            const savedDayScroll = oldTrackDay ? oldTrackDay.scrollLeft : 0;

            this._ensureDays(trip);
            this._getOrCreateDefaultCategories(trip);

            const validDates = new Set(trip.days.map(d => d.date));
            if (!this.state.selectedDayIso || !validDates.has(this.state.selectedDayIso)) {
                this.state.selectedDayIso = (this.today >= trip.startDate && this.today <= trip.endDate)
                    ? this.today
                    : trip.startDate;
            }

            const st = this.statusOf(trip);
            const days = this.daysUntil(trip);
            const totalDays = TripManager.daysBetween(trip.startDate, trip.endDate) + 1;
            let dt = this.state.detailTab || 'config';
            if (dt === 'actividades') dt = 'diario';

            const tabsBarHTML = `
                <nav class="tm-subtabs-top" role="tablist">
                    <button type="button" class="tm-subtab ${dt === 'config' ? 'active' : ''}" data-action="detail-tab" data-tab="config">⚙️ Configuración y categorías</button>
                    <button type="button" class="tm-subtab ${dt === 'diario' ? 'active' : ''}" data-action="detail-tab" data-tab="diario">🗓️ Planificación y presupuesto diario</button>
                    <button type="button" class="tm-subtab ${dt === 'documentos' ? 'active' : ''}" data-action="detail-tab" data-tab="documentos">📄 Documentos</button>
                    <button type="button" class="tm-subtab ${dt === 'ahorro' ? 'active' : ''}" data-action="detail-tab" data-tab="ahorro">💶 Ahorro y financiación</button>
                </nav>`;

            let bodyHTML = '';
            if (dt === 'config') {
                bodyHTML = `
                    <div class="tm-config-grid">
                        <div class="tm-config-left-card">
                            <div class="tm-config-cover">
                                <img src="${trip.image}" alt="${TripManager.esc(trip.destination)}" onerror="this.style.display='none'">
                            </div>
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                                <span style="font-size:10px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:var(--tm-text-muted);">FICHA DEL VIAJE</span>
                                <span class="tm-badge tm-badge-${st}">${this.statusLabel(trip)}</span>
                            </div>
                            <h2 class="tm-config-title">${TripManager.esc(trip.name)}</h2>
                            <div class="tm-config-sub">📍 ${TripManager.esc(trip.destination)}</div>

                            <div class="tm-config-meta-grid">
                                <span>🗓️ ${TripManager.shortDate(trip.startDate)}</span>
                                <span>🏁 ${TripManager.shortDate(trip.endDate)}</span>
                                <span>⏳ ${st === 'realizado' ? 'Finalizado' : st === 'en-curso' ? '🟢 En curso' : `Faltan ${days} días`}</span>
                                <span>🧮 ${totalDays} días</span>
                                <span>👥 ${TripManager.esc((trip.travelers || []).join(', '))}</span>
                                <span>💶 Límite: <strong>${TripManager.fmt(trip.budgetLimit)}</strong></span>
                            </div>

                            ${trip.notes ? `<div class="tm-config-notes">📝 ${TripManager.esc(trip.notes)}</div>` : ''}

                            <div style="margin-bottom:10px;">
                                ${this._calHTML(trip, false)}
                            </div>

                            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                                <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="edit-trip" style="flex:1;justify-content:center;">✏️ Editar viaje</button>
                                <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="delete-trip" style="color:var(--tm-danger)" title="Eliminar viaje">🗑️ Eliminar</button>
                            </div>
                        </div>

                        <div class="tm-config-right-panel">
                            <div class="tm-detail-section-head" style="margin-bottom:10px;">
                                <h3>🗂️ Categorías y reservas</h3>
                                <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-custom-category">＋ Categoría</button>
                            </div>
                            <div class="tm-accordion">${this._catAccordionHTML(trip)}</div>
                        </div>
                    </div>`;
            } else if (dt === 'diario') {
                bodyHTML = `
                    ${this._calHTML(trip, true)}
                    ${this._renderDailyBudgetTab(trip)}`;
            } else if (dt === 'documentos') {
                bodyHTML = `
                    ${this._calHTML(trip, true)}
                    ${this._renderDocumentsTab(trip)}`;
            } else if (dt === 'ahorro') {
                bodyHTML = `
                    ${this._calHTML(trip, true)}
                    ${this._renderTripSavingsTab(trip)}`;
            }

            view.innerHTML = tabsBarHTML + bodyHTML;

            if (dt === 'diario') {
                const newTrack = view.querySelector('#tm-track-day');
                if (preserveScroll && newTrack) newTrack.scrollLeft = savedDayScroll;
                else this._scrollToSelectedDay('day', false);
            }
        }

        _scrollToSelectedDay(kind, smooth = true) {
            const track = this.mount.querySelector('#tm-track-' + kind);
            if (!track || !this.state.selectedDayIso) return;
            const targetCard = track.querySelector(`[data-day-iso="${this.state.selectedDayIso}"]`);
            if (targetCard) {
                const left = Math.max(0, targetCard.offsetLeft - track.offsetLeft - 8);
                track.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
            }
        }

        /* --------------------- Categorías (columna derecha en Configuración) --------------------- */
        _catAccordionHTML(trip) {
            return (trip.categories || []).map(cat => {
                const catTotal = cat.items.reduce((s, i) => s + (i.total || 0), 0);
                const catPaid = cat.items.reduce((s, i) => s + i.payments.reduce((x, p) => x + p.amount, 0), 0);

                const dailyItems = [];
                (trip.days || []).forEach(d => {
                    (d.items || []).filter(i => i.category === cat.name).forEach(i => dailyItems.push({ ...i, date: d.date }));
                });
                const dailyTotal = dailyItems.reduce((s, i) => s + (i.budgeted || 0), 0);
                const dailyPaid = dailyItems.reduce((s, i) => s + (i.real || 0), 0);

                const totalGeneral = catTotal + dailyTotal;
                const paidGeneral = catPaid + dailyPaid;

                const key = trip.id + '|' + cat.id;
                const open = !!this.state.openCategories[key];

                let rows = cat.items.map(item => {
                    const itemPaid = item.payments.reduce((s, p) => s + p.amount, 0);
                    const fullyPaid = itemPaid >= (item.total || 0) - 0.005 && (item.total || 0) > 0;
                    return `
                    <div class="tm-subcat-row">
                        <div class="tm-subcat-info">
                            <div class="tm-subcat-name">${TripManager.esc(item.subcategory)}</div>
                            <div class="tm-subcat-detail">${TripManager.esc(item.provider)} · ${TripManager.esc(item.city)}
                                ${item.dueDate ? '· 📅 ' + TripManager.shortDate(item.dueDate) : ''}</div>
                            <div class="tm-subcat-paid">${itemPaid > 0 ? 'Pagado ' + TripManager.fmt(itemPaid) : 'Sin pagos aún'}</div>
                        </div>
                        <span class="tm-badge tm-badge-${fullyPaid ? 'pagado' : 'pendiente'}">${fullyPaid ? 'Pagado' : 'Pendiente'}</span>
                        <span class="tm-subcat-total">${TripManager.fmt(item.total)}</span>
                        <button type="button" class="tm-pay-arrow" title="Pagos parciales"
                                data-action="payments-modal" data-trip="${trip.id}" data-item="${item.id}">➔</button>
                        <button type="button" class="tm-del" title="Eliminar"
                                data-action="del-cat-item" data-cat="${cat.id}" data-item="${item.id}">✕</button>
                    </div>`;
                }).join('');

                if (dailyItems.length > 0) {
                    rows += dailyItems.map(item => {
                        const stMeta = ITEM_STATUS_META[item.status] || ITEM_STATUS_META.no_reservado;
                        return `
                        <div class="tm-subcat-row" style="background: rgba(148,163,184,0.04);">
                            <div class="tm-subcat-info">
                                <div class="tm-subcat-name">${stMeta.icon} ${TripManager.esc(item.description || 'Gasto diario')}</div>
                                <div class="tm-subcat-detail">Presupuesto diario · ${TripManager.shortDate(item.date)}</div>
                                <div class="tm-subcat-paid">${item.real > 0 ? 'Real: ' + TripManager.fmt(item.real) : stMeta.short}</div>
                            </div>
                            <span class="tm-badge tm-badge-${item.status === 'pagado' ? 'pagado' : (item.status === 'reservado' ? 'reservado' : 'pendiente')}">${stMeta.short}</span>
                            <span class="tm-subcat-total">${TripManager.fmt(item.budgeted)}</span>
                            <span style="width:30px"></span>
                        </div>`;
                    }).join('');
                }

                return `
                <div class="tm-acc-item ${open ? 'open' : ''}">
                    <button type="button" class="tm-acc-head" data-action="toggle-acc" data-key="${key}">
                        <span class="tm-acc-icon">${cat.icon}</span>
                        <span class="tm-acc-title">${TripManager.esc(cat.name)}</span>
                        <span class="tm-acc-sum">${TripManager.fmt(paidGeneral)} / ${TripManager.fmt(totalGeneral)}</span>
                        <span class="tm-acc-chev">▶</span>
                    </button>
                    <div class="tm-acc-body">
                        ${rows || '<div class="tm-empty" style="padding:8px;">Sin conceptos todavía.</div>'}
                        <div style="padding-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
                            <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-cat-item" data-cat="${cat.id}">＋ Añadir reserva fija</button>
                        </div>
                    </div>
                </div>`;
            }).join('');
        }

        /* =========================================================
           PESTAÑA DETALLE UNIFICADA · PLANIFICACIÓN Y PRESUPUESTO DIARIO
           ========================================================= */
        _renderDailyBudgetTab(trip) {
            const totalBudgeted = this.dailyBudgetedOf(trip);
            const totalReal = this.dailyRealOf(trip);
            const totalRemain = totalBudgeted - totalReal;

            const selDay = (trip.days || []).find(d => d.date === this.state.selectedDayIso) || trip.days[0];
            const selDayBudgeted = selDay ? selDay.items.reduce((s, i) => s + (i.budgeted || 0), 0) : 0;
            const selDayReal = selDay ? selDay.items.reduce((s, i) => s + (i.real || 0), 0) : 0;
            const selDayRemain = selDayBudgeted - selDayReal;

            const tipsCount = (trip.planningTips || []).length + (trip.planningNotes && trip.planningNotes.trim() ? 1 : 0);

            const scopeDays = this.state.dailyScope === 'all'
                ? (trip.days || [])
                : (selDay ? [selDay] : []);

            const catMap = new Map();
            (trip.categories || []).forEach(c => {
                catMap.set(c.name, { name: c.name, icon: c.icon, color: this._catStyle(c.name).color, budgeted: 0, real: 0, lines: [] });
            });
            scopeDays.forEach(d => {
                (d.items || []).forEach(it => {
                    const name = it.category || 'Otros';
                    if (!catMap.has(name)) {
                        const st = this._catStyle(name);
                        catMap.set(name, { name, icon: st.icon, color: st.color, budgeted: 0, real: 0, lines: [] });
                    }
                    const entry = catMap.get(name);
                    entry.budgeted += (it.budgeted || 0);
                    entry.real += (it.real || 0);
                    entry.lines.push({
                        date: d.date,
                        title: it.description || name,
                        budgeted: it.budgeted || 0,
                        real: it.real || 0,
                        remain: (it.budgeted || 0) - (it.real || 0)
                    });
                });
            });
            const catList = [...catMap.values()].filter(c => c.budgeted > 0 || c.real > 0 || this.state.dailyCatFilter === c.name);
            const isSidebarCollapsed = !!this.state.catSidebarCollapsed;

            const catSidebarRows = catList.length ? catList.map(c => {
                const rem = c.budgeted - c.real;
                const pct = c.budgeted > 0 ? Math.min(Math.round((c.real / c.budgeted) * 100), 100) : (c.real > 0 ? 100 : 0);
                const isFiltered = this.state.dailyCatFilter === c.name;
                const isExpanded = !!this.state.openDailyCatItems[c.name];

                const subLinesHTML = isExpanded ? `
                    <div class="tm-cat-subitems">
                        ${c.lines.map(ln => `
                            <div class="tm-cat-subitem-line">
                                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${TripManager.esc(ln.title)}">
                                    ${TripManager.dayShort(ln.date)} · ${TripManager.esc(ln.title)}
                                </span>
                                <strong style="white-space:nowrap;color:${ln.remain >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)'}">
                                    ${ln.remain >= 0 ? 'Queda ' + TripManager.fmt(ln.remain) : '-' + TripManager.fmt(Math.abs(ln.remain))}
                                </strong>
                            </div>
                        `).join('')}
                    </div>` : '';

                return `
                <div class="tm-daily-cat-row ${isFiltered ? 'active-filter' : ''}">
                    <div class="tm-cat-row-top">
                        <div style="display:flex;align-items:center;gap:4px;min-width:0;flex:1;"
                             data-action="toggle-daily-cat-filter" data-cat-name="${TripManager.esc(c.name)}"
                             title="Pincha para filtrar por ${TripManager.esc(c.name)}">
                            <span style="font-weight:700;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.icon} ${TripManager.esc(c.name)}</span>
                        </div>
                        <span style="font-size:11.5px;font-weight:800;white-space:nowrap;color:${rem >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)'}">
                            ${rem >= 0 ? 'Queda ' + TripManager.fmt(rem) : 'Exceso ' + TripManager.fmt(Math.abs(rem))}
                        </span>
                        <button type="button" class="tm-cat-chev-btn" data-action="toggle-cat-sidebar-item" data-cat-name="${TripManager.esc(c.name)}"
                                title="${isExpanded ? 'Ocultar desglose' : 'Desplegar desglose de lo restante'}">
                            ${isExpanded ? '▼' : '▶'}
                        </button>
                    </div>
                    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--tm-text-secondary);margin:4px 0 5px;">
                        <span>Presup: <strong>${TripManager.fmt(c.budgeted)}</strong></span>
                        <span>Real: <strong>${TripManager.fmt(c.real)}</strong></span>
                    </div>
                    <div class="tm-progress-track" style="height:5px;">
                        <div class="tm-progress-fill ${c.real > c.budgeted ? 'warn' : ''}" style="width:${pct}%;background:${c.color}"></div>
                    </div>
                    ${subLinesHTML}
                </div>`;
            }).join('') : `<div class="tm-empty" style="padding:16px 8px;">Sin gastos registrados en ${this.state.dailyScope === 'day' ? 'este día' : 'el viaje'}.</div>`;

            return `
            <section class="tm-detail-section">
                <div class="tm-detail-section-head">
                    <h3>🗓️ Planificación y presupuesto diario</h3>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                        <button type="button" class="tm-btn tm-btn-ai tm-btn-sm" data-action="open-ai-import">
                            🤖 Importar con IA (Excel / Word)
                        </button>
                        <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="open-planning-notes-modal">
                            📝 Notas y consejos ${tipsCount > 0 ? `(${tipsCount})` : ''}
                        </button>
                        ${this.state.dailyCatFilter ? `
                            <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="clear-daily-cat-filter">
                                ✕ Filtro: <strong>${TripManager.esc(this.state.dailyCatFilter)}</strong>
                            </button>` : ''}
                    </div>
                </div>

                <div class="tm-fund-grid" id="tm-daily-kpi-strip" style="margin-bottom:14px;">
                    <div class="tm-fund-card">
                        <small>Presupuesto diario total</small>
                        <strong id="kpi-daily-bud">${TripManager.fmt(totalBudgeted)}</strong>
                    </div>
                    <div class="tm-fund-card">
                        <small>Gasto real acumulado</small>
                        <strong id="kpi-daily-real">${TripManager.fmt(totalReal)}</strong>
                    </div>
                    <div class="tm-fund-card" style="cursor:pointer;" data-action="toggle-cat-sidebar" title="Desplegar / plegar resumen de lo restante por categorías">
                        <small style="display:flex;justify-content:space-between;align-items:center;">
                            <span>Queda del presupuesto</span>
                            <span>${isSidebarCollapsed ? '▶' : '▼'}</span>
                        </small>
                        <strong id="kpi-daily-rem" style="color:${totalRemain >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)'}">${TripManager.fmt(totalRemain)}</strong>
                    </div>
                    <div class="tm-fund-card" style="border-color:var(--tm-primary)">
                        <small>Día sel. (${selDay ? TripManager.dayShort(selDay.date) : '—'})</small>
                        <strong id="kpi-sel-day-rem" style="color:${selDayRemain >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)'}">
                            Queda ${TripManager.fmt(selDayRemain)}
                        </strong>
                    </div>
                </div>

                <div class="tm-daily-layout ${isSidebarCollapsed ? 'sidebar-collapsed' : ''}">
                    <div>
                        <div class="tm-carousel" data-carousel="day">
                            <button type="button" class="tm-car-arrow left" data-action="car-prev" data-kind="day" aria-label="Anterior">‹</button>
                            <div class="tm-car-track" id="tm-track-day">${this._daysCarouselInner(trip)}</div>
                            <button type="button" class="tm-car-arrow right" data-action="car-next" data-kind="day" aria-label="Siguiente">›</button>
                        </div>
                        <p class="tm-hint">💡 Todo está ordenado cronológicamente por hora. Donde haya presupuesto puedes editar <strong>Presup.</strong> y <strong>Real</strong> a la derecha (o pulsar <strong>＋ €</strong> para añadirlo).</p>
                    </div>

                    <aside class="tm-daily-cat-sidebar" id="tm-daily-cat-sidebar">
                        <div class="tm-sidebar-toggle-head" data-action="toggle-cat-sidebar" title="Pincha para plegar o desplegar el resumen de categorías">
                            <h4 style="margin:0;font-size:13.5px;font-weight:800;display:flex;align-items:center;gap:6px;">
                                <span>${isSidebarCollapsed ? '▶' : '▼'}</span>
                                <span>📊 Resumen categorías (Queda)</span>
                            </h4>
                        </div>
                        ${isSidebarCollapsed ? `
                            <div style="font-size:11.5px;color:var(--tm-text-muted);margin-top:6px;">
                                Pincha la flechita ▶ para desplegar lo que queda por categoría.
                            </div>
                        ` : `
                            <div class="tm-seg" style="width:100%;margin:10px 0;">
                                <button type="button" class="tm-seg-btn ${this.state.dailyScope === 'day' ? 'active' : ''}"
                                        data-action="set-daily-scope" data-scope="day" style="flex:1">
                                    Día (${selDay ? TripManager.dayShort(selDay.date) : ''})
                                </button>
                                <button type="button" class="tm-seg-btn ${this.state.dailyScope === 'all' ? 'active' : ''}"
                                        data-action="set-daily-scope" data-scope="all" style="flex:1">
                                    Todo el viaje
                                </button>
                            </div>
                            ${catSidebarRows}
                        `}
                    </aside>
                </div>
            </section>`;
        }

        _daysCarouselInner(trip) {
            const todayIso = this.today;
            const selIso = this.state.selectedDayIso;
            const catFilter = this.state.dailyCatFilter;
            const days = trip.days || [];

            return days.map((day, di) => {
                this._sortDayItemsLikePlanning(trip, day);

                const isToday = day.date === todayIso;
                const isSelected = day.date === selIso;
                const b = day.items.reduce((s, i) => s + (i.budgeted || 0), 0);
                const r = day.items.reduce((s, i) => s + (i.real || 0), 0);
                const remain = b - r;

                const dayActs = (trip.activities || []).filter(a => a.day === day.date);
                const budgetIdxByActId = new Map();
                day.items.forEach((it, idx) => {
                    if (it.activityId) budgetIdxByActId.set(it.activityId, idx);
                });

                const unifiedEntries = [];
                dayActs.forEach(act => {
                    const bIdx = budgetIdxByActId.has(act.id) ? budgetIdxByActId.get(act.id) : null;
                    const budgetItem = bIdx !== null ? day.items[bIdx] : null;
                    unifiedEntries.push({
                        kind: 'activity',
                        time: act.time || (budgetItem && budgetItem.time) || '—',
                        sortKey: this._timeSortKey(act.time || (budgetItem && budgetItem.time) || '—'),
                        category: act.category || (budgetItem && budgetItem.category) || 'Actividades',
                        title: act.title || act.category || 'Actividad',
                        location: act.location || '',
                        mapUrl: act.mapUrl || '',
                        notes: act.notes || (budgetItem && budgetItem.notes) || '',
                        activityId: act.id,
                        budgetIdx: bIdx,
                        budgetItem
                    });
                });

                day.items.forEach((it, idx) => {
                    const linkedToExistingAct = it.activityId && dayActs.some(a => a.id === it.activityId);
                    if (!linkedToExistingAct) {
                        unifiedEntries.push({
                            kind: 'budget',
                            time: it.time || '—',
                            sortKey: this._timeSortKey(it.time || '—'),
                            category: it.category || 'Otros',
                            title: it.description || it.category || 'Gasto diario',
                            location: '',
                            mapUrl: '',
                            notes: it.notes || '',
                            activityId: null,
                            budgetIdx: idx,
                            budgetItem: it
                        });
                    }
                });

                unifiedEntries.sort((x, y) => {
                    if (x.sortKey !== y.sortKey) return x.sortKey - y.sortKey;
                    return String(x.title).localeCompare(String(y.title));
                });

                const visibleEntries = unifiedEntries.filter(ent => !catFilter || ent.category === catFilter);

                const rows = visibleEntries.map(ent => {
                    const catStyle = this._catStyle(ent.category);
                    const bi = ent.budgetItem;
                    const hasBudget = !!bi;
                    const over = hasBudget && (bi.real || 0) > (bi.budgeted || 0) && (bi.real || 0) > 0;
                    const isPaid = hasBudget && bi.status === 'pagado';
                    const timeStr = String(ent.time || '').trim();

                    // Enlace individual a Google Maps SOLO si el punto del itinerario tiene enlace o ubicación
                    const customUrl = String(ent.mapUrl || '').trim();
                    const hasCustomUrl = /^https?:\/\//i.test(customUrl);
                    const hasLoc = Boolean(ent.location && ent.location.trim());
                    let mapBtnHTML = '';
                    if (hasCustomUrl || hasLoc) {
                        const qBase = ent.location.trim() || ent.title.trim();
                        const dest = (trip.destination || '').trim();
                        const fullQ = dest && !qBase.toLowerCase().includes(dest.toLowerCase()) ? `${qBase}, ${dest}` : qBase;
                        const mapHref = hasCustomUrl
                            ? customUrl
                            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullQ)}`;
                        const mapTitle = hasCustomUrl ? 'Abrir enlace de Google Maps del itinerario' : 'Ver ubicación en Google Maps';
                        mapBtnHTML = `
                            <a href="${TripManager.esc(mapHref)}" target="_blank" rel="noopener noreferrer"
                               class="tm-act-map-btn ${hasCustomUrl ? 'has-url' : ''}"
                               onclick="event.stopPropagation()"
                               title="${mapTitle}" aria-label="${mapTitle}">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z"/>
                                    <circle cx="12" cy="11" r="2.2"/>
                                </svg>
                            </a>`;
                    }

                    const editAttr = ent.activityId
                        ? `data-action="edit-activity" data-trip="${trip.id}" data-activity="${ent.activityId}"`
                        : `data-action="edit-daily-item-modal" data-day="${di}" data-item="${ent.budgetIdx}"`;

                    const rightSideHTML = hasBudget ? `
                        <input class="tm-input tm-input-xs" type="number" min="0" step="0.01" inputmode="decimal"
                               value="${bi.budgeted}" data-action="day-budgeted" data-day="${di}" data-item="${ent.budgetIdx}" title="Presupuestado (pincha para dial)">
                        <input class="tm-input tm-input-xs ${over ? 'neg' : ''}" type="number" min="0" step="0.01" inputmode="decimal"
                               value="${bi.real}" data-action="day-real" data-day="${di}" data-item="${ent.budgetIdx}" title="Gasto real (pincha para dial)">
                    ` : `
                        <button type="button" class="tm-add-budget-pill" data-action="attach-budget-to-act" data-day="${di}" data-activity="${ent.activityId}"
                                title="Añadir presupuesto y gasto real a esta actividad">
                            ＋ €
                        </button>
                    `;

                    return `
                    <div class="tm-unified-row ${hasBudget ? '' : 'no-budget'} ${over ? 'over' : ''} ${isPaid ? 'is-paid-line' : ''}"
                         style="--act-color:${catStyle.color}">
                        <div class="tm-unified-main" ${editAttr}>
                            <div class="tm-unified-top">
                                ${timeStr && timeStr !== '—' ? `<span class="tm-act-time">🕒 ${TripManager.esc(timeStr)}</span>` : ''}
                                <span class="tm-act-cat-pill">${catStyle.icon} ${TripManager.esc(ent.category)}</span>
                                ${hasBudget ? (bi.status === 'pagado' ? '<span title="Pagado" style="font-size:11px;">✅</span>' : (bi.status === 'reservado' ? '<span title="Reservado" style="font-size:11px;">🔖</span>' : '')) : ''}
                                ${hasBudget && bi.dueDate && bi.status !== 'pagado' ? `<span class="tm-due-tag" title="Fecha límite: ${TripManager.shortDate(bi.dueDate)}">⏰ ${TripManager.dayShort(bi.dueDate)}</span>` : ''}
                            </div>
                            <div class="tm-unified-title-row">
                                <span class="tm-unified-title">${TripManager.esc(ent.title)}</span>
                                ${mapBtnHTML}
                            </div>
                            ${ent.location ? `<div style="font-size:10.5px;color:var(--tm-primary);font-weight:600;">📍 ${TripManager.esc(ent.location)}</div>` : ''}
                            ${ent.notes ? `<div class="tm-act-note">📝 ${TripManager.esc(ent.notes)}</div>` : ''}
                        </div>
                        ${rightSideHTML}
                    </div>`;
                }).join('');

                return `
                <div class="tm-day-card tm-day-card-h ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}"
                     data-day-iso="${day.date}">
                    <div class="tm-day-head" data-action="select-cal-day" data-date="${day.date}">
                        <div class="tm-day-title">
                            ${TripManager.cap(TripManager.longDate(day.date))}
                            ${isToday ? '<span class="tm-today-badge">HOY</span>' : ''}
                            <small>Día ${di + 1}/${days.length} · ${visibleEntries.length} elemento(s)</small>
                        </div>
                    </div>

                    <div class="tm-day-summary-pills">
                        <div class="tm-day-pill"><small>Presup.</small><strong>${TripManager.fmt(b)}</strong></div>
                        <div class="tm-day-pill"><small>Real</small><strong>${TripManager.fmt(r)}</strong></div>
                        <div class="tm-day-pill ${remain >= 0 ? 'pos' : 'neg'}"><small>Queda</small><strong>${TripManager.fmt(remain)}</strong></div>
                    </div>

                    <div class="tm-unified-head">
                        <span>Itinerario / Concepto</span>
                        <span style="text-align:right">Presup.</span>
                        <span style="text-align:right">Real</span>
                    </div>

                    <div class="tm-unified-list">
                        ${rows || `<div class="tm-empty" style="padding:14px 8px;font-size:12px;">${catFilter ? 'Sin elementos en esta categoría.' : 'Sin actividades ni gastos este día.'}</div>`}
                    </div>

                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;">
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-activity" data-day="${day.date}" style="justify-content:center;">
                            ＋ Plan / Actividad
                        </button>
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-expense" data-day="${di}" style="justify-content:center;">
                            ＋ Gasto diario
                        </button>
                    </div>
                </div>`;
            }).join('');
        }

        /* =========================================================
           MINI-DIAL NUMÉRICO FLOTANTE 100% OPACO Y FUNCIONAL
           ========================================================= */
        _closeNumberDial() {
            if (this._activeDial) {
                this._activeDial.remove();
                this._activeDial = null;
            }
        }

        _applyDailyNumericValue(trip, dayIdx, itemIdx, field, rawVal, inputEl = null) {
            const day = trip.days[dayIdx];
            const item = day && day.items[itemIdx];
            if (!item) return 0;

            const clamped = Math.max(Math.round((parseFloat(rawVal) || 0) * 100) / 100, 0);
            if (field === 'budgeted') {
                item.budgeted = clamped;
                if (item.activityId) {
                    const linkedAct = (trip.activities || []).find(a => a.id === item.activityId);
                    if (linkedAct) linkedAct.cost = clamped;
                }
            } else {
                item.real = clamped;
            }

            if (inputEl) {
                inputEl.value = clamped;
                const card = inputEl.closest('.tm-day-card');
                if (card) {
                    const b = day.items.reduce((s, i) => s + (i.budgeted || 0), 0);
                    const r = day.items.reduce((s, i) => s + (i.real || 0), 0);
                    const rem = b - r;
                    const pills = card.querySelectorAll('.tm-day-pill');
                    if (pills.length === 3) {
                        pills[0].querySelector('strong').textContent = TripManager.fmt(b);
                        pills[1].querySelector('strong').textContent = TripManager.fmt(r);
                        pills[2].querySelector('strong').textContent = TripManager.fmt(rem);
                        pills[2].className = 'tm-day-pill ' + (rem >= 0 ? 'pos' : 'neg');
                    }
                    const line = inputEl.closest('.tm-unified-row');
                    if (line) {
                        const isOver = (item.real || 0) > (item.budgeted || 0) && (item.real || 0) > 0;
                        line.classList.toggle('over', isOver);
                        const realInput = line.querySelector('[data-action="day-real"]');
                        if (realInput) realInput.classList.toggle('neg', isOver);
                    }
                }

                const kpiBud = this.mount.querySelector('#kpi-daily-bud');
                const kpiReal = this.mount.querySelector('#kpi-daily-real');
                const kpiRem = this.mount.querySelector('#kpi-daily-rem');
                const kpiSelRem = this.mount.querySelector('#kpi-sel-day-rem');
                if (kpiBud && kpiReal && kpiRem) {
                    const totB = this.dailyBudgetedOf(trip);
                    const totR = this.dailyRealOf(trip);
                    const totDiff = totB - totR;
                    kpiBud.textContent = TripManager.fmt(totB);
                    kpiReal.textContent = TripManager.fmt(totR);
                    kpiRem.textContent = TripManager.fmt(totDiff);
                    kpiRem.style.color = totDiff >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)';
                }
                if (kpiSelRem) {
                    const selDay = (trip.days || []).find(d => d.date === this.state.selectedDayIso) || trip.days[0];
                    if (selDay) {
                        const sb = selDay.items.reduce((s, i) => s + (i.budgeted || 0), 0);
                        const sr = selDay.items.reduce((s, i) => s + (i.real || 0), 0);
                        const sdiff = sb - sr;
                        kpiSelRem.textContent = 'Queda ' + TripManager.fmt(sdiff);
                        kpiSelRem.style.color = sdiff >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)';
                    }
                }
            }

            this._syncTripToBridge(trip);
            this._persist();
            return clamped;
        }

        _openNumberDial(inputEl, trip, dayIdx, itemIdx, field) {
            this._closeNumberDial();
            const day = trip.days[dayIdx];
            const item = day && day.items[itemIdx];
            if (!item) return;

            const rect = inputEl.getBoundingClientRect();
            const dial = document.createElement('div');
            dial.className = 'tm-num-dial';

            const label = field === 'budgeted' ? 'Presupuesto (€)' : 'Gasto Real (€)';
            const curVal = field === 'budgeted' ? (item.budgeted || 0) : (item.real || 0);

            dial.innerHTML = `
                <div class="tm-num-dial-head">
                    <span>⚡ ${label}</span>
                    <button type="button" class="tm-del" id="dial-close" title="Cerrar">✕</button>
                </div>
                <div class="tm-dial-direct-row">
                    <input type="number" step="0.01" min="0" class="tm-dial-direct-input" id="dial-direct-val" value="${curVal}">
                </div>
                <div class="tm-num-dial-grid">
                    <button type="button" class="tm-dial-btn sub" data-delta="-50">-50</button>
                    <button type="button" class="tm-dial-btn sub" data-delta="-10">-10</button>
                    <button type="button" class="tm-dial-btn sub" data-delta="-5">-5</button>
                    <button type="button" class="tm-dial-btn sub" data-delta="-1">-1</button>
                    <button type="button" class="tm-dial-btn" data-delta="1">+1</button>
                    <button type="button" class="tm-dial-btn" data-delta="5">+5</button>
                    <button type="button" class="tm-dial-btn" data-delta="10">+10</button>
                    <button type="button" class="tm-dial-btn" data-delta="50">+50</button>
                </div>
                <div class="tm-dial-actions">
                    ${field === 'real' ? `<button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" id="dial-eq" style="flex:1;justify-content:center;">= Presup. (${item.budgeted})</button>` : ''}
                    <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" id="dial-zero">0 €</button>
                    <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" id="dial-ok">✔ Guardar</button>
                </div>
            `;

            document.body.appendChild(dial);
            const dialW = 264;
            const dialH = dial.offsetHeight || 175;
            const left = Math.min(Math.max(8, rect.left - 100), window.innerWidth - dialW - 12);
            let top = rect.bottom + 6;
            if (top + dialH > window.innerHeight - 10) {
                top = Math.max(8, rect.top - dialH - 6);
            }
            dial.style.left = left + 'px';
            dial.style.top = top + 'px';
            this._activeDial = dial;

            const directInput = dial.querySelector('#dial-direct-val');
            setTimeout(() => {
                directInput.focus();
                directInput.select();
            }, 10);

            const commitValue = (newVal) => {
                const saved = this._applyDailyNumericValue(trip, dayIdx, itemIdx, field, newVal, inputEl);
                directInput.value = saved;
            };

            directInput.addEventListener('input', () => {
                this._applyDailyNumericValue(trip, dayIdx, itemIdx, field, directInput.value, inputEl);
            });

            directInput.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    commitValue(directInput.value);
                    this._closeNumberDial();
                    this._render_detail(true);
                }
            });

            dial.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const btn = ev.target.closest('[data-delta]');
                if (btn) {
                    const delta = parseFloat(btn.dataset.delta);
                    const cur = parseFloat(directInput.value) || 0;
                    commitValue(cur + delta);
                    return;
                }
                if (ev.target.id === 'dial-eq') {
                    commitValue(item.budgeted || 0);
                    return;
                }
                if (ev.target.id === 'dial-zero') {
                    commitValue(0);
                    return;
                }
                if (ev.target.id === 'dial-ok' || ev.target.id === 'dial-close') {
                    commitValue(directInput.value);
                    this._closeNumberDial();
                    this._render_detail(true);
                }
            });
        }

        /* =========================================================
           PESTAÑA DETALLE · DOCUMENTOS
           ========================================================= */
        _renderDocumentsTab(trip) {
            const docs = trip.documents || [];
            const docCards = docs.map(doc => `
                <div class="tm-doc-card">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                        <span class="tm-badge tm-badge-proximo" style="text-transform:none;">${TripManager.esc(doc.category || '📄 Documento')}</span>
                        <button type="button" class="tm-del" data-action="del-document" data-doc="${doc.id}" title="Eliminar documento">✕</button>
                    </div>
                    <div style="font-weight:700;font-size:14px;">${TripManager.esc(doc.title)}</div>
                    ${doc.notes ? `<div style="font-size:12px;color:var(--tm-text-secondary);">${TripManager.esc(doc.notes)}</div>` : ''}
                    <div style="font-size:11px;color:var(--tm-text-muted);margin-top:auto;">
                        Añadido el ${TripManager.shortDate(doc.addedAt || this.today)}
                        ${doc.fileName ? ` · 📎 ${TripManager.esc(doc.fileName)}` : ''}
                    </div>
                    ${doc.url ? `
                    <div style="margin-top:4px;">
                        <a href="${TripManager.esc(doc.url)}" target="_blank" rel="noopener noreferrer"
                           ${doc.isDataUrl ? `download="${TripManager.esc(doc.fileName || doc.title)}"` : ''}
                           class="tm-btn tm-btn-ghost tm-btn-sm" style="width:100%;justify-content:center;">
                            ${doc.isDataUrl ? '⬇️ Descargar / Ver archivo' : '🔗 Abrir enlace'}
                        </a>
                    </div>` : ''}
                </div>
            `).join('');

            return `
            <section class="tm-detail-section">
                <div class="tm-detail-section-head">
                    <h3>📄 Documentos del viaje</h3>
                    <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="add-document-modal">
                        ＋ Añadir documento / archivo
                    </button>
                </div>

                <div class="tm-drive-banner">
                    <div>
                        <strong style="display:block;font-size:13.5px;margin-bottom:2px;">☁️ Integración con Google Drive (Próximamente)</strong>
                        <span style="font-size:12px;color:var(--tm-text-secondary);">
                            Aquí podrás vincular una carpeta de Google Drive para sincronizar billetes, reservas y seguros automáticamente.
                        </span>
                    </div>
                    <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" disabled>
                        Conectar Google Drive (Pronto)
                    </button>
                </div>

                <div class="tm-doc-grid">
                    ${docCards || `
                    <div class="tm-empty" style="grid-column:1/-1;background:var(--tm-bg-card);border:1px solid var(--tm-border);border-radius:12px;">
                        <div style="font-size:34px;margin-bottom:8px;">📂</div>
                        <strong>No hay documentos guardados en este viaje</strong>
                        <p style="margin:6px 0 14px;">Guarda tarjetas de embarque, reservas de hotel, pólizas de seguro o enlaces de Drive.</p>
                        <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="add-document-modal">＋ Añadir primer documento</button>
                    </div>`}
                </div>
            </section>`;
        }

        /* =========================================================
           PESTAÑA DETALLE · AHORRO Y FINANCIACIÓN
           ========================================================= */
        _renderTripSavingsTab(trip) {
            this._ensureDays(trip);
            const ts = this._getTripSavingsData();
            const savedFund = ts.saved;
            const planned = this.plannedOf(trip);
            const paid = this.paidOf(trip);
            const remaining = Math.max(planned - paid, 0);
            const paidPct = planned > 0 ? Math.min(Math.round((paid / planned) * 100), 100) : 0;

            const sources = trip.fundingSources || [];
            const totalAssigned = sources.reduce((s, f) => s + (Number(f.budgeted) || 0), 0);

            const payerCards = sources.map(src => {
                const movs = src.movements || [];
                const srcPaid = movs.filter(m => m.paid).reduce((s, m) => s + (Number(m.amount) || 0), 0);
                const srcScheduled = movs.filter(m => !m.paid).reduce((s, m) => s + (Number(m.amount) || 0), 0);
                const srcBudgeted = Number(src.budgeted) || 0;
                const srcPending = Math.max(srcBudgeted - srcPaid, 0);
                const pct = srcBudgeted > 0 ? Math.min(Math.round((srcPaid / srcBudgeted) * 100), 100) : (srcPaid > 0 ? 100 : 0);
                const isOpen = !!this.state.openPayers[src.id];

                const movRows = movs.length ? movs.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))).map(m => `
                    <div class="tm-subcat-row">
                        <button type="button" class="tm-status-tick ${m.paid ? 'st-paid' : 'st-res'}"
                                data-action="toggle-payer-mov" data-source="${src.id}" data-mov="${m.id}"
                                title="${m.paid ? 'Pagado (pincha para marcar como previsto pendiente)' : 'Previsto pendiente (pincha para marcar como pagado)'}">
                            ${m.paid ? '✅' : '⏳'}
                        </button>
                        <div class="tm-subcat-info">
                            <div class="tm-subcat-name">${TripManager.esc(m.concept || 'Aportación / Pago')}</div>
                            <div class="tm-subcat-detail">
                                ${m.paid ? 'Abonado el ' : 'Previsto para el '}<strong>${m.date ? TripManager.shortDate(m.date) : 'Sin fecha'}</strong>
                            </div>
                        </div>
                        <span class="tm-badge tm-badge-${m.paid ? 'pagado' : 'reservado'}">${m.paid ? 'Pagado' : 'Previsto'}</span>
                        <span class="tm-subcat-total" style="color:${m.paid ? 'var(--tm-success)' : 'var(--tm-text)'}">${TripManager.fmt(m.amount)}</span>
                        <button type="button" class="tm-del" data-action="del-payer-mov" data-source="${src.id}" data-mov="${m.id}" title="Eliminar">✕</button>
                    </div>
                `).join('') : `<div class="tm-empty" style="padding:10px;">Sin movimientos registrados en esta fuente todavía. Pulsa «＋ Mov.» para añadir uno.</div>`;

                return `
                <div class="tm-payer-card ${isOpen ? 'open' : ''}">
                    <div class="tm-payer-head" data-action="toggle-payer-card" data-source="${src.id}">
                        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                            <span style="font-size:20px;">${src.icon || '💳'}</span>
                            <div style="min-width:0;">
                                <div style="font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${TripManager.esc(src.name)}</div>
                                <div class="tm-progress-track" style="height:5px;width:110px;margin-top:4px;">
                                    <div class="tm-progress-fill ok" style="width:${pct}%"></div>
                                </div>
                            </div>
                        </div>

                        <div class="tm-payer-stat">
                            <strong>${TripManager.fmt(srcBudgeted)}</strong>
                        </div>
                        <div class="tm-payer-stat">
                            <strong style="color:var(--tm-success)">${TripManager.fmt(srcPaid)}</strong>
                        </div>
                        <div class="tm-payer-stat">
                            <strong style="color:${srcPending > 0 ? 'var(--tm-danger)' : 'var(--tm-success)'}">
                                ${TripManager.fmt(srcPending)}
                                ${srcScheduled > 0 ? `<span style="font-size:10px;color:var(--tm-warning);display:block;">(${TripManager.fmt(srcScheduled)} previsto)</span>` : ''}
                            </strong>
                        </div>

                        <div style="display:flex;align-items:center;gap:6px;justify-content:flex-end;">
                            <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-payer-mov" data-source="${src.id}" title="Añadir pago o previsión">＋ Mov.</button>
                            <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="edit-payer-source" data-source="${src.id}" title="Editar presupuestado">✏️</button>
                            <span style="font-size:11px;color:var(--tm-text-muted);padding-left:2px;">${isOpen ? '▼' : '▶'}</span>
                        </div>
                    </div>
                    <div class="tm-payer-body">
                        ${movRows}
                    </div>
                </div>`;
            }).join('');

            const diffAssign = planned - totalAssigned;

            return `
            <section class="tm-detail-section">
                <div class="tm-fund-grid">
                    <div class="tm-fund-card">
                        <small>Coste total planificado</small>
                        <strong>${TripManager.fmt(planned)}</strong>
                        <div class="tm-progress-track" style="height:5px;margin-top:7px;">
                            <div class="tm-progress-fill ok" style="width:${paidPct}%"></div>
                        </div>
                        <span style="font-size:10.5px;color:var(--tm-text-muted);">${paidPct}% cubierto/pagado</span>
                    </div>
                    <div class="tm-fund-card">
                        <small>Ya pagado / Real</small>
                        <strong style="color:var(--tm-success)">${TripManager.fmt(paid)}</strong>
                    </div>
                    <div class="tm-fund-card">
                        <small>Restante por pagar</small>
                        <strong style="color:${remaining > 0 ? 'var(--tm-danger)' : 'var(--tm-success)'}">${TripManager.fmt(remaining)}</strong>
                    </div>
                    <div class="tm-fund-card">
                        <small>Fondo ahorro viajes</small>
                        <strong style="color:var(--tm-primary)">${TripManager.fmt(savedFund)}</strong>
                    </div>
                </div>

                <div class="tm-detail-section-head" style="margin-top:18px;">
                    <h3>👥 Reparto y movimientos por pagador / fuente</h3>
                    <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="add-payer-source">
                        ＋ Añadir pagador / fuente
                    </button>
                </div>

                ${sources.length ? `
                <div class="tm-payers-table-wrap">
                    <div class="tm-payers-col-header">
                        <span>Pagador / Fuente</span>
                        <span>Presupuestado</span>
                        <span>Pagado ya</span>
                        <span>Pendiente / Queda</span>
                        <span style="text-align:right">Acciones</span>
                    </div>
                    <div class="tm-payers-list">
                        ${payerCards}
                    </div>
                </div>

                <div style="margin-top:12px;padding:10px 14px;border-radius:10px;background:rgba(148,163,184,.08);border:1px solid var(--tm-border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:12.5px;">
                    <span>Total presupuestado entre pagadores: <strong>${TripManager.fmt(totalAssigned)}</strong> de <strong>${TripManager.fmt(planned)}</strong></span>
                    <span style="font-weight:700;color:${Math.abs(diffAssign) < 1 ? 'var(--tm-success)' : 'var(--tm-warning)'}">
                        ${Math.abs(diffAssign) < 1
                            ? '✅ 100% del viaje repartido'
                            : diffAssign > 0
                                ? `Faltan ${TripManager.fmt(diffAssign)} por asignar`
                                : `Exceso de ${TripManager.fmt(Math.abs(diffAssign))} asignado`}
                    </span>
                </div>` : `
                <div class="tm-empty" style="background:var(--tm-bg-card);border:1px solid var(--tm-border);border-radius:12px;">
                    <div style="font-size:32px;margin-bottom:8px;">👥</div>
                    <strong>No hay pagadores o fuentes configuradas en este viaje</strong>
                    <p style="margin:6px 0 14px;">Añade quién financia el viaje (ej. Nena, Bombón, Ahorro Viajes, Cuenta Común...) para controlar cuánto aporta cada uno y qué queda pendiente.</p>
                    <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="add-payer-source">＋ Añadir primer pagador / fuente</button>
                </div>`}
            </section>`;
        }

        /* =========================================================
           MODALES UNIFICADOS
           ========================================================= */
        openModal(title, subtitle, bodyHTML, size = false) {
            this._closeNumberDial();
            const overlay = this.mount.querySelector('#tm-modal-overlay');
            const modalBox = overlay.querySelector('.tm-modal');
            modalBox.classList.toggle('tm-modal-lg', size === true || size === 'lg');
            modalBox.classList.toggle('tm-modal-xl', size === 'xl');
            this.mount.querySelector('#tm-modal-inner').innerHTML = `
                <div class="tm-modal-head">
                    <div><h3>${title}</h3><p>${subtitle || ''}</p></div>
                    <button type="button" class="tm-modal-close" data-action="close-modal" aria-label="Cerrar">×</button>
                </div>
                <div class="tm-modal-body">${bodyHTML}</div>`;
            overlay.classList.add('active');
            overlay.setAttribute('aria-hidden', 'false');
        }

        closeModal() {
            this._closeNumberDial();
            const overlay = this.mount && this.mount.querySelector('#tm-modal-overlay');
            if (overlay) { overlay.classList.remove('active'); overlay.setAttribute('aria-hidden', 'true'); }
        }

        /* --- Modal Unificado de Gasto Diario --- */
        _openDailyItemModal(trip, dayIdx, itemIdx = null) {
            const day = trip.days[dayIdx];
            if (!day) return;
            const isEdit = itemIdx !== null && day.items[itemIdx];
            const item = isEdit ? day.items[itemIdx] : {
                category: 'Comida',
                description: '',
                budgeted: 0,
                real: 0,
                status: 'no_reservado',
                dueDate: '',
                notifyDaysBefore: 30,
                activityId: null,
                notes: ''
            };

            const linkedAct = item.activityId
                ? (trip.activities || []).find(a => a.id === item.activityId)
                : null;
            const parsedRange = this._parseTimeRange(linkedAct ? linkedAct.time : item.time);
            const planNotesVal = linkedAct ? (linkedAct.notes || item.notes || '') : (item.notes || '');

            const catNames = [...new Set((trip.categories || []).map(c => c.name).concat(Object.keys(CATEGORY_META)))];
            const catOpts = catNames.map(name => {
                const st = this._catStyle(name);
                return `<option value="${TripManager.esc(name)}" ${item.category === name ? 'selected' : ''}>${st.icon} ${TripManager.esc(name)}</option>`;
            }).join('');

            const notifyOpts = [
                { val: 0, label: 'Sin notificación previa' },
                { val: 1, label: '1 día antes' },
                { val: 7, label: '1 semana antes (7 días)' },
                { val: 15, label: '15 días antes' },
                { val: 30, label: '1 mes antes (30 días)' },
                { val: 60, label: '2 meses antes (60 días)' }
            ];

            this.openModal(
                isEdit ? '⚙️ Editar gasto diario' : '➕ Añadir gasto diario',
                `${TripManager.cap(TripManager.longDate(day.date))}`,
                `<form id="tm-daily-item-form" autocomplete="off">
                    <div class="tm-form-grid">
                        <div class="tm-field"><label>Categoría</label>
                            <select class="tm-input" id="di-cat">${catOpts}</select>
                        </div>
                        <div class="tm-field"><label>Estado reserva / pago</label>
                            <select class="tm-input" id="di-status">
                                <option value="no_reservado" ${item.status === 'no_reservado' ? 'selected' : ''}>⬜ No reservado</option>
                                <option value="reservado" ${item.status === 'reservado' ? 'selected' : ''}>🔖 Reservado (pendiente de pago)</option>
                                <option value="pagado" ${item.status === 'pagado' ? 'selected' : ''}>✅ Pagado</option>
                            </select>
                        </div>
                        <div class="tm-field full"><label>Descripción / Concepto</label>
                            <input class="tm-input" id="di-desc" value="${TripManager.esc(item.description)}" placeholder="Ej. Cena trattoria, Metro, Entradas... (si se deja vacío usa la categoría)">
                        </div>
                        <div class="tm-field"><label>Presupuesto (€)</label>
                            <input class="tm-input" id="di-budgeted" type="number" min="0" step="0.01" value="${item.budgeted || 0}">
                        </div>
                        <div class="tm-field"><label>Gasto Real (€)</label>
                            <input class="tm-input" id="di-real" type="number" min="0" step="0.01" value="${item.real || 0}">
                        </div>
                        <div class="tm-field"><label>Fecha límite / margen</label>
                            <input class="tm-input" id="di-due" type="date" value="${item.dueDate || ''}">
                        </div>
                        <div class="tm-field"><label>Notificación previa</label>
                            <select class="tm-input" id="di-notify">
                                ${notifyOpts.map(o => `<option value="${o.val}" ${Number(item.notifyDaysBefore) === o.val ? 'selected' : ''}>${o.label}</option>`).join('')}
                            </select>
                        </div>
                        <div class="tm-field full"><label>Notas</label>
                            <input class="tm-input" id="di-notes" value="${TripManager.esc(item.notes || '')}" placeholder="Localizador, detalles...">
                        </div>

                        <div class="tm-field full" style="background:rgba(37,99,235,.06);border:1px solid rgba(37,99,235,.22);padding:11px 12px;border-radius:10px;">
                            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;text-transform:none;font-size:13px;color:var(--tm-primary);margin-bottom:0;">
                                <input type="checkbox" id="di-include-plan" ${item.activityId ? 'checked' : ''}>
                                🕒 Asignar horario y detalles de itinerario
                            </label>

                            <div id="di-plan-fields" style="display:${item.activityId ? 'flex' : 'none'};flex-direction:column;gap:10px;margin-top:11px;padding-top:10px;border-top:1px dashed rgba(37,99,235,.25);">
                                ${this._renderTimePickerWidget('di-tp', parsedRange.start, parsedRange.end)}
                                <div class="tm-field"><label>Notas del itinerario</label>
                                    <textarea class="tm-input" id="di-plan-notes" rows="2" placeholder="Detalles visibles en la tarjeta...">${TripManager.esc(planNotesVal)}</textarea>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:15px;">
                        ${isEdit ? '<button type="button" class="tm-btn tm-btn-ghost" id="di-del-btn" style="margin-right:auto;color:var(--tm-danger)">🗑️ Eliminar</button>' : ''}
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">💾 Guardar cambios</button>
                    </div>
                </form>`,
                true
            );

            const form = this.mount.querySelector('#tm-daily-item-form');
            const statusSel = form.querySelector('#di-status');
            const budInput = form.querySelector('#di-budgeted');
            const realInput = form.querySelector('#di-real');
            const includeChk = form.querySelector('#di-include-plan');
            const planFieldsBox = form.querySelector('#di-plan-fields');
            const planNotesInput = form.querySelector('#di-plan-notes');
            const generalNotesInput = form.querySelector('#di-notes');
            const timePicker = this._bindTimePickerWidget(form, 'di-tp');

            includeChk.addEventListener('change', () => {
                planFieldsBox.style.display = includeChk.checked ? 'flex' : 'none';
                if (includeChk.checked && !planNotesInput.value.trim() && generalNotesInput.value.trim()) {
                    planNotesInput.value = generalNotesInput.value.trim();
                }
            });

            statusSel.addEventListener('change', () => {
                if (statusSel.value === 'pagado') {
                    const b = parseFloat(budInput.value) || 0;
                    const r = parseFloat(realInput.value) || 0;
                    if (r === 0 && b > 0) realInput.value = b;
                }
            });

            if (isEdit) {
                form.querySelector('#di-del-btn').addEventListener('click', () => {
                    const removed = day.items.splice(itemIdx, 1)[0];
                    if (removed && removed.activityId) {
                        trip.activities = (trip.activities || []).filter(a => a.id !== removed.activityId);
                    }
                    this._syncTripToBridge(trip);
                    this._persist();
                    this.closeModal();
                    this._render_detail(true);
                    this._toast('Concepto eliminado');
                });
            }

            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const category = form.querySelector('#di-cat').value;
                const status = statusSel.value;
                const description = form.querySelector('#di-desc').value.trim() || category;
                const budgeted = Math.max(parseFloat(budInput.value) || 0, 0);
                let real = Math.max(parseFloat(realInput.value) || 0, 0);
                if (status === 'pagado' && real === 0 && budgeted > 0) real = budgeted;
                const dueDate = form.querySelector('#di-due').value || '';
                const notifyDaysBefore = parseInt(form.querySelector('#di-notify').value, 10) || 0;
                const notes = generalNotesInput.value.trim();
                const includePlan = includeChk.checked;
                const chosenTime = this._formatTimeRange(timePicker.getStart(), timePicker.getEnd());
                const chosenPlanNotes = planNotesInput.value.trim() || notes;

                if (!Array.isArray(trip.activities)) trip.activities = [];
                let activityId = item.activityId || null;
                if (includePlan) {
                    if (activityId) {
                        const act = trip.activities.find(a => a.id === activityId);
                        if (act) {
                            act.day = day.date;
                            act.category = category;
                            act.title = description;
                            act.time = chosenTime;
                            act.cost = budgeted;
                            act.notes = chosenPlanNotes;
                            act.paid = status === 'pagado';
                        } else {
                            activityId = TripManager.uid('act');
                            trip.activities.push({
                                id: activityId, day: day.date, category, title: description,
                                time: chosenTime, location: '', mapUrl: '', cost: budgeted, payer: this._getProfiles()[0] || 'Nena',
                                notes: chosenPlanNotes, paid: status === 'pagado'
                            });
                        }
                    } else {
                        activityId = TripManager.uid('act');
                        trip.activities.push({
                            id: activityId, day: day.date, category, title: description,
                            time: chosenTime, location: '', mapUrl: '', cost: budgeted, payer: this._getProfiles()[0] || 'Nena',
                            notes: chosenPlanNotes, paid: status === 'pagado'
                        });
                    }
                } else if (activityId) {
                    trip.activities = trip.activities.filter(a => a.id !== activityId);
                    activityId = null;
                }

                const updatedData = {
                    id: isEdit ? item.id : TripManager.uid('di'),
                    activityId,
                    category,
                    description,
                    time: includePlan ? chosenTime : '—',
                    budgeted,
                    real,
                    status,
                    dueDate,
                    notifyDaysBefore,
                    notes
                };

                if (isEdit) day.items[itemIdx] = updatedData;
                else day.items.push(updatedData);

                this._sortDayItemsLikePlanning(trip, day);
                this._syncTripToBridge(trip);
                this._persist();
                this.closeModal();
                this._render_detail(true);
                this._toast(isEdit ? 'Concepto actualizado' : 'Gasto diario añadido');
            });
        }

        /* --- Modal de Actividad / Plan en Planificación y Presupuesto Diario --- */
        _openActivityFormModal(trip, dayIso, activityId) {
            this._ensureDays(trip);
            const existing = activityId ? (trip.activities || []).find(a => a.id === activityId) : null;
            const isEdit = !!existing;
            const catNames = [...new Set((trip.categories || []).map(c => c.name).concat(Object.keys(CATEGORY_META)))];
            const currentCat = (existing && existing.category) || 'Actividades';
            const catOpts = catNames.map(name => {
                const st = this._catStyle(name);
                return `<option value="${TripManager.esc(name)}" ${currentCat === name ? 'selected' : ''}>${st.icon} ${TripManager.esc(name)}</option>`;
            }).join('');

            let linkedBudget = null;
            if (isEdit) {
                for (const d of (trip.days || [])) {
                    const found = (d.items || []).find(it => it.activityId === existing.id);
                    if (found) { linkedBudget = found; break; }
                }
            }

            const hasBudgetLink = !!linkedBudget || (existing && (existing.cost || 0) > 0);
            const bStatus = linkedBudget ? linkedBudget.status : 'no_reservado';
            const bDue = linkedBudget ? (linkedBudget.dueDate || '') : '';
            const bNotify = linkedBudget ? (Number(linkedBudget.notifyDaysBefore) || 0) : 30;
            const bReal = linkedBudget ? (linkedBudget.real || 0) : 0;

            const notifyOpts = [
                { val: 0, label: 'Sin notificación previa' },
                { val: 1, label: '1 día antes' },
                { val: 7, label: '1 semana antes (7 días)' },
                { val: 15, label: '15 días antes' },
                { val: 30, label: '1 mes antes (30 días)' },
                { val: 60, label: '2 meses antes (60 días)' }
            ];

            const parsedRange = this._parseTimeRange(existing ? existing.time : '');

            this.openModal(
                isEdit ? '✏️ Editar actividad y presupuesto' : '➕ Nueva actividad en planificación',
                TripManager.cap(TripManager.longDate(dayIso)),
                `<form id="tm-act-form" autocomplete="off">
                    <div class="tm-form-grid">
                        <div class="tm-field"><label>Categoría</label>
                            <select class="tm-input" id="ac-cat">${catOpts}</select></div>
                        <div class="tm-field"><label>Descripción / Actividad</label>
                            <input class="tm-input" id="ac-title"
                                   value="${existing ? TripManager.esc(existing.title) : ''}"
                                   placeholder="Ej. Vuelo, Coliseo, Cena... (si se deja vacío usa la categoría)"></div>
                        <div class="tm-field full"><label>📍 Lugar / Dirección (opcional, muestra botón Google Maps)</label>
                            <input class="tm-input" id="ac-location"
                                   value="${existing ? TripManager.esc(existing.location || '') : ''}"
                                   placeholder="Ej. Coliseo, Piazza Navona, Aeropuerto Fiumicino..."></div>

                        <div class="tm-field full" style="background:rgba(148,163,184,.07);border:1px solid var(--tm-border);padding:10px 11px;border-radius:10px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;">
                                <label for="ac-map-url" style="margin-bottom:0;">🗺️ Enlace Google Maps del itinerario (opcional)</label>
                                <a href="${existing && existing.mapUrl ? TripManager.esc(existing.mapUrl) : 'https://www.google.com/maps'}" target="_blank" rel="noopener noreferrer"
                                   id="ac-test-map-btn" class="tm-btn tm-btn-ghost tm-btn-xs">🔗 Abrir enlace</a>
                            </div>
                            <input class="tm-input" id="ac-map-url" type="url"
                                   value="${existing ? TripManager.esc(existing.mapUrl || '') : ''}"
                                   placeholder="https://www.google.com/maps/dir/Punto+1/Punto+2/... o enlace compartido">
                            <div style="display:flex;gap:6px;margin-top:7px;align-items:center;">
                                <input class="tm-input" id="ac-route-stops" style="font-size:12px;padding:6px 9px;"
                                       placeholder="Crear ruta multi-punto: Coliseo -> Foro Romano -> Palatino">
                                <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" id="ac-build-route-btn" style="white-space:nowrap;">⚡ Generar ruta</button>
                            </div>
                        </div>

                        <div class="tm-field full">
                            ${this._renderTimePickerWidget('ac-tp', parsedRange.start, parsedRange.end)}
                        </div>

                        <div class="tm-field full"><label>Notas o texto adicional</label>
                            <textarea class="tm-input" id="ac-notes" rows="2" placeholder="Detalles, código de reserva, consejos...">${existing ? TripManager.esc(existing.notes || '') : ''}</textarea></div>

                        <div class="tm-field full" style="background:rgba(37,99,235,.06);border:1px solid rgba(37,99,235,.22);padding:11px 12px;border-radius:10px;">
                            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;text-transform:none;font-size:13px;color:var(--tm-primary);margin-bottom:0;">
                                <input type="checkbox" id="ac-link-budget" ${hasBudgetLink ? 'checked' : ''}>
                                💰 Añadir presupuesto y gasto real a esta actividad
                            </label>

                            <div id="ac-budget-fields" style="display:${hasBudgetLink ? 'grid' : 'none'};grid-template-columns:1fr 1fr;gap:10px;margin-top:11px;padding-top:10px;border-top:1px dashed rgba(37,99,235,.25);">
                                <div class="tm-field"><label>Presupuesto / Estimado (€)</label>
                                    <input class="tm-input" id="ac-cost" type="number" min="0" step="0.01" value="${existing ? (existing.cost || 0) : 0}">
                                </div>
                                <div class="tm-field"><label>Gasto Real (€)</label>
                                    <input class="tm-input" id="ac-real" type="number" min="0" step="0.01" value="${bReal}">
                                </div>
                                <div class="tm-field"><label>Estado reserva / pago</label>
                                    <select class="tm-input" id="ac-status">
                                        <option value="no_reservado" ${bStatus === 'no_reservado' ? 'selected' : ''}>⬜ No reservado</option>
                                        <option value="reservado" ${bStatus === 'reservado' ? 'selected' : ''}>🔖 Reservado (pendiente pago)</option>
                                        <option value="pagado" ${bStatus === 'pagado' ? 'selected' : ''}>✅ Pagado</option>
                                    </select>
                                </div>
                                <div class="tm-field"><label>Fecha límite / margen</label>
                                    <input class="tm-input" id="ac-due" type="date" value="${bDue}">
                                </div>
                                <div class="tm-field full"><label>Notificación previa</label>
                                    <select class="tm-input" id="ac-notify">
                                        ${notifyOpts.map(o => `<option value="${o.val}" ${bNotify === o.val ? 'selected' : ''}>${o.label}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        ${isEdit ? '<button type="button" class="tm-btn tm-btn-ghost" id="ac-del" style="margin-right:auto;color:var(--tm-danger)">🗑️ Eliminar</button>' : ''}
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">💾 Guardar</button>
                    </div>
                </form>`,
                true
            );

            const form = this.mount.querySelector('#tm-act-form');
            const linkChk = form.querySelector('#ac-link-budget');
            const budgetBox = form.querySelector('#ac-budget-fields');
            const statusSel = form.querySelector('#ac-status');
            const costInp = form.querySelector('#ac-cost');
            const realInp = form.querySelector('#ac-real');
            const mapUrlInp = form.querySelector('#ac-map-url');
            const testMapBtn = form.querySelector('#ac-test-map-btn');
            const routeStopsInp = form.querySelector('#ac-route-stops');
            const buildRouteBtn = form.querySelector('#ac-build-route-btn');
            const timePicker = this._bindTimePickerWidget(form, 'ac-tp');

            mapUrlInp.addEventListener('input', () => {
                const v = mapUrlInp.value.trim();
                testMapBtn.href = /^https?:\/\//i.test(v) ? v : 'https://www.google.com/maps';
            });

            buildRouteBtn.addEventListener('click', () => {
                const rawStops = routeStopsInp.value.trim();
                if (!rawStops) {
                    this._toast('Escribe al menos 2 paradas separadas por -> o ;', 'error');
                    return;
                }
                const dest = (trip.destination || '').trim();
                const stops = rawStops.split(/\s*(?:->|→|;|\|)\s*/).map(s => s.trim()).filter(Boolean);
                if (!stops.length) return;
                const enriched = stops.map(st => (dest && !st.toLowerCase().includes(dest.toLowerCase()) ? `${st}, ${dest}` : st));
                const builtUrl = enriched.length >= 2
                    ? `https://www.google.com/maps/dir/${enriched.map(s => encodeURIComponent(s)).join('/')}`
                    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(enriched[0])}`;
                mapUrlInp.value = builtUrl;
                testMapBtn.href = builtUrl;
                this._toast(`Ruta de ${enriched.length} punto(s) generada`);
            });

            linkChk.addEventListener('change', () => {
                budgetBox.style.display = linkChk.checked ? 'grid' : 'none';
            });

            statusSel.addEventListener('change', () => {
                if (statusSel.value === 'pagado') {
                    const c = parseFloat(costInp.value) || 0;
                    const r = parseFloat(realInp.value) || 0;
                    if (r === 0 && c > 0) realInp.value = c;
                }
            });

            const delBtn = form.querySelector('#ac-del');
            if (delBtn) {
                delBtn.addEventListener('click', () => {
                    trip.activities = (trip.activities || []).filter(a => a.id !== activityId);
                    this._removeActivityFromDailyBudget(trip, activityId);
                    this._syncTripToBridge(trip);
                    this._persist();
                    this.closeModal();
                    this._render_detail(true);
                    this._toast('Actividad eliminada');
                });
            }

            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const category = form.querySelector('#ac-cat').value;
                const title = form.querySelector('#ac-title').value.trim() || category;

                const linkToBudget = linkChk.checked;
                const cost = linkToBudget ? Math.max(parseFloat(costInp.value) || 0, 0) : 0;
                const status = statusSel.value;
                let real = linkToBudget ? Math.max(parseFloat(realInp.value) || 0, 0) : 0;
                if (linkToBudget && status === 'pagado' && real === 0 && cost > 0) real = cost;

                const payload = {
                    day: dayIso,
                    category,
                    title,
                    time: this._formatTimeRange(timePicker.getStart(), timePicker.getEnd()),
                    location: form.querySelector('#ac-location').value.trim(),
                    mapUrl: mapUrlInp.value.trim(),
                    cost,
                    payer: existing ? existing.payer : (this._getProfiles()[0] || 'Nena'),
                    notes: form.querySelector('#ac-notes').value.trim(),
                    paid: status === 'pagado'
                };

                if (!Array.isArray(trip.activities)) trip.activities = [];
                let savedAct;
                if (isEdit) {
                    Object.assign(existing, payload);
                    savedAct = existing;
                } else {
                    savedAct = { id: TripManager.uid('act'), ...payload };
                    trip.activities.push(savedAct);
                }

                this._syncActivityToDailyBudget(trip, savedAct, {
                    linkToBudget,
                    real,
                    status,
                    dueDate: form.querySelector('#ac-due').value || '',
                    notifyDaysBefore: parseInt(form.querySelector('#ac-notify').value, 10) || 0
                });

                this._syncTripToBridge(trip);
                this._persist();
                this.closeModal();
                this._render_detail(true);
                this._toast(isEdit ? 'Actividad actualizada' : 'Actividad añadida');
            });
        }

        /* --- Modales de Pagadores / Fuentes en Ahorro y Financiación --- */
        _openPayerSourceModal(trip, sourceId = null) {
            this._ensureDays(trip);
            const existing = sourceId ? (trip.fundingSources || []).find(s => s.id === sourceId) : null;
            const isEdit = !!existing;
            const icons = ['👩', '👨', '🏦', '🛒', '💳', '💶', '🎁', '✈️'];
            const profiles = this._getProfiles();

            this.openModal(
                isEdit ? '✏️ Editar pagador / fuente' : '➕ Nuevo pagador / fuente',
                TripManager.esc(trip.name),
                `<form id="tm-payer-source-form">
                    <div class="tm-form-grid">
                        <div class="tm-field"><label>Icono</label>
                            <select class="tm-input" id="ps-icon">${icons.map(ic => `<option value="${ic}" ${existing && existing.icon === ic ? 'selected' : ''}>${ic}</option>`).join('')}</select>
                        </div>
                        <div class="tm-field"><label>Presupuestado a aportar (€)</label>
                            <input class="tm-input" id="ps-budgeted" type="number" min="0" step="10" value="${existing ? (existing.budgeted || 0) : 0}">
                        </div>
                        <div class="tm-field full"><label>Nombre del pagador o cuenta *</label>
                            <input class="tm-input" id="ps-name" required value="${existing ? TripManager.esc(existing.name) : ''}" placeholder="Ej. ${TripManager.esc(profiles[0] || 'Nena')}, ${TripManager.esc(profiles[1] || 'Bombón')}, Ahorro Viajes...">
                            <div class="tm-time-chips">
                                ${profiles.map(p => `<button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-ps-suggest="${TripManager.esc(p)}">${TripManager.esc(p)}</button>`).join('')}
                                <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-ps-suggest="Fondo Ahorro Viajes">Fondo Ahorro Viajes</button>
                                <button type="button" class="tm-btn tm-btn-ghost tm-btn-xs" data-ps-suggest="Cuenta Común">Cuenta Común</button>
                            </div>
                        </div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:15px;">
                        ${isEdit ? '<button type="button" class="tm-btn tm-btn-ghost" id="ps-del" style="margin-right:auto;color:var(--tm-danger)">🗑️ Eliminar fuente</button>' : ''}
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">💾 Guardar</button>
                    </div>
                </form>`
            );

            const form = this.mount.querySelector('#tm-payer-source-form');
            const nameInp = form.querySelector('#ps-name');
            form.querySelectorAll('[data-ps-suggest]').forEach(btn => {
                btn.addEventListener('click', () => {
                    nameInp.value = btn.dataset.psSuggest;
                });
            });

            if (isEdit) {
                form.querySelector('#ps-del').addEventListener('click', () => {
                    trip.fundingSources = (trip.fundingSources || []).filter(s => s.id !== sourceId);
                    this._persist();
                    this.closeModal();
                    this._render_detail();
                    this._toast('Fuente eliminada');
                });
            }

            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const name = nameInp.value.trim();
                if (!name) return;
                const icon = form.querySelector('#ps-icon').value;
                const budgeted = Math.max(parseFloat(form.querySelector('#ps-budgeted').value) || 0, 0);

                if (isEdit) {
                    existing.name = name;
                    existing.icon = icon;
                    existing.budgeted = budgeted;
                } else {
                    const ns = { id: TripManager.uid('fs'), name, icon, budgeted, movements: [] };
                    trip.fundingSources.push(ns);
                    this.state.openPayers[ns.id] = true;
                }
                this._persist();
                this.closeModal();
                this._render_detail();
                this._toast(isEdit ? 'Pagador actualizado' : 'Pagador añadido');
            });
        }

        _openPayerMovementModal(trip, sourceId) {
            this._ensureDays(trip);
            const src = (trip.fundingSources || []).find(s => s.id === sourceId);
            if (!src) return;
            this.openModal(
                `💶 Añadir movimiento en ${TripManager.esc(src.name)}`,
                'Registra una aportación ya pagada o un pago previsto futuro',
                `<form id="tm-payer-mov-form">
                    <div class="tm-form-grid">
                        <div class="tm-field full"><label>Concepto *</label>
                            <input class="tm-input" id="pm-concept" required placeholder="Ej. Aportación inicial, Pago vuelos, Cuota prevista...">
                        </div>
                        <div class="tm-field"><label>Importe (€) *</label>
                            <input class="tm-input" id="pm-amount" type="number" min="0.01" step="0.01" required placeholder="0.00">
                        </div>
                        <div class="tm-field"><label>Fecha (real o prevista) *</label>
                            <input class="tm-input" id="pm-date" type="date" required value="${this.today}">
                        </div>
                        <div class="tm-field full"><label>Estado del movimiento</label>
                            <select class="tm-input" id="pm-paid">
                                <option value="true">✅ Ya pagado / aportado</option>
                                <option value="false">⏳ Pendiente previsto (a pagar en esa fecha)</option>
                            </select>
                        </div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:15px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">✔ Añadir movimiento</button>
                    </div>
                </form>`
            );

            this.mount.querySelector('#tm-payer-mov-form').addEventListener('submit', (e) => {
                e.preventDefault();
                const f = e.target;
                const concept = f.querySelector('#pm-concept').value.trim();
                const amount = Math.max(parseFloat(f.querySelector('#pm-amount').value) || 0, 0);
                const date = f.querySelector('#pm-date').value;
                const paid = f.querySelector('#pm-paid').value === 'true';
                if (!concept || !(amount > 0)) return;

                if (!Array.isArray(src.movements)) src.movements = [];
                src.movements.push({
                    id: TripManager.uid('pm'),
                    concept,
                    amount,
                    date,
                    paid
                });
                this.state.openPayers[src.id] = true;
                this._persist();
                this.closeModal();
                this._render_detail();
                this._toast(paid ? 'Pago registrado' : 'Previsión de pago añadida');
            });
        }

        /* --- Modal de Notas y Consejos en Planificación Diaria --- */
        _openPlanningNotesModal(trip) {
            this._ensureDays(trip);
            const renderTableRows = () => {
                const tips = trip.planningTips || [];
                if (!tips.length) {
                    return `<tr><td colspan="3" style="text-align:center;color:var(--tm-text-muted);padding:14px;">
                        Aún no has añadido consejos o recordatorios generales.
                    </td></tr>`;
                }
                return tips.map((t, idx) => `
                    <tr>
                        <td style="font-weight:700;white-space:nowrap;">${TripManager.esc(t.topic)}</td>
                        <td style="white-space:normal;">${TripManager.esc(t.detail)}</td>
                        <td style="text-align:right;white-space:nowrap;">
                            <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-tip-edit="${idx}" title="Editar">✏️</button>
                            <button type="button" class="tm-del" data-tip-del="${idx}" title="Eliminar">✕</button>
                        </td>
                    </tr>`).join('');
            };

            this.openModal(
                '📝 Notas y consejos del viaje',
                `${TripManager.esc(trip.name)} · Consejos generales fuera de los días`,
                `
                <div style="margin-bottom:16px;">
                    <h4 style="font-size:13px;margin:0 0 8px;">📌 Tabla de consejos, recomendaciones y cosas a tener en cuenta</h4>
                    <div class="tm-xscroll" style="border:1px solid var(--tm-border);border-radius:10px;margin-bottom:10px;">
                        <table class="tm-xtable" style="min-width:100%;">
                            <thead><tr><th>Tema / Categoría</th><th>Consejo o detalle</th><th style="width:76px"></th></tr></thead>
                            <tbody id="tm-tips-tbody">${renderTableRows()}</tbody>
                        </table>
                    </div>

                    <form id="tm-tip-add-form" style="display:grid;grid-template-columns:160px 1fr auto;gap:8px;align-items:center;">
                        <input type="hidden" id="tip-edit-idx" value="-1">
                        <input class="tm-input" id="tip-topic" placeholder="Ej. Transporte, Enchufes..." required>
                        <input class="tm-input" id="tip-detail" placeholder="Ej. Sacar tarjeta metro en aeropuerto..." required>
                        <button type="submit" class="tm-btn tm-btn-primary tm-btn-sm" id="tip-submit-btn">＋ Añadir</button>
                    </form>
                </div>

                <div style="border-top:1px dashed var(--tm-border);padding-top:14px;">
                    <label for="tm-free-notes" style="display:block;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--tm-text-secondary);margin-bottom:6px;">
                        🗒️ Notas libres y apuntes generales del viaje
                    </label>
                    <textarea class="tm-input" id="tm-free-notes" rows="4" placeholder="Escribe aquí cualquier idea, lista de equipaje o apunte general del viaje...">${TripManager.esc(trip.planningNotes || '')}</textarea>
                </div>

                <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">
                    <button type="button" class="tm-btn tm-btn-primary" id="tm-save-notes-close">💾 Guardar y cerrar</button>
                </div>
                `,
                true
            );

            const modalInner = this.mount.querySelector('#tm-modal-inner');
            const form = modalInner.querySelector('#tm-tip-add-form');
            const idxInput = modalInner.querySelector('#tip-edit-idx');
            const topicInput = modalInner.querySelector('#tip-topic');
            const detailInput = modalInner.querySelector('#tip-detail');
            const submitBtn = modalInner.querySelector('#tip-submit-btn');
            const tbody = modalInner.querySelector('#tm-tips-tbody');

            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const topic = topicInput.value.trim();
                const detail = detailInput.value.trim();
                if (!topic || !detail) return;
                const editIdx = parseInt(idxInput.value, 10);
                if (editIdx >= 0 && trip.planningTips[editIdx]) {
                    trip.planningTips[editIdx] = { topic, detail };
                } else {
                    trip.planningTips.push({ topic, detail });
                }
                idxInput.value = '-1';
                topicInput.value = '';
                detailInput.value = '';
                submitBtn.textContent = '＋ Añadir';
                tbody.innerHTML = renderTableRows();
                this._persist();
            });

            tbody.addEventListener('click', (e) => {
                const delBtn = e.target.closest('[data-tip-del]');
                if (delBtn) {
                    const idx = parseInt(delBtn.dataset.tipDel, 10);
                    trip.planningTips.splice(idx, 1);
                    tbody.innerHTML = renderTableRows();
                    this._persist();
                    return;
                }
                const editBtn = e.target.closest('[data-tip-edit]');
                if (editBtn) {
                    const idx = parseInt(editBtn.dataset.tipEdit, 10);
                    const item = trip.planningTips[idx];
                    if (item) {
                        idxInput.value = String(idx);
                        topicInput.value = item.topic;
                        detailInput.value = item.detail;
                        submitBtn.textContent = '✔ Actualizar';
                        topicInput.focus();
                    }
                }
            });

            modalInner.querySelector('#tm-save-notes-close').addEventListener('click', () => {
                trip.planningNotes = modalInner.querySelector('#tm-free-notes').value;
                this._persist();
                this.closeModal();
                this._render_detail();
                this._toast('Notas y consejos guardados');
            });
        }

        /* --- Modal para añadir documento en la pestaña Documentos --- */
        _openAddDocumentModal(trip) {
            const docCats = ['✈️ Billetes / Embarque', '🏨 Reservas / Alojamiento', '🛡️ Seguro médico', '🛂 Pasaporte / Visados', '🗺️ Mapas / Guías', '📄 Otros'];
            this.openModal(
                '📄 Añadir documento al viaje',
                TripManager.esc(trip.name),
                `
                <form id="tm-doc-form" autocomplete="off">
                    <div class="tm-form-grid">
                        <div class="tm-field full"><label for="doc-title">Nombre del documento *</label>
                            <input class="tm-input" id="doc-title" required placeholder="Ej. Tarjetas de embarque ida, Reserva Hotel..."></div>
                        <div class="tm-field"><label for="doc-cat">Tipo de documento</label>
                            <select class="tm-input" id="doc-cat">${docCats.map(c => `<option>${c}</option>`).join('')}</select></div>
                        <div class="tm-field"><label for="doc-file">Subir archivo (opcional, máx. 400 KB)</label>
                            <input class="tm-input" id="doc-file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx"></div>
                        <div class="tm-field full"><label for="doc-url">O enlace directo (Google Drive, Booking, PDF...)</label>
                            <input class="tm-input" id="doc-url" type="url" placeholder="https://drive.google.com/..."></div>
                        <div class="tm-field full"><label for="doc-notes">Notas / Localizador</label>
                            <input class="tm-input" id="doc-notes" placeholder="Ej. Localizador XYZ123 · Puerta B4"></div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">💾 Guardar documento</button>
                    </div>
                </form>`
            );

            this.mount.querySelector('#tm-doc-form').addEventListener('submit', (e) => {
                e.preventDefault();
                const f = e.target;
                const title = f.querySelector('#doc-title').value.trim();
                const category = f.querySelector('#doc-cat').value;
                const urlInput = f.querySelector('#doc-url').value.trim();
                const notes = f.querySelector('#doc-notes').value.trim();
                const fileInput = f.querySelector('#doc-file');
                const file = fileInput && fileInput.files && fileInput.files[0];

                if (!title) { this._toast('Escribe un nombre para el documento', 'error'); return; }

                const saveDoc = (finalUrl, fileName, isDataUrl) => {
                    this._ensureDays(trip);
                    trip.documents.push({
                        id: TripManager.uid('doc'),
                        title,
                        category,
                        url: finalUrl,
                        fileName: fileName || '',
                        isDataUrl: !!isDataUrl,
                        notes,
                        addedAt: this.today
                    });
                    this._persist();
                    this.closeModal();
                    this._render_detail();
                    this._toast('Documento guardado en el viaje');
                };

                if (file) {
                    if (file.size > 420 * 1024) {
                        this._toast('El archivo supera 400 KB; usa un enlace de Google Drive para archivos pesados.', 'error');
                        return;
                    }
                    const reader = new FileReader();
                    reader.onload = () => saveDoc(reader.result, file.name, true);
                    reader.readAsDataURL(file);
                } else {
                    saveDoc(urlInput, '', false);
                }
            });
        }

        /* =========================================================
           IMPORTADOR CON IA GENERATIVA REAL (Excel, Word, CSV, TXT)
           ========================================================= */
        _loadExternalScript(url, checkFn) {
            if (checkFn()) return Promise.resolve();
            return new Promise((resolve, reject) => {
                const existing = document.querySelector(`script[src="${url}"]`);
                if (existing) {
                    existing.addEventListener('load', () => resolve());
                    existing.addEventListener('error', () => reject(new Error('Error cargando librería')));
                    return;
                }
                const s = document.createElement('script');
                s.src = url;
                s.async = true;
                s.onload = () => resolve();
                s.onerror = () => reject(new Error('No se pudo cargar ' + url));
                document.head.appendChild(s);
            });
        }

        _extractCellHyperlink(cell) {
            if (!cell) return '';
            if (cell.l && (cell.l.Target || cell.l.location)) {
                return String(cell.l.Target || cell.l.location).trim();
            }
            if (cell.f) {
                const m = String(cell.f).match(/HYPERLINK\s*\(\s*"([^"]+)"/i);
                if (m && m[1]) return m[1].trim();
            }
            const rawVal = String(cell.w || cell.v || '');
            const urlMatch = rawVal.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
            return urlMatch ? urlMatch[0].trim() : '';
        }

        async _inspectExcelSheets(file) {
            await this._loadExternalScript(
                'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
                () => typeof window.XLSX !== 'undefined'
            );
            const buf = await file.arrayBuffer();
            const wb = window.XLSX.read(buf, { type: 'array', bookSheets: true });
            return Array.isArray(wb.SheetNames) ? wb.SheetNames : [];
        }

        async _extractRawFromFile(file, selectedSheets = null) {
            const name = (file.name || '').toLowerCase();
            if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.ods') || name.endsWith('.csv')) {
                await this._loadExternalScript(
                    'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
                    () => typeof window.XLSX !== 'undefined'
                );
                const buf = await file.arrayBuffer();
                const wb = window.XLSX.read(buf, { type: 'array', cellDates: true, cellFormula: true, cellHTML: true });
                const sheetTexts = [];
                const targetSheets = Array.isArray(selectedSheets) && selectedSheets.length
                    ? wb.SheetNames.filter(sn => selectedSheets.includes(sn))
                    : wb.SheetNames;

                targetSheets.forEach(sheetName => {
                    const ws = wb.Sheets[sheetName];
                    if (!ws || !ws['!ref']) return;
                    const range = window.XLSX.utils.decode_range(ws['!ref']);
                    const rowLines = [];

                    for (let r = range.s.r; r <= range.e.r; r++) {
                        const cellTokens = [];
                        for (let c = range.s.c; c <= range.e.c; c++) {
                            const addr = window.XLSX.utils.encode_cell({ r, c });
                            const cell = ws[addr];
                            if (!cell) continue;
                            const display = cell.w !== undefined
                                ? String(cell.w).trim()
                                : (cell.v !== undefined ? String(cell.v).trim() : '');
                            const link = this._extractCellHyperlink(cell);
                            if (!display && !link) continue;
                            const cleanDisplay = (display || 'Enlace').replace(/\s+/g, ' ');
                            cellTokens.push(link ? `${cleanDisplay}[ENLACE:${link}]` : cleanDisplay);
                        }
                        if (cellTokens.length) {
                            rowLines.push(`F${r + 1}: ${cellTokens.join(' | ')}`);
                        }
                    }

                    if (rowLines.length) {
                        sheetTexts.push(`=== HOJA:${sheetName} ===\n${rowLines.join('\n')}`);
                    }
                });

                return { kind: 'excel', text: sheetTexts.join('\n\n') };
            }

            if (name.endsWith('.docx')) {
                await this._loadExternalScript(
                    'https://unpkg.com/mammoth@1.8.0/mammoth.browser.min.js',
                    () => typeof window.mammoth !== 'undefined'
                );
                const buf = await file.arrayBuffer();
                const res = await window.mammoth.convertToHtml({ arrayBuffer: buf });
                const doc = new DOMParser().parseFromString(res.value || '', 'text/html');
                doc.querySelectorAll('a[href]').forEach(a => {
                    const href = a.getAttribute('href') || '';
                    if (/^https?:\/\//i.test(href)) {
                        a.textContent = `${a.textContent.trim()} [ENLACE: ${href}]`;
                    }
                });
                const lines = [];
                doc.body.querySelectorAll('h1,h2,h3,h4,p,li,tr').forEach(el => {
                    if (el.tagName === 'TR') {
                        const cells = [...el.querySelectorAll('th,td')].map(td => td.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
                        if (cells.length) lines.push(cells.join(' | '));
                    } else if (!el.closest('tr')) {
                        const txt = el.textContent.replace(/\s+/g, ' ').trim();
                        if (txt) lines.push(txt);
                    }
                });
                return { kind: 'word', text: lines.join('\n') };
            }

            const txt = await file.text();
            return { kind: 'text', text: txt || '' };
        }

        _loadAiSettings() {
            try {
                return JSON.parse(localStorage.getItem('tm_ai_config_v1') || '{}') || {};
            } catch (e) {
                return {};
            }
        }

        _saveAiSettings(cfg) {
            try {
                localStorage.setItem('tm_ai_config_v1', JSON.stringify(cfg || {}));
            } catch (e) {}
        }

        _extractJsonPayloadFromAiText(rawText) {
            const cleaned = String(rawText || '')
                .replace(new RegExp('\x60{3}(?:json)?\\s*', 'gi'), '')
                .trim();
            const objMatch = cleaned.match(/\{[\s\S]*\}/);
            if (objMatch) {
                const parsed = JSON.parse(objMatch[0]);
                if (Array.isArray(parsed.items)) return parsed.items;
                if (Array.isArray(parsed)) return parsed;
            }
            const arrMatch = cleaned.match(/\[[\s\S]*\]/);
            if (arrMatch) {
                const parsedArr = JSON.parse(arrMatch[0]);
                if (Array.isArray(parsedArr)) return parsedArr;
            }
            throw new Error('La IA no devolvió un JSON estructurado válido.');
        }

        _compressUrlsForAi(text) {
            const urlMap = {};
            let counter = 0;
            const compressed = String(text || '').replace(/https?:\/\/[^\s\]\)>"'|}]+/gi, (match) => {
                counter += 1;
                const token = `L${counter}`;
                urlMap[token] = match;
                return `[${token}]`;
            });
            return { compressed, urlMap };
        }

        _restoreUrlsFromAi(rawUrl, urlMap) {
            const val = String(rawUrl || '').trim();
            if (!val) return '';
            const tokenMatch = val.match(/^\[?(L\d+)\]?$/i);
            if (tokenMatch) {
                const key = tokenMatch[1].toUpperCase();
                return urlMap[key] || '';
            }
            return val.replace(/\[(L\d+)\]/gi, (_, k) => urlMap[k.toUpperCase()] || '');
        }

        _splitTextIntoSafeChunks(text, maxChars = 2200) {
            const clean = String(text || '').trim();
            if (!clean) return [];
            if (clean.length <= maxChars) return [clean];

            const lines = clean.split('\n');
            const chunks = [];
            let currentLines = [];
            let currentLen = 0;
            let activeSheetHeader = '';
            let activeFirstRow = '';

            for (const line of lines) {
                if (line.startsWith('=== HOJA:')) {
                    activeSheetHeader = line;
                    activeFirstRow = '';
                } else if (activeSheetHeader && !activeFirstRow && /^F1:/i.test(line)) {
                    activeFirstRow = line;
                }

                const lineLen = line.length + 1;
                if (currentLen + lineLen > maxChars && currentLines.length > 0) {
                    chunks.push(currentLines.join('\n'));
                    currentLines = [];
                    currentLen = 0;
                    if (activeSheetHeader && !line.startsWith('=== HOJA:')) {
                        currentLines.push(activeSheetHeader);
                        currentLen += activeSheetHeader.length + 1;
                        if (activeFirstRow && !/^F1:/i.test(line)) {
                            currentLines.push(activeFirstRow);
                            currentLen += activeFirstRow.length + 1;
                        }
                    }
                }
                currentLines.push(line);
                currentLen += lineLen;
            }

            if (currentLines.length > 0) {
                chunks.push(currentLines.join('\n'));
            }
            return chunks;
        }

        async _callSingleAiPrompt(systemPrompt, userPrompt, provider, apiKey) {
            if (provider === 'gemini' && apiKey) {
                const geminiModels = ['gemini-2.5-flash', 'gemini-2.0-flash'];
                let lastErr = null;
                for (const model of geminiModels) {
                    const resp = await fetch(
                        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
                        {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
                                generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
                            })
                        }
                    );
                    if (resp.ok) {
                        const data = await resp.json();
                        const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                        if (txt.trim()) return { text: txt, label: `Google Gemini (${model})` };
                    } else {
                        const errTxt = await resp.text();
                        lastErr = new Error(`Error Gemini (${resp.status}): ${errTxt.slice(0, 140)}`);
                        if (resp.status !== 404) break;
                    }
                }
                throw lastErr || new Error('No se pudo conectar con Google Gemini.');
            }

            if (provider === 'groq' && apiKey) {
                const groqModels = [
                    'meta-llama/llama-4-scout-17b-16e-instruct',
                    'llama-3.3-70b-versatile',
                    'llama-3.1-8b-instant',
                    'openai/gpt-oss-20b'
                ];
                let lastErr = null;
                for (const model of groqModels) {
                    const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${apiKey}`
                        },
                        body: JSON.stringify({
                            model,
                            temperature: 0.1,
                            max_tokens: 2800,
                            response_format: { type: 'json_object' },
                            messages: [
                                { role: 'system', content: systemPrompt },
                                { role: 'user', content: userPrompt }
                            ]
                        })
                    });
                    if (resp.ok) {
                        const data = await resp.json();
                        const txt = data?.choices?.[0]?.message?.content || '';
                        if (txt.trim()) return { text: txt, label: `Groq (${model})` };
                    } else {
                        const errTxt = await resp.text();
                        lastErr = new Error(`Error Groq (${resp.status}): ${errTxt.slice(0, 140)}`);
                        if (resp.status === 401 || resp.status === 403) throw lastErr;
                        if (resp.status === 429) {
                            await new Promise(r => setTimeout(r, 1200));
                        }
                    }
                }
                try {
                    const fallback = await this._callSingleAiPrompt(systemPrompt, userPrompt, 'free', '');
                    return { text: fallback.text, label: `${fallback.label} (respaldo Groq)` };
                } catch (_) {
                    throw lastErr || new Error('No se pudo conectar con Groq.');
                }
            }

            const pollModels = ['openai', 'mistral', 'qwen-coder'];
            let lastErr = null;
            for (const modelName of pollModels) {
                try {
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), 28000);
                    const resp = await fetch('https://text.pollinations.ai/openai', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        signal: controller.signal,
                        body: JSON.stringify({
                            model: modelName,
                            temperature: 0.1,
                            messages: [
                                { role: 'system', content: systemPrompt },
                                { role: 'user', content: userPrompt }
                            ]
                        })
                    });
                    clearTimeout(timer);
                    if (!resp.ok) {
                        lastErr = new Error(`Servidor IA gratuito (${modelName}) devolvió HTTP ${resp.status}`);
                        if (resp.status === 413) throw lastErr;
                        continue;
                    }
                    const data = await resp.json();
                    const content = data?.choices?.[0]?.message?.content || '';
                    if (content && content.trim()) {
                        return { text: content, label: `IA Gratuita (${modelName})` };
                    }
                } catch (err) {
                    lastErr = err;
                    if (String(err.message || '').includes('413')) throw err;
                }
            }
            throw lastErr || new Error('No se pudo obtener respuesta del servidor de IA gratuito.');
        }

        async _analyzeTravelContentWithAI(extracted, trip, aiSettings = {}) {
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
                throw new Error('Sin conexión a internet. Se requiere conexión para usar la IA generativa.');
            }

            const days = trip.days || [];
            const validDates = new Set(days.map(d => d.date));
            const daysList = days.map((d, i) => `D${i + 1}=${d.date}(${TripManager.dayShort(d.date)})`).join(', ');
            const validCats = [...new Set((trip.categories || []).map(c => c.name).concat(Object.keys(CATEGORY_META)))];

            let provider = (aiSettings.provider || 'free').trim();
            const apiKey = (aiSettings.apiKey || '').trim();
            if (apiKey.startsWith('AIza')) provider = 'gemini';
            else if (apiKey.startsWith('gsk_')) provider = 'groq';

            const { compressed, urlMap } = this._compressUrlsForAi(extracted.text || '');
            const maxChunkSize = provider === 'free' ? 2100 : (provider === 'groq' ? 4200 : 12000);
            const chunks = this._splitTextIntoSafeChunks(compressed, maxChunkSize);

            const systemPrompt = 'Extraes itinerarios y presupuestos de viajes. Responde SOLO con JSON válido sin markdown.';
            const buildPromptForChunk = (chunkText) => `Viaje: "${trip.name}" (${trip.destination}).
Días válidos: ${daysList}.
Categorías: ${validCats.join(', ')}.
Reglas:
1. En Excel por columnas, asigna cada columna al día de su cabecera F1 en orden cronológico.
2. Si hay tablas "Concepto | Presupuesto | Real", asigna budgeted y real al día correspondiente sin duplicar planes.
3. Si aparece [ENLACE:[L1]] o [L1], pon exactamente "[L1]" en mapUrl.
4. Devuelve JSON: {"items":[{"dayIso":"YYYY-MM-DD","time":"—","category":"Actividades","title":"","location":"","mapUrl":"","budgeted":0,"real":0,"status":"no_reservado","notes":""}]}

TEXTO:
${chunkText}`;

            let providerLabel = '';
            const allRawItems = [];

            for (let ci = 0; ci < chunks.length; ci++) {
                const chunk = chunks[ci];
                if (ci > 0 && provider === 'groq') {
                    await new Promise(r => setTimeout(r, 950));
                }
                try {
                    const res = await this._callSingleAiPrompt(systemPrompt, buildPromptForChunk(chunk), provider, apiKey);
                    providerLabel = res.label;
                    const parsed = this._extractJsonPayloadFromAiText(res.text);
                    allRawItems.push(...parsed);
                } catch (err) {
                    if (String(err.message || '').includes('413') && chunk.length > 900) {
                        const subChunks = this._splitTextIntoSafeChunks(chunk, Math.floor(chunk.length / 2));
                        for (const sub of subChunks) {
                            const subRes = await this._callSingleAiPrompt(systemPrompt, buildPromptForChunk(sub), provider, apiKey);
                            providerLabel = subRes.label;
                            allRawItems.push(...this._extractJsonPayloadFromAiText(subRes.text));
                        }
                    } else {
                        throw err;
                    }
                }
            }

            if (!allRawItems.length) {
                throw new Error('La IA analizó el documento pero no encontró actividades o gastos válidos.');
            }

            const dedupMap = new Map();
            allRawItems.forEach(it => {
                let dayIso = String(it.dayIso || '').trim();
                if (!validDates.has(dayIso)) {
                    const dayNum = String(dayIso).match(/(\d{1,2})/);
                    if (dayNum && days[parseInt(dayNum[1], 10) - 1]) {
                        dayIso = days[parseInt(dayNum[1], 10) - 1].date;
                    } else {
                        dayIso = days[0] ? days[0].date : trip.startDate;
                    }
                }
                const title = String(it.title || 'Actividad').trim();
                const bud = Math.max(Number(it.budgeted) || 0, 0);
                const rl = Math.max(Number(it.real) || 0, 0);
                const restoredUrl = this._restoreUrlsFromAi(it.mapUrl, urlMap);
                const st = ['no_reservado', 'reservado', 'pagado'].includes(it.status)
                    ? it.status
                    : (rl > 0 && rl >= bud && bud > 0 ? 'pagado' : 'no_reservado');

                const dedupKey = `${dayIso}|${title.toLowerCase()}`;
                if (dedupMap.has(dedupKey)) {
                    const prev = dedupMap.get(dedupKey);
                    if (!prev.mapUrl && restoredUrl) prev.mapUrl = restoredUrl;
                    if (!prev.location && it.location) prev.location = String(it.location).trim();
                    if (prev.time === '—' && it.time && it.time !== '—') prev.time = String(it.time).trim();
                    if (bud > prev.budgeted) prev.budgeted = bud;
                    if (rl > prev.real) prev.real = rl;
                    if (prev.real > 0 && prev.real >= prev.budgeted && prev.budgeted > 0) prev.status = 'pagado';
                    return;
                }

                dedupMap.set(dedupKey, {
                    selected: true,
                    dayIso,
                    time: String(it.time || '—').trim() || '—',
                    category: validCats.includes(it.category) ? it.category : (it.category || 'Actividades'),
                    title,
                    location: String(it.location || '').trim(),
                    mapUrl: restoredUrl,
                    budgeted: bud,
                    real: rl,
                    status: st,
                    notes: String(it.notes || '').trim(),
                    includePlan: true,
                    includeBudget: bud > 0 || rl > 0
                });
            });

            return { source: providerLabel, items: [...dedupMap.values()] };
        }

        _openAiImportModal(trip) {
            this._ensureDays(trip);
            let extractedItems = [];
            const savedAiCfg = this._loadAiSettings();

            this.openModal(
                '🤖 Importar itinerario, enlaces Maps y presupuesto con IA',
                `Sube tu Excel (.xlsx, .csv), Word (.docx) o pega el texto para «${TripManager.esc(trip.name)}»`,
                `
                <div style="display:flex;flex-direction:column;gap:12px;">
                    <label class="tm-ai-dropzone" id="ai-dropzone" for="ai-file-input">
                        <div style="font-size:28px;margin-bottom:4px;">📂✨</div>
                        <strong style="display:block;font-size:13.5px;color:var(--tm-primary);">
                            Haz clic para seleccionar tu Excel o Word (o arrástralo aquí)
                        </strong>
                        <span id="ai-file-label" style="font-size:12px;color:var(--tm-text-secondary);">
                            Extrae columnas por día, presupuestos y enlaces de Google Maps incrustados en las celdas (.xlsx, .xls, .csv, .docx, .txt)
                        </span>
                        <input type="file" id="ai-file-input" accept=".xlsx,.xls,.csv,.ods,.docx,.txt,.md,.json" style="display:none;">
                    </label>

                    <div id="ai-sheets-box" style="display:none;background:rgba(37,99,235,.06);border:1px solid rgba(37,99,235,.22);border-radius:10px;padding:10px 12px;"></div>

                    <div class="tm-field">
                        <label for="ai-paste-text">O pega directamente el texto / tabla de tu itinerario (opcional)</label>
                        <textarea class="tm-input" id="ai-paste-text" rows="3"
                                  placeholder="Pega aquí tu plan, horarios, importes o enlaces de Google Maps..."></textarea>
                    </div>

                    <details class="tm-ai-config-box" ${savedAiCfg.apiKey ? 'open' : ''}>
                        <summary>⚙️ Motor de IA generativa (${savedAiCfg.provider === 'gemini' && savedAiCfg.apiKey ? 'Google Gemini conectado' : savedAiCfg.provider === 'groq' && savedAiCfg.apiKey ? 'Groq conectado' : 'IA Gratuita integrada · Opcional clave API'})</summary>
                        <div class="tm-form-grid" style="margin-top:9px;">
                            <div class="tm-field">
                                <label for="ai-provider">Proveedor IA</label>
                                <select class="tm-input" id="ai-provider">
                                    <option value="free" ${(!savedAiCfg.provider || savedAiCfg.provider === 'free') ? 'selected' : ''}>✨ IA Gratuita sin clave (Pollinations)</option>
                                    <option value="gemini" ${savedAiCfg.provider === 'gemini' ? 'selected' : ''}>🔷 Google Gemini 2.5 Flash (Clave gratuita AI Studio)</option>
                                    <option value="groq" ${savedAiCfg.provider === 'groq' ? 'selected' : ''}>⚡ Groq Llama / GPT-OSS (Clave gratuita Groq)</option>
                                </select>
                            </div>
                            <div class="tm-field">
                                <label for="ai-apikey">Clave API (solo si eliges Gemini o Groq)</label>
                                <input class="tm-input" id="ai-apikey" type="password" value="${TripManager.esc(savedAiCfg.apiKey || '')}" placeholder="AIza... o gsk_...">
                            </div>
                        </div>
                    </details>

                    <div style="display:flex;justify-content:flex-end;align-items:center;gap:10px;flex-wrap:wrap;">
                        <button type="button" class="tm-btn tm-btn-ai" id="ai-analyze-btn">
                            🤖 Analizar documento con IA
                        </button>
                    </div>

                    <div id="ai-status-msg" style="font-size:12.5px;color:var(--tm-text-secondary);"></div>

                    <div id="ai-preview-container" style="display:none;">
                        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                            <strong style="font-size:13px;" id="ai-preview-count"></strong>
                            <select class="tm-select tm-select-sm" id="ai-import-mode">
                                <option value="append">➕ Añadir a lo existente en el viaje</option>
                                <option value="replace">🔄 Reemplazar planificación y presupuesto diario actual</option>
                            </select>
                        </div>

                        <div class="tm-ai-preview-wrap">
                            <table class="tm-ai-table">
                                <thead>
                                    <tr>
                                        <th style="width:28px;">✔</th>
                                        <th>Día</th>
                                        <th>Horario</th>
                                        <th>Categoría</th>
                                        <th>Plan / Concepto</th>
                                        <th>Lugar</th>
                                        <th>🗺️ Enlace Google Maps</th>
                                        <th style="width:74px;">Presup. €</th>
                                        <th style="width:70px;">Real €</th>
                                        <th title="Incluir en Itinerario">🎯</th>
                                        <th title="Incluir Presupuesto">💰</th>
                                    </tr>
                                </thead>
                                <tbody id="ai-preview-tbody"></tbody>
                            </table>
                        </div>

                        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                            <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                            <button type="button" class="tm-btn tm-btn-primary" id="ai-apply-btn">
                                ✅ Completar Planificación y Presupuesto
                            </button>
                        </div>
                    </div>
                </div>
                `,
                'xl'
            );

            const inner = this.mount.querySelector('#tm-modal-inner');
            const dropzone = inner.querySelector('#ai-dropzone');
            const fileInput = inner.querySelector('#ai-file-input');
            const fileLabel = inner.querySelector('#ai-file-label');
            const sheetsBox = inner.querySelector('#ai-sheets-box');
            const pasteArea = inner.querySelector('#ai-paste-text');
            const providerSel = inner.querySelector('#ai-provider');
            const apiKeyInp = inner.querySelector('#ai-apikey');
            const analyzeBtn = inner.querySelector('#ai-analyze-btn');
            const statusMsg = inner.querySelector('#ai-status-msg');
            const previewContainer = inner.querySelector('#ai-preview-container');
            const previewCount = inner.querySelector('#ai-preview-count');
            const tbody = inner.querySelector('#ai-preview-tbody');
            const applyBtn = inner.querySelector('#ai-apply-btn');

            let selectedFile = null;
            const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

            const setFile = async (f) => {
                selectedFile = f;
                sheetsBox.style.display = 'none';
                sheetsBox.innerHTML = '';
                if (!f) return;

                fileLabel.innerHTML = `📎 Archivo listo: <strong>${TripManager.esc(f.name)}</strong> (${Math.max(1, Math.round(f.size / 1024))} KB)`;
                const lower = f.name.toLowerCase();
                if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.ods')) {
                    try {
                        const sheets = await this._inspectExcelSheets(f);
                        if (sheets.length > 1) {
                            const tripTokens = [normTxt(trip.name), normTxt(trip.destination)].filter(Boolean);
                            const matched = sheets.filter(sn => {
                                const nsn = normTxt(sn);
                                return tripTokens.some(tk => tk.includes(nsn) || nsn.includes(tk));
                            });
                            const autoSelected = new Set(matched.length ? matched : [sheets[0]]);

                            sheetsBox.innerHTML = `
                                <div style="font-size:12px;font-weight:700;color:var(--tm-primary);margin-bottom:6px;">
                                    📑 Excel con ${sheets.length} hojas detectadas · Selecciona las hojas a analizar con IA:
                                </div>
                                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                                    ${sheets.map(sn => `
                                        <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;background:var(--tm-bg-card);border:1px solid var(--tm-border);padding:4px 9px;border-radius:999px;cursor:pointer;">
                                            <input type="checkbox" class="ai-sheet-chk" value="${TripManager.esc(sn)}" ${autoSelected.has(sn) ? 'checked' : ''}>
                                            <span>${TripManager.esc(sn)}</span>
                                        </label>
                                    `).join('')}
                                </div>`;
                            sheetsBox.style.display = 'block';
                        }
                    } catch (_) {}
                }
            };

            fileInput.addEventListener('change', () => {
                if (fileInput.files && fileInput.files[0]) setFile(fileInput.files[0]);
            });
            dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
            dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
            dropzone.addEventListener('drop', (e) => {
                e.preventDefault();
                dropzone.classList.remove('dragover');
                if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
                    setFile(e.dataTransfer.files[0]);
                }
            });

            const catNames = [...new Set((trip.categories || []).map(c => c.name).concat(Object.keys(CATEGORY_META)))];
            const daysOptsHTML = (selDate) => (trip.days || []).map((d, idx) =>
                `<option value="${d.date}" ${d.date === selDate ? 'selected' : ''}>Día ${idx + 1} (${TripManager.dayShort(d.date)})</option>`
            ).join('');
            const catOptsHTML = (selCat) => catNames.map(c =>
                `<option value="${TripManager.esc(c)}" ${c === selCat ? 'selected' : ''}>${TripManager.esc(c)}</option>`
            ).join('');

            const renderPreviewRows = () => {
                previewCount.textContent = `✨ ${extractedItems.length} elemento(s) extraídos por la IA (puedes revisar o editar cualquier campo):`;
                tbody.innerHTML = extractedItems.map((it, idx) => `
                    <tr data-ai-row="${idx}">
                        <td><input type="checkbox" data-ai-field="selected" ${it.selected ? 'checked' : ''}></td>
                        <td><select class="tm-input tm-input-xs" style="text-align:left;min-width:105px;" data-ai-field="dayIso">${daysOptsHTML(it.dayIso)}</select></td>
                        <td><input class="tm-input tm-input-xs" style="text-align:left;width:82px;" data-ai-field="time" value="${TripManager.esc(it.time)}"></td>
                        <td><select class="tm-input tm-input-xs" style="text-align:left;min-width:100px;" data-ai-field="category">${catOptsHTML(it.category)}</select></td>
                        <td><input class="tm-input tm-input-xs" style="text-align:left;min-width:140px;" data-ai-field="title" value="${TripManager.esc(it.title)}"></td>
                        <td><input class="tm-input tm-input-xs" style="text-align:left;min-width:105px;" data-ai-field="location" value="${TripManager.esc(it.location)}" placeholder="Lugar"></td>
                        <td>
                            <div style="display:flex;align-items:center;gap:4px;min-width:145px;">
                                <input class="tm-input tm-input-xs" style="text-align:left;" data-ai-field="mapUrl" value="${TripManager.esc(it.mapUrl)}" placeholder="https://maps...">
                                ${it.mapUrl ? `<a href="${TripManager.esc(it.mapUrl)}" target="_blank" rel="noopener noreferrer" title="Probar enlace Google Maps" style="text-decoration:none;font-size:13px;">🔗</a>` : ''}
                            </div>
                        </td>
                        <td><input class="tm-input tm-input-xs" type="number" min="0" step="0.01" data-ai-field="budgeted" value="${it.budgeted}"></td>
                        <td><input class="tm-input tm-input-xs" type="number" min="0" step="0.01" data-ai-field="real" value="${it.real}"></td>
                        <td style="text-align:center;"><input type="checkbox" data-ai-field="includePlan" ${it.includePlan ? 'checked' : ''}></td>
                        <td style="text-align:center;"><input type="checkbox" data-ai-field="includeBudget" ${it.includeBudget ? 'checked' : ''}></td>
                    </tr>
                `).join('');
            };

            const syncRowFromEvent = (e) => {
                const tr = e.target.closest('tr[data-ai-row]');
                if (!tr) return;
                const idx = +tr.dataset.aiRow;
                const field = e.target.dataset.aiField;
                if (!extractedItems[idx] || !field) return;
                if (e.target.type === 'checkbox') extractedItems[idx][field] = e.target.checked;
                else if (e.target.type === 'number') extractedItems[idx][field] = Math.max(parseFloat(e.target.value) || 0, 0);
                else extractedItems[idx][field] = e.target.value;
            };
            tbody.addEventListener('change', syncRowFromEvent);
            tbody.addEventListener('input', syncRowFromEvent);

            analyzeBtn.addEventListener('click', async () => {
                const pasted = pasteArea.value.trim();
                if (!selectedFile && !pasted) {
                    this._toast('Sube un archivo Excel/Word o pega el texto del itinerario', 'error');
                    return;
                }

                const aiCfg = {
                    provider: providerSel.value,
                    apiKey: apiKeyInp.value.trim()
                };
                this._saveAiSettings(aiCfg);

                analyzeBtn.disabled = true;
                analyzeBtn.textContent = '⏳ Analizando con IA...';
                statusMsg.innerHTML = '🧠 Extrayendo celdas, hipervínculos de Google Maps y tablas con IA generativa...';

                try {
                    let extracted = { kind: 'text', text: pasted };
                    if (selectedFile) {
                        const checkedSheets = [...inner.querySelectorAll('.ai-sheet-chk:checked')].map(c => c.value);
                        extracted = await this._extractRawFromFile(selectedFile, checkedSheets.length ? checkedSheets : null);
                        if (pasted) extracted.text = (extracted.text ? extracted.text + '\n\n' : '') + pasted;
                    }

                    const res = await this._analyzeTravelContentWithAI(extracted, trip, aiCfg);
                    extractedItems = res.items || [];

                    const linksFound = extractedItems.filter(x => /^https?:\/\//i.test(x.mapUrl)).length;
                    statusMsg.innerHTML = `<span style="color:var(--tm-success);font-weight:700;">✅ Análisis completado con ${TripManager.esc(res.source)} · ${linksFound} enlace(s) de Google Maps detectados</span>`;
                    renderPreviewRows();
                    previewContainer.style.display = 'block';
                } catch (err) {
                    statusMsg.innerHTML = `<span style="color:var(--tm-danger);font-weight:700;">❌ ${TripManager.esc(err.message || 'Error al analizar con la IA')}</span>`;
                    previewContainer.style.display = 'none';
                } finally {
                    analyzeBtn.disabled = false;
                    analyzeBtn.textContent = '🤖 Analizar documento con IA';
                }
            });

            applyBtn.addEventListener('click', () => {
                try {
                    tbody.querySelectorAll('tr[data-ai-row]').forEach(tr => {
                        const idx = +tr.dataset.aiRow;
                        const item = extractedItems[idx];
                        if (!item) return;
                        tr.querySelectorAll('[data-ai-field]').forEach(el => {
                            const field = el.dataset.aiField;
                            if (el.type === 'checkbox') item[field] = el.checked;
                            else if (el.type === 'number') item[field] = Math.max(parseFloat(el.value) || 0, 0);
                            else item[field] = el.value;
                        });
                    });

                    const chosen = extractedItems.filter(it => it.selected && (it.includePlan || it.includeBudget));
                    if (!chosen.length) {
                        this._toast('Selecciona al menos un elemento para importar', 'error');
                        return;
                    }

                    const liveTrip = this.trips.find(t => t.id === trip.id) || trip;
                    this._ensureDays(liveTrip);
                    if (!Array.isArray(liveTrip.activities)) liveTrip.activities = [];

                    const mode = inner.querySelector('#ai-import-mode').value;
                    if (mode === 'replace') {
                        liveTrip.activities = [];
                        (liveTrip.days || []).forEach(d => { d.items = []; d.manualOrder = false; });
                    }

                    let addedPlanCount = 0;
                    let addedBudgetCount = 0;

                    chosen.forEach(it => {
                        const dayObj = (liveTrip.days || []).find(d => d.date === it.dayIso) || liveTrip.days[0];
                        if (!dayObj) return;
                        if (!Array.isArray(dayObj.items)) dayObj.items = [];

                        let actId = null;
                        if (it.includePlan) {
                            actId = TripManager.uid('act');
                            liveTrip.activities.push({
                                id: actId,
                                day: dayObj.date,
                                category: it.category || 'Actividades',
                                title: it.title || it.category,
                                time: it.time || '—',
                                location: it.location || '',
                                mapUrl: (it.mapUrl || '').trim(),
                                cost: it.includeBudget ? (Number(it.budgeted) || 0) : 0,
                                payer: this._getProfiles()[0] || 'Nena',
                                notes: it.notes || '',
                                paid: it.status === 'pagado'
                            });
                            addedPlanCount++;
                        }

                        if (it.includeBudget) {
                            const bud = Math.max(Number(it.budgeted) || 0, 0);
                            const rl = Math.max(Number(it.real) || 0, 0);
                            const st = it.status || (rl > 0 && rl >= bud && bud > 0 ? 'pagado' : 'no_reservado');
                            dayObj.items.push({
                                id: TripManager.uid('di'),
                                activityId: actId,
                                category: it.category || 'Actividades',
                                description: it.title || it.category,
                                time: it.includePlan ? (it.time || '—') : '—',
                                budgeted: bud,
                                real: rl,
                                status: st,
                                dueDate: '',
                                notifyDaysBefore: 0,
                                notes: it.notes || ''
                            });
                            addedBudgetCount++;
                        }
                    });

                    (liveTrip.days || []).forEach(d => this._sortDayItemsLikePlanning(liveTrip, d));
                    this._persist();
                    this._syncTripToBridge(liveTrip);
                    this.closeModal();

                    this.state.detailTab = 'diario';
                    this._render_detail();
                    this._toast(`🤖 IA completada: ${addedPlanCount} planes y ${addedBudgetCount} partidas de presupuesto`);
                } catch (err) {
                    console.error('[TripManager] Error al introducir datos de IA:', err);
                    this._toast('No se pudieron guardar los datos importados: ' + (err.message || 'error inesperado'), 'error');
                }
            });
        }

        /* --- Modales de Categorías y Reservas Fijas --- */
        findItem(tripId, itemId) {
            const trip = this.trips.find(t => t.id === tripId);
            if (!trip) return null;
            for (const cat of (trip.categories || [])) {
                const item = cat.items.find(i => i.id === itemId);
                if (item) return { trip, cat, item };
            }
            return null;
        }

        _openAddCatItemModal(trip, catId) {
            const cat = (trip.categories || []).find(c => c.id === catId);
            if (!cat) return;
            this.openModal(
                `${cat.icon} Nuevo concepto en ${TripManager.esc(cat.name)}`,
                TripManager.esc(trip.name),
                `<form id="tm-add-cat-item-form" autocomplete="off">
                    <div class="tm-form-grid">
                        <div class="tm-field full"><label for="ci-subcat">Concepto / Reserva *</label>
                            <input class="tm-input" id="ci-subcat" required placeholder="Ej. Vuelos ida y vuelta, Hotel 4 noches, Seguro..."></div>
                        <div class="tm-field"><label for="ci-provider">Proveedor / Compañía</label>
                            <input class="tm-input" id="ci-provider" placeholder="Ej. Iberia, Booking, IATI..."></div>
                        <div class="tm-field"><label for="ci-city">Ciudad / Lugar</label>
                            <input class="tm-input" id="ci-city" placeholder="Ej. Roma"></div>
                        <div class="tm-field"><label for="ci-total">Importe total (€) *</label>
                            <input class="tm-input" id="ci-total" type="number" min="0" step="0.01" required placeholder="0.00"></div>
                        <div class="tm-field"><label for="ci-due">Fecha límite de pago (opcional)</label>
                            <input class="tm-input" id="ci-due" type="date" value="${trip.startDate || ''}"></div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">✔ Añadir concepto</button>
                    </div>
                </form>`
            );
            this.mount.querySelector('#tm-add-cat-item-form')
                .addEventListener('submit', (e) => {
                    e.preventDefault();
                    const f = e.target;
                    const subcategory = f.elements['ci-subcat'].value.trim();
                    const provider = f.elements['ci-provider'].value.trim() || 'Sin proveedor';
                    const city = f.elements['ci-city'].value.trim() || trip.destination || '';
                    const total = Math.max(parseFloat(f.elements['ci-total'].value) || 0, 0);
                    const dueDate = f.elements['ci-due'].value || '';
                    if (!subcategory) {
                        this._toast('Indica el nombre del concepto', 'error');
                        return;
                    }
                    cat.items.push({
                        id: TripManager.uid('item'),
                        subcategory,
                        provider,
                        city,
                        total,
                        dueDate,
                        payments: []
                    });
                    this.state.openCategories[trip.id + '|' + cat.id] = true;
                    this._syncTripToBridge(trip);
                    this._persist();
                    this.closeModal();
                    this._render_detail();
                    this._toast(`«${subcategory}» añadido a ${cat.name}`);
                });
        }

        _openAddCustomCategoryModal(trip) {
            const icons = ['📌', '🚗', '🚢', '🎭', '🏔️', '🏖️', '🎁', '💊', '📸', '🍷'];
            this.openModal(
                '🗂️ Nueva categoría',
                TripManager.esc(trip.name),
                `<form id="tm-custom-cat-form">
                    <div class="tm-form-grid">
                        <div class="tm-field"><label>Icono</label>
                            <select class="tm-input" id="cc-icon">${icons.map(ic => `<option value="${ic}">${ic}</option>`).join('')}</select></div>
                        <div class="tm-field"><label>Nombre de la categoría *</label>
                            <input class="tm-input" id="cc-name" required placeholder="Ej. Alquiler coche, Entradas..."></div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">✔ Crear categoría</button>
                    </div>
                </form>`
            );
            this.mount.querySelector('#tm-custom-cat-form').addEventListener('submit', (e) => {
                e.preventDefault();
                const name = e.target.querySelector('#cc-name').value.trim();
                const icon = e.target.querySelector('#cc-icon').value;
                if (!name) return;
                if (trip.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
                    this._toast('Esa categoría ya existe en este viaje', 'error');
                    return;
                }
                const newCat = { id: TripManager.uid('cat'), name, icon, items: [] };
                trip.categories.push(newCat);
                this.state.openCategories[trip.id + '|' + newCat.id] = true;
                this._persist();
                this.closeModal();
                this._render_detail();
                this._toast(`Categoría «${name}» creada`);
            });
        }

        openPaymentsModal(tripId, itemId) {
            const found = this.findItem(tripId, itemId);
            if (!found) return;
            const { trip, item } = found;
            const paid = item.payments.reduce((s, p) => s + p.amount, 0);
            const pending = (item.total || 0) - paid;

            const history = item.payments.length
                ? item.payments.map(p => `
                    <li><span>${TripManager.shortDate(p.date)} · ${TripManager.esc(p.payer)} <span class="muted">(${TripManager.esc(p.method)})</span></span>
                        <strong style="color:var(--tm-success)">${TripManager.fmt(p.amount)}</strong></li>`).join('')
                : '<li><span class="muted">Aún no hay pagos registrados para este concepto.</span></li>';

            const methods = ['Tarjeta de crédito', 'Tarjeta de débito', 'Bizum', 'Transferencia', 'Efectivo', 'PayPal'];
            const basePeople = (trip.travelers && trip.travelers.length) ? trip.travelers : this._getProfiles();
            const payers = [...new Set(basePeople.concat(['Ambos']))];
            const accounts = this._getAccounts();

            this.openModal(
                '💳 Pagos parciales',
                `${TripManager.esc(item.subcategory)} — ${TripManager.esc(trip.name)}`,
                `
                <div class="tm-kv">
                    <dt>Total contratado</dt><dd>${TripManager.fmt(item.total)}</dd>
                    <dt>Acumulado pagado</dt><dd style="color:var(--tm-success)">${TripManager.fmt(paid)}</dd>
                    <dt>Pendiente</dt><dd style="color:${pending > 0 ? 'var(--tm-danger)' : 'var(--tm-success)'}">${TripManager.fmt(Math.max(pending, 0))}</dd>
                </div>
                <div class="tm-panel" style="padding:12px 14px;margin-bottom:16px;background:rgba(148,163,184,.06)">
                    <h3 style="font-size:13px;margin-bottom:8px;">Historial de movimientos</h3>
                    <ul class="tm-list" style="font-size:12.5px;">${history}</ul>
                </div>
                <form id="tm-new-payment-form" autocomplete="off">
                    <h3 style="font-size:13px;margin:0 0 10px;">Registrar nuevo pago parcial</h3>
                    <div class="tm-form-grid">
                        <div class="tm-field"><label for="np-amount">Importe (€)</label>
                            <input class="tm-input" id="np-amount" type="number" min="0.01" step="0.01" required
                                   value="${pending > 0 ? pending.toFixed(2) : ''}"></div>
                        <div class="tm-field"><label for="np-date">Fecha</label>
                            <input class="tm-input" id="np-date" type="date" required value="${this.today}"></div>
                        <div class="tm-field"><label for="np-payer">Pagador/a</label>
                            <select class="tm-input" id="np-payer">${payers.map(p => `<option>${TripManager.esc(p)}</option>`).join('')}</select></div>
                        <div class="tm-field"><label for="np-method">Método</label>
                            <select class="tm-input" id="np-method">${methods.map(m => `<option>${TripManager.esc(m)}</option>`).join('')}</select></div>
                        <div class="tm-field full"><label for="np-account">Cuenta bancaria</label>
                            <select class="tm-input" id="np-account">${accounts.map(a => `<option>${TripManager.esc(a)}</option>`).join('')}</select></div>
                    </div>
                    <input type="hidden" name="trip" value="${tripId}">
                    <input type="hidden" name="item" value="${itemId}">
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">✔ Guardar pago</button>
                    </div>
                </form>`);

            this.mount.querySelector('#tm-new-payment-form')
                .addEventListener('submit', (e) => { e.preventDefault(); this._submitPayment(e.target); });
        }

        _submitPayment(form) {
            const tripId = form.elements.trip.value;
            const itemId = form.elements.item.value;
            const amount = parseFloat(form.elements['np-amount'].value);
            const date = form.elements['np-date'].value;
            const payer = form.elements['np-payer'].value;
            const method = form.elements['np-method'].value;
            const account = form.elements['np-account'] ? form.elements['np-account'].value : (this._getAccounts()[0] || 'Cuenta Común');
            if (!(amount > 0) || !date) return;

            const found = this.findItem(tripId, itemId);
            if (!found) return;

            const paymentId = TripManager.uid('pay');
            found.item.payments.push({ id: paymentId, amount, date, payer, method });

            if (window.App && typeof App.registerTripPayment === 'function') {
                try {
                    App.registerTripPayment({
                        tripId,
                        itemId,
                        paymentId,
                        concept: `${found.item.subcategory} · ${found.trip.name}`,
                        amount,
                        date,
                        account
                    });
                } catch (err) {}
            }

            this._syncTripToBridge(found.trip);
            this._persist();

            this.closeModal();
            this.render();
            this._toast(`Pago de ${TripManager.fmt(amount)} registrado en «${found.item.subcategory}»`);
            if (this.onChange) this.onChange(found.trip);
        }

        /* --- Modales CRUD de Viaje y Ahorro --- */
        openEditTripModal() {
            const trip = this.selectedTrip;
            if (!trip) return;
            this.openModal(
                '✏️ Editar datos del viaje',
                TripManager.esc(trip.name),
                `
                <form id="tm-edit-trip-form" autocomplete="off">
                    <div class="tm-form-grid">
                        <div class="tm-field full"><label for="et-name">Nombre del viaje</label>
                            <input class="tm-input" id="et-name" required value="${TripManager.esc(trip.name)}"></div>
                        <div class="tm-field full"><label for="et-dest">Destino</label>
                            <input class="tm-input" id="et-dest" required value="${TripManager.esc(trip.destination)}"></div>
                        <div class="tm-field"><label for="et-start">Fecha de salida</label>
                            <input class="tm-input" id="et-start" type="date" required value="${trip.startDate}"></div>
                        <div class="tm-field"><label for="et-end">Fecha de regreso</label>
                            <input class="tm-input" id="et-end" type="date" required value="${trip.endDate}"></div>
                        <div class="tm-field"><label for="et-budget">Presupuesto límite (€)</label>
                            <input class="tm-input" id="et-budget" type="number" min="0" step="10" required value="${trip.budgetLimit}"></div>
                        <div class="tm-field"><label for="et-travelers">Viajeros (separados por coma)</label>
                            <input class="tm-input" id="et-travelers" value="${TripManager.esc((trip.travelers || []).join(', '))}"></div>
                        <div class="tm-field full"><label for="et-img">URL imagen (Unsplash)</label>
                            <input class="tm-input" id="et-img" type="url" value="${TripManager.esc(trip.image)}"></div>
                        <div class="tm-field full"><label for="et-notes">Notas generales</label>
                            <textarea class="tm-input" id="et-notes" rows="2">${TripManager.esc(trip.notes || '')}</textarea></div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">💾 Guardar cambios</button>
                    </div>
                </form>`);
            this.mount.querySelector('#tm-edit-trip-form')
                .addEventListener('submit', (e) => { e.preventDefault(); this._submitEditTrip(e.target); });
        }

        _submitEditTrip(form) {
            const trip = this.selectedTrip;
            if (!trip) return;
            const start = form.elements['et-start'].value;
            const end = form.elements['et-end'].value;
            if (end < start) { this._toast('El regreso no puede ser anterior a la salida', 'error'); return; }
            trip.name = form.elements['et-name'].value.trim() || trip.name;
            trip.destination = form.elements['et-dest'].value.trim() || trip.destination;
            const oldStart = trip.startDate, oldEnd = trip.endDate;
            trip.startDate = start;
            trip.endDate = end;
            if (start !== oldStart || end !== oldEnd) {
                const prevByDate = new Map((trip.days || []).map(d => [d.date, d.items || []]));
                trip.days = this._generateDaysForTrip(start, end).map(d => ({
                    date: d.date,
                    items: prevByDate.get(d.date) || []
                }));
                if (this.state.selectedDayIso < start || this.state.selectedDayIso > end) {
                    this.state.selectedDayIso = (this.today >= start && this.today <= end) ? this.today : start;
                }
            }
            trip.budgetLimit = Math.max(parseFloat(form.elements['et-budget'].value) || 0, 0);
            trip.travelers = form.elements['et-travelers'].value.split(',').map(s => s.trim()).filter(Boolean);
            trip.image = form.elements['et-img'].value.trim() || trip.image;
            trip.notes = form.elements['et-notes'].value;

            this._syncTripToBridge(trip);
            this._persist();

            this.closeModal();
            this.render();
            this._toast('Viaje actualizado correctamente');
            if (this.onChange) this.onChange(trip);
        }

        _deleteCurrentTrip() {
            const trip = this.selectedTrip;
            if (!trip) return;
            const doDelete = () => {
                const idx = this.data.trips.findIndex(t => t.id === trip.id);
                if (idx >= 0) this.data.trips.splice(idx, 1);
                if (window.App && typeof App.syncTripCommitments === 'function') {
                    try { App.syncTripCommitments(trip.id, []); } catch (e) {}
                }
                this._persist();
                this.closeTripDetail();
                this._toast(`Viaje «${trip.name}» eliminado`);
            };
            if (window.App && typeof App.showConfirm === 'function') {
                App.showConfirm('Eliminar viaje', `¿Seguro que quieres eliminar «${trip.name}» y todos sus datos?`, doDelete);
            } else {
                doDelete();
            }
        }

        openNewTripModal() {
            const defaultTravelers = this._getProfiles().join(', ');
            this.openModal(
                '✈️ Nuevo viaje',
                'Podrás añadir categorías, planificación y presupuesto diario desde su ficha',
                `
                <form id="tm-new-trip-form" autocomplete="off">
                    <div class="tm-form-grid">
                        <div class="tm-field full"><label for="nt-name">Nombre del viaje *</label>
                            <input class="tm-input" id="nt-name" required placeholder="Ej. Escapada a Roma"></div>
                        <div class="tm-field full"><label for="nt-dest">Destino *</label>
                            <input class="tm-input" id="nt-dest" required placeholder="Ej. Roma · Florencia"></div>
                        <div class="tm-field"><label for="nt-start">Fecha de salida *</label>
                            <input class="tm-input" id="nt-start" type="date" required></div>
                        <div class="tm-field"><label for="nt-end">Fecha de regreso *</label>
                            <input class="tm-input" id="nt-end" type="date" required></div>
                        <div class="tm-field"><label for="nt-budget">Presupuesto límite (€)</label>
                            <input class="tm-input" id="nt-budget" type="number" min="0" step="10" placeholder="0"></div>
                        <div class="tm-field"><label for="nt-travelers">Viajeros (separados por coma)</label>
                            <input class="tm-input" id="nt-travelers" value="${TripManager.esc(defaultTravelers)}"></div>
                        <div class="tm-field full"><label for="nt-img">URL imagen (opcional)</label>
                            <input class="tm-input" id="nt-img" type="url" placeholder="https://images.unsplash.com/..."></div>
                        <div class="tm-field full"><label for="nt-notes">Notas</label>
                            <textarea class="tm-input" id="nt-notes" rows="2" placeholder="Notas opcionales…"></textarea></div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">💾 Crear viaje</button>
                    </div>
                </form>`);
            this.mount.querySelector('#tm-new-trip-form')
                .addEventListener('submit', (e) => { e.preventDefault(); this._submitNewTrip(e.target); });
        }

        _submitNewTrip(form) {
            const name = form.elements['nt-name'].value.trim();
            const destination = form.elements['nt-dest'].value.trim();
            const startDate = form.elements['nt-start'].value;
            const endDate = form.elements['nt-end'].value;
            const budgetLimit = Math.max(parseFloat(form.elements['nt-budget'].value) || 0, 0);
            const travelers = form.elements['nt-travelers'].value.split(',').map(s => s.trim()).filter(Boolean);
            const image = form.elements['nt-img'].value.trim()
                || 'https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=1200&q=80';
            const notes = form.elements['nt-notes'].value.trim();

            if (!name || !destination || !startDate || !endDate) {
                this._toast('Nombre, destino y fechas son obligatorios', 'error');
                return;
            }
            if (endDate < startDate) {
                this._toast('El regreso no puede ser anterior a la salida', 'error');
                return;
            }

            const newTrip = {
                id: TripManager.uid('trip'),
                name, destination, image, startDate, endDate,
                travelers,
                budgetLimit,
                notes,
                categories: [],
                days: this._generateDaysForTrip(startDate, endDate),
                activities: [],
                documents: [],
                planningTips: [],
                planningNotes: '',
                fundingSources: []
            };
            this._ensureDays(newTrip);

            this.data.trips.push(newTrip);
            this._syncTripToBridge(newTrip);
            this._persist();

            this.closeModal();
            this.render();
            this._toast(`Viaje «${name}» creado correctamente`);
            if (this.onChange) this.onChange(newTrip);
        }

        openContributionModal() {
            const payers = [...new Set(this._getProfiles().concat(['Ambos']))];
            this.openModal('💶 Nueva aportación al fondo', 'Fondo de ahorro conjunto de viajes', `
                <form id="tm-contribution-form" autocomplete="off">
                    <div class="tm-form-grid">
                        <div class="tm-field"><label for="nc-amount">Importe (€)</label>
                            <input class="tm-input" id="nc-amount" type="number" min="0.01" step="0.01" required placeholder="200.00"></div>
                        <div class="tm-field"><label for="nc-date">Fecha</label>
                            <input class="tm-input" id="nc-date" type="date" required value="${this.today}"></div>
                        <div class="tm-field"><label for="nc-payer">Quién aporta</label>
                            <select class="tm-input" id="nc-payer">${payers.map(p => `<option>${TripManager.esc(p)}</option>`).join('')}</select></div>
                        <div class="tm-field"><label for="nc-note">Concepto</label>
                            <input class="tm-input" id="nc-note" placeholder="Aportación mensual" required></div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">✔ Registrar aportación</button>
                    </div>
                </form>`);
            this.mount.querySelector('#tm-contribution-form')
                .addEventListener('submit', (e) => {
                    e.preventDefault();
                    const f = e.target;
                    const amount = parseFloat(f.elements['nc-amount'].value);
                    if (!(amount > 0)) return;

                    if (window.App && typeof App.addTripSavingsContribution === 'function') {
                        App.addTripSavingsContribution({
                            amount,
                            date: f.elements['nc-date'].value,
                            payer: f.elements['nc-payer'].value,
                            note: f.elements['nc-note'].value.trim() || 'Aportación'
                        });
                    } else {
                        if (!this.data.savings) this.data.savings = { goalTotal: 3000, contributions: [] };
                        if (!Array.isArray(this.data.savings.contributions)) this.data.savings.contributions = [];
                        this.data.savings.contributions.push({
                            amount,
                            date: f.elements['nc-date'].value,
                            payer: f.elements['nc-payer'].value,
                            note: f.elements['nc-note'].value.trim() || 'Aportación'
                        });
                        this._persist();
                    }

                    this.closeModal();
                    this.render();
                    this._toast(`Aportación de ${TripManager.fmt(amount)} sumada al fondo`);
                });
        }

        /* =========================================================================
           MANEJO DE EVENTOS
           ========================================================================= */
        _carMove(kind, dir) {
            this._closeNumberDial();
            const track = this.mount.querySelector('#tm-track-' + kind);
            if (!track) return;
            const card = track.querySelector('.tm-day-card');
            const step = card ? card.offsetWidth + 14 : 449;
            track.scrollTo({
                left: Math.max(0, Math.min(track.scrollLeft + dir * step, track.scrollWidth - track.clientWidth)),
                behavior: 'smooth'
            });
        }

        _onClick(e) {
            if (this._activeDial && !e.target.closest('.tm-num-dial') && !e.target.matches('.tm-input-xs')) {
                this._closeNumberDial();
            }

            if (e.target.matches('.tm-input-xs') && (e.target.dataset.action === 'day-budgeted' || e.target.dataset.action === 'day-real')) {
                const trip = this.selectedTrip;
                if (trip) {
                    const field = e.target.dataset.action === 'day-budgeted' ? 'budgeted' : 'real';
                    this._openNumberDial(e.target, trip, +e.target.dataset.day, +e.target.dataset.item, field);
                }
                return;
            }

            const tabBtn = e.target.closest('.tm-tab');
            if (tabBtn) { this.switchTab(tabBtn.dataset.tab); return; }

            const el = e.target.closest('[data-action]');
            if (!el) return;
            const action = el.dataset.action;

            switch (action) {
                case 'open-trip':
                    this.openTripDetail(el.dataset.trip, 'config');
                    break;
                case 'open-trip-budget':
                    this.openTripDetail(el.dataset.trip, 'diario');
                    break;
                case 'open-trip-savings':
                    this.openTripDetail(el.dataset.trip, 'ahorro');
                    break;
                case 'back-btn':
                case 'exit-trip':
                    this.closeTripDetail();
                    break;
                case 'status-filter':
                    this.state.statusFilter = el.dataset.val;
                    this.render();
                    break;
                case 'select-cal-day': {
                    const dateIso = el.dataset.date;
                    if (dateIso) {
                        this.state.selectedDayIso = dateIso;
                        this._render_detail();
                        if (this.state.detailTab === 'diario' || this.state.detailTab === 'actividades') {
                            this._scrollToSelectedDay('day', true);
                        }
                    }
                    break;
                }
                case 'toggle-cat-sidebar': {
                    this.state.catSidebarCollapsed = !this.state.catSidebarCollapsed;
                    this._render_detail(true);
                    break;
                }
                case 'toggle-cat-sidebar-item': {
                    const cname = el.dataset.catName;
                    if (cname) {
                        this.state.openDailyCatItems[cname] = !this.state.openDailyCatItems[cname];
                        this._render_detail(true);
                    }
                    break;
                }
                case 'attach-budget-to-act': {
                    const trip = this.selectedTrip;
                    if (!trip) break;
                    const dayIdx = +el.dataset.day;
                    const actId = el.dataset.activity;
                    const act = (trip.activities || []).find(a => a.id === actId);
                    if (!act || !trip.days[dayIdx]) break;
                    this._syncActivityToDailyBudget(trip, act, {
                        linkToBudget: true,
                        real: 0,
                        status: 'no_reservado',
                        dueDate: '',
                        notifyDaysBefore: 0
                    });
                    this._syncTripToBridge(trip);
                    this._persist();
                    this._render_detail(true);
                    const newItemIdx = trip.days[dayIdx].items.findIndex(it => it.activityId === actId);
                    if (newItemIdx >= 0) {
                        this._openDailyItemModal(trip, dayIdx, newItemIdx);
                    }
                    break;
                }
                case 'set-daily-scope': {
                    this.state.dailyScope = el.dataset.scope || 'day';
                    this._render_detail(true);
                    break;
                }
                case 'toggle-daily-cat-filter': {
                    const cname = el.dataset.catName;
                    this.state.dailyCatFilter = (this.state.dailyCatFilter === cname) ? '' : cname;
                    this._render_detail(true);
                    break;
                }
                case 'clear-daily-cat-filter': {
                    this.state.dailyCatFilter = '';
                    this._render_detail(true);
                    break;
                }
                case 'edit-daily-item-modal': {
                    const trip = this.selectedTrip;
                    if (trip) this._openDailyItemModal(trip, +el.dataset.day, +el.dataset.item);
                    break;
                }
                case 'car-prev':
                    this._carMove(el.dataset.kind, -1);
                    break;
                case 'car-next':
                    this._carMove(el.dataset.kind, +1);
                    break;
                case 'edit-trip':
                    this.openEditTripModal();
                    break;
                case 'delete-trip':
                    this._deleteCurrentTrip();
                    break;
                case 'add-custom-category': {
                    const trip = this.selectedTrip;
                    if (trip) this._openAddCustomCategoryModal(trip);
                    break;
                }
                case 'add-cat-item': {
                    const trip = this.selectedTrip;
                    if (trip) this._openAddCatItemModal(trip, el.dataset.cat);
                    break;
                }
                case 'del-cat-item': {
                    const trip = this.selectedTrip;
                    if (!trip) break;
                    const cat = (trip.categories || []).find(c => c.id === el.dataset.cat);
                    if (!cat) break;
                    const idx = cat.items.findIndex(i => i.id === el.dataset.item);
                    if (idx >= 0) {
                        cat.items.splice(idx, 1);
                        this._syncTripToBridge(trip);
                        this._persist();
                        this._render_detail();
                        this._toast('Concepto eliminado');
                    }
                    break;
                }
                case 'toggle-acc': {
                    const key = el.dataset.key;
                    this.state.openCategories[key] = !this.state.openCategories[key];
                    el.closest('.tm-acc-item').classList.toggle('open', this.state.openCategories[key]);
                    break;
                }
                case 'detail-tab': {
                    const tab = el.dataset.tab || 'config';
                    if (['config', 'actividades', 'diario', 'documentos', 'ahorro'].includes(tab)) {
                        this._closeNumberDial();
                        this.state.detailTab = (tab === 'actividades') ? 'diario' : tab;
                        this._render_detail();
                    }
                    break;
                }
                case 'payments-modal':
                    this.openPaymentsModal(el.dataset.trip, el.dataset.item);
                    break;
                case 'open-planning-notes-modal': {
                    const trip = this.selectedTrip;
                    if (trip) this._openPlanningNotesModal(trip);
                    break;
                }
                case 'open-ai-import': {
                    const trip = this.selectedTrip;
                    if (trip) this._openAiImportModal(trip);
                    break;
                }
                case 'add-document-modal': {
                    const trip = this.selectedTrip;
                    if (trip) this._openAddDocumentModal(trip);
                    break;
                }
                case 'del-document': {
                    const trip = this.selectedTrip;
                    if (!trip || !Array.isArray(trip.documents)) break;
                    trip.documents = trip.documents.filter(d => d.id !== el.dataset.doc);
                    this._persist();
                    this._render_detail();
                    this._toast('Documento eliminado');
                    break;
                }
                case 'add-activity': {
                    const trip = this.selectedTrip;
                    if (trip) this._openActivityFormModal(trip, el.dataset.day, null);
                    break;
                }
                case 'edit-activity': {
                    const trip = this.selectedTrip;
                    const act = trip && (trip.activities || []).find(a => a.id === el.dataset.activity);
                    if (act) this._openActivityFormModal(trip, act.day, act.id);
                    break;
                }
                case 'toggle-payer-card': {
                    const sid = el.dataset.source;
                    this.state.openPayers[sid] = !this.state.openPayers[sid];
                    el.closest('.tm-payer-card').classList.toggle('open', this.state.openPayers[sid]);
                    break;
                }
                case 'toggle-global-payer': {
                    const gpkey = el.dataset.gpkey;
                    this.state.openGlobalPayers[gpkey] = !this.state.openGlobalPayers[gpkey];
                    el.closest('.tm-payer-card').classList.toggle('open', this.state.openGlobalPayers[gpkey]);
                    break;
                }
                case 'add-payer-source': {
                    const trip = this.selectedTrip;
                    if (trip) this._openPayerSourceModal(trip, null);
                    break;
                }
                case 'edit-payer-source': {
                    const trip = this.selectedTrip;
                    if (trip) this._openPayerSourceModal(trip, el.dataset.source);
                    break;
                }
                case 'add-payer-mov': {
                    const trip = this.selectedTrip;
                    if (trip) this._openPayerMovementModal(trip, el.dataset.source);
                    break;
                }
                case 'toggle-payer-mov': {
                    const trip = this.selectedTrip;
                    if (!trip) break;
                    const src = (trip.fundingSources || []).find(s => s.id === el.dataset.source);
                    const mov = src && (src.movements || []).find(m => m.id === el.dataset.mov);
                    if (mov) {
                        mov.paid = !mov.paid;
                        this._persist();
                        this._render_detail();
                        this._toast(mov.paid ? 'Marcado como pagado' : 'Marcado como previsto pendiente');
                    }
                    break;
                }
                case 'del-payer-mov': {
                    const trip = this.selectedTrip;
                    if (!trip) break;
                    const src = (trip.fundingSources || []).find(s => s.id === el.dataset.source);
                    if (src && Array.isArray(src.movements)) {
                        src.movements = src.movements.filter(m => m.id !== el.dataset.mov);
                        this._persist();
                        this._render_detail();
                        this._toast('Movimiento eliminado');
                    }
                    break;
                }
                case 'contribution-modal':
                    this.openContributionModal();
                    break;
                case 'add-expense': {
                    const trip = this.selectedTrip;
                    const dayIdx = +el.dataset.day;
                    if (!trip || !trip.days[dayIdx]) break;
                    this._getOrCreateDefaultCategories(trip);
                    this._openDailyItemModal(trip, dayIdx, null);
                    break;
                }
                case 'new-trip':
                    this.openNewTripModal();
                    break;
                case 'close-modal':
                    this.closeModal();
                    break;
            }
        }

        _onInput(e) {
            const el = e.target;
            if (!el.dataset || !el.dataset.action) return;
            if (el.dataset.action !== 'day-budgeted' && el.dataset.action !== 'day-real') return;

            const trip = this.selectedTrip;
            if (!trip) return;
            const field = el.dataset.action === 'day-budgeted' ? 'budgeted' : 'real';
            const saved = this._applyDailyNumericValue(trip, +el.dataset.day, +el.dataset.item, field, el.value, el);
            if (this._activeDial) {
                const dInp = this._activeDial.querySelector('#dial-direct-val');
                if (dInp && document.activeElement !== dInp) dInp.value = saved;
            }
        }

        _onChange(e) {
            const el = e.target;
            if (el.dataset && el.dataset.action === 'month-filter') {
                this.state.monthFilter = el.value || '';
                this.render();
            }
        }

        _toast(msg, type = 'success') {
            if (window.App && typeof window.App.showToast === 'function') {
                window.App.showToast(msg, type === 'error' ? 'warning' : 'success');
                return;
            }
            let host = document.getElementById('tm-toasts');
            if (!host) {
                host = document.createElement('div');
                host.id = 'tm-toasts';
                host.style.cssText = 'position:fixed;bottom:20px;right:20px;display:flex;flex-direction:column;gap:8px;z-index:1200;';
                document.body.appendChild(host);
            }
            const t = document.createElement('div');
            t.textContent = msg;
            t.style.cssText = 'background:#0f172a;color:#f8fafc;padding:10px 16px;border-radius:10px;font-size:13px;' +
                'box-shadow:0 8px 20px rgba(0,0,0,.25);opacity:0;transition:opacity .25s;max-width:320px;';
            host.appendChild(t);
            requestAnimationFrame(() => { t.style.opacity = '1'; });
            setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3200);
        }
    }

    window.TripManager = TripManager;
    window.TripManagerMockData = mockData;
})();