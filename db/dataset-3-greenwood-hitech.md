# Dataset 3 — Greenwood Hitech Branch

Practical notes for the third test branch. Data file:
`db/dataset-3-greenwood-hitech.sql` (pure INSERTs, no schema changes).

## 1. Branch

- **Name:** Greenwood Hitech Branch
- **Address:** Hitech City, Hyderabad, Telangana 500081

## 2. What was created

| What | Count | Details |
| --- | --- | --- |
| Branch | 1 | Greenwood Hitech Branch |
| Classes | 16 | classes 4, 5, 6 have sections **A, B and C**; all other classes (1, 2, 3, 7, 8, 9, 10) have section **A** only |
| Subjects | 6 | Telugu, Hindi, English, Mathematics, Science, Social Studies (branch-scoped copy) |
| Teachers | 20 | phones `9220000101`–`9220000120`, emails `teacherN@hitech.greenwood.test` |
| Admin | 1 | "Hitech Admin", phone `9220000001`, `admin@hitech.greenwood.test` |
| Bus drivers | 5 | "HIT Bus N Driver", phones `9220000021`–`9220000025` |
| Buses | 5 | "HIT Bus 1–5", routes Hitech Gate 1 / Gate 2 / Cyber Towers / Madhapur / Gachibowli, each linked to its driver profile |
| Leave accounts (staff_details) | 26 | all 26 staff get the defaults (12 casual + 8 earned), same convention as migration 004 |
| Teacher×class×subject assignments | 96 | every class+subject covered (16 × 6); the first subject's teacher is the class teacher (the seed's formula) |

**All passwords are `Pass@123`** (the standard test credential), stored as
standard bcrypt hashes exactly like the seed accounts.

## 3. Deliberately NOT created (out of the requested scope)

Students, parents, fees, marks, attendance, timetables, groups, calendar rows,
device tokens. App features that read those show empty states for this branch.
Say the word if you want a student/parent dataset next.

## 4. Tables affected (INSERT only)

`branches`, `subjects`, `classes`, `profiles`, `staff_details`,
`teacher_class_assignments`, `buses`. No other table is touched. No CREATE /
ALTER / DROP anywhere.

## 5. Exact command used to insert

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U school_app -d school -f db/dataset-3-greenwood-hitech.sql
```

## 6. How to run it again

Just run the same command again. The file is idempotent: the branch insert is
guarded by name and every other insert uses `ON CONFLICT DO NOTHING` on the
real unique keys, so a second run creates **zero** duplicates.

## 7. How to verify

The file itself prints a summary at the end. Or run:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U school_app -d school -c "SELECT b.name, (SELECT count(*) FROM classes c WHERE c.branch_id=b.id) AS classes, (SELECT count(*) FROM profiles p WHERE p.branch_id=b.id AND p.role='teacher') AS teachers, (SELECT count(*) FROM profiles p WHERE p.branch_id=b.id AND p.role='bus') AS bus_users, (SELECT count(*) FROM profiles p WHERE p.branch_id=b.id AND p.role='admin') AS admins FROM branches b WHERE b.name='Greenwood Hitech Branch';"
```

Expected: 16 classes, 20 teachers, 5 bus users, 1 admin.

In the app: log in as teacher `9220000101` / `Pass@123` → the class list shows
exactly the 16 Hitech classes. Log in as bus driver `9220000021` → the fleet
list shows the 5 HIT buses.
