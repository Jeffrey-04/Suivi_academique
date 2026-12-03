<?php
declare(strict_types=1);

require_once __DIR__ . '/../Database.php';
require_once __DIR__ . '/../Response.php';
require_once __DIR__ . '/../Auth.php';
require_once __DIR__ . '/../Ids.php';

/**
 * Structure pédagogique (chef) : filières, classes (niveau d'une filière) et unités d'enseignement (UE).
 * Mêmes règles que le frontend en mode simulé (assets/js/services/structure.js) :
 *  - une classe a un niveau L1, L2, L3, M1 ou M2 (le chiffre du niveau entre dans le matricule, le cycle dans le relevé) ;
 *  - on ne supprime pas ce qui est utilisé (filière avec classes ; classe avec étudiants, matières ou UE ; UE avec matières) ;
 *  - une classe utilisée ne change ni de filière ni de niveau ; une UE utilisée ne change ni de classe ni de semestre.
 */
class StructureController
{
    public const LEVEL_NAMES = ['L1' => 'Licence 1', 'L2' => 'Licence 2', 'L3' => 'Licence 3', 'M1' => 'Master 1', 'M2' => 'Master 2'];

    private static function plural(int $n, string $one, string $many): string
    {
        return $n . ' ' . ($n > 1 ? $many : $one);
    }

    private static function count(PDO $db, string $sql, string $id): int
    {
        $st = $db->prepare($sql);
        $st->execute([$id]);
        return (int)$st->fetchColumn();
    }

    private static function levelUsage(PDO $db, string $id): array
    {
        return [
            'students' => self::count($db, 'SELECT COUNT(*) FROM students WHERE level_id = ?', $id),
            'subjects' => self::count($db, 'SELECT COUNT(*) FROM subjects WHERE level_id = ?', $id),
            'units'    => self::count($db, 'SELECT COUNT(*) FROM units WHERE level_id = ?', $id),
        ];
    }

    /** Filières, classes et UE avec leurs effectifs (page « Filières et classes »). */
    public function overview(): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $filieres = $db->query('SELECT f.id, f.code, f.name, (SELECT COUNT(*) FROM levels l WHERE l.filiere_id = f.id) AS levels FROM filieres f ORDER BY f.code')->fetchAll();
        $levels = $db->query('
            SELECT l.id, l.name, l.label, l.filiere_id AS filiereId,
                   (SELECT COUNT(*) FROM students s WHERE s.level_id = l.id AND s.active = 1) AS students,
                   (SELECT COUNT(*) FROM subjects sb WHERE sb.level_id = l.id) AS subjects,
                   (SELECT COUNT(*) FROM units u WHERE u.level_id = l.id) AS units
            FROM levels l ORDER BY l.filiere_id, l.name')->fetchAll();
        $units = $db->query('
            SELECT u.id, u.code, u.name, u.type, u.level_id AS levelId, u.semester,
                   (SELECT COUNT(*) FROM subjects sb WHERE sb.unit_id = u.id) AS subjects
            FROM units u ORDER BY u.level_id, u.semester, u.code')->fetchAll();
        $int = function (array $rows, array $keys) {
            return array_map(function ($r) use ($keys) {
                foreach ($keys as $k) {
                    $r[$k] = (int)$r[$k];
                }
                return $r;
            }, $rows);
        };
        Response::json([
            'filieres' => $int($filieres, ['levels']),
            'levels'   => $int($levels, ['students', 'subjects', 'units']),
            'units'    => $int($units, ['subjects']),
        ]);
    }

    // ---- Filières --------------------------------------------------------------------------------------

    private static function validateFiliere(PDO $db, array $body, ?string $ownId): array
    {
        $errors = [];
        $code = strtoupper(trim((string)($body['code'] ?? '')));
        $name = trim((string)($body['name'] ?? ''));
        if (!preg_match('/^[A-Z][A-Z0-9]{1,9}$/', $code)) {
            $errors['code'] = 'Code de 2 à 10 lettres ou chiffres, commençant par une lettre (ex. GL).';
        } elseif (self::count($db, 'SELECT COUNT(*) FROM filieres WHERE code = ? AND id <> ' . $db->quote($ownId ?? ''), $code) > 0) {
            $errors['code'] = 'Ce code est déjà utilisé par une autre filière.';
        }
        if (mb_strlen($name) < 3) {
            $errors['name'] = 'Le nom est obligatoire (3 caractères minimum).';
        } elseif (mb_strlen($name) > 120) {
            $errors['name'] = 'Le nom ne doit pas dépasser 120 caractères.';
        }
        if ($errors) {
            Response::validationError('Veuillez corriger les champs signalés.', $errors);
        }
        return ['code' => $code, 'name' => $name];
    }

    public function createFiliere(array $params, array $body): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $d = self::validateFiliere($db, $body, null);
        $id = Ids::next($db, 'fil');
        $db->prepare('INSERT INTO filieres (id, code, name) VALUES (?, ?, ?)')->execute([$id, $d['code'], $d['name']]);
        Response::json(['id' => $id] + $d, 201);
    }

    public function updateFiliere(array $params, array $body): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $id = $params['id'];
        if (self::count($db, 'SELECT COUNT(*) FROM filieres WHERE id = ?', $id) === 0) {
            Response::validationError('Filière introuvable.');
        }
        $d = self::validateFiliere($db, $body, $id);
        $db->prepare('UPDATE filieres SET code = ?, name = ? WHERE id = ?')->execute([$d['code'], $d['name'], $id]);
        Response::json(['id' => $id] + $d);
    }

    public function deleteFiliere(array $params): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $id = $params['id'];
        if (self::count($db, 'SELECT COUNT(*) FROM filieres WHERE id = ?', $id) === 0) {
            Response::validationError('Filière introuvable.');
        }
        $levels = self::count($db, 'SELECT COUNT(*) FROM levels WHERE filiere_id = ?', $id);
        if ($levels > 0) {
            Response::validationError('Suppression impossible : cette filière a ' . self::plural($levels, 'classe', 'classes') . '. Supprimez d\'abord ses classes.');
        }
        $db->prepare('DELETE FROM filieres WHERE id = ?')->execute([$id]);
        Response::noContent();
    }

    // ---- Classes (niveaux) ---------------------------------------------------------------------------

    private static function validateLevel(PDO $db, array $body, ?array $existing): array
    {
        $errors = [];
        $filiereId = trim((string)($body['filiereId'] ?? ''));
        $name = strtoupper(trim((string)($body['name'] ?? '')));
        if (self::count($db, 'SELECT COUNT(*) FROM filieres WHERE id = ?', $filiereId) === 0) {
            $errors['filiereId'] = 'Choisissez une filière.';
        }
        if (!isset(self::LEVEL_NAMES[$name])) {
            $errors['name'] = 'Choisissez un niveau (L1, L2, L3, M1 ou M2).';
        }
        if (!$errors) {
            $dup = $db->prepare('SELECT COUNT(*) FROM levels WHERE filiere_id = ? AND name = ? AND id <> ?');
            $dup->execute([$filiereId, $name, $existing['id'] ?? '']);
            if ((int)$dup->fetchColumn() > 0) {
                $errors['name'] = 'Cette classe existe déjà dans cette filière.';
            }
        }
        if (!$errors && $existing && ($existing['filiere_id'] !== $filiereId || $existing['name'] !== $name)) {
            $usage = self::levelUsage($db, $existing['id']);
            if ($usage['students'] || $usage['subjects'] || $usage['units']) {
                $errors['name'] = 'Filière et niveau non modifiables : des étudiants, des matières ou des unités d\'enseignement sont rattachés à cette classe.';
            }
        }
        if ($errors) {
            Response::validationError('Veuillez corriger les champs signalés.', $errors);
        }
        return ['name' => $name, 'label' => self::LEVEL_NAMES[$name], 'filiereId' => $filiereId];
    }

    public function createLevel(array $params, array $body): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $d = self::validateLevel($db, $body, null);
        $id = Ids::next($db, 'lvl');
        $db->prepare('INSERT INTO levels (id, name, label, filiere_id) VALUES (?, ?, ?, ?)')->execute([$id, $d['name'], $d['label'], $d['filiereId']]);
        Response::json(['id' => $id] + $d, 201);
    }

    public function updateLevel(array $params, array $body): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $st = $db->prepare('SELECT * FROM levels WHERE id = ?');
        $st->execute([$params['id']]);
        $existing = $st->fetch();
        if (!$existing) {
            Response::validationError('Classe introuvable.');
        }
        $d = self::validateLevel($db, $body, $existing);
        $db->prepare('UPDATE levels SET name = ?, label = ?, filiere_id = ? WHERE id = ?')->execute([$d['name'], $d['label'], $d['filiereId'], $existing['id']]);
        Response::json(['id' => $existing['id']] + $d);
    }

    public function deleteLevel(array $params): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $id = $params['id'];
        if (self::count($db, 'SELECT COUNT(*) FROM levels WHERE id = ?', $id) === 0) {
            Response::validationError('Classe introuvable.');
        }
        $u = self::levelUsage($db, $id);
        $parts = [];
        if ($u['students']) $parts[] = self::plural($u['students'], 'étudiant', 'étudiants');
        if ($u['subjects']) $parts[] = self::plural($u['subjects'], 'matière', 'matières');
        if ($u['units']) $parts[] = self::plural($u['units'], 'unité d\'enseignement', 'unités d\'enseignement');
        if ($parts) {
            Response::validationError('Suppression impossible : cette classe a ' . implode(', ', $parts) . '.');
        }
        $db->prepare('DELETE FROM levels WHERE id = ?')->execute([$id]);
        Response::noContent();
    }

    // ---- Unités d'enseignement -------------------------------------------------------------------------

    private static function validateUnit(PDO $db, array $body, ?array $existing): array
    {
        $errors = [];
        $code = strtoupper(trim((string)($body['code'] ?? '')));
        $name = trim((string)($body['name'] ?? ''));
        $type = (string)($body['type'] ?? '');
        $levelId = trim((string)($body['levelId'] ?? ''));
        $semester = (string)($body['semester'] ?? '');
        if (!preg_match('/^[A-Z0-9]{2,12}$/', $code)) {
            $errors['code'] = 'Code de 2 à 12 lettres ou chiffres (ex. UE1GL3).';
        } else {
            $dup = $db->prepare('SELECT COUNT(*) FROM units WHERE code = ? AND id <> ?');
            $dup->execute([$code, $existing['id'] ?? '']);
            if ((int)$dup->fetchColumn() > 0) {
                $errors['code'] = 'Ce code est déjà utilisé par une autre unité.';
            }
        }
        if (mb_strlen($name) < 3) {
            $errors['name'] = "L'intitulé est obligatoire (3 caractères minimum).";
        } elseif (mb_strlen($name) > 120) {
            $errors['name'] = "L'intitulé ne doit pas dépasser 120 caractères.";
        }
        if (!in_array($type, ['UEF', 'UEC'], true)) {
            $errors['type'] = 'Choisissez le type (fondamentale ou complémentaire).';
        }
        if (self::count($db, 'SELECT COUNT(*) FROM levels WHERE id = ?', $levelId) === 0) {
            $errors['levelId'] = 'Choisissez une classe.';
        }
        if (!in_array($semester, ['S1', 'S2'], true)) {
            $errors['semester'] = 'Choisissez un semestre.';
        }
        if (!$errors && $existing && ($existing['level_id'] !== $levelId || $existing['semester'] !== $semester)
            && self::count($db, 'SELECT COUNT(*) FROM subjects WHERE unit_id = ?', $existing['id']) > 0) {
            $errors['levelId'] = 'Classe et semestre non modifiables : des matières sont rattachées à cette unité.';
        }
        if ($errors) {
            Response::validationError('Veuillez corriger les champs signalés.', $errors);
        }
        return ['code' => $code, 'name' => $name, 'type' => $type, 'levelId' => $levelId, 'semester' => $semester];
    }

    public function createUnit(array $params, array $body): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $d = self::validateUnit($db, $body, null);
        $id = Ids::next($db, 'ue');
        $db->prepare('INSERT INTO units (id, code, name, type, level_id, semester) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$id, $d['code'], $d['name'], $d['type'], $d['levelId'], $d['semester']]);
        Response::json(['id' => $id] + $d, 201);
    }

    public function updateUnit(array $params, array $body): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $st = $db->prepare('SELECT * FROM units WHERE id = ?');
        $st->execute([$params['id']]);
        $existing = $st->fetch();
        if (!$existing) {
            Response::validationError('Unité d\'enseignement introuvable.');
        }
        $d = self::validateUnit($db, $body, $existing);
        $db->prepare('UPDATE units SET code = ?, name = ?, type = ?, level_id = ?, semester = ? WHERE id = ?')
            ->execute([$d['code'], $d['name'], $d['type'], $d['levelId'], $d['semester'], $existing['id']]);
        Response::json(['id' => $existing['id']] + $d);
    }

    public function deleteUnit(array $params): void
    {
        Auth::requireRole('chef');
        $db = Database::getConnection();
        $id = $params['id'];
        if (self::count($db, 'SELECT COUNT(*) FROM units WHERE id = ?', $id) === 0) {
            Response::validationError('Unité d\'enseignement introuvable.');
        }
        $subjects = self::count($db, 'SELECT COUNT(*) FROM subjects WHERE unit_id = ?', $id);
        if ($subjects > 0) {
            Response::validationError('Suppression impossible : ' . self::plural($subjects, 'matière est rattachée', 'matières sont rattachées') . ' à cette unité. Rattachez-les à une autre unité d\'abord.');
        }
        $db->prepare('DELETE FROM units WHERE id = ?')->execute([$id]);
        Response::noContent();
    }
}
