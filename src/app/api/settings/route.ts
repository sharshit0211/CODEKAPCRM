import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { requireAuth } from '../../../lib/auth/server-auth';
import { isSuperAdmin, requirePermission } from '../../../lib/auth/rbac';

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    let settings = await prisma.aISetting.findUnique({ where: { id: 'default' } });
    if (!settings) {
      settings = await prisma.aISetting.create({
        data: {
          id: 'default',
          strategyProvider: 'OpenAI',
          researchProvider: 'Gemini',
          copyProvider: 'OpenAI',
          imageProvider: 'OpenAI',
          videoProvider: 'Gemini',
          validationProvider: 'Gemini',
          demoMode: false,
        },
      });
    }
    return NextResponse.json(settings);
  } catch (error: any) {
    console.error('[Settings GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load settings.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission(
    req,
    isSuperAdmin,
    'Forbidden: Only Super Admin can modify AI system settings.'
  );
  if (auth.response) return auth.response;

  try {
    const data = await req.json();

    const updated = await prisma.aISetting.upsert({
      where: { id: 'default' },
      update: {
        strategyProvider: data.strategyProvider,
        researchProvider: data.researchProvider,
        copyProvider: data.copyProvider,
        imageProvider: data.imageProvider,
        videoProvider: data.videoProvider,
        validationProvider: data.validationProvider,
        demoMode: data.demoMode,
      },
      create: {
        id: 'default',
        strategyProvider: data.strategyProvider || 'OpenAI',
        researchProvider: data.researchProvider || 'Gemini',
        copyProvider: data.copyProvider || 'OpenAI',
        imageProvider: data.imageProvider || 'OpenAI',
        videoProvider: data.videoProvider || 'Gemini',
        validationProvider: data.validationProvider || 'Gemini',
        demoMode: data.demoMode ?? false,
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: auth.user.uid,
        userName: auth.user.name,
        action: 'Updated AI Model Router Settings',
        status: 'SUCCESS',
        details: `Strategy: ${updated.strategyProvider}, Research: ${updated.researchProvider}, Copy: ${updated.copyProvider}`,
      },
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    console.error('[Settings POST Error]:', error);
    return NextResponse.json({ error: 'Failed to update settings.' }, { status: 500 });
  }
}
