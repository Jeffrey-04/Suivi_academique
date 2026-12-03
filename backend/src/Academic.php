<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/Database.php';

/**
 * Paramètres académiques et de l'établissement, lus en base (modifiables par le chef dans « Paramètres ») :
 *  - l'année ACTIVE est la plus récente de `academic_years` ; le semestre en cours se déduit de la date du jour
 *    (S2 à partir de `s2_start`) ;
 *  - l'identité de l'établissement et le nom du département viennent de `app_settings`.
 * Academic::config() renvoie la configuration de config.php complétée par ces valeurs : les contrôleurs l'utilisent
 * à la place de `require config.php`. Avant la création des tables (installation), les valeurs de config.php s'appliquent.
 */
class Academic
{
    private static ?array $cache = null;

    public static function base(): array
    {
        return require __DIR__ . '/../config/config.php';
    }

    /** Vide le cache (après une modification des paramètres, ou entre deux installations dans les tests). */
    public static function reset(): void
    {
        self::$cache = null;
    }

    public static function today(array $config): string
    {
        return $config['simulated_today'] ?: date('Y-m-d');
    }

    /** Dates par défaut d'une année « AAAA-AAAA » : S1 de mi-septembre à fin janvier, S2 de février à fin juillet. */
    public static function defaultDates(string $yearId, ?string $s1Start = null): array
    {
        $first = (int)substr($yearId, 0, 4);
        return [
            's1_start' => $s1Start ?: sprintf('%04d-09-14', $first),
            's1_end'   => sprintf('%04d-01-31', $first + 1),
            's2_start' => sprintf('%04d-02-01', $first + 1),
            's2_end'   => sprintf('%04d-07-31', $first + 1),
        ];
    }

    public static function activeYear(PDO $db): ?array
    {
        $row = $db->query('SELECT id, s1_start, s1_end, s2_start, s2_end FROM academic_years ORDER BY s1_start DESC, id DESC LIMIT 1')->fetch();
        return $row ?: null;
    }

    public static function config(): array
    {
        if (self::$cache !== null) {
            return self::$cache;
        }
        $config = self::base();
        try {
            $db = Database::getConnection();
            $year = self::activeYear($db);
            $settings = [];
            foreach ($db->query('SELECT name, value FROM app_settings')->fetchAll() as $row) {
                $settings[$row['name']] = json_decode((string)$row['value'], true);
            }
        } catch (Throwable $e) {
            return $config; // tables pas encore créées (installation en cours) : valeurs de config.php
        }

        if ($year) {
            $today = self::today($config);
            $semester = $today >= $year['s2_start'] ? 'S2' : 'S1';
            $config['academic_year'] = $year['id'];
            $config['current_semester'] = $semester;
            $config['semesters'] = [
                'S1' => ['start' => $year['s1_start'], 'end' => $year['s1_end']],
                'S2' => ['start' => $year['s2_start'], 'end' => $year['s2_end']],
            ];
            $config['semester_start'] = $config['semesters'][$semester]['start'];
            $config['semester_end'] = $config['semesters'][$semester]['end'];
            $config['year_start'] = $year['s1_start'];
            $config['year_end'] = $year['s2_end'];
        } else {
            $dates = self::defaultDates($config['academic_year'], $config['semester_start']);
            $config['semesters'] = ['S1' => ['start' => $dates['s1_start'], 'end' => $dates['s1_end']], 'S2' => ['start' => $dates['s2_start'], 'end' => $dates['s2_end']]];
            $config['semester_end'] = $config['semesters'][$config['current_semester']]['end'];
            $config['year_start'] = $dates['s1_start'];
            $config['year_end'] = $dates['s2_end'];
        }
        if (is_array($settings['institution'] ?? null)) {
            $config['institution'] = array_replace_recursive($config['institution'], $settings['institution']);
        }
        if (is_string($settings['department'] ?? null) && $settings['department'] !== '') {
            $config['department'] = $settings['department'];
        }
        return self::$cache = $config;
    }

    /**
     * Périmètre du bilan d'heures (semestre en cours) : matières du semestre, séances datées dans le semestre.
     * @return array{0: array, 1: array} [subjects, sessions] filtrés
     */
    public static function hoursScope(array $config, array $subjects, array $sessions): array
    {
        $semester = $config['current_semester'];
        $from = $config['semester_start'];
        $to = $config['semester_end'];
        $subjects = array_values(array_filter($subjects, fn($s) => ($s['semester'] ?? $semester) === $semester));
        $sessions = array_values(array_filter($sessions, fn($s) => ($s['date'] ?? $from) >= $from && ($s['date'] ?? $from) <= $to));
        return [$subjects, $sessions];
    }
}
