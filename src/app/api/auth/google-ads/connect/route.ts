import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';
import { NextResponse } from 'next/server';
import { googleAdsOAuthService } from '@/lib/google-ads/oauth';

export async function GET(req: Request) {
  const auth = await requirePermission(req, (u) => isSuperAdmin(u) || canAccessDepartment(u, 'MARKETING'), 'Forbidden: Marketing or Admin access required.');
  if (auth.response) return auth.response;
  const authUrl = googleAdsOAuthService.getAuthUrl();
  return NextResponse.redirect(authUrl);
}
