import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { requireAuth } from '@/lib/auth/server-auth';
import {
  canAccessFinance,
  canAccessProject,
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
    const allowFinance = isSuperAdmin(currentUser) || canAccessFinance(currentUser, 'read');
    const allowSuper = isSuperAdmin(currentUser);

    const userId = currentUser.uid;
    const userEmail = currentUser.email.toLowerCase().trim();

    // Parallel fetch real database metrics
    const [
      activeProjectsCount,
      openLeadsCount,
      wonLeadsCount,
      pendingTasksCount,
      allEmployeesCount,
      invoices,
      expenses,
      recentProjects,
      recentTasks,
      recentLogs,
      recentSops,
      // Team Member specific metrics
      myTasks,
      myWorkLogs,
    ] = await Promise.all([
      prisma.project.count({ where: { status: 'ACTIVE' } }).catch(() => 0),
      prisma.lead.count({ where: { status: { notIn: ['WON', 'LOST'] } } }).catch(() => 0),
      prisma.lead.count({ where: { status: 'WON' } }).catch(() => 0),
      prisma.task.count({ where: { status: { notIn: ['COMPLETED', 'CANCELLED'] } } }).catch(() => 0),
      prisma.user.count().catch(() => 0),
      prisma.invoice.findMany({ where: { status: { not: 'DELETED' } }, select: { totalAmount: true, amountPaid: true, balanceDue: true, status: true } }).catch(() => []),
      prisma.expense.findMany({ select: { amount: true } }).catch(() => []),
      prisma.project.findMany({ take: 5, orderBy: { updatedAt: 'desc' } }).catch(() => []),
      prisma.task.findMany({ take: 6, orderBy: { createdAt: 'desc' } }).catch(() => []),
      prisma.auditLog.findMany({ take: 6, orderBy: { timestamp: 'desc' } }).catch(() => []),
      prisma.sOP.findMany({ take: 4, orderBy: { updatedAt: 'desc' } }).catch(() => []),
      // Member specific tasks if query params provided
      (userId || userEmail)
        ? prisma.task.findMany({
            where: {
              OR: [
                ...(userId ? [{ assignedToId: userId }] : []),
                ...(userEmail ? [{ assignedToEmail: userEmail }] : []),
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 10,
          }).catch(() => [])
        : Promise.resolve([]),
      // Member specific work logs if query params provided
      (userId || userEmail)
        ? prisma.workLog.findMany({
            where: {
              OR: [
                ...(userId ? [{ employeeId: userId }] : []),
                ...(userEmail ? [{ employeeEmail: userEmail }] : []),
              ],
            },
            orderBy: { date: 'desc' },
            take: 7,
          }).catch(() => [])
        : Promise.resolve([]),
    ]);

    // Financial calculations only exposed to Super Admin / Finance
    const totalRevenue = allowFinance ? invoices.reduce((acc, inv) => acc + (inv.totalAmount || 0), 0) : 0;
    const totalCollected = allowFinance ? invoices.reduce((acc, inv) => acc + (inv.amountPaid || 0), 0) : 0;
    const totalOutstanding = allowFinance ? invoices.reduce((acc, inv) => acc + (inv.balanceDue || 0), 0) : 0;
    const totalExpenses = allowFinance ? expenses.reduce((acc, exp) => acc + (exp.amount || 0), 0) : 0;
    const operatingSurplus = allowFinance ? totalRevenue - totalExpenses : 0;

    const visibleProjects = recentProjects.filter((p: any) =>
      canAccessProject(currentUser, p, 'read')
    );

    // Member specific calculations
    const myPendingTasksCount = myTasks.filter((t: any) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED').length;
    const myCompletedTasksCount = myTasks.filter((t: any) => t.status === 'COMPLETED').length;
    const myTotalHoursLogged = myWorkLogs.reduce((acc: number, log: any) => acc + (log.timeSpentHours || 0), 0);

    return NextResponse.json({
      revenue: totalRevenue,
      collections: totalCollected,
      outstanding: totalOutstanding,
      expenses: totalExpenses,
      operatingSurplus,
      activeProjects: allowSuper ? activeProjectsCount : visibleProjects.length,
      openLeads: allowSuper ? openLeadsCount : 0,
      wonDeals: allowSuper ? wonLeadsCount : 0,
      pendingTasks: allowSuper ? pendingTasksCount : myPendingTasksCount,
      teamSize: allowSuper ? allEmployeesCount : 0,
      recentProjects: visibleProjects,
      recentTasks: allowSuper ? recentTasks : myTasks,
      recentLogs: allowSuper ? recentLogs : [],
      recentSops,
      // Team Member Metrics
      myTasks,
      myWorkLogs,
      myPendingTasksCount,
      myCompletedTasksCount,
      myTotalHoursLogged,
    });
  } catch (error: any) {
    console.error('[Dashboard Overview API Error]:', error);
    return NextResponse.json({
      revenue: 0,
      collections: 0,
      outstanding: 0,
      expenses: 0,
      operatingSurplus: 0,
      activeProjects: 0,
      openLeads: 0,
      wonDeals: 0,
      pendingTasks: 0,
      teamSize: 0,
      recentProjects: [],
      recentTasks: [],
      recentLogs: [],
      recentSops: [],
      myTasks: [],
      myWorkLogs: [],
      myPendingTasksCount: 0,
      myCompletedTasksCount: 0,
      myTotalHoursLogged: 0,
    });
  }
}
