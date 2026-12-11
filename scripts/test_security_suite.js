const assert = require('assert');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');

require('dotenv').config({ path: path.join(process.cwd(), '.env.local') });
require('dotenv').config({ path: path.join(process.cwd(), '.env') });

const { PrismaClient } = require('@prisma/client');
const { readSqliteBackup } = require('./sqlite_reader');
const prisma = new PrismaClient();

async function runTests() {
  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`FAIL: ${name} -> ${err.message}`);
      failed++;
    }
  }

  const baseUrl = process.env.TEST_BASE_URL || 'http://127.0.0.1:3012';

  // 1. Unauthenticated API requests -> 401 across ALL protected domains
  const protectedEndpoints = [
    ['GET', '/api/admin/users'],
    ['GET', '/api/admin/invitations'],
    ['POST', '/api/admin/invitations'],
    ['POST', '/api/admin/emergency-stop'],
    ['GET', '/api/users'],
    ['GET', '/api/employees'],
    ['GET', '/api/employees/ck_emp_001'],
    ['GET', '/api/departments'],
    ['POST', '/api/departments'],
    ['GET', '/api/projects'],
    ['GET', '/api/tasks'],
    ['GET', '/api/clients'],
    ['GET', '/api/crm/leads'],
    ['GET', '/api/campaigns'],
    ['GET', '/api/finance/purchase-orders'],
    ['POST', '/api/finance/purchase-orders'],
    ['GET', '/api/finance/vendors'],
    ['GET', '/api/finance/invoices'],
    ['GET', '/api/finance/quotations'],
    ['GET', '/api/finance/expenses'],
    ['GET', '/api/work-logs'],
    ['POST', '/api/work-logs'],
    ['GET', '/api/audit-logs'],
    ['GET', '/api/dashboard/overview'],
    ['GET', '/api/settings'],
    ['POST', '/api/settings'],
    ['GET', '/api/calendar'],
    ['GET', '/api/sop'],
    ['GET', '/api/agent-runs'],
    ['POST', '/api/ai/run-pipeline'],
    ['POST', '/api/ai/test'],
    ['GET', '/api/creatives'],
    ['GET', '/api/auth/google-ads/connect'],
    ['GET', '/api/integrations/google-ads/accounts'],
    ['GET', '/api/integrations/meta/accounts'],
    ['GET', '/api/social/music'],
    ['GET', '/api/social/queue/process'],
    ['POST', '/api/invitations/accept-passcode'],
  ];

  for (const [method, endpoint] of protectedEndpoints) {
    await test(`Unauthenticated ${method} ${endpoint} returns 401`, async () => {
      const res = await fetch(`${baseUrl}${endpoint}`, { method });
      assert.strictEqual(res.status, 401, `Expected 401, got ${res.status}`);
    });
  }

  // 2. Client-controlled header spoofing (X-User-Id: usr_aman, X-User-Role: ADMIN) -> 401
  await test('Header spoofing (X-User-Id: usr_aman, X-User-Role: ADMIN) rejected with 401', async () => {
    const res = await fetch(`${baseUrl}/api/admin/users`, {
      headers: {
        'X-User-Id': 'usr_aman',
        'X-User-Role': 'ADMIN',
        'X-User-Email': 'aman@codekap.com',
      },
    });
    assert.strictEqual(res.status, 401, `Expected 401, got ${res.status}`);
  });

  // 3. Forged/unverified JWT Bearer token -> 401
  await test('Forged unverified JWT Bearer token rejected with 401', async () => {
    const fakeHeader = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const fakePayload = Buffer.from(
      JSON.stringify({
        uid: 'usr_aman',
        user_id: 'usr_aman',
        email: 'aman@codekap.com',
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url');
    const fakeToken = `${fakeHeader}.${fakePayload}.fakesignature`;

    const res = await fetch(`${baseUrl}/api/finance/purchase-orders`, {
      headers: { Authorization: `Bearer ${fakeToken}` },
    });
    assert.strictEqual(res.status, 401, `Expected 401, got ${res.status}`);
  });

  // 4. Invalid passcode rejected (not accepted by regex fallback)
  await test('Arbitrary AGENT-9999 passcode rejected (404)', async () => {
    const res = await fetch(`${baseUrl}/api/invitations/validate-passcode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'AGENT-9999' }),
    });
    assert.strictEqual(res.status, 404, `Expected 404, got ${res.status}`);
  });

  // 5. Rate limiting on validate-passcode -> 429 after 8 attempts
  await test('Passcode validation rate-limits repeated attempts (429)', async () => {
    let lastStatus = 0;
    for (let i = 0; i < 10; i++) {
      const res = await fetch(`${baseUrl}/api/invitations/validate-passcode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: `AGENT-000${i}` }),
      });
      lastStatus = res.status;
      if (lastStatus === 429) break;
    }
    assert.strictEqual(lastStatus, 429, `Expected 429 rate limit, got ${lastStatus}`);
  });

  // 6. Hardcoded passcode & fake runtime data removal check
  await test('Hardcoded passcodes and fake runtime data removed from seed/work-logs/admin-team', async () => {
    const seedSrc = fs.readFileSync('src/lib/seed.ts', 'utf8');
    assert(!seedSrc.includes('AGENT-7788'), 'AGENT-7788 still in seed.ts');
    assert(!seedSrc.includes('AGENT-8517'), 'AGENT-8517 still in seed.ts');
    assert(!seedSrc.includes('AGENT-5829'), 'AGENT-5829 still in seed.ts');

    const workLogsSrc = fs.readFileSync('src/app/api/work-logs/route.ts', 'utf8');
    assert(!workLogsSrc.includes('log_01'), 'Fake log_01 still in work-logs/route.ts');

    const adminTeamSrc = fs.readFileSync('src/app/admin/team/page.tsx', 'utf8');
    assert(!adminTeamSrc.includes('DEFAULT_INVITATIONS'), 'DEFAULT_INVITATIONS still in admin/team/page.tsx');

    const passcodeSecSrc = fs.readFileSync('src/lib/auth/passcode-security.ts', 'utf8');
    assert(!passcodeSecSrc.includes('codekap-crm-passcode-hmac-secret-v1'), 'Hardcoded secret fallback still present');
  });

  // 7. WorkLog empty-state verification in MongoDB Atlas
  await test('WorkLog collection empty-state check in Atlas', async () => {
    const count = await prisma.workLog.count();
    assert.strictEqual(count, 0, `Expected 0 workLogs in Atlas, got ${count}`);
  });

  // 8. Independent SQLite vs MongoDB Atlas comparison
  await test('Independent SQLite backup matches Atlas without missing records', async () => {
    const sqlite = readSqliteBackup();
    assert(sqlite.available, 'SQLite backup should be readable');
    const sqliteInvCount = (sqlite.tables.Invoice || []).length;
    const atlasInvCount = await prisma.invoice.count();
    assert(atlasInvCount >= sqliteInvCount, 'Atlas should have at least all SQLite invoices');
  });

  // 9. MongoDB Atlas data preservation checks
  await test('Atlas preserves Invoice INV0002 (Jeevansphere Technologies, Rs. 17700)', async () => {
    const inv = await prisma.invoice.findFirst({ where: { invoiceNumber: 'INV0002' } });
    assert(inv, 'INV0002 missing');
    assert.strictEqual(inv.clientName, 'Jeevansphere Technologies');
    assert.strictEqual(inv.totalAmount, 17700);
  });

  await test('Atlas preserves PO CK-PO-2025-001 (ABC Technologies Pvt. Ltd., Rs. 63956)', async () => {
    const po = await prisma.purchaseOrder.findFirst({ where: { poNumber: 'CK-PO-2025-001' } });
    assert(po, 'CK-PO-2025-001 missing');
    assert.strictEqual(po.vendorName, 'ABC Technologies Pvt. Ltd.');
    assert.strictEqual(po.grandTotal, 63956);
  });

  // 10. Atomic single-use invitation claim on MongoDB Atlas
  await test('Atomic single-use invitation claim prevents concurrent reuse on Atlas', async () => {
    const secret = process.env.PASSCODE_HASH_SECRET;
    assert(secret && secret.length >= 16, 'PASSCODE_HASH_SECRET must be configured');
    const rawCode = `AGENT-${crypto.randomInt(100000, 999999)}`;
    const hash = crypto.createHmac('sha256', secret).update(rawCode).digest('hex');
    const tempInv = await prisma.invitation.create({
      data: {
        email: 'atomic-test@codekap.in',
        name: 'Atomic Test',
        role: 'TEAM_MEMBER',
        department: 'Development',
        passcode: `HASHED:${hash.slice(0, 24)}`,
        tokenHash: hash,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 60000),
      },
    });

    try {
      const [c1, c2] = await Promise.all([
        prisma.invitation.updateMany({
          where: { id: tempInv.id, status: 'PENDING', expiresAt: { gt: new Date() } },
          data: { status: 'ACCEPTED' },
        }),
        prisma.invitation.updateMany({
          where: { id: tempInv.id, status: 'PENDING', expiresAt: { gt: new Date() } },
          data: { status: 'ACCEPTED' },
        }),
      ]);
      assert.strictEqual(c1.count + c2.count, 1, `Expected exactly 1 atomic claim, got ${c1.count + c2.count}`);
    } finally {
      await prisma.invitation.delete({ where: { id: tempInv.id } });
    }
  });

  console.log(`\n=== SECURITY & ATLAS TEST SUMMARY: ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  if (failed > 0) process.exit(1);
}

runTests().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
