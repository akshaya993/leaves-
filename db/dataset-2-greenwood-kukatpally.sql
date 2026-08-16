-- db/dataset-2-greenwood-kukatpally.sql
-- Dataset 2: the "Green Wood Kukatpally Branch" test branch.
--
-- WHAT THIS CREATES (data only - NO schema changes, no DDL):
--   1 branch + 6 subjects + 13 classes (classes 1-3 have sections A and B;
--   classes 4-10 have section A only) + 20 teachers + 1 admin + 5 bus drivers
--   with 5 linked buses + staff leave accounts (staff_details) for all of them
--   + teacher-class-subject assignments covering every class+subject.
--
-- WHAT IT DELIBERATELY DOES NOT CREATE (out of the requested scope):
--   students, parents, fees, marks, attendance, timetables, groups, device
--   tokens, calendar rows. Features that read those will simply show empty
--   states for this branch.
--
-- SAFE TO RE-RUN: the branch insert is guarded by name, and every other
-- insert uses ON CONFLICT DO NOTHING against the real unique keys. Running
-- this file twice creates zero duplicates.
--
-- RUN:  psql -U school_app -d school -f db/dataset-2-greenwood-kukatpally.sql
--
-- CONVENTIONS (mirrors db/seed.sql exactly):
--   - passwords: crypt('Pass@123', gen_salt('bf',10)) - standard bcrypt,
--     readable by the app's bcryptjs; the password is 'Pass@123' like every seed
--   - password_changed_at = now() (the migration-002 backfill convention, so
--     the admin 30-day rotation starts fresh instead of forcing an instant reset)
--   - phone numbers are GLOBALLY unique in this app: this branch owns the
--     911-prefix range (admin 9110000001, teachers 9110000101-9110000120,
--     bus drivers 9110000021-9110000025). Never reuse another branch's range.

BEGIN;

-- ---------- 0. THE BRANCH (guarded - branches has no unique-name constraint) ----------
INSERT INTO branches (name, address)
SELECT 'Green Wood Kukatpally Branch', 'Kukatpally, Hyderabad, Telangana 500072'
WHERE NOT EXISTS (SELECT 1 FROM branches WHERE name = 'Green Wood Kukatpally Branch');

-- ---------- 1. SUBJECTS (6, branch-scoped - UNIQUE(branch_id, subject_name)) ----------
INSERT INTO subjects (branch_id, subject_name)
SELECT b.id, s.subject_name
FROM branches b
CROSS JOIN (VALUES ('Telugu'), ('Hindi'), ('English'), ('Mathematics'), ('Science'), ('Social Studies')) AS s(subject_name)
WHERE b.name = 'Green Wood Kukatpally Branch'
ON CONFLICT (branch_id, subject_name) DO NOTHING;

-- ---------- 2. CLASSES (13: 1A 1B 2A 2B 3A 3B, then 4A..10A) ----------
-- UNIQUE (branch_id, class_number, section) makes re-runs no-ops.
INSERT INTO classes (branch_id, class_number, section)
SELECT b.id, v.class_number, v.section
FROM branches b
CROSS JOIN (
  VALUES
    (1::smallint,'A'), (1,'B'), (2,'A'), (2,'B'), (3,'A'), (3,'B'),
    (4,'A'), (5,'A'), (6,'A'), (7,'A'), (8,'A'), (9,'A'), (10,'A')
) AS v(class_number, section)
WHERE b.name = 'Green Wood Kukatpally Branch'
ON CONFLICT (branch_id, class_number, section) DO NOTHING;

-- ---------- 3. TEACHERS (20) ----------
INSERT INTO profiles (branch_id, role, full_name, phone_number, email, password_hash, password_changed_at)
SELECT b.id, 'teacher',
       (ARRAY['Anitha','Bhavani','Chaitanya','Divya','Eswar','Farhana','Gopi','Haritha','Ismail','Jyothsna',
              'Kavya','Lavanya','Manasa','Naresh','Omkar','Priyanka','Raghav','Sandhya','Tejaswini','Uma'])[n]
       || ' ' ||
       (ARRAY['Kulkarni','Deshmukh','Bhosale','Patil','More','Shinde','Jadhav','Chavan','Pawar','Kale',
              'Gaikwad','Wagh','Kadam','Sawant','Mane','Thakur','Solanki','Rane','Bhatt','Iyengar'])[n],
       (9110000100 + n)::text,
       'teacher' || n || '@kukatpally.greenwood.test',
       crypt('Pass@123', gen_salt('bf', 10)),
       now()
FROM branches b CROSS JOIN generate_series(1,20) n
WHERE b.name = 'Green Wood Kukatpally Branch'
ON CONFLICT (phone_number) DO NOTHING;

-- ---------- 4. STAFF LEAVE ACCOUNTS (staff_details) ----------
-- Same convention as migration 004: every non-parent staff login gets a leave
-- account (12 casual + 8 earned by default). Teachers get a rotating core
-- subject; the admin and bus drivers get NULL core_subject_id.
INSERT INTO staff_details (profile_id, employee_id, core_subject_id)
SELECT p.id,
       'KUK-EMP' || right(p.phone_number, 3),
       (SELECT s.id FROM subjects s
         WHERE s.branch_id = b.id
         ORDER BY s.id
         OFFSET ((right(p.phone_number, 3)::int - 1) % 6) LIMIT 1)
FROM profiles p
JOIN branches b ON b.id = p.branch_id
WHERE b.name = 'Green Wood Kukatpally Branch'
  AND p.role = 'teacher'
ON CONFLICT (profile_id) DO NOTHING;

-- ---------- 5. ADMIN (1) ----------
INSERT INTO profiles (branch_id, role, full_name, phone_number, email, password_hash, password_changed_at)
SELECT b.id, 'admin', 'Kukatpally Admin', '9110000001',
       'admin@kukatpally.greenwood.test', crypt('Pass@123', gen_salt('bf', 10)), now()
FROM branches b
WHERE b.name = 'Green Wood Kukatpally Branch'
ON CONFLICT (phone_number) DO NOTHING;

-- ---------- 6. BUS DRIVERS (5 profiles, role 'bus') ----------
INSERT INTO profiles (branch_id, role, full_name, phone_number, password_hash, password_changed_at)
SELECT b.id, 'bus',
       'KUK Bus ' || n || ' Driver',
       (9110000020 + n)::text,
       crypt('Pass@123', gen_salt('bf', 10)),
       now()
FROM branches b CROSS JOIN generate_series(1,5) n
WHERE b.name = 'Green Wood Kukatpally Branch'
ON CONFLICT (phone_number) DO NOTHING;

-- ---------- 7. BUSES (5, each linked to its driver profile) ----------
-- buses.profile_id is UNIQUE, so a re-run finds the profiles already linked.
INSERT INTO buses (branch_id, profile_id, bus_name, route_name)
SELECT b.id, p.id, 'KUK Bus ' || n, 'Kukatpally ' || (ARRAY['North','South','East','West','Central'])[n]
FROM branches b
CROSS JOIN generate_series(1,5) n
JOIN profiles p ON p.phone_number = (9110000020 + n)::text
WHERE b.name = 'Green Wood Kukatpally Branch'
ON CONFLICT (profile_id) DO NOTHING;

-- ---------- 8. LEAVE ACCOUNTS for admin + bus drivers (NULL core subject) ----------
INSERT INTO staff_details (profile_id, employee_id, core_subject_id)
SELECT p.id, 'KUK-EMP' || right(p.phone_number, 3), NULL
FROM profiles p
JOIN branches b ON b.id = p.branch_id
WHERE b.name = 'Green Wood Kukatpally Branch'
  AND p.role IN ('admin','bus')
ON CONFLICT (profile_id) DO NOTHING;

-- ---------- 9. TEACHER x CLASS x SUBJECT ASSIGNMENTS ----------
-- The exact seed formula: teacher ((class_ord + subj_ord*3) % 20)+1 covers
-- each class+subject; the first subject's teacher is the class teacher.
DROP TABLE IF EXISTS _kuk_map;
CREATE TEMP TABLE _kuk_map AS
SELECT c.id AS class_id,
       row_number() OVER (ORDER BY c.class_number, c.section) AS class_ord
FROM classes c JOIN branches b ON b.id = c.branch_id
WHERE b.name = 'Green Wood Kukatpally Branch';

DROP TABLE IF EXISTS _kuk_subj;
CREATE TEMP TABLE _kuk_subj AS
SELECT s.id AS subject_id,
       row_number() OVER (ORDER BY s.id) AS subj_ord
FROM subjects s JOIN branches b ON b.id = s.branch_id
WHERE b.name = 'Green Wood Kukatpally Branch';

INSERT INTO teacher_class_assignments (teacher_id, class_id, subject_id, is_class_teacher)
SELECT tp.id, m.class_id, sj.subject_id, (sj.subj_ord = 1)
FROM _kuk_map m
CROSS JOIN _kuk_subj sj
JOIN profiles tp
  ON tp.phone_number = (9110000100 + ((m.class_ord + sj.subj_ord * 3) % 20) + 1)::text
ON CONFLICT (teacher_id, class_id, subject_id) DO NOTHING;

DROP TABLE IF EXISTS _kuk_map;
DROP TABLE IF EXISTS _kuk_subj;

COMMIT;

-- ---------- VERIFICATION (prints the branch's summary) ----------
SELECT b.name AS branch,
       (SELECT count(*) FROM classes c WHERE c.branch_id = b.id) AS classes,
       (SELECT count(*) FROM subjects s WHERE s.branch_id = b.id) AS subjects,
       (SELECT count(*) FROM profiles p WHERE p.branch_id = b.id AND p.role = 'teacher') AS teachers,
       (SELECT count(*) FROM profiles p WHERE p.branch_id = b.id AND p.role = 'admin') AS admins,
       (SELECT count(*) FROM profiles p WHERE p.branch_id = b.id AND p.role = 'bus') AS bus_users,
       (SELECT count(*) FROM buses bs WHERE bs.branch_id = b.id) AS buses,
       (SELECT count(*) FROM staff_details sd JOIN profiles p ON p.id = sd.profile_id WHERE p.branch_id = b.id) AS leave_accounts,
       (SELECT count(*) FROM teacher_class_assignments t JOIN classes c ON c.id = t.class_id WHERE c.branch_id = b.id) AS assignments
FROM branches b WHERE b.name = 'Green Wood Kukatpally Branch';
