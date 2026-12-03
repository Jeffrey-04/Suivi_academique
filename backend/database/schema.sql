-- Schéma de base de données : Suivi Académique
-- Compatible MySQL 8+ / MariaDB 10.3+ (InfinityFree & Laragon)

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- 1. Filières
CREATE TABLE IF NOT EXISTS `filieres` (
  `id` VARCHAR(20) NOT NULL,
  `code` VARCHAR(10) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_filieres_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Niveaux (classes)
CREATE TABLE IF NOT EXISTS `levels` (
  `id` VARCHAR(20) NOT NULL,
  `name` VARCHAR(10) NOT NULL,
  `label` VARCHAR(60) NOT NULL,
  `filiere_id` VARCHAR(20) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_levels_filiere` (`filiere_id`),
  CONSTRAINT `fk_levels_filiere` FOREIGN KEY (`filiere_id`) REFERENCES `filieres` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Unités d'enseignement (UE)
CREATE TABLE IF NOT EXISTS `units` (
  `id` VARCHAR(20) NOT NULL,
  `code` VARCHAR(20) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `type` ENUM('UEF','UEC') NOT NULL,
  `level_id` VARCHAR(20) NOT NULL,
  `semester` ENUM('S1','S2') NOT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_units_level` (`level_id`),
  CONSTRAINT `fk_units_level` FOREIGN KEY (`level_id`) REFERENCES `levels` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Enseignants
CREATE TABLE IF NOT EXISTS `teachers` (
  `id` VARCHAR(20) NOT NULL,
  `first_name` VARCHAR(80) NOT NULL,
  `last_name` VARCHAR(80) NOT NULL,
  `grade` VARCHAR(60) NOT NULL,
  `email` VARCHAR(190) DEFAULT NULL,      -- facultatif (unique s'il est renseigné)
  `phone` VARCHAR(30) DEFAULT NULL,
  `contract_hours` SMALLINT NOT NULL DEFAULT 0,
  `photo` MEDIUMTEXT DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_teachers_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Étudiants
CREATE TABLE IF NOT EXISTS `students` (
  `id` VARCHAR(20) NOT NULL,
  `matricule` VARCHAR(30) NOT NULL,
  `first_name` VARCHAR(80) NOT NULL,
  `last_name` VARCHAR(80) NOT NULL,
  `birth_date` DATE NOT NULL,
  `birth_place` VARCHAR(80) DEFAULT NULL,
  `email` VARCHAR(190) DEFAULT NULL,      -- facultatif (unique s'il est renseigné)
  `phone` VARCHAR(30) DEFAULT NULL,
  `filiere_id` VARCHAR(20) NOT NULL,
  `level_id` VARCHAR(20) NOT NULL,
  `photo` MEDIUMTEXT DEFAULT NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1, -- 0 : a quitté le département (données conservées pour l'historique)
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_students_matricule` (`matricule`),
  UNIQUE KEY `uq_students_email` (`email`),
  KEY `fk_students_filiere` (`filiere_id`),
  KEY `fk_students_level` (`level_id`),
  CONSTRAINT `fk_students_filiere` FOREIGN KEY (`filiere_id`) REFERENCES `filieres` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_students_level` FOREIGN KEY (`level_id`) REFERENCES `levels` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Compte du chef de département (seul utilisateur : les enseignants et les étudiants n'ont pas de compte)
CREATE TABLE IF NOT EXISTS `users` (
  `id` VARCHAR(30) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('chef') NOT NULL DEFAULT 'chef',
  `first_name` VARCHAR(80) DEFAULT NULL,
  `last_name` VARCHAR(80) DEFAULT NULL,
  `photo` MEDIUMTEXT DEFAULT NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `must_change_password` TINYINT(1) NOT NULL DEFAULT 0,
  `settings` JSON DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  KEY `idx_users_role` (`role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Matières
CREATE TABLE IF NOT EXISTS `subjects` (
  `id` VARCHAR(20) NOT NULL,
  `code` VARCHAR(20) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `coefficient` DECIMAL(3,1) NOT NULL,
  `planned_hours` SMALLINT NOT NULL,
  `level_id` VARCHAR(20) NOT NULL,
  `semester` ENUM('S1','S2') NOT NULL,
  `teacher_id` VARCHAR(20) DEFAULT NULL,
  `unit_id` VARCHAR(20) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_subjects_code` (`code`),
  KEY `fk_subjects_level` (`level_id`),
  KEY `fk_subjects_teacher` (`teacher_id`),
  KEY `fk_subjects_unit` (`unit_id`),
  CONSTRAINT `fk_subjects_level` FOREIGN KEY (`level_id`) REFERENCES `levels` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_subjects_teacher` FOREIGN KEY (`teacher_id`) REFERENCES `teachers` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_subjects_unit` FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Notes
CREATE TABLE IF NOT EXISTS `grades` (
  `id` VARCHAR(20) NOT NULL,
  `student_id` VARCHAR(20) NOT NULL,
  `subject_id` VARCHAR(20) NOT NULL,
  `type` ENUM('CC','EXAMEN','RATTRAPAGE') NOT NULL,
  `academic_year` VARCHAR(9) NOT NULL,    -- la table ne contient que l'année active ; les années closes sont dans grades_archive
  `value` DECIMAL(4,2) NOT NULL,
  `status` ENUM('brouillon','validee') NOT NULL DEFAULT 'brouillon',
  `entered_by` VARCHAR(30) NOT NULL,
  `entered_at` DATE NOT NULL,
  `validated_by` VARCHAR(30) DEFAULT NULL,
  `validated_at` DATE DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_grades_entry` (`student_id`, `subject_id`, `type`),
  KEY `fk_grades_subject` (`subject_id`),
  KEY `idx_grades_student` (`student_id`),
  CONSTRAINT `fk_grades_student` FOREIGN KEY (`student_id`) REFERENCES `students` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_grades_subject` FOREIGN KEY (`subject_id`) REFERENCES `subjects` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Bulletins (Instantanés figés)
CREATE TABLE IF NOT EXISTS `bulletins` (
  `id` VARCHAR(20) NOT NULL,
  `student_id` VARCHAR(20) NOT NULL,
  `semester` ENUM('S1','S2') NOT NULL,
  `academic_year` VARCHAR(12) NOT NULL,
  `average` DECIMAL(4,2) DEFAULT NULL,
  `mention` VARCHAR(30) DEFAULT NULL,
  `result` ENUM('Admis','Rattrapage','Ajourné') NOT NULL,
  `rank` SMALLINT DEFAULT NULL,
  `class_ranked` SMALLINT DEFAULT NULL,
  `class_size` SMALLINT DEFAULT NULL,
  `class_average` DECIMAL(4,2) DEFAULT NULL,
  `total_coefficient` DECIMAL(5,1) DEFAULT NULL,
  `credits` JSON DEFAULT NULL,
  `units` JSON DEFAULT NULL,
  `lines` JSON DEFAULT NULL,
  `retake` JSON DEFAULT NULL,
  `appreciation` TEXT DEFAULT NULL,
  `generated_at` DATE NOT NULL,
  `generated_by` VARCHAR(30) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_bulletins_student_semester` (`student_id`, `semester`),
  CONSTRAINT `fk_bulletins_student` FOREIGN KEY (`student_id`) REFERENCES `students` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Séances (Heures & Présences)
CREATE TABLE IF NOT EXISTS `sessions` (
  `id` VARCHAR(20) NOT NULL,
  `teacher_id` VARCHAR(20) NOT NULL,
  `subject_id` VARCHAR(20) NOT NULL,
  `date` DATE NOT NULL,
  `start_time` CHAR(5) NOT NULL,
  `end_time` CHAR(5) NOT NULL,
  `status` ENUM('present','absent') NOT NULL,
  `declared_by` VARCHAR(30) NOT NULL,
  `note` VARCHAR(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_sessions_teacher_date` (`teacher_id`, `date`),
  KEY `idx_sessions_subject_date` (`subject_id`, `date`),
  CONSTRAINT `fk_sessions_teacher` FOREIGN KEY (`teacher_id`) REFERENCES `teachers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_sessions_subject` FOREIGN KEY (`subject_id`) REFERENCES `subjects` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Événements du calendrier
CREATE TABLE IF NOT EXISTS `events` (
  `id` VARCHAR(20) NOT NULL,
  `type` VARCHAR(30) NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `start` DATE NOT NULL,
  `end` DATE DEFAULT NULL,
  `start_time` CHAR(5) DEFAULT NULL,
  `end_time` CHAR(5) DEFAULT NULL,
  `location` VARCHAR(100) DEFAULT NULL,
  `description` VARCHAR(500) DEFAULT NULL,
  `created_by` VARCHAR(30) NOT NULL,
  `created_at` DATE NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_events_dates` (`start`, `end`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. Notifications (rappels J-7 / J-1 du chef)
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` VARCHAR(20) NOT NULL,
  `user_id` VARCHAR(30) NOT NULL,
  `event_id` VARCHAR(20) NOT NULL,
  `kind` ENUM('created','updated','reminder') DEFAULT NULL,
  `stage` TINYINT DEFAULT NULL,
  `message` VARCHAR(140) NOT NULL,
  `read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user_date` (`user_id`, `created_at`),
  KEY `fk_notifications_event` (`event_id`),
  CONSTRAINT `fk_notifications_event` FOREIGN KEY (`event_id`) REFERENCES `events` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. Compteurs d'identifiants (stu-001, ses-0871…) : incrément atomique, aucune collision
CREATE TABLE IF NOT EXISTS `id_sequences` (
  `name` VARCHAR(10) NOT NULL,
  `value` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. Échecs de connexion (limitation des tentatives)
CREATE TABLE IF NOT EXISTS `login_attempts` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `email` VARCHAR(190) NOT NULL,
  `ip` VARCHAR(45) NOT NULL,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_attempts_email` (`email`, `created_at`),
  KEY `idx_attempts_ip` (`ip`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 15. Emploi du temps : créneaux hebdomadaires récurrents, rattachés à une matière
-- (la matière fixe l'enseignant, la classe et le semestre : aucune incohérence possible)
CREATE TABLE IF NOT EXISTS `timetable_slots` (
  `id` VARCHAR(20) NOT NULL,
  `subject_id` VARCHAR(20) NOT NULL,
  `weekday` TINYINT NOT NULL,            -- 1 = lundi … 6 = samedi
  `start_time` CHAR(5) NOT NULL,
  `end_time` CHAR(5) NOT NULL,
  `room` VARCHAR(40) DEFAULT NULL,
  `valid_from` DATE NOT NULL,
  `valid_until` DATE NOT NULL,           -- période de validité : du valid_from au valid_until inclus
  PRIMARY KEY (`id`),
  KEY `idx_slots_subject` (`subject_id`),
  KEY `idx_slots_weekday` (`weekday`, `start_time`),
  CONSTRAINT `fk_slots_subject` FOREIGN KEY (`subject_id`) REFERENCES `subjects` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 16. Séances annulées de l'emploi du temps (jour férié, salle indisponible…) : une ligne par créneau et par date
CREATE TABLE IF NOT EXISTS `timetable_exceptions` (
  `slot_id` VARCHAR(20) NOT NULL,
  `date` DATE NOT NULL,
  `reason` VARCHAR(120) DEFAULT NULL,
  PRIMARY KEY (`slot_id`, `date`),
  CONSTRAINT `fk_exceptions_slot` FOREIGN KEY (`slot_id`) REFERENCES `timetable_slots` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17. Années universitaires et dates des semestres. L'année ACTIVE est la plus récente ;
-- le semestre en cours se déduit de la date du jour (S2 à partir de s2_start).
CREATE TABLE IF NOT EXISTS `academic_years` (
  `id` VARCHAR(9) NOT NULL,              -- « 2026-2027 »
  `s1_start` DATE NOT NULL,
  `s1_end` DATE NOT NULL,
  `s2_start` DATE NOT NULL,
  `s2_end` DATE NOT NULL,
  `created_at` DATE NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 18. Paramètres modifiables par le chef (identité de l'établissement, nom du département) : valeurs JSON
CREATE TABLE IF NOT EXISTS `app_settings` (
  `name` VARCHAR(40) NOT NULL,
  `value` TEXT NOT NULL,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 19. Notes des années closes (déplacées lors du passage à l'année suivante)
CREATE TABLE IF NOT EXISTS `grades_archive` (
  `id` VARCHAR(20) NOT NULL,
  `academic_year` VARCHAR(9) NOT NULL,
  `student_id` VARCHAR(20) NOT NULL,
  `subject_id` VARCHAR(20) NOT NULL,
  `level_id` VARCHAR(20) DEFAULT NULL,   -- classe de l'étudiant cette année-là
  `type` ENUM('CC','EXAMEN','RATTRAPAGE') NOT NULL,
  `value` DECIMAL(4,2) NOT NULL,
  `status` ENUM('brouillon','validee') NOT NULL,
  `entered_at` DATE NOT NULL,
  `validated_at` DATE DEFAULT NULL,
  PRIMARY KEY (`id`, `academic_year`),
  KEY `idx_grades_archive_year` (`academic_year`, `student_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 20. Bulletins des années closes (instantanés tels que générés, avec la classe de l'étudiant cette année-là)
CREATE TABLE IF NOT EXISTS `bulletins_archive` (
  `id` VARCHAR(20) NOT NULL,
  `academic_year` VARCHAR(9) NOT NULL,
  `student_id` VARCHAR(20) NOT NULL,
  `level_id` VARCHAR(20) DEFAULT NULL,
  `semester` ENUM('S1','S2') NOT NULL,
  `data` LONGTEXT NOT NULL,              -- l'enregistrement complet du bulletin (JSON)
  PRIMARY KEY (`id`, `academic_year`),
  KEY `idx_bulletins_archive_year` (`academic_year`, `semester`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 21. Journal des notes validées rouvertes par le chef (contrôle : valeur, motif, date)
CREATE TABLE IF NOT EXISTS `grade_reopenings` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `grade_id` VARCHAR(20) NOT NULL,
  `academic_year` VARCHAR(9) NOT NULL,
  `student_id` VARCHAR(20) NOT NULL,
  `subject_id` VARCHAR(20) NOT NULL,
  `type` ENUM('CC','EXAMEN','RATTRAPAGE') NOT NULL,
  `value` DECIMAL(4,2) NOT NULL,
  `reason` VARCHAR(200) NOT NULL,
  `reopened_by` VARCHAR(30) NOT NULL,
  `reopened_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_reopenings_subject` (`subject_id`, `reopened_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
