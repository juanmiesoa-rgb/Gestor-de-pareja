/* =============================================================================
   DATA-SERVICE.JS · Cloud Firestore en tiempo real + Offline automático
   ============================================================================= */
const DataService = (function () {
    'use strict';

    const HOUSEHOLD_ID = 'hogar_principal';
    const DEBOUNCE_MS = 600;

    const MODULE_BY_KEY = {
        'finanzas_data':         'app',
        'finanzas_dinero_v2':    'dinero',
        'finanzas_ingresos_v11': 'ingresos',
        'finanzas_viajes_v2':    'viajes'
    };
    const KEY_BY_MODULE = Object.fromEntries(Object.entries(MODULE_BY_KEY).map(([k, v]) => [v, k]));

    const pending = {};
    const timers = {};
    const unsubscribers = [];
    const listeners = [];
    const status = { connected: false, lastSync: null, lastError: null, syncing: false, phase: 'idle' };
    let isFirstReadComplete = false;

    function getModulesCollection() {
        return firebase.firestore()
            .collection('hogares')
            .doc(HOUSEHOLD_ID)
            .collection('modulos');
    }

    async function init() {
        status.phase = 'connecting';
        emit();

        try {
            const db = firebase.firestore();
            // Activar caché offline persistente (ignora si ya estaba activa o en pestaña duplicada)
            try { await db.enablePersistence({ synchronizeTabs: true }); } catch (e) {}

            const success = await refreshFromServer();
            if (success) {
                isFirstReadComplete = true;
                startRealtimeListeners();
            }
            return success;
        } catch (e) {
            console.error('[DataService] Error iniciando Firestore:', e);
            status.connected = false;
            status.lastError = e.message || String(e);
            status.phase = 'error';
            emit();
            return false;
        }
    }

    async function refreshFromServer() {
        try {
            status.syncing = true;
            status.phase = 'reading';
            emit();

            const snap = await getModulesCollection().get();
            let anyChange = false;

            snap.forEach(doc => {
                const key = KEY_BY_MODULE[doc.id];
                if (!key) return;
                const incoming = JSON.stringify(doc.data());
                const local = localStorage.getItem(key);
                if (local !== incoming) {
                    try { localStorage.setItem(key, incoming); } catch (e) {}
                    anyChange = true;
                }
            });

            status.connected = true;
            status.lastSync = Date.now();
            status.lastError = null;
            status.phase = 'connected';

            if (anyChange) {
                document.dispatchEvent(new CustomEvent('app:data-refreshed'));
            }
            return true;
        } catch (e) {
            console.warn('[DataService] Error leyendo Firestore:', e);
            status.connected = false;
            status.lastError = e.message || String(e);
            status.phase = 'error';
            return false;
        } finally {
            status.syncing = false;
            emit();
        }
    }

    function startRealtimeListeners() {
        // Limpiar escuchas previas si existieran
        while (unsubscribers.length) {
            const unsub = unsubscribers.pop();
            try { unsub(); } catch (e) {}
        }

        const unsub = getModulesCollection().onSnapshot(
            (snapshot) => {
                let anyRemoteChange = false;
                snapshot.docChanges().forEach(change => {
                    // Ignorar escrituras locales pendientes propias para evitar bucles
                    if (change.doc.metadata.hasPendingWrites) return;
                    const key = KEY_BY_MODULE[change.doc.id];
                    if (!key) return;
                    const incoming = JSON.stringify(change.doc.data());
                    const local = localStorage.getItem(key);
                    if (local !== incoming) {
                        try { localStorage.setItem(key, incoming); } catch (e) {}
                        anyRemoteChange = true;
                    }
                });

                status.connected = true;
                status.lastSync = Date.now();
                status.lastError = null;
                status.phase = 'connected';
                emit();

                if (anyRemoteChange) {
                    document.dispatchEvent(new CustomEvent('app:data-refreshed'));
                }
            },
            (err) => {
                console.warn('[DataService] Error en tiempo real:', err);
                status.connected = false;
                status.lastError = err.message || String(err);
                status.phase = 'disconnected';
                emit();
            }
        );

        unsubscribers.push(unsub);
    }

    function loadStored(key, defaults) {
        const clone = o => o ? JSON.parse(JSON.stringify(o)) : o;
        try {
            const raw = localStorage.getItem(key);
            if (raw) {
                const parsed = JSON.parse(raw);
                return (defaults && typeof defaults === 'object' && !Array.isArray(defaults))
                    ? Object.assign(clone(defaults), parsed) : parsed;
            }
        } catch (e) {}
        return clone(defaults);
    }

    function saveStored(key, value) {
        if (!isFirstReadComplete) {
            console.warn('[DataService] Guardado bloqueado hasta completar lectura inicial.');
            return;
        }

        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}

        const module = MODULE_BY_KEY[key];
        if (!module) return;

        pending[module] = value;
        clearTimeout(timers[module]);
        timers[module] = setTimeout(() => flushOne(module), DEBOUNCE_MS);
    }

    async function flushOne(module) {
        if (!pending[module]) return;
        const data = pending[module];
        delete pending[module];

        try {
            status.syncing = true;
            status.phase = 'writing';
            emit();

            // Limpiar valores undefined que Firestore no admite
            const cleanPayload = JSON.parse(JSON.stringify(data));
            await getModulesCollection().doc(module).set(cleanPayload);

            status.connected = true;
            status.lastSync = Date.now();
            status.lastError = null;
            status.phase = 'connected';
        } catch (e) {
            console.warn('[DataService] Error guardando en Firestore (' + module + '):', e);
            status.connected = false;
            status.lastError = e.message || String(e);
            status.phase = 'disconnected';
            pending[module] = data;
        } finally {
            status.syncing = false;
            emit();
        }
    }

    async function flush() {
        if (!isFirstReadComplete) return;
        await Promise.all(Object.keys(pending).map(m => flushOne(m)));
    }

    function getStatus() {
        return Object.assign({}, status, { pendingModules: Object.keys(pending) });
    }

    function onStatusChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

    function emit() {
        const s = getStatus();
        listeners.forEach(fn => { try { fn(s); } catch (e) {} });
        if (window.App && typeof App.updateSyncBadge === 'function') App.updateSyncBadge(s);
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush().catch(() => {});
    });

    window.addEventListener('online', () => {
        status.phase = 'connected';
        status.connected = true;
        status.lastError = null;
        emit();
        flush().catch(() => {});
    });

    window.addEventListener('offline', () => {
        status.connected = false;
        status.lastError = 'Sin conexión (guardando en local)';
        status.phase = 'disconnected';
        emit();
    });

    return {
        init, loadStored, saveStored, flush,
        getStatus, onStatusChange, forceRefresh: refreshFromServer
    };
})();

window.DataService = DataService;