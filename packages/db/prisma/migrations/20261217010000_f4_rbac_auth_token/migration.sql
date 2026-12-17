-- [F4] Token aktivasi/reset akun internal — MURNI ADITIF (CREATE TABLE + index + FK).
-- TIDAK ada DROP/DELETE/UPDATE/TRUNCATE/ALTER COLUMN/SET NOT NULL/extension baru.
-- Kompat PG16 -> 18: TEXT + TIMESTAMP(3) + btree index standar.
CREATE TABLE "UserAuthToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "UserAuthToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserAuthToken_tokenHash_key" ON "UserAuthToken"("tokenHash");
CREATE INDEX "UserAuthToken_userId_idx" ON "UserAuthToken"("userId");
CREATE INDEX "UserAuthToken_expiresAt_idx" ON "UserAuthToken"("expiresAt");

ALTER TABLE "UserAuthToken" ADD CONSTRAINT "UserAuthToken_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
