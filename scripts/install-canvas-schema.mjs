import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";
const migration = await readFile(
  new URL("../migrations/canvas/001_assignments.sql", import.meta.url),
  "utf8",
);
const digest = createHash("sha256").update(migration).digest("hex");
const db = neon(process.env.DATABASE_URL);
const [state] = await db`SELECT to_regnamespace('quest_canvas') AS schema`;
if (state.schema) {
  const [version] =
    await db`SELECT digest FROM quest_canvas.migrations WHERE version=1`;
  if (version?.digest !== digest)
    throw new Error("Existing Canvas schema does not match this migration.");
} else {
  await db.transaction([
    ...migration.split("--> statement-breakpoint").map((s) => db(s.trim(), [])),
    db`CREATE TABLE quest_canvas.migrations(version integer PRIMARY KEY,digest text NOT NULL)`,
    db`INSERT INTO quest_canvas.migrations VALUES(1,${digest})`,
  ]);
}
console.log("Quest Academy Canvas schema verified.");
