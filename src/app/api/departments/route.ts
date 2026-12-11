import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { requireAuth } from '@/lib/auth/server-auth';
import { isSuperAdmin, requirePermission } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const departments = await prisma.department.findMany({
      orderBy: { createdAt: 'asc' },
    });

    return NextResponse.json(departments);
  } catch (error: any) {
    console.error('[Departments GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load departments.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission(
    req,
    isSuperAdmin,
    'Forbidden: Only Super Admin can create departments.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const body = await req.json();
    const { name, headName, description } = body;

    if (!name || !String(name).trim()) {
      return NextResponse.json({ error: 'Department name is required.' }, { status: 400 });
    }

    const dept = await prisma.department.create({
      data: {
        name: String(name).trim(),
        headName: headName ? String(headName).trim() : null,
        description: description ? String(description).trim() : null,
      },
    });

    return NextResponse.json(dept, { status: 201 });
  } catch (error: any) {
    console.error('[Departments POST Error]:', error);
    return NextResponse.json({ error: 'Failed to create department.' }, { status: 500 });
  }
}
