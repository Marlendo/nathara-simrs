/**
 * @file audit-utils.ts
 * @path apps/frontend/src/lib/audit-utils.ts
 * @description Utilitas format dan filter audit log.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { AuditAction, AuditStatus } from '@prisma/client';

export const getActionLabel = (action: AuditAction): string => {
  const labels: Record<AuditAction, string> = {
    [AuditAction.LOGIN]: 'Login',
    [AuditAction.LOGOUT]: 'Logout',
    [AuditAction.LOGIN_FAILED]: 'Login Gagal',
    [AuditAction.RESET_PASSWORD]: 'Reset Password',
    [AuditAction.CHANGE_PASSWORD]: 'Ganti Password',
    [AuditAction.USER_CREATE]: 'Buat User',
    [AuditAction.USER_UPDATE]: 'Edit User',
    [AuditAction.USER_DELETE]: 'Hapus User',
    [AuditAction.ROLE_CHANGE]: 'Ubah Role',
    [AuditAction.PATIENT_REGISTER]: 'Registrasi Pasien',
    [AuditAction.PATIENT_CREATE]: 'Buat Pasien',
    [AuditAction.PATIENT_UPDATE]: 'Edit Pasien',
    [AuditAction.PATIENT_DELETE]: 'Hapus Pasien',
    [AuditAction.DIAGNOSIS_ADD]: 'Tambah Diagnosa',
    [AuditAction.MEDICAL_RECORD_UPDATE]: 'Update Rekam Medis',
    [AuditAction.PRESCRIPTION_ADD]: 'Tambah Resep',
    [AuditAction.LAB_RESULT_UPLOAD]: 'Upload Hasil Lab',
    [AuditAction.LAB_RESULT_VERIFY]: 'Verifikasi Hasil Lab',
    [AuditAction.RADIOLOGY_RESULT_UPLOAD]: 'Upload Hasil Radiologi',
    [AuditAction.FILE_UPLOAD]: 'Upload File',
    [AuditAction.FILE_DOWNLOAD]: 'Download File',
    [AuditAction.APPOINTMENT_BOOK]: 'Booking Jadwal',
    [AuditAction.APPOINTMENT_RESCHEDULE]: 'Ubah Jadwal',
    [AuditAction.APPOINTMENT_CANCEL]: 'Batal Jadwal',
    [AuditAction.MEDICINE_STOCK_ADD]: 'Tambah Stok Obat',
    [AuditAction.MEDICINE_STOCK_UPDATE]: 'Update Stok Obat',
    [AuditAction.MEDICINE_OUT]: 'Obat Keluar',
    [AuditAction.DATABASE_BACKUP]: 'Backup Database',
    [AuditAction.DATABASE_RESTORE]: 'Restore Database',
    [AuditAction.SYSTEM_ERROR]: 'Error Sistem',
    [AuditAction.SETTING_UPDATE]: 'Update Setting',
    [AuditAction.MEDICAL_RECORD_FINALIZE]: 'Finalisasi Rekam Medis',
    [AuditAction.PRESCRIPTION_DISPENSE]: 'Serah Terima Resep',
    [AuditAction.MFA_ENABLE]: 'Aktifkan MFA',
    [AuditAction.MFA_DISABLE]: 'Nonaktifkan MFA',
    [AuditAction.SESSION_REVOKE]: 'Cabut Sesi',
    [AuditAction.FORCE_LOGOUT]: 'Logout Paksa',
    [AuditAction.BED_ASSIGN]: 'Masuk Hunian Bed',
    [AuditAction.BED_TRANSFER]: 'Pindah Hunian Bed',
    [AuditAction.BED_RELEASE]: 'Keluar Hunian Bed',
    [AuditAction.CLINICAL_ORDER_CREATE]: 'Buat Order Bersama',
    [AuditAction.CLINICAL_ORDER_STATUS]: 'Ubah Status Order',
    [AuditAction.CONSULTATION_REQUEST]: 'Permintaan Konsultasi',
    [AuditAction.CONSULTATION_RESPOND]: 'Jawaban Konsultasi',
    [AuditAction.MEDICAL_ACTION_EXECUTE]: 'Tindakan Medis',
    // [F4] Label audit validasi hasil radiologi.
    [AuditAction.RADIOLOGY_RESULT_VERIFY]: 'Verifikasi Hasil Radiologi',
    // [F5] Label audit penutupan kunjungan.
    [AuditAction.VISIT_CLOSURE]: 'Penutupan Kunjungan',
    [AuditAction.VISIT_END]: 'Akhir Kunjungan',
    // [F6] Resume medis terbit saat RME difinalkan.
    [AuditAction.RESUME_ISSUED]: 'Resume Medis Terbit',
    [AuditAction.OTHER]: 'Lainnya',
  };
  return labels[action] || action;
};

export const getStatusLabel = (status: AuditStatus): string => {
  const labels: Record<AuditStatus, string> = {
    [AuditStatus.SUCCESS]: 'Berhasil',
    [AuditStatus.FAILED]: 'Gagal',
    [AuditStatus.ERROR]: 'Error',
    [AuditStatus.WARNING]: 'Peringatan',
  };
  return labels[status] || status;
};

export const getStatusColor = (status: AuditStatus): string => {
  const colors: Record<AuditStatus, string> = {
    [AuditStatus.SUCCESS]: 'border-success/30 bg-success/10 text-success',
    [AuditStatus.FAILED]: 'border-destructive/30 bg-destructive/10 text-destructive',
    [AuditStatus.ERROR]: 'border-destructive/30 bg-destructive/10 text-destructive',
    [AuditStatus.WARNING]: 'border-warning/30 bg-warning/10 text-warning',
  };
  return colors[status] || 'border-border bg-muted text-muted-foreground';
};

export const getActionColor = (action: AuditAction): string => {
  // Success actions - green
  const successActions: AuditAction[] = [
    AuditAction.LOGIN,
    AuditAction.USER_CREATE,
    AuditAction.PATIENT_CREATE,
    AuditAction.PATIENT_REGISTER,
    AuditAction.APPOINTMENT_BOOK,
    AuditAction.DATABASE_BACKUP,
    AuditAction.PRESCRIPTION_ADD,
    AuditAction.LAB_RESULT_UPLOAD,
  ];

  const deleteActions: AuditAction[] = [
    AuditAction.USER_DELETE,
    AuditAction.PATIENT_DELETE,
    AuditAction.APPOINTMENT_CANCEL,
  ];

  const updateActions: AuditAction[] = [
    AuditAction.USER_UPDATE,
    AuditAction.PATIENT_UPDATE,
    AuditAction.MEDICAL_RECORD_UPDATE,
    AuditAction.MEDICINE_STOCK_UPDATE,
    AuditAction.APPOINTMENT_RESCHEDULE,
    AuditAction.SETTING_UPDATE,
  ];

  const warningActions: AuditAction[] = [
    AuditAction.LOGIN_FAILED,
    AuditAction.SYSTEM_ERROR,
  ];

  if (successActions.includes(action)) {
    return 'border-success/30 bg-success/10 text-success';
  }
  if (deleteActions.includes(action)) {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  if (updateActions.includes(action)) {
    return 'border-info/30 bg-info/10 text-info';
  }
  if (warningActions.includes(action)) {
    return 'border-warning/30 bg-warning/10 text-warning';
  }

  return 'border-border bg-muted text-muted-foreground';
};

export const getModuleLabel = (module: string): string => {
  const labels: Record<string, string> = {
    AUTH: 'Autentikasi',
    USER_MANAGEMENT: 'Manajemen User',
    PATIENT: 'Pasien',
    APPOINTMENT: 'Jadwal',
    MEDICAL_RECORD: 'Rekam Medis',
    PHARMACY: 'Apotek',
    BILLING: 'Tagihan',
    RADIOLOGY: 'Radiologi',
    LABORATORY: 'Laboratorium',
    QUEUE: 'Antrian',
    SYSTEM: 'Sistem',
    OTHER: 'Lainnya',
  };
  return labels[module] || module;
};
