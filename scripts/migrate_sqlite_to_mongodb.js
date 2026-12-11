const path = require('path');
require('dotenv').config({ path: path.join(process.cwd(), '.env.local') });
require('dotenv').config({ path: path.join(process.cwd(), '.env') });

const { PrismaClient } = require('@prisma/client');
const { MongoClient } = require('mongodb');

const MODELS = [
  { model: 'User', accessor: 'user' },
  { model: 'Department', accessor: 'department' },
  { model: 'Employee', accessor: 'employee' },
  { model: 'Lead', accessor: 'lead' },
  { model: 'Client', accessor: 'client' },
  { model: 'Project', accessor: 'project' },
  { model: 'Milestone', accessor: 'milestone' },
  { model: 'Task', accessor: 'task' },
  { model: 'WorkLog', accessor: 'workLog' },
  { model: 'SOP', accessor: 'sOP' },
  { model: 'Quotation', accessor: 'quotation' },
  { model: 'Invoice', accessor: 'invoice' },
  { model: 'Vendor', accessor: 'vendor' },
  { model: 'PurchaseOrder', accessor: 'purchaseOrder' },
  { model: 'Expense', accessor: 'expense' },
  { model: 'MarketingContent', accessor: 'marketingContent' },
  { model: 'Campaign', accessor: 'campaign' },
  { model: 'Creative', accessor: 'creative' },
  { model: 'CampaignBrief', accessor: 'campaignBrief' },
  { model: 'CampaignProposal', accessor: 'campaignProposal' },
  { model: 'AgentRun', accessor: 'agentRun' },
  { model: 'AuditLog', accessor: 'auditLog' },
  { model: 'AISetting', accessor: 'aISetting' },
  { model: 'ConnectionStatus', accessor: 'connectionStatus' },
  { model: 'Invitation', accessor: 'invitation' },
  { model: 'ScreenTimeLog', accessor: 'screenTimeLog' },
  { model: 'SocialAccount', accessor: 'socialAccount' },
  { model: 'SocialPost', accessor: 'socialPost' },
  { model: 'SocialPublishAttempt', accessor: 'socialPublishAttempt' },
  { model: 'SocialActivityLog', accessor: 'socialActivityLog' },
  { model: 'SocialClientConfig', accessor: 'socialClientConfig' },
  { model: 'Conversation', accessor: 'conversation' },
  { model: 'ConversationMember', accessor: 'conversationMember' },
  { model: 'Message', accessor: 'message' },
  { model: 'MessageRead', accessor: 'messageRead' },
  { model: 'CalendarEvent', accessor: 'calendarEvent' },
];

async function main() {
  const apply = process.argv.includes('--apply');
  const mongoUri = process.env.MONGODB_URI;

  if (!mongoUri) {
    console.error('ERROR: MONGODB_URI is not defined in .env.local or .env');
    process.exit(1);
  }

  console.log(apply ? '=== RUNNING LIVE MIGRATION (--apply) ===' : '=== RUNNING MIGRATION DRY-RUN ===');

  const prisma = new PrismaClient();
  const mongoClient = new MongoClient(mongoUri);
  await mongoClient.connect();
  const db = mongoClient.db();
  console.log(`Connected to MongoDB Atlas DB: ${db.databaseName}\n`);

  let totalRead = 0;
  let totalUpserted = 0;

  for (const { model, accessor } of MODELS) {
    const rows = await prisma[accessor].findMany();
    totalRead += rows.length;

    if (rows.length === 0) continue;

    console.log(`[${model}] Found ${rows.length} record(s) in SQLite.`);

    if (apply) {
      const col = db.collection(model);
      const ops = rows.map((row) => {
        const { id, ...rest } = row;
        return {
          replaceOne: {
            filter: { _id: id },
            replacement: { _id: id, ...rest },
            upsert: true,
          },
        };
      });

      const res = await col.bulkWrite(ops, { ordered: false });
      const count = (res.upsertedCount || 0) + (res.modifiedCount || 0) + (res.matchedCount || 0);
      totalUpserted += count;
      console.log(`  -> Synced ${rows.length} document(s) to Atlas collection "${model}".`);
    }
  }

  console.log(`\nSummary: ${totalRead} total SQLite records scanned.`);
  if (apply) {
    console.log(`Migration complete! ${totalUpserted} documents synced to MongoDB Atlas.`);
  } else {
    console.log('Dry-run complete. Re-run with "-- --apply" to write to MongoDB Atlas.');
  }

  await prisma.$disconnect();
  await mongoClient.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
