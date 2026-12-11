import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { requireAuth } from '@/lib/auth/server-auth';
import {
  canAccessDepartment,
  forbiddenResponse,
  isDepartmentAdmin,
  isSuperAdmin,
} from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const sops = await prisma.sOP.findMany({
      orderBy: { code: 'asc' },
    });

    const visibleSops = isSuperAdmin(auth.user)
      ? sops
      : sops.filter((s) => canAccessDepartment(auth.user, s.department));

    return NextResponse.json(visibleSops);
  } catch (error: any) {
    console.error('[SOP GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load SOPs.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const body = await req.json();
    const {
      title,
      department = 'Development',
      service,
      purpose,
      instructions,
      checklistJson = '[]',
      requiredProof,
      expectedDurationHours = 10,
      responsibleRole = 'EMPLOYEE',
    } = body;

    const allowed =
      isSuperAdmin(auth.user) ||
      (isDepartmentAdmin(auth.user) && canAccessDepartment(auth.user, department));
    if (!allowed) {
      return forbiddenResponse('Forbidden: Only Super Admin or Department Admin can create SOPs for this department.');
    }

    if (!title || !purpose || !instructions) {
      return NextResponse.json({ error: 'Title, purpose, and instructions are required.' }, { status: 400 });
    }

    const count = await prisma.sOP.count();
    const code = `SOP-${department.substring(0, 3).toUpperCase()}-${String(count + 1).padStart(2, '0')}`;

    const newSop = await prisma.sOP.create({
      data: {
        code,
        title: title.trim(),
        department,
        service: service?.trim() || title.trim(),
        purpose: purpose.trim(),
        instructions: instructions.trim(),
        checklistJson: typeof checklistJson === 'string' ? checklistJson : JSON.stringify(checklistJson),
        requiredProof: requiredProof?.trim() || null,
        expectedDurationHours: Number(expectedDurationHours) || 0,
        responsibleRole,
        version: '1.0',
        active: true,
      },
    });

    return NextResponse.json(newSop);
  } catch (error: any) {
    console.error('[SOP POST Error]:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    await ensureSeedData();
    const body = await req.json();
    const {
      id,
      title,
      department,
      service,
      purpose,
      instructions,
      checklistJson,
      requiredProof,
      expectedDurationHours,
      responsibleRole,
      active,
    } = body;

    if (!id) {
      return NextResponse.json({ error: 'SOP id is required.' }, { status: 400 });
    }

    const updated = await prisma.sOP.update({
      where: { id },
      data: {
        ...(title ? { title: title.trim() } : {}),
        ...(department ? { department } : {}),
        ...(service ? { service: service.trim() } : {}),
        ...(purpose ? { purpose: purpose.trim() } : {}),
        ...(instructions ? { instructions: instructions.trim() } : {}),
        ...(checklistJson ? { checklistJson: typeof checklistJson === 'string' ? checklistJson : JSON.stringify(checklistJson) } : {}),
        ...(requiredProof !== undefined ? { requiredProof: requiredProof?.trim() || null } : {}),
        ...(expectedDurationHours !== undefined ? { expectedDurationHours: Number(expectedDurationHours) } : {}),
        ...(responsibleRole ? { responsibleRole } : {}),
        ...(active !== undefined ? { active: Boolean(active) } : {}),
      },
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    console.error('[SOP PATCH Error]:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    await ensureSeedData();
    const url = new URL(req.url);
    const id = url.searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'SOP id is required.' }, { status: 400 });
    }

    await prisma.sOP.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, message: 'SOP deleted successfully.' });
  } catch (error: any) {
    console.error('[SOP DELETE Error]:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
