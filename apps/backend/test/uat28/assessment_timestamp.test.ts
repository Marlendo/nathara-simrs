/**
 * @file assessment_timestamp.test.ts
 * @path apps/backend/test/uat28/assessment_timestamp.test.ts
 * @description [DEV-SIMRS-0071] Regresi timestamp asesmen minimum: upsert satu
 *   record per Visit harus membump `updatedAt` (> `createdAt`) pada jalur update.
 *   Prisma & audit di-fake in-memory (ZERO DB / ZERO secret / ZERO PII).
 *   Runner: bun test test/uat28/assessment_timestamp.test.ts (dari apps/backend)
 */
import "reflect-metadata";

import { describe, expect, it } from "bun:test";

import { VisitsService } from "../../src/modules/visits/visits.service";

const VISIT_ID = "visit.invalid";
const HOSPITAL_ID = "rs.invalid";
const INITIAL_TIME = new Date("2026-12-30T06:57:21.000Z");

const ACTOR = {
  principalKind: "INTERNAL_STAFF" as const,
  hospitalId: HOSPITAL_ID,
  localUserId: "staff.invalid",
  sub: "sub.invalid"
};

function makeFixture() {
  let row: any = null;
  const updates: any[] = [];
  const auditRows: any[] = [];

  const prisma = {
    visit: {
      findFirst: async () => ({
        id: VISIT_ID,
        hospitalId: HOSPITAL_ID,
        jalur: "RAJAL"
      })
    },
    visitAssessment: {
      upsert: async ({ where, create, update }: any) => {
        if (!row || row.visitId !== where.visitId) {
          // Mimic `@default(now())` pada create (waktu record pertama dibuat).
          row = {
            id: "as.invalid",
            visitId: create.visitId,
            notes: create.notes ?? null,
            createdAt: INITIAL_TIME,
            updatedAt: INITIAL_TIME
          };
        } else {
          updates.push(update);
          Object.assign(row, update);
        }
        return row;
      }
    }
  };

  const audit = {
    create: async (data: any) => {
      auditRows.push(data);
      return data;
    }
  };

  const service = new VisitsService(
    prisma as any,
    audit as any,
    {} as any,
    {} as any,
    {} as any
  );

  return { service, getRow: () => row, updates, auditRows };
}

describe("DEV-SIMRS-0071 — updatedAt asesmen = waktu simpan terakhir", () => {
  it("update asesmen (notes berubah) membump updatedAt > createdAt", async () => {
    const f = makeFixture();
    const first = await f.service.upsertAssessment(
      ACTOR.localUserId,
      VISIT_ID,
      { notes: "sakit maag" },
      ACTOR
    );
    expect(first.createdAt).toEqual(INITIAL_TIME);
    expect(first.updatedAt).toEqual(INITIAL_TIME);

    const before = Date.now();
    const second = await f.service.upsertAssessment(
      ACTOR.localUserId,
      VISIT_ID,
      { notes: "sakit jiwa" },
      ACTOR
    );
    const after = Date.now();

    expect(second.notes).toBe("sakit jiwa");
    expect(second.createdAt).toEqual(INITIAL_TIME);
    expect(second.updatedAt).toBeInstanceOf(Date);
    expect(second.updatedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(second.updatedAt.getTime()).toBeLessThanOrEqual(after);
    expect(second.updatedAt.getTime()).toBeGreaterThan(second.createdAt.getTime());
    expect(f.updates).toHaveLength(1);
    expect(f.updates[0].updatedAt).toBeInstanceOf(Date);
    expect(f.auditRows).toHaveLength(2);
  });

  it("update dengan notes undefined tetap membump updatedAt (bukan No-Op)", async () => {
    const f = makeFixture();
    await f.service.upsertAssessment(ACTOR.localUserId, VISIT_ID, { notes: "awal" }, ACTOR);
    const second = await f.service.upsertAssessment(ACTOR.localUserId, VISIT_ID, {}, ACTOR);

    expect(second.notes).toBe("awal");
    expect(second.updatedAt.getTime()).toBeGreaterThan(second.createdAt.getTime());
    expect("notes" in f.updates[0]).toBe(false);
    expect(f.updates[0].updatedAt).toBeInstanceOf(Date);
  });
});
