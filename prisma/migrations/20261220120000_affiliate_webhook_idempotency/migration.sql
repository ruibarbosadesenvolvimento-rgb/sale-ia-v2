-- Nullable unique key preserves all existing affiliate publication records.
ALTER TABLE "AfiliadoPublicacao" ADD COLUMN "externalEventKey" TEXT;
CREATE UNIQUE INDEX "AfiliadoPublicacao_externalEventKey_key" ON "AfiliadoPublicacao"("externalEventKey");
