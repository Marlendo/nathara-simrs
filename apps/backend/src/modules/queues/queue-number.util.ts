/**
 * @file queue-number.util.ts
 * @path apps/backend/src/modules/queues/queue-number.util.ts
 * @description [SA-SIMRS-0034 §3.1] Satu implementasi penomoran antrean bertx
 *   (advisory lock `queue:<hospitalId>:<dayKey>` + `max(number)+1` window hari-Jakarta).
 *   Dipakai QueuesService.create (walk-in) dan AppointmentsService (buat/reschedule janji)
 *   agar hanya ada SATU kunci dan SATU logika penomoran di seluruh sistem.
 */

import type { Prisma } from "@prisma/client";

import { jakartaWindowForInstant } from "../../common/time/jakarta";

export interface NextQueueNumberResult {
  number: number;
  dayKey: string;
  from: Date;
  to: Date;
}

export async function nextQueueNumber(
  tx: Prisma.TransactionClient,
  hospitalId: string,
  instant: Date
): Promise<NextQueueNumberResult> {
  const { dayKey, from, to } = jakartaWindowForInstant(instant);
  // Lock key DAN aggregate sama-sama memakai hospitalId (F-02).
  const lockKey = `queue:${hospitalId}:${dayKey}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
  const agg = await tx.queueEntry.aggregate({
    where: { hospitalId, date: { gte: from, lt: to } },
    _max: { number: true }
  });
  return { number: (agg._max.number ?? 0) + 1, dayKey, from, to };
}
