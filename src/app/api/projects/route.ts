import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { requireAuth } from '@/lib/auth/server-auth';
import {
  canAccessDepartment,
  canAccessProject,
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
    const projects = await prisma.project.findMany({
      include: { milestones: true },
      orderBy: { createdAt: 'desc' },
    });

    const visibleProjects = projects.filter((proj) =>
      canAccessProject(auth.user, proj, 'read')
    );

    return NextResponse.json(visibleProjects);
  } catch (error: any) {
    console.error('[Projects GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load projects.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const body = await req.json();
    const {
      name,
      clientName,
      service,
      department = 'Development',
      managerName,
      startDate,
      deadline,
      description,
      billingTotal = 0,
    } = body;

    const allowed =
      isSuperAdmin(auth.user) ||
      (isDepartmentAdmin(auth.user) && canAccessDepartment(auth.user, department));

    if (!allowed) {
      return forbiddenResponse('Forbidden: Only Super Admin or the Department Admin can create projects for this department.');
    }

    if (!name || !clientName) {
      return NextResponse.json({ error: 'Project name and client are required.' }, { status: 400 });
    }

    let client = await prisma.client.findFirst({ where: { name: String(clientName).trim() } });
    if (!client) {
      client = await prisma.client.create({
        data: {
          name: String(clientName).trim(),
          businessName: String(clientName).trim(),
          website: 'https://codekap.com',
          industry: 'Technology',
          country: 'India',
          province: 'Delhi',
          city: 'New Delhi',
          contactName: String(clientName).trim(),
          contactEmail: 'client@codekap.com',
          description: description || 'Client created from project wizard',
          brandTone: 'Professional',
          logoUrl: `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(clientName)}`,
        },
      });
    }

    const count = await prisma.project.count();
    const projectCode = `CK-PRJ-${2000 + count + 1}`;

    const newProject = await prisma.project.create({
      data: {
        projectCode,
        name: String(name).trim(),
        clientId: client.id,
        clientName: client.name,
        service: service || 'Custom Development',
        department: String(department).trim(),
        managerId: auth.user.uid,
        managerName: managerName || auth.user.name,
        startDate: startDate || new Date().toISOString().split('T')[0],
        deadline: deadline || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        progress: 10,
        health: 'ON_TRACK',
        status: 'ACTIVE',
        description: description ? String(description).trim() : '',
        billingTotal: Number(billingTotal) || 0,
        billingPaid: 0,
      },
    });

    return NextResponse.json(newProject, { status: 201 });
  } catch (error: any) {
    console.error('[Projects POST Error]:', error);
    return NextResponse.json({ error: 'Failed to create project.' }, { status: 500 });
  }
}
