/*
 * Configuration globale de l'application.
 *
 * Deux sources de données (voir services/data.js et services/api.js) :
 *  - le BACKEND PHP (mode par défaut) : l'API est à <racine du site>/backend/api ; au démarrage, GET /config fournit la date du
 *    jour du serveur, l'année et le semestre, l'identité de l'établissement… (source unique de vérité) ;
 *  - le mode SIMULÉ (démonstration sans serveur) : données de assets/mock/*.json + localStorage. Activation : ouvrir une page
 *    avec ?mock=1 (retour au backend : ?mock=0), ou localStorage 'school:mode' = 'mock'.
 */

// Racine du projet, déduite de l'emplacement de ce fichier (assets/js/config.js) :
// fonctionne quelle que soit la profondeur de la page qui l'importe.
export const ROOT = new URL('../../', import.meta.url).href;

/** URL absolue d'un chemin relatif à la racine du projet (ex. url('assets/mock/users.json')). */
export function url(path) {
    return new URL(path, ROOT).href;
}

const browser = typeof window !== 'undefined' && typeof localStorage !== 'undefined';
function chosenMode() {
    if (globalThis.SCHOOL_MODE) return globalThis.SCHOOL_MODE; // tests (Node)
    if (!browser) return 'api';
    try {
        const asked = new URLSearchParams(window.location.search).get('mock');
        if (asked === '1') localStorage.setItem('school:mode', 'mock');
        if (asked === '0') localStorage.removeItem('school:mode');
        return localStorage.getItem('school:mode') === 'mock' ? 'mock' : 'api';
    } catch {
        return 'api';
    }
}

const mode = chosenMode();

export const config = {
    APP_NAME: 'Suivi Académique',
    DEPARTMENT: 'Département Informatique',

    // true : les services lisent assets/mock/*.json (+ localStorage pour les écritures) ; false : ils appellent le backend PHP
    USE_MOCK: mode === 'mock',
    API_BASE_URL: globalThis.SCHOOL_API_BASE ?? url('backend/api'),

    // Date « d'aujourd'hui » : simulée en mode mock pour que le jeu de données reste cohérent ; avec le backend,
    // c'est la date du serveur (SERVER_TODAY, reçue de GET /config : réelle en production, simulée en démonstration).
    MOCK_TODAY: '2027-01-25',
    SERVER_TODAY: null,
    DEMO: mode === 'mock', // instance de démonstration (compte de démo proposé sur la page de connexion)
    DEMO_ACCOUNTS: [],

    ACADEMIC_YEAR: '2026-2027',
    CURRENT_SEMESTER: 'S1',
    SEMESTER_START: '2026-09-14', // début du semestre en cours : borne basse des sélecteurs de période
    SEMESTER_END: '2027-01-31',
    YEAR_START: '2026-09-14', // début de l'année universitaire active (une séance ne peut pas la précéder)
    YEAR_END: '2027-07-31',
    SEMESTERS: { S1: { start: '2026-09-14', end: '2027-01-31' }, S2: { start: '2027-02-01', end: '2027-07-31' } },
    REMINDER_DAYS: [7, 1], // rappels automatiques : J-7 et J-1 avant le début d'un événement

    STORAGE_PREFIX: 'school:',
    SESSION_KEY: 'school:session',
};

/**
 * Identité de l'établissement, imprimée en en-tête et en signature des relevés de notes (bilingue FR / EN).
 * VALEURS FICTIVES DE DÉMONSTRATION : à remplacer par celles de l'établissement réel avant toute utilisation.
 * Aucun sceau, armoirie ni signature n'est reproduit : le logo du relevé est celui de l'application.
 */
export const INSTITUTION = {
    university: { fr: 'UNIVERSITÉ DE DÉMONSTRATION', en: 'DEMONSTRATION UNIVERSITY' },
    faculty: { fr: 'FACULTÉ DES SCIENCES ET TECHNIQUES', en: 'FACULTY OF SCIENCE AND TECHNOLOGY' },
    domain: { fr: 'SCIENCES ET TECHNOLOGIES', en: 'SCIENCE AND TECHNOLOGY' },
    dean: { title: { fr: "Le Chef d'Établissement", en: 'The Dean / Director' }, name: 'Pr. Marcel Ekani' },
};

/**
 * Un seul rôle : le chef de département, seul utilisateur de l'application. Enseignants et étudiants sont des fiches
 * (données gérées par le chef), sans compte ni connexion.
 */
export const ROLES = {
    chef: { label: 'Chef de département', home: 'pages/chef/dashboard.html', profile: 'pages/chef/profil.html', icon: 'bi-person-badge' },
};

/**
 * Applique l'année active et les paramètres de l'établissement (même règle que backend/src/Academic.php) :
 * l'année active est la plus récente ; le semestre en cours est S2 à partir de la date de début du S2.
 */
export function applyAcademic(years, settings, today) {
    const year = [...(years ?? [])].sort((a, b) => b.s1Start.localeCompare(a.s1Start) || b.id.localeCompare(a.id))[0];
    if (year) {
        const semester = today >= year.s2Start ? 'S2' : 'S1';
        const semesters = { S1: { start: year.s1Start, end: year.s1End }, S2: { start: year.s2Start, end: year.s2End } };
        Object.assign(config, {
            ACADEMIC_YEAR: year.id, CURRENT_SEMESTER: semester, SEMESTERS: semesters,
            SEMESTER_START: semesters[semester].start, SEMESTER_END: semesters[semester].end, YEAR_START: year.s1Start, YEAR_END: year.s2End,
        });
    }
    for (const { name, value } of settings ?? []) {
        if (name === 'institution' && value) Object.assign(INSTITUTION, value);
        if (name === 'department' && value) config.DEPARTMENT = value;
    }
}

function applyServer(r) {
    Object.assign(config, {
        APP_NAME: r.appName ?? config.APP_NAME, DEPARTMENT: r.department ?? config.DEPARTMENT, ACADEMIC_YEAR: r.academicYear ?? config.ACADEMIC_YEAR,
        CURRENT_SEMESTER: r.currentSemester ?? config.CURRENT_SEMESTER, SEMESTER_START: r.semesterStart ?? config.SEMESTER_START,
        SEMESTER_END: r.semesterEnd ?? config.SEMESTER_END, YEAR_START: r.yearStart ?? config.YEAR_START, YEAR_END: r.yearEnd ?? config.YEAR_END,
        SEMESTERS: r.semesters ?? config.SEMESTERS, REMINDER_DAYS: r.reminderDays ?? config.REMINDER_DAYS,
        SERVER_TODAY: r.today ?? null, DEMO: r.mode === 'demo', DEMO_ACCOUNTS: r.demoAccounts ?? [],
    });
    if (r.institution) Object.assign(INSTITUTION, r.institution);
}

const CONFIG_CACHE = 'school:config';

/** Oublie la configuration mise en cache (après une modification des paramètres) : la page suivante la relit. */
export function invalidateConfig() {
    try { sessionStorage.removeItem(CONFIG_CACHE); } catch { /* rien à oublier */ }
}

async function fetchServerConfig() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${config.API_BASE_URL}/config`, { headers: { Accept: 'application/json' }, credentials: 'include', signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`GET /config : ${res.status}`);
    return res.json();
}

/** Mode simulé : année et paramètres lus dans les données de démonstration (modifiables, donc localStorage d'abord). */
async function loadMockConfig() {
    const read = async (name) => {
        try {
            const local = localStorage.getItem(config.STORAGE_PREFIX + name);
            if (local) return JSON.parse(local);
        } catch { /* stockage indisponible */ }
        const res = await fetch(url(`assets/mock/${name}.json`));
        return res.ok ? res.json() : [];
    };
    try {
        const [years, settings] = await Promise.all([read('academicYears'), read('settings')]);
        applyAcademic(years, settings, config.MOCK_TODAY);
    } catch (error) {
        console.error('Paramètres de démonstration indisponibles :', error);
    }
}

/**
 * Applique la configuration du serveur (GET /config). Pour une navigation fluide, la réponse est gardée pour la session :
 * les pages suivantes l'utilisent aussitôt et la rafraîchissent en arrière-plan (prise en compte à la page suivante).
 */
export async function loadRemoteConfig() {
    if (!browser || globalThis.SCHOOL_MODE) {
        if (config.USE_MOCK) await loadMockConfig();
        else if (!config.USE_MOCK && browser) { try { applyServer(await fetchServerConfig()); } catch (error) { console.error(error); } }
        return;
    }
    if (config.USE_MOCK) { await loadMockConfig(); return; }
    let cached = null;
    try { cached = JSON.parse(sessionStorage.getItem(CONFIG_CACHE) ?? 'null'); } catch { cached = null; }
    const refresh = fetchServerConfig().then((r) => {
        try { sessionStorage.setItem(CONFIG_CACHE, JSON.stringify(r)); } catch { /* cache facultatif */ }
        return r;
    });
    if (cached) {
        applyServer(cached);
        refresh.catch(() => {}); // rafraîchie pour la page suivante
        return;
    }
    try {
        applyServer(await refresh);
    } catch (error) {
        console.error('Configuration du serveur indisponible, valeurs par défaut utilisées :', error);
    }
}

await loadRemoteConfig();
