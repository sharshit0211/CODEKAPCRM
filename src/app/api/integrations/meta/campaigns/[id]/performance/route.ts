import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';
import { NextResponse } from 'next/server';
import { metaAdsIntegrationService } from '@/lib/services/ads/meta-ads.service';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(req, (u) => isSuperAdmin(u) || canAccessDepartment(u, 'MARKETING'), 'Forbidden: Marketing or Admin access required.');
  if (auth.response) return auth.response;
  try {
    const { id: campaignId } = await params;
    const metrics = await metaAdsIntegrationService.getCampaignPerformance(campaignId);
    return NextResponse.json(metrics);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
