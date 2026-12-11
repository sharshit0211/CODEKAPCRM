import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { canAccessDepartment, isSuperAdmin, requirePermission } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(
    req,
    (u) => isSuperAdmin(u) || canAccessDepartment(u, 'SALES') || canAccessDepartment(u, 'MANAGEMENT'),
    'Forbidden: Sales or Admin access required to update leads.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const { id } = await context.params;
    const body = await req.json();

    const updated = await prisma.lead.update({
      where: { id },
      data: {
        ...(body.contactName ? { contactName: body.contactName.trim() } : {}),
        ...(body.company ? { company: body.company.trim() } : {}),
        ...(body.phone ? { phone: body.phone.trim() } : {}),
        ...(body.email ? { email: body.email.trim() } : {}),
        ...(body.service ? { service: body.service.trim() } : {}),
        ...(body.source ? { source: body.source.trim() } : {}),
        ...(body.status ? { status: body.status } : {}),
        ...(body.estimatedValue !== undefined ? { estimatedValue: Number(body.estimatedValue) } : {}),
        ...(body.nextFollowUpDate !== undefined ? { nextFollowUpDate: body.nextFollowUpDate } : {}),
        ...(body.requirementNotes !== undefined ? { requirementNotes: body.requirementNotes } : {}),
      },
    });

    return NextResponse.json(updated);
  } catch (error: any) {
    console.error('[Lead PATCH Error]:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(
    req,
    (u) => isSuperAdmin(u) || canAccessDepartment(u, 'SALES') || canAccessDepartment(u, 'MANAGEMENT'),
    'Forbidden: Sales or Admin access required to delete leads.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const { id } = await context.params;

    await prisma.lead.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, message: 'Lead deleted successfully.' });
  } catch (error: any) {
    console.error('[Lead DELETE Error]:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
