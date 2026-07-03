import { Effect } from "effect"
import type { DatabaseMigration } from "../migration"

export default {
  id: "20260621000000_memory_fts",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE IF NOT EXISTS \`memory_fts\` (
          \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
          \`path\` text NOT NULL UNIQUE,
          \`scope\` text NOT NULL,
          \`scope_id\` text DEFAULT '' NOT NULL,
          \`type\` text NOT NULL,
          \`body\` text NOT NULL,
          \`fingerprint\` text NOT NULL,
          \`last_indexed_at\` integer NOT NULL
        )
      `)
      yield* tx.run("CREATE INDEX IF NOT EXISTS \`memory_fts_scope_idx\` ON \`memory_fts\` (\`scope\`, \`scope_id\`)")
      yield* tx.run("CREATE INDEX IF NOT EXISTS \`memory_fts_type_idx\` ON \`memory_fts\` (\`type\`)")
      yield* tx.run(`
        CREATE VIRTUAL TABLE IF NOT EXISTS \`memory_fts_idx\` USING fts5(
          body,
          content='memory_fts',
          content_rowid='id',
          tokenize='unicode61 remove_diacritics 1'
        )
      `)
      yield* tx.run("DROP TRIGGER IF EXISTS \`memory_fts_ai\`")
      yield* tx.run("DROP TRIGGER IF EXISTS \`memory_fts_ad\`")
      yield* tx.run("DROP TRIGGER IF EXISTS \`memory_fts_au\`")
      yield* tx.run(`
        CREATE TRIGGER \`memory_fts_ai\` AFTER INSERT ON \`memory_fts\` BEGIN
          INSERT INTO \`memory_fts_idx\`(rowid, body) VALUES (NEW.id, NEW.body);
        END
      `)
      yield* tx.run(`
        CREATE TRIGGER \`memory_fts_ad\` AFTER DELETE ON \`memory_fts\` BEGIN
          INSERT INTO \`memory_fts_idx\`(\`memory_fts_idx\`, rowid, body) VALUES('delete', OLD.id, OLD.body);
        END
      `)
      yield* tx.run(`
        CREATE TRIGGER \`memory_fts_au\` AFTER UPDATE ON \`memory_fts\` BEGIN
          INSERT INTO \`memory_fts_idx\`(\`memory_fts_idx\`, rowid, body) VALUES('delete', OLD.id, OLD.body);
          INSERT INTO \`memory_fts_idx\`(rowid, body) VALUES (NEW.id, NEW.body);
        END
      `)
    })
  },
} satisfies DatabaseMigration.Migration
