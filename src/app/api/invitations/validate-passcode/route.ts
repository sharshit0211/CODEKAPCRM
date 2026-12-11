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

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rate = checkPasscodeRateLimit(`validate:${ip}`);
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

    const { passcode, email } = body;
    if (!passcode || !String(passcode).trim()) {
      return NextResponse.json({ error: 'Passcode is required.' }, { status: 400 });
    }

    const normalized = normalizePasscode(passcode);
    if (normalized.startsWith('HASHED:')) {
      return NextResponse.json({ error: 'Invalid invite passcode.' }, { status: 404 });
    }

    const candidateHash = hashPasscode(normalized);

    const invite = await prisma.invitation.findFirst({
      where: {
        OR: [{ tokenHash: candidateHash }, { passcode: normalized }],
      },
    });

    if (!invite) {
      return NextResponse.json(
        { error: 'Invalid invite passcode. Please verify the code with your Super Admin.' },
        { status: 404 }
      );
    }

    if (email && invite.email && String(email).toLowerCase().trim() !== invite.email.toLowerCase().trim()) {
      return NextResponse.json(
        { error: 'This passcode is not valid for the provided email address.' },
        { status: 403 }
      );
    }

    if (invite.status === 'REVOKED') {
      return NextResponse.json(
        { error: 'This invitation passcode has been revoked.' },
        { status: 403 }
      );
    }

    if (invite.status === 'ACCEPTED') {
      return NextResponse.json(
        { error: 'This invitation passcode has already been used.' },
        { status: 409 }
      );
    }

    if (new Date() > new Date(invite.expiresAt)) {
      return NextResponse.json(
        { error: 'This invitation passcode has expired. Please request a new invitation.' },
        { status: 410 }
      );
    }

    return NextResponse.json({
      valid: true,
      email: invite.email,
      name: invite.name,
      role: invite.role,
      department: invite.department || 'Development',
      invitedByName: invite.invitedByName || 'Super Admin',
      invitationId: invite.id,
    });
  } catch (error: any) {
    console.error('[Validate Passcode Error]:', error);
    return NextResponse.json(
      { error: 'Server error occurred during passcode validation.' },
      { status: 500 }
    );
  }
}
