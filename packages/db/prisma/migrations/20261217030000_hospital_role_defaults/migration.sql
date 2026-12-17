-- [SA-SIMRS-0024] Ketersediaan peran per RS — MURNI ADITIF.
-- TIDAK ada DROP/DELETE/UPDATE/TRUNCATE/ALTER pada tabel/kolom lama.
-- Kompat PG16 -> 18: TEXT + BOOLEAN + TIMESTAMP(3) + PK komposit + FK standar + ON CONFLICT DO NOTHING.
-- Rollback = DROP TABLE "HospitalRole" (butuh approval human eksplisit; jangan otomatis).

CREATE TABLE "HospitalRole" (
    "hospitalId" TEXT NOT NULL,
    "roleId"     TEXT NOT NULL,
    "enabled"    BOOLEAN NOT NULL DEFAULT true,
    "createdBy"  TEXT,
    "updatedBy"  TEXT,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"  TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HospitalRole_pkey" PRIMARY KEY ("hospitalId","roleId")
);

CREATE INDEX "HospitalRole_roleId_idx" ON "HospitalRole"("roleId");

ALTER TABLE "HospitalRole" ADD CONSTRAINT "HospitalRole_hospitalId_fkey"
    FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HospitalRole" ADD CONSTRAINT "HospitalRole_roleId_fkey"
    FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill idempotent untuk semua RS existing. Reserved {SYSTEM_ADMIN, ADMIN}
-- dikecualikan case-insensitive; HOSPITAL_ADMIN ikut ter-provision (pinned).
-- ON CONFLICT DO NOTHING → tidak mengubah baris yang sudah ada (termasuk enabled=false).
INSERT INTO "HospitalRole" ("hospitalId","roleId","enabled","updatedAt")
SELECT h."id", r."id", true, CURRENT_TIMESTAMP
FROM "Hospital" h CROSS JOIN "Role" r
WHERE upper(btrim(r."key")) NOT IN ('SYSTEM_ADMIN','ADMIN')
ON CONFLICT ("hospitalId","roleId") DO NOTHING;
