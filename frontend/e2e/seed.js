import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

// Puts ready-made messages straight into the test backend's database (the API has no way to write an assistant reply).
// The address comes ONLY from DATABASE_URL in the environment, which scripts/test.sh sets to its own throw-away SQLite file.
// It is never read from backend/.env: that is the real database, and a test must not write there.
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

export function seedMessages(conversationId, rows) {
  const url = process.env.DATABASE_URL || "";
  if (!url.startsWith("sqlite:///")) throw new Error("seedMessages needs scripts/test.sh e2e (a throw-away SQLite database)");
  const sql = rows
    .map(({ role, content, at }) => {
      const when = `${at.toISOString().slice(0, 23).replace("T", " ")}000`; // the format SQLAlchemy stores in SQLite
      return `insert into messages (id, conversation_id, role, content, token_count, has_entity_definition, created_at) values (${q(randomUUID())}, ${q(conversationId)}, ${q(role)}, ${q(content)}, 10, 0, ${q(when)});`;
    })
    .join("\n");
  execFileSync("sqlite3", ["-bail", url.slice("sqlite:///".length)], { input: `.timeout 5000\nbegin;\n${sql}\ncommit;\n`, stdio: "pipe" });
}
