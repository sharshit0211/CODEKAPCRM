import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';
import { NextResponse } from 'next/server';
import { imageGenerationService } from '@/lib/services/media/image-generation.service';

export async function POST(req: Request) {
  const auth = await requirePermission(req, (u) => isSuperAdmin(u) || canAccessDepartment(u, 'MARKETING'), 'Forbidden: Marketing or Admin access required.');
  if (auth.response) return auth.response;
  try {
    const body = await req.json();
    const { campaignId, prompt, aspectRatio, provider, quality } = body;

    if (!campaignId || !prompt) {
      return NextResponse.json({ error: 'campaignId and prompt are required' }, { status: 400 });
    }

    const result = await imageGenerationService.generateAndSaveImage({
      campaignId,
      prompt,
      aspectRatio: aspectRatio || '4:5',
      provider: provider || 'openai',
      quality: quality || 'standard',
    });

    if (result.status === 'CREATIVE_BLOCKED') {
      return NextResponse.json(result, { status: 422 });
    }

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
