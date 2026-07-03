import { Effect } from "effect"
import type { DatabaseMigration } from "../migration"

export default {
  id: "20260621000001_history_fts",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE IF NOT EXISTS \`history_fts\` (
          \`part_id\` text PRIMARY KEY NOT NULL,
          \`session_id\` text NOT NULL,
          \`message_id\` text NOT NULL,
          \`project_id\` text NOT NULL,
          \`kind\` text NOT NULL,
          \`tool_name\` text,
          \`body\` text NOT NULL,
          \`time_created\` integer NOT NULL
        )
      `)
      yield* tx.run("CREATE INDEX IF NOT EXISTS \`history_fts_session_idx\` ON \`history_fts\` (\`session_id\`, \`time_created\`)")
      yield* tx.run("CREATE INDEX IF NOT EXISTS \`history_fts_project_idx\` ON \`history_fts\` (\`project_id\`, \`time_created\`)")
      yield* tx.run("CREATE INDEX IF NOT EXISTS \`history_fts_message_idx\` ON \`history_fts\` (\`message_id\`)")
      // history_fts has text PK (part_id), not integer PK, so SQLite uses implicit rowid
      yield* tx.run(`
        CREATE VIRTUAL TABLE IF NOT EXISTS \`history_fts_idx\` USING fts5(
          body,
          content='history_fts',
          content_rowid='rowid',
          tokenize='unicode61 remove_diacritics 1'
        )
      `)
      yield* tx.run("DROP TRIGGER IF EXISTS \`history_fts_ai\`")
      yield* tx.run("DROP TRIGGER IF EXISTS \`history_fts_ad\`")
      yield* tx.run("DROP TRIGGER IF EXISTS \`history_fts_au\`")
      yield* tx.run(`
        CREATE TRIGGER \`history_fts_ai\` AFTER INSERT ON \`history_fts\` BEGIN
          INSERT INTO \`history_fts_idx\`(rowid, body) VALUES (NEW.rowid, NEW.body);
        END
      `)
      yield* tx.run(`
        CREATE TRIGGER \`history_fts_ad\` AFTER DELETE ON \`history_fts\` BEGIN
          INSERT INTO \`history_fts_idx\`(\`history_fts_idx\`, rowid, body) VALUES('delete', OLD.rowid, OLD.body);
        END
      `)
      yield* tx.run(`
        CREATE TRIGGER \`history_fts_au\` AFTER UPDATE ON \`history_fts\` BEGIN
          INSERT INTO \`history_fts_idx\`(\`history_fts_idx\`, rowid, body) VALUES('delete', OLD.rowid, OLD.body);
          INSERT INTO \`history_fts_idx\`(rowid, body) VALUES (NEW.rowid, NEW.body);
        END
      `)
    })
  },
} satisfies DatabaseMigration.Migration
