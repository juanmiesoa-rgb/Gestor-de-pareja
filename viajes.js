/* =============================================================================
   VIAJES.JS · v3.0 — Módulo de Planificación y Finanzas de Viajes
   -----------------------------------------------------------------------------
   Mejoras implementadas:
     1. Navegación: Al pulsar "Viajes" en el menú lateral izquierdo siempre
        regresa a la pantalla principal de viajes (Resumen).
     2. Reestructuración de detalle de viaje:
        · Pestañas (tabs) situadas arriba del todo.
        · "Configuración y categorías": contiene la ficha completa del viaje
          (foto, fechas, cuenta atrás, duración, viajeros, edición y borrado)
          y las categorías presupuestadas SIN duplicar y SIN "Reglas y avisos".
        · Resto de pestañas: muestran únicamente el minicalendario interactivo.
     3. Minicalendario interactivo y detección automática de viaje en curso:
        · Pinchar en un día del calendario lo marca y desplaza automáticamente
          hasta ese día tanto en Presupuesto Diario como en Planificación Diaria.
        · Si el usuario está actualmente de viaje (hoy entre salida y regreso),
          se marca el día actual en color destacado y se posiciona en él por defecto.
     4. Conexión Planificación Diaria <-> Presupuesto Diario:
        · Planificación Diaria muestra solo categoría, descripción, horario y
          notas adicionales (sin precios ni estado pendiente/pagado).
        · Al añadir/editar/eliminar una actividad con coste en Planificación
          Diaria, se sincroniza automáticamente con Presupuesto Diario.
        · En Presupuesto Diario se pueden añadir gastos independientes (ej. hotel,
          avión) con opción explícita de incluirlos o no en Planificación Diaria.
        · Presupuesto Diario muestra Presupuestado, Real y Queda por día, más
          un panel derecho de Resumen por Categorías filtrable por día.
     5. Sección de Notas y Consejos en Planificación Diaria (modal editable con
        tabla estructurada de consejos + notas libres del viaje).
     6. Nueva pestaña "Documentos" dentro de cada viaje (preparada para futura
        integración con Google Drive).
     7. Mejora en "Ahorro y financiación" con cálculo de ritmo de ahorro
        necesario hasta la salida y lectura resiliente del fondo de ahorro.
   ============================================================================= */
(function () {
    'use strict';

    /* =========================================================================
       1. DATOS BASE (mockData)
       ========================================================================= */
    const mockData = {
        savings: {
            goalTotal: 0,
            contributions: []
        },
        trips: []
    };

    /* =========================================================================
       2. CATÁLOGO DE CATEGORÍAS ESTÁNDAR CON ICONOS Y COLORES
       ========================================================================= */
    const CATEGORY_META = {
        'Avión':       { icon: '✈️', color: '#0ea5e9' },
        'Transporte':  { icon: '🚆', color: '#2563eb' },
        'Alojamiento': { icon: '🏨', color: '#7c3aed' },
        'Comida':      { icon: '🍽️', color: '#f59e0b' },
        'Actividades': { icon: '🎟️', color: '#10b981' },
        'Compras':     { icon: '🛍️', color: '#ec4899' },
        'Seguro':      { icon: '🛡️', color: '#06b6d4' },
        'Otros':       { icon: '📦', color: '#64748b' }
    };

    /* =========================================================================
       3. CSS DEL MÓDULO (Inyectado automáticamente en <head>)
       ========================================================================= */
    const CSS_ID = 'trip-manager-styles';
    function moduleCSS() { return `
        .tm-root {
            --tm-primary: var(--primary, #2563eb);
            --tm-primary-light: var(--primary-light, #dbeafe);
            --tm-bg-card: var(--bg-card, #ffffff);
            --tm-bg: var(--bg, #f8fafc);
            --tm-text: var(--text, #0f172a);
            --tm-text-secondary: var(--text-secondary, #64748b);
            --tm-text-muted: var(--text-muted, #94a3b8);
            --tm-border: var(--border, #e2e8f0);
            --tm-radius: var(--radius, 10px);
            --tm-shadow: var(--shadow-md, 0 4px 6px -1px rgba(0,0,0,.08));
            --tm-success: var(--success, #10b981);
            --tm-warning: var(--warning, #f59e0b);
            --tm-danger: var(--danger, #ef4444);
            --tm-info: var(--info, #06b6d4);
            font-family: inherit;
            color: var(--tm-text);
        }

        /* Cabecera superior compacta en detalle */
        .tm-header {
            display: flex;
            flex-wrap: wrap;
            gap: 12px;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 12px;
        }
        .tm-header-compact { margin-bottom: 10px; }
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
            padding: 9px 14px;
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
        }
        .tm-btn:disabled { opacity: 0.55; cursor: not-allowed; transform: none !important; }
        .tm-btn-primary { background: var(--tm-primary); color: #fff; }
        .tm-btn-primary:hover:not(:disabled) { opacity: .92; transform: translateY(-1px); }
        .tm-btn-ghost { background: transparent; color: var(--tm-text-secondary); border-color: var(--tm-border); }
        .tm-btn-ghost:hover:not(:disabled) { color: var(--tm-text); border-color: var(--tm-text-muted); background: rgba(148,163,184,.08); }
        .tm-btn-sm { padding: 6px 11px; font-size: 12px; }

        /* Tabs principales */
        .tm-tabs {
            display: flex;
            gap: 4px;
            border-bottom: 1px solid var(--tm-border);
            margin-bottom: 22px;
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
            padding: 6px;
            margin-bottom: 16px;
            overflow-x: auto;
            scrollbar-width: none;
            box-shadow: var(--shadow-sm, 0 1px 2px rgba(0,0,0,.04));
        }
        .tm-subtabs-top::-webkit-scrollbar { display: none; }
        .tm-subtab {
            border: none;
            background: transparent;
            color: var(--tm-text-secondary);
            font-size: 13px;
            font-weight: 600;
            padding: 9px 15px;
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

        .tm-view { display: none; animation: tmFade .22s ease; }
        .tm-view.active { display: block; }
        @keyframes tmFade { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: none; } }

        /* Badges */
        .tm-badge {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 3px 10px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: .3px;
            text-transform: uppercase;
        }
        .tm-badge-proximo   { background: rgba(245,158,11,.15); color: #b45309; }
        .tm-badge-en-curso  { background: rgba(16,185,129,.18); color: #047857; }
        .tm-badge-realizado { background: rgba(100,116,139,.15); color: #64748b; }
        .tm-badge-pagado    { background: rgba(16,185,129,.15); color: #047857; }
        .tm-badge-pendiente { background: rgba(239,68,68,.14);  color: #b91c1c; }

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
        .tm-trip-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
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
        .tm-progress-track { height: 8px; border-radius: 999px; background: rgba(148,163,184,.25); overflow: hidden; }
        .tm-progress-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--tm-primary), #7c3aed); transition: width .4s ease; }
        .tm-progress-fill.warn { background: linear-gradient(90deg, var(--tm-warning), var(--tm-danger)); }
        .tm-progress-label { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--tm-text-secondary); margin-top: 5px; }

        /* Alertas y dashboard resumen */
        .tm-alerts { margin-top: 22px; display: flex; flex-direction: column; gap: 10px; }
        .tm-alert { display: flex; gap: 12px; align-items: flex-start; padding: 13px 16px; border-radius: var(--tm-radius); border: 1px solid var(--tm-border); background: var(--tm-bg-card); }
        .tm-alert-icon { font-size: 18px; line-height: 1.2; }
        .tm-alert strong { display: block; font-size: 13.5px; margin-bottom: 2px; }
        .tm-alert span { font-size: 12.5px; color: var(--tm-text-secondary); }
        .tm-alert-warning { border-left: 4px solid var(--tm-warning); }
        .tm-alert-danger  { border-left: 4px solid var(--tm-danger); }
        .tm-alert-ok      { border-left: 4px solid var(--tm-success); }
        .tm-dash-row { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; }
        .tm-panel { background: var(--tm-bg-card); border: 1px solid var(--tm-border); border-radius: var(--tm-radius); padding: 18px; }
        .tm-panel h3 { margin: 0 0 14px; font-size: 15px; display: flex; align-items: center; gap: 8px; }
        .tm-chart-wrap { display: flex; gap: 18px; align-items: center; flex-wrap: wrap; }
        .tm-chart-legend { display: flex; flex-direction: column; gap: 8px; font-size: 12.5px; }
        .tm-legend-item { display: flex; align-items: center; gap: 8px; color: var(--tm-text-secondary); }
        .tm-legend-dot { width: 11px; height: 11px; border-radius: 3px; flex-shrink: 0; }

        /* Acordeón de categorías (sin duplicados) */
        .tm-accordion { display: flex; flex-direction: column; gap: 12px; }
        .tm-acc-item { background: var(--tm-bg-card); border: 1px solid var(--tm-border); border-radius: var(--tm-radius); overflow: hidden; }
        .tm-acc-head {
            width: 100%;
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 14px 16px;
            background: none;
            border: none;
            cursor: pointer;
            color: var(--tm-text);
            font-family: inherit;
        }
        .tm-acc-head:hover { background: rgba(148,163,184,.07); }
        .tm-acc-icon { font-size: 18px; }
        .tm-acc-title { font-weight: 700; font-size: 14.5px; flex: 1; text-align: left; }
        .tm-acc-sum { font-size: 13px; color: var(--tm-text-secondary); font-weight: 700; font-variant-numeric: tabular-nums; }
        .tm-acc-chev { transition: transform .2s; color: var(--tm-text-muted); font-size: 12px; }
        .tm-acc-item.open .tm-acc-chev { transform: rotate(90deg); }
        .tm-acc-body { display: none; border-top: 1px solid var(--tm-border); padding: 8px 16px 14px; }
        .tm-acc-item.open .tm-acc-body { display: block; }
        .tm-subcat-row { display: flex; align-items: center; gap: 12px; padding: 11px 4px; border-bottom: 1px dashed var(--tm-border); }
        .tm-subcat-row:last-child { border-bottom: none; }
        .tm-subcat-info { flex: 1; min-width: 0; }
        .tm-subcat-name { font-size: 13.5px; font-weight: 600; }
        .tm-subcat-detail { font-size: 12px; color: var(--tm-text-muted); margin-top: 2px; }
        .tm-subcat-paid { font-size: 11.5px; color: var(--tm-success); white-space: nowrap; }
        .tm-subcat-total { font-size: 14px; font-weight: 700; white-space: nowrap; }
        .tm-pay-arrow {
            width: 34px; height: 34px; border-radius: 50%;
            border: 1px solid var(--tm-border); background: var(--tm-bg-card);
            color: var(--tm-primary); font-size: 15px; cursor: pointer;
            display: inline-flex; align-items: center; justify-content: center;
            transition: all .15s; flex-shrink: 0;
        }
        .tm-pay-arrow:hover { background: var(--tm-primary); color: #fff; transform: scale(1.08); }

        /* Hero de detalle (solo en Configuración y categorías) */
        .tm-detail-hero {
            position: relative;
            border-radius: 16px;
            overflow: hidden;
            border: 1px solid var(--tm-border);
            background: var(--tm-bg-card);
            margin-bottom: 20px;
            box-shadow: var(--tm-shadow);
        }
        .tm-detail-hero-cover {
            height: 190px;
            background: linear-gradient(135deg, #1e3a8a, #7c3aed);
            position: relative;
        }
        .tm-detail-hero-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
        .tm-detail-hero-body { padding: 16px 20px 18px; }
        .tm-detail-kicker {
            font-size: 10.5px; font-weight: 800; letter-spacing: .7px;
            text-transform: uppercase; color: var(--tm-text-muted);
            display: flex; align-items: center; gap: 8px; margin-bottom: 4px;
        }
        .tm-detail-hero-body h2 { margin: 0 0 3px; font-size: 22px; letter-spacing: -.3px; }
        .tm-detail-sub { font-size: 13.5px; color: var(--tm-text-secondary); margin-bottom: 8px; }
        .tm-detail-meta { display: flex; flex-wrap: wrap; gap: 8px 16px; font-size: 12.5px; color: var(--tm-text-secondary); margin-bottom: 12px; }
        .tm-detail-notes {
            font-size: 12.5px;
            color: var(--tm-text-secondary);
            background: rgba(148,163,184,.08);
            border: 1px solid var(--tm-border);
            border-radius: 8px;
            padding: 8px 12px;
            margin-bottom: 12px;
        }
        .tm-detail-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 12px; }
        .tm-detail-section { margin-bottom: 26px; }
        .tm-detail-section-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
            margin-bottom: 12px;
        }
        .tm-detail-section-head h3 { margin: 0; font-size: 16px; display: flex; align-items: center; gap: 8px; }

        /* Minicalendario interactivo */
        .tm-cal-strip-wrap {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 14px;
            padding: 12px 16px;
            margin-bottom: 16px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
        }
        .tm-mini-cal-row { display: flex; gap: 14px; flex-wrap: wrap; }
        .tm-mini-cal {
            background: rgba(148,163,184,.06);
            border: 1px solid var(--tm-border);
            border-radius: 10px;
            padding: 8px 10px;
        }
        .tm-mini-cal-title {
            font-size: 11px; font-weight: 700; text-transform: capitalize;
            color: var(--tm-text-secondary); margin-bottom: 5px; text-align: center;
        }
        .tm-cal-grid { display: grid; grid-template-columns: repeat(7, 25px); gap: 2px; }
        .tm-cal-dow { font-size: 9px; font-weight: 800; color: var(--tm-text-muted); text-align: center; }
        .tm-cal-day {
            font-size: 10.5px;
            line-height: 24px;
            text-align: center;
            border-radius: 6px;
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
            gap: 6px;
            font-size: 12px;
            color: var(--tm-text-secondary);
        }
        .tm-cal-legend-item { display: flex; align-items: center; gap: 7px; }
        .tm-cal-swatch { width: 12px; height: 12px; border-radius: 4px; display: inline-block; }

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
            width: 40px;
            height: 40px;
            border-radius: 50%;
            border: 1px solid var(--tm-border);
            background: var(--tm-bg-card);
            color: var(--tm-text);
            font-size: 22px;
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
            padding: 15px;
            transition: border-color .2s ease, box-shadow .2s ease;
        }
        .tm-day-card-h { flex: 0 0 355px; width: 355px; display: flex; flex-direction: column; }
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
        .tm-day-title { font-size: 14px; font-weight: 700; }
        .tm-day-title small { display: block; font-weight: 500; color: var(--tm-text-muted); font-size: 11.5px; margin-top: 1px; }

        /* Resumen diario (Presupuesto, Real, Queda) */
        .tm-day-summary-pills {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 6px;
            background: rgba(148,163,184,.08);
            border: 1px solid var(--tm-border);
            border-radius: 8px;
            padding: 7px 8px;
            margin-bottom: 10px;
            font-variant-numeric: tabular-nums;
        }
        .tm-day-pill { text-align: center; }
        .tm-day-pill small { display: block; font-size: 9.5px; text-transform: uppercase; color: var(--tm-text-muted); font-weight: 700; }
        .tm-day-pill strong { font-size: 12.5px; }
        .tm-day-pill.pos strong { color: var(--tm-success); }
        .tm-day-pill.neg strong { color: var(--tm-danger); }

        /* Layout de Presupuesto Diario: Carrusel izquierda + Resumen categorías derecha */
        .tm-daily-layout {
            display: grid;
            grid-template-columns: minmax(0, 1fr) 310px;
            gap: 18px;
            align-items: start;
        }
        .tm-daily-cat-sidebar {
            background: var(--tm-bg-card);
            border: 1px solid var(--tm-border);
            border-radius: 14px;
            padding: 16px;
            box-shadow: var(--shadow-sm, 0 1px 2px rgba(0,0,0,.04));
        }
        .tm-daily-cat-row {
            padding: 9px 10px;
            border-radius: 9px;
            border: 1px solid var(--tm-border);
            margin-bottom: 8px;
            cursor: pointer;
            transition: all .15s ease;
            background: var(--tm-bg-card);
        }
        .tm-daily-cat-row:hover { border-color: var(--tm-primary); }
        .tm-daily-cat-row.active-filter {
            border-color: var(--tm-primary);
            background: color-mix(in srgb, var(--tm-primary) 8%, var(--tm-bg-card));
            box-shadow: 0 0 0 2px color-mix(in srgb, var(--tm-primary) 20%, transparent);
        }

        /* Líneas dentro de Presupuesto Diario */
        .tm-dline {
            display: grid;
            grid-template-columns: 1fr 64px 64px 22px;
            gap: 6px;
            align-items: center;
            padding: 6px 4px;
            border-top: 1px dashed var(--tm-border);
            font-size: 12px;
        }
        .tm-dline-head {
            border-top: none;
            padding: 2px 4px 4px;
            font-size: 9.5px;
            font-weight: 800;
            letter-spacing: .5px;
            text-transform: uppercase;
            color: var(--tm-text-muted);
        }
        .tm-dline.over { background: rgba(239,68,68,.06); border-radius: 6px; }
        .tm-dline-cat {
            display: flex;
            align-items: center;
            gap: 6px;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-weight: 600;
        }
        .tm-dline-cat::before {
            content: "";
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: var(--dot, var(--tm-primary));
            flex: none;
        }
        .tm-link-tag {
            font-size: 9px;
            padding: 1px 5px;
            border-radius: 4px;
            background: rgba(37,99,235,.12);
            color: var(--tm-primary);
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
        .tm-input-xs { padding: 4px 6px; font-size: 12px; border-radius: 6px; text-align: right; }
        .tm-input-xs.neg { border-color: var(--tm-danger); color: var(--tm-danger); font-weight: 700; }
        .tm-del { background: none; border: none; color: var(--tm-text-muted); cursor: pointer; font-size: 14px; }
        .tm-del:hover { color: var(--tm-danger); }

        /* Planificación diaria (SIN precios ni pendiente) */
        .tm-act-list { display: flex; flex-direction: column; gap: 9px; margin-top: 6px; flex: 1; }
        .tm-act-card-clean {
            display: flex;
            flex-direction: column;
            gap: 5px;
            padding: 11px 12px;
            border-radius: 10px;
            border: 1px solid var(--tm-border);
            border-left: 4px solid var(--act-color, var(--tm-primary));
            cursor: pointer;
            transition: all .15s;
            background: var(--tm-bg-card);
        }
        .tm-act-card-clean:hover {
            border-color: var(--tm-primary);
            box-shadow: var(--tm-shadow);
            transform: translateY(-1px);
        }
        .tm-act-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }
        .tm-act-cat-pill {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            font-size: 11px;
            font-weight: 700;
            padding: 2px 8px;
            border-radius: 999px;
            background: color-mix(in srgb, var(--act-color, var(--tm-primary)) 14%, transparent);
            color: var(--act-color, var(--tm-primary));
        }
        .tm-act-time { font-size: 11.5px; color: var(--tm-text-muted); font-weight: 600; }
        .tm-act-desc { font-size: 13.5px; font-weight: 700; color: var(--tm-text); }
        .tm-act-note {
            font-size: 12px;
            color: var(--tm-text-secondary);
            background: rgba(148,163,184,.08);
            padding: 6px 8px;
            border-radius: 6px;
            line-height: 1.35;
        }

        /* Pestaña Documentos */
        .tm-drive-banner {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            flex-wrap: wrap;
            padding: 14px 18px;
            border-radius: 12px;
            border: 1px dashed var(--tm-primary);
            background: color-mix(in srgb, var(--tm-primary) 6%, var(--tm-bg-card));
            margin-bottom: 18px;
        }
        .tm-doc-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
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
        .tm-save-hero { text-align: center; padding: 26px 18px; }
        .tm-save-hero .tm-big { font-size: 34px; font-weight: 800; letter-spacing: -1px; }
        .tm-save-bar { height: 14px; border-radius: 999px; background: rgba(148,163,184,.25); overflow: hidden; margin: 18px 0 8px; }
        .tm-save-bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--tm-success), #34d399); transition: width .5s ease; }
        .tm-two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 18px; }
        .tm-list { list-style: none; margin: 0; padding: 0; }
        .tm-list li { display: flex; justify-content: space-between; gap: 10px; padding: 10px 4px; border-bottom: 1px dashed var(--tm-border); font-size: 13px; }
        .tm-list li:last-child { border-bottom: none; }
        .tm-list .muted { color: var(--tm-text-muted); font-size: 12px; }
        .tm-fund-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
        .tm-fund-card { background: var(--tm-bg-card); border: 1px solid var(--tm-border); border-radius: 12px; padding: 14px 16px; }
        .tm-fund-card small { display: block; font-size: 10.5px; text-transform: uppercase; letter-spacing: .5px; color: var(--tm-text-muted); margin-bottom: 4px; }
        .tm-fund-card strong { font-size: 17px; letter-spacing: -.3px; }
        .tm-fund-bar { height: 12px; border-radius: 999px; background: rgba(148,163,184,.25); overflow: hidden; margin: 10px 0 6px; }
        .tm-fund-bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--tm-primary), #60a5fa); transition: width .5s ease; }

        /* Modales */
        .tm-modal-overlay {
            position: fixed;
            inset: 0;
            background: rgba(15,23,42,.58);
            backdrop-filter: blur(3px);
            display: none;
            align-items: center;
            justify-content: center;
            z-index: 1000;
            padding: 18px;
        }
        .tm-modal-overlay.active { display: flex; animation: tmFade .2s ease; }
        .tm-modal {
            background: var(--tm-bg-card);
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
        .tm-modal.tm-modal-lg { max-width: 720px; }
        @keyframes tmPop { from { transform: scale(.96) translateY(10px); opacity: 0; } to { transform: none; opacity: 1; } }
        .tm-modal-head {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 12px;
            padding: 18px 20px 14px;
            border-bottom: 1px solid var(--tm-border);
            position: sticky;
            top: 0;
            background: var(--tm-bg-card);
            z-index: 2;
        }
        .tm-modal-head h3 { margin: 0; font-size: 16px; }
        .tm-modal-head p { margin: 3px 0 0; font-size: 12.5px; color: var(--tm-text-muted); }
        .tm-modal-close { background: none; border: none; font-size: 22px; color: var(--tm-text-muted); cursor: pointer; line-height: 1; }
        .tm-modal-close:hover { color: var(--tm-danger); }
        .tm-modal-body { padding: 16px 20px 20px; }
        .tm-form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .tm-field label { display: block; font-size: 11.5px; font-weight: 600; color: var(--tm-text-secondary); margin-bottom: 4px; text-transform: uppercase; letter-spacing: .3px; }
        .tm-field.full { grid-column: 1 / -1; }
        .tm-kv { display: grid; grid-template-columns: 130px 1fr; gap: 6px 12px; font-size: 13.5px; margin-bottom: 14px; }
        .tm-kv dt { color: var(--tm-text-muted); }
        .tm-kv dd { margin: 0; font-weight: 600; }

        /* Tabla global de categorías */
        .tm-empty { text-align: center; padding: 36px 20px; color: var(--tm-text-muted); font-size: 13.5px; }
        .tm-filterbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
        .tm-seg { display: inline-flex; background: rgba(148,163,184,.14); border: 1px solid var(--tm-border); border-radius: 999px; padding: 3px; gap: 2px; }
        .tm-seg-btn { border: none; background: transparent; color: var(--tm-text-secondary); font-size: 12.5px; font-weight: 600; padding: 7px 14px; border-radius: 999px; cursor: pointer; font-family: inherit; transition: all .15s ease; white-space: nowrap; }
        .tm-seg-btn:hover { color: var(--tm-text); }
        .tm-seg-btn.active { background: var(--tm-bg-card); color: var(--tm-primary); box-shadow: 0 1px 4px rgba(0,0,0,.12); }
        .tm-select-sm { padding: 7px 10px; font-size: 12.5px; min-width: 170px; }
        .tm-xscroll { overflow-x: auto; scrollbar-width: thin; }
        .tm-xtable { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 560px; }
        .tm-xtable th, .tm-xtable td { padding: 10px 12px; border-bottom: 1px solid var(--tm-border); text-align: left; white-space: nowrap; }
        .tm-xtable thead th { font-size: 10.5px; text-transform: uppercase; letter-spacing: .5px; color: var(--tm-text-muted); background: rgba(148,163,184,.07); position: sticky; top: 0; }
        .tm-th-num, .tm-td-num { text-align: right; font-variant-numeric: tabular-nums; }
        .tm-td-num.tm-zero { color: var(--tm-text-muted); }
        .tm-td-num.tm-strong { font-weight: 800; }
        .tm-xrow { cursor: pointer; transition: background .12s ease; }
        .tm-xrow:hover { background: rgba(37,99,235,.06); }
        .tm-xtotal td { font-weight: 800; border-top: 2px solid var(--tm-border); border-bottom: none; background: rgba(148,163,184,.07); }
        .tm-hint { font-size: 12px; color: var(--tm-text-muted); margin: 10px 2px 0; }

        @media (max-width: 980px) {
            .tm-dash-row, .tm-two-col, .tm-daily-layout { grid-template-columns: 1fr; }
        }
        @media (max-width: 640px) {
            .tm-metrics { grid-template-columns: 1fr; }
            .tm-form-grid { grid-template-columns: 1fr; }
            .tm-select { min-width: 160px; }
            .tm-day-card-h { flex: 0 0 300px; width: 300px; }
            .tm-modal { width: 100%; max-width: 100vw; max-height: 92vh; border-radius: 18px 18px 0 0; margin: auto 0 0 0; }
        }
    `; }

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
                openCategories: {},
                statusFilter: 'proximos',
                monthFilter: '',
                dayScroll: 0,
                actScroll: 0
            };

            this._onKeydown = (e) => { if (e.key === 'Escape') this.closeModal(); };

            this._reloadFromStorage = () => {
                try {
                    const parsed = (window.App && typeof App.loadStored === 'function')
                        ? App.loadStored('finanzas_viajes_v2', null)
                        : JSON.parse(localStorage.getItem('finanzas_viajes_v2') || 'null');
                    if (parsed && Array.isArray(parsed.trips)) this.data = parsed;
                } catch (e) {}
            };

            this._onModuleChange = (e) => {
                const src = e && e.detail && e.detail.source;
                if (src === 'viajes') return;
                this._reloadFromStorage();
                if (this.mounted && this.mount && this.mount.isConnected) {
                    try { this.render(); } catch (err) {}
                }
            };
            this._onDataRefreshed = () => {
                this._reloadFromStorage();
                if (this.mounted && this.mount && this.mount.isConnected) {
                    try { this.render(); } catch (err) {}
                }
            };
            document.addEventListener('app:module-changed', this._onModuleChange);
            document.addEventListener('app:data-refreshed', this._onDataRefreshed);

            this._reloadFromStorage();

            this._persistTimer = null;
            this._persist = () => {
                if (window.App && typeof App.saveStored === 'function') {
                    App.saveStored('finanzas_viajes_v2', this.data);
                } else {
                    try { localStorage.setItem('finanzas_viajes_v2', JSON.stringify(this.data)); } catch (e) {}
                }
            };
            this._schedulePersist = () => {
                clearTimeout(this._persistTimer);
                this._persistTimer = setTimeout(() => this._persist(), 500);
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
        static addDays(isoStr, n) {
            const d = TripManager.parseDate(isoStr);
            d.setDate(d.getDate() + n);
            return TripManager.iso(d);
        }
        static uid(prefix) { return prefix + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3); }

        get today() { return TripManager.iso(new Date()); }
        get trips() { return this.data.trips; }
        get selectedTrip() { return this.trips.find(t => t.id === this.state.selectedTripId) || null; }
        getState() { return JSON.parse(JSON.stringify(this.data)); }

        /* --------------------- Inicialización segura de estructuras del viaje --------------------- */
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
                this._schedulePersist();
            }
            if (!Array.isArray(trip.activities)) trip.activities = [];
            if (!Array.isArray(trip.documents)) trip.documents = [];
            if (!Array.isArray(trip.planningTips)) trip.planningTips = [];
            if (typeof trip.planningNotes !== 'string') trip.planningNotes = '';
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
           SINCRONIZACIÓN BIDIRECCIONAL: PLANIFICACIÓN DIARIA <-> PRESUPUESTO DIARIO
           ========================================================================= */
        _syncActivityToDailyBudget(trip, activity) {
            this._ensureDays(trip);
            // Eliminar cualquier enlace previo de esta actividad en otros días (por si cambió de fecha)
            trip.days.forEach(d => {
                if (d.date !== activity.day) {
                    d.items = (d.items || []).filter(it => it.activityId !== activity.id);
                }
            });

            const targetDay = trip.days.find(d => d.date === activity.day);
            if (!targetDay) return;

            const existingIdx = targetDay.items.findIndex(it => it.activityId === activity.id);
            const cost = Math.max(Number(activity.cost) || 0, 0);

            if (cost > 0) {
                if (existingIdx >= 0) {
                    targetDay.items[existingIdx].category = activity.category || 'Actividades';
                    targetDay.items[existingIdx].description = activity.title;
                    targetDay.items[existingIdx].budgeted = cost;
                } else {
                    targetDay.items.push({
                        activityId: activity.id,
                        category: activity.category || 'Actividades',
                        description: activity.title,
                        budgeted: cost,
                        real: 0
                    });
                }
            } else if (existingIdx >= 0) {
                // Si el coste se puso a 0 y no tiene gasto real registrado, lo quitamos del presupuesto diario
                if ((targetDay.items[existingIdx].real || 0) === 0) {
                    targetDay.items.splice(existingIdx, 1);
                } else {
                    targetDay.items[existingIdx].budgeted = 0;
                    targetDay.items[existingIdx].description = activity.title;
                    targetDay.items[existingIdx].category = activity.category || 'Actividades';
                }
            }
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
            // Fallback directo desde localStorage de Dinero si aún no se ha montado la pestaña Dinero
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
                        list.push({ trip: t, item: i, category: c, pending, dueDate: i.dueDate || t.startDate });
                    }
                }));
            });
            return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        }

        /* --------------------- Ciclo de vida --------------------- */
        mountApp() {
            if (this.mounted) return this;
            const shell = window.App;
            if (!shell) {
                console.error('[TripManager] window.App no está disponible');
                return this;
            }
            shell.injectStylesheet(CSS_ID, moduleCSS());
            this.mount.classList.add('tm-root');
            this.mount.innerHTML = `
                <header class="tm-header tm-header-compact" id="tm-detail-topbar" style="display:none">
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

            // REQUISITO 1: Cada vez que se pinche en el menú lateral izquierdo "Viajes",
            // regresar siempre a la pantalla principal de Viajes (Resumen).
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
                try { App.syncTripCommitments(trip.id, pendings); } catch (err) {}
            }
        }

        /* --------------------- Navegación interna --------------------- */
        selectTrip(id) {
            if (id) {
                this.openTripDetail(id);
            } else {
                this.closeTripDetail();
            }
        }

        switchTab(tab) {
            this.state.activeTab = tab;
            this.render();
        }

        openTripDetail(id) {
            this.state.selectedTripId = id;
            this.state.activeTab = 'detail';
            this.state.detailTab = 'config';
            this.state.dailyCatFilter = '';
            this.state.dailyScope = 'day';

            const trip = this.trips.find(t => t.id === id);
            if (trip) {
                this._ensureDays(trip);
                // Si estamos actualmente de viaje, seleccionar por defecto el día de hoy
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
                btn.classList.toggle('active', btn.dataset.tab === this.state.activeTab);
            });
            this.mount.querySelectorAll('.tm-view').forEach(v => {
                v.classList.toggle('active', v.id === 'tm-view-' + this.state.activeTab);
            });
        }

        /* =========================================================
           TAB GLOBAL 1 · RESUMEN
           ========================================================= */
        _filtersBarHTML() {
            const msel = new Intl.DateTimeFormat('es-ES', { month: 'long' });
            const opts = ['<option value="">Todos los meses</option>'].concat(
                this._monthOptions().map(m => {
                    const [y, mm] = m.split('-');
                    const label = TripManager.cap(msel.format(new Date(Number(y), Number(mm) - 1, 1))) + ' ' + y;
                    return `<option value="${m}" ${m === this.state.monthFilter ? 'selected' : ''}>${label}</option>`;
                }));
            return `
            <div class="tm-filterbar">
                <div class="tm-seg" role="group" aria-label="Filtro por estado">
                    <button type="button" class="tm-seg-btn ${this.state.statusFilter === 'proximos' ? 'active' : ''}" data-action="status-filter" data-val="proximos">🧳 Próximos</button>
                    <button type="button" class="tm-seg-btn ${this.state.statusFilter === 'finalizados' ? 'active' : ''}" data-action="status-filter" data-val="finalizados">✅ Finalizados</button>
                </div>
                <select class="tm-select tm-select-sm" data-action="month-filter" aria-label="Filtrar por mes y año">${opts.join('')}</select>
                <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="new-trip" style="margin-left:auto">
                    <i class="fas fa-plus"></i> Nuevo viaje
                </button>
            </div>`;
        }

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
                        <h3>🔔 Resumen de vencimientos</h3>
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
            this.trips.filter(t => this.statusOf(t) !== 'realizado').forEach(t => {
                const days = this.daysUntil(t);
                const pendings = this.upcomingPayments(t);
                const pendingSum = pendings.reduce((s, p) => s + p.pending, 0);
                if (days < 45 && pendingSum > 0) {
                    alerts.push(`<div class="tm-alert tm-alert-danger"><span class="tm-alert-icon">🚨</span><div><strong>«${TripManager.esc(t.name)}»: quedan ${days} días y hay ${TripManager.fmt(pendingSum)} pendientes</strong><span>${pendings.length} reserva(s) por abonar.</span></div></div>`);
                } else if (pendingSum > 0) {
                    alerts.push(`<div class="tm-alert tm-alert-warning"><span class="tm-alert-icon">📌</span><div><strong>«${TripManager.esc(t.name)}»: ${TripManager.fmt(pendingSum)} pendientes</strong><span>Faltan ${days} días para la salida.</span></div></div>`);
                }
            });
            if (!alerts.length) {
                alerts.push(`<div class="tm-alert tm-alert-ok"><span class="tm-alert-icon">✅</span><div><strong>Todo al día</strong><span>No hay pagos urgentes pendientes.</span></div></div>`);
            }
            return alerts.join('');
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
            if (!trips.length) {
                view.innerHTML = this._emptyTripsState();
                return;
            }

            const colMap = new Map();
            trips.forEach(t => {
                (t.categories || []).forEach(c => {
                    if (!colMap.has(c.name)) colMap.set(c.name, { name: c.name, icon: c.icon });
                });
                (t.days || []).forEach(d => (d.items || []).forEach(i => {
                    if (i.category && !colMap.has(i.category)) {
                        colMap.set(i.category, { name: i.category, icon: this._catStyle(i.category).icon });
                    }
                }));
            });
            const cols = [...colMap.values()];
            const cellValue = (trip, catName) => {
                const catSum = (trip.categories || []).filter(c => c.name === catName)
                    .reduce((s, c) => s + c.items.reduce((x, i) => x + (i.total || 0), 0), 0);
                const daySum = (trip.days || []).reduce((s, d) => s + (d.items || [])
                    .filter(i => i.category === catName)
                    .reduce((x, i) => x + (i.budgeted || 0), 0), 0);
                return catSum + daySum;
            };
            const head = `<tr><th>VIAJE</th>${cols.map(c => `<th class="tm-th-num">${c.icon} ${TripManager.esc(c.name)}</th>`).join('')}<th class="tm-th-num">TOTAL</th></tr>`;
            const rows = trips.map(t => {
                const total = this.plannedOf(t);
                return `<tr class="tm-xrow" data-action="open-trip" data-trip="${t.id}" tabindex="0" role="button">
                    <td><strong>${TripManager.esc(t.name)}</strong><br><small class="muted">${TripManager.shortDate(t.startDate)} → ${TripManager.shortDate(t.endDate)}</small></td>
                    ${cols.map(c => { const v = cellValue(t, c.name); return `<td class="tm-td-num${v ? '' : ' tm-zero'}">${v ? TripManager.fmt(v) : '·'}</td>`; }).join('')}
                    <td class="tm-td-num tm-strong">${TripManager.fmt(total)}</td></tr>`;
            }).join('');
            const colTotals = cols.map(c => trips.reduce((s, t) => s + cellValue(t, c.name), 0));
            const grand = trips.reduce((s, t) => s + this.plannedOf(t), 0);
            const foot = `<tr class="tm-xtotal"><td>TOTAL</td>${colTotals.map(v => `<td class="tm-td-num">${TripManager.fmt(v)}</td>`).join('')}<td class="tm-td-num tm-strong">${TripManager.fmt(grand)}</td></tr>`;

            view.innerHTML = `
                <div class="tm-panel" style="padding:6px 0 0;">
                    <div class="tm-xscroll"><table class="tm-xtable"><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div>
                </div>
                <p class="tm-hint">💡 Pincha en un viaje para abrir su configuración, planificación diaria y presupuesto.</p>`;
        }

        /* =========================================================
           MINICALENDARIO INTERACTIVO (Usado en todo el detalle)
           ========================================================= */
        _miniMonth(trip, monthIso) {
            const [y, m] = monthIso.split('-').map(Number);
            const first = new Date(y, m - 1, 1);
            const dim = new Date(y, m, 0).getDate();
            const startW = (first.getDay() + 6) % 7;
            const todayIso = this.today;
            const selIso = this.state.selectedDayIso;

            let cells = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(w => `<span class="tm-cal-dow">${w}</span>`).join('');
            for (let i = 0; i < startW; i++) cells += '<span></span>';
            for (let d = 1; d <= dim; d++) {
                const date = new Date(y, m - 1, d);
                const iso = TripManager.iso(date);
                const inRange = iso >= trip.startDate && iso <= trip.endDate;
                let cls = '';
                let attrs = '';
                if (inRange) {
                    cls = (iso === trip.startDate || iso === trip.endDate) ? 'edge' : 'in';
                    if (iso === todayIso) cls += ' today-trip';
                    if (iso === selIso) cls += ' selected-day';
                    attrs = `data-action="select-cal-day" data-date="${iso}" title="Ir al ${TripManager.shortDate(iso)}"`;
                }
                cells += `<span class="tm-cal-day ${cls}" ${attrs}>${d}</span>`;
            }
            const label = TripManager.cap(new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }));
            return `<div class="tm-mini-cal"><div class="tm-mini-cal-title">${label}</div><div class="tm-cal-grid">${cells}</div></div>`;
        }

        _calHTML(trip, interactiveHint = true) {
            const months = this._tripMonths(trip);
            const isCurrentlyTraveling = this.today >= trip.startDate && this.today <= trip.endDate;
            const cals = `<div class="tm-mini-cal-row">${months.slice(0, 4).map(m => this._miniMonth(trip, m)).join('')}</div>`;
            if (!interactiveHint) return cals;

            const selIdx = (trip.days || []).findIndex(d => d.date === this.state.selectedDayIso);
            const selLabel = selIdx >= 0
                ? `Día ${selIdx + 1} (${TripManager.cap(TripManager.dayShort(this.state.selectedDayIso))})`
                : TripManager.shortDate(trip.startDate);

            return `
            <div class="tm-cal-strip-wrap">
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
            </div>`;
        }

        /* =========================================================
           VISTA DE DETALLE DEL VIAJE
           - Pestañas ARRIBA DEL TODO
           - Configuración y categorías: toda la info del viaje + categorías
             (una sola vez, sin reglas y avisos)
           - Resto de tabs: solo minicalendario arriba + contenido de la tab
           ========================================================= */
        _render_detail() {
            const view = this.mount.querySelector('#tm-view-detail');
            const trip = this.selectedTrip;
            if (!trip) { this.closeTripDetail(); return; }

            this._ensureDays(trip);
            this._getOrCreateDefaultCategories(trip);

            // Asegurar que selectedDayIso sea válido y si estamos de viaje y no se ha tocado, vaya a hoy
            const validDates = new Set(trip.days.map(d => d.date));
            if (!this.state.selectedDayIso || !validDates.has(this.state.selectedDayIso)) {
                this.state.selectedDayIso = (this.today >= trip.startDate && this.today <= trip.endDate)
                    ? this.today
                    : trip.startDate;
            }

            const st = this.statusOf(trip);
            const days = this.daysUntil(trip);
            const totalDays = TripManager.daysBetween(trip.startDate, trip.endDate) + 1;
            const dt = this.state.detailTab || 'config';

            // 1. PESTAÑAS ARRIBA DEL TODO
            const tabsBarHTML = `
                <nav class="tm-subtabs-top" role="tablist">
                    <button type="button" class="tm-subtab ${dt === 'config' ? 'active' : ''}" data-action="detail-tab" data-tab="config">⚙️ Configuración y categorías</button>
                    <button type="button" class="tm-subtab ${dt === 'diario' ? 'active' : ''}" data-action="detail-tab" data-tab="diario">💰 Presupuesto diario</button>
                    <button type="button" class="tm-subtab ${dt === 'actividades' ? 'active' : ''}" data-action="detail-tab" data-tab="actividades">🎯 Planificación diaria</button>
                    <button type="button" class="tm-subtab ${dt === 'documentos' ? 'active' : ''}" data-action="detail-tab" data-tab="documentos">📄 Documentos</button>
                    <button type="button" class="tm-subtab ${dt === 'ahorro' ? 'active' : ''}" data-action="detail-tab" data-tab="ahorro">💶 Ahorro y financiación</button>
                </nav>`;

            // 2. CONTENIDO SEGÚN LA PESTAÑA ACTIVA
            let bodyHTML = '';
            if (dt === 'config') {
                // En Configuración y categorías aparece TODA la información del viaje + categorías (una vez, sin reglas/avisos)
                bodyHTML = `
                    <div class="tm-detail-hero">
                        <div class="tm-detail-hero-cover">
                            <img src="${trip.image}" alt="${TripManager.esc(trip.destination)}" onerror="this.style.display='none'">
                        </div>
                        <div class="tm-detail-hero-body">
                            <div class="tm-detail-kicker">INFORMACIÓN DEL VIAJE · <span class="tm-badge tm-badge-${st}">${this.statusLabel(trip)}</span></div>
                            <h2>${TripManager.esc(trip.name)}</h2>
                            <div class="tm-detail-sub">📍 ${TripManager.esc(trip.destination)}</div>
                            <div class="tm-detail-meta">
                                <span>🗓️ ${TripManager.shortDate(trip.startDate)} → ${TripManager.shortDate(trip.endDate)}</span>
                                <span>⏳ ${st === 'realizado' ? 'Finalizado' : st === 'en-curso' ? '🟢 ¡En curso hoy!' : `Faltan ${days} días`}</span>
                                <span>🧮 ${totalDays} días de viaje</span>
                                <span>👥 ${TripManager.esc((trip.travelers || []).join(', '))}</span>
                                <span>💶 Límite: <strong>${TripManager.fmt(trip.budgetLimit)}</strong></span>
                            </div>
                            ${trip.notes ? `<div class="tm-detail-notes">📝 ${TripManager.esc(trip.notes)}</div>` : ''}
                            ${this._calHTML(trip, false)}
                            <div class="tm-detail-actions">
                                <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="edit-trip">✏️ Editar datos generales</button>
                                <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="delete-trip" style="color:var(--tm-danger)">🗑️ Eliminar viaje</button>
                            </div>
                        </div>
                    </div>

                    <section class="tm-detail-section">
                        <div class="tm-detail-section-head">
                            <h3>🗂️ Categorías y reservas del viaje</h3>
                            <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-custom-category">＋ Nueva categoría</button>
                        </div>
                        <div class="tm-accordion">${this._catAccordionHTML(trip)}</div>
                    </section>`;
            } else if (dt === 'diario') {
                bodyHTML = `
                    ${this._calHTML(trip, true)}
                    ${this._renderDailyBudgetTab(trip)}`;
            } else if (dt === 'actividades') {
                bodyHTML = `
                    ${this._calHTML(trip, true)}
                    ${this._renderDailyPlanningTab(trip)}`;
            } else if (dt === 'documentos') {
                bodyHTML = `
                    ${this._calHTML(trip, true)}
                    ${this._renderDocumentsTab(trip)}`;
            } else if (dt === 'ahorro') {
                bodyHTML = `
                    ${this._calHTML(trip, true)}
                    <section class="tm-detail-section">
                        <h3>💶 Ahorro y financiación del viaje</h3>
                        ${this._privateFundHTML(trip)}
                    </section>`;
            }

            view.innerHTML = tabsBarHTML + bodyHTML;

            // Desplazar automáticamente al día seleccionado en Presupuesto Diario o Planificación Diaria
            if (dt === 'diario' || dt === 'actividades') {
                this._scrollToSelectedDay(dt === 'diario' ? 'day' : 'act', false);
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

        /* --------------------- Categorías (una sola vez, sin duplicados) --------------------- */
        _catAccordionHTML(trip) {
            return (trip.categories || []).map(cat => {
                const catTotal = cat.items.reduce((s, i) => s + (i.total || 0), 0);
                const catPaid = cat.items.reduce((s, i) => s + i.payments.reduce((x, p) => x + p.amount, 0), 0);

                // Sumar también lo presupuestado por día en esta categoría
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
                                ${item.dueDate ? '· 📅 vence ' + TripManager.shortDate(item.dueDate) : ''}</div>
                            <div class="tm-subcat-paid">${itemPaid > 0 ? 'Pagado ' + TripManager.fmt(itemPaid) + ' de ' + TripManager.fmt(item.total) : 'Sin pagos registrados'}</div>
                        </div>
                        <span class="tm-badge tm-badge-${fullyPaid ? 'pagado' : 'pendiente'}">${fullyPaid ? 'Pagado' : 'Pendiente'}</span>
                        <span class="tm-subcat-total">${TripManager.fmt(item.total)}</span>
                        <button type="button" class="tm-pay-arrow" title="Ver / registrar pagos parciales"
                                data-action="payments-modal" data-trip="${trip.id}" data-item="${item.id}">➔</button>
                        <button type="button" class="tm-del" title="Eliminar concepto"
                                data-action="del-cat-item" data-cat="${cat.id}" data-item="${item.id}">✕</button>
                    </div>`;
                }).join('');

                if (dailyItems.length > 0) {
                    rows += dailyItems.map(item => `
                        <div class="tm-subcat-row" style="background: rgba(148,163,184,0.04);">
                            <div class="tm-subcat-info">
                                <div class="tm-subcat-name">📅 ${TripManager.esc(item.description || 'Gasto diario')}</div>
                                <div class="tm-subcat-detail">Presupuesto diario · ${TripManager.shortDate(item.date)}</div>
                                <div class="tm-subcat-paid">${item.real > 0 ? 'Real: ' + TripManager.fmt(item.real) : 'Sin gasto real aún'}</div>
                            </div>
                            <span class="tm-badge tm-badge-${item.real >= item.budgeted && item.real > 0 ? 'pagado' : 'pendiente'}">${item.real >= item.budgeted && item.real > 0 ? 'Realizado' : 'Planificado'}</span>
                            <span class="tm-subcat-total">${TripManager.fmt(item.budgeted)}</span>
                            <span style="width:34px"></span>
                        </div>
                    `).join('');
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
                        ${rows || '<div class="tm-empty" style="padding:12px;">Sin conceptos en esta categoría todavía.</div>'}
                        <div style="padding-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
                            <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-cat-item" data-cat="${cat.id}">＋ Añadir reserva / gasto fijo</button>
                        </div>
                    </div>
                </div>`;
            }).join('');
        }

        /* =========================================================
           PESTAÑA DETALLE 2 · PRESUPUESTO DIARIO
           - Muestra Presupuesto, Real y Queda por día y total
           - Panel derecho: Resumen de categorías filtrable por día y clicable
           ========================================================= */
        _renderDailyBudgetTab(trip) {
            const totalBudgeted = this.dailyBudgetedOf(trip);
            const totalReal = this.dailyRealOf(trip);
            const totalRemain = totalBudgeted - totalReal;

            const selDay = (trip.days || []).find(d => d.date === this.state.selectedDayIso) || trip.days[0];
            const selDayBudgeted = selDay ? selDay.items.reduce((s, i) => s + (i.budgeted || 0), 0) : 0;
            const selDayReal = selDay ? selDay.items.reduce((s, i) => s + (i.real || 0), 0) : 0;
            const selDayRemain = selDayBudgeted - selDayReal;

            // Calcular resumen de categorías según el alcance (día seleccionado o todo el viaje)
            const scopeDays = this.state.dailyScope === 'all'
                ? (trip.days || [])
                : (selDay ? [selDay] : []);

            const catMap = new Map();
            (trip.categories || []).forEach(c => {
                catMap.set(c.name, { name: c.name, icon: c.icon, color: this._catStyle(c.name).color, budgeted: 0, real: 0 });
            });
            scopeDays.forEach(d => {
                (d.items || []).forEach(it => {
                    const name = it.category || 'Otros';
                    if (!catMap.has(name)) {
                        const st = this._catStyle(name);
                        catMap.set(name, { name, icon: st.icon, color: st.color, budgeted: 0, real: 0 });
                    }
                    const entry = catMap.get(name);
                    entry.budgeted += (it.budgeted || 0);
                    entry.real += (it.real || 0);
                });
            });
            const catList = [...catMap.values()].filter(c => c.budgeted > 0 || c.real > 0 || this.state.dailyCatFilter === c.name);

            const catSidebarRows = catList.length ? catList.map(c => {
                const rem = c.budgeted - c.real;
                const pct = c.budgeted > 0 ? Math.min(Math.round((c.real / c.budgeted) * 100), 100) : (c.real > 0 ? 100 : 0);
                const isFiltered = this.state.dailyCatFilter === c.name;
                return `
                <div class="tm-daily-cat-row ${isFiltered ? 'active-filter' : ''}"
                     data-action="toggle-daily-cat-filter" data-cat-name="${TripManager.esc(c.name)}"
                     title="Pincha para filtrar los días por ${TripManager.esc(c.name)}">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                        <span style="font-weight:700;font-size:13px;">${c.icon} ${TripManager.esc(c.name)}</span>
                        <span style="font-size:12px;font-weight:800;color:${rem >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)'}">
                            ${rem >= 0 ? 'Queda ' + TripManager.fmt(rem) : 'Exceso ' + TripManager.fmt(Math.abs(rem))}
                        </span>
                    </div>
                    <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--tm-text-secondary);margin-bottom:5px;">
                        <span>Presup: <strong>${TripManager.fmt(c.budgeted)}</strong></span>
                        <span>Real: <strong>${TripManager.fmt(c.real)}</strong></span>
                    </div>
                    <div class="tm-progress-track" style="height:6px;">
                        <div class="tm-progress-fill ${c.real > c.budgeted ? 'warn' : ''}" style="width:${pct}%;background:${c.color}"></div>
                    </div>
                </div>`;
            }).join('') : `<div class="tm-empty" style="padding:18px 8px;">Sin gastos registrados en ${this.state.dailyScope === 'day' ? 'este día' : 'el viaje'}.</div>`;

            return `
            <section class="tm-detail-section">
                <div class="tm-detail-section-head">
                    <h3>💰 Presupuesto diario</h3>
                    ${this.state.dailyCatFilter ? `
                        <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="clear-daily-cat-filter">
                            ✕ Filtro activo: <strong>${TripManager.esc(this.state.dailyCatFilter)}</strong>
                        </button>` : ''}
                </div>

                <div class="tm-fund-grid" style="margin-bottom:16px;">
                    <div class="tm-fund-card">
                        <small>Presupuesto diario total</small>
                        <strong>${TripManager.fmt(totalBudgeted)}</strong>
                    </div>
                    <div class="tm-fund-card">
                        <small>Gasto real acumulado</small>
                        <strong>${TripManager.fmt(totalReal)}</strong>
                    </div>
                    <div class="tm-fund-card">
                        <small>Queda del presupuesto diario</small>
                        <strong style="color:${totalRemain >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)'}">${TripManager.fmt(totalRemain)}</strong>
                    </div>
                    <div class="tm-fund-card" style="border-color:var(--tm-primary)">
                        <small>Día seleccionado (${selDay ? TripManager.dayShort(selDay.date) : '—'})</small>
                        <strong style="color:${selDayRemain >= 0 ? 'var(--tm-success)' : 'var(--tm-danger)'}">
                            Queda ${TripManager.fmt(selDayRemain)}
                        </strong>
                    </div>
                </div>

                <div class="tm-daily-layout">
                    <div>
                        <div class="tm-carousel" data-carousel="day">
                            <button type="button" class="tm-car-arrow left" data-action="car-prev" data-kind="day" aria-label="Anterior">‹</button>
                            <div class="tm-car-track" id="tm-track-day">${this._daysCarouselInner(trip)}</div>
                            <button type="button" class="tm-car-arrow right" data-action="car-next" data-kind="day" aria-label="Siguiente">›</button>
                        </div>
                        <p class="tm-hint">💡 Los importes de Planificación Diaria se sincronizan aquí automáticamente. También puedes añadir gastos directos (ej. hotel, avión) sin incluirlos en la agenda.</p>
                    </div>

                    <aside class="tm-daily-cat-sidebar">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
                            <h4 style="margin:0;font-size:14px;font-weight:800;">📊 Resumen categorías</h4>
                        </div>
                        <div class="tm-seg" style="width:100%;margin-bottom:12px;">
                            <button type="button" class="tm-seg-btn ${this.state.dailyScope === 'day' ? 'active' : ''}"
                                    data-action="set-daily-scope" data-scope="day" style="flex:1">
                                Día sel. (${selDay ? TripManager.dayShort(selDay.date) : ''})
                            </button>
                            <button type="button" class="tm-seg-btn ${this.state.dailyScope === 'all' ? 'active' : ''}"
                                    data-action="set-daily-scope" data-scope="all" style="flex:1">
                                Todo el viaje
                            </button>
                        </div>
                        ${catSidebarRows}
                        <p style="font-size:11px;color:var(--tm-text-muted);margin:8px 0 0;">
                            Pincha una categoría para filtrar los conceptos del día.
                        </p>
                    </aside>
                </div>
            </section>`;
        }

        _daysCarouselInner(trip) {
            const todayIso = this.today;
            const selIso = this.state.selectedDayIso;
            const catFilter = this.state.dailyCatFilter;

            return (trip.days || []).map((day, di) => {
                const isToday = day.date === todayIso;
                const isSelected = day.date === selIso;
                const b = day.items.reduce((s, i) => s + (i.budgeted || 0), 0);
                const r = day.items.reduce((s, i) => s + (i.real || 0), 0);
                const remain = b - r;

                const indexedItems = day.items.map((it, ii) => ({ it, ii }))
                    .filter(({ it }) => !catFilter || (it.category || 'Otros') === catFilter);

                const rows = indexedItems.map(({ it, ii }) => {
                    const over = (it.real || 0) > (it.budgeted || 0) && (it.real || 0) > 0;
                    const catStyle = this._catStyle(it.category || 'Otros');
                    const descHtml = it.description
                        ? `<span style="font-size:10.5px;color:var(--tm-text-muted);line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">
                            ${TripManager.esc(it.description)}
                           </span>`
                        : '';

                    return `
                    <div class="tm-dline ${over ? 'over' : ''}">
                        <div style="display:flex;flex-direction:column;min-width:0;justify-content:center;">
                            <span class="tm-dline-cat" style="--dot:${catStyle.color}">
                                ${TripManager.esc(it.category || 'Otros')}
                                ${it.activityId ? '<span class="tm-link-tag" title="Conectado con Planificación Diaria">🎯 Plan</span>' : ''}
                            </span>
                            ${descHtml}
                        </div>
                        <input class="tm-input tm-input-xs" type="number" min="0" step="1" inputmode="decimal"
                               value="${it.budgeted}" data-action="day-budgeted" data-day="${di}" data-item="${ii}" title="Presupuestado">
                        <input class="tm-input tm-input-xs ${over ? 'neg' : ''}" type="number" min="0" step="1" inputmode="decimal"
                               value="${it.real}" data-action="day-real" data-day="${di}" data-item="${ii}" title="Gasto real">
                        <button type="button" class="tm-del" data-action="del-expense" data-day="${di}" data-item="${ii}" title="Eliminar">✕</button>
                    </div>`;
                }).join('');

                return `
                <div class="tm-day-card tm-day-card-h ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}"
                     data-day-iso="${day.date}">
                    <div class="tm-day-head" data-action="select-cal-day" data-date="${day.date}">
                        <div class="tm-day-title">
                            ${TripManager.cap(TripManager.longDate(day.date))}
                            ${isToday ? '<span class="tm-today-badge">HOY</span>' : ''}
                            <small>Día ${di + 1}/${trip.days.length}</small>
                        </div>
                    </div>

                    <div class="tm-day-summary-pills">
                        <div class="tm-day-pill"><small>Presup.</small><strong>${TripManager.fmt(b)}</strong></div>
                        <div class="tm-day-pill"><small>Real</small><strong>${TripManager.fmt(r)}</strong></div>
                        <div class="tm-day-pill ${remain >= 0 ? 'pos' : 'neg'}"><small>Queda</small><strong>${TripManager.fmt(remain)}</strong></div>
                    </div>

                    <div class="tm-dline tm-dline-head"><span>Concepto</span><span>Presup.</span><span>Real</span><span></span></div>
                    <div style="flex:1">
                        ${rows || `<div class="tm-empty" style="padding:12px 6px;font-size:12px;">${catFilter ? 'Sin gastos de esta categoría.' : 'Sin gastos este día.'}</div>`}
                    </div>
                    <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-expense" data-day="${di}" style="margin-top:10px;width:100%;justify-content:center;">
                        ＋ Añadir gasto diario
                    </button>
                </div>`;
            }).join('');
        }

        /* =========================================================
           PESTAÑA DETALLE 3 · PLANIFICACIÓN DIARIA
           - SIN precio ni pendiente/pagado
           - Solo Categoría, Descripción, Horario y Notas adicionales
           - Sección de Notas / Consejos del viaje (modal editable)
           ========================================================= */
        _renderDailyPlanningTab(trip) {
            const tipsCount = (trip.planningTips || []).length + (trip.planningNotes && trip.planningNotes.trim() ? 1 : 0);
            return `
            <section class="tm-detail-section">
                <div class="tm-detail-section-head">
                    <h3>🎯 Planificación diaria</h3>
                    <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="open-planning-notes-modal">
                        📝 Notas y consejos del viaje ${tipsCount > 0 ? `(${tipsCount})` : ''}
                    </button>
                </div>

                <div class="tm-carousel" data-carousel="act">
                    <button type="button" class="tm-car-arrow left" data-action="car-prev" data-kind="act" aria-label="Anterior">‹</button>
                    <div class="tm-car-track" id="tm-track-act">${this._activitiesCarouselInner(trip)}</div>
                    <button type="button" class="tm-car-arrow right" data-action="car-next" data-kind="act" aria-label="Siguiente">›</button>
                </div>
                <p class="tm-hint">💡 Si añades un coste al crear o editar una actividad, se enviará directamente al Presupuesto Diario sin mostrarse aquí.</p>
            </section>`;
        }

        _activitiesCarouselInner(trip) {
            const days = trip.days || [];
            if (!days.length) return '<div class="tm-empty" style="padding:10px;">Sin días configurados.</div>';

            const todayIso = this.today;
            const selIso = this.state.selectedDayIso;
            const byDay = {};
            (trip.activities || []).forEach(a => { (byDay[a.day] = byDay[a.day] || []).push(a); });

            return days.map((d, i) => {
                const isToday = d.date === todayIso;
                const isSelected = d.date === selIso;
                const dayActs = (byDay[d.date] || []).slice().sort((a, b) =>
                    String(a.time || '').localeCompare(String(b.time || ''))
                );

                // En Planificación Diaria NO sale precio ni pendiente:
                // solo Categoría, Descripción, Horario opcional y Nota adicional.
                const rows = dayActs.map(a => {
                    const catName = a.category || 'Actividades';
                    const catStyle = this._catStyle(catName);
                    const timeStr = String(a.time || '').trim();
                    return `
                    <div class="tm-act-card-clean" style="--act-color:${catStyle.color}"
                         data-action="edit-activity" data-trip="${trip.id}" data-activity="${a.id}" tabindex="0" role="button">
                        <div class="tm-act-top">
                            <span class="tm-act-cat-pill">${catStyle.icon} ${TripManager.esc(catName)}</span>
                            ${timeStr && timeStr !== '—' ? `<span class="tm-act-time">🕒 ${TripManager.esc(timeStr)}</span>` : ''}
                        </div>
                        <div class="tm-act-desc">${TripManager.esc(a.title)}</div>
                        ${a.notes ? `<div class="tm-act-note">📝 ${TripManager.esc(a.notes)}</div>` : ''}
                    </div>`;
                }).join('');

                return `
                <div class="tm-day-card tm-day-card-h ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}"
                     data-day-iso="${d.date}">
                    <div class="tm-day-head" data-action="select-cal-day" data-date="${d.date}">
                        <div class="tm-day-title">
                            ${TripManager.cap(TripManager.longDate(d.date))}
                            ${isToday ? '<span class="tm-today-badge">HOY</span>' : ''}
                            <small>Día ${i + 1}/${days.length} · ${dayActs.length} actividad(es)</small>
                        </div>
                    </div>
                    <div class="tm-act-list">
                        ${rows || '<div class="tm-empty" style="padding:14px 8px;font-size:12px;">Sin actividades planificadas este día.</div>'}
                    </div>
                    <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" data-action="add-activity" data-day="${d.date}" style="margin-top:10px;width:100%;justify-content:center;">
                        ＋ Añadir actividad
                    </button>
                </div>`;
            }).join('');
        }

        /* =========================================================
           PESTAÑA DETALLE 4 · DOCUMENTOS (Preparado para Google Drive)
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
                            Aquí podrás vincular una carpeta de Google Drive para sincronizar billetes, reservas y seguros automáticamente. De momento puedes adjuntar archivos o enlaces directos.
                        </span>
                    </div>
                    <button type="button" class="tm-btn tm-btn-ghost tm-btn-sm" disabled title="Disponible en una próxima actualización">
                        Conectar Google Drive (Pronto)
                    </button>
                </div>

                <div class="tm-doc-grid">
                    ${docCards || `
                    <div class="tm-empty" style="grid-column:1/-1;background:var(--tm-bg-card);border:1px solid var(--tm-border);border-radius:12px;">
                        <div style="font-size:36px;margin-bottom:8px;">📂</div>
                        <strong>No hay documentos guardados en este viaje</strong>
                        <p style="margin:6px 0 14px;">Guarda tarjetas de embarque, reservas de hotel, pólizas de seguro o enlaces de Drive.</p>
                        <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="add-document-modal">＋ Añadir primer documento</button>
                    </div>`}
                </div>
            </section>`;
        }

        /* =========================================================
           PESTAÑA DETALLE 5 & GLOBAL 3 · AHORRO Y FINANCIACIÓN
           ========================================================= */
        _privateFundHTML(trip) {
            const ts = this._getTripSavingsData();
            const saved = ts.saved;
            const planned = this.plannedOf(trip);
            const paid = this.paidOf(trip);
            const remaining = Math.max(planned - paid, 0);
            const deficit = Math.max(remaining - saved, 0);
            const coverage = remaining > 0 ? Math.min(Math.round(saved / remaining * 100), 999) : 100;
            const fundPct = remaining > 0 ? Math.min(Math.round(Math.min(saved, remaining) / remaining * 100), 100) : 100;

            const daysLeft = Math.max(this.daysUntil(trip), 0);
            const monthsLeft = Math.max(daysLeft / 30, 1);
            const monthlyNeeded = deficit > 0 && daysLeft > 0 ? (deficit / monthsLeft) : 0;

            const tripDues = this.upcomingPayments(trip).map(d => `
                <li>
                    <span>${TripManager.esc(d.item.subcategory)} <span class="muted">(${TripManager.esc(d.category.name)} · vence ${TripManager.shortDate(d.dueDate)})</span></span>
                    <strong style="color:var(--tm-danger)">${TripManager.fmt(d.pending)}</strong>
                </li>`).join('');

            const contribs = [...(ts.contributions || [])].slice(-6).reverse().map(c => `
                <li><span>${TripManager.shortDate(c.date)} · ${TripManager.esc(c.note || 'Aportación')}
                    ${c.payer ? `<span class="muted">(${TripManager.esc(c.payer)})</span>` : ''}</span>
                    <strong style="color:var(--tm-success)">+${TripManager.fmt(c.amount)}</strong></li>`).join('');

            return `
                <div class="tm-fund-grid">
                    <div class="tm-fund-card"><small>Coste total planificado</small><strong>${TripManager.fmt(planned)}</strong></div>
                    <div class="tm-fund-card"><small>Ya pagado / Real</small><strong style="color:var(--tm-success)">${TripManager.fmt(paid)}</strong></div>
                    <div class="tm-fund-card"><small>Restante por pagar</small><strong style="color:var(--tm-danger)">${TripManager.fmt(remaining)}</strong></div>
                    <div class="tm-fund-card"><small>Fondo de ahorro viajes</small><strong style="color:var(--tm-primary)">${TripManager.fmt(saved)}</strong></div>
                </div>

                <div class="tm-panel" style="padding:16px 18px;">
                    <h3 style="font-size:14px;margin:0 0 6px;">Cobertura del fondo de ahorro sobre «${TripManager.esc(trip.name)}»</h3>
                    <div class="tm-fund-bar"><div class="tm-fund-bar-fill" style="width:${fundPct}%"></div></div>
                    <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--tm-text-secondary);flex-wrap:wrap;gap:6px;">
                        <span>${coverage >= 100
                            ? '✅ El fondo de ahorro cubre el 100% de lo pendiente de este viaje'
                            : `El fondo cubre el ${coverage}% de lo pendiente (faltan ${TripManager.fmt(deficit)})`}</span>
                        <span>${TripManager.fmt(Math.min(saved, remaining))} / ${TripManager.fmt(remaining)}</span>
                    </div>
                    ${monthlyNeeded > 0 ? `
                    <div style="margin-top:10px;padding:9px 12px;border-radius:8px;background:rgba(245,158,11,.1);color:#b45309;font-size:12.5px;">
                        💡 Ritmo sugerido: ahorrando <strong>${TripManager.fmt(monthlyNeeded)}/mes</strong> durante los próximos ${daysLeft} días cubrirás todo el viaje sin descuadrar la cuenta común.
                    </div>` : ''}
                    <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;">
                        <button type="button" class="tm-btn tm-btn-primary tm-btn-sm" data-action="contribution-modal">＋ Registrar aportación al fondo</button>
                    </div>
                </div>

                <div class="tm-two-col">
                    <div class="tm-panel" style="padding:16px 18px;">
                        <h3 style="font-size:14px;margin:0 0 8px;">📆 Pendiente de abonar en este viaje</h3>
                        <ul class="tm-list">${tripDues || '<li><span class="muted">✅ Todas las reservas de este viaje están pagadas.</span></li>'}</ul>
                    </div>
                    <div class="tm-panel" style="padding:16px 18px;">
                        <h3 style="font-size:14px;margin:0 0 8px;">💰 Últimas aportaciones al fondo</h3>
                        <ul class="tm-list">${contribs || '<li><span class="muted">Sin aportaciones registradas todavía.</span></li>'}</ul>
                    </div>
                </div>`;
        }

        _render_ahorro() {
            const view = this.mount.querySelector('#tm-view-ahorro');
            const ts = this._getTripSavingsData();
            const saved = ts.saved;
            const goal = ts.goalTotal;
            const pct = goal ? Math.min(Math.round(saved / goal * 100), 100) : 0;
            const totalPlanned = this.trips.reduce((s, t) => s + this.spentPlannedOf(t), 0);
            const totalPaid = this.trips.reduce((s, t) => s + this.paidOf(t), 0);
            const dues = this.upcomingPayments();

            const contribs = [...(ts.contributions || [])].reverse().map(c => `
                <li><span>${TripManager.shortDate(c.date)} · ${TripManager.esc(c.note || 'Aportación')}
                    ${c.payer ? `<span class="muted">(${TripManager.esc(c.payer)})</span>` : ''}</span>
                    <strong style="color:var(--tm-success)">+${TripManager.fmt(c.amount)}</strong></li>`).join('');

            const dueRows = dues.map(d => `
                <li><span>${TripManager.esc(d.item.subcategory)} <span class="muted">· ${TripManager.esc(d.trip.name)}</span></span>
                    <strong style="white-space:nowrap">${TripManager.fmt(d.pending)} <span class="muted">(${TripManager.shortDate(d.dueDate)})</span></strong></li>`).join('');

            view.innerHTML = `
                <div class="tm-panel tm-save-hero">
                    <div style="font-size:12px;text-transform:uppercase;letter-spacing:.6px;color:var(--tm-text-muted)">Fondo de ahorro conjunto para viajes</div>
                    <div class="tm-big">${TripManager.fmt(saved)} ${goal > 0 ? `<span style="font-size:16px;color:var(--tm-text-muted)">/ ${TripManager.fmt(goal)}</span>` : ''}</div>
                    ${goal > 0 ? `
                    <div class="tm-save-bar"><div class="tm-save-bar-fill" style="width:${pct}%"></div></div>
                    <div style="font-size:12.5px;color:var(--tm-text-secondary)">${pct}% del objetivo alcanzado · faltan ${TripManager.fmt(Math.max(goal - saved, 0))}</div>` : ''}
                    <div style="display:flex;gap:14px;justify-content:center;margin-top:16px;flex-wrap:wrap">
                        <button type="button" class="tm-btn tm-btn-primary" data-action="contribution-modal">＋ Registrar aportación</button>
                    </div>
                </div>
                <div class="tm-two-col">
                    <div class="tm-panel">
                        <h3>🏦 Financiación global de viajes</h3>
                        <ul class="tm-list">
                            <li><span>Total planificado (todos los viajes)</span><strong>${TripManager.fmt(totalPlanned)}</strong></li>
                            <li><span>Total ya pagado</span><strong style="color:var(--tm-success)">${TripManager.fmt(totalPaid)}</strong></li>
                            <li><span>Restante por financiar</span><strong style="color:var(--tm-danger)">${TripManager.fmt(Math.max(totalPlanned - totalPaid, 0))}</strong></li>
                            <li><span>Ahorro disponible en fondo</span><strong>${TripManager.fmt(saved)}</strong></li>
                            <li><span>Cobertura del ahorro sobre el restante</span>
                                <strong>${totalPlanned - totalPaid > 0 ? Math.round(Math.min(saved / (totalPlanned - totalPaid), 1) * 100) : 100}%</strong></li>
                        </ul>
                    </div>
                    <div class="tm-panel">
                        <h3>📆 Próximos vencimientos de pago</h3>
                        <ul class="tm-list">${dueRows || '<li><span class="muted">No hay vencimientos programados.</span></li>'}</ul>
                    </div>
                </div>
                <div class="tm-panel" style="margin-top:18px;">
                    <h3>💰 Historial de aportaciones</h3>
                    <ul class="tm-list">${contribs || '<li><span class="muted">Sin aportaciones todavía.</span></li>'}</ul>
                </div>`;
        }

        /* =========================================================================
           MODALES (Actividad, Gasto Diario, Notas/Consejos, Documentos, Pagos)
           ========================================================================= */
        openModal(title, subtitle, bodyHTML, large = false) {
            const overlay = this.mount.querySelector('#tm-modal-overlay');
            const modalBox = overlay.querySelector('.tm-modal');
            modalBox.classList.toggle('tm-modal-lg', !!large);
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
            const overlay = this.mount && this.mount.querySelector('#tm-modal-overlay');
            if (overlay) { overlay.classList.remove('active'); overlay.setAttribute('aria-hidden', 'true'); }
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
                this._schedulePersist();
            });

            tbody.addEventListener('click', (e) => {
                const delBtn = e.target.closest('[data-tip-del]');
                if (delBtn) {
                    const idx = parseInt(delBtn.dataset.tipDel, 10);
                    trip.planningTips.splice(idx, 1);
                    tbody.innerHTML = renderTableRows();
                    this._schedulePersist();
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
                this._schedulePersist();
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
                    this._schedulePersist();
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

        /* --- Modal para añadir línea directa en Presupuesto Diario --- */
        _openAddLineModal(trip, dayIdx) {
            const catNames = [...new Set((trip.categories || []).map(c => c.name).concat(Object.keys(CATEGORY_META)))];
            const opts = catNames.map(name => {
                const st = this._catStyle(name);
                return `<option value="${TripManager.esc(name)}">${st.icon} ${TripManager.esc(name)}</option>`;
            }).join('');

            this.openModal(
                '➕ Añadir gasto al presupuesto diario',
                `${TripManager.cap(TripManager.longDate(trip.days[dayIdx].date))}`,
                `<form id="tm-add-line-form">
                    <div class="tm-form-grid">
                        <div class="tm-field"><label>Categoría</label>
                            <select class="tm-input" id="al-cat">${opts}<option value="__custom__">+ Otra…</option></select>
                        </div>
                        <div class="tm-field" id="al-custom-wrap" style="display:none">
                            <label>Nueva categoría</label>
                            <input class="tm-input" id="al-custom" placeholder="Ej. Souvenirs">
                        </div>
                        <div class="tm-field full"><label>Descripción / Concepto *</label>
                            <input class="tm-input" id="al-desc" required placeholder="Ej. Noche de hotel, Vuelo, Cena, Metro...">
                        </div>
                        <div class="tm-field"><label>Presupuesto (€)</label>
                            <input class="tm-input" id="al-budgeted" type="number" min="0" step="0.01" value="0">
                        </div>
                        <div class="tm-field"><label>Gasto real (€)</label>
                            <input class="tm-input" id="al-real" type="number" min="0" step="0.01" value="0">
                        </div>
                        <div class="tm-field full" style="background:rgba(148,163,184,.08);padding:10px 12px;border-radius:8px;">
                            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;text-transform:none;font-size:12.5px;color:var(--tm-text);">
                                <input type="checkbox" id="al-include-plan">
                                Incluir también en Planificación Diaria (desmarcado por defecto para hotel, avión o gastos sueltos)
                            </label>
                        </div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">✔ Añadir gasto</button>
                    </div>
                </form>`
            );

            const form = this.mount.querySelector('#tm-add-line-form');
            const catSel = form.querySelector('#al-cat');
            const customWrap = form.querySelector('#al-custom-wrap');
            catSel.addEventListener('change', () => {
                customWrap.style.display = catSel.value === '__custom__' ? '' : 'none';
            });

            form.addEventListener('submit', (e) => {
                e.preventDefault();
                let cat = catSel.value;
                if (cat === '__custom__') cat = form.querySelector('#al-custom').value.trim();
                if (!cat) { this._toast('Indica una categoría', 'error'); return; }

                const desc = form.querySelector('#al-desc').value.trim() || cat;
                const budgeted = Math.max(parseFloat(form.querySelector('#al-budgeted').value) || 0, 0);
                const real = Math.max(parseFloat(form.querySelector('#al-real').value) || 0, 0);
                const includePlan = form.querySelector('#al-include-plan').checked;

                let activityId = null;
                if (includePlan) {
                    activityId = TripManager.uid('act');
                    trip.activities.push({
                        id: activityId,
                        day: trip.days[dayIdx].date,
                        category: cat,
                        title: desc,
                        time: '—',
                        location: '',
                        cost: budgeted,
                        payer: this._getProfiles()[0] || 'Nena',
                        notes: '',
                        paid: real > 0
                    });
                }

                trip.days[dayIdx].items.push({
                    activityId,
                    category: cat,
                    description: desc,
                    budgeted,
                    real
                });

                this._syncTripToBridge(trip);
                this._schedulePersist();
                this.closeModal();
                this._render_detail();
                this._toast(`«${desc}» añadido al presupuesto diario`);
            });
        }

        /* --- Modal para añadir/editar actividad en Planificación Diaria (conecta con Presupuesto Diario) --- */
        _openActivityFormModal(trip, dayIso, activityId) {
            const existing = activityId ? (trip.activities || []).find(a => a.id === activityId) : null;
            const isEdit = !!existing;
            const catNames = [...new Set((trip.categories || []).map(c => c.name).concat(Object.keys(CATEGORY_META)))];
            const currentCat = (existing && existing.category) || 'Actividades';
            const catOpts = catNames.map(name => {
                const st = this._catStyle(name);
                return `<option value="${TripManager.esc(name)}" ${currentCat === name ? 'selected' : ''}>${st.icon} ${TripManager.esc(name)}</option>`;
            }).join('');

            this.openModal(
                isEdit ? '✏️ Editar actividad' : '➕ Nueva actividad en planificación',
                TripManager.cap(TripManager.longDate(dayIso)),
                `<form id="tm-act-form">
                    <div class="tm-form-grid">
                        <div class="tm-field"><label>Categoría *</label>
                            <select class="tm-input" id="ac-cat">${catOpts}</select></div>
                        <div class="tm-field"><label>Horario (opcional)</label>
                            <input class="tm-input" id="ac-time"
                                   value="${existing && existing.time !== '—' ? TripManager.esc(existing.time || '') : ''}"
                                   placeholder="Ej. 10:00"></div>
                        <div class="tm-field full"><label>Descripción / Actividad *</label>
                            <input class="tm-input" id="ac-title" required
                                   value="${existing ? TripManager.esc(existing.title) : ''}"
                                   placeholder="Ej. Vuelo Madrid - Roma, Visita Coliseo, Cena Trastevere..."></div>
                        <div class="tm-field full"><label>Notas o texto adicional</label>
                            <textarea class="tm-input" id="ac-notes" rows="2" placeholder="Detalles, código de reserva, consejos...">${existing ? TripManager.esc(existing.notes || '') : ''}</textarea></div>
                        <div class="tm-field full" style="background:rgba(37,99,235,.06);border:1px solid rgba(37,99,235,.2);padding:10px 12px;border-radius:8px;">
                            <label for="ac-cost" style="color:var(--tm-primary);">💶 Coste estimado para Presupuesto Diario (€) (opcional)</label>
                            <input class="tm-input" id="ac-cost" type="number" min="0" step="0.01"
                                   value="${existing ? (existing.cost || 0) : 0}">
                            <small style="display:block;margin-top:4px;color:var(--tm-text-secondary);font-size:11.5px;">
                                Este importe se enviará directamente al <strong>Presupuesto Diario</strong> y no se mostrará en Planificación Diaria.
                            </small>
                        </div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
                        ${isEdit ? '<button type="button" class="tm-btn tm-btn-ghost" id="ac-del" style="margin-right:auto;color:var(--tm-danger)">🗑️ Eliminar</button>' : ''}
                        <button type="button" class="tm-btn tm-btn-ghost" data-action="close-modal">Cancelar</button>
                        <button type="submit" class="tm-btn tm-btn-primary">💾 Guardar</button>
                    </div>
                </form>`
            );

            const form = this.mount.querySelector('#tm-act-form');
            const delBtn = form.querySelector('#ac-del');
            if (delBtn) {
                delBtn.addEventListener('click', () => {
                    trip.activities = (trip.activities || []).filter(a => a.id !== activityId);
                    this._removeActivityFromDailyBudget(trip, activityId);
                    this._syncTripToBridge(trip);
                    this._schedulePersist();
                    this.closeModal();
                    this._render_detail();
                    this._toast('Actividad eliminada de planificación y presupuesto');
                });
            }

            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const title = form.querySelector('#ac-title').value.trim();
                if (!title) { this._toast('La descripción es obligatoria', 'error'); return; }

                const payload = {
                    day: dayIso,
                    category: form.querySelector('#ac-cat').value,
                    title,
                    time: form.querySelector('#ac-time').value.trim() || '—',
                    location: existing ? (existing.location || '') : '',
                    cost: Math.max(parseFloat(form.querySelector('#ac-cost').value) || 0, 0),
                    payer: existing ? existing.payer : (this._getProfiles()[0] || 'Nena'),
                    notes: form.querySelector('#ac-notes').value.trim(),
                    paid: existing ? !!existing.paid : false
                };

                if (!trip.activities) trip.activities = [];
                let savedAct;
                if (isEdit) {
                    Object.assign(existing, payload);
                    savedAct = existing;
                } else {
                    savedAct = { id: TripManager.uid('act'), ...payload };
                    trip.activities.push(savedAct);
                }

                // Sincronizar automáticamente con Presupuesto Diario
                this._syncActivityToDailyBudget(trip, savedAct);
                this._syncTripToBridge(trip);
                this._schedulePersist();
                this.closeModal();
                this._render_detail();
                this._toast(isEdit ? 'Actividad actualizada' : 'Actividad añadida');
            });
        }

        openActivityModal(tripId, actId) {
            const trip = this.trips.find(t => t.id === tripId);
            const act = trip && trip.activities.find(a => a.id === actId);
            if (!act) return;
            this._openActivityFormModal(trip, act.day, act.id);
        }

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
                    this._schedulePersist();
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
                this._schedulePersist();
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
            this._schedulePersist();

            this.closeModal();
            this.render();
            this._toast(`Pago de ${TripManager.fmt(amount)} registrado en «${found.item.subcategory}»`);
            if (this.onChange) this.onChange(found.trip);
        }

        openEditTripModal() {
            const trip = this.selectedTrip;
            if (!trip) return;
            this.openModal(
                '✏️ Editar datos generales',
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
                            <textarea class="tm-input" id="et-notes" rows="3">${TripManager.esc(trip.notes || '')}</textarea></div>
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
            this._schedulePersist();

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
                this._schedulePersist();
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
                planningNotes: ''
            };

            this.data.trips.push(newTrip);
            this._syncTripToBridge(newTrip);
            this._schedulePersist();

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
                        this.data.savings.contributions.push({
                            amount,
                            date: f.elements['nc-date'].value,
                            payer: f.elements['nc-payer'].value,
                            note: f.elements['nc-note'].value.trim() || 'Aportación'
                        });
                        this._schedulePersist();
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
            const track = this.mount.querySelector('#tm-track-' + kind);
            if (!track) return;
            const card = track.querySelector('.tm-day-card');
            const step = card ? card.offsetWidth + 14 : 350;
            track.scrollTo({
                left: Math.max(0, Math.min(track.scrollLeft + dir * step, track.scrollWidth - track.clientWidth)),
                behavior: 'smooth'
            });
        }

        _onClick(e) {
            const tabBtn = e.target.closest('.tm-tab');
            if (tabBtn) { this.switchTab(tabBtn.dataset.tab); return; }

            const el = e.target.closest('[data-action]');
            if (!el) return;
            const action = el.dataset.action;

            switch (action) {
                case 'open-trip':
                    this.openTripDetail(el.dataset.trip);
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
                        const kind = this.state.detailTab === 'diario' ? 'day' : (this.state.detailTab === 'actividades' ? 'act' : null);
                        if (kind) this._scrollToSelectedDay(kind, true);
                    }
                    break;
                }
                case 'set-daily-scope': {
                    this.state.dailyScope = el.dataset.scope || 'day';
                    this._render_detail();
                    break;
                }
                case 'toggle-daily-cat-filter': {
                    const cname = el.dataset.catName;
                    this.state.dailyCatFilter = (this.state.dailyCatFilter === cname) ? '' : cname;
                    this._render_detail();
                    break;
                }
                case 'clear-daily-cat-filter': {
                    this.state.dailyCatFilter = '';
                    this._render_detail();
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
                        this._schedulePersist();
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
                    if (['config', 'diario', 'actividades', 'documentos', 'ahorro'].includes(tab)) {
                        this.state.detailTab = tab;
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
                case 'add-document-modal': {
                    const trip = this.selectedTrip;
                    if (trip) this._openAddDocumentModal(trip);
                    break;
                }
                case 'del-document': {
                    const trip = this.selectedTrip;
                    if (!trip || !Array.isArray(trip.documents)) break;
                    trip.documents = trip.documents.filter(d => d.id !== el.dataset.doc);
                    this._schedulePersist();
                    this._render_detail();
                    this._toast('Documento eliminado');
                    break;
                }
                case 'add-activity': {
                    const trip = this.selectedTrip;
                    if (!trip) break;
                    this._openActivityFormModal(trip, el.dataset.day, null);
                    break;
                }
                case 'edit-activity': {
                    const trip = this.selectedTrip;
                    const act = trip && (trip.activities || []).find(a => a.id === el.dataset.activity);
                    if (act) this._openActivityFormModal(trip, act.day, act.id);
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
                    this._openAddLineModal(trip, dayIdx);
                    break;
                }
                case 'del-expense': {
                    const trip = this.selectedTrip;
                    if (trip) {
                        const day = trip.days[+el.dataset.day];
                        const removed = day && day.items.splice(+el.dataset.item, 1)[0];
                        if (removed && removed.activityId) {
                            // Si estaba enlazado a una actividad, ponemos el coste de esa actividad a 0
                            const linkedAct = (trip.activities || []).find(a => a.id === removed.activityId);
                            if (linkedAct) linkedAct.cost = 0;
                        }
                        this._syncTripToBridge(trip);
                        this._schedulePersist();
                        this._render_detail();
                    }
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
            const day = trip.days[+el.dataset.day];
            const item = day && day.items[+el.dataset.item];
            if (!item) return;

            const val = Math.max(parseFloat(el.value) || 0, 0);
            if (el.dataset.action === 'day-budgeted') {
                item.budgeted = val;
                if (item.activityId) {
                    const linkedAct = (trip.activities || []).find(a => a.id === item.activityId);
                    if (linkedAct) linkedAct.cost = val;
                }
            } else {
                item.real = val;
            }

            // Actualizar KPIs de la tarjeta del día sin perder el foco del input
            const card = el.closest('.tm-day-card');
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
                const line = el.closest('.tm-dline');
                if (line) {
                    const isOver = (item.real || 0) > (item.budgeted || 0) && (item.real || 0) > 0;
                    line.classList.toggle('over', isOver);
                    const realInput = line.querySelector('[data-action="day-real"]');
                    if (realInput) realInput.classList.toggle('neg', isOver);
                }
            }

            this._syncTripToBridge(trip);
            this._schedulePersist();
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