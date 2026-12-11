import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';
import { NextResponse } from 'next/server';
import { metaAdsIntegrationService } from '@/lib/services/ads/meta-ads.service';

export async function GET(req: Request) {
  const auth = await requirePermission(req, (u) => isSuperAdmin(u) || canAccessDepartment(u, 'MARKETING'), 'Forbidden: Marketing or Admin access required.');
  if (auth.response) return auth.response;
  try {
    const accounts = await metaAdsIntegrationService.getAccessibleAccounts();
    return NextResponse.json(accounts);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
