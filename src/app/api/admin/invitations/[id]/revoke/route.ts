import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import {
  canAccessDepartment,
  forbiddenResponse,
  isDepartmentAdmin,
  isSuperAdmin,
  requirePermission,
} from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(
    req,
    (u) => isSuperAdmin(u) || isDepartmentAdmin(u),
    'Forbidden: Admin or Department Admin access required.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const { id: targetId } = await params;

    if (!targetId) {
      return NextResponse.json({ error: 'Target ID is required.' }, { status: 400 });
    }

    const invitation = await prisma.invitation.findFirst({
      where: {
        OR: [{ id: targetId }, { email: targetId.toLowerCase().trim() }],
      },
    });

    if (!invitation) {
      return NextResponse.json({ error: 'Invitation not found.' }, { status: 404 });
    }

    if (!isSuperAdmin(auth.user) && !canAccessDepartment(auth.user, invitation.department)) {
      return forbiddenResponse('Forbidden: Cannot revoke invitations for another department.');
    }

    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { status: 'REVOKED' },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: auth.user.uid,
          userName: auth.user.name,
          action: `Revoked Invitation for ${invitation.email}`,
          apiOperation: `POST /api/admin/invitations/${targetId}/revoke`,
          status: 'SUCCESS',
          details: `Revoked invitation ID ${invitation.id} for ${invitation.email}.`,
        },
      })
      .catch(() => null);

    return NextResponse.json({
      success: true,
      message: `Invitation for ${invitation.email} has been revoked.`,
    });
  } catch (error: any) {
    console.error('[Revoke Invitation Error]:', error);
    return NextResponse.json(
      { error: 'Failed to revoke invitation.' },
      { status: 500 }
    );
  }
}
