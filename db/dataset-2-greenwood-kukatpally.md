# Dataset 2 — Green Wood Kukatpally Branch

Practical notes for the second test branch. Data file:
`db/dataset-2-greenwood-kukatpally.sql` (pure INSERTs, no schema changes).

## 1. Branch

- **Name:** Green Wood Kukatpally Branch
- **Address:** Kukatpally, Hyderabad, Telangana 500072

## 2. What was created

| What | Count | Details |
| --- | --- | --- |
| Branch | 1 | Green Wood Kukatpally Branch |
| Classes | 13 | classes 1, 2, 3 have sections **A and B**; classes 4–10 have section **A** only |
| Subjects | 6 | Telugu, Hindi, English, Mathematics, Science, Social Studies (branch-scoped copy) |
| Teachers | 20 | phones `9110000101`–`9110000120`, emails `teacherN@kukatpally.greenwood.test` |
| Admin | 1 | "Kukatpally Admin", phone `9110000001`, `admin@kukatpally.greenwood.test` |
| Bus drivers | 5 | "KUK Bus N Driver", phones `9110000021`–`9110000025` |
| Buses | 5 | "KUK Bus 1–5", routes Kukatpally North/South/East/West/Central, each linked to its driver profile |
| Leave accounts (staff_details) | 26 | all 26 staff get the defaults (12 casual + 8 earned), same convention as migration 004 |
| Teacher×class×subject assignments | 78 | every class+subject covered (13 × 6); the first subject's teacher is the class teacher (the seed's formula) |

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
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U school_app -d school -f db/dataset-2-greenwood-kukatpally.sql
```

## 6. How to run it again

Just run the same command again. The file is idempotent: the branch insert is
guarded by name and every other insert uses `ON CONFLICT DO NOTHING` on the
real unique keys, so a second run creates **zero** duplicates (verified — a
re-run changed no counts).

## 7. How to verify

The file itself prints a summary at the end. Or run:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U school_app -d school -c "SELECT b.name, (SELECT count(*) FROM classes c WHERE c.branch_id=b.id) AS classes, (SELECT count(*) FROM profiles p WHERE p.branch_id=b.id AND p.role='teacher') AS teachers, (SELECT count(*) FROM profiles p WHERE p.branch_id=b.id AND p.role='bus') AS bus_users, (SELECT count(*) FROM profiles p WHERE p.branch_id=b.id AND p.role='admin') AS admins FROM branches b WHERE b.name='Green Wood Kukatpally Branch';"
```

Expected: 13 classes, 20 teachers, 5 bus users, 1 admin.

In the app: log in as teacher `9110000101` / `Pass@123` → the class list shows
exactly the 13 Kukatpally classes (never the main branch's 16). Log in as bus
driver `9110000021` → the fleet list shows the 5 KUK buses.
