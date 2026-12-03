<?php
declare(strict_types=1);

require_once __DIR__ . '/../Database.php';
require_once __DIR__ . '/../Academic.php';
require_once __DIR__ . '/../Response.php';
require_once __DIR__ . '/../Auth.php';
require_once __DIR__ . '/../Ids.php';
require_once __DIR__ . '/BulletinController.php';

/**
 * Paramètres du chef : identité de l'établissement (relevés de notes), nom du département, dates de l'année universitaire,
 * passage à l'année suivante (archivage des notes et bulletins, passage des étudiants) et consultation des archives.
 * Mêmes règles que le frontend en mode simulé (assets/js/services/settings.js).
 */
class SettingsController
{
    /** Champs de l'identité de l'établissement : clé du formulaire → chemin dans le JSON `institution`. */
    private const IDENTITY = [
        'universityFr' => ['university', 'fr'], 'universityEn' => ['university', 'en'],
        'facultyFr'    => ['faculty', 'fr'],    'facultyEn'    => ['faculty', 'en'],
        'domainFr'     => ['domain', 'fr'],     'domainEn'     => ['domain', 'en'],
        'deanTitleFr'  => ['dean', 'title', 'fr'], 'deanTitleEn' => ['dean', 'title', 'en'],
        'deanName'     => ['dean', 'name'],
    ];
    private const NEXT_LEVEL = ['L1' => 'L2', 'L2' => 'L3', 'L3' => 'M1', 'M1' => 'M2'];

    private static function fr(string $iso): string
    {
        return date('d/m/Y', strtotime($iso));
    }

    private static function isDate(string $v): bool
    {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
            return false;
        }
        [$y, $m, $d] = array_map('intval', explode('-', $v));
        return checkdate($m, $d, $y);
    }

    private static function formatYear(array $y, string $activeId): array
    {
        return ['id' => $y['id'], 's1Start' => $y['s1_start'], 's1End' => $y['s1_end'], 's2Start' => $y['s2_start'], 's2End' => $y['s2_end'], 'active' => $y['id'] === $activeId];
    }

    public static function nextYearId(string $id): string
    {
        $first = (int)substr($id, 0, 4) + 1;
        return sprintf('%04d-%04d', $first, $first + 1);
    }

    /** Valide les dates d'une année « AAAA-AAAA ». @return array{errors: array, dates: array} */
    private static function validateDates(string $yearId, array $in): array
    {
        $errors = [];
        $first = (int)substr($yearId, 0, 4);
        $min = sprintf('%04d-07-01', $first);
        $max = sprintf('%04d-09-30', $first + 1);
        $d = [];
        foreach (['s1Start', 's1End', 's2Start', 's2End'] as $k) {
            $v = trim((string)($in[$k] ?? ''));
            if (!self::isDate($v)) {
                $errors[$k] = 'Indiquez une date valide.';
            } elseif ($v < $min || $v > $max) {
                $errors[$k] = sprintf("La date doit se situer entre le %s et le %s (année %s).", self::fr($min), self::fr($max), $yearId);
            }
            $d[$k] = $v;
        }
        if (!$errors) {
            if ($d['s1End'] <= $d['s1Start']) {
                $errors['s1End'] = 'La fin du semestre 1 doit suivre son début.';
            } elseif ($d['s2Start'] <= $d['s1End']) {
                $errors['s2Start'] = 'Le semestre 2 doit commencer après la fin du semestre 1.';
            } elseif ($d['s2End'] <= $d['s2Start']) {
                $errors['s2End'] = 'La fin du semestre 2 doit suivre son début.';
            }
        }
        return ['errors' => $errors, 'dates' => $d];
    }

    // ---- Paramètres ----------------------------------------------------------------------------------

    public function show(): void
    {
        Auth::requireRole('chef');
        $config = Academic::config();
        $db = Database::getConnection();
        $years = $db->query('SELECT * FROM academic_years ORDER BY s1_start DESC, id DESC')->fetchAll();
        $i = $config['institution'];
        Response::json([
            'department'      => $config['department'],
            'identity'        => [
                'universityFr' => $i['university']['fr'] ?? '', 'universityEn' => $i['university']['en'] ?? '',
                'facultyFr'    => $i['faculty']['fr'] ?? '',    'facultyEn'    => $i['faculty']['en'] ?? '',
                'domainFr'     => $i['domain']['fr'] ?? '',     'domainEn'     => $i['domain']['en'] ?? '',
                'deanTitleFr'  => $i['dean']['title']['fr'] ?? '', 'deanTitleEn' => $i['dean']['title']['en'] ?? '',
                'deanName'     => $i['dean']['name'] ?? '',
            ],
            'activeYear'      => $config['academic_year'],
            'currentSemester' => $config['current_semester'],
            'years'           => array_map(fn($y) => self::formatYear($y, $config['academic_year']), $years),
        ]);
    }

    /** Identité de l'établissement (imprimée sur les relevés) et nom du département. */
    public function updateIdentity(array $params, array $body): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $config = Academic::config();
        $errors = [];
        $department = trim((string)($body['department'] ?? ''));
        if (mb_strlen($department) < 3 || mb_strlen($department) > 120) {
            $errors['department'] = 'Indiquez le nom du département (3 à 120 caractères).';
        }
        $institution = $config['institution'];
        foreach (self::IDENTITY as $key => $path) {
            $v = trim((string)($body[$key] ?? ''));
            if (mb_strlen($v) < 2 || mb_strlen($v) > 120) {
                $errors[$key] = 'Champ obligatoire (2 à 120 caractères).';
                continue;
            }
            $ref = &$institution;
            foreach ($path as $p) {
                $ref = &$ref[$p];
            }
            $ref = $v;
            unset($ref);
        }
        if ($errors) {
            Response::validationError('Veuillez corriger les champs signalés.', $errors);
        }
        $up = $db->prepare('REPLACE INTO app_settings (name, value) VALUES (?, ?)');
        $up->execute(['institution', json_encode($institution, JSON_UNESCAPED_UNICODE)]);
        $up->execute(['department', json_encode($department, JSON_UNESCAPED_UNICODE)]);
        Academic::reset();
        $this->show();
    }

    /** Dates des semestres de l'année active (les années closes ne se modifient plus). */
    public function updateYear(array $params, array $body): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $config = Academic::config();
        $id = $params['id'];
        if ($id !== $config['academic_year']) {
            Response::validationError("Seules les dates de l'année en cours ({$config['academic_year']}) sont modifiables.");
        }
        $val = self::validateDates($id, $body);
        if ($val['errors']) {
            Response::validationError('Veuillez corriger les champs signalés.', $val['errors']);
        }
        $d = $val['dates'];
        $db->prepare('UPDATE academic_years SET s1_start = ?, s1_end = ?, s2_start = ?, s2_end = ? WHERE id = ?')
            ->execute([$d['s1Start'], $d['s1End'], $d['s2Start'], $d['s2End'], $id]);
        Academic::reset();
        $this->show();
    }

    // ---- Passage à l'année suivante ------------------------------------------------------------------

    /** Proposition pour chaque étudiant actif : classe supérieure si admis, sinon redoublement ; départ en fin de cycle. */
    private static function suggestions(PDO $db): array
    {
        $levels = $db->query('SELECT id, name, filiere_id FROM levels')->fetchAll();
        $students = $db->query('SELECT id, matricule, first_name AS firstName, last_name AS lastName, level_id AS levelId FROM students WHERE active = 1 ORDER BY level_id, last_name, first_name')->fetchAll();
        $results = [];
        foreach ($db->query('SELECT student_id, semester, result FROM bulletins ORDER BY semester')->fetchAll() as $b) {
            $results[$b['student_id']] = $b['result']; // S2 l'emporte sur S1 (tri par semestre)
        }
        $byId = [];
        foreach ($levels as $l) {
            $byId[$l['id']] = $l;
        }
        $rows = [];
        foreach ($students as $s) {
            $level = $byId[$s['levelId']] ?? null;
            $result = $results[$s['id']] ?? null;
            $action = 'repeat';
            $target = $s['levelId'];
            if ($result === 'Admis' && $level) {
                $next = self::NEXT_LEVEL[$level['name']] ?? null;
                $target = null;
                foreach ($levels as $l) {
                    if ($next && $l['filiere_id'] === $level['filiere_id'] && $l['name'] === $next) {
                        $target = $l['id'];
                    }
                }
                $action = $target ? 'promote' : 'leave'; // fin de cycle, ou classe supérieure inexistante
            }
            $rows[] = $s + ['result' => $result, 'action' => $action, 'targetLevelId' => $action === 'leave' ? null : $target];
        }
        return $rows;
    }

    public function rolloverPreview(): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $config = Academic::config();
        $next = self::nextYearId($config['academic_year']);
        $dates = Academic::defaultDates($next);
        $today = Academic::today($config);
        $s2Start = $config['semesters']['S2']['start'];
        Response::json([
            'activeYear'   => $config['academic_year'],
            'nextYear'     => ['id' => $next, 's1Start' => $dates['s1_start'], 's1End' => $dates['s1_end'], 's2Start' => $dates['s2_start'], 's2End' => $dates['s2_end']],
            'allowed'      => $today >= $s2Start,
            'allowedFrom'  => $s2Start,
            'drafts'       => (int)$db->query("SELECT COUNT(*) FROM grades WHERE status = 'brouillon'")->fetchColumn(),
            'grades'       => (int)$db->query('SELECT COUNT(*) FROM grades')->fetchColumn(),
            'bulletins'    => (int)$db->query('SELECT COUNT(*) FROM bulletins')->fetchColumn(),
            'slots'        => self::slotsToCopy($db, $config),
            'students'     => self::suggestions($db),
        ]);
    }

    private static function slotsToCopy(PDO $db, array $config): int
    {
        $st = $db->prepare('SELECT COUNT(*) FROM timetable_slots WHERE valid_until >= ?');
        $st->execute([$config['year_start']]);
        return (int)$st->fetchColumn();
    }

    /**
     * Passe à l'année suivante, en une transaction :
     *  1. archive les notes et bulletins de l'année active (avec la classe de chaque étudiant), puis les retire des tables courantes ;
     *  2. applique la décision prise pour chaque étudiant actif : passage (nouvelle classe), redoublement ou départ ;
     *  3. crée l'année suivante, qui devient l'année active ;
     *  4. au choix, reconduit les créneaux de l'emploi du temps sur la nouvelle année (dates décalées d'un an).
     * Possible à partir du début du semestre 2 de l'année active.
     */
    public function rollover(array $params, array $body): void
    {
        $user = Auth::requireRole('chef');
        $db = Database::getConnection();
        $config = Academic::config();
        $active = $config['academic_year'];
        $next = self::nextYearId($active);
        $today = Academic::today($config);
        $s2Start = $config['semesters']['S2']['start'];
        if ($today < $s2Start) {
            Response::validationError("Le passage à l'année suivante n'est possible qu'à partir du semestre 2 (" . self::fr($s2Start) . ').');
        }

        $val = self::validateDates($next, $body);
        $errors = $val['errors'];

        // Une décision valide par étudiant actif
        $levels = [];
        foreach ($db->query('SELECT id, filiere_id FROM levels')->fetchAll() as $l) {
            $levels[$l['id']] = $l['filiere_id'];
        }
        $students = $db->query('SELECT id, level_id FROM students WHERE active = 1')->fetchAll();
        $decisions = [];
        foreach ((array)($body['decisions'] ?? []) as $d) {
            if (is_array($d) && isset($d['studentId'])) {
                $decisions[(string)$d['studentId']] = $d;
            }
        }
        $invalid = 0;
        foreach ($students as $s) {
            $d = $decisions[$s['id']] ?? null;
            $action = $d['action'] ?? '';
            if (!in_array($action, ['promote', 'repeat', 'leave'], true) || ($action === 'promote' && !isset($levels[(string)($d['levelId'] ?? '')]))) {
                $invalid++;
            }
        }
        if ($invalid) {
            $errors['decisions'] = $invalid > 1 ? "$invalid étudiants n'ont pas de décision valide (passage avec classe, redoublement ou départ)." : "Un étudiant n'a pas de décision valide (passage avec classe, redoublement ou départ).";
        }
        if ($errors) {
            Response::validationError('Veuillez corriger les champs signalés.', $errors);
        }
        $dates = $val['dates'];

        $db->beginTransaction();
        try {
            // 1. Archives de l'année active
            $db->prepare('
                INSERT INTO grades_archive (id, academic_year, student_id, subject_id, level_id, type, value, status, entered_at, validated_at)
                SELECT g.id, ?, g.student_id, g.subject_id, s.level_id, g.type, g.value, g.status, g.entered_at, g.validated_at
                FROM grades g JOIN students s ON s.id = g.student_id
            ')->execute([$active]);
            $levelOf = [];
            foreach ($db->query('SELECT id, level_id FROM students')->fetchAll() as $s) {
                $levelOf[$s['id']] = $s['level_id'];
            }
            $insB = $db->prepare('INSERT INTO bulletins_archive (id, academic_year, student_id, level_id, semester, data) VALUES (?, ?, ?, ?, ?, ?)');
            foreach ($db->query('SELECT * FROM bulletins')->fetchAll() as $b) {
                $insB->execute([$b['id'], $active, $b['student_id'], $levelOf[$b['student_id']] ?? null, $b['semester'],
                    json_encode(BulletinController::formatStored($b), JSON_UNESCAPED_UNICODE)]);
            }
            $archivedGrades = (int)$db->query('SELECT COUNT(*) FROM grades')->fetchColumn();
            $archivedBulletins = (int)$db->query('SELECT COUNT(*) FROM bulletins')->fetchColumn();
            $db->exec('DELETE FROM grades');
            $db->exec('DELETE FROM bulletins');

            // 2. Décisions
            $promote = $db->prepare('UPDATE students SET level_id = ?, filiere_id = ? WHERE id = ?');
            $leave = $db->prepare('UPDATE students SET active = 0 WHERE id = ?');
            $counts = ['promote' => 0, 'repeat' => 0, 'leave' => 0];
            foreach ($students as $s) {
                $d = $decisions[$s['id']];
                $counts[$d['action']]++;
                if ($d['action'] === 'promote') {
                    $promote->execute([$d['levelId'], $levels[$d['levelId']], $s['id']]);
                } elseif ($d['action'] === 'leave') {
                    $leave->execute([$s['id']]);
                }
            }

            // 3. Nouvelle année active
            $db->prepare('INSERT INTO academic_years (id, s1_start, s1_end, s2_start, s2_end, created_at) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$next, $dates['s1Start'], $dates['s1End'], $dates['s2Start'], $dates['s2End'], $today]);

            // 4. Emploi du temps reconduit (mêmes jours et heures, dates décalées d'un an)
            $copied = 0;
            if (!empty($body['copyTimetable'])) {
                $slots = $db->prepare('SELECT * FROM timetable_slots WHERE valid_until >= ? ORDER BY id');
                $slots->execute([$config['year_start']]);
                $ins = $db->prepare('INSERT INTO timetable_slots (id, subject_id, weekday, start_time, end_time, room, valid_from, valid_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
                foreach ($slots->fetchAll() as $sl) {
                    $from = max($dates['s1Start'], (new DateTimeImmutable($sl['valid_from']))->modify('+1 year')->format('Y-m-d'));
                    $until = min($dates['s2End'], (new DateTimeImmutable($sl['valid_until']))->modify('+1 year')->format('Y-m-d'));
                    if ($from <= $until) {
                        $ins->execute([Ids::next($db, 'slt'), $sl['subject_id'], $sl['weekday'], $sl['start_time'], $sl['end_time'], $sl['room'], $from, $until]);
                        $copied++;
                    }
                }
            }
            $db->commit();
        } catch (Throwable $e) {
            $db->rollBack();
            Response::serverError($e, "Le passage à l'année suivante a échoué");
        }
        Academic::reset();
        app_log("Passage à l'année $next par {$user['id']} : {$counts['promote']} passages, {$counts['repeat']} redoublements, {$counts['leave']} départs.");

        Response::json([
            'previousYear'      => $active,
            'activeYear'        => $next,
            'promoted'          => $counts['promote'],
            'repeated'          => $counts['repeat'],
            'left'              => $counts['leave'],
            'archivedGrades'    => $archivedGrades,
            'archivedBulletins' => $archivedBulletins,
            'copiedSlots'       => $copied,
        ]);
    }

    // ---- Archives (années closes) --------------------------------------------------------------------

    public function archives(): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $rows = $db->query('
            SELECT y.id AS year,
                   (SELECT COUNT(*) FROM bulletins_archive b WHERE b.academic_year = y.id) AS bulletins,
                   (SELECT COUNT(*) FROM grades_archive g WHERE g.academic_year = y.id) AS grades
            FROM academic_years y
            WHERE y.id <> (SELECT id FROM academic_years ORDER BY s1_start DESC, id DESC LIMIT 1)
            ORDER BY y.s1_start DESC
        ')->fetchAll();
        Response::json(array_map(fn($r) => ['year' => $r['year'], 'bulletins' => (int)$r['bulletins'], 'grades' => (int)$r['grades']], $rows));
    }

    public function archivedBulletins(array $params, array $body, array $query): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $sql = 'SELECT b.id, b.student_id, b.level_id, b.semester, b.data, s.matricule, s.first_name, s.last_name
                FROM bulletins_archive b LEFT JOIN students s ON s.id = b.student_id
                WHERE b.academic_year = ?';
        $bind = [$params['year']];
        if (!empty($query['semester'])) {
            $sql .= ' AND b.semester = ?';
            $bind[] = $query['semester'];
        }
        $st = $db->prepare($sql . ' ORDER BY s.last_name, s.first_name, b.semester');
        $st->execute($bind);
        $rows = [];
        foreach ($st->fetchAll() as $r) {
            $data = json_decode((string)$r['data'], true) ?: [];
            $rows[] = [
                'id' => $r['id'], 'academicYear' => $params['year'], 'studentId' => $r['student_id'], 'levelId' => $r['level_id'], 'semester' => $r['semester'],
                'student' => ['matricule' => $r['matricule'], 'firstName' => $r['first_name'], 'lastName' => $r['last_name']],
                'average' => $data['average'] ?? null, 'mention' => $data['mention'] ?? null, 'result' => $data['result'] ?? null,
                'rank' => $data['rank'] ?? null, 'classSize' => $data['classSize'] ?? null,
            ];
        }
        Response::json($rows);
    }

    public function archivedDocument(array $params): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $st = $db->prepare('SELECT * FROM bulletins_archive WHERE academic_year = ? AND id = ?');
        $st->execute([$params['year'], $params['id']]);
        $archive = $st->fetch();
        if (!$archive) {
            Response::json(['message' => 'Bulletin introuvable.'], 404);
        }
        $sst = $db->prepare('SELECT id, matricule, first_name AS firstName, last_name AS lastName, birth_date AS birthDate, birth_place AS birthPlace, email, phone, filiere_id AS filiereId, level_id AS levelId, photo FROM students WHERE id = ?');
        $sst->execute([$archive['student_id']]);
        $student = $sst->fetch();
        if (!$student) {
            Response::json(['message' => 'Étudiant introuvable.'], 404);
        }
        Response::json(BulletinController::archivedDocument($db, $archive, $student, Academic::config()));
    }
}
