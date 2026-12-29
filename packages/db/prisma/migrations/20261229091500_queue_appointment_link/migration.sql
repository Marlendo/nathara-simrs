-- Alur Janji Temu → Antrean → Kunjungan: tautan aditif antrean asal janji (nullable @unique, tanpa backfill).
-- Kompatibel PostgreSQL 16 → 18 (ADD COLUMN TEXT + UNIQUE INDEX + FK RESTRICT polos).
ALTER TABLE "QueueEntry" ADD COLUMN "appointmentId" TEXT;
CREATE UNIQUE INDEX "QueueEntry_appointmentId_key" ON "QueueEntry"("appointmentId");
ALTER TABLE "QueueEntry" ADD CONSTRAINT "QueueEntry_appointmentId_fkey"
  FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
