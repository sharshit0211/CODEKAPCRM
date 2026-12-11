import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import {
  checkPasscodeRateLimit,
  getClientIp,
  hashPasscode,
  normalizePasscode,
} from '@/lib/auth/passcode-security';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ALLOWED_ROLES = new Set(['ADMIN', 'MANAGER', 'TEAM_MEMBER', 'DEVELOPER', 'VIEWER']);

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rate = checkPasscodeRateLimit(`accept:${ip}`);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many passcode attempts. Please try again in ${rate.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    await ensureSeedData();
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload' }, { status: 400 });
    }

    const { passcode, name, email, uid } = body;

    if (!passcode || !String(passcode).trim()) {
      return NextResponse.json({ error: 'Passcode is required to join the team.' }, { status: 400 });
    }

    const normalized = normalizePasscode(passcode);
    if (normalized.startsWith('HASHED:')) {
      return NextResponse.json({ error: 'Invalid invitation passcode.' }, { status: 400 });
    }

    const candidateHash = hashPasscode(normalized);

    const invite = await prisma.invitation.findFirst({
      where: {
        OR: [{ tokenHash: candidateHash }, { passcode: normalized }],
      },
    });

    if (!invite) {
      return NextResponse.json(
        { error: 'Invalid or expired invitation passcode. Please verify the code with your Super Admin.' },
        { status: 400 }
      );
    }

    if (invite.status === 'REVOKED') {
      return NextResponse.json({ error: 'This invitation has been revoked.' }, { status: 403 });
    }

    if (invite.status === 'ACCEPTED') {
      return NextResponse.json({ error: 'This invitation passcode has already been used.' }, { status: 409 });
    }

    const now = new Date();
    if (now > new Date(invite.expiresAt)) {
      return NextResponse.json({ error: 'This invitation passcode has expired.' }, { status: 410 });
    }

    const providedEmail = email ? String(email).toLowerCase().trim() : '';
    if (providedEmail && invite.email && providedEmail !== invite.email.toLowerCase().trim()) {
      return NextResponse.json(
        { error: 'Email address does not match the invitation.' },
        { status: 403 }
      );
    }

    // Atomically claim the single-use invitation
    const claimResult = await prisma.invitation.updateMany({
      where: {
        id: invite.id,
        status: 'PENDING',
        expiresAt: { gt: now },
      },
      data: {
        status: 'ACCEPTED',
      },
    });

    if (claimResult.count === 0) {
      return NextResponse.json(
        { error: 'This invitation passcode has already been used or expired.' },
        { status: 409 }
      );
    }

    const targetEmail = invite.email.toLowerCase().trim();
    const memberName = (name ? String(name).trim() : '') || invite.name || targetEmail.split('@')[0];
    const rawRole = (invite.role || 'TEAM_MEMBER').toUpperCase();
    const assignedRole = ALLOWED_ROLES.has(rawRole) ? rawRole : 'TEAM_MEMBER';
    const assignedDept = invite.department || 'Development';
    const userId = uid ? String(uid).trim() : `usr_${Date.now()}`;

    const title =
      assignedRole === 'ADMIN'
        ? 'Admin'
        : assignedRole === 'MANAGER'
          ? 'Department Manager'
          : assignedRole === 'DEVELOPER'
            ? 'Developer'
            : 'Team Member';

    const avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(targetEmail)}`;

    const dbUser = await prisma.user.upsert({
      where: { email: targetEmail },
      update: {
        name: memberName,
        role: assignedRole,
        department: assignedDept,
        title,
      },
      create: {
        id: userId,
        email: targetEmail,
        name: memberName,
        role: assignedRole,
        department: assignedDept,
        title,
        avatar,
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: dbUser.id,
          userName: dbUser.name,
          action: 'Team Member Joined via Invitation',
          apiOperation: 'POST /api/invitations/accept-passcode',
          status: 'SUCCESS',
          details: `Assigned Role: ${assignedRole}, Department: ${assignedDept}`,
        },
      })
      .catch(() => null);

    return NextResponse.json({
      success: true,
      user: {
        uid: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        role: dbUser.role,
        department: dbUser.department,
        title: dbUser.title,
        avatar: dbUser.avatar,
      },
      message: `Welcome to the team! Joined successfully with role: ${assignedRole}`,
    });
  } catch (error: any) {
    console.error('[Accept Passcode Error]:', error);
    return NextResponse.json(
      { error: 'Server error while accepting passcode.' },
      { status: 500 }
    );
  }
}
