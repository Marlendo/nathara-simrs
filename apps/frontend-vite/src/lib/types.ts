/**
 * @file types.ts
 * @path apps/frontend/src/lib/types.ts
 * @description Tipe TypeScript frontend: mirror model API dan envelope response.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

export type ApiErrorPayload = {
  status: number;
  message: string;
  path?: string;
  timestamp?: string;
};

export type PaginationMeta = {
  page: number;
  limit: number;
  total: number;
};

export type ApiEnvelope<T> =
  | { success: true; data: T; meta?: PaginationMeta }
  | { success: false; error: ApiErrorPayload };

export type Paginated<T> = {
  data: T[];
  meta: PaginationMeta;
};

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  /** SA-SIMRS-0017: "" bila `name` masih fallback/sintetis — pakai helper displayName. */
  displayName?: string;
  /** SA-SIMRS-0017: false bila email internal/sintetis — jangan ditampilkan. */
  hasUsableEmail?: boolean;
  status: "ACTIVE" | "DISABLED";
  roles: string[];
  permissions: string[];
  /** DEV-SIMRS-0023: penanda principal kanonis dari /v1/auth/me (guard BE admin+SIMRS). */
  ssoPrincipal?: "ADMIN_SSO" | "STANDARD";
  hospitalId?: string | null;
  departmentId?: string | null;
  hospital?: { id: string; code: string; name: string } | null;
  department?: { id: string; code: string; name: string } | null;
  mfaEnabled?: boolean;
  lastLoginAt?: string | null;
};

export type LoginResult = {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
};

export type PatientRegistrationResult = {
  message: string;
  user: {
    id: string;
    email: string;
    name: string;
    status: "ACTIVE" | "DISABLED";
  };
  patient: {
    id: string;
    mrn: string;
    name: string;
    phone?: string | null;
    address?: string | null;
    birthDate?: string | null;
    createdAt: string;
  };
};

/**
 * [Batch 2 / A] `Patient` = bentuk gabungan ringkas.
 * - LIST memakai field `...Masked` (NIK/HP/alamat/kontak darurat disamarkan BE).
 * - DETAIL memakai field penuh (`nik`, `phone`, ...) HANYA bila `patients.read` lolos.
 * Tidak ada ciphertext yang pernah dikirim ke FE.
 */
export type Gender = "MALE" | "FEMALE" | "OTHER";
export type BloodType = "A_POS" | "A_NEG" | "B_POS" | "B_NEG" | "AB_POS" | "AB_NEG" | "O_POS" | "O_NEG";

export type Patient = {
  id: string;
  mrn: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  // Summary (list)
  gender?: Gender;
  age?: number | null;
  bloodType?: BloodType | null;
  allergies?: string[];
  nikMasked?: string | null;
  phoneMasked?: string | null;
  addressMasked?: string | null;
  emergencyContactMasked?: string | null;
  guarantor?: GuarantorRef | null;
  guarantorPersonName?: string | null;
  guarantorPersonPhoneMasked?: string | null;
  // Detail (penuh, terenkripsi di DB — butuh patients.read + audit)
  nik?: string | null;
  birthDate?: string | null;
  emergencyContact?: string | null;
  phone?: string | null;
  address?: string | null;
  guarantorId?: string | null;
  guarantorPersonPhone?: string | null;
  guarantorPersonAddress?: string | null;
  hospitalId?: string;
};

export type PatientSummary = Patient;
export type PatientDetail = Patient;

export type Doctor = {
  id: string;
  code: string;
  name: string;
  specialty?: string | null;
  phone?: string | null;
  departmentId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AppointmentStatus = "SCHEDULED" | "CHECKED_IN" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export type Appointment = {
  id: string;
  scheduledAt: string;
  status: AppointmentStatus;
  notes?: string | null;
  patientId: string;
  doctorId: string;
  departmentId?: string | null;
  patient?: Pick<Patient, "id" | "mrn" | "name">;
  doctor?: Pick<Doctor, "id" | "code" | "name" | "specialty" | "departmentId">;
  department?: { id: string; code: string; name: string } | null;
  visit?: { id: string } | null;
  queue?: { id: string; number: number; date: string; status: QueueStatus } | null;
  createdAt: string;
  updatedAt: string;
};

export type QueueStatus = "WAITING" | "CALLED" | "IN_PROGRESS" | "DONE" | "SKIP" | "CANCEL";

export type QueueEntry = {
  id: string;
  number: number;
  date: string;
  status: QueueStatus;
  patientId: string;
  doctorId?: string | null;
  appointmentId?: string | null;
  departmentId?: string | null;
  patient?: Pick<Patient, "id" | "mrn" | "name">;
  doctor?: Pick<Doctor, "id" | "code" | "name" | "specialty"> | null;
  department?: { id: string; code: string; name: string } | null;
  appointment?: { id: string; status: AppointmentStatus; scheduledAt: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type Medicine = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  stock: number;
  price: number;
  createdAt: string;
  updatedAt: string;
};

/** [F2] Referensi master Penjamin — NULL ditampilkan sebagai UMUM/MANDIRI. */
export type GuarantorRef = { id: string; code: string; name: string };

/** [SA-SIMRS-0033] SSOT jalur kunjungan (dire-export f1-api tanpa perubahan pemanggil). */
export type VisitJalur = "RAJAL" | "IGD" | "RANAP";

export type Visit = {
  id: string;
  hospitalId?: string;
  jalur?: VisitJalur;
  startedAt: string;
  endedAt?: string | null;
  complaint?: string | null;
  diagnosis?: string | null;
  patientId: string;
  doctorId: string;
  appointmentId?: string | null;
  departmentId?: string | null;
  closureType?: "PULANG" | "DISCHARGE" | "RUJUKAN" | null;
  patient?: Pick<Patient, "id" | "mrn" | "name">;
  doctor?: Pick<Doctor, "id" | "code" | "name" | "specialty">;
  department?: { id: string; code: string; name: string } | null;
  appointment?: { id: string; status?: AppointmentStatus; scheduledAt?: string } | null;
  invoice?: {
    id: string;
    number?: string;
    status?: "UNPAID" | "PAID";
    total?: number;
    /** [SA-SIMRS-0037] Penjamin tagihan untuk derivasi finalisasi RME. */
    guarantorId?: string | null;
  } | null;
  /** [F2 / AC-2] Penjamin saat pendaftaran; null = UMUM/MANDIRI. */
  guarantor?: GuarantorRef | null;
  /** [SA-SIMRS-0037] Penjamin kunjungan untuk derivasi finalisasi RME. */
  guarantorId?: string | null;
  createdAt: string;
  updatedAt: string;
};

/** [SA-SIMRS-0033] Detail penuh dari GET /visits/:id (asesmen/triage/admisi/hunian/closure). */
export type VisitDetail = Visit & {
  assessments: {
    id: string;
    notes: string | null;
    assessedAt: string;
    createdAt: string;
    updatedAt: string;
  }[];
  triages: { id: string; notes: string | null; actionReferred: boolean; triagedAt: string }[];
  admission: { id: string; reason: string | null; careReferred: boolean; admittedAt: string } | null;
  occupancies: {
    id: string;
    bedId: string;
    startedAt: string;
    endedAt: string | null;
    bed: { id: string; code: string; room: { id: string; code: string; name: string } };
  }[];
  closure: VisitClosure | null;
};

/** [SA-SIMRS-0033 / F5] Tiga bentuk keluaran penutupan kunjungan. */
export type VisitClosureType = "PULANG" | "DISCHARGE" | "RUJUKAN";

export type VisitClosure = {
  id: string;
  visitId: string;
  type: VisitClosureType;
  closedAt: string;
  destination: string | null;
  notes: string | null;
  actorSub: string | null;
  actorLocalId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type VisitClosureState = {
  visitId: string;
  closureType: VisitClosureType | null;
  endedAt: string | null;
  closure: VisitClosure | null;
};

/** [SA-SIMRS-0033 / F6] Resume medis per visit (terbit otomatis saat RME FINAL). */
export type VisitResume = {
  id: string;
  visitId: string;
  medicalRecordId: string;
  summary: string;
  issuedAt: string;
  actorSub: string | null;
  actorLocalId: string | null;
  createdAt: string;
  updatedAt: string;
};

/** [SA-SIMRS-0037] Rekam Medis Elektronik (SOAP terdekripsi untuk tampilan internal). */
export type MedicalRecordStatus = "DRAFT" | "IN_PROGRESS" | "FINAL" | "ARCHIVED";

export type MedicalRecord = {
  id: string;
  visitId: string;
  status: MedicalRecordStatus | string;
  chiefComplaint?: string | null;
  subjective?: string | null;
  objective?: string | null;
  assessment?: string | null;
  plan?: string | null;
  vitalSigns?: unknown;
  signedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DailyOrderSummary = {
  date: string;
  counts: {
    menunggu: number;
    proses: number;
    selesai: number;
    total: number;
  };
};

export type LaboratoryResult = {
  id: string;
  orderId: string;
  parameter: string;
  value: string;
  unit?: string | null;
  normalRange?: string | null;
  notes?: string | null;
  resultedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type LaboratoryOrder = {
  id: string;
  visitId: string;
  doctorId: string;
  testType: string;
  notes?: string | null;
  status: "MENUNGGU" | "PROSES" | "SELESAI" | "BATAL";
  orderedAt: string;
  createdAt: string;
  updatedAt: string;
  visit?: {
    id: string;
    startedAt: string;
    patient?: Pick<Patient, "id" | "mrn" | "name">;
    doctor?: Pick<Doctor, "id" | "code" | "name">;
  };
  doctor?: Pick<Doctor, "id" | "code" | "name" | "specialty">;
  results?: LaboratoryResult[];
};

export type RadiologyResult = {
  id: string;
  orderId: string;
  description: string;
  impression?: string | null;
  filePath?: string | null;
  resultedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type RadiologyOrder = {
  id: string;
  visitId: string;
  doctorId: string;
  examType: string;
  notes?: string | null;
  status: "MENUNGGU" | "PROSES" | "SELESAI" | "BATAL";
  orderedAt: string;
  createdAt: string;
  updatedAt: string;
  visit?: {
    id: string;
    startedAt: string;
    patient?: Pick<Patient, "id" | "mrn" | "name">;
    doctor?: Pick<Doctor, "id" | "code" | "name">;
  };
  doctor?: Pick<Doctor, "id" | "code" | "name" | "specialty">;
  results?: RadiologyResult[];
};

export type BillingItem = {
  id: string;
  name: string;
  qty: number;
  price: number;
  subtotal: number;
};

export type BillingInvoice = {
  id: string;
  number: string;
  status: "UNPAID" | "PAID";
  total: number;
  visitId: string;
  items: BillingItem[];
  visit?: {
    id: string;
    startedAt: string;
    patient?: Pick<Patient, "id" | "mrn" | "name">;
    doctor?: Pick<Doctor, "id" | "code" | "name">;
  };
  /** [F2 / AC-3] Penjamin invoice = penjamin visit (null = UMUM/MANDIRI). */
  guarantor?: GuarantorRef | null;
  createdAt: string;
  updatedAt: string;
};

export type Permission = {
  id: string;
  key: string;
  name: string;
  description?: string | null;
};

export type Role = {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  permissions?: Array<{
    permissionId: string;
    permission: Permission;
  }>;
  createdAt: string;
  updatedAt: string;
};

export type UserRoleRef = {
  id: string;
  key: string;
  name: string;
};

/** [F4] Opsi rumah sakit untuk undangan akun internal. */
export type HospitalRef = {
  id: string;
  code: string;
  name: string;
  status: string;
};

/** [F4] Hasil invite/reset: token mentah tampil SEKALI, tidak disimpan FE. */
export type AuthTokenOnce = {
  token: string;
  link: string;
  expiresAt: string;
};

export type InviteUserResult = {
  id: string;
  email: string;
  name: string;
  hospitalId: string | null;
  roles: string[];
  activation: AuthTokenOnce;
};

export type ResetPasswordResult = {
  userId: string;
  revokedSessions: number;
  reset: AuthTokenOnce;
};

/** [Batch 2 / C2] Turunan server-side, TANPA hash/token/supabaseSub mentah. */
export type UserCredentialStatus = "PENDING" | "SET" | "SSO";

export type User = {
  id: string;
  email: string;
  name: string;
  status: "ACTIVE" | "DISABLED";
  roles: UserRoleRef[];
  createdAt: string;
  updatedAt: string;
  /** [Batch 2] RS tempat user internal; dapat diubah hanya oleh ADMIN_SSO. */
  hospitalId?: string | null;
  departmentId?: string | null;
  /** PENDING = belum pernah aktivasi / belum ada password; SSO = akun IdP. */
  credentialStatus?: UserCredentialStatus;
};

export type FileObject = {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  bucket: string;
  objectKey: string;
  createdAt: string;
};

