/* Étudiants actifs : ceux qui ont quitté le département (passage à l'année suivante) gardent leur historique mais
   ne figurent plus dans les classes, les feuilles de notes, les bulletins ni les statistiques. */

import { config } from '../config.js';
import { semesterScope } from '../utils/calculs.js';
import { list } from './data.js';

export const isActive = (student) => student.active !== false;
export const activeStudents = async () => (await list('students')).filter(isActive);

/** Matières et séances du semestre en cours (bilan d'heures). */
export const hoursScope = (subjects, sessions) => semesterScope({
    subjects, sessions, semester: config.CURRENT_SEMESTER, from: config.SEMESTER_START, to: config.SEMESTER_END,
});
