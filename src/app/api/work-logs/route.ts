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
    const currentUser = auth.user;

    if (isSuperAdmin(currentUser)) {
      const logs = await prisma.workLog.findMany({
        orderBy: { createdAt: 'desc' },
      });
      return NextResponse.json(logs);
    }

    if (isDepartmentAdmin(currentUser)) {
      const users = await prisma.user.findMany({
        select: { id: true, email: true, department: true },
      });
      const deptUsers = users.filter((u) => canAccessDepartment(currentUser, u.department));
      const deptIds = deptUsers.map((u) => u.id);
      const deptEmails = deptUsers.map((u) => u.email.toLowerCase());

      const logs = await prisma.workLog.findMany({
        where: {
          OR: [
            { employeeId: { in: deptIds } },
            { employeeEmail: { in: deptEmails } },
          ],
        },
        orderBy: { createdAt: 'desc' },
      });
      return NextResponse.json(logs);
    }

    const logs = await prisma.workLog.findMany({
      where: {
        OR: [
          { employeeId: currentUser.uid },
          { employeeEmail: currentUser.email.toLowerCase().trim() },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(logs);
  } catch (error: any) {
    console.error('[WorkLogs GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load work logs.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  if (auth.user.role === 'VIEWER') {
    return forbiddenResponse('Forbidden: Viewers cannot submit work logs.');
  }

  try {
    await ensureSeedData();
    const body = await req.json();
    const {
      projectName,
      taskTitle,
      workCompleted,
      timeSpentHours = 1,
      proofUrl,
      blocker,
      tomorrowPlan,
    } = body;

    if (!workCompleted || !String(workCompleted).trim()) {
      return NextResponse.json({ error: 'Work completed description is required.' }, { status: 400 });
    }

    const newLog = await prisma.workLog.create({
      data: {
        employeeId: auth.user.uid,
        employeeName: auth.user.name,
        employeeEmail: auth.user.email.toLowerCase().trim(),
        projectName: projectName ? String(projectName).trim() : 'General Operations',
        taskTitle: taskTitle ? String(taskTitle).trim() : 'Assigned Tasks',
        date: new Date().toISOString().split('T')[0],
        workCompleted: String(workCompleted).trim(),
        timeSpentHours: Math.max(0, Number(timeSpentHours) || 0),
        proofUrl: proofUrl ? String(proofUrl).trim() : null,
        blocker: blocker ? String(blocker).trim() : null,
        tomorrowPlan: tomorrowPlan ? String(tomorrowPlan).trim() : null,
      },
    });

    return NextResponse.json(newLog, { status: 201 });
  } catch (error: any) {
    console.error('[WorkLogs POST Error]:', error);
    return NextResponse.json({ error: 'Failed to create work log.' }, { status: 500 });
  }
}
