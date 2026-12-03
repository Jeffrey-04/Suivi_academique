/*
 * Chef : bulletin d'un étudiant (?student=stu-001[&semester=S2]) : aperçu, génération / régénération, PDF, impression.
 * Bulletin d'une année close : ?archive=2026-2027&id=blt-001 (lecture seule).
 */

import { url } from '../config.js';
import { initPage } from '../layout.js';
import { initBulletinPage } from '../components/bulletin-page.js';

const ctx = await initPage({ role: 'chef', page: 'bulletins' });

if (ctx) {
    const params = new URLSearchParams(window.location.search);
    const semester = ['S1', 'S2'].includes(params.get('semester')) ? params.get('semester') : undefined;
    const archive = params.get('archive') && params.get('id') ? { year: params.get('archive'), id: params.get('id') } : null;
    await initBulletinPage({
        studentId: params.get('student'), semester, archive,
        actor: { id: ctx.user.id, role: ctx.user.role },
        listUrl: url('pages/chef/bulletins.html'),
    });
}
