import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { ensureSeedData } from '../../../../lib/seed';
import { UserRole, UserProfile } from '../../../../lib/types';
import {
  canAccessDepartment,
  isDepartmentAdmin,
  isSuperAdmin,
  requirePermission,
} from '../../../../lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => isSuperAdmin(u) || isDepartmentAdmin(u),
    'Forbidden: Admin or Department Admin access required.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();

    const prismaUsers = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
    });

    const filteredUsers = isSuperAdmin(auth.user)
      ? prismaUsers
      : prismaUsers.filter((u) => canAccessDepartment(auth.user, u.department));

    const formattedUsers: UserProfile[] = filteredUsers.map((u) => ({
      uid: u.id,
      name: u.name,
      email: u.email,
      username: u.email.split('@')[0],
      role: (u.role === 'ADMIN' ? 'ADMIN' : u.role === 'MANAGER' ? 'MANAGER' : u.role === 'VIEWER' ? 'VIEWER' : 'TEAM_MEMBER') as UserRole,
      status: 'ACTIVE',
      emailVerified: true,
      createdAt: u.createdAt.toISOString(),
      updatedAt: u.updatedAt.toISOString(),
      avatar: u.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${u.id}`,
      title: u.title,
      department: u.department || 'Development',
    }));

    return NextResponse.json(formattedUsers);
  } catch (error: any) {
    console.error('[Admin Users GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load users.' }, { status: 500 });
  }
}
