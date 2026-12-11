const path = require('path');
require('dotenv').config({ path: path.join(process.cwd(), '.env.local') });
require('dotenv').config({ path: path.join(process.cwd(), '.env') });

const { MongoClient } = require('mongodb');
const { readSqliteBackup } = require('./sqlite_reader');

const BOOLEAN_FIELDS = new Set([
  'active',
  'autoRoundOff',
  'demoMode',
  'openAiConnected',
  'geminiConnected',
  'googleAdsConnected',
  'isConnected',
  'isLocked',
  'autoHashtags',
  'isEdited',
  'isInterState',
  'showBankDetails',
]);

const DATE_FIELDS = new Set([
  'createdAt',
  'updatedAt',
  'completedAt',
  'startedAt',
  'timestamp',
  'expiresAt',
  'lastActiveAt',
  'firstLoginAt',
  'tokenExpiresAt',
  'lastSyncAt',
  'scheduledAt',
  'publishedAt',
  'lastEditedAt',
  'attemptedAt',
  'lastMessageAt',
  'joinedAt',
  'deletedAt',
  'readAt',
]);

function normalizeSqliteRowForMongo(row) {
  const { id, ...rest } = row;
  const doc = { _id: String(id) };
  for (const [k, v] of Object.entries(rest)) {
    if (v === null || v === undefined) {
      doc[k] = v;
    } else if (BOOLEAN_FIELDS.has(k)) {
      doc[k] = Boolean(v);
    } else if (DATE_FIELDS.has(k) && typeof v === 'string') {
      const parsed = new Date(v);
      doc[k] = isNaN(parsed.getTime()) ? v : parsed;
    } else {
      doc[k] = v;
    }
  }
  return doc;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;

  if (!mongoUri || !mongoUri.startsWith('mongodb')) {
    console.error('ERROR: MONGODB_URI is not configured in .env.local or .env');
    process.exit(1);
  }

  const sqlite = readSqliteBackup();
  if (!sqlite.available) {
    console.error(`ABORTED: ${sqlite.reason}`);
    process.exit(1);
  }

  console.log(apply ? '=== RUNNING SAFE INSERT-ONLY MIGRATION (--apply) ===' : '=== RUNNING INDEPENDENT MIGRATION DRY-RUN ===');
  console.log(`Source SQLite (read-only): ${sqlite.dbPath}`);

  const mongoClient = new MongoClient(mongoUri);
  await mongoClient.connect();
  const db = mongoClient.db();
  console.log(`Target MongoDB Atlas DB:   ${db.databaseName}\n`);

  let totalSource = 0;
  let totalMissing = 0;
  let totalInserted = 0;

  for (const [model, rows] of Object.entries(sqlite.tables)) {
    totalSource += rows.length;
    if (rows.length === 0) continue;

    const col = db.collection(model);
    const existingDocs = await col.find({}, { projection: { _id: 1 } }).toArray();
    const existingIds = new Set(existingDocs.map((d) => String(d._id)));

    const missingRows = rows.filter((r) => !existingIds.has(String(r.id)));
    totalMissing += missingRows.length;

    console.log(
      `[${model}] SQLite: ${rows.length} | Atlas: ${existingDocs.length} | Missing in Atlas: ${missingRows.length}`
    );

    if (apply && missingRows.length > 0) {
      // Safe insert-only: never overwrite or delete existing Atlas documents
      const ops = missingRows.map((row) => {
        const doc = normalizeSqliteRowForMongo(row);
        return {
          updateOne: {
            filter: { _id: doc._id },
            update: { $setOnInsert: doc },
            upsert: true,
          },
        };
      });

      const res = await col.bulkWrite(ops, { ordered: false });
      const inserted = res.upsertedCount || 0;
      totalInserted += inserted;
      console.log(`  -> Inserted ${inserted} missing document(s) into "${model}" (existing records untouched).`);
    }
  }

  console.log(`\nSummary: ${totalSource} SQLite records scanned, ${totalMissing} missing in Atlas.`);
  if (apply) {
    console.log(`Applied: ${totalInserted} missing documents inserted. Existing Atlas records preserved.`);
  } else {
    console.log('Dry-run complete (no writes performed). Pass "-- --apply" to insert missing records.');
  }

  await mongoClient.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
