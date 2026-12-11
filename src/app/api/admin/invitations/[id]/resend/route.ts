import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { sendInvitationEmail } from '@/lib/email/service';
import {
  canAccessDepartment,
  forbiddenResponse,
  isDepartmentAdmin,
  isSuperAdmin,
  requirePermission,
} from '@/lib/auth/rbac';
import {
  generateCryptographicPasscode,
  hashPasscode,
} from '@/lib/auth/passcode-security';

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
    const { id } = await params;

    const invitation = await prisma.invitation.findFirst({
      where: {
        OR: [{ id }, { email: id.toLowerCase().trim() }],
      },
    });

    if (!invitation) {
      return NextResponse.json({ error: 'Invitation not found.' }, { status: 404 });
    }

    if (!isSuperAdmin(auth.user) && !canAccessDepartment(auth.user, invitation.department)) {
      return forbiddenResponse('Forbidden: Cannot resend invitations for another department.');
    }

    if (invitation.status === 'ACCEPTED') {
      return NextResponse.json({ error: 'Invitation has already been accepted.' }, { status: 409 });
    }

    if (invitation.status === 'REVOKED') {
      return NextResponse.json({ error: 'Cannot resend a revoked invitation. Create a new invitation instead.' }, { status: 400 });
    }

    // Rotate passcode securely on resend
    const freshPasscode = generateCryptographicPasscode();
    const tokenHash = hashPasscode(freshPasscode);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await prisma.invitation.update({
      where: { id: invitation.id },
      data: {
        passcode: `HASHED:${tokenHash.slice(0, 24)}`,
        tokenHash,
        expiresAt,
      },
    });

    const host = req.headers.get('host') || 'localhost:3000';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const invitationUrl = `${protocol}://${host}/signup?email=${encodeURIComponent(invitation.email)}`;

    const emailRes = await sendInvitationEmail({
      toEmail: invitation.email,
      role: invitation.role,
      invitedByName: auth.user.name,
      passcode: freshPasscode,
      invitationUrl,
      message: invitation.message || undefined,
    });

    return NextResponse.json({
      success: true,
      delivered: emailRes.delivered,
      message: emailRes.delivered
        ? `Invitation email with rotated passcode resent to ${invitation.email}.`
        : `Invitation passcode rotated, but email delivery failed (${emailRes.info || 'SMTP error'}).`,
    });
  } catch (error: any) {
    console.error('[Invitation Resend Error]:', error);
    return NextResponse.json(
      { success: false, error: 'Server error occurred while resending invitation.' },
      { status: 500 }
    );
  }
}
