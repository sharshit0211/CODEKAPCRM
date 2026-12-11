import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { adminAuth } from '@/lib/firebase/admin';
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

    // 1. Require and verify Firebase ID Token (never trust request-body uid)
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Unauthorized: Verified Firebase ID token is required to accept an invitation.' },
        { status: 401 }
      );
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || !adminAuth) {
      return NextResponse.json(
        { error: adminAuth ? 'Unauthorized: Empty authentication token.' : 'Authentication service unavailable.' },
        { status: adminAuth ? 401 : 500 }
      );
    }

    let decodedUid: string;
    let decodedEmail: string;
    try {
      const decoded = await adminAuth.verifyIdToken(token, true);
      decodedUid = decoded.uid;
      decodedEmail = (decoded.email || '').toLowerCase().trim();
      if (!decodedUid || !decodedEmail) {
        return NextResponse.json(
          { error: 'Unauthorized: Token does not contain a verified email identity.' },
          { status: 401 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: 'Unauthorized: Invalid or expired authentication token.' },
        { status: 401 }
      );
    }

    await ensureSeedData();
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload' }, { status: 400 });
    }

    const { passcode, name } = body;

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
        { error: 'Invalid or expired invitation passcode.' },
        { status: 404 }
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

    // 2. Verify authenticated email matches invitation email
    if (!invite.email || decodedEmail !== invite.email.toLowerCase().trim()) {
      return NextResponse.json(
        { error: 'Forbidden: Authenticated email does not match the invitation email.' },
        { status: 403 }
      );
    }

    const memberName = (name ? String(name).trim() : '') || invite.name || decodedEmail.split('@')[0];
    const rawRole = (invite.role || 'TEAM_MEMBER').toUpperCase();
    const assignedRole = ALLOWED_ROLES.has(rawRole) ? rawRole : 'TEAM_MEMBER';
    const assignedDept = invite.department || 'Development';

    const title =
      assignedRole === 'ADMIN'
        ? 'Admin'
        : assignedRole === 'MANAGER'
          ? 'Department Manager'
          : assignedRole === 'DEVELOPER'
            ? 'Developer'
            : 'Team Member';

    const avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(decodedEmail)}`;

    // 3. Atomically activate user and mark invitation ACCEPTED (transaction with compensating fallback)
    let dbUser: any;
    try {
      dbUser = await prisma.$transaction(async (tx) => {
        const claim = await tx.invitation.updateMany({
          where: {
            id: invite.id,
            status: 'PENDING',
            expiresAt: { gt: now },
          },
          data: { status: 'ACCEPTED' },
        });

        if (claim.count === 0) {
          throw new Error('INVITE_ALREADY_CLAIMED');
        }

        return tx.user.upsert({
          where: { email: decodedEmail },
          update: {
            name: memberName,
            role: assignedRole,
            department: assignedDept,
            title,
          },
          create: {
            id: decodedUid,
            email: decodedEmail,
            name: memberName,
            role: assignedRole,
            department: assignedDept,
            title,
            avatar,
          },
        });
      });
    } catch (txErr: any) {
      if (txErr?.message === 'INVITE_ALREADY_CLAIMED') {
        return NextResponse.json(
          { error: 'This invitation passcode has already been used or expired.' },
          { status: 409 }
        );
      }

      // Compensating workflow if MongoDB transactions are unavailable (e.g. standalone instance)
      if (txErr?.code === 'P2031' || (txErr?.message || '').toLowerCase().includes('replica set')) {
        const claim = await prisma.invitation.updateMany({
          where: {
            id: invite.id,
            status: 'PENDING',
            expiresAt: { gt: now },
          },
          data: { status: 'ACCEPTED' },
        });

        if (claim.count === 0) {
          return NextResponse.json(
            { error: 'This invitation passcode has already been used or expired.' },
            { status: 409 }
          );
        }

        try {
          dbUser = await prisma.user.upsert({
            where: { email: decodedEmail },
            update: {
              name: memberName,
              role: assignedRole,
              department: assignedDept,
              title,
            },
            create: {
              id: decodedUid,
              email: decodedEmail,
              name: memberName,
              role: assignedRole,
              department: assignedDept,
              title,
              avatar,
            },
          });
        } catch (userErr) {
          // Roll back invitation status so it is not consumed when user activation fails
          await prisma.invitation
            .update({
              where: { id: invite.id },
              data: { status: 'PENDING' },
            })
            .catch(() => null);
          throw userErr;
        }
      } else {
        throw txErr;
      }
    }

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
