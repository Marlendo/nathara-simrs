/**
 * @file clinical-role-matrix.ts
 * @path apps/backend/src/modules/clinical-access/clinical-role-matrix.ts
 * @description [F7 / AC-3] MATRIKS PERAN KLINIS × ROUTE F1–F6 + F7 — mapping di atas
 * guard SSO kanonis (bukan guard baru, bukan auth/sesi baru). Pintu depan tetap
 * SupabaseSsoGuard `role=='admin' && scope=='SIMRS'` exact; matriks = otorisasi dalam.
 *
 * Daftar peran/aktor = DITAHAN pemilik dokumen (roadmap Fase 7 DITAHAN #1, §8 celah 8):
 * baris di bawah MENGGUNAKAN HOSPITAL_ASSIGNABLE_ROLES yang sudah ADA di kode dan
 * bersifat KONSERVATIF — status DRAFT, bukan keputusan klinis final. Route tanpa baris
 * = DEFAULT-DENY 403. Peran PATIENT TIDAK pernah diberi akses (portal pasien NON-AKTIF).
 *
 * Kunci = `METHOD /<controller>/<handler>` persis seperti deklarasi Nest (lihat
 * interceptor), sehingga perubahan route tanpa baris matriks otomatis ditolak.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7 · plan/pm_simrs_0009_master_workflow.md §8
 */

export type ClinicalRole =
  | "DOCTOR"
  | "NURSE"
  | "CASHIER"
  | "PHARMACIST"
  | "RADIOLOGIST"
  | "LAB_ANALYST"
  | "RECEPTIONIST"
  | "HOSPITAL_ADMIN"
  | "SYSTEM_ADMIN";

export type MatrixPhase = "F1" | "F2" | "F3" | "F4" | "F5" | "F6" | "F7";

export type MatrixRow = {
  key: string;
  phase: MatrixPhase;
  roles: readonly ClinicalRole[];
  note: string;
};

/** Prinsipal SSO kanonis — pintu depan sudah divalidasi guard; bukan peran klinis baru. */
export const SSO_ADMIN_PRINCIPAL = "SSO_ADMIN_SIMRS";
export const PATIENT_ROLE = "PATIENT";
export const MATRIX_STATUS = "DRAFT_MENUNGGU_PEMILIK_DOKUMEN";

const READ: readonly ClinicalRole[] = [
  "DOCTOR", "NURSE", "CASHIER", "PHARMACIST", "RADIOLOGIST", "LAB_ANALYST",
  "RECEPTIONIST", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"
];
const ADMIN: readonly ClinicalRole[] = ["HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const REGISTRATION: readonly ClinicalRole[] = ["RECEPTIONIST", "NURSE", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const ORDER: readonly ClinicalRole[] = ["DOCTOR", "NURSE", "RECEPTIONIST", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const LAB: readonly ClinicalRole[] = ["LAB_ANALYST", "DOCTOR", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const RADIO: readonly ClinicalRole[] = ["RADIOLOGIST", "DOCTOR", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const VALIDATE: readonly ClinicalRole[] = ["LAB_ANALYST", "RADIOLOGIST", "DOCTOR", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const BILLING: readonly ClinicalRole[] = ["CASHIER", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const RME: readonly ClinicalRole[] = ["DOCTOR", "NURSE", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const MASTER: readonly ClinicalRole[] = ["HOSPITAL_ADMIN", "SYSTEM_ADMIN"];
const OCCUPANCY: readonly ClinicalRole[] = ["NURSE", "RECEPTIONIST", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"];

function group(
  phase: MatrixPhase,
  roles: readonly ClinicalRole[],
  note: string,
  keys: readonly string[]
): MatrixRow[] {
  return keys.map((key) => ({ key, phase, roles, note }));
}

/**
 * SATU baris per route klinis F1–F7. Menambah route pada controller clinical tanpa
 * menambah baris → interceptor menolak 403 (default-deny, AC-3).
 */
export const CLINICAL_ROLE_MATRIX: readonly MatrixRow[] = [
  // ── F1: 3 jalur + Master Ruang/Bed + hunian ──
  ...group("F1", ORDER, "Pendaftaran kunjungan & pilihan jalur (tahap 1–3)", [
    "POST /pathways/visits", "GET /pathways/visits", "GET /pathways/visits/:id", "PUT /pathways/visits/:id"
  ]),
  ...group("F1", ORDER, "Asesmen Rajal/IGD & admisi Ranap (tahap 4a–4c)", [
    "POST /pathways/visits/:id/assessment", "POST /pathways/visits/:id/triage", "PATCH /pathways/visits/:id/admission"
  ]),
  ...group("F1", ["DOCTOR", "NURSE", "SYSTEM_ADMIN"], "Asesmen/triage/admisi via pintu internal visits.write", [
    "POST /visits/:id/assessment", "POST /visits/:id/triage", "PATCH /visits/:id/admission"
  ]),
  ...group("F1", READ, "Baca master ruang/bed", ["GET /rooms", "GET /rooms/:id", "GET /beds", "GET /beds/:id"]),
  ...group("F1", MASTER, "Master Ruang/Bed penuh (Opsi B — AC-R1)", [
    "POST /rooms", "PATCH /rooms/:id", "DELETE /rooms/:id", "POST /beds", "PATCH /beds/:id", "DELETE /beds/:id"
  ]),
  ...group("F1", READ, "Baca hunian", ["GET /occupancies", "GET /occupancies/rooms/:roomId"]),
  ...group("F1", OCCUPANCY, "Penempatan atomik masuk/pindah/keluar (Opsi B — AC-R2/R3)", [
    "POST /occupancies/check-in", "POST /occupancies/transfer", "POST /occupancies/check-out"
  ]),

  // ── F2: Penjamin ──
  ...group("F2", READ, "Baca master Penjamin", ["GET /guarantors", "GET /guarantors/:id"]),
  ...group("F2", MASTER, "CRUD master Penjamin (Fase 2 AC-1)", [
    "POST /guarantors", "PATCH /guarantors/:id", "DELETE /guarantors/:id"
  ]),

  // ── F3: Order bersama + Konsultasi/Tindakan ──
  ...group("F3", READ, "Baca katalog tindakan & order bersama", [
    "GET /orders/medical-actions", "GET /orders", "GET /orders/:id"
  ]),
  ...group("F3", MASTER, "Kelola katalog tindakan medis (tarif DITAHAN)", [
    "POST /orders/medical-actions", "PATCH /orders/medical-actions/:id"
  ]),
  ...group("F3", ORDER, "Buat/ubah status order bersama (tahap 5)", ["POST /orders", "PATCH /orders/:id/status"]),
  ...group("F3", ["DOCTOR", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"], "Jawab konsultasi spesialis (tahap 6)", [
    "POST /orders/:id/consultation/response"
  ]),

  // ── Penunjang lama (Lab/Radio) tetap dipetakan ──
  ...group("F3", READ, "Baca order Lab/Radio & ringkasan", [
    "GET /laboratory/orders", "GET /laboratory/orders/me", "GET /laboratory/orders/dashboard/summary",
    "GET /laboratory/orders/:id", "GET /radiology/orders", "GET /radiology/orders/dashboard/summary",
    "GET /radiology/orders/:id"
  ]),
  ...group("F3", ORDER, "Buat order Lab/Radio", ["POST /laboratory/orders", "POST /radiology/orders"]),
  ...group("F3", LAB, "Status order Lab (tahap 5–8)", ["PUT /laboratory/orders/:id/status"]),
  ...group("F3", RADIO, "Status order Radio (tahap 5–8)", ["PUT /radiology/orders/:id/status"]),
  ...group("F4", LAB, "Input hasil Lab (tahap 8)", ["POST /laboratory/orders/:id/results"]),
  ...group("F4", RADIO, "Input hasil Radio (tahap 8)", ["POST /radiology/orders/:id/results"]),

  // ── F4: Validasi hasil ──
  ...group("F4", READ, "Worklist operasional (PENDING terlihat untuk divalidasi)", ["GET /results/worklist"]),
  ...group("F4", VALIDATE, "Konsumen hilir: HANYA APPROVED (AC-3)", ["GET /results/available"]),
  ...group("F4", LAB, "Validasi hasil Lab PENDING→VERIFIED→APPROVED", ["PATCH /results/laboratory/:resultId/status"]),
  ...group("F4", RADIO, "Validasi hasil Radio PENDING→VERIFIED→APPROVED", ["PATCH /results/radiology/:resultId/status"]),

  // ── F5: Penutupan kunjungan ──
  ...group("F5", READ, "Baca kunjungan & status penutupan", [
    "GET /visits", "GET /visits/me", "GET /visits/:id", "GET /visits/:id/closure"
  ]),
  ...group("F5", REGISTRATION, "Data kunjungan (update)", ["PUT /visits/:id"]),
  ...group("F5", ["DOCTOR", "NURSE", "SYSTEM_ADMIN"], "Registrasi kunjungan oleh DOCTOR/NURSE (visits.write) — kunci human 2026-12-29", ["POST /visits"]),
  ...group("F5", ["DOCTOR", "NURSE", "RECEPTIONIST", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"],
    "Penutupan eksplisit Pulang/Discharge/Rujukan (tahap 9)", ["POST /visits/:id/closure"]),
  ...group("F5", ["DOCTOR", "NURSE", "HOSPITAL_ADMIN", "SYSTEM_ADMIN"], "Akhir kunjungan dengan cek lunas/RME", [
    "PUT /visits/:id/end"
  ]),

  // ── F6: Billing tunggal + RME resume ──
  ...group("F6", [...BILLING, ...READ], "Baca tagihan & status arsip", [
    "GET /billing", "GET /billing/me", "GET /billing/legacy/status", "GET /billing/visit-options", "GET /billing/:id"
  ]),
  ...group("F6", BILLING, "Buat/lunasi invoice (jalur tunggal F6)", [
    "POST /billing/invoices", "PUT /billing/invoices/:id/paid"
  ]),
  ...group("F6", READ, "Baca RME & resume", [
    "GET /medical-records/visit/:visitId", "GET /medical-records/visit/:visitId/resume", "GET /medical-records/:id", "GET /visits/:id/resume"
  ]),
  ...group("F6", RME, "Tulis/finalkan RME & resume", [
    "POST /medical-records/visit/:visitId", "PATCH /medical-records/:id",
    "POST /medical-records/:id/finalize", "POST /medical-records/:id/addendum"
  ]),
  ...group("F6", [...ADMIN, "CASHIER"], "Laporan harian Pelayanan/Keuangan (parsial M15)", ["GET /reports/daily"]),

  // ── F7: M9 + Mutu + matriks ──
  ...group("F7", READ, "Baca katalog & order penunjang 'Lainnya'", [
    "GET /support-exams/catalog", "GET /support-exams/orders", "GET /support-exams/orders/available",
    "GET /support-exams/orders/:id", "GET /support-exams/orders/:id/billable"
  ]),
  ...group("F7", MASTER, "Kelola katalog ekstensibel (tipe baru = baris baru)", [
    "POST /support-exams/catalog", "PATCH /support-exams/catalog/:id"
  ]),
  ...group("F7", ORDER, "Buat/ubah status order penunjang 'Lainnya'", [
    "POST /support-exams/orders", "PATCH /support-exams/orders/:id/status"
  ]),
  ...group("F7", VALIDATE, "Input & validasi hasil penunjang (pola F4)", [
    "POST /support-exams/orders/:id/result", "PATCH /support-exams/orders/:id/result/status"
  ]),
  ...group("F7", READ, "Baca kerangka dashboard Mutu & definisi indikator", [
    "GET /quality/dashboard", "GET /quality/indicators", "GET /clinical-access/matrix"
  ]),
  ...group("F7", ADMIN, "Daftarkan/aktifkan definisi indikator mutu (tanpa angka)", [
    "POST /quality/indicators", "PATCH /quality/indicators/:id/active"
  ])
];

const ROW_BY_KEY = new Map(CLINICAL_ROLE_MATRIX.map((row) => [row.key, row]));

/** Controller klinis yang tercakup Fase 7 — route baru tanpa baris = default-deny. */
export const CLINICAL_CONTROLLERS: ReadonlySet<string> = new Set(
  CLINICAL_ROLE_MATRIX.map((row) => {
    const path = row.key.split(" ")[1] ?? "";
    return path.split("/").filter(Boolean)[0] ?? "";
  })
);

export function findMatrixRow(key: string): MatrixRow | undefined {
  return ROW_BY_KEY.get(key);
}

export function isSsoAdminPrincipal(actor: { role?: string; scope?: string } | undefined): boolean {
  if (!actor) return false;
  return actor.role === "admin" && (actor.scope ?? "").split(/[\s,]+/).includes("SIMRS");
}
