/*
 * Authentification.
 *  - Mode API : le serveur ouvre une session (cookie HttpOnly) ; sessionStorage ne garde que { userId, role } comme indicateur
 *    « connecté » synchrone pour les gardes de page (la vérité reste le serveur : GET /auth/me).
 *  - Mode simulé : vérifie users.json (mots de passe en clair, aucune sécurité) et garde la session dans sessionStorage.
 */

import { config, ROLES, url } from '../config.js';
import { request } from './api.js';
import { list } from './data.js';

const publicUser = ({ password, ...user }) => user; // ne jamais exposer le mot de passe aux pages

function writeSession(session) {
    try { sessionStorage.setItem(config.SESSION_KEY, JSON.stringify(session)); } catch { /* ignoré : connexion non persistée */ }
}

// Navigation fluide : l'utilisateur connecté est gardé pour la session et revérifié en arrière-plan à chaque page
// (le serveur reste seul juge : toute requête refusée ramène à la connexion).
const USER_CACHE = 'school:user';
const readUser = () => { try { return JSON.parse(sessionStorage.getItem(USER_CACHE) ?? 'null'); } catch { return null; } };
const writeUser = (user) => { try { sessionStorage.setItem(USER_CACHE, JSON.stringify(user)); } catch { /* cache facultatif */ } };
/** Oublie l'utilisateur gardé en cache (après une modification du profil) : la page suivante le relit. */
export function forgetUser() { try { sessionStorage.removeItem(USER_CACHE); } catch { /* rien à oublier */ } }

export const AuthService = {
    /** Session courante { userId, role } ou null. Synchrone pour pouvoir garder les pages simples. */
    getSession() {
        try {
            const raw = sessionStorage.getItem(config.SESSION_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    },

    async currentUser() {
        if (!config.USE_MOCK) {
            const check = request('GET', '/auth/me', { auth: false }).then((user) => {
                writeSession({ userId: user.id, role: user.role });
                writeUser(user);
                return user;
            }).catch((error) => {
                if (error.status === 401) {
                    try { sessionStorage.removeItem(config.SESSION_KEY); } catch { /* rien à nettoyer */ }
                    forgetUser();
                    return null; // session expirée, compte désactivé…
                }
                throw error;
            });
            const cached = readUser();
            if (cached && this.getSession()) {
                // Affichage immédiat ; si le serveur ne reconnaît plus la session, retour à la connexion
                check.then((user) => { if (!user) window.location.replace(url('page-login.html')); }).catch(() => {});
                return cached;
            }
            return check;
        }
        const session = this.getSession();
        if (!session) return null;
        const user = (await list('users')).find((u) => u.id === session.userId);
        return user && user.active !== false ? publicUser(user) : null; // compte désactivé : la session tombe
    },

    /** Retourne l'utilisateur connecté, ou lève une Error au message affichable. */
    async login(email, password) {
        if (!config.USE_MOCK) {
            const user = await request('POST', '/auth/login', { body: { email, password }, auth: false });
            writeSession({ userId: user.id, role: user.role });
            writeUser(user);
            return user;
        }
        const wanted = String(email).trim().toLowerCase();
        const user = (await list('users')).find((u) => u.email.toLowerCase() === wanted && u.password === password);
        if (!user) throw new Error('E-mail ou mot de passe incorrect.');
        if (user.active === false) throw new Error('Ce compte est désactivé. Contactez le chef de département.');
        writeSession({ userId: user.id, role: user.role });
        return publicUser(user);
    },

    logout() {
        try { sessionStorage.removeItem(config.SESSION_KEY); } catch { /* rien à nettoyer */ }
        forgetUser();
        if (!config.USE_MOCK) {
            // keepalive : la requête aboutit même si la page change aussitôt après (redirection vers la connexion)
            fetch(`${config.API_BASE_URL}/auth/logout`, { method: 'POST', credentials: 'include', keepalive: true, headers: { Accept: 'application/json' } }).catch(() => {});
        }
    },

    /** Comptes proposés sur la page de connexion (mode démo uniquement). */
    async demoAccounts() {
        if (!config.USE_MOCK) return config.DEMO ? config.DEMO_ACCOUNTS : []; // comptes de démonstration seulement sur une instance « demo »
        const order = Object.keys(ROLES);
        return (await list('users'))
            .filter((u) => u.demo)
            .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))
            .map((u) => ({ ...publicUser(u), password: u.password })); // le mot de passe sert à pré-remplir le formulaire
    },
};
