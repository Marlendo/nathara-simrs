/**
 * @file internal-cookie-reissue.decorator.ts
 * @path apps/backend/src/modules/auth/internal-cookie-reissue.decorator.ts
 * @description [F2 internal auth] Menandai route yang MEROTASI sesi
 *   (refresh / change-password). InternalSessionGuard melewati reissue cookie
 *   lama agar TIDAK ada dua header Set-Cookie `simrs_staff` yang bertentangan;
 *   handler menerbitkan cookie baru secara eksplisit. TIDAK mengubah kontrak
 *   guard SSO.
 * @see plan/sa_simrs_0020_f1_contract.md §3 S3/S4
 */

import { SetMetadata } from "@nestjs/common";

export const INTERNAL_SKIP_COOKIE_REISSUE_KEY = "simrs:internal-skip-cookie-reissue";

export const SkipInternalCookieReissue = () => SetMetadata(INTERNAL_SKIP_COOKIE_REISSUE_KEY, true);
