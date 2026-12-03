/*
 * Paramètres du chef : identité de l'établissement (imprimée sur les relevés), nom du département, dates de l'année
 * universitaire, passage à l'année suivante et archives des années closes.
 *
 * Règles de gestion (identiques à backend/src/Controllers/SettingsController.php) :
 *  - l'année ACTIVE est la plus récente ; le semestre en cours se déduit de la date du jour (S2 à partir du début du S2) ;
 *  - seules les dates de l'année active se modifient ; les années closes sont en lecture seule ;
 *  - le passage à l'année suivante (possible à partir du S2) archive les notes et les bulletins de l'année, applique une
 *    décision par étudiant actif (passage, redoublement, départ), crée l'année suivante et peut reconduire l'emploi du temps.
 */

import { applyAcademic, config, INSTITUTION, invalidateConfig } from '../config.js';
import { formatDate, todayISO } from '../utils/format.js';
import { list, replaceAll } from './data.js';
import { ValidationError } from './errors.js';
import { idSequence } from './ids.js';
import { request } from './api.js';
import { archivedDocumentOf } from './academics.js';

const enc = encodeURIComponent;
const text = (value) => String(value ?? '').trim();
const NEXT_LEVEL = { L1: 'L2', L2: 'L3', L3: 'M1', M1: 'M2' };
export const DECISIONS = { promote: 'Passe en classe supérieure', repeat: 'Redouble', leave: 'Quitte le département' };

/** Champs de l'identité de l'établissement : clé du formulaire → chemin dans `institution`. */
export const IDENTITY_FIELDS = {
    universityFr: ['university', 'fr'], universityEn: ['university', 'en'],
    facultyFr: ['faculty', 'fr'], facultyEn: ['faculty', 'en'],
    domainFr: ['domain', 'fr'], domainEn: ['domain', 'en'],
    deanTitleFr: ['dean', 'title', 'fr'], deanTitleEn: ['dean', 'title', 'en'],
    deanName: ['dean', 'name'],
};
const getPath = (obj, path) => path.reduce((o, k) => (o ? o[k] : undefined), obj);

const isDate = (v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const [y, m, d] = v.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const plusOneYear = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y + 1, m - 1, d)).toISOString().slice(0, 10); // 29/02 → 01/03, comme PHP
};
export const nextYearId = (id) => { const first = Number(id.slice(0, 4)) + 1; return `${first}-${first + 1}`; };
export const defaultDates = (id) => {
    const first = Number(id.slice(0, 4));
    return { s1Start: `${first}-09-14`, s1End: `${first + 1}-01-31`, s2Start: `${first + 1}-02-01`, s2End: `${first + 1}-07-31` };
};

function validateDates(yearId, input) {
    const errors = {};
    const first = Number(yearId.slice(0, 4));
    const min = `${first}-07-01`;
    const max = `${first + 1}-09-30`;
    const d = {};
    for (const k of ['s1Start', 's1End', 's2Start', 's2End']) {
        const v = text(input[k]);
        if (!isDate(v)) errors[k] = 'Indiquez une date valide.';
        else if (v < min || v > max) errors[k] = `La date doit se situer entre le ${formatDate(min)} et le ${formatDate(max)} (année ${yearId}).`;
        d[k] = v;
    }
    if (!Object.keys(errors).length) {
        if (d.s1End <= d.s1Start) errors.s1End = 'La fin du semestre 1 doit suivre son début.';
        else if (d.s2Start <= d.s1End) errors.s2Start = 'Le semestre 2 doit commencer après la fin du semestre 1.';
        else if (d.s2End <= d.s2Start) errors.s2End = 'La fin du semestre 2 doit suivre son début.';
    }
    return { errors, dates: d };
}

const fail = (errors) => { if (Object.keys(errors).length) throw new ValidationError('Veuillez corriger les champs signalés.', errors); };
const sortYears = (years) => [...years].sort((a, b) => b.s1Start.localeCompare(a.s1Start) || b.id.localeCompare(a.id));
const formatYear = (y, activeId) => ({ id: y.id, s1Start: y.s1Start, s1End: y.s1End, s2Start: y.s2Start, s2End: y.s2End, active: y.id === activeId });

/** Après une modification : le reste de la page voit les nouvelles valeurs, les pages suivantes aussi. */
async function refreshConfig() {
    invalidateConfig();
    if (config.USE_MOCK) applyAcademic(await list('academicYears'), await list('settings'), todayISO());
}

async function suggestions() {
    const [levels, students, bulletins] = await Promise.all([list('levels'), list('students'), list('bulletins')]);
    const results = {};
    [...bulletins].sort((a, b) => a.semester.localeCompare(b.semester)).forEach((b) => { results[b.studentId] = b.result; }); // S2 l'emporte
    const order = (a, b) => (a.levelId < b.levelId ? -1 : a.levelId > b.levelId ? 1 : 0) || a.lastName.localeCompare(b.lastName, 'fr') || a.firstName.localeCompare(b.firstName, 'fr');
    return students.filter((s) => s.active !== false).sort(order).map((s) => {
        const level = levels.find((l) => l.id === s.levelId);
        const result = results[s.id] ?? null;
        let action = 'repeat';
        let target = s.levelId;
        if (result === 'Admis' && level) {
            const next = NEXT_LEVEL[level.name];
            target = levels.find((l) => next && l.filiereId === level.filiereId && l.name === next)?.id ?? null;
            action = target ? 'promote' : 'leave'; // fin de cycle, ou classe supérieure inexistante
        }
        return { id: s.id, matricule: s.matricule, firstName: s.firstName, lastName: s.lastName, levelId: s.levelId, result, action, targetLevelId: action === 'leave' ? null : target };
    });
}

export const SettingsService = {
    async get() {
        if (!config.USE_MOCK) return request('GET', '/settings');
        const [years, settings] = await Promise.all([list('academicYears'), list('settings')]);
        const institution = settings.find((x) => x.name === 'institution')?.value ?? INSTITUTION;
        const identity = Object.fromEntries(Object.entries(IDENTITY_FIELDS).map(([k, path]) => [k, getPath(institution, path) ?? '']));
        return {
            department: settings.find((x) => x.name === 'department')?.value ?? config.DEPARTMENT,
            identity,
            activeYear: config.ACADEMIC_YEAR,
            currentSemester: config.CURRENT_SEMESTER,
            years: sortYears(years).map((y) => formatYear(y, config.ACADEMIC_YEAR)),
        };
    },

    async updateIdentity(input) {
        if (!config.USE_MOCK) { const r = await request('PUT', '/settings/identity', { body: input }); invalidateConfig(); return r; }
        const errors = {};
        const department = text(input.department);
        if ([...department].length < 3 || [...department].length > 120) errors.department = 'Indiquez le nom du département (3 à 120 caractères).';
        const settings = await list('settings');
        const institution = structuredClone(settings.find((x) => x.name === 'institution')?.value ?? INSTITUTION);
        for (const [key, path] of Object.entries(IDENTITY_FIELDS)) {
            const v = text(input[key]);
            if ([...v].length < 2 || [...v].length > 120) { errors[key] = 'Champ obligatoire (2 à 120 caractères).'; continue; }
            const last = path.at(-1);
            let ref = institution;
            path.slice(0, -1).forEach((k) => { ref[k] ??= {}; ref = ref[k]; });
            ref[last] = v;
        }
        fail(errors);
        const rest = settings.filter((x) => x.name !== 'institution' && x.name !== 'department');
        await replaceAll('settings', [...rest, { name: 'institution', value: institution }, { name: 'department', value: department }]);
        await refreshConfig();
        return this.get();
    },

    async updateYear(id, input) {
        if (!config.USE_MOCK) { const r = await request('PUT', `/academic-years/${enc(id)}`, { body: input }); invalidateConfig(); return r; }
        if (id !== config.ACADEMIC_YEAR) throw new ValidationError(`Seules les dates de l'année en cours (${config.ACADEMIC_YEAR}) sont modifiables.`);
        const { errors, dates } = validateDates(id, input);
        fail(errors);
        const years = await list('academicYears');
        Object.assign(years.find((y) => y.id === id), dates);
        await replaceAll('academicYears', years);
        await refreshConfig();
        return this.get();
    },

    /** Proposition du passage : décision suggérée pour chaque étudiant actif, dates par défaut de l'année suivante. */
    async rolloverPreview() {
        if (!config.USE_MOCK) return request('GET', '/academic-years/rollover');
        const [grades, bulletins, slots] = await Promise.all([list('grades'), list('bulletins'), list('timetableSlots')]);
        const next = nextYearId(config.ACADEMIC_YEAR);
        return {
            activeYear: config.ACADEMIC_YEAR,
            nextYear: { id: next, ...defaultDates(next) },
            allowed: todayISO() >= config.SEMESTERS.S2.start,
            allowedFrom: config.SEMESTERS.S2.start,
            drafts: grades.filter((g) => g.status === 'brouillon').length,
            grades: grades.length,
            bulletins: bulletins.length,
            slots: slots.filter((t) => t.validUntil >= config.YEAR_START).length,
            students: await suggestions(),
        };
    },

    /** Passe à l'année suivante. input : { s1Start, s1End, s2Start, s2End, decisions: [{ studentId, action, levelId }], copyTimetable }. */
    async rollover(input) {
        if (!config.USE_MOCK) { const r = await request('POST', '/academic-years/rollover', { body: input }); invalidateConfig(); return r; }
        const active = config.ACADEMIC_YEAR;
        const next = nextYearId(active);
        const s2Start = config.SEMESTERS.S2.start;
        if (todayISO() < s2Start) throw new ValidationError(`Le passage à l'année suivante n'est possible qu'à partir du semestre 2 (${formatDate(s2Start)}).`);
        const { errors, dates } = validateDates(next, input);
        const [levels, students, grades, bulletins, years, slots, gradesArchive, bulletinsArchive] = await Promise.all([
            list('levels'), list('students'), list('grades'), list('bulletins'), list('academicYears'), list('timetableSlots'), list('gradesArchive'), list('bulletinsArchive'),
        ]);
        const decisions = new Map((Array.isArray(input.decisions) ? input.decisions : []).filter((d) => d && d.studentId).map((d) => [String(d.studentId), d]));
        const activeStudents = students.filter((s) => s.active !== false);
        const invalid = activeStudents.filter((s) => {
            const d = decisions.get(s.id);
            return !d || !DECISIONS[d.action] || (d.action === 'promote' && !levels.some((l) => l.id === d.levelId));
        }).length;
        if (invalid) errors.decisions = invalid > 1 ? `${invalid} étudiants n'ont pas de décision valide (passage avec classe, redoublement ou départ).` : "Un étudiant n'a pas de décision valide (passage avec classe, redoublement ou départ).";
        fail(errors);

        // 1. Archives
        const levelOf = new Map(students.map((s) => [s.id, s.levelId]));
        grades.forEach((g) => gradesArchive.push({
            id: g.id, academicYear: active, studentId: g.studentId, subjectId: g.subjectId, levelId: levelOf.get(g.studentId) ?? null,
            type: g.type, value: g.value, status: g.status, enteredAt: g.enteredAt, validatedAt: g.validatedAt ?? null,
        }));
        bulletins.forEach((b) => bulletinsArchive.push({ id: b.id, academicYear: active, studentId: b.studentId, levelId: levelOf.get(b.studentId) ?? null, semester: b.semester, data: b }));
        // 2. Décisions
        const counts = { promote: 0, repeat: 0, leave: 0 };
        for (const s of activeStudents) {
            const d = decisions.get(s.id);
            counts[d.action] += 1;
            if (d.action === 'promote') Object.assign(s, { levelId: d.levelId, filiereId: levels.find((l) => l.id === d.levelId).filiereId });
            else if (d.action === 'leave') s.active = false;
        }
        // 3. Nouvelle année active
        years.push({ id: next, ...dates, createdAt: todayISO() });
        // 4. Emploi du temps reconduit
        let copied = 0;
        if (input.copyTimetable) {
            const newId = idSequence('slt', slots, 3);
            slots.filter((t) => t.validUntil >= config.YEAR_START).sort((a, b) => a.id.localeCompare(b.id)).forEach((t) => {
                const from = [dates.s1Start, plusOneYear(t.validFrom)].sort().at(-1);
                const until = [dates.s2End, plusOneYear(t.validUntil)].sort()[0];
                if (from <= until) { slots.push({ ...t, id: newId(), validFrom: from, validUntil: until }); copied += 1; }
            });
        }
        await Promise.all([
            replaceAll('gradesArchive', gradesArchive), replaceAll('bulletinsArchive', bulletinsArchive), replaceAll('grades', []), replaceAll('bulletins', []),
            replaceAll('students', students), replaceAll('academicYears', years), replaceAll('timetableSlots', slots),
        ]);
        await refreshConfig();
        return {
            previousYear: active, activeYear: next, promoted: counts.promote, repeated: counts.repeat, left: counts.leave,
            archivedGrades: grades.length, archivedBulletins: bulletins.length, copiedSlots: copied,
        };
    },

    // ---- Archives des années closes
    async archives() {
        if (!config.USE_MOCK) return request('GET', '/archives');
        const [years, grades, bulletins] = await Promise.all([list('academicYears'), list('gradesArchive'), list('bulletinsArchive')]);
        return sortYears(years).slice(1).map((y) => ({
            year: y.id, bulletins: bulletins.filter((b) => b.academicYear === y.id).length, grades: grades.filter((g) => g.academicYear === y.id).length,
        }));
    },

    async archivedBulletins(year, { semester } = {}) {
        if (!config.USE_MOCK) return request('GET', `/archives/${enc(year)}/bulletins`, { query: { semester } });
        const [archive, students] = await Promise.all([list('bulletinsArchive'), list('students')]);
        const byId = new Map(students.map((s) => [s.id, s]));
        return archive
            .filter((b) => b.academicYear === year && (!semester || b.semester === semester))
            .map((b) => {
                const s = byId.get(b.studentId);
                return {
                    id: b.id, academicYear: year, studentId: b.studentId, levelId: b.levelId, semester: b.semester,
                    student: { matricule: s?.matricule ?? null, firstName: s?.firstName ?? null, lastName: s?.lastName ?? null },
                    average: b.data.average ?? null, mention: b.data.mention ?? null, result: b.data.result ?? null, rank: b.data.rank ?? null, classSize: b.data.classSize ?? null,
                };
            })
            .sort((a, b) => (a.student.lastName ?? '').localeCompare(b.student.lastName ?? '', 'fr') || (a.student.firstName ?? '').localeCompare(b.student.firstName ?? '', 'fr') || a.semester.localeCompare(b.semester));
    },

    async archivedDocument(year, bulletinId) {
        if (!config.USE_MOCK) return request('GET', `/archives/${enc(year)}/bulletins/${enc(bulletinId)}`);
        const [archive, students] = await Promise.all([list('bulletinsArchive'), list('students')]);
        const b = archive.find((x) => x.academicYear === year && x.id === bulletinId);
        const student = b && students.find((s) => s.id === b.studentId);
        if (!b || !student) return null;
        const { active, ...plain } = student; // même forme que l'API (fiche sans statut)
        return archivedDocumentOf(b, plain);
    },
};
