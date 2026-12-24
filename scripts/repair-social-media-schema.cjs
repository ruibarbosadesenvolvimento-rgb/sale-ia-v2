/**
 * Aplica SOMENTE as seis migrations do Social Media Factory neste SQLite.
 * Não executa as outras migrations pendentes nem altera tabelas de outros módulos.
 * Requer backup prévio do banco.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { PrismaClient } = require("@prisma/client");

const migrations = [
  "20261019170000_social_media_factory_ia",
  "20261019193000_social_media_oauth_credentials",
  "20261019200000_social_media_platform_metadata",
  "20261019210000_social_media_automation_runs",
  "20261220110000_social_auto_post_engine",
  "20261223120000_social_brand_profiles",
];

function splitSqlStatements(sql) {
  // Remove comentários de linha inteiros antes de dividir: comentários podem conter ";"
  // e não devem ser enviados ao SQLite como se fossem instruções SQL.
  return sql
    .replace(/^\s*--.*$/gm, "")
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

async function main() {
  const prisma = new PrismaClient();
  const migrationDir = path.join(__dirname, "..", "prisma", "migrations");

  try {
    const existing = await prisma.$queryRawUnsafe(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('SocialWorkspace','SocialAccount','SocialPost','SocialBrand','SocialProduct','SocialPostJob')"
    );
    if (existing.length) {
      throw new Error(
        "Parte do esquema Social já existe. Execução interrompida para evitar alterações duplicadas: " +
        existing.map((x) => x.name).join(", ")
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "checksum" TEXT NOT NULL,
          "finished_at" DATETIME,
          "migration_name" TEXT,
          "logs" TEXT,
          "rolled_back_at" DATETIME,
          "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "applied_steps_count" INTEGER NOT NULL DEFAULT 0
        )
      `);

      for (const name of migrations) {
        const file = path.join(migrationDir, name, "migration.sql");
        const sql = fs.readFileSync(file, "utf8");
        const statements = splitSqlStatements(sql);

        for (let index = 0; index < statements.length; index += 1) {
          try {
            await tx.$executeRawUnsafe(statements[index]);
          } catch (error) {
            throw new Error(
              `Falha na migration ${name}, instrução ${index + 1}/${statements.length}: ${error.message}`
            );
          }
        }

        const checksum = crypto.createHash("sha256").update(sql).digest("hex");
        await tx.$executeRawUnsafe(
          'INSERT INTO "_prisma_migrations" ("id","checksum","finished_at","migration_name","started_at","applied_steps_count") VALUES (?,?,?,?,CURRENT_TIMESTAMP,?)',
          crypto.randomUUID(),
          checksum,
          new Date(),
          name,
          statements.length
        );
        console.log("Aplicada:", name);
      }
    });

    const tables = await prisma.$queryRawUnsafe(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'Social%' ORDER BY name"
    );
    console.log("\nTabelas Social criadas:");
    for (const row of tables) console.log(" -", row.name);
    console.log("\nCorreção do esquema Social concluída.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("\nFalha na correção:", error.message);
  process.exitCode = 1;
});
