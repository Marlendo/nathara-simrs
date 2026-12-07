/**
 * @file visit-open.util.ts
 * @path apps/backend/src/modules/visit-closure/visit-open.util.ts
 * @description [F5 / AC-4] Hook read-only minimal: kunjungan yang sudah `end` menolak
 * order/hasil/billing BARU. Bukan Nest guard, bukan perubahan auth/SSO/sesi —
 * hanya fungsi util dipanggil di titik tulis F2/F3/F4 yang menerima visitId.
 * Logika klinis F1–F4 tidak diubah; hanya penolakan tambahan untuk Visit tertutup.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 5 AC-4
 */

import { BadRequestException, NotFoundException } from "@nestjs/common";

import { PrismaService } from "../../shared/prisma/prisma.service";

const READ_ONLY_MESSAGE =
  "Kunjungan sudah ditutup — penambahan order/hasil/billing tidak diizinkan (Fase 5 AC-4)";

/** Tolak penulisan bila Visit tidak ada atau sudah memiliki `endedAt`. */
export async function assertVisitOpen(prisma: PrismaService, visitId: string): Promise<void> {
  const visit = await prisma.visit.findUnique({
    where: { id: visitId },
    select: { endedAt: true }
  });
  if (!visit) throw new NotFoundException("Visit tidak ditemukan");
  if (visit.endedAt) throw new BadRequestException(READ_ONLY_MESSAGE);
}
