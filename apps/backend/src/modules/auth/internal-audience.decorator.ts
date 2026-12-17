/**
 * @file internal-audience.decorator.ts
 * @path apps/backend/src/modules/auth/internal-audience.decorator.ts
 * @description [F1 internal auth] Penanda audience pintu internal (staff / patient).
 *   Dipakai InternalSessionGuard lewat Reflector. Patient = fase-2 (D4, default OFF).
 * @see plan/sa_simrs_0020_f1_contract.md §2.1, §5 step 6
 */

import { SetMetadata } from "@nestjs/common";

import type { LoginAudience } from "./auth-role.util";

export const INTERNAL_AUDIENCE_KEY = "simrs:internal-audience";

export const InternalAudience = (audience: LoginAudience) => SetMetadata(INTERNAL_AUDIENCE_KEY, audience);
