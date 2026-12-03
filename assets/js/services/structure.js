/*
 * Structure pédagogique : filières, classes (niveau d'une filière) et unités d'enseignement (UE).
 *
 * Règles de gestion (identiques à backend/src/Controllers/StructureController.php) :
 *  - une classe a un niveau L1, L2, L3, M1 ou M2 (le chiffre du niveau entre dans le matricule, le cycle dans le relevé) ;
 *  - on ne supprime pas ce qui est utilisé : filière avec classes ; classe avec étudiants, matières ou UE ; UE avec matières ;
 *  - une classe utilisée ne change ni de filière ni de niveau ; une UE utilisée ne change ni de classe ni de semestre.
 */

import { config } from '../config.js';
import { list, replaceAll } from './data.js';
import { ValidationError } from './errors.js';
import { nextId } from './ids.js';
import { request } from './api.js';

const enc = encodeURIComponent;
const text = (value) => String(value ?? '').trim();
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const LEVEL_NAMES = { L1: 'Licence 1', L2: 'Licence 2', L3: 'Licence 3', M1: 'Master 1', M2: 'Master 2' };
export const UNIT_TYPES = { UEF: 'Fondamentale', UEC: 'Complémentaire' };

function fail(errors) {
    if (Object.keys(errors).length) throw new ValidationError('Veuillez corriger les champs signalés.', errors);
}

async function levelUsage(id) {
    const [students, subjects, units] = await Promise.all([list('students'), list('subjects'), list('units')]);
    return {
        students: students.filter((s) => s.levelId === id).length,
        subjects: subjects.filter((s) => s.levelId === id).length,
        units: units.filter((u) => u.levelId === id).length,
    };
}

function validateFiliere(input, filieres, ownId) {
    const errors = {};
    const code = text(input.code).toUpperCase();
    const name = text(input.name);
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(code)) errors.code = 'Code de 2 à 10 lettres ou chiffres, commençant par une lettre (ex. GL).';
    else if (filieres.some((f) => f.code === code && f.id !== ownId)) errors.code = 'Ce code est déjà utilisé par une autre filière.';
    if ([...name].length < 3) errors.name = 'Le nom est obligatoire (3 caractères minimum).';
    else if ([...name].length > 120) errors.name = 'Le nom ne doit pas dépasser 120 caractères.';
    fail(errors);
    return { code, name };
}

async function validateLevel(input, existing) {
    const [filieres, levels] = await Promise.all([list('filieres'), list('levels')]);
    const errors = {};
    const filiereId = text(input.filiereId);
    const name = text(input.name).toUpperCase();
    if (!filieres.some((f) => f.id === filiereId)) errors.filiereId = 'Choisissez une filière.';
    if (!LEVEL_NAMES[name]) errors.name = 'Choisissez un niveau (L1, L2, L3, M1 ou M2).';
    if (!Object.keys(errors).length && levels.some((l) => l.filiereId === filiereId && l.name === name && l.id !== existing?.id)) {
        errors.name = 'Cette classe existe déjà dans cette filière.';
    }
    if (!Object.keys(errors).length && existing && (existing.filiereId !== filiereId || existing.name !== name)) {
        const usage = await levelUsage(existing.id);
        if (usage.students || usage.subjects || usage.units) {
            errors.name = "Filière et niveau non modifiables : des étudiants, des matières ou des unités d'enseignement sont rattachés à cette classe.";
        }
    }
    fail(errors);
    return { name, label: LEVEL_NAMES[name], filiereId };
}

async function validateUnit(input, existing) {
    const [units, levels, subjects] = await Promise.all([list('units'), list('levels'), list('subjects')]);
    const errors = {};
    const code = text(input.code).toUpperCase();
    const name = text(input.name);
    const type = String(input.type ?? '');
    const levelId = text(input.levelId);
    const semester = String(input.semester ?? '');
    if (!/^[A-Z0-9]{2,12}$/.test(code)) errors.code = 'Code de 2 à 12 lettres ou chiffres (ex. UE1GL3).';
    else if (units.some((u) => u.code === code && u.id !== existing?.id)) errors.code = 'Ce code est déjà utilisé par une autre unité.';
    if ([...name].length < 3) errors.name = "L'intitulé est obligatoire (3 caractères minimum).";
    else if ([...name].length > 120) errors.name = "L'intitulé ne doit pas dépasser 120 caractères.";
    if (!UNIT_TYPES[type]) errors.type = 'Choisissez le type (fondamentale ou complémentaire).';
    if (!levels.some((l) => l.id === levelId)) errors.levelId = 'Choisissez une classe.';
    if (!['S1', 'S2'].includes(semester)) errors.semester = 'Choisissez un semestre.';
    if (!Object.keys(errors).length && existing && (existing.levelId !== levelId || existing.semester !== semester)
        && subjects.some((s) => s.unitId === existing.id)) {
        errors.levelId = 'Classe et semestre non modifiables : des matières sont rattachées à cette unité.';
    }
    fail(errors);
    return { code, name, type, levelId, semester };
}

export const StructureService = {
    /** Filières, classes et UE avec leurs effectifs (étudiants actifs, matières, UE). */
    async overview() {
        if (!config.USE_MOCK) return request('GET', '/structure');
        const [filieres, levels, units, students, subjects] = await Promise.all([list('filieres'), list('levels'), list('units'), list('students'), list('subjects')]);
        return {
            filieres: filieres.map((f) => ({ id: f.id, code: f.code, name: f.name, levels: levels.filter((l) => l.filiereId === f.id).length }))
                .sort((a, b) => byCode(a.code, b.code)),
            levels: levels.map((l) => ({
                id: l.id, name: l.name, label: l.label, filiereId: l.filiereId,
                students: students.filter((s) => s.levelId === l.id && s.active !== false).length,
                subjects: subjects.filter((s) => s.levelId === l.id).length,
                units: units.filter((u) => u.levelId === l.id).length,
            })).sort((a, b) => byCode(a.filiereId, b.filiereId) || byCode(a.name, b.name)),
            units: units.map((u) => ({ id: u.id, code: u.code, name: u.name, type: u.type, levelId: u.levelId, semester: u.semester, subjects: subjects.filter((s) => s.unitId === u.id).length }))
                .sort((a, b) => byCode(a.levelId, b.levelId) || byCode(a.semester, b.semester) || byCode(a.code, b.code)),
        };
    },

    // ---- Filières
    async createFiliere(input) {
        if (!config.USE_MOCK) return request('POST', '/filieres', { body: input });
        const filieres = await list('filieres');
        const filiere = { id: nextId('fil', filieres), ...validateFiliere(input, filieres, null) };
        await replaceAll('filieres', [...filieres, filiere]);
        return filiere;
    },
    async updateFiliere(id, input) {
        if (!config.USE_MOCK) return request('PUT', `/filieres/${enc(id)}`, { body: input });
        const filieres = await list('filieres');
        const filiere = filieres.find((f) => f.id === id);
        if (!filiere) throw new ValidationError('Filière introuvable.');
        Object.assign(filiere, validateFiliere(input, filieres, id));
        await replaceAll('filieres', filieres);
        return filiere;
    },
    async removeFiliere(id) {
        if (!config.USE_MOCK) { await request('DELETE', `/filieres/${enc(id)}`); return; }
        const [filieres, levels] = await Promise.all([list('filieres'), list('levels')]);
        if (!filieres.some((f) => f.id === id)) throw new ValidationError('Filière introuvable.');
        const count = levels.filter((l) => l.filiereId === id).length;
        if (count) throw new ValidationError(`Suppression impossible : cette filière a ${plural(count, 'classe', 'classes')}. Supprimez d'abord ses classes.`);
        await replaceAll('filieres', filieres.filter((f) => f.id !== id));
    },

    // ---- Classes
    async createLevel(input) {
        if (!config.USE_MOCK) return request('POST', '/levels', { body: input });
        const fields = await validateLevel(input, null);
        const levels = await list('levels');
        const level = { id: nextId('lvl', levels), ...fields };
        await replaceAll('levels', [...levels, level]);
        return level;
    },
    async updateLevel(id, input) {
        if (!config.USE_MOCK) return request('PUT', `/levels/${enc(id)}`, { body: input });
        const levels = await list('levels');
        const level = levels.find((l) => l.id === id);
        if (!level) throw new ValidationError('Classe introuvable.');
        Object.assign(level, await validateLevel(input, level));
        await replaceAll('levels', levels);
        return { id: level.id, name: level.name, label: level.label, filiereId: level.filiereId };
    },
    async removeLevel(id) {
        if (!config.USE_MOCK) { await request('DELETE', `/levels/${enc(id)}`); return; }
        const levels = await list('levels');
        if (!levels.some((l) => l.id === id)) throw new ValidationError('Classe introuvable.');
        const u = await levelUsage(id);
        const parts = [];
        if (u.students) parts.push(plural(u.students, 'étudiant', 'étudiants'));
        if (u.subjects) parts.push(plural(u.subjects, 'matière', 'matières'));
        if (u.units) parts.push(plural(u.units, "unité d'enseignement", "unités d'enseignement"));
        if (parts.length) throw new ValidationError(`Suppression impossible : cette classe a ${parts.join(', ')}.`);
        await replaceAll('levels', levels.filter((l) => l.id !== id));
    },

    // ---- Unités d'enseignement
    async createUnit(input) {
        if (!config.USE_MOCK) return request('POST', '/units', { body: input });
        const fields = await validateUnit(input, null);
        const units = await list('units');
        const unit = { id: nextId('ue', units), ...fields };
        await replaceAll('units', [...units, unit]);
        return unit;
    },
    async updateUnit(id, input) {
        if (!config.USE_MOCK) return request('PUT', `/units/${enc(id)}`, { body: input });
        const units = await list('units');
        const unit = units.find((u) => u.id === id);
        if (!unit) throw new ValidationError("Unité d'enseignement introuvable.");
        Object.assign(unit, await validateUnit(input, unit));
        await replaceAll('units', units);
        return unit;
    },
    async removeUnit(id) {
        if (!config.USE_MOCK) { await request('DELETE', `/units/${enc(id)}`); return; }
        const [units, subjects] = await Promise.all([list('units'), list('subjects')]);
        if (!units.some((u) => u.id === id)) throw new ValidationError("Unité d'enseignement introuvable.");
        const count = subjects.filter((s) => s.unitId === id).length;
        if (count) throw new ValidationError(`Suppression impossible : ${plural(count, 'matière est rattachée', 'matières sont rattachées')} à cette unité. Rattachez-les à une autre unité d'abord.`);
        await replaceAll('units', units.filter((u) => u.id !== id));
    },
};
