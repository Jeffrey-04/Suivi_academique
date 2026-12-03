/*
 * Chef : paramètres de l'application.
 *  - Année universitaire en cours : dates des semestres (le semestre en cours se déduit de la date du jour) ;
 *  - Établissement : identité imprimée sur les relevés de notes, nom du département ;
 *  - Passage à l'année suivante : archive les notes et bulletins de l'année, passe les étudiants en classe supérieure
 *    (ou les maintient, ou enregistre leur départ), crée l'année suivante, reconduit l'emploi du temps ;
 *  - Archives : bulletins des années closes, consultables et imprimables.
 * Les règles sont celles de SettingsService ; la page affiche ses messages.
 */

import { url } from '../config.js';
import { initPage } from '../layout.js';
import { inputField } from '../components/fields.js';
import { DECISIONS, ReferenceService, SettingsService } from '../services/index.js';
import { bindInlineForm, confirmDialog, queueToast, toast } from '../utils/dialogs.js';
import { esc, formatDate, formatGrade, formatNumber, fullName } from '../utils/format.js';
import { emptyState, errorState } from '../utils/ui.js';

const $ = (id) => document.getElementById(id);
const plural = (n, one, many) => `${formatNumber(n)} ${n > 1 ? many : one}`;

const ctx = await initPage({ role: 'chef', page: 'settings' });

function formCard(id, title, hint, fields, submitLabel) {
    return `
      <div class="card mb-0" id="${id}">
        <div class="card-header mb-1"><h3 class="card-title">${esc(title)}</h3></div>
        <p class="stat-hint mb-3">${hint}</p>
        <form novalidate data-form="${id}">
          <div class="row g-3">${fields}</div>
          <div class="alert alert-danger d-none mt-3 mb-0" role="alert" data-form-error></div>
          <div class="d-flex justify-content-end mt-4"><button type="submit" class="btn-custom btn-custom-primary">${esc(submitLabel)}</button></div>
        </form>
      </div>`;
}

const dateField = (label, name, value, id) => inputField({ label, name, id, type: 'date', value, required: true, col: 'col-sm-6 col-lg-3' });

if (ctx) {
    const root = $('settings-root');
    let settings = null;
    let classes = [];
    let preview = null;

    function render() {
        const year = settings.years.find((y) => y.active);
        const id = settings.identity;
        const archived = settings.years.filter((y) => !y.active);
        root.innerHTML = `
          <div class="d-flex flex-column gap-4">
            ${formCard('year', `Année universitaire ${year.id}`,
                `Semestre en cours : <strong>${esc(settings.currentSemester)}</strong>. Il se déduit de la date du jour : le semestre 2 commence à la date indiquée. Les bilans d'heures portent sur le semestre en cours.`,
                `${dateField('Début du semestre 1', 's1Start', year.s1Start, 'y-s1Start')}${dateField('Fin du semestre 1', 's1End', year.s1End, 'y-s1End')}
                 ${dateField('Début du semestre 2', 's2Start', year.s2Start, 'y-s2Start')}${dateField('Fin du semestre 2', 's2End', year.s2End, 'y-s2End')}`,
                'Enregistrer les dates')}
            ${formCard('identity', 'Établissement',
                'Ces informations sont imprimées sur les relevés de notes (en français et en anglais).',
                `${inputField({ label: 'Département', name: 'department', value: settings.department, required: true, col: 'col-12' })}
                 ${inputField({ label: 'Université (français)', name: 'universityFr', value: id.universityFr, required: true })}
                 ${inputField({ label: 'Université (anglais)', name: 'universityEn', value: id.universityEn, required: true })}
                 ${inputField({ label: 'Faculté ou école (français)', name: 'facultyFr', value: id.facultyFr, required: true })}
                 ${inputField({ label: 'Faculté ou école (anglais)', name: 'facultyEn', value: id.facultyEn, required: true })}
                 ${inputField({ label: 'Domaine (français)', name: 'domainFr', value: id.domainFr, required: true })}
                 ${inputField({ label: 'Domaine (anglais)', name: 'domainEn', value: id.domainEn, required: true })}
                 ${inputField({ label: 'Titre du signataire (français)', name: 'deanTitleFr', value: id.deanTitleFr, required: true })}
                 ${inputField({ label: 'Titre du signataire (anglais)', name: 'deanTitleEn', value: id.deanTitleEn, required: true })}
                 ${inputField({ label: 'Nom du signataire', name: 'deanName', value: id.deanName, required: true, col: 'col-12' })}`,
                "Enregistrer l'établissement")}
            <div class="card mb-0" id="rollover">
              <div class="card-header mb-1"><h3 class="card-title">Passage à l'année suivante</h3></div>
              <div id="rollover-body"><div class="empty-state" aria-busy="true"><div class="spinner-border spinner-border-sm" role="status"></div><p>Chargement…</p></div></div>
            </div>
            <div class="card mb-0" id="archives">
              <div class="card-header mb-1"><h3 class="card-title">Archives des années closes</h3></div>
              ${archived.length ? `
                <div class="row g-3 mb-3">
                  <div class="col-sm-6"><label for="archive-year" class="form-label-custom">Année</label>
                    <select class="form-select-custom" id="archive-year">${archived.map((y) => `<option value="${esc(y.id)}">${esc(y.id)}</option>`).join('')}</select></div>
                  <div class="col-sm-6"><label for="archive-semester" class="form-label-custom">Semestre</label>
                    <select class="form-select-custom" id="archive-semester"><option value="">Les deux semestres</option><option value="S1">Semestre 1</option><option value="S2">Semestre 2</option></select></div>
                </div>
                <div id="archive-list"></div>`
                : emptyState("Aucune année close pour l'instant. Au passage à l'année suivante, les notes et les bulletins de l'année sont archivés ici.", 'bi-archive')}
            </div>
          </div>`;

        bindInlineForm(root.querySelector('[data-form="year"]'), {
            onSubmit: (values) => SettingsService.updateYear(year.id, values),
            onDone: () => { queueToast('Dates de l\'année enregistrées.'); window.location.reload(); },
        });
        bindInlineForm(root.querySelector('[data-form="identity"]'), {
            onSubmit: (values) => SettingsService.updateIdentity(values),
            onDone: () => { queueToast('Établissement enregistré.'); window.location.reload(); },
        });
        if (archived.length) {
            $('archive-year').addEventListener('change', loadArchive);
            $('archive-semester').addEventListener('change', loadArchive);
            loadArchive();
        }
        loadRollover();
    }

    // ---- Passage à l'année suivante -----------------------------------------------------------------
    async function loadRollover() {
        const body = $('rollover-body');
        try {
            preview = await SettingsService.rolloverPreview();
        } catch (error) {
            console.error(error);
            body.innerHTML = errorState();
            return;
        }
        const next = preview.nextYear;
        body.innerHTML = `
          <p class="stat-hint mb-3">Clôt l'année ${esc(preview.activeYear)} et ouvre l'année ${esc(next.id)} : les ${plural(preview.grades, 'note', 'notes')} et
            ${plural(preview.bulletins, 'bulletin', 'bulletins')} de l'année sont <strong>archivés</strong> (consultables ci-dessous),
            chaque étudiant passe en classe supérieure, redouble ou quitte le département, et l'emploi du temps peut être reconduit.</p>
          ${preview.allowed ? '' : `<div class="info-banner is-warning mb-3"><i class="bi bi-info-circle"></i> Possible à partir du début du semestre 2 (${esc(formatDate(preview.allowedFrom))}).</div>`}
          ${preview.drafts ? `<div class="info-banner is-warning mb-3"><i class="bi bi-exclamation-triangle"></i> ${plural(preview.drafts, 'note est encore en brouillon', 'notes sont encore en brouillon')} : validez-les avant le passage si elles doivent compter.</div>` : ''}
          <button type="button" class="btn-custom btn-custom-light" id="btn-prepare"${preview.allowed ? '' : ' disabled'}><i class="bi bi-list-check"></i> Préparer le passage (${plural(preview.students.length, 'étudiant', 'étudiants')})</button>
          <div id="rollover-form" class="mt-3"></div>`;
        $('btn-prepare').addEventListener('click', renderRolloverForm);
    }

    function renderRolloverForm() {
        const next = preview.nextYear;
        const classOptions = (selected) => classes.map((c) => `<option value="${esc(c.id)}"${c.id === selected ? ' selected' : ''}>${esc(c.short)}</option>`).join('');
        const classShort = (id) => classes.find((c) => c.id === id)?.short ?? '—';
        const rows = preview.students.map((s) => `
            <tr data-student="${esc(s.id)}">
              <td><div class="table-product-name">${esc(fullName(s))}</div><div class="table-user-sub">${esc(s.matricule)}</div></td>
              <td>${esc(classShort(s.levelId))}</td>
              <td class="d-none d-md-table-cell">${esc(s.result ?? 'Pas de bulletin')}</td>
              <td><select class="form-select-custom" data-action aria-label="Décision pour ${esc(fullName(s))}">${Object.entries(DECISIONS).map(([k, v]) => `<option value="${k}"${k === s.action ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></td>
              <td><select class="form-select-custom" data-level aria-label="Classe de ${esc(fullName(s))} l'an prochain"${s.action === 'promote' ? '' : ' disabled'}>${classOptions(s.targetLevelId ?? s.levelId)}</select></td>
            </tr>`).join('');
        $('rollover-form').innerHTML = `
          <form novalidate data-form="rollover">
            <h4 class="settings-title mt-2">Dates de l'année ${esc(next.id)}</h4>
            <div class="row g-3 mb-3">
              ${dateField('Début du semestre 1', 's1Start', next.s1Start, 'n-s1Start')}${dateField('Fin du semestre 1', 's1End', next.s1End, 'n-s1End')}
              ${dateField('Début du semestre 2', 's2Start', next.s2Start, 'n-s2Start')}${dateField('Fin du semestre 2', 's2End', next.s2End, 'n-s2End')}
            </div>
            <h4 class="settings-title">Décision pour chaque étudiant</h4>
            <p class="stat-hint">Proposition : classe supérieure pour les admis (départ en fin de cycle), redoublement sinon. Ajustez si besoin.</p>
            <div class="table-responsive mb-3" data-field>
              <table class="table-custom">
                <thead><tr><th>Étudiant</th><th>Classe</th><th class="d-none d-md-table-cell">Résultat</th><th>Décision</th><th>Classe l'an prochain</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>
              <input type="hidden" name="decisions">
            </div>
            <div class="form-check mb-3">
              <input class="form-check-input" type="checkbox" id="copy-timetable" name="copyTimetable" value="1" checked>
              <label class="form-check-label" for="copy-timetable">Reconduire l'emploi du temps (${plural(preview.slots, 'créneau', 'créneaux')}, mêmes jours et heures, dates décalées d'un an)</label>
            </div>
            <div class="alert alert-danger d-none mb-3" role="alert" data-form-error></div>
            <div class="d-flex justify-content-end"><button type="submit" class="btn-custom btn-custom-primary"><i class="bi bi-arrow-right-circle"></i> Passer à l'année ${esc(next.id)}</button></div>
          </form>`;
        const form = root.querySelector('[data-form="rollover"]');
        form.addEventListener('change', (e) => {
            if (!e.target.matches('[data-action]')) return;
            e.target.closest('tr').querySelector('[data-level]').disabled = e.target.value !== 'promote';
        });
        const decisions = () => [...form.querySelectorAll('tr[data-student]')].map((tr) => ({
            studentId: tr.dataset.student, action: tr.querySelector('[data-action]').value, levelId: tr.querySelector('[data-level]').value,
        }));
        bindInlineForm(form, {
            async onSubmit(values) {
                const list = decisions();
                const count = (a) => list.filter((d) => d.action === a).length;
                const ok = await confirmDialog({
                    title: `Passer à l'année ${next.id} ?`,
                    message: `L'année ${preview.activeYear} sera close : ses notes et ses bulletins seront archivés et ne seront plus modifiables.`,
                    details: [
                        `${plural(count('promote'), 'passage', 'passages')} en classe supérieure, ${plural(count('repeat'), 'redoublement', 'redoublements')}, ${plural(count('leave'), 'départ', 'départs')}.`,
                        values.copyTimetable ? "L'emploi du temps est reconduit sur la nouvelle année." : "L'emploi du temps n'est pas reconduit.",
                        'Pensez à exporter une sauvegarde de la base (phpMyAdmin) avant cette opération.',
                    ],
                    confirmLabel: `Passer à ${next.id}`,
                });
                if (!ok) return null;
                return SettingsService.rollover({ ...values, decisions: list, copyTimetable: values.copyTimetable === '1' });
            },
            onDone(result) {
                if (!result) return;
                queueToast(`Année ${result.activeYear} ouverte : ${result.promoted} passages, ${result.repeated} redoublements, ${result.left} départs ; ${result.archivedBulletins} bulletins archivés.`);
                window.location.reload();
            },
        });
    }

    // ---- Archives -----------------------------------------------------------------------------------
    async function loadArchive() {
        const list = $('archive-list');
        const year = $('archive-year').value;
        try {
            const rows = await SettingsService.archivedBulletins(year, { semester: $('archive-semester').value || undefined });
            const classShort = (id) => classes.find((c) => c.id === id)?.short ?? '—';
            list.innerHTML = rows.length ? `
              <div class="table-responsive"><table class="table-custom">
                <thead><tr><th>Étudiant</th><th>Classe</th><th>Semestre</th><th>Moyenne</th><th class="d-none d-md-table-cell">Résultat</th><th class="text-center">Bulletin</th></tr></thead>
                <tbody>${rows.map((b) => `
                  <tr>
                    <td><div class="table-product-name">${esc(fullName(b.student))}</div><div class="table-user-sub">${esc(b.student.matricule ?? '')}</div></td>
                    <td>${esc(classShort(b.levelId))}</td>
                    <td>${esc(b.semester)}</td>
                    <td>${b.average === null ? '—' : esc(formatGrade(b.average))}</td>
                    <td class="d-none d-md-table-cell">${esc(b.result ?? '—')}</td>
                    <td class="text-center"><a class="btn-table-action" href="${esc(url('pages/chef/bulletin.html'))}?archive=${encodeURIComponent(year)}&amp;id=${encodeURIComponent(b.id)}"><i class="bi bi-eye"></i> Voir</a></td>
                  </tr>`).join('')}</tbody>
              </table></div>`
                : emptyState('Aucun bulletin archivé pour cette sélection.', 'bi-archive');
        } catch (error) {
            console.error(error);
            list.innerHTML = errorState();
        }
    }

    try {
        [settings, classes] = await Promise.all([SettingsService.get(), ReferenceService.classes()]);
        $('page-subtitle').textContent = `Année universitaire ${settings.activeYear} · semestre ${settings.currentSemester} en cours`;
        render();
    } catch (error) {
        console.error(error);
        root.innerHTML = errorState();
    }
}
