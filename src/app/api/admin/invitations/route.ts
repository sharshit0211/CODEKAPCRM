import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { UserRole } from '@/lib/types';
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

const ALLOWED_INVITE_ROLES = new Set(['ADMIN', 'MANAGER', 'TEAM_MEMBER', 'DEVELOPER', 'VIEWER']);

export async function GET(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => isSuperAdmin(u) || isDepartmentAdmin(u),
    'Forbidden: Admin or Department Admin access required.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();

    const allInvites = await prisma.invitation.findMany({
      orderBy: { createdAt: 'desc' },
    });

    const visibleInvites = isSuperAdmin(auth.user)
      ? allInvites
      : allInvites.filter((inv) => canAccessDepartment(auth.user, inv.department));

    return NextResponse.json(
      visibleInvites.map((inv) => ({
        id: inv.id,
        email: inv.email,
        name: inv.name,
        role: inv.role,
        department: inv.department || 'Development',
        passcodeMasked: 'AGENT-••••••',
        status: inv.status,
        message: inv.message || null,
        invitedBy: inv.invitedBy,
        invitedByName: inv.invitedByName,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString(),
      })),
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  } catch (error: any) {
    console.error('[Invitations GET Error]:', error);
    return NextResponse.json(
      { error: 'Failed to retrieve invitations.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => isSuperAdmin(u) || isDepartmentAdmin(u),
    'Forbidden: Only authorized admins can create invitations.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload' }, { status: 400 });
    }

    const { email, name, role = 'TEAM_MEMBER', message, department } = body;

    if (!email || !String(email).trim() || !String(email).includes('@')) {
      return NextResponse.json({ error: 'Valid email address is required.' }, { status: 400 });
    }

    const targetEmail = String(email).toLowerCase().trim();
    const targetRole = String(role || 'TEAM_MEMBER').toUpperCase().trim();
    const targetDept = String(department || auth.user.department || 'Development').trim();

    if (!ALLOWED_INVITE_ROLES.has(targetRole)) {
      return NextResponse.json({ error: 'Invalid role specified for invitation.' }, { status: 400 });
    }

    // Prevent privilege escalation and cross-department invites by Department Admins
    if (!isSuperAdmin(auth.user)) {
      if (targetRole === 'ADMIN') {
        return forbiddenResponse('Forbidden: Only Super Admin can invite ADMIN users.');
      }
      if (!canAccessDepartment(auth.user, targetDept)) {
        return forbiddenResponse('Forbidden: Department Admin can only invite members to their own department.');
      }
    }

    // Prevent duplicate active invitations for the same email + department
    const existingActive = await prisma.invitation.findFirst({
      where: {
        email: targetEmail,
        department: targetDept,
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
    });

    if (existingActive) {
      return NextResponse.json(
        {
          error: `An active pending invitation already exists for ${targetEmail} in ${targetDept}. Revoke or resend it instead.`,
        },
        { status: 409 }
      );
    }

    const plaintextPasscode = generateCryptographicPasscode();
    const tokenHash = hashPasscode(plaintextPasscode);
    const storedPasscodeSentinel = `HASHED:${tokenHash.slice(0, 24)}`;
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days expiration

    const created = await prisma.invitation.create({
      data: {
        email: targetEmail,
        name: name ? String(name).trim() : null,
        role: targetRole as UserRole,
        department: targetDept,
        passcode: storedPasscodeSentinel,
        tokenHash,
        invitedBy: auth.user.uid,
        invitedByName: auth.user.name,
        status: 'PENDING',
        message: message ? String(message).trim() : null,
        expiresAt,
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: auth.user.uid,
          userName: auth.user.name,
          action: `Invitation Created for ${targetEmail}`,
          apiOperation: 'POST /api/admin/invitations',
          status: 'SUCCESS',
          details: `Role: ${targetRole}, Department: ${targetDept}`,
        },
      })
      .catch(() => null);

    // Send plaintext passcode strictly via email (never returned in API response)
    const host = req.headers.get('host') || 'localhost:3000';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const invitationUrl = `${protocol}://${host}/signup?email=${encodeURIComponent(targetEmail)}`;

    let emailDelivered = false;
    let emailNotice = '';
    try {
      const emailRes = await sendInvitationEmail({
        toEmail: targetEmail,
        role: targetRole,
        invitedByName: auth.user.name,
        passcode: plaintextPasscode,
        invitationUrl,
        message: message ? String(message).trim() : undefined,
      });
      emailDelivered = emailRes.delivered;
      emailNotice = emailRes.info || '';
    } catch (emailErr: any) {
      emailNotice = emailErr?.message || 'Email delivery failed';
    }

    return NextResponse.json(
      {
        success: true,
        delivered: emailDelivered,
        invitation: {
          id: created.id,
          email: created.email,
          name: created.name,
          role: created.role,
          department: created.department,
          status: created.status,
          expiresAt: created.expiresAt.toISOString(),
          createdAt: created.createdAt.toISOString(),
        },
        message: emailDelivered
          ? `Invitation created and sent to ${targetEmail}.`
          : `Invitation created for ${targetEmail}, but email delivery failed (${emailNotice}).`,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[Invitations POST Error]:', error);
    return NextResponse.json(
      { error: 'Failed to create invitation.' },
      { status: 500 }
    );
  }
}
