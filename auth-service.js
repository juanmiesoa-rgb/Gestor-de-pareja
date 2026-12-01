/* =============================================================================
   AUTH-SERVICE.JS · Firebase Authentication (Google Sign-In)
   ============================================================================= */
const AuthService = (function () {
    'use strict';

    // ⚠️ PEGA AQUÍ TUS 6 LÍNEAS DE firebaseConfig (Paso 1)
    const FIREBASE_CONFIG = {
        apiKey: "AIzaSyAYc4CUeST8C4Ier1FBW3IjJ82YCIZU1KY",
  	authDomain: "finanzasplus-224ba.firebaseapp.com",
 	projectId: "finanzasplus-224ba",
 	storageBucket: "finanzasplus-224ba.firebasestorage.app",
	messagingSenderId: "2772702209",
 	appId: "1:2772702209:web:ab482404c43d861f3a1c00"
    };

    const ALLOWED_EMAILS = [
        'juanmi.sexto.a@gmail.com',
        'amcarranza216@gmail.com'
    ];

    let currentUser = null;
    let currentIdToken = null;
    let initialized = false;
    const listeners = [];

    function isEmailAllowed(email) {
        if (!email) return false;
        return ALLOWED_EMAILS.includes(String(email).toLowerCase().trim());
    }

    function ensureFirebaseApp() {
        if (!window.firebase) {
            throw new Error('SDK de Firebase no cargado en index.html');
        }
        if (!firebase.apps.length) {
            firebase.initializeApp(FIREBASE_CONFIG);
        }
    }

    function emit() {
        const payload = { user: currentUser, signedIn: isSignedIn() };
        listeners.forEach(fn => { try { fn(payload); } catch (e) {} });
        if (window.App && typeof App.updateAuthUI === 'function') App.updateAuthUI(payload);
    }

    function renderButton() {
        const btnContainer = document.getElementById('gsiButton');
        if (!btnContainer || btnContainer.dataset.rendered === '1') return;
        btnContainer.dataset.rendered = '1';
        btnContainer.innerHTML = `
            <button type="button" id="firebaseGoogleBtn" style="
                display:inline-flex;align-items:center;gap:12px;
                background:#fff;color:#1f2937;border:1px solid #d1d5db;
                border-radius:999px;padding:10px 22px;font-size:14px;font-weight:600;
                cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.08);">
                <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" width="18" height="18" alt="Google">
                <span>Continuar con Google</span>
            </button>
        `;
        document.getElementById('firebaseGoogleBtn').addEventListener('click', signIn);
    }

    function init() {
        return new Promise((resolve, reject) => {
            try {
                ensureFirebaseApp();
                renderButton();

                if (initialized) return resolve();
                initialized = true;

                let firstResolveDone = false;
                firebase.auth().onAuthStateChanged(async (user) => {
                    if (user && user.email) {
                        if (!isEmailAllowed(user.email)) {
                            await firebase.auth().signOut();
                            currentUser = null;
                            currentIdToken = null;
                            showError('La cuenta ' + user.email + ' no está autorizada.');
                            showLogin();
                            emit();
                        } else {
                            currentIdToken = await user.getIdToken();
                            currentUser = {
                                uid: user.uid,
                                email: user.email,
                                name: user.displayName || user.email,
                                picture: user.photoURL || ''
                            };
                            hideLogin();
                            showError('');
                            emit();
                        }
                    } else {
                        currentUser = null;
                        currentIdToken = null;
                        emit();
                    }

                    if (!firstResolveDone) {
                        firstResolveDone = true;
                        resolve();
                    }
                });
            } catch (e) {
                reject(e);
            }
        });
    }

    async function signIn() {
        try {
            ensureFirebaseApp();
            const provider = new firebase.auth.GoogleAuthProvider();
            provider.setCustomParameters({ prompt: 'select_account' });
            await firebase.auth().signInWithPopup(provider);
        } catch (e) {
            console.error('[AuthService] Error en login con Google:', e);
            showError('No se pudo iniciar sesión: ' + (e.message || 'error desconocido'));
        }
    }

    async function signOut() {
        currentUser = null;
        currentIdToken = null;
        try { await firebase.auth().signOut(); } catch (e) {}
        showLogin();
        emit();
    }

    function requestReauth() {
        signOut();
        showError('Sesión expirada. Por favor, vuelve a iniciar sesión.');
    }

    function getIdToken() { return currentIdToken || null; }
    function getUser() { return currentUser; }
    function isSignedIn() { return !!currentUser; }
    function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }
    function showLogin() { const el = document.getElementById('authOverlay'); if (el) el.classList.add('active'); }
    function hideLogin() { const el = document.getElementById('authOverlay'); if (el) el.classList.remove('active'); }
    function showError(msg) { const el = document.getElementById('authError'); if (el) el.textContent = msg || ''; }

    return {
        init, signIn, signOut, requestReauth, getIdToken, getUser,
        isSignedIn, onChange, showLogin, hideLogin, showError,
        isEmailAllowed, config: FIREBASE_CONFIG
    };
})();

window.AuthService = AuthService;