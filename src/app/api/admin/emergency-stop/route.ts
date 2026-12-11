import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { isSuperAdmin, requirePermission } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  const auth = await requirePermission(
    req,
    isSuperAdmin,
    'Forbidden: Only Super Admin (ADMIN) can trigger global emergency stop.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const body = await req.json().catch(() => ({}));
    const { confirmationReason } = body;

    // Pause all ACTIVE campaigns
    const updatedCount = await prisma.campaign.updateMany({
      where: { status: 'ACTIVE' },
      data: { status: 'PAUSED' },
    });

    // Record Audit Log
    await prisma.auditLog.create({
      data: {
        userId: auth.user.uid,
        userName: auth.user.name,
        action: 'TRIGGERED GLOBAL EMERGENCY STOP',
        status: 'WARNING',
        details: `ADMIN Emergency Stop triggered! Paused ${updatedCount.count} active campaigns. Reason: ${confirmationReason || 'Administrative emergency halt.'}`,
      },
    });

    return NextResponse.json({
      success: true,
      message: `GLOBAL EMERGENCY STOP EXECUTED. Paused ${updatedCount.count} active campaigns.`,
      pausedCampaignsCount: updatedCount.count,
    });
  } catch (error: any) {
    console.error('[Emergency Stop Error]:', error);
    return NextResponse.json({ error: 'Failed to execute emergency stop.' }, { status: 500 });
  }
}
