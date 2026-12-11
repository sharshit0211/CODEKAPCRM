const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

/**
 * Independently reads all tables and rows from prisma/dev.db in strict read-only mode
 * without using the MongoDB-configured Prisma Client.
 */
function readSqliteBackup(dbPath = path.join(process.cwd(), 'prisma', 'dev.db')) {
  if (!fs.existsSync(dbPath)) {
    return {
      available: false,
      reason: `Original SQLite backup not found at ${dbPath}. Independent verification cannot be completed.`,
      tables: {},
    };
  }

  const pyScript = `
import sqlite3, json, sys
db_path = sys.argv[1].replace('\\\\', '/')
conn = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)
conn.row_factory = sqlite3.Row
cur = conn.cursor()
cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma_%'")
tables = [r[0] for r in cur.fetchall()]
out = {}
for t in tables:
    cur.execute(f'SELECT * FROM "{t}"')
    rows = [dict(row) for row in cur.fetchall()]
    out[t] = rows
conn.close()
print(json.dumps(out, default=str))
`;

  try {
    const raw = execFileSync('python', ['-c', pyScript, dbPath], {
      maxBuffer: 50 * 1024 * 1024,
      encoding: 'utf8',
    });
    const tables = JSON.parse(raw);
    return { available: true, dbPath, tables };
  } catch (err) {
    return {
      available: false,
      reason: `Failed to read SQLite backup via Python sqlite3: ${err.message}`,
      tables: {},
    };
  }
}

module.exports = { readSqliteBackup };
