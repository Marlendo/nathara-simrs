/**
 * @file sso-exchange.dto.ts
 * @path apps/backend/src/modules/auth/dto/sso-exchange.dto.ts
 * @description DTO penukar sso-code BFF (§8 sa_simrs_0004): code + PKCE verifier +
 *   state sekali pakai. TANPA kredensial/token lokal, TANPA `aud`.
 *   ValidationPipe global (whitelist + forbidNonWhitelisted) menolak field tambahan.
 */
import { IsString, Matches, MaxLength, MinLength } from "class-validator";

export class SsoExchangeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2048)
  code!: string;

  /** 64 byte acak base64url = 86 karakter. */
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{86}$/)
  codeVerifier!: string;

  /** 32 byte acak base64url = 43 karakter (dicek FE vs cookie flow, diperketat di sini). */
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  state!: string;
}
