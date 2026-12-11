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
  const prisma = new PrismaClient();
  const mongoUri = process.env.MONGODB_URI;

  let mongoClient = null;
  let mongoDb = null;

  if (mongoUri) {
    try {
      mongoClient = new MongoClient(mongoUri);
      await mongoClient.connect();
      mongoDb = mongoClient.db();
      console.log(`Connected to MongoDB Atlas database: ${mongoDb.databaseName}\n`);
    } catch (err) {
      console.warn(`Could not connect to MongoDB Atlas: ${err.message}\n`);
    }
  } else {
    console.log('MONGODB_URI is not set. Auditing Prisma datasource only.\n');
  }

  console.log('Model'.padEnd(24) + 'Prisma'.padEnd(10) + (mongoDb ? 'MongoDB Atlas' : ''));
  console.log('-'.repeat(48));

  let totalPrisma = 0;
  let totalMongo = 0;

  for (const { model, accessor } of MODELS) {
    let pCount = 0;
    try {
      pCount = await prisma[accessor].count();
    } catch (err) {
      pCount = -1;
    }
    totalPrisma += Math.max(0, pCount);

    let mCountStr = '';
    if (mongoDb) {
      try {
        const mCount = await mongoDb.collection(model).countDocuments();
        totalMongo += mCount;
        mCountStr = String(mCount);
      } catch {
        mCountStr = 'err';
      }
    }

    if (pCount > 0 || (mongoDb && mCountStr !== '0')) {
      console.log(model.padEnd(24) + String(pCount).padEnd(10) + mCountStr);
    }
  }

  console.log('-'.repeat(48));
  console.log('TOTAL'.padEnd(24) + String(totalPrisma).padEnd(10) + (mongoDb ? String(totalMongo) : ''));

  // Key record checks
  console.log('\nKey Records Check:');
  try {
    const inv = await prisma.invoice.findFirst({ where: { invoiceNumber: 'INV0002' } });
    console.log(inv ? `✓ Prisma Invoice INV0002: ${inv.clientName} (₹${inv.totalAmount})` : '✗ Prisma Invoice INV0002 not found');
  } catch (e) {
    console.log('✗ Prisma Invoice check failed:', e.message);
  }

  try {
    const po = await prisma.purchaseOrder.findFirst({ where: { poNumber: 'CK-PO-2025-001' } });
    console.log(po ? `✓ Prisma PO CK-PO-2025-001: ${po.vendorName} (₹${po.grandTotal})` : '✗ Prisma PO CK-PO-2025-001 not found');
  } catch (e) {
    console.log('✗ Prisma PO check failed:', e.message);
  }

  if (mongoDb) {
    const mInv = await mongoDb.collection('Invoice').findOne({ invoiceNumber: 'INV0002' });
    console.log(mInv ? `✓ Atlas Invoice INV0002: ${mInv.clientName} (₹${mInv.totalAmount})` : '• Atlas Invoice INV0002 not yet migrated');
    const mPo = await mongoDb.collection('PurchaseOrder').findOne({ poNumber: 'CK-PO-2025-001' });
    console.log(mPo ? `✓ Atlas PO CK-PO-2025-001: ${mPo.vendorName} (₹${mPo.grandTotal})` : '• Atlas PO CK-PO-2025-001 not yet migrated');
  }

  await prisma.$disconnect();
  if (mongoClient) await mongoClient.close();
}

main().catch((err) => {
  console.error('Audit failed:', err);
  process.exit(1);
});
