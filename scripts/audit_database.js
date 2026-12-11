const path = require('path');
require('dotenv').config({ path: path.join(process.cwd(), '.env.local') });
require('dotenv').config({ path: path.join(process.cwd(), '.env') });

const { MongoClient } = require('mongodb');
const { readSqliteBackup } = require('./sqlite_reader');

const MODELS = [
  'User',
  'Department',
  'Employee',
  'Lead',
  'Client',
  'Project',
  'Milestone',
  'Task',
  'WorkLog',
  'SOP',
  'Quotation',
  'Invoice',
  'Vendor',
  'PurchaseOrder',
  'Expense',
  'MarketingContent',
  'Campaign',
  'Creative',
  'CampaignBrief',
  'CampaignProposal',
  'AgentRun',
  'AuditLog',
  'AISetting',
  'ConnectionStatus',
  'Invitation',
  'ScreenTimeLog',
  'SocialAccount',
  'SocialPost',
  'SocialPublishAttempt',
  'SocialActivityLog',
  'SocialClientConfig',
  'Conversation',
  'ConversationMember',
  'Message',
  'MessageRead',
  'CalendarEvent',
];

async function main() {
  const mongoUri = process.env.MONGODB_URI || process.env.DATABASE_URL;
  if (!mongoUri || !mongoUri.startsWith('mongodb')) {
    console.error('ERROR: MONGODB_URI (or MongoDB DATABASE_URL) is not configured.');
    process.exit(1);
  }

  // 1. Independently read SQLite backup (read-only)
  const sqlite = readSqliteBackup();
  if (!sqlite.available) {
    console.warn(`WARNING: ${sqlite.reason}`);
  } else {
    console.log(`Independent SQLite Backup: ${sqlite.dbPath} (read-only)\n`);
  }

  // 2. Connect directly to MongoDB Atlas
  const mongoClient = new MongoClient(mongoUri);
  await mongoClient.connect();
  const db = mongoClient.db();
  console.log(`Connected to MongoDB Atlas database: ${db.databaseName}\n`);

  console.log(
    'Collection'.padEnd(24) +
      'SQLite'.padEnd(9) +
      'Atlas'.padEnd(9) +
      'Missing'.padEnd(9) +
      'Extra'.padEnd(8) +
      'DupIDs'
  );
  console.log('-'.repeat(68));

  let totalSqlite = 0;
  let totalAtlas = 0;
  let totalMissing = 0;
  let totalExtra = 0;
  let totalDuplicates = 0;

  for (const model of MODELS) {
    const sqliteRows = sqlite.available ? sqlite.tables[model] || [] : [];
    const atlasDocs = await db.collection(model).find({}, { projection: { _id: 1 } }).toArray();

    const sqliteIds = sqliteRows.map((r) => String(r.id));
    const atlasIds = atlasDocs.map((d) => String(d._id));

    const sqliteIdSet = new Set(sqliteIds);
    const atlasIdSet = new Set(atlasIds);

    const dupCount =
      (sqliteIds.length - sqliteIdSet.size) + (atlasIds.length - atlasIdSet.size);
    const missing = sqliteIds.filter((id) => !atlasIdSet.has(id));
    const extra = atlasIds.filter((id) => !sqliteIdSet.has(id));

    totalSqlite += sqliteRows.length;
    totalAtlas += atlasDocs.length;
    totalMissing += missing.length;
    totalExtra += extra.length;
    totalDuplicates += dupCount;

    if (sqliteRows.length > 0 || atlasDocs.length > 0) {
      console.log(
        model.padEnd(24) +
          String(sqliteRows.length).padEnd(9) +
          String(atlasDocs.length).padEnd(9) +
          String(missing.length).padEnd(9) +
          String(extra.length).padEnd(8) +
          String(dupCount)
      );
    }
  }

  console.log('-'.repeat(68));
  console.log(
    'TOTAL'.padEnd(24) +
      String(totalSqlite).padEnd(9) +
      String(totalAtlas).padEnd(9) +
      String(totalMissing).padEnd(9) +
      String(totalExtra).padEnd(8) +
      String(totalDuplicates)
  );

  // Key business records preservation check on Atlas
  console.log('\nKey Business Records Check (MongoDB Atlas):');
  const atlasInv = await db.collection('Invoice').findOne({ invoiceNumber: 'INV0002' });
  console.log(
    atlasInv
      ? `✓ Atlas Invoice INV0002: ${atlasInv.clientName} (₹${atlasInv.totalAmount})`
      : '✗ Atlas Invoice INV0002 NOT FOUND'
  );

  const atlasPo = await db.collection('PurchaseOrder').findOne({ poNumber: 'CK-PO-2025-001' });
  console.log(
    atlasPo
      ? `✓ Atlas PO CK-PO-2025-001: ${atlasPo.vendorName} (₹${atlasPo.grandTotal})`
      : '✗ Atlas PO CK-PO-2025-001 NOT FOUND'
  );

  await mongoClient.close();
}

main().catch((err) => {
  console.error('Audit failed:', err);
  process.exit(1);
});
