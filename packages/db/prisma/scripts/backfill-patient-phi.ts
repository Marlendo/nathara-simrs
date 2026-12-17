/**
 * @file backfill-patient-phi.ts
 * @path packages/db/prisma/scripts/backfill-patient-phi.ts
 * @description [Batch 2 / A.5] Backfill PHI pasien dari kolom plaintext lama ke kolom
 *   terenkripsi + blind index. MODE DEFAULT = DRY-RUN (NOL tulisan). `--apply` hanya
 *   setelah backup DB + approval human. TIDAK mencetak nilai PHI/secret apa pun.
 *
 * Perintah (env dari file VPS chmod 600, nilai TIDAK dicetak):
 *   bun --filter @simrs/db patients:backfill-phi -- --dry-run
 *   bun --filter @simrs/db patients:backfill-phi -- --apply --limit 100
 */

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";

// SALINAN persis dari apps/backend/src/shared/encryption/crypto.ts — JANGAN beda algoritma.
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;

function requireKey(raw: string | undefined, name: string): Buffer {
  if (!raw) throw new Error(`[backfill] ${name} hilang — fail-closed`);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32 || key.equals(Buffer.alloc(32))) {
    throw new Error(`[backfill] ${name} tidak valid/kunci NOL — fail-closed`);
  }
  return key;
}

function encrypt(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = cipher.update(plaintext, "utf8", "hex") + cipher.final("hex");
  return `${iv.toString("hex")}:${cipher.getAuthTag().toString("hex")}:${encrypted}`;
}

function decrypt(ciphertext: string, key: Buffer): string {
  const [ivHex, tagHex, payload] = ciphertext.split(":");
  if (!ivHex || !tagHex || !payload) throw new Error("invalid-ciphertext");
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return decipher.update(payload, "hex", "utf8") + decipher.final("utf8");
}

function blindIndex(value: string, key: Buffer): string {
  return createHmac("sha256", key).update(value.trim().toLowerCase()).digest("hex");
}

type Options = { apply: boolean; dryRun: boolean; limit: number };

function parseArgs(argv: string[]): Options {
  const apply = argv.includes("--apply");
  return {
    apply,
    dryRun: !apply || argv.includes("--dry-run"),
    limit: (() => {
      const index = argv.indexOf("--limit");
      const raw = index >= 0 ? Number(argv[index + 1]) : 100;
      return Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), 100) : 100;
    })()
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const key = requireKey(process.env.ENCRYPTION_KEY, "ENCRYPTION_KEY");
  const searchKey = requireKey(process.env.ENCRYPTION_SEARCH_KEY ?? process.env.ENCRYPTION_KEY, "ENCRYPTION_SEARCH_KEY");
  const prisma = new PrismaClient();

  const summary = { total: 0, scanned: 0, wouldEncrypt: 0, skipped: 0, errors: 0, mode: options.apply ? "APPLY" : "DRY-RUN" };
  let cursor: string | null = null;

  try {
    for (;;) {
      const rows = await prisma.patient.findMany({
        where: cursor ? { id: { gt: cursor } } : undefined,
        orderBy: { id: "asc" },
        take: options.limit,
        select: {
          id: true,
          phone: true,
          address: true,
          birthDate: true,
          emergencyContact: true,
          phoneEncrypted: true,
          addressEncrypted: true,
          dateOfBirthEncrypted: true,
          emergencyContactEncrypted: true
        }
      });
      if (rows.length === 0) break;
      summary.total += rows.length;

      for (const row of rows) {
        summary.scanned += 1;
        const encryptedFields = [
          row.phoneEncrypted,
          row.addressEncrypted,
          row.dateOfBirthEncrypted,
          row.emergencyContactEncrypted
        ];
        const alreadyEncrypted = encryptedFields.some(Boolean);

        if (alreadyEncrypted) {
          // Idempoten: sudah terenkripsi → coba decrypt. Gagal = kunci beda → STOP.
          for (const ciphertext of encryptedFields) {
            if (!ciphertext) continue;
            try {
              decrypt(ciphertext, key);
            } catch {
              summary.errors += 1;
              throw new Error(
                `[backfill] STOP: dekripsi gagal pada row=${row.id} — kunci/rotasi belum selesai (code=KEY_MISMATCH)`
              );
            }
          }
          summary.skipped += 1;
        } else {
          const data: Record<string, unknown> = {};
          if (row.phone?.trim()) {
            data.phoneEncrypted = encrypt(row.phone.trim(), key);
            data.phoneBlindIndex = blindIndex(row.phone.trim(), searchKey);
          }
          if (row.address?.trim()) data.addressEncrypted = encrypt(row.address.trim(), key);
          if (row.birthDate) data.dateOfBirthEncrypted = encrypt(row.birthDate.toISOString(), key);
          if (row.emergencyContact?.trim()) {
            data.emergencyContactEncrypted = encrypt(row.emergencyContact.trim(), key);
          }

          if (Object.keys(data).length === 0) {
            summary.skipped += 1;
          } else {
            summary.wouldEncrypt += 1;
            if (options.apply) {
              // Satu transaksi per baris: isi ciphertext + NULL-kan plaintext lama.
              await prisma.$transaction(async (tx) => {
                await tx.patient.update({
                  where: { id: row.id },
                  data: {
                    ...data,
                    phone: null,
                    address: null,
                    birthDate: null,
                    emergencyContact: null
                  }
                });
              });
            }
          }
        }
        cursor = row.id;
      }
      if (rows.length < options.limit) break;
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(`[backfill] Ringkasan: ${JSON.stringify(summary)}`);
  console.log(
    options.apply
      ? "[backfill] MODE APPLY — perubahan tersimpan. Catat di runbook; TANPA nilai PHI di log."
      : "[backfill] MODE DRY-RUN (default) — NOL tulisan ke DB."
  );
}

main().catch((error: unknown) => {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  const safeCode = typeof code === "string" && /^[A-Z0-9_]+$/.test(code) ? code : "unknown";
  console.error(`[backfill] GAGAL (code=${safeCode}) — TIDAK ada PHI/secret yang dicetak.`);
  process.exit(1);
});
