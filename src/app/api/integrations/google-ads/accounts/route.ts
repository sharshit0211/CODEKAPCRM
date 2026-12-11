import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';
import { NextResponse } from 'next/server';
import { googleAdsIntegrationService } from '@/lib/services/ads/google-ads.service';

export async function GET(req: Request) {
  const auth = await requirePermission(req, (u) => isSuperAdmin(u) || canAccessDepartment(u, 'MARKETING'), 'Forbidden: Marketing or Admin access required.');
  if (auth.response) return auth.response;
  try {
    const accounts = await googleAdsIntegrationService.getAccessibleAccounts();
    return NextResponse.json(accounts);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
