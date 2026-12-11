import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';
import { NextResponse } from 'next/server';
import { videoGenerationService } from '@/lib/services/media/video-generation.service';

export async function POST(req: Request) {
  const auth = await requirePermission(req, (u) => isSuperAdmin(u) || canAccessDepartment(u, 'MARKETING'), 'Forbidden: Marketing or Admin access required.');
  if (auth.response) return auth.response;
  try {
    const body = await req.json();
    const { campaignId, prompt, aspectRatio, durationSeconds, provider } = body;

    if (!campaignId || !prompt) {
      return NextResponse.json({ error: 'campaignId and prompt are required' }, { status: 400 });
    }

    const result = await videoGenerationService.createVideoGeneration({
      campaignId,
      prompt,
      aspectRatio: aspectRatio || '9:16',
      durationSeconds: durationSeconds || 15,
      provider: provider || 'openai',
    });

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
