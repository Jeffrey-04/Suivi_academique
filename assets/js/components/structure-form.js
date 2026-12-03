/*
 * Structure pédagogique : formulaires (filière, classe, unité d'enseignement) et suppressions, pour le chef.
 * Les contrôles (codes uniques, niveaux autorisés, éléments utilisés…) sont ceux de StructureService :
 * les formulaires n'affichent que ses messages, sous les champs concernés.
 */

import { LEVEL_NAMES, StructureService, UNIT_TYPES } from '../services/index.js';
import { confirmDialog, openFormModal, toast } from '../utils/dialogs.js';
import { inputField, selectField } from './fields.js';

const options = (entries) => entries.map(([value, label]) => ({ value, label }));

/** Filière : création (filiere = null) ou modification. Retourne la filière enregistrée, ou null. */
export function openFiliereForm(filiere = null) {
    return openFormModal({
        title: filiere ? 'Modifier la filière' : 'Nouvelle filière',
        submitLabel: filiere ? 'Enregistrer' : 'Ajouter la filière',
        body: `
          <div class="row g-3">
            ${inputField({ label: 'Code', name: 'code', value: filiere?.code ?? '', required: true, col: 'col-md-4', placeholder: 'Ex. GL', attrs: 'maxlength="10" autocapitalize="characters"' })}
            ${inputField({ label: 'Nom de la filière', name: 'name', value: filiere?.name ?? '', required: true, col: 'col-md-8', placeholder: 'Ex. Génie Logiciel', attrs: 'maxlength="120"' })}
            <div class="col-12"><p class="stat-hint mb-0">Le code entre dans les matricules générés automatiquement (ex. 26GL2001).</p></div>
          </div>`,
        async onSubmit(values) {
            const saved = filiere ? await StructureService.updateFiliere(filiere.id, values) : await StructureService.createFiliere(values);
            toast(filiere ? 'Filière modifiée.' : `Filière ${saved.code} ajoutée.`);
            return saved;
        },
    });
}

/** Classe : création (level = null, filiereId facultatif) ou modification. */
export function openLevelForm({ level = null, filieres, filiereId = '' }) {
    return openFormModal({
        title: level ? 'Modifier la classe' : 'Nouvelle classe',
        submitLabel: level ? 'Enregistrer' : 'Ajouter la classe',
        body: `
          <div class="row g-3">
            ${selectField({ label: 'Filière', name: 'filiereId', value: level?.filiereId ?? filiereId, required: true, options: filieres.map((f) => ({ value: f.id, label: `${f.code} — ${f.name}` })), placeholder: 'Choisir une filière' })}
            ${selectField({ label: 'Niveau', name: 'name', value: level?.name ?? '', required: true, options: options(Object.entries(LEVEL_NAMES).map(([k, v]) => [k, `${k} — ${v}`])), placeholder: 'Choisir un niveau' })}
            <div class="col-12"><p class="stat-hint mb-0">Une classe = un niveau d'une filière (ex. L2 Génie Logiciel). Elle ne change plus de filière ni de niveau une fois utilisée.</p></div>
          </div>`,
        async onSubmit(values) {
            const saved = level ? await StructureService.updateLevel(level.id, values) : await StructureService.createLevel(values);
            toast(level ? 'Classe modifiée.' : 'Classe ajoutée.');
            return saved;
        },
    });
}

/** Unité d'enseignement : création (unit = null, levelId facultatif) ou modification. classes : [{ id, label }]. */
export function openUnitForm({ unit = null, classes, levelId = '' }) {
    return openFormModal({
        title: unit ? "Modifier l'unité d'enseignement" : "Nouvelle unité d'enseignement",
        submitLabel: unit ? 'Enregistrer' : "Ajouter l'unité",
        size: 'modal-lg',
        body: `
          <div class="row g-3">
            ${inputField({ label: 'Code', name: 'code', value: unit?.code ?? '', required: true, col: 'col-md-4', placeholder: 'Ex. UE1GL2', attrs: 'maxlength="12" autocapitalize="characters"' })}
            ${inputField({ label: 'Intitulé', name: 'name', value: unit?.name ?? '', required: true, col: 'col-md-8', placeholder: 'Ex. Algorithmique et programmation', attrs: 'maxlength="120"' })}
            ${selectField({ label: 'Type', name: 'type', value: unit?.type ?? '', required: true, col: 'col-md-4', options: options(Object.entries(UNIT_TYPES)), placeholder: 'Choisir' })}
            ${selectField({ label: 'Classe', name: 'levelId', value: unit?.levelId ?? levelId, required: true, col: 'col-md-5', options: classes.map((c) => ({ value: c.id, label: c.label })), placeholder: 'Choisir une classe' })}
            ${selectField({ label: 'Semestre', name: 'semester', value: unit?.semester ?? '', required: true, col: 'col-md-3', options: [{ value: 'S1', label: 'S1' }, { value: 'S2', label: 'S2' }], placeholder: 'Choisir' })}
            <div class="col-12"><p class="stat-hint mb-0">Les matières se rattachent à une UE dans la page « Matières ». Sur le relevé, la moyenne d'une UE est pondérée par les crédits de ses matières.</p></div>
          </div>`,
        async onSubmit(values) {
            const saved = unit ? await StructureService.updateUnit(unit.id, values) : await StructureService.createUnit(values);
            toast(unit ? 'Unité modifiée.' : `Unité ${saved.code} ajoutée.`);
            return saved;
        },
    });
}

/** Confirmation puis suppression ; un refus du service (élément utilisé) est affiché tel quel. Retourne true si supprimé. */
export async function confirmRemove({ title, message, remove }) {
    if (!await confirmDialog({ title, message, details: ['Cette action est définitive.'], confirmLabel: 'Supprimer', danger: true })) return false;
    try {
        await remove();
        toast('Suppression effectuée.');
        return true;
    } catch (error) {
        toast(error.message, { type: 'danger' });
        return false;
    }
}
