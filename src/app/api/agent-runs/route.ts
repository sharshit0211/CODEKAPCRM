import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';

export async function GET(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => isSuperAdmin(u) || canAccessDepartment(u, 'MARKETING'),
    'Forbidden: Marketing or Admin access required to view agent runs.'
  );
  if (auth.response) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const campaignId = searchParams.get('campaignId');

    const agentRuns = await prisma.agentRun.findMany({
      where: campaignId ? { campaignId } : undefined,
      orderBy: { startedAt: 'asc' },
    });

    return NextResponse.json(agentRuns);
  } catch (error: any) {
    console.error('[AgentRuns GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load agent runs.' }, { status: 500 });
  }
}
