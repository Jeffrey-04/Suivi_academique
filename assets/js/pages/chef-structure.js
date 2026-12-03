/*
 * Chef : structure pédagogique — filières, classes (niveau d'une filière) et unités d'enseignement (UE).
 * Indispensable en production : sans filière ni classe, on ne peut créer ni étudiant ni matière.
 * Les règles (codes uniques, niveaux L1 à M2, suppression de ce qui est utilisé refusée…) sont celles de StructureService.
 */

import { initPage } from '../layout.js';
import { confirmRemove, openFiliereForm, openLevelForm, openUnitForm } from '../components/structure-form.js';
import { StructureService, UNIT_TYPES } from '../services/index.js';
import { esc, formatNumber } from '../utils/format.js';
import { emptyState, errorState } from '../utils/ui.js';

const $ = (id) => document.getElementById(id);
const plural = (n, one, many) => `${formatNumber(n)} ${n > 1 ? many : one}`;

const ctx = await initPage({ role: 'chef', page: 'structure' });

if (ctx) {
    let data = { filieres: [], levels: [], units: [] };
    const state = { classId: '', semester: '' };
    const filiereOf = (id) => data.filieres.find((f) => f.id === id);
    const classLabel = (level) => `${level.name} ${filiereOf(level.filiereId)?.code ?? ''}`;
    const classes = () => data.levels.map((l) => ({ id: l.id, label: `${classLabel(l)} — ${l.label} · ${filiereOf(l.filiereId)?.name ?? ''}` }));

    const actions = (kind, id, label) => `
      <div class="d-flex justify-content-center gap-1">
        <button type="button" class="table-btn-action" data-act="edit-${kind}" data-id="${esc(id)}" title="Modifier" aria-label="Modifier ${esc(label)}"><i class="bi bi-pencil"></i></button>
        <button type="button" class="table-btn-action delete" data-act="delete-${kind}" data-id="${esc(id)}" title="Supprimer" aria-label="Supprimer ${esc(label)}"><i class="bi bi-trash"></i></button>
      </div>`;

    function renderFilieres() {
        if (!data.filieres.length) {
            $('filieres').innerHTML = `<div class="card">${emptyState("Aucune filière : commencez par créer une filière, puis ses classes (L1 à M2). Vous pourrez ensuite ajouter étudiants et matières.", 'bi-diagram-3')}
              <div class="text-center pb-3"><button type="button" class="btn-custom btn-custom-primary" data-act="add-filiere"><i class="bi bi-plus-lg"></i> Créer une filière</button></div></div>`;
            return;
        }
        $('filieres').innerHTML = `<div class="row g-4 mb-2">${data.filieres.map((f) => {
            const levels = data.levels.filter((l) => l.filiereId === f.id);
            const rows = levels.length ? levels.map((l) => `
                <tr>
                  <td><div class="table-product-name">${esc(l.name)}</div><div class="table-user-sub">${esc(l.label)}</div></td>
                  <td>${formatNumber(l.students)}</td>
                  <td>${formatNumber(l.subjects)}</td>
                  <td class="d-none d-sm-table-cell">${formatNumber(l.units)}</td>
                  <td>${actions('level', l.id, `la classe ${classLabel(l)}`)}</td>
                </tr>`).join('')
                : `<tr><td colspan="5"><p class="stat-hint mb-0">Aucune classe dans cette filière.</p></td></tr>`;
            return `
            <div class="col-xl-6">
              <div class="card p-0 h-100 mb-0">
                <div class="p-4 pb-2 d-flex justify-content-between align-items-start gap-2 flex-wrap">
                  <div>
                    <h3 class="card-title mb-1">${esc(f.code)} · ${esc(f.name)}</h3>
                    <div class="stat-hint">${plural(levels.length, 'classe', 'classes')} · ${plural(levels.reduce((t, l) => t + l.students, 0), 'étudiant', 'étudiants')}</div>
                  </div>
                  <div class="d-flex gap-1">
                    <button type="button" class="btn-table-action" data-act="add-level" data-id="${esc(f.id)}"><i class="bi bi-plus-lg"></i> Classe</button>
                    ${actions('filiere', f.id, `la filière ${f.code}`)}
                  </div>
                </div>
                <div class="table-responsive">
                  <table class="table-custom">
                    <thead><tr><th>Classe</th><th>Étudiants</th><th>Matières</th><th class="d-none d-sm-table-cell">UE</th><th class="text-center">Actions</th></tr></thead>
                    <tbody>${rows}</tbody>
                  </table>
                </div>
              </div>
            </div>`;
        }).join('')}</div>`;
    }

    function renderUnits() {
        const units = data.units.filter((u) => (!state.classId || u.levelId === state.classId) && (!state.semester || u.semester === state.semester));
        const levelById = new Map(data.levels.map((l) => [l.id, l]));
        $('units-body').innerHTML = units.length ? units.map((u) => `
            <tr>
              <td><div class="table-product-name">${esc(u.code)}</div></td>
              <td>${esc(u.name)}</td>
              <td class="d-none d-md-table-cell">${esc(levelById.has(u.levelId) ? classLabel(levelById.get(u.levelId)) : '—')}</td>
              <td>${esc(u.semester)}</td>
              <td class="d-none d-lg-table-cell">${esc(UNIT_TYPES[u.type] ?? u.type)}</td>
              <td class="d-none d-md-table-cell">${formatNumber(u.subjects)}</td>
              <td>${actions('unit', u.id, `l'unité ${u.code}`)}</td>
            </tr>`).join('')
            : `<tr><td colspan="7">${emptyState(data.levels.length ? "Aucune unité d'enseignement pour cette sélection." : "Créez d'abord une classe pour y rattacher des unités d'enseignement.", 'bi-collection')}</td></tr>`;
    }

    function render() {
        const students = data.levels.reduce((t, l) => t + l.students, 0);
        $('page-subtitle').textContent = `${plural(data.filieres.length, 'filière', 'filières')} · ${plural(data.levels.length, 'classe', 'classes')} · ${plural(data.units.length, "unité d'enseignement", "unités d'enseignement")} · ${plural(students, 'étudiant', 'étudiants')}`;
        const current = state.classId;
        $('filter-class').innerHTML = '<option value="">Toutes les classes</option>' + classes().map((c) => `<option value="${esc(c.id)}"${c.id === current ? ' selected' : ''}>${esc(c.label)}</option>`).join('');
        $('btn-add-level').disabled = !data.filieres.length;
        $('btn-add-unit').disabled = !data.levels.length;
        renderFilieres();
        renderUnits();
    }

    async function load() {
        try {
            data = await StructureService.overview();
            render();
        } catch (error) {
            console.error(error);
            $('filieres').innerHTML = errorState();
        }
    }

    async function act(name, id) {
        const filiere = data.filieres.find((f) => f.id === id);
        const level = data.levels.find((l) => l.id === id);
        const unit = data.units.find((u) => u.id === id);
        let changed = null;
        if (name === 'add-filiere') changed = await openFiliereForm();
        else if (name === 'edit-filiere') changed = await openFiliereForm(filiere);
        else if (name === 'delete-filiere') changed = await confirmRemove({ title: 'Supprimer la filière ?', message: `${filiere.code} · ${filiere.name} sera supprimée.`, remove: () => StructureService.removeFiliere(id) });
        else if (name === 'add-level') changed = await openLevelForm({ filieres: data.filieres, filiereId: id ?? '' });
        else if (name === 'edit-level') changed = await openLevelForm({ level, filieres: data.filieres });
        else if (name === 'delete-level') changed = await confirmRemove({ title: 'Supprimer la classe ?', message: `La classe ${classLabel(level)} sera supprimée.`, remove: () => StructureService.removeLevel(id) });
        else if (name === 'add-unit') changed = await openUnitForm({ classes: classes(), levelId: state.classId });
        else if (name === 'edit-unit') changed = await openUnitForm({ unit, classes: classes() });
        else if (name === 'delete-unit') changed = await confirmRemove({ title: "Supprimer l'unité d'enseignement ?", message: `${unit.code} · ${unit.name} sera supprimée.`, remove: () => StructureService.removeUnit(id) });
        if (changed) await load();
    }

    $('btn-add-filiere').addEventListener('click', () => act('add-filiere'));
    $('btn-add-level').addEventListener('click', () => act('add-level'));
    $('btn-add-unit').addEventListener('click', () => act('add-unit'));
    document.querySelector('main').addEventListener('click', (e) => {
        const button = e.target.closest('[data-act]');
        if (button) act(button.dataset.act, button.dataset.id);
    });
    $('filter-class').addEventListener('change', (e) => { state.classId = e.target.value; renderUnits(); });
    $('filter-semester').addEventListener('change', (e) => { state.semester = e.target.value; renderUnits(); });

    await load();
}
