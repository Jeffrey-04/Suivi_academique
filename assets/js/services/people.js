/*
 * Référentiels et personnes : filières, niveaux, étudiants, enseignants.
 *
 * Étudiants et enseignants sont des FICHES gérées par le chef de département : ils n'ont pas de compte de connexion.
 * Les écritures (create / update / remove) valident les données et appliquent les règles d'intégrité
 * qu'appliquera le backend : e-mail unique parmi les fiches du même type, suppression en cascade ou refusée.
 * Elles lèvent une ValidationError (message général + messages par champ) que les formulaires affichent.
 */

import { config } from '../config.js';
import { addDays, todayISO } from '../utils/format.js';
import { list, replaceAll } from './data.js';
import { ValidationError } from './errors.js';
import { nextId } from './ids.js';
import { request, requestOrNull } from './api.js';

const enc = encodeURIComponent;

const DEFAULT_PHOTO = 'assets/images/avatar.png';
export const TEACHER_GRADES = ['Professeur', 'Maître de conférences', 'Chargé de cours', 'Vacataire'];

const normalize = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const text = (value) => String(value ?? '').trim();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9][0-9 ]{6,18}$/;

/** Contrôles communs à toutes les personnes ; `others` = les autres fiches du même type (unicité de l'e-mail). */
function validateIdentity(input, others) {
    const errors = {};
    if (text(input.firstName).length < 2) errors.firstName = 'Le prénom est obligatoire (2 caractères minimum).';
    if (text(input.lastName).length < 2) errors.lastName = 'Le nom est obligatoire (2 caractères minimum).';
    const email = text(input.email).toLowerCase(); // facultatif : les fiches n'ont pas de compte
    if (email && !EMAIL.test(email)) errors.email = "L'adresse e-mail n'est pas valide.";
    else if (email && others.some((p) => (p.email ?? '').toLowerCase() === email)) errors.email = 'Cette adresse e-mail est déjà utilisée.';
    if (text(input.birthPlace).length > 60) errors.birthPlace = 'Lieu de naissance trop long (60 caractères maximum).';
    if (text(input.phone) && !PHONE.test(text(input.phone))) errors.phone = 'Numéro invalide (chiffres et espaces, ex. +237 677 12 34 56).';
    return errors;
}

const MATRICULE = /^[A-Z0-9][A-Z0-9/-]{2,29}$/;
/** Matricule saisi par le chef (celui de l'établissement) : 3 à 30 caractères, unique. */
function matriculeError(matricule, students, ownId) {
    if (!MATRICULE.test(matricule)) return 'Matricule invalide : 3 à 30 lettres ou chiffres (« - » et « / » acceptés).';
    return students.some((s) => s.id !== ownId && s.matricule === matricule) ? 'Ce matricule est déjà attribué à un autre étudiant.' : null;
}
const withStatus = (s) => ({ ...s, active: s.active !== false });

function fail(errors, message = 'Veuillez corriger les champs signalés.') {
    if (Object.keys(errors).length) throw new ValidationError(message, errors);
}

export const ReferenceService = {
    filieres: () => (config.USE_MOCK ? list('filieres') : request('GET', '/filieres')),
    levels: () => (config.USE_MOCK ? list('levels') : request('GET', '/levels')),
    /** Unités d'enseignement (UE) ; filtrables par classe et semestre. */
    async units({ levelId, semester } = {}) {
        if (!config.USE_MOCK) return request('GET', '/units', { query: { levelId, semester } });
        let items = await list('units');
        if (levelId) items = items.filter((u) => u.levelId === levelId);
        if (semester) items = items.filter((u) => u.semester === semester);
        return items;
    },

    /** Classes (niveau + filière) : { id, name, filiereId, filiere, label: "L3 · Génie Logiciel", short: "L3 GL" }. */
    async classes() {
        if (!config.USE_MOCK) return request('GET', '/classes');
        const [levels, filieres] = await Promise.all([list('levels'), list('filieres')]);
        return levels.map((level) => {
            const filiere = filieres.find((f) => f.id === level.filiereId);
            return { ...level, filiere, label: `${level.name} · ${filiere.name}`, short: `${level.name} ${filiere.code}` };
        });
    },

    /** Libellé d'une classe : "L3 · Génie Logiciel". */
    async classLabel(levelId) {
        return (await this.classes()).find((c) => c.id === levelId)?.label ?? '—';
    },
};

export const StudentService = {
    /**
     * filters : { filiereId, levelId, q, status } (q = recherche sur nom, prénom, matricule, e-mail ;
     * status : 'active' par défaut, 'left' = ont quitté le département, 'all' = tous).
     */
    async list({ filiereId, levelId, q, status } = {}) {
        if (!config.USE_MOCK) return request('GET', '/students', { query: { filiereId, levelId, q, status } });
        let items = (await list('students')).map(withStatus);
        if (status === 'left') items = items.filter((s) => !s.active);
        else if (status !== 'all') items = items.filter((s) => s.active);
        if (filiereId) items = items.filter((s) => s.filiereId === filiereId);
        if (levelId) items = items.filter((s) => s.levelId === levelId);
        if (q) {
            const needle = normalize(q);
            items = items.filter((s) => normalize(`${s.firstName} ${s.lastName} ${s.matricule} ${s.email ?? ''}`).includes(needle));
        }
        return items;
    },
    async get(id) {
        if (!config.USE_MOCK) return requestOrNull('GET', `/students/${enc(id)}`);
        const student = (await list('students')).find((s) => s.id === id);
        return student ? withStatus(student) : null;
    },
    async count() {
        if (!config.USE_MOCK) return (await request('GET', '/students/count')).count;
        return (await list('students')).filter((s) => s.active !== false).length;
    },

    /** Date de naissance la plus récente acceptée (15 ans minimum) : sert aussi d'attribut max du formulaire. */
    latestBirthDate: () => addDays(todayISO(), -15 * 365),

    async create(input) {
        if (!config.USE_MOCK) return request('POST', '/students', { body: input });
        const [students, levels, filieres] = await Promise.all([list('students'), list('levels'), list('filieres')]);
        const errors = validateIdentity(input, students);
        const typed = text(input.matricule).toUpperCase();
        const matErr = typed ? matriculeError(typed, students, null) : null;
        if (matErr) errors.matricule = matErr;
        const level = levels.find((l) => l.id === input.levelId);
        if (!level) errors.levelId = 'Choisissez un niveau.';
        validateBirthDate(input.birthDate, errors);
        fail(errors);

        const filiere = filieres.find((f) => f.id === level.filiereId);
        // Chiffre du niveau : L1..L3 = 1..3, M1 = 4, M2 = 5
        const digit = level.name[0] === 'L' ? Number(level.name[1]) : 3 + Number(level.name[1]);
        const prefix = `${config.ACADEMIC_YEAR.slice(2, 4)}${filiere.code}${digit}`;
        const lastSeq = students.filter((s) => s.matricule.startsWith(prefix)).reduce((m, s) => Math.max(m, Number(s.matricule.slice(prefix.length)) || 0), 0);
        const id = nextId('stu', students);
        const student = {
            id,
            matricule: typed || `${prefix}${String(lastSeq + 1).padStart(3, '0')}`, // vide : matricule généré
            firstName: text(input.firstName), lastName: text(input.lastName),
            birthDate: input.birthDate, birthPlace: text(input.birthPlace),
            email: text(input.email).toLowerCase() || null, phone: text(input.phone),
            filiereId: level.filiereId, levelId: level.id,
            photo: DEFAULT_PHOTO,
        };
        students.push(student);
        await replaceAll('students', students);
        return withStatus(student); // statut absent du stockage = actif (comme les fiches d'origine)
    },

    async update(id, input) {
        if (!config.USE_MOCK) return request('PUT', `/students/${enc(id)}`, { body: input });
        const [students, levels, grades] = await Promise.all([list('students'), list('levels'), list('grades')]);
        const student = students.find((s) => s.id === id);
        if (!student) throw new ValidationError('Étudiant introuvable.');
        const errors = validateIdentity(input, students.filter((s) => s.id !== id));
        const matricule = text(input.matricule).toUpperCase() || student.matricule;
        const matErr = matricule !== student.matricule ? matriculeError(matricule, students, id) : null;
        if (matErr) errors.matricule = matErr;
        const level = levels.find((l) => l.id === input.levelId);
        if (!level) errors.levelId = 'Choisissez un niveau.';
        else if (level.id !== student.levelId && grades.some((g) => g.studentId === id)) {
            errors.levelId = "Changement de classe impossible : cet étudiant a déjà des notes cette année (le passage en classe supérieure se fait lors du passage à l'année suivante).";
        }
        validateBirthDate(input.birthDate, errors);
        fail(errors);

        Object.assign(student, {
            matricule, firstName: text(input.firstName), lastName: text(input.lastName), birthDate: input.birthDate, birthPlace: text(input.birthPlace),
            email: text(input.email).toLowerCase() || null, phone: text(input.phone), filiereId: level.filiereId, levelId: level.id,
        });
        await replaceAll('students', students);
        return withStatus(student);
    },

    /** Ce que supprimer un étudiant entraîne (affiché dans la confirmation). */
    async removalImpact(id) {
        if (!config.USE_MOCK) return request('GET', `/students/${enc(id)}/removal-impact`);
        const [grades, bulletins] = await Promise.all([list('grades'), list('bulletins')]);
        return { grades: grades.filter((g) => g.studentId === id).length, bulletins: bulletins.filter((b) => b.studentId === id).length };
    },

    /** Supprime l'étudiant, ses notes et ses bulletins. */
    async remove(id) {
        if (!config.USE_MOCK) { await request('DELETE', `/students/${enc(id)}`); return; }
        const [students, grades, bulletins] = await Promise.all([list('students'), list('grades'), list('bulletins')]);
        if (!students.some((s) => s.id === id)) throw new ValidationError('Étudiant introuvable.');
        await Promise.all([
            replaceAll('students', students.filter((s) => s.id !== id)),
            replaceAll('grades', grades.filter((g) => g.studentId !== id)),
            replaceAll('bulletins', bulletins.filter((b) => b.studentId !== id)),
        ]);
    },
};

function validateBirthDate(value, errors) {
    if (!value || Number.isNaN(Date.parse(value))) errors.birthDate = 'La date de naissance est obligatoire.';
    else if (value > StudentService.latestBirthDate()) errors.birthDate = "L'étudiant doit avoir au moins 15 ans.";
    else if (value < '1940-01-01') errors.birthDate = 'Date de naissance invraisemblable.';
}

export const TeacherService = {
    list: () => (config.USE_MOCK ? list('teachers') : request('GET', '/teachers')),
    async get(id) {
        if (!config.USE_MOCK) return requestOrNull('GET', `/teachers/${enc(id)}`);
        return (await list('teachers')).find((t) => t.id === id) ?? null;
    },

    async create(input) {
        if (!config.USE_MOCK) return request('POST', '/teachers', { body: input });
        const teachers = await list('teachers');
        const errors = { ...validateIdentity(input, teachers), ...validateTeacherFields(input) };
        fail(errors);

        const id = nextId('tea', teachers);
        const teacher = {
            id,
            firstName: text(input.firstName), lastName: text(input.lastName), grade: input.grade,
            email: text(input.email).toLowerCase() || null, phone: text(input.phone),
            contractHours: Number(input.contractHours),
            photo: DEFAULT_PHOTO,
        };
        teachers.push(teacher);
        await replaceAll('teachers', teachers);
        return teacher;
    },

    async update(id, input) {
        if (!config.USE_MOCK) return request('PUT', `/teachers/${enc(id)}`, { body: input });
        const teachers = await list('teachers');
        const teacher = teachers.find((t) => t.id === id);
        if (!teacher) throw new ValidationError('Enseignant introuvable.');
        fail({ ...validateIdentity(input, teachers.filter((t) => t.id !== id)), ...validateTeacherFields(input) });

        Object.assign(teacher, {
            firstName: text(input.firstName), lastName: text(input.lastName), grade: input.grade,
            email: text(input.email).toLowerCase() || null, phone: text(input.phone), contractHours: Number(input.contractHours),
        });
        await replaceAll('teachers', teachers);
        return teacher;
    },

    /** Matières attribuées et séances enregistrées : ce qui empêche la suppression. */
    async usage(id) {
        if (!config.USE_MOCK) return request('GET', `/teachers/${enc(id)}/usage`);
        const [subjects, sessions] = await Promise.all([list('subjects'), list('sessions')]);
        return { subjects: subjects.filter((s) => s.teacherId === id), sessions: sessions.filter((s) => s.teacherId === id).length };
    },

    /** Refusée si l'enseignant a des matières ou un historique de séances (intégrité des références). */
    async remove(id) {
        if (!config.USE_MOCK) { await request('DELETE', `/teachers/${enc(id)}`); return; }
        const teachers = await list('teachers');
        if (!teachers.some((t) => t.id === id)) throw new ValidationError('Enseignant introuvable.');
        const usage = await this.usage(id);
        if (usage.subjects.length || usage.sessions) {
            const parts = [];
            if (usage.subjects.length) parts.push(`${usage.subjects.length} matière${usage.subjects.length > 1 ? 's' : ''} attribuée${usage.subjects.length > 1 ? 's' : ''}`);
            if (usage.sessions) parts.push(`${usage.sessions} séance${usage.sessions > 1 ? 's' : ''} enregistrée${usage.sessions > 1 ? 's' : ''}`);
            throw new ValidationError(`Suppression impossible : cet enseignant a ${parts.join(' et ')}. Réattribuez ses matières d'abord.`);
        }
        await replaceAll('teachers', teachers.filter((t) => t.id !== id));
    },
};

function validateTeacherFields(input) {
    const errors = {};
    if (!TEACHER_GRADES.includes(input.grade)) errors.grade = 'Choisissez un grade.';
    const hours = Number(input.contractHours);
    if (input.contractHours === '' || input.contractHours === null || input.contractHours === undefined || !Number.isInteger(hours) || hours < 0 || hours > 500) {
        errors.contractHours = 'Entrez un nombre entier d\'heures entre 0 et 500.';
    }
    return errors;
}
