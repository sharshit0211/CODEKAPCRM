import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { ensureSeedData } from '../../../lib/seed';
import { isSuperAdmin, requirePermission } from '../../../lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await requirePermission(
    req,
    isSuperAdmin,
    'Forbidden: Only Super Admin can view system audit logs.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const auditLogs = await prisma.auditLog.findMany({
      orderBy: { timestamp: 'desc' },
      take: 100,
    });
    return NextResponse.json(auditLogs);
  } catch (error: any) {
    console.error('[AuditLogs GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load audit logs.' }, { status: 500 });
  }
}
