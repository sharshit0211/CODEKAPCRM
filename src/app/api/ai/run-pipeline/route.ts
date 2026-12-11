import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';
import { NextResponse } from 'next/server';
import { orchestrator } from '../../../../lib/ai/orchestrator';

export async function POST(req: Request) {
  const auth = await requirePermission(req, (u) => isSuperAdmin(u) || canAccessDepartment(u, 'MARKETING'), 'Forbidden: Marketing or Admin access required.');
  if (auth.response) return auth.response;
  try {
    const { campaignId } = await req.json();

    if (!campaignId) {
      return NextResponse.json({ error: 'campaignId is required' }, { status: 400 });
    }

    const proposal = await orchestrator.executeFullPipelineAndSave(campaignId);
    return NextResponse.json(proposal);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
