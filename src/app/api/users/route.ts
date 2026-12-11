import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { ensureSeedData } from '../../../lib/seed';
import { requireAuth } from '../../../lib/auth/server-auth';
import { canAccessDepartment, isSuperAdmin } from '../../../lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
    });

    const visibleUsers = isSuperAdmin(auth.user)
      ? users
      : users.filter((u) => canAccessDepartment(auth.user, u.department));

    const formatted = visibleUsers.map((u) => ({
      uid: u.id,
      name: u.name,
      email: u.email,
      username: u.email.split('@')[0],
      role: u.role,
      department: u.department || 'Development',
      status: 'ACTIVE',
      title: u.title,
      avatar: u.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${u.id}`,
      createdAt: u.createdAt.toISOString(),
      updatedAt: u.updatedAt.toISOString(),
    }));

    return NextResponse.json(formatted);
  } catch (error: any) {
    console.error('[Users GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load users.' }, { status: 500 });
  }
}
