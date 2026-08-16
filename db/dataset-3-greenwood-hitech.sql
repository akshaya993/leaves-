-- db/dataset-3-greenwood-hitech.sql
-- Dataset 3: the "Greenwood Hitech Branch" test branch.
--
-- WHAT THIS CREATES (data only - NO schema changes, no DDL):
--   1 branch + 6 subjects + 16 classes (classes 4, 5, 6 have sections A, B and
--   C; every other class has section A only) + 20 teachers + 1 admin + 5 bus
--   drivers with 5 linked buses + staff leave accounts (staff_details) for all
--   of them + teacher-class-subject assignments covering every class+subject.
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
-- RUN:  psql -U school_app -d school -f db/dataset-3-greenwood-hitech.sql
--
-- CONVENTIONS (mirrors db/seed.sql exactly):
--   - passwords: crypt('Pass@123', gen_salt('bf',10)) - standard bcrypt,
--     readable by the app's bcryptjs; the password is 'Pass@123' like every seed
--   - password_changed_at = now() (the migration-002 backfill convention)
--   - phone numbers are GLOBALLY unique in this app: this branch owns the
--     922-prefix range (admin 9220000001, teachers 9220000101-9220000120,
--     bus drivers 9220000021-9220000025). Never reuse another branch's range.

BEGIN;

-- ---------- 0. THE BRANCH (guarded by name) ----------
INSERT INTO branches (name, address)
SELECT 'Greenwood Hitech Branch', 'Hitech City, Hyderabad, Telangana 500081'
WHERE NOT EXISTS (SELECT 1 FROM branches WHERE name = 'Greenwood Hitech Branch');

-- ---------- 1. SUBJECTS (6, branch-scoped) ----------
INSERT INTO subjects (branch_id, subject_name)
SELECT b.id, s.subject_name
FROM branches b
CROSS JOIN (VALUES ('Telugu'), ('Hindi'), ('English'), ('Mathematics'), ('Science'), ('Social Studies')) AS s(subject_name)
WHERE b.name = 'Greenwood Hitech Branch'
ON CONFLICT (branch_id, subject_name) DO NOTHING;

-- ---------- 2. CLASSES (16: 1A 2A 3A, 4A 4B 4C, 5A 5B 5C, 6A 6B 6C, 7A..10A) ----------
INSERT INTO classes (branch_id, class_number, section)
SELECT b.id, v.class_number, v.section
FROM branches b
CROSS JOIN (
  VALUES
    (1::smallint,'A'), (2,'A'), (3,'A'),
    (4,'A'), (4,'B'), (4,'C'), (5,'A'), (5,'B'), (5,'C'), (6,'A'), (6,'B'), (6,'C'),
    (7,'A'), (8,'A'), (9,'A'), (10,'A')
) AS v(class_number, section)
WHERE b.name = 'Greenwood Hitech Branch'
ON CONFLICT (branch_id, class_number, section) DO NOTHING;

-- ---------- 3. TEACHERS (20) ----------
INSERT INTO profiles (branch_id, role, full_name, phone_number, email, password_hash, password_changed_at)
SELECT b.id, 'teacher',
       (ARRAY['Akhil','Bindu','Charan','Deepika','Eshwar','Farzana','Goutham','Harika','Indraja','Jaswanth',
              'Keerthi','Lokesh','Madhuri','Nikhil','Oormila','Praneeth','Ramya','Srinivas','Tanuja','Uday'])[n]
       || ' ' ||
       (ARRAY['Agarwal','Banerjee','Chakraborty','Desai','Ghosh','Iyer','Jain','Kapoor','Lal','Malhotra',
              'Nair','Oberoi','Pandey','Qureshi','Reddy','Saxena','Tiwari','Verma','Wadhwa','Yadav'])[n],
       (9220000100 + n)::text,
       'teacher' || n || '@hitech.greenwood.test',
       crypt('Pass@123', gen_salt('bf', 10)),
       now()
FROM branches b CROSS JOIN generate_series(1,20) n
WHERE b.name = 'Greenwood Hitech Branch'
ON CONFLICT (phone_number) DO NOTHING;

-- ---------- 4. STAFF LEAVE ACCOUNTS - teachers (rotating core subject) ----------
INSERT INTO staff_details (profile_id, employee_id, core_subject_id)
SELECT p.id,
       'HIT-EMP' || right(p.phone_number, 3),
       (SELECT s.id FROM subjects s
         WHERE s.branch_id = b.id
         ORDER BY s.id
         OFFSET ((right(p.phone_number, 3)::int - 1) % 6) LIMIT 1)
FROM profiles p
JOIN branches b ON b.id = p.branch_id
WHERE b.name = 'Greenwood Hitech Branch'
  AND p.role = 'teacher'
ON CONFLICT (profile_id) DO NOTHING;

-- ---------- 5. ADMIN (1) ----------
INSERT INTO profiles (branch_id, role, full_name, phone_number, email, password_hash, password_changed_at)
SELECT b.id, 'admin', 'Hitech Admin', '9220000001',
       'admin@hitech.greenwood.test', crypt('Pass@123', gen_salt('bf', 10)), now()
FROM branches b
WHERE b.name = 'Greenwood Hitech Branch'
ON CONFLICT (phone_number) DO NOTHING;

-- ---------- 6. BUS DRIVERS (5 profiles, role 'bus') ----------
INSERT INTO profiles (branch_id, role, full_name, phone_number, password_hash, password_changed_at)
SELECT b.id, 'bus',
       'HIT Bus ' || n || ' Driver',
       (9220000020 + n)::text,
       crypt('Pass@123', gen_salt('bf', 10)),
       now()
FROM branches b CROSS JOIN generate_series(1,5) n
WHERE b.name = 'Greenwood Hitech Branch'
ON CONFLICT (phone_number) DO NOTHING;

-- ---------- 7. BUSES (5, each linked to its driver profile) ----------
INSERT INTO buses (branch_id, profile_id, bus_name, route_name)
SELECT b.id, p.id, 'HIT Bus ' || n, 'Hitech ' || (ARRAY['Gate 1','Gate 2','Cyber Towers','Madhapur','Gachibowli'])[n]
FROM branches b
CROSS JOIN generate_series(1,5) n
JOIN profiles p ON p.phone_number = (9220000020 + n)::text
WHERE b.name = 'Greenwood Hitech Branch'
ON CONFLICT (profile_id) DO NOTHING;

-- ---------- 8. LEAVE ACCOUNTS for admin + bus drivers (NULL core subject) ----------
INSERT INTO staff_details (profile_id, employee_id, core_subject_id)
SELECT p.id, 'HIT-EMP' || right(p.phone_number, 3), NULL
FROM profiles p
JOIN branches b ON b.id = p.branch_id
WHERE b.name = 'Greenwood Hitech Branch'
  AND p.role IN ('admin','bus')
ON CONFLICT (profile_id) DO NOTHING;

-- ---------- 9. TEACHER x CLASS x SUBJECT ASSIGNMENTS (the seed formula) ----------
DROP TABLE IF EXISTS _hit_map;
CREATE TEMP TABLE _hit_map AS
SELECT c.id AS class_id,
       row_number() OVER (ORDER BY c.class_number, c.section) AS class_ord
FROM classes c JOIN branches b ON b.id = c.branch_id
WHERE b.name = 'Greenwood Hitech Branch';

DROP TABLE IF EXISTS _hit_subj;
CREATE TEMP TABLE _hit_subj AS
SELECT s.id AS subject_id,
       row_number() OVER (ORDER BY s.id) AS subj_ord
FROM subjects s JOIN branches b ON b.id = s.branch_id
WHERE b.name = 'Greenwood Hitech Branch';

INSERT INTO teacher_class_assignments (teacher_id, class_id, subject_id, is_class_teacher)
SELECT tp.id, m.class_id, sj.subject_id, (sj.subj_ord = 1)
FROM _hit_map m
CROSS JOIN _hit_subj sj
JOIN profiles tp
  ON tp.phone_number = (9220000100 + ((m.class_ord + sj.subj_ord * 3) % 20) + 1)::text
ON CONFLICT (teacher_id, class_id, subject_id) DO NOTHING;

DROP TABLE IF EXISTS _hit_map;
DROP TABLE IF EXISTS _hit_subj;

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
FROM branches b WHERE b.name = 'Greenwood Hitech Branch';
