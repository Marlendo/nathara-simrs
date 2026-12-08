/**
 * @file prisma-enums.ts — enum frontend (mirror SSOT schema Prisma).
 * @description HANYA nilai string enum; TANPA runtime @prisma/client di bundle browser.
 *   Sumber: packages/db/prisma/schema.prisma (AuditAction/AuditModule/AuditStatus).
 */

export const AuditAction = {
  LOGIN: "LOGIN" as const,
  LOGOUT: "LOGOUT" as const,
  LOGIN_FAILED: "LOGIN_FAILED" as const,
  RESET_PASSWORD: "RESET_PASSWORD" as const,
  CHANGE_PASSWORD: "CHANGE_PASSWORD" as const,
  USER_CREATE: "USER_CREATE" as const,
  USER_UPDATE: "USER_UPDATE" as const,
  USER_DELETE: "USER_DELETE" as const,
  ROLE_CHANGE: "ROLE_CHANGE" as const,
  PATIENT_REGISTER: "PATIENT_REGISTER" as const,
  PATIENT_CREATE: "PATIENT_CREATE" as const,
  PATIENT_UPDATE: "PATIENT_UPDATE" as const,
  PATIENT_DELETE: "PATIENT_DELETE" as const,
  DIAGNOSIS_ADD: "DIAGNOSIS_ADD" as const,
  MEDICAL_RECORD_UPDATE: "MEDICAL_RECORD_UPDATE" as const,
  MEDICAL_RECORD_FINALIZE: "MEDICAL_RECORD_FINALIZE" as const,
  PRESCRIPTION_ADD: "PRESCRIPTION_ADD" as const,
  PRESCRIPTION_DISPENSE: "PRESCRIPTION_DISPENSE" as const,
  LAB_RESULT_UPLOAD: "LAB_RESULT_UPLOAD" as const,
  LAB_RESULT_VERIFY: "LAB_RESULT_VERIFY" as const,
  RADIOLOGY_RESULT_UPLOAD: "RADIOLOGY_RESULT_UPLOAD" as const,
  FILE_UPLOAD: "FILE_UPLOAD" as const,
  FILE_DOWNLOAD: "FILE_DOWNLOAD" as const,
  APPOINTMENT_BOOK: "APPOINTMENT_BOOK" as const,
  APPOINTMENT_RESCHEDULE: "APPOINTMENT_RESCHEDULE" as const,
  APPOINTMENT_CANCEL: "APPOINTMENT_CANCEL" as const,
  MEDICINE_STOCK_ADD: "MEDICINE_STOCK_ADD" as const,
  MEDICINE_STOCK_UPDATE: "MEDICINE_STOCK_UPDATE" as const,
  MEDICINE_OUT: "MEDICINE_OUT" as const,
  DATABASE_BACKUP: "DATABASE_BACKUP" as const,
  DATABASE_RESTORE: "DATABASE_RESTORE" as const,
  SYSTEM_ERROR: "SYSTEM_ERROR" as const,
  SETTING_UPDATE: "SETTING_UPDATE" as const,
  MFA_ENABLE: "MFA_ENABLE" as const,
  MFA_DISABLE: "MFA_DISABLE" as const,
  SESSION_REVOKE: "SESSION_REVOKE" as const,
  FORCE_LOGOUT: "FORCE_LOGOUT" as const,
  BED_ASSIGN: "BED_ASSIGN" as const,
  BED_TRANSFER: "BED_TRANSFER" as const,
  BED_RELEASE: "BED_RELEASE" as const,
  CLINICAL_ORDER_CREATE: "CLINICAL_ORDER_CREATE" as const,
  CLINICAL_ORDER_STATUS: "CLINICAL_ORDER_STATUS" as const,
  CONSULTATION_REQUEST: "CONSULTATION_REQUEST" as const,
  CONSULTATION_RESPOND: "CONSULTATION_RESPOND" as const,
  MEDICAL_ACTION_EXECUTE: "MEDICAL_ACTION_EXECUTE" as const,
  RADIOLOGY_RESULT_VERIFY: "RADIOLOGY_RESULT_VERIFY" as const,
  VISIT_CLOSURE: "VISIT_CLOSURE" as const,
  VISIT_END: "VISIT_END" as const,
  RESUME_ISSUED: "RESUME_ISSUED" as const,
  OTHER: "OTHER" as const,
} as const;

export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export const AuditModule = {
  AUTH: "AUTH" as const,
  USER_MANAGEMENT: "USER_MANAGEMENT" as const,
  PATIENT: "PATIENT" as const,
  APPOINTMENT: "APPOINTMENT" as const,
  MEDICAL_RECORD: "MEDICAL_RECORD" as const,
  PHARMACY: "PHARMACY" as const,
  BILLING: "BILLING" as const,
  RADIOLOGY: "RADIOLOGY" as const,
  LABORATORY: "LABORATORY" as const,
  QUEUE: "QUEUE" as const,
  SYSTEM: "SYSTEM" as const,
  HOSPITAL: "HOSPITAL" as const,
  DEPARTMENT: "DEPARTMENT" as const,
  BACKUP: "BACKUP" as const,
  OTHER: "OTHER" as const,
} as const;

export type AuditModule = (typeof AuditModule)[keyof typeof AuditModule];

export const AuditStatus = {
  SUCCESS: "SUCCESS" as const,
  FAILED: "FAILED" as const,
  ERROR: "ERROR" as const,
  WARNING: "WARNING" as const,
} as const;

export type AuditStatus = (typeof AuditStatus)[keyof typeof AuditStatus];
